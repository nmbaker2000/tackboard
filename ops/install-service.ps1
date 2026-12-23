#Requires -RunAsAdministrator
# One-time: register the live app as a Windows service (auto-start at boot, restart on crash).
# Run AFTER the first .\ops\deploy.ps1 (as your normal user), from an Administrator PowerShell:
#   .\ops\install-service.ps1
# The service runs as YOUR account so deploys can restart it without admin, and so the
# suggestion pipeline (phase 3) can use your Claude Code login. You'll be asked for your
# Windows password (for a Microsoft-account login, that's the Microsoft account password).
param(
  [string]$Root,
  [int]$Port
)
. "$PSScriptRoot\common.ps1"

$nssm = (Get-Command nssm -ErrorAction SilentlyContinue).Source
if (-not $nssm) { throw 'NSSM not found. Install it with:  winget install NSSM.NSSM  (then open a new terminal)' }
$node = (Get-Command node).Source
if (-not (Test-Path (Join-Path $Current 'dist\web\index.html'))) {
  throw "No live release at $Current yet - run .\ops\deploy.ps1 first (not as Administrator)."
}

$logs = Join-Path $DataDir 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

$cred = Get-Credential -UserName "$env:USERDOMAIN\$env:USERNAME" -Message 'Windows account the Skylight service runs as'
if (-not $cred -or -not $cred.GetNetworkCredential().Password) {
  throw 'A password is required: Windows cannot run a service as an account without one. Add one under Settings > Accounts > Sign-in options > Password, then rerun this script.'
}

# NSSM grants this itself when it sets the account, but we set the account through WMI (below).
function Grant-ServiceLogonRight([string]$User) {
  $sid = (New-Object Security.Principal.NTAccount $User).Translate([Security.Principal.SecurityIdentifier]).Value
  $tmp = Join-Path $env:TEMP 'skylight-rights'
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $cfg = Join-Path $tmp 'rights.inf'
  secedit /export /cfg $cfg /areas USER_RIGHTS | Out-Null
  $line = Get-Content $cfg | Where-Object { $_ -like 'SeServiceLogonRight*' }
  if (-not ($line -and $line -match [regex]::Escape("*$sid"))) {
    $new = if ($line) { "$line,*$sid" } else { "SeServiceLogonRight = *$sid" }
    @('[Unicode]', 'Unicode=yes', '[Version]', 'signature="$CHICAGO$"', 'Revision=1', '[Privilege Rights]', $new) |
      Set-Content -Encoding Unicode $cfg
    secedit /configure /db (Join-Path $tmp 'rights.sdb') /cfg $cfg /areas USER_RIGHTS | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not grant 'Log on as a service' to $User." }
  }
  Remove-Item -Recurse -Force $tmp
}

$existing = Get-CimInstance Win32_Service -Filter "Name='$ServiceName'"
if ($existing) {
  # A stop can hang in STOP_PENDING; kill the wrapper so the old service can actually go away.
  if ($existing.State -ne 'Stopped' -and $existing.ProcessId) { Stop-Process -Id $existing.ProcessId -Force -ErrorAction SilentlyContinue }
  & $nssm remove $ServiceName confirm | Out-Null
  $deadline = (Get-Date).AddSeconds(15)
  while ((Get-Service $ServiceName -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (Get-Service $ServiceName -ErrorAction SilentlyContinue) {
    throw "The old '$ServiceName' service is still being removed - close the Services window if it's open, or reboot, then rerun."
  }
}
# Killing a stuck wrapper can orphan the old node process, which would keep the port and block the new one.
Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }

& $nssm install $ServiceName $node '--import tsx server/index.ts'
& $nssm set $ServiceName DisplayName 'Skylight family dashboard'
& $nssm set $ServiceName AppDirectory $Current
# Services get the PATH Windows had at boot, so tools installed since (git, claude) would be missing.
$path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
& $nssm set $ServiceName AppEnvironmentExtra "PORT=$Port" "DATA_DIR=$DataDir" 'NODE_ENV=production' "PATH=$path"
# Set the account via WMI: passing the password on nssm's command line is fragile.
Grant-ServiceLogonRight $cred.UserName
$r = Get-CimInstance Win32_Service -Filter "Name='$ServiceName'" |
  Invoke-CimMethod -MethodName Change -Arguments @{ StartName = $cred.UserName; StartPassword = $cred.GetNetworkCredential().Password }
if ($r.ReturnValue -ne 0) { throw "Could not set the service to run as $($cred.UserName) (WMI error $($r.ReturnValue)) - check the password and rerun." }
# Let this user start/stop the service without admin, so deploy.ps1 / rollback.ps1 can restart it.
$sid = (New-Object Security.Principal.NTAccount $cred.UserName).Translate([Security.Principal.SecurityIdentifier]).Value
$sddl = ((sc.exe sdshow $ServiceName) -join '').Trim()
if ($sddl -notmatch [regex]::Escape(";;;$sid)")) {
  $ace = "(A;;RPWPLCLOCRRC;;;$sid)"
  $sddl = if ($sddl -match 'S:') { $sddl -replace 'S:', "${ace}S:" } else { $sddl + $ace }
  sc.exe sdset $ServiceName $sddl | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not let $($cred.UserName) restart the service." }
}
& $nssm set $ServiceName Start SERVICE_AUTO_START
& $nssm set $ServiceName AppStdout (Join-Path $logs 'service.log')
& $nssm set $ServiceName AppStderr (Join-Path $logs 'service.log')
& $nssm set $ServiceName AppRotateFiles 1
# Online rotation can leave the service stuck in STOP_PENDING; rotating at start is enough.
& $nssm set $ServiceName AppRotateOnline 0
& $nssm set $ServiceName AppRotateBytes 5242880
& $nssm set $ServiceName AppExit Default Restart
& $nssm set $ServiceName AppRestartDelay 2000
& $nssm start $ServiceName

if (Wait-Healthy (Get-CurrentRelease)) {
  Write-Host "Skylight service is running on http://127.0.0.1:$Port" -ForegroundColor Green
} else {
  Write-Error "Service did not come up healthy - check $logs\service.log"
}
