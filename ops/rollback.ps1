# Switch the live app back to the previous deploy (instant - no rebuild).
#   .\ops\rollback.ps1               go back one deploy
#   .\ops\rollback.ps1 -To deploy-3  go to a specific deploy tag or commit
# Note: code only. Database changes are not undone; pre-start DB backups are in data\backups.
param(
  [string]$To,
  [string]$Root,
  [int]$Port
)
. "$PSScriptRoot\common.ps1"

$live = Get-CurrentRelease
if ($To) {
  $target = Get-Commit $To
} else {
  if (-not (Test-Path $DeployLog)) { throw 'No deploy history yet.' }
  $history = Get-Content $DeployLog | ForEach-Object { ($_ -split ' ')[1] }
  $target = $history | Where-Object { $_ -ne $live -and (Test-Path (Join-Path $Releases $_)) } | Select-Object -Last 1
  if (-not $target) { throw 'No earlier release available to roll back to.' }
}

New-Release $target -SkipChecks | Out-Null  # no-op if the release folder still exists
Set-CurrentRelease $target
Write-DeployLog $target "rollback-from-$live"
Write-Host "Switched live -> $target"

if ((Restart-App) -and -not (Wait-Healthy $target)) {
  Write-Error "Rolled-back version is not healthy - check $DataDir\logs\service.log"
  exit 1
}
Write-Host "Live: $target" -ForegroundColor Green
