# Mendeley TR Yama

[![Derleme](https://github.com/muhammedcuha/mendeley-tr-yama/actions/workflows/ci.yml/badge.svg)](https://github.com/muhammedcuha/mendeley-tr-yama/actions/workflows/ci.yml)
[![Son sürüm](https://img.shields.io/github/v/release/muhammedcuha/mendeley-tr-yama?label=s%C3%BCr%C3%BCm)](https://github.com/muhammedcuha/mendeley-tr-yama/releases/latest)
[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-blue.svg)](LICENSE)

Mendeley Reference Manager (masaüstü, Windows) için **açılıp kapatılabilen**, gayriresmî Türkçe arayüz yaması.
Mendeley 2.154.0 / Electron 43 üzerinde geliştirildi ve test edildi.

**İndir:** [Son sürüm (GitHub Releases)](https://github.com/muhammedcuha/mendeley-tr-yama/releases/latest) · **Tanıtım sayfası:** [cuha.tr/lab/mendeley-tr](https://cuha.tr/lab/mendeley-tr)

> *An unofficial, toggleable Turkish interface patch for Mendeley Reference Manager on Windows. Download the installer from Releases; switch languages with Ctrl+Shift+L.*

## Kurulum (kullanıcılar için)

1. [Releases](https://github.com/muhammedcuha/mendeley-tr-yama/releases/latest) sayfasından `MendeleyTR-Kurulum-<sürüm>.exe` dosyasını indirip çalıştırın.
2. Yönetici izni (UAC) penceresini onaylayın ve **Kur** düğmesine basın.
   Mendeley açıksa program sizden kapatmak için izin ister.
3. Mendeley'i açın: arayüz Türkçe gelir.

Kaldırmak için Windows'ta **Ayarlar → Uygulamalar → Yüklü uygulamalar → Mendeley TR Yama → Kaldır** yolunu izleyin.
Ya da kurulum programını tekrar açıp **Kaldır**'a basın. Kaldırınca uygulama bayt bayt orijinal haline döner.

Kurulum programının sağladıkları:

- Mendeley'in kurulu olduğu yeri kendisi bulur (Program Files ya da kullanıcı klasörü).
- Mendeley'in bu yöntemle uyumlu olup olmadığını denetler. Bütünlük doğrulaması açık bir sürüm gelirse kurulumu **reddeder**, Mendeley bozulmaz.
- Durumu gösterir: kurulu değil, kurulu, eski sürüm ya da Mendeley güncellenmiş.
- Kurulum yarıda kalırsa yaptığı değişiklikleri geri alır.

Komut satırı (BT yöneticileri için):

```
MendeleyTR-Kurulum.exe /kur /sessiz
MendeleyTR-Kurulum.exe /kaldir /sessiz
```

Çıkış kodları: `0` başarılı, `1` hata, `2` Mendeley bulunamadı, `3` uyumsuz sürüm, `4` iptal.
Günlük `%TEMP%\MendeleyTR-Kurulum.log` dosyasına yazılır.

Geliştiriciler `Kur.cmd` / `Kaldir.cmd` betiklerini de kullanabilir. Bu betikler önce `dist\app.asar` dosyasının derlenmiş olmasını ister.

## Kullanım

- **Aç/kapat:** menü çubuğunda **Dil → Türkçe arayüz (TR Yama)** ya da **Ctrl+Shift+L**.
  Değişiklik anında uygulanır, yeniden başlatma gerekmez. Tarih biçimleri ve Chromium'un kendi menüleri bir sonraki açılışta değişir.
- **Dil → Çevrilmeyen metinleri kaydet:** Açıkken ekranda görülen ve sözlükte olmayan İngilizce metinler
  `%APPDATA%\Mendeley Reference Manager\tr-patch-eksik-metinler.txt` dosyasına yazılır. Sözlüğü geliştirmek için kullanılır.
  Bu dosyada kütüphanenizdeki İngilizce başlıklar da yer alabilir. Dosya yalnızca bilgisayarınızda tutulur.

## Nasıl çalışır?

- Electron 43, `resources\app` klasöründen **önce** `app.asar` dosyasını yükler. Bu yüzden yama şöyle kurulur:
  - Orijinal `resources\app.asar` dosyası **hiç değiştirilmeden** `app-original.asar` olarak yeniden adlandırılır.
    `app.asar.unpacked` klasörü de `app-original.asar.unpacked` adıyla kopyalanır.
  - Yerine yaklaşık 200 KB boyutunda bir yükleyici `app.asar` konur.
  - Bu yükleyici çeviri kancalarını kurar, ardından `app-original.asar\dist\main.js` dosyasını, yani asıl uygulamayı başlatır.
- Arayüz çevirisini `tr-preload.js` yapar. Bu dosya, Electron'un yalıtılmış preload dünyasında çalışır ve sayfadaki DOM'u izler.
  Metin düğümlerini ve `placeholder`, `title`, `aria-label` özniteliklerini sözlüğe göre çevirir.
  React'in kendi değerleri saklanır, böylece yama kapatıldığında İngilizce metinler geri yazılır.
- Parçalı cümleler bütün olarak eşleştirilir. Örnek: `<strong>5</strong> sets of duplicates…` → "Aynı DOI'ye sahip 5 yinelenen grubu".
- Kullanıcı verisi korunur:
  - Referans tablosu hücrelerinde yalnızca güvenli yer tutucular çevrilir ("Missing title" gibi).
  - Not editörü ve PDF metin katmanı gibi düzenlenebilir alanlara dokunulmaz.
- Mendeley'in yerel menüsü (Dosya, Düzen, Araçlar, Yardım) da çevrilir ve menüye **Dil** menüsü eklenir.

## Mendeley güncellenince

Mendeley kendini güncellediğinde yeni sürüm `app.asar` dosyasını yazar ve yama devre dışı kalır. Uygulama İngilizce, sorunsuz açılır.
`Kur.cmd` dosyasını tekrar çalıştırmanız yeterlidir. Betik eski yedeği silip yeni sürümü esas alır.

## Geliştirme

```powershell
node tools\build.js                                    # src\ → dist\app.asar
powershell -ExecutionPolicy Bypass -File tools\build-installer.ps1   # → dist\MendeleyTR-Kurulum-<sürüm>.exe + SHA256SUMS.txt
```

Kurulum programı `installer\Kurulum.cs` dosyasındadır. Windows'ta hazır bulunan .NET Framework 4 derleyicisiyle (csc.exe) derlenir; ek bir araç gerekmez.
Sürüm numarası `package.json` dosyasından alınır. Yazar ve web sitesi bilgileri de oradan gelir: `author` ve `homepage` alanları.

| Yol | İçerik |
|---|---|
| `src\dict\*.tsv` | Sözlük. Her satır `İngilizce<TAB>Türkçe`. `{0}` gibi yer tutucular kalıp olarak eşleşir. |
| `src\loader.js` | Ana süreç: menü, aç/kapat, sürüm eşitleme, preload kaydı |
| `src\runtime.js` | Arayüz çevirmeni (preload). Derlemede sözlük içine gömülür. |
| `tools\extract.js`, `tools\classify.js` | Paket içindeki arayüz metinlerini çıkarır. Yeni Mendeley sürümünde metin bulmak için kullanılır. |
| `tools\check.js` | Sözlükte olmayan aday metinleri listeler |
| `tools\test-kopya.ps1`, `tools\cdp.js`, `tools\main-eval.js` | Kurulu uygulamaya dokunmadan, kopyası üzerinde test etmek için |

## Uyarılar

- Gayriresmîdir; Elsevier/Mendeley ile ilişkisi yoktur. Kişisel kullanım içindir.
  Mendeley'in kodunu içermez ve dağıtmaz.
- Mendeley'in kullanım koşulları uygulamada değişiklik yapılmasını kısıtlıyor olabilir. Sorumluluk kullanıcıya aittir.


## Sürüm yayımlama

1. `package.json` içindeki sürümü artırın, `CHANGELOG.md` ve `.github/RELEASE_NOTES.md` dosyalarını güncelleyin.
2. `git tag v1.1.0 && git push origin v1.1.0`
3. GitHub Actions kurulum programını Windows üzerinde derler; `.exe` ve `SHA256SUMS.txt` dosyalarını sürüme ekler.

Mendeley kurulu olmayan ortamlarda derleme, hedef sürüm bilgisini `src/hedef-mendeley.json` dosyasından alır.

## Katkı

Çevrilmemiş ya da hatalı bir metin gördüyseniz [issue açın](https://github.com/muhammedcuha/mendeley-tr-yama/issues/new/choose) ya da `src/dict/*.tsv` dosyalarına satır ekleyip pull request gönderin.

## Lisans ve yasal not

Kod ve Türkçe çeviriler [MIT](LICENSE) lisanslıdır. Muhammed Çuha tarafından Claude (Anthropic) desteğiyle geliştirildi.

Bu proje **gayriresmîdir**; Elsevier veya Mendeley ile bağlantılı değildir, onlar tarafından desteklenmez. "Mendeley", Elsevier'in ticari markasıdır.
Depo Mendeley'in program kodunu içermez; `src/dict` içindeki İngilizce arayüz metinleri yalnızca eşleştirip çevirebilmek için listelenmiştir.
