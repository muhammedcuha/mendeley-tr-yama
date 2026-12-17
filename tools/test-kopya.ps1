# Gelistirme testi: kurulu Mendeley'in bir kopyasina yamayi uygular ve uzaktan hata ayiklama ile baslatir.
# Gercek kuruluma dokunmaz. Kullanim: powershell -File tools\test-kopya.ps1 -TestDir <klasor> [-Port 9333]
param(
  [Parameter(Mandatory = $true)][string]$TestDir,
  [int]$Port = 9333,
  [string]$Source = (Join-Path $env:ProgramFiles 'Mendeley Reference Manager')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

# Test kopyasina ait (Program Files disindaki) tum Mendeley sureclerini kapat.
Get-Process -ErrorAction SilentlyContinue |
  Where-Object { $_.ProcessName -eq 'Mendeley Reference Manager' -and $_.Path -and -not $_.Path.StartsWith($Source, 'OrdinalIgnoreCase') } |
  Stop-Process -Force
Start-Sleep -Seconds 2

if (-not (Test-Path (Join-Path $TestDir 'resources\app-original.asar'))) {
  robocopy $Source $TestDir /E /NFL /NDL /NJH /NJS /NP | Out-Null
  $res = Join-Path $TestDir 'resources'
  Rename-Item (Join-Path $res 'app.asar') 'app-original.asar'
  Copy-Item -Recurse (Join-Path $res 'app.asar.unpacked') (Join-Path $res 'app-original.asar.unpacked')
}
Copy-Item -Force (Join-Path $root 'dist\app.asar') (Join-Path $TestDir 'resources\app.asar')

$env:ELECTRON_ENABLE_LOGGING = '1'
$log = Join-Path (Split-Path -Parent $TestDir) 'mrm-out.log'
$err = Join-Path (Split-Path -Parent $TestDir) 'mrm-err.log'
$args2 = @("--remote-debugging-port=$Port", '--inspect=9229')
$p = Start-Process -FilePath (Join-Path $TestDir 'Mendeley Reference Manager.exe') -ArgumentList $args2 -RedirectStandardOutput $log -RedirectStandardError $err -PassThru
Write-Output "PID $($p.Id)"
