# Menjalankan cluster PostgreSQL proyek (port 5433), menjalankan perintah, lalu menghentikannya.
# Pemakaian: powershell -ExecutionPolicy Bypass -File scripts/with-db.ps1 "<perintah>"
param([Parameter(Mandatory=$true)][string]$Cmd)
$bin  = "C:\Program Files\PostgreSQL\18\bin"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$data = Join-Path $root ".pgdata"
$log  = Join-Path $root ".pglog\pg.log"

$alreadyUp = $false
$statusProc = Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList "-D `"$data`" status" -NoNewWindow -Wait -PassThru
if ($statusProc.ExitCode -eq 0) { $alreadyUp = $true }

if (-not $alreadyUp) {
  if (Test-Path "$data\postmaster.pid") { Remove-Item "$data\postmaster.pid" -Force -ErrorAction SilentlyContinue }
  $startProc = Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList "-D `"$data`" -l `"$log`" -w -t 30 start" -NoNewWindow -Wait -PassThru
  if ($startProc.ExitCode -ne 0) {
    Write-Error "Gagal menjalankan PostgreSQL cluster di $data (exit $($startProc.ExitCode))"
    exit 1
  }
}

$code = 0
try {
  Invoke-Expression $Cmd
  $code = $LASTEXITCODE
} finally {
  if (-not $alreadyUp) {
    Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList "-D `"$data`" -m fast stop" -NoNewWindow -Wait -PassThru | Out-Null
  }
}
exit $code
