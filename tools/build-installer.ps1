# Tek dosyalik kurulum programini derler: dist\MendeleyTR-Kurulum-<surum>.exe
# Gereken: Node.js (yama derlemesi icin) ve Windows'taki yerlesik .NET Framework 4 derleyicisi (csc.exe).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

node tools/build.js
if ($LASTEXITCODE -ne 0) { throw 'Yama derlenemedi.' }

$pkg = Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json
$ver = $pkg.version
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw '.NET Framework 4 derleyicisi (csc.exe) bulunamadi.' }

New-Item -ItemType Directory -Force build | Out-Null

# --- Simge: kagit zemin, murekkep "TR" ve tas rengi kare (cuha.tr paleti) ---
Add-Type -AssemblyName System.Drawing
function New-IconPng([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear([System.Drawing.Color]::Transparent)
  $paper = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(0xF5, 0xF3, 0xEF))
  $ink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(0x19, 0x18, 0x16))
  $stone = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(0xB3, 0xA5, 0x93))
  $m = [Math]::Max(1, [int]($size * 0.04))
  $g.FillRectangle($ink, 0, 0, $size, $size)
  $g.FillRectangle($paper, $m, $m, $size - 2 * $m, $size - 2 * $m)
  $sq = [int]($size * 0.16)
  $g.FillRectangle($stone, [int]($size * 0.12), [int]($size * 0.12), $sq, $sq)
  $font = New-Object System.Drawing.Font 'Georgia', ([float]($size * 0.42)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
  $g.DrawString('TR', $font, $ink, (New-Object System.Drawing.RectangleF 0, ([float]($size * 0.08)), $size, $size), $fmt)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  return ,$ms.ToArray()
}
$sizes = 16, 24, 32, 48, 64, 256
$pngs = foreach ($s in $sizes) { ,(New-IconPng $s) }
$ico = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $ico
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $len = $pngs[$i].Length
  $w.Write([byte]($(if ($s -ge 256) { 0 } else { $s }))); $w.Write([byte]($(if ($s -ge 256) { 0 } else { $s })))
  $w.Write([byte]0); $w.Write([byte]0); $w.Write([UInt16]1); $w.Write([UInt16]32)
  $w.Write([UInt32]$len); $w.Write([UInt32]$offset); $offset += $len
}
foreach ($p in $pngs) { $w.Write($p) }
$w.Flush(); [IO.File]::WriteAllBytes((Join-Path $root 'build\icon.ico'), $ico.ToArray())

# --- Surum bilgisi ---
$v4 = "$ver.0"
@"
[assembly: System.Reflection.AssemblyVersion("$v4")]
[assembly: System.Reflection.AssemblyFileVersion("$v4")]
[assembly: System.Reflection.AssemblyInformationalVersion("$ver")]
"@ | Set-Content -Encoding UTF8 build\Surum.cs

$out = "dist\MendeleyTR-Kurulum-$ver.exe"
& $csc /nologo /target:winexe /optimize+ /platform:anycpu /codepage:65001 `
  "/out:$out" /win32manifest:installer\app.manifest /win32icon:build\icon.ico `
  "/resource:dist\app.asar,app.asar" `
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll `
  installer\Kurulum.cs build\Surum.cs
if ($LASTEXITCODE -ne 0) { throw 'Kurulum programi derlenemedi.' }

$hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
"$hash  $(Split-Path -Leaf $out)" | Set-Content -Encoding ASCII dist\SHA256SUMS.txt
Write-Host "Kurulum programi: $out ($([Math]::Round((Get-Item $out).Length / 1KB)) KB)"
Write-Host "SHA-256: $hash"
