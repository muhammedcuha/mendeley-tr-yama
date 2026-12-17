// Mendeley TR Yama — tek dosyalık kurulum programı.
// .NET Framework 4.x (Windows 10/11'de hazır) ile derlenir: tools\build-installer.ps1
// C# 5 sözdizimi kullanılır (Windows'taki yerleşik csc.exe sürümü).
//
// Komut satırı:
//   MendeleyTR-Kurulum.exe                 arayüzü açar
//   MendeleyTR-Kurulum.exe /kur [/sessiz]  kurar veya günceller
//   MendeleyTR-Kurulum.exe /kaldir [/sessiz]
//   /dizin="C:\...\Mendeley Reference Manager"  kurulum klasörünü elle belirtir (test; Programlar listesine yazılmaz)
//   Çıkış kodları: 0 başarılı, 1 hata, 2 Mendeley bulunamadı, 3 uyumsuz sürüm, 4 kullanıcı iptal etti

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Mendeley TR Yama Kurulumu")]
[assembly: AssemblyDescription("Mendeley Reference Manager icin gayriresmi Turkce arayuz yamasi")]
[assembly: AssemblyCompany("Muhammed Cuha")]
[assembly: AssemblyProduct("Mendeley TR Yama")]
[assembly: AssemblyCopyright("Muhammed Cuha")]

namespace MendeleyTR
{
    enum PatchState { NotFound, NotInstalled, Installed, Outdated, Stale, Incompatible }

    class PatchInfo
    {
        public string Dir;
        public string MendeleyVersion = "?";
        public string InstalledPatchVersion;
        public PatchState State;
        public string Detail = "";
    }

    class UserCancelled : Exception { public UserCancelled() : base("İşlem iptal edildi.") { } }
    class Incompatible : Exception { public Incompatible(string m) : base(m) { } }

    static class Meta
    {
        public const string Name = "Mendeley TR Yama";
        public const string ArpKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\MendeleyTRYama";
        public const string ProcessName = "Mendeley Reference Manager";
        public static string Version = "?";
        public static string Author = "Muhammed Çuha";
        public static string Homepage = "https://cuha.tr";
        public static string BuiltFor = "?";
    }

    static class Patch
    {
        // ---------- Gömülü yama ----------
        public static byte[] EmbeddedAsar()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.asar"))
            using (MemoryStream m = new MemoryStream())
            {
                s.CopyTo(m);
                return m.ToArray();
            }
        }

        public static void LoadMeta()
        {
            try
            {
                byte[] asar = EmbeddedAsar();
                string json = ReadAsarText(new MemoryStream(asar), "tr-patch-version.json");
                Dictionary<string, object> d = Parse(json);
                Meta.Version = Str(d, "version", "?");
                Meta.Author = Str(d, "author", Meta.Author);
                Meta.Homepage = Str(d, "homepage", Meta.Homepage);
                Meta.BuiltFor = Str(d, "builtFor", "?");
            }
            catch { }
        }

        // ---------- asar okuma ----------
        static Dictionary<string, object> Parse(string json)
        {
            return (Dictionary<string, object>)new JavaScriptSerializer().DeserializeObject(json);
        }

        static string Str(Dictionary<string, object> d, string k, string def)
        {
            object v;
            return d != null && d.TryGetValue(k, out v) && v != null ? v.ToString() : def;
        }

        public static string ReadAsarText(Stream s, string inner)
        {
            byte[] head = new byte[16];
            ReadExactly(s, head, 0, 16, 0);
            uint headerSize = BitConverter.ToUInt32(head, 4);
            int jsonLen = BitConverter.ToInt32(head, 12);
            if (jsonLen <= 0 || jsonLen > 64 * 1024 * 1024) throw new InvalidDataException("Geçersiz asar başlığı");
            byte[] jb = new byte[jsonLen];
            ReadExactly(s, jb, 0, jsonLen, 16);
            Dictionary<string, object> node = Parse(Encoding.UTF8.GetString(jb));
            foreach (string part in inner.Split('/'))
            {
                Dictionary<string, object> files = (Dictionary<string, object>)node["files"];
                node = (Dictionary<string, object>)files[part];
            }
            int size = Convert.ToInt32(node["size"]);
            long offset = Convert.ToInt64(node["offset"]);
            byte[] data = new byte[size];
            ReadExactly(s, data, 0, size, 8 + headerSize + offset);
            return Encoding.UTF8.GetString(data);
        }

        static void ReadExactly(Stream s, byte[] buf, int off, int count, long pos)
        {
            s.Seek(pos, SeekOrigin.Begin);
            int read = 0;
            while (read < count)
            {
                int n = s.Read(buf, off + read, count - read);
                if (n <= 0) throw new EndOfStreamException();
                read += n;
            }
        }

        public static string ReadAsarFileText(string path, string inner)
        {
            using (FileStream fs = File.OpenRead(path)) return ReadAsarText(fs, inner);
        }

        public static bool IsPatchAsar(string path)
        {
            if (!File.Exists(path)) return false;
            FileInfo fi = new FileInfo(path);
            if (fi.Length > 5 * 1024 * 1024) return false;
            byte[] buf = new byte[Math.Min(8192, (int)fi.Length)];
            using (FileStream fs = File.OpenRead(path)) fs.Read(buf, 0, buf.Length);
            return Encoding.ASCII.GetString(buf).Contains("tr-preload.js");
        }

        // ---------- Electron sigortaları ----------
        // Gömülü asar bütünlük doğrulaması açıksa değiştirilmiş app.asar ile uygulama açılmaz: kurulum reddedilir.
        public static string CheckFuses(string exe)
        {
            byte[] sentinel = Encoding.ASCII.GetBytes("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
            const int chunk = 4 * 1024 * 1024;
            byte[] buf = new byte[chunk + sentinel.Length + 64];
            using (FileStream fs = File.OpenRead(exe))
            {
                long basePos = 0;
                int carry = 0;
                while (true)
                {
                    int n = fs.Read(buf, carry, chunk);
                    if (n <= 0) break;
                    int total = carry + n;
                    for (int i = 0; i + sentinel.Length + 2 < total; i++)
                    {
                        int j = 0;
                        while (j < sentinel.Length && buf[i + j] == sentinel[j]) j++;
                        if (j < sentinel.Length) continue;
                        int p = i + sentinel.Length;
                        if (p + 2 + 9 > total)
                        {
                            fs.Seek(basePos + p, SeekOrigin.Begin);
                            byte[] tail = new byte[2 + 16];
                            fs.Read(tail, 0, tail.Length);
                            return FuseVerdict(tail, 0);
                        }
                        return FuseVerdict(buf, p);
                    }
                    carry = Math.Min(total, sentinel.Length + 32);
                    Buffer.BlockCopy(buf, total - carry, buf, 0, carry);
                    basePos += total - carry;
                }
            }
            return null; // sigorta bloğu yok: eski Electron, sorun yok
        }

        static string FuseVerdict(byte[] b, int p)
        {
            int len = b[p + 1];
            // 0: RunAsNode, 1: CookieEncryption, 2: NodeOptions, 3: NodeCliInspect,
            // 4: EmbeddedAsarIntegrityValidation, 5: OnlyLoadAppFromAsar ...
            if (len > 4 && b[p + 2 + 4] == (byte)'1')
                return "Bu Mendeley sürümünde uygulama paketi bütünlük doğrulaması açık. Yama bu sürümle uyumlu değil; kurulursa Mendeley açılmaz.";
            return null;
        }

        // ---------- Kurulum yeri ----------
        public static string FindInstallDir(string forced)
        {
            if (!string.IsNullOrEmpty(forced)) return forced;
            List<string> cands = new List<string>();
            foreach (RegistryHive hive in new RegistryHive[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            {
                foreach (RegistryView view in new RegistryView[] { RegistryView.Registry64, RegistryView.Registry32 })
                {
                    try
                    {
                        using (RegistryKey root = RegistryKey.OpenBaseKey(hive, view))
                        using (RegistryKey un = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall"))
                        {
                            if (un == null) continue;
                            foreach (string name in un.GetSubKeyNames())
                            {
                                using (RegistryKey k = un.OpenSubKey(name))
                                {
                                    if (k == null) continue;
                                    string dn = k.GetValue("DisplayName") as string;
                                    string loc = k.GetValue("InstallLocation") as string;
                                    if (dn != null && dn.StartsWith("Mendeley Reference Manager") && !string.IsNullOrEmpty(loc))
                                        cands.Add(loc.Trim('"'));
                                }
                            }
                        }
                    }
                    catch { }
                }
            }
            cands.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Mendeley Reference Manager"));
            cands.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Mendeley Reference Manager"));
            foreach (string c in cands)
            {
                string res = Path.Combine(c, "resources");
                if (File.Exists(Path.Combine(res, "app.asar")) || File.Exists(Path.Combine(res, "app-original.asar"))) return c;
            }
            return null;
        }

        public static PatchInfo Inspect(string forcedDir)
        {
            PatchInfo info = new PatchInfo();
            info.Dir = FindInstallDir(forcedDir);
            if (info.Dir == null) { info.State = PatchState.NotFound; info.Detail = "Mendeley Reference Manager bu bilgisayarda bulunamadı."; return info; }
            string res = Path.Combine(info.Dir, "resources");
            string asar = Path.Combine(res, "app.asar");
            string orig = Path.Combine(res, "app-original.asar");
            bool patched = IsPatchAsar(asar);
            try { info.MendeleyVersion = Str(Parse(ReadAsarFileText(patched ? orig : asar, "package.json")), "version", "?"); } catch { }
            if (patched)
            {
                try { info.InstalledPatchVersion = Str(Parse(ReadAsarFileText(asar, "tr-patch-version.json")), "version", "?"); } catch { info.InstalledPatchVersion = "?"; }
                if (!File.Exists(orig)) { info.State = PatchState.Incompatible; info.Detail = "Yama kurulu görünüyor ama orijinal paket (app-original.asar) eksik. Mendeley'i yeniden kurmanız gerekebilir."; return info; }
                info.State = CompareVersions(info.InstalledPatchVersion, Meta.Version) < 0 ? PatchState.Outdated : PatchState.Installed;
                return info;
            }
            string fuse = null;
            try { fuse = CheckFuses(Path.Combine(info.Dir, Meta.ProcessName + ".exe")); } catch { }
            if (fuse != null) { info.State = PatchState.Incompatible; info.Detail = fuse; return info; }
            info.State = File.Exists(orig) ? PatchState.Stale : PatchState.NotInstalled;
            return info;
        }

        static int CompareVersions(string a, string b)
        {
            try { return new Version(a).CompareTo(new Version(b)); } catch { return string.CompareOrdinal(a, b); }
        }

        // ---------- Mendeley süreçleri ----------
        public static List<Process> RunningMendeley(string dir)
        {
            List<Process> list = new List<Process>();
            foreach (Process p in Process.GetProcessesByName(Meta.ProcessName))
            {
                try
                {
                    string path = p.MainModule.FileName;
                    if (path.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) list.Add(p);
                }
                catch { list.Add(p); }
            }
            return list;
        }

        public static void EnsureClosed(string dir, Func<bool> askToClose)
        {
            List<Process> procs = RunningMendeley(dir);
            if (procs.Count == 0) return;
            if (!askToClose()) throw new UserCancelled();
            foreach (Process p in procs) { try { p.CloseMainWindow(); } catch { } }
            for (int i = 0; i < 30 && RunningMendeley(dir).Count > 0; i++) Thread.Sleep(200);
            foreach (Process p in RunningMendeley(dir)) { try { p.Kill(); } catch { } }
            for (int i = 0; i < 25 && RunningMendeley(dir).Count > 0; i++) Thread.Sleep(200);
            Thread.Sleep(800);
        }

        // ---------- Kur / Kaldır ----------
        public static string Install(string forcedDir, Func<bool> askToClose, Action<string> log)
        {
            PatchInfo info = Inspect(forcedDir);
            if (info.State == PatchState.NotFound) throw new DirectoryNotFoundException(info.Detail);
            if (info.State == PatchState.Incompatible) throw new Incompatible(info.Detail);
            string res = Path.Combine(info.Dir, "resources");
            string asar = Path.Combine(res, "app.asar");
            string orig = Path.Combine(res, "app-original.asar");
            string unpacked = Path.Combine(res, "app.asar.unpacked");
            string origUnpacked = Path.Combine(res, "app-original.asar.unpacked");

            EnsureClosed(info.Dir, askToClose);
            byte[] payload = EmbeddedAsar();

            if (IsPatchAsar(asar))
            {
                log("Yama zaten kurulu; yükleyici güncelleniyor.");
                WriteAtomic(asar, payload);
            }
            else
            {
                if (File.Exists(orig)) { log("Mendeley güncellenmiş: eski yedek siliniyor."); File.Delete(orig); }
                if (Directory.Exists(origUnpacked)) Directory.Delete(origUnpacked, true);
                log("Orijinal paket saklanıyor: app.asar → app-original.asar");
                File.Move(asar, orig);
                try
                {
                    if (Directory.Exists(unpacked)) { log("Yerel modüller kopyalanıyor…"); CopyDir(unpacked, origUnpacked); }
                    log("Türkçe yükleyici yazılıyor…");
                    WriteAtomic(asar, payload);
                }
                catch
                {
                    log("Hata: değişiklikler geri alınıyor.");
                    try { if (File.Exists(asar)) File.Delete(asar); } catch { }
                    try { if (!File.Exists(asar)) File.Move(orig, asar); } catch { }
                    try { if (Directory.Exists(origUnpacked)) Directory.Delete(origUnpacked, true); } catch { }
                    throw;
                }
            }
            if (string.IsNullOrEmpty(forcedDir)) RegisterUninstall(info.Dir, log);
            log("Kurulum tamamlandı.");
            return info.Dir;
        }

        public static string Uninstall(string forcedDir, Func<bool> askToClose, Action<string> log)
        {
            string dir = FindInstallDir(forcedDir);
            if (dir == null) throw new DirectoryNotFoundException("Mendeley Reference Manager bulunamadı.");
            string res = Path.Combine(dir, "resources");
            string asar = Path.Combine(res, "app.asar");
            string orig = Path.Combine(res, "app-original.asar");
            string origUnpacked = Path.Combine(res, "app-original.asar.unpacked");
            EnsureClosed(dir, askToClose);
            if (IsPatchAsar(asar))
            {
                if (!File.Exists(orig)) throw new Incompatible("Orijinal paket (app-original.asar) bulunamadı; güvenlik için yükleyici silinmedi. Mendeley'i yeniden kurun.");
                File.Delete(asar);
                File.Move(orig, asar);
                if (Directory.Exists(origUnpacked)) Directory.Delete(origUnpacked, true);
                log("Orijinal paket geri yüklendi.");
            }
            else
            {
                if (File.Exists(asar) && File.Exists(orig)) { File.Delete(orig); log("Kullanılmayan yedek silindi."); }
                if (File.Exists(asar) && Directory.Exists(origUnpacked)) Directory.Delete(origUnpacked, true);
                log("Etkin bir yama bulunamadı.");
            }
            if (string.IsNullOrEmpty(forcedDir)) UnregisterUninstall(log);
            log("Kaldırma tamamlandı.");
            return dir;
        }

        static void WriteAtomic(string path, byte[] data)
        {
            string tmp = path + ".tr-yeni";
            File.WriteAllBytes(tmp, data);
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
        }

        static void CopyDir(string src, string dst)
        {
            Directory.CreateDirectory(dst);
            foreach (string f in Directory.GetFiles(src)) File.Copy(f, Path.Combine(dst, Path.GetFileName(f)), true);
            foreach (string d in Directory.GetDirectories(src)) CopyDir(d, Path.Combine(dst, Path.GetFileName(d)));
        }

        // ---------- "Yüklü uygulamalar" kaydı ----------
        static string InstallerHome()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Meta.Name);
        }

        static void RegisterUninstall(string mendeleyDir, Action<string> log)
        {
            try
            {
                string home = InstallerHome();
                Directory.CreateDirectory(home);
                string self = Assembly.GetExecutingAssembly().Location;
                string target = Path.Combine(home, "MendeleyTR-Kurulum.exe");
                if (!string.Equals(Path.GetFullPath(self), Path.GetFullPath(target), StringComparison.OrdinalIgnoreCase))
                    File.Copy(self, target, true);
                using (RegistryKey k = Registry.LocalMachine.CreateSubKey(Meta.ArpKey))
                {
                    k.SetValue("DisplayName", Meta.Name);
                    k.SetValue("DisplayVersion", Meta.Version);
                    k.SetValue("Publisher", Meta.Author);
                    k.SetValue("URLInfoAbout", Meta.Homepage);
                    k.SetValue("HelpLink", Meta.Homepage);
                    k.SetValue("DisplayIcon", target);
                    k.SetValue("InstallLocation", home);
                    k.SetValue("UninstallString", "\"" + target + "\" /kaldir");
                    k.SetValue("QuietUninstallString", "\"" + target + "\" /kaldir /sessiz");
                    k.SetValue("ModifyPath", "\"" + target + "\"");
                    k.SetValue("Comments", "Mendeley Reference Manager için gayriresmî Türkçe arayüz yaması");
                    k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    k.SetValue("EstimatedSize", 1024, RegistryValueKind.DWord);
                    k.SetValue("MendeleyDir", mendeleyDir);
                }
                log("\"Yüklü uygulamalar\" listesine eklendi.");
            }
            catch (Exception e) { log("Uyarı: Yüklü uygulamalar kaydı yazılamadı: " + e.Message); }
        }

        static void UnregisterUninstall(Action<string> log)
        {
            try { Registry.LocalMachine.DeleteSubKeyTree(Meta.ArpKey, false); } catch { }
            try
            {
                string home = InstallerHome();
                if (!Directory.Exists(home)) return;
                string self = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                if (self.StartsWith(home, StringComparison.OrdinalIgnoreCase))
                {
                    // Çalışan dosya kendini silemez: kapandıktan sonra sil.
                    ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c timeout /t 3 /nobreak > nul & rd /s /q \"" + home + "\"");
                    psi.CreateNoWindow = true;
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                }
                else Directory.Delete(home, true);
            }
            catch { }
        }
    }

    // ================= Arayüz =================
    class MainForm : Form
    {
        static readonly Color Paper = Color.FromArgb(0xEC, 0xE8, 0xE0);
        static readonly Color Paper0 = Color.FromArgb(0xF5, 0xF3, 0xEF);
        static readonly Color Ink = Color.FromArgb(0x19, 0x18, 0x16);
        static readonly Color Ink3 = Color.FromArgb(0x6B, 0x67, 0x5E);
        static readonly Color Rule = Color.FromArgb(0xD4, 0xCD, 0xBF);
        static readonly Color Stone = Color.FromArgb(0xB3, 0xA5, 0x93);
        static readonly Color Ok = Color.FromArgb(0x2F, 0x6B, 0x3A);
        static readonly Color Warn = Color.FromArgb(0xA3, 0x5B, 0x34);

        readonly string forcedDir;
        Label statusLabel, dirLabel;
        Button installBtn, removeBtn, closeBtnRef;
        TextBox logBox;

        public MainForm(string forcedDir)
        {
            this.forcedDir = forcedDir;
            Text = Meta.Name + " " + Meta.Version;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            ClientSize = new Size(560, 470);
            BackColor = Paper;
            Font = new Font("Segoe UI", 9.5F);
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

            Panel sheet = new Panel();
            sheet.BackColor = Paper0;
            sheet.Location = new Point(14, 14);
            sheet.Size = new Size(532, 442);
            sheet.Paint += delegate(object s, PaintEventArgs e)
            {
                using (Pen p = new Pen(Rule)) e.Graphics.DrawRectangle(p, 0, 0, sheet.Width - 1, sheet.Height - 1);
                using (SolidBrush b = new SolidBrush(Stone)) e.Graphics.FillRectangle(b, 24, 30, 10, 10);
                using (Pen p = new Pen(Rule)) e.Graphics.DrawLine(p, 24, 118, sheet.Width - 24, 118);
                using (Pen p = new Pen(Rule)) e.Graphics.DrawLine(p, 24, 364, sheet.Width - 24, 364);
            };
            Controls.Add(sheet);

            Label kicker = MakeLabel("GAYRİRESMÎ TÜRKÇE ARAYÜZ YAMASI", 42, 26, 460, 18, 8F, FontStyle.Bold, Ink3);
            Label title = MakeLabel("Mendeley TR Yama", 22, 46, 480, 44, 22F, FontStyle.Regular, Ink);
            title.Font = new Font("Georgia", 22F);
            Label sub = MakeLabel("Mendeley Reference Manager için · sürüm " + Meta.Version + " · Mendeley " + Meta.BuiltFor + " ile test edildi", 24, 90, 490, 20, 8.5F, FontStyle.Regular, Ink3);

            Label stTitle = MakeLabel("DURUM", 24, 134, 200, 18, 8F, FontStyle.Bold, Ink3);
            statusLabel = MakeLabel("…", 24, 154, 490, 26, 12F, FontStyle.Bold, Ink);
            dirLabel = MakeLabel("", 24, 182, 490, 36, 8.5F, FontStyle.Regular, Ink3);

            installBtn = MakeButton("Kur", 24, 226, true);
            removeBtn = MakeButton("Kaldır", 178, 226, false);
            Button closeBtn = MakeButton("Kapat", 332, 226, false);
            closeBtnRef = closeBtn;
            installBtn.Click += delegate { Run(true); };
            removeBtn.Click += delegate { Run(false); };
            closeBtn.Click += delegate { Close(); };

            logBox = new TextBox();
            logBox.Multiline = true;
            logBox.ReadOnly = true;
            logBox.TabStop = false;
            logBox.BorderStyle = BorderStyle.None;
            logBox.BackColor = Paper0;
            logBox.ForeColor = Ink3;
            logBox.Font = new Font("Consolas", 8.5F);
            logBox.ScrollBars = ScrollBars.Vertical;
            logBox.Location = new Point(24, 276);
            logBox.Size = new Size(484, 80);
            logBox.Text = "Kurulumdan sonra Mendeley'i açın. Aç/kapat: Dil menüsü veya Ctrl+Shift+L." + Environment.NewLine;

            Label credit = MakeLabel(Meta.Author + " tarafından Claude (Anthropic) desteğiyle geliştirilmiştir.", 24, 374, 490, 20, 8.5F, FontStyle.Regular, Ink);
            LinkLabel link = new LinkLabel();
            link.Text = Meta.Homepage.Replace("https://", "");
            link.Location = new Point(24, 394);
            link.AutoSize = true;
            link.LinkColor = Ink;
            link.ActiveLinkColor = Warn;
            link.LinkClicked += delegate { try { Process.Start(Meta.Homepage); } catch { } };
            Label disc = MakeLabel("Elsevier veya Mendeley ile bağlantılı değildir. Mendeley, Elsevier'in ticari markasıdır.", 24, 414, 490, 18, 7.5F, FontStyle.Regular, Ink3);

            sheet.Controls.AddRange(new Control[] { kicker, title, sub, stTitle, statusLabel, dirLabel, installBtn, removeBtn, closeBtn, logBox, credit, link, disc });
            Shown += delegate { Refresh2(); };
        }

        Label MakeLabel(string text, int x, int y, int w, int h, float size, FontStyle style, Color color)
        {
            Label l = new Label();
            l.Text = text;
            l.Location = new Point(x, y);
            l.Size = new Size(w, h);
            l.Font = new Font("Segoe UI", size, style);
            l.ForeColor = color;
            l.BackColor = Color.Transparent;
            return l;
        }

        Button MakeButton(string text, int x, int y, bool primary)
        {
            Button b = new Button();
            b.Text = text;
            b.Location = new Point(x, y);
            b.Size = new Size(140, 36);
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderColor = Ink;
            b.BackColor = primary ? Ink : Paper0;
            b.ForeColor = primary ? Paper0 : Ink;
            b.Font = new Font("Segoe UI", 10F, primary ? FontStyle.Bold : FontStyle.Regular);
            b.Cursor = Cursors.Hand;
            return b;
        }

        void Log(string s)
        {
            if (InvokeRequired) { BeginInvoke(new Action<string>(Log), s); return; }
            logBox.AppendText(s + Environment.NewLine);
        }

        void Refresh2()
        {
            PatchInfo info = Patch.Inspect(forcedDir);
            dirLabel.Text = info.Dir == null ? info.Detail : "Mendeley " + info.MendeleyVersion + "  ·  " + info.Dir;
            ActiveControl = installBtn.Enabled ? (Control)installBtn : closeBtnRef;
            installBtn.Enabled = info.State != PatchState.NotFound && info.State != PatchState.Incompatible;
            removeBtn.Enabled = info.State == PatchState.Installed || info.State == PatchState.Outdated || info.State == PatchState.Stale;
            installBtn.Text = "Kur";
            switch (info.State)
            {
                case PatchState.NotFound: Status("Mendeley bulunamadı", Warn); break;
                case PatchState.NotInstalled: Status("Kurulu değil", Ink); break;
                case PatchState.Installed: Status("Kurulu ✓  (yama " + info.InstalledPatchVersion + ")", Ok); installBtn.Text = "Yeniden kur"; break;
                case PatchState.Outdated: Status("Eski sürüm kurulu (" + info.InstalledPatchVersion + ") — güncelleyin", Warn); installBtn.Text = "Güncelle"; break;
                case PatchState.Stale: Status("Mendeley güncellenmiş — yamayı yeniden kurun", Warn); installBtn.Text = "Yeniden kur"; break;
                case PatchState.Incompatible: Status("Uyumsuz", Warn); Log(info.Detail); break;
            }
        }

        void Status(string text, Color c) { statusLabel.Text = text; statusLabel.ForeColor = c; }

        bool AskToClose()
        {
            bool ok = false;
            Invoke(new Action(delegate
            {
                ok = MessageBox.Show(this, "Mendeley Reference Manager açık. Devam etmek için kapatılsın mı?\n\nKaydedilmemiş bir işiniz varsa önce Mendeley'den kaydedin.",
                    Meta.Name, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK;
            }));
            return ok;
        }

        void Run(bool install)
        {
            installBtn.Enabled = removeBtn.Enabled = false;
            UseWaitCursor = true;
            Thread t = new Thread(delegate()
            {
                string err = null;
                try
                {
                    if (install) Patch.Install(forcedDir, AskToClose, Log);
                    else Patch.Uninstall(forcedDir, AskToClose, Log);
                }
                catch (UserCancelled) { Log("İptal edildi."); }
                catch (Exception e) { err = e.Message; Log("HATA: " + e.Message); }
                BeginInvoke(new Action(delegate
                {
                    UseWaitCursor = false;
                    Refresh2();
                    if (err != null) MessageBox.Show(this, err, Meta.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    else if (install) MessageBox.Show(this, "Türkçe yama kuruldu.\n\nMendeley'i açtığınızda arayüz Türkçe olacak. Aç/kapat: Dil menüsü veya Ctrl+Shift+L.", Meta.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
                }));
            });
            t.IsBackground = true;
            t.Start();
        }
    }

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            Patch.LoadMeta();
            bool install = false, uninstall = false, quiet = false;
            string dir = null;
            foreach (string a in args)
            {
                string x = a.Trim();
                string l = x.ToLowerInvariant();
                if (l == "/kur" || l == "/install") install = true;
                else if (l == "/kaldir" || l == "/kaldır" || l == "/uninstall") uninstall = true;
                else if (l == "/sessiz" || l == "/quiet" || l == "/s") quiet = true;
                else if (l.StartsWith("/dizin=")) dir = x.Substring(7).Trim('"');
            }

            if (!install && !uninstall)
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm(dir));
                return 0;
            }

            StringBuilder log = new StringBuilder();
            Action<string> logger = delegate(string s) { log.AppendLine(s); Console.WriteLine(s); };
            Func<bool> ask = delegate
            {
                if (quiet) return true;
                return MessageBox.Show("Mendeley Reference Manager açık. Devam etmek için kapatılsın mı?", Meta.Name,
                    MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK;
            };
            int code = 0;
            try
            {
                if (install) Patch.Install(dir, ask, logger); else Patch.Uninstall(dir, ask, logger);
            }
            catch (UserCancelled) { code = 4; logger("İptal edildi."); }
            catch (DirectoryNotFoundException e) { code = 2; logger("HATA: " + e.Message); }
            catch (Incompatible e) { code = 3; logger("HATA: " + e.Message); }
            catch (Exception e) { code = 1; logger("HATA: " + e.Message); }
            try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "MendeleyTR-Kurulum.log"), log.ToString(), Encoding.UTF8); } catch { }
            if (!quiet)
                MessageBox.Show(log.ToString(), Meta.Name, MessageBoxButtons.OK, code == 0 ? MessageBoxIcon.Information : MessageBoxIcon.Error);
            return code;
        }
    }
}
