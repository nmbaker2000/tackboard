# Shared helpers for deploy.ps1 / rollback.ps1. Dot-source, don't run.
#
# Layout (under $Root, default %USERPROFILE%\skylight):
#   releases\<commit>\   one git worktree per deployed commit (own node_modules + build)
#   current\             junction -> the live release; the Windows service runs here
#   data\                app.db, backups\, logs\, server.pid (shared by all releases)
#   deploys.log          "<iso time> <commit> <tag>" per deploy/rollback

$ErrorActionPreference = 'Stop'

$Repo = Split-Path -Parent $PSScriptRoot
if (-not $Root) { $Root = Join-Path $env:USERPROFILE 'skylight' }
if (-not $Port) { $Port = 3000 }
$ServiceName = 'Skylight'
$Releases = Join-Path $Root 'releases'
$Current = Join-Path $Root 'current'
$DataDir = Join-Path $Root 'data'
$DeployLog = Join-Path $Root 'deploys.log'
$KeepReleases = 5

function Invoke-Checked {
  param([string]$Exe, [string[]]$Arguments, [string]$Dir = $Repo)
  Push-Location $Dir
  try {
    & $Exe @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') failed (exit $LASTEXITCODE)" }
  } finally { Pop-Location }
}

function Get-Commit([string]$Ref) {
  $c = git -C $Repo rev-parse --short=10 "$Ref^{commit}"
  if ($LASTEXITCODE -ne 0) { throw "Unknown ref: $Ref" }
  return $c.Trim()
}

function Get-CurrentRelease {
  if (-not (Test-Path $Current)) { return $null }
  $target = (Get-Item $Current).Target
  if (-not $target) { return $null }
  return Split-Path -Leaf ($target | Select-Object -First 1)
}

function New-Release([string]$Commit, [switch]$SkipChecks) {
  $dir = Join-Path $Releases $Commit
  if (Test-Path (Join-Path $dir 'dist\web\index.html')) {
    Write-Host "Release $Commit already built."
    return $dir
  }
  New-Item -ItemType Directory -Force $Releases | Out-Null
  if (Test-Path $dir) { Remove-Release $dir }
  Write-Host "Creating release $Commit..."
  Invoke-Checked git @('worktree', 'add', '--detach', $dir, $Commit)
  # better-sqlite3 ships prebuilt binaries, but npm still runs node-gyp for it, which needs Python + VS Build Tools.
  Invoke-Checked npm.cmd @('ci', '--no-audit', '--no-fund', '--ignore-scripts') $dir
  if ($SkipChecks) { Invoke-Checked npx.cmd @('vite', 'build') $dir }
  else { Invoke-Checked npm.cmd @('run', 'check') $dir }
  return $dir
}

# `git worktree remove` fails on node_modules paths over 260 chars; Remove-Item copes.
function Remove-Release([string]$Dir) {
  Remove-Item -Recurse -Force $Dir
  git -C $Repo worktree prune
}

function Set-CurrentRelease([string]$Commit) {
  $dir = Join-Path $Releases $Commit
  if (Test-Path $Current) { cmd /c rmdir "$Current" | Out-Null }
  cmd /c mklink /J "$Current" "$dir" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not point $Current at $dir" }
}

function Restart-App {
  if (-not (Get-Service $ServiceName -ErrorAction SilentlyContinue)) {
    Write-Warning "Service '$ServiceName' is not installed yet - run ops\install-service.ps1 as Administrator."
    return $false
  }
  # Service processes can't be killed from the user's desktop session even as the same account,
  # so restart via the service; install-service.ps1 grants this user start/stop rights.
  Restart-Service $ServiceName
  return $true
}

function Wait-Healthy([string]$Commit, [int]$TimeoutSec = 60) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    try {
      $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 5
      if ($h.ok -and $Commit.StartsWith($h.version.commit)) { return $true }
    } catch { }
  }
  return $false
}

function Write-DeployLog([string]$Commit, [string]$Label) {
  Add-Content $DeployLog "$((Get-Date).ToString('s')) $Commit $Label"
}

function Remove-OldReleases {
  $keep = @(Get-CurrentRelease)
  if (Test-Path $DeployLog) {
    $keep += Get-Content $DeployLog | ForEach-Object { ($_ -split ' ')[1] } | Select-Object -Unique -Last $KeepReleases
  }
  Get-ChildItem $Releases -Directory | Where-Object { $keep -notcontains $_.Name } | ForEach-Object {
    Write-Host "Removing old release $($_.Name)"
    Remove-Release $_.FullName
  }
}
