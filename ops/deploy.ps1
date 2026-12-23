# Deploy a commit (default: latest main from GitHub) to the live app.
#   .\ops\deploy.ps1                 fetch and deploy origin/main
#   .\ops\deploy.ps1 -Ref abc123     deploy a specific commit/branch
# Builds and tests in a fresh release folder first, so a failed build never touches the live site.
# If the new version does not come up healthy, it switches straight back.
param(
  [string]$Ref = 'origin/main',
  [string]$Root,
  [int]$Port,
  [switch]$SkipChecks
)
. "$PSScriptRoot\common.ps1"

if (git -C $Repo remote) { Invoke-Checked git @('fetch', '--quiet', 'origin') }

$commit = Get-Commit $Ref
$previous = Get-CurrentRelease
if ($previous -eq $commit) { Write-Host "$commit is already live."; exit 0 }

New-Release $commit -SkipChecks:$SkipChecks | Out-Null

$n = @(git -C $Repo tag --list 'deploy-*').Count + 1
$tag = "deploy-$n"
Invoke-Checked git @('tag', $tag, $commit)

Set-CurrentRelease $commit
Write-DeployLog $commit $tag
Write-Host "Switched live -> $commit ($tag)"

if (Restart-App) {
  if (Wait-Healthy $commit) {
    Write-Host "Live and healthy: $tag ($commit)" -ForegroundColor Green
  } elseif ($previous) {
    Write-Warning "New version did not come up healthy - rolling back to $previous"
    Set-CurrentRelease $previous
    Write-DeployLog $previous "rollback-from-$tag"
    Restart-App | Out-Null
    if (Wait-Healthy $previous) { Write-Host "Rolled back to $previous." -ForegroundColor Yellow }
    else { Write-Error "Rollback also unhealthy - check $DataDir\logs\service.log" }
    exit 1
  } else {
    Write-Error "App did not come up healthy - check $DataDir\logs\service.log"
    exit 1
  }
}

Remove-OldReleases
