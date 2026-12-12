param(
  [Parameter(Mandatory=$true)][string]$BackupPath,
  [Parameter(Mandatory=$true)][string]$AppRoot,
  [Parameter(Mandatory=$true)][int]$ServerPid,
  [Parameter(Mandatory=$true)][string]$PgRestore,
  [Parameter(Mandatory=$true)][string]$DbUrl,
  [Parameter(Mandatory=$true)][string]$LogFile
)

$ErrorActionPreference = 'Stop'

function Write-Log([string]$Message) {
  $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message"
  Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
}

try {
  Write-Log "Restore requested. backup=$BackupPath"
  Start-Sleep -Seconds 3
  try {
    Stop-Process -Id $ServerPid -Force -ErrorAction SilentlyContinue
    Write-Log "Stopped server pid $ServerPid"
  } catch {
    Write-Log "Stop server warning: $($_.Exception.Message)"
  }
  Start-Sleep -Seconds 2

  $dump = Join-Path $BackupPath 'db.dump'
  $files = Join-Path $BackupPath 'files.tar.gz'
  if (-not (Test-Path -LiteralPath $dump)) { throw "db.dump missing" }

  Write-Log "Restoring database"
  & $PgRestore --clean --if-exists --no-owner --no-privileges --dbname=$DbUrl $dump 2>&1 | ForEach-Object { Write-Log "pg_restore: $_" }
  if ($LASTEXITCODE -ne 0) { throw "pg_restore exited with code $LASTEXITCODE" }

  if (Test-Path -LiteralPath $files) {
    Write-Log "Restoring uploaded and data files"
    Remove-Item -LiteralPath (Join-Path $AppRoot 'uploads') -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath (Join-Path $AppRoot 'data') -Recurse -Force -ErrorAction SilentlyContinue
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    & $tar -xzf $files -C $AppRoot 2>&1 | ForEach-Object { Write-Log "tar: $_" }
    if ($LASTEXITCODE -ne 0) { throw "tar exited with code $LASTEXITCODE" }
  }
  Write-Log "Restore completed"
} catch {
  Write-Log "Restore failed: $($_.Exception.Message)"
} finally {
  try {
    $node = Join-Path $AppRoot 'node.exe'
    $stdout = Join-Path $AppRoot 'server.out.log'
    $stderr = Join-Path $AppRoot 'server.err.log'
    Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $AppRoot -RedirectStandardOutput $stdout -RedirectStandardError $stderr -WindowStyle Hidden
    Write-Log "Restarted server"
  } catch {
    Write-Log "Restart server failed: $($_.Exception.Message)"
  }
}
