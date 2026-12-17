# Mendeley TR Yama - kurulum
# Orijinal resources\app.asar dosyasi DEGISTIRILMEDEN app-original.asar olarak yeniden adlandirilir;
# yerine yamayi yukleyen kucuk bir app.asar konur. Kaldir.cmd her seyi eski haline getirir.
param(
  [string]$InstallDir = '',
  [switch]$Quiet
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'ortak.ps1')
$patchAsar = Join-Path (Split-Path -Parent $here) 'dist\app.asar'

function Pause-IfInteractive { if (-not $Quiet) { Write-Host ''; Read-Host 'Kapatmak icin Enter' | Out-Null } }

try {
  $dir = Find-MendeleyDir $InstallDir
  if (-not $dir) { throw 'Mendeley Reference Manager kurulumu bulunamadi. -InstallDir ile klasoru belirtin.' }
  if (-not (Test-PatchAsar $patchAsar)) { throw "Derlenmis yama bulunamadi: $patchAsar  (once: node tools\build.js)" }

  $res = Join-Path $dir 'resources'
  $asar = Join-Path $res 'app.asar'
  $orig = Join-Path $res 'app-original.asar'
  $unpacked = Join-Path $res 'app.asar.unpacked'
  $origUnpacked = Join-Path $res 'app-original.asar.unpacked'

  Stop-MendeleyIfRunning -Dir $dir -Quiet:$Quiet

  if (Test-PatchAsar $asar) {
    # Yama zaten kurulu: yalnizca yukleyiciyi guncelle.
    if (-not (Test-Path $orig)) { throw "Yama kurulu gorunuyor ama $orig yok. Mendeley'i yeniden kurmaniz gerekebilir." }
    Write-Host 'Yama zaten kurulu; yukleyici guncelleniyor.'
  }
  else {
    if (-not (Test-Path $asar)) { throw "$asar bulunamadi." }
    # Mendeley guncellenmisse eski yedek kalmis olabilir: yeni orijinal dosya esas alinir.
    if (Test-Path $orig) { Remove-Item -Force $orig; Write-Host 'Eski yedek (app-original.asar) silindi.' }
    if (Test-Path $origUnpacked) { Remove-Item -Recurse -Force $origUnpacked }
    Rename-Item $asar 'app-original.asar'
    if (Test-Path $unpacked) { Copy-Item -Recurse $unpacked $origUnpacked }
  }

  Copy-Item -Force $patchAsar $asar

  Write-Host ''
  Write-Host "TR Yama kuruldu: $dir" -ForegroundColor Green
  Write-Host 'Mendeley acildiginda arayuz Turkce olur.'
  Write-Host 'Ac/kapat: menu cubugundaki "Dil" menusu veya Ctrl+Shift+L.'
  Write-Host 'Mendeley kendini guncellediginde yama devre disi kalir; Kur.cmd ile yeniden kurun.'
  Write-Host 'Kaldirmak icin: Kaldir.cmd'
  Pause-IfInteractive
  exit 0
}
catch {
  Write-Host ''
  Write-Host "HATA: $($_.Exception.Message)" -ForegroundColor Red
  Pause-IfInteractive
  exit 1
}
