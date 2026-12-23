# Running in Docker

For a Linux box, a NAS or a Mac that stays on. (For an always-on Windows PC without Docker, see [setup.md](setup.md).) You need Docker with Compose 2.

```bash
git clone <your fork's URL> tackboard
cd tackboard
cp .env.example .env         # then set TZ in it to your time zone
docker compose up -d --build
```

Tackboard is now at <http://127.0.0.1:3000> on that machine, and starts again by itself after a reboot, as long as Docker does.

The image is built from the code in the folder, so anything you change in your fork is in it.

### On a Raspberry Pi

- **Use a 64-bit system**, such as Raspberry Pi OS Lite (64-bit), which needs a Pi 3 or newer. `uname -m` should say `aarch64`. The image doesn't build on 32-bit systems.
- **Install Docker** with its [instructions for Debian](https://docs.docker.com/engine/install/debian/), which also cover 64-bit Raspberry Pi OS.
- **A Pi with 1 GB is enough.** Tackboard has run on a Pi 3 Model B with 1 GB: the first build took under ten minutes, the app is quick to use, and more than half the memory was still available. Building needs about 700 MB free, or swap to make up the difference (Raspberry Pi OS sets some up).
- **Recipe search works on 1 GB too,** even though [Claude Code asks for 4 GB](https://code.claude.com/docs/en/setup#system-requirements). If a search fails there, close other things running on the Pi and try again.
- **SD cards wear out.** Copy your [backups](#data-and-backups) to another machine now and then, or run the Pi from a USB SSD.

## Settings

They go in `.env`, next to `compose.yaml`. Git ignores that file, so your secrets stay out of your fork and updates never conflict with your settings. After editing it, run `docker compose up -d`.

| Variable | For |
|---|---|
| `TZ` | **Required.** Your time zone, e.g. `America/Chicago`. Which day it is, chore reminders and the daily backup go by the server's clock |
| `PORT` | The port on this machine (3000 if unset) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Calendar ([google-calendar.md](google-calendar.md)). Without them the calendar shows sample events |
| `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` | Recipe search and import ([below](#signing-in-to-claude)) |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | Another AI instead of Claude: OpenAI, OpenRouter or a local model ([ai.md](ai.md)) |
| The variables your own grocery store's adapter reads | Grocery deals ([adding-a-grocery-store.md](adding-a-grocery-store.md)) |
| `VAPID_SUBJECT` | Contact given to the push services, `mailto:you@example.com` |

Where other guides say to put a setting in `data/.env`, put it in this file instead.

## Reaching it from the fridge and phones

Tackboard has no login, so Compose publishes the port to the machine itself only. Don't change that, and never open the port to the internet. Put it on your private network with Tailscale, on the machine running Docker:

```bash
tailscale serve --bg 3000
```

Then carry on from the device steps in [setup.md](setup.md#5-tailscale-private-https-for-the-ipad-and-phones). HTTPS from Tailscale is what lets the iPad and phones install the app and get notifications.

The log warns that Tackboard is "listening on 0.0.0.0" at every start. That's inside the container, and expected.

## Connecting Google Calendar

Google sends the browser back to `127.0.0.1` after you sign in, so **Connect** has to be pressed in a browser that reaches Tackboard at that address. On the machine running Docker, open <http://127.0.0.1:3000/#/settings>.

If that machine has no screen, borrow its port from another computer over SSH, and leave this running while you connect:

```bash
ssh -L 3000:127.0.0.1:3000 you@your-server
```

Port 3000 has to be free on the computer you're sitting at, so stop a Tackboard running there first. Then open <http://127.0.0.1:3000/#/settings> on it. If you changed `PORT`, use it in place of every 3000. You only do this when connecting: the connection is kept with the rest of your data.

## Signing in to Claude

Optional, and not needed if you use [another AI](ai.md). Recipe search, importing a recipe from a video link or an unusual page, and the last-resort way of reading grocery deals ask [Claude Code](https://claude.com/claude-code), which is in the image. It needs your own Claude account.

With a paid Claude plan, make a token, which lasts a year:

```bash
docker compose run --rm app claude setup-token
```

Open the link it prints, approve, paste the code back, and put the token it shows in `.env` as `CLAUDE_CODE_OAUTH_TOKEN=...`. Or use an API key from the [Claude Console](https://platform.claude.com), which is billed per use, as `ANTHROPIC_API_KEY=...`. Then run `docker compose up -d`.

Everyone who can open Tackboard uses that account when they search. If searches start failing after a year, make a new token.

## Data and backups

Everything Tackboard remembers is in the `data` volume, mounted at `/data`: the database, the Google connection, and backups (one from each start, 10 kept, and one per day, 30 kept). It survives restarts, rebuilds and `docker compose down`. **`docker compose down -v` deletes it all, backups included**, so copy backups somewhere else now and then:

```bash
docker compose cp app:/data/backups ./backups
```

To go back to a backup, pick one from the list and put it in place of the database:

```bash
docker compose exec app ls /data/backups
docker compose stop
docker compose run --rm app sh -c "rm -f /data/app.db-wal /data/app.db-shm && cp /data/backups/<file> /data/app.db"
docker compose up -d
```

## Moving an existing Tackboard here

Everything moves in one file, including the Google connection.

1. On the old computer, restart Tackboard once, which makes a fresh backup, then stop it. Copy the newest `startup-….db` from `backups` in its data folder to this one's project folder, as `import.db`.
2. Put the settings from the old `data/.env` in this `.env`. The Google connection only works with the same `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Put the file in place. **This replaces anything already in the new one:**

```bash
docker compose build
docker compose stop
docker compose run --rm -v "$PWD/import.db:/import.db:ro" app sh -c "rm -f /data/app.db* && cp /import.db /data/app.db"
docker compose up -d
```

4. Check it, then delete `import.db`: it holds your calendar access. Don't run both copies, or everyone gets each reminder twice.

The new machine has its own Tailscale address, so add Tackboard to the home screen again on each device and turn notifications back on.

## Updating

```bash
git pull
docker compose up -d --build
```

The database updates itself when the new version starts.

To have the version show in Settings, build with it: `APP_COMMIT=$(git rev-parse --short HEAD) docker compose up -d --build`. Without it, Settings says `unknown`, because the image has no git history.

## If something goes wrong

- **"Set TZ to your time zone in .env":** `.env` is missing, or `TZ=` in it is empty.
- **"Claude isn't logged in on the server":** no token or key reached the container. See [Signing in to Claude](#signing-in-to-claude).
- **Anything else:** `docker compose logs app` shows what the server said, and `docker compose ps` whether it's healthy.
