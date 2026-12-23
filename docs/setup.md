# The full setup: an always-on Windows PC, Tailscale and a fridge iPad

This is the complete walkthrough for the setup Tackboard was built for: a Windows PC that stays on, runs Tackboard as a service and updates it with one command; Tailscale for private HTTPS; an iPad on the fridge; and everyone's phones.

**Just trying it out, or not on Windows?** The [README's quick start](../README.md#quick-start) gets it running on any system in five commands. Steps 1 to 4 and 7 below are Windows-only, because the scripts in `ops/` are PowerShell and the service is a Windows one. Steps 5 (Tailscale) and 6 (the iPad) work the same with any computer running Tackboard.

> **Tackboard has no login.** Anyone who can open its address can see and change everything. This guide keeps it reachable only from the PC itself and from devices you add to your own Tailscale network. Don't forward a router port to it or publish it with `tailscale funnel`.

The app used to be called Skylight. The Windows service and the folders it uses still have that name, so that older installs keep working.

Everything below happens on the **server PC** (the always-on Windows machine) unless it says iPad or iPhone.

## 1. Install tools

In a normal (non-admin) PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install NSSM.NSSM
winget install Tailscale.Tailscale
```

Open a **new** terminal afterwards so the new commands are on PATH.

## 2. Keep the PC awake

In an **Administrator** PowerShell:

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /hibernate off
```

Also open Settings → Windows Update → Advanced options → **Active hours** and set them to cover the day (for example 6:00–23:00), so update restarts happen overnight. The service starts by itself after a reboot.

## 3. Get the code and deploy

Decide where the code comes from first:

- **To use Tackboard as it is,** clone this repository.
- **To change it,** fork it on GitHub and clone your fork.

In a normal PowerShell, with the URL of the repository or your fork:

```powershell
git clone <repository URL> $env:USERPROFILE\projects\skylight
cd $env:USERPROFILE\projects\skylight
npm ci --ignore-scripts            # skips compiling SQLite; its prebuilt binary is used
.\ops\deploy.ps1
```

If the repository is private, sign in when git asks, or install the GitHub CLI (`winget install GitHub.cli`) and run `gh auth login` first. Run all later commands from this `projects\skylight` folder.

The deploy fetches and builds `origin/main` into `%USERPROFILE%\skylight\releases\<commit>` and points `%USERPROFILE%\skylight\current` at it. The first time, it warns that the service isn't installed yet. That's expected.

## 4. Install the service

In an **Administrator** PowerShell, inside the project folder:

```powershell
.\ops\install-service.ps1
```

It asks for your Windows password, because the service runs as your account. The account must have a password: Windows won't run a service as a passwordless account (add one under Settings → Accounts → Sign-in options → Password). Afterwards:

- `http://127.0.0.1:3000` serves the app
- logs go to `%USERPROFILE%\skylight\data\logs\service.log`
- the database lives at `%USERPROFILE%\skylight\data\app.db`, with daily backups (30 kept) in `data\backups\`

If PowerShell refuses to run scripts, run this once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

Open `http://127.0.0.1:3000` on the PC now. A new install starts with a short setup: who lives in your home (a name and a colour each), then the weather and the calendar, both of which you can skip. All of it can be changed later in **Settings**.

## 5. Tailscale (private HTTPS for the iPad and phones)

1. Sign in to Tailscale on the PC. Then install the **Tailscale** app on the iPad and each phone and sign in to the same tailnet. Other people in the house can either sign their devices in with your account, or use their own accounts after you invite them at https://login.tailscale.com/admin/users.
2. In the Tailscale admin console → **DNS**, make sure **MagicDNS** is on and **HTTPS Certificates** is enabled.
3. On the PC (normal PowerShell):

   ```powershell
   tailscale serve --bg 3000
   tailscale serve status
   ```

   The status shows your URL, something like `https://<pc-name>.<tailnet>.ts.net`. That's the address for every device, at home or away.

Only devices in your tailnet can open that address. Anyone you invite to the tailnet can use Tackboard, so invite only your household.

## 6. Fridge iPad

1. Open the Tailscale URL in **Safari**, then Share → **Add to Home Screen**. Always launch the app from that icon. (Do the same on each phone.)
2. **Settings → Display & Brightness → Auto-Lock → Never.**
3. **Settings → Accessibility → Guided Access → On** and set a passcode. Open the app and triple-click the top or Home button to lock the iPad to it.
4. Optional: in the Shortcuts app → Automation, set brightness to 20% at 22:00 and 80% at 6:00.
5. Battery: put the charger on a smart plug (for example on 2h, off 4h) so the battery isn't held at 100% all day.

## 7. Optional extras

All of these are settings in `%USERPROFILE%\skylight\data\.env`, a plain text file with one `NAME=value` per line. It's shared by every release, and a deploy never touches it. Create it in Notepad (choose "All files" when saving so it doesn't become `.env.txt`), and restart the service after editing it: `Restart-Service Skylight` in an Administrator PowerShell, or `.\ops\restart.ps1`.

### Google Calendar

Tackboard shows sample events until you connect a Google account, which needs your own Google Cloud OAuth client. [google-calendar.md](google-calendar.md) walks through it; it ends with two lines in `.env`:

```
GOOGLE_CLIENT_ID=<your client ID>
GOOGLE_CLIENT_SECRET=<your client secret>
```

### Grocery deals

Settings → Grocery deals can show this week's deals at your stores next to the recipes that use them. No stores are included, so you write a small adapter for yours: [adding-a-grocery-store.md](adding-a-grocery-store.md) walks through one. The values it needs, such as your store's number, go in `.env`. It's off until you turn it on in Settings.

### Recipe import and search (Claude login)

Finding recipes, and importing one from a page that doesn't describe it in a standard way, use the [Claude Code](https://claude.com/claude-code) CLI. Install it, run `claude` once in a normal PowerShell to log in, and exit. (To use another AI instead, see [ai.md](ai.md).) The service's PATH is fixed when it's installed, so a tool installed later may be missing from it. If so, point the service at it in `.env`:

```
CLAUDE_BIN=C:\Users\<you>\.local\bin\claude.exe
```

Everything else works without it.

## 8. Notifications on each phone

Chore reminders arrive as notifications from the app on the Home Screen. Do this once on each phone (iOS 16.4 or later):

1. Open the Tailscale URL in **Safari**, then Share → **Add to Home Screen**. A Safari tab can't get notifications; the Home Screen app can.
2. Open Tackboard from that icon and go to **Settings → Notifications**.
3. Tap whose phone it is, then **Turn On Notifications**, and **Allow** when iOS asks.
4. Tap **Send a Test Notification**. It should arrive within a few seconds.

Then give a chore a due time and a **Remind** choice in its sheet. Reminders go to the assignee's devices, or to everyone's when the chore is for anyone. If notifications stop on a phone (after deleting and re-adding the app, say), turn them on again the same way. If iOS says they're blocked: Settings app → Notifications → Tackboard → Allow.

Nothing needs setting up on the PC: the server makes its own push keys (VAPID) the first time and keeps them in the database. One thing to set if this is your own copy: `VAPID_SUBJECT=mailto:<your address>` in `data\.env`. It's the contact Apple's and Google's push services are given with each notification, and without it they get the original project's repository URL instead of you.

## Day-to-day

| Task | Command (normal PowerShell, project folder) |
|---|---|
| Deploy latest `main` from GitHub | `.\ops\deploy.ps1` |
| Undo the last deploy | `.\ops\rollback.ps1` |
| Go to a specific deploy | `.\ops\rollback.ps1 -To deploy-3` |
| See deploy history | `Get-Content $env:USERPROFILE\skylight\deploys.log` |
| Watch logs | `Get-Content $env:USERPROFILE\skylight\data\logs\service.log -Wait -Tail 50` |

The fridge reloads itself within about 30 seconds of a deploy or rollback.

To move to another PC, or to keep a copy somewhere safe, everything that matters is in `%USERPROFILE%\skylight\data`: the database, its backups and `.env`.
