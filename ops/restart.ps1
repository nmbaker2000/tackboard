# Restart the live app (e.g. after editing data\.env). No admin needed.
param(
  [string]$Root,
  [int]$Port
)
. "$PSScriptRoot\common.ps1"

if ((Restart-App) -and (Wait-Healthy (Get-CurrentRelease))) { Write-Host 'Restarted.' -ForegroundColor Green }
