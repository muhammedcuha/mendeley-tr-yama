# Mendeley TR Yama - kaldirma
# Yukleyici app.asar silinir, app-original.asar yeniden app.asar olur. Uygulama tamamen orijinal haline doner.
param(
  [string]$InstallDir = '',
  [switch]$Quiet,
  [switch]$AyarlariDaSil
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'ortak.ps1')

function Pause-IfInteractive { if (-not $Quiet) { Write-Host ''; Read-Host 'Kapatmak icin Enter' | Out-Null } }

try {
  $dir = Find-MendeleyDir $InstallDir
  if (-not $dir) { throw 'Mendeley Reference Manager kurulumu bulunamadi.' }
  $res = Join-Path $dir 'resources'
  $asar = Join-Path $res 'app.asar'
  $orig = Join-Path $res 'app-original.asar'
  $origUnpacked = Join-Path $res 'app-original.asar.unpacked'

  Stop-MendeleyIfRunning -Dir $dir -Quiet:$Quiet

  if (Test-PatchAsar $asar) {
    if (-not (Test-Path $orig)) { throw "$orig bulunamadi; guvenlik icin yukleyici silinmedi. Mendeley'i yeniden kurun." }
    Remove-Item -Force $asar
    Rename-Item $orig 'app.asar'
    if (Test-Path $origUnpacked) { Remove-Item -Recurse -Force $origUnpacked }
    Write-Host "TR Yama kaldirildi: $dir" -ForegroundColor Green
  }
  else {
    # Yama etkin degil (or. Mendeley guncellendi). Artik kullanilmayan yedekleri temizle.
    if ((Test-Path $asar) -and (Test-Path $orig)) { Remove-Item -Force $orig; Write-Host 'Kullanilmayan yedek silindi: app-original.asar' }
    if ((Test-Path $asar) -and (Test-Path $origUnpacked)) { Remove-Item -Recurse -Force $origUnpacked }
    Write-Host 'Kurulu ve etkin bir TR Yama bulunamadi.'
  }

  if ($AyarlariDaSil) {
    $ud = Join-Path $env:APPDATA 'Mendeley Reference Manager'
    foreach ($f in @('tr-patch.json', 'tr-patch-eksik-metinler.txt')) {
      $p = Join-Path $ud $f
      if (Test-Path $p) { Remove-Item -Force $p; Write-Host "Silindi: $p" }
    }
  }
  Write-Host 'Mendeley yeniden acildiginda orijinal (Ingilizce) arayuzle calisir.'
  Pause-IfInteractive
  exit 0
}
catch {
  Write-Host "HATA: $($_.Exception.Message)" -ForegroundColor Red
  Pause-IfInteractive
  exit 1
}
