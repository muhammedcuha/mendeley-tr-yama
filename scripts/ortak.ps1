# Mendeley TR Yama - kurulum/kaldirma betiklerinin ortak islevleri

function Find-MendeleyDir {
  param([string]$InstallDir)
  if ($InstallDir) { return $InstallDir }
  foreach ($c in @(
      (Join-Path $env:ProgramFiles 'Mendeley Reference Manager'),
      (Join-Path $env:LOCALAPPDATA 'Programs\Mendeley Reference Manager'))) {
    $res = Join-Path $c 'resources'
    if ((Test-Path (Join-Path $res 'app.asar')) -or (Test-Path (Join-Path $res 'app-original.asar'))) { return $c }
  }
  return $null
}

# app.asar dosyasinin TR Yama yukleyicisi olup olmadigini anlar (baslik bolumunde tr-preload.js gecer).
function Test-PatchAsar {
  param([string]$Path)
  if (-not (Test-Path $Path)) { return $false }
  $len = (Get-Item $Path).Length
  if ($len -gt 5MB) { return $false }
  $fs = [IO.File]::OpenRead($Path)
  try {
    $buf = New-Object byte[] ([Math]::Min(8192, $len))
    [void]$fs.Read($buf, 0, $buf.Length)
  } finally { $fs.Dispose() }
  $text = [Text.Encoding]::ASCII.GetString($buf)
  return $text.Contains('tr-preload.js')
}

function Stop-MendeleyIfRunning {
  param([string]$Dir, [switch]$Quiet)
  $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ProcessName -eq 'Mendeley Reference Manager' -and $_.Path -and $_.Path.StartsWith($Dir, 'OrdinalIgnoreCase')
  }
  if (-not $procs) { return }
  if (-not $Quiet) {
    $ans = Read-Host 'Mendeley Reference Manager acik. Kapatilsin mi? (E/H)'
    if ($ans -notmatch '^[EeYy]') { throw 'Islem iptal edildi: once Mendeley Reference Manager uygulamasini kapatin.' }
  }
  $procs | Stop-Process -Force
  Start-Sleep -Seconds 2
}
