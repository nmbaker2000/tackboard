# Tackboard

A family dashboard you host yourself: a shared calendar, chores and a dinner plan with a shopping list, made for a tablet on the fridge and the phones in your pockets.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview.png" alt="The Overview on a tablet: today's events, chores and dinner on the left, the next few days on the right">
</picture>

- **Calendar:** your Google Calendar events by day, week and month, added from the fridge or a phone. Without Google it shows sample events.
- **Chores:** one-off and repeating chores, assigned to a person or to anyone.
- **Meals:** recipes (typed in or imported from a link), a dinner plan, and a shopping list built from it.
- **Overview:** a home screen of widgets (Today, Up Next, …) that each household arranges for itself: tap **+**, then Edit Widgets, and drag them where you want them.

<p>
  <img src="docs/images/week.png" width="58%" alt="The calendar's week view on a tablet">
  <img src="docs/images/meals.png" width="20%" alt="The shopping list on a phone, built from the week's dinners">
  <img src="docs/images/chores.png" width="20%" alt="Chores on a phone">
</p>

It's one small Node.js program with a SQLite database file. There is nothing to sign up for and no cloud service behind it: it runs on a computer in your home, and your data stays in a folder on that computer.

> **Tackboard has no login.** Anyone who can open its address can see and change everything. Keep it on the computer itself (`127.0.0.1`, the default) or behind a private network such as [Tailscale](https://tailscale.com). **Never put it on the open internet**, and don't forward a router port to it. See [Keeping it private](#keeping-it-private).

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer and Git. This works on Windows, macOS and Linux.

**[Fork this repository](https://github.com/nmbaker2000/tackboard/fork) first**, so you can [make it your own](#make-it-your-own). Then, with your fork's URL:

```bash
git clone <your fork's URL> tackboard
cd tackboard
npm ci
npm run build
npm start
```

Then open <http://127.0.0.1:3000> on the same computer. The first time, Tackboard asks who lives in your home, and offers to set up the weather and your calendar. Everything it asks can be changed later in **Settings**.

If `npm ci` fails while compiling `better-sqlite3`, run `npm ci --ignore-scripts` instead: that uses the prebuilt database library and needs no compiler.

Your data is in the `data` folder inside the project: `data/app.db` is the database, `data/backups/` has a backup from every start and one per day (30 kept), and `data/.env` is where optional settings go. To update later, `git pull`, then `npm ci`, `npm run build`, and start it again.

### Or with Docker

```bash
cp .env.example .env             # then set TZ in it to your time zone
docker compose up -d --build     # then open http://127.0.0.1:3000
```

[docs/docker.md](docs/docker.md) covers settings, backups, updating and running on a Raspberry Pi.

### Settings you can pass

These are environment variables, set when starting the app:

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | The port it listens on |
| `HOST` | `127.0.0.1` | The address it listens on. The default accepts connections from this computer only |
| `DATA_DIR` | `data` in the project | Where the database, backups and `.env` live. Point it outside the project so updates can't touch it |

```bash
DATA_DIR=/srv/tackboard-data PORT=8080 npm start
```

On Windows PowerShell: `$env:DATA_DIR = 'D:\tackboard-data'; $env:PORT = '8080'; npm start`

Everything else (Google's client ID, which AI to use, what your grocery store's adapter needs) goes in the `.env` file in the data folder, one `NAME=value` per line. Restart after editing it.

### Reaching it from the fridge and your phones

To use Tackboard from other devices, put the computer and those devices on a private network and let that network do the HTTPS. With Tailscale, that's one command on the computer running Tackboard:

```bash
tailscale serve --bg 3000
```

Then open the `https://<computer>.<your-tailnet>.ts.net` address it prints on each device and add it to the home screen. HTTPS is what lets phones and tablets install it as an app. [docs/setup.md](docs/setup.md) is the full walkthrough: an always-on Windows PC, Tailscale, and an iPad locked to the app on the fridge.

To keep it running after you close the terminal, use whatever your system offers: a `systemd` service on Linux, a `launchd` agent on macOS, or the Windows service the `ops` scripts install.

## What's optional

Tackboard works without any of these. Each one needs a little setup of your own.

| Feature | What it needs |
|---|---|
| **Google Calendar** | Your own Google Cloud OAuth client (free, about 25 minutes), because the app talks to Google as you. [docs/google-calendar.md](docs/google-calendar.md) has the steps. Until then the calendar shows sample events |
| **Weather** | Nothing but your town, in Settings → Weather. Forecasts come from [Open-Meteo](https://open-meteo.com) |
| **Grocery deals** | A small adapter you write for your own store, because no stores are included. [docs/adding-a-grocery-store.md](docs/adding-a-grocery-store.md) walks through one |
| **An AI**, to find recipes online, import them from videos and match grocery deals | Claude, a model running on your own computer, or OpenAI or OpenRouter (neither tried with a real account yet). [docs/ai.md](docs/ai.md) |
| **Shopping list to Apple Notes** | An Apple Shortcut on each iPhone: [docs/shortcut.md](docs/shortcut.md) |

## Keeping it private

- **No accounts, no passwords.** Tackboard trusts every request it receives. That is fine on `127.0.0.1` and inside a tailnet where you decide which devices join; it is not fine anywhere else.
- **Other websites are kept out.** Changes sent by a page on another site are refused, so a web page you happen to visit can't use your browser to edit your calendar.
- **Leave `HOST` alone** unless you understand the network it opens to. `HOST=0.0.0.0` makes it reachable by everything on your Wi-Fi, including guests. Tackboard prints a warning when it starts this way.
- **Tailscale `serve`, not `funnel`.** `tailscale serve` keeps it inside your tailnet. `tailscale funnel` publishes it to the internet: don't.
- The `.env` file and the database hold your Google access. Don't commit or share the data folder.

## What only works on Windows

The app itself runs anywhere Node.js does. These parts are written for Windows and are not ported:

- `ops/`: the deploy, rollback and restart scripts (PowerShell) and the Windows service (NSSM).
- [docs/setup.md](docs/setup.md) from step 3 on, which uses those scripts. Its Tailscale and iPad sections apply to any system.

Running on macOS and Linux has had less use than Windows. If something doesn't work there, that's a bug worth reporting.

## Make it your own

Fork this repository and change what you like. Your own widgets and screens go in [`custom/`](custom/README.md), which updates to Tackboard leave alone, so you can keep pulling them in:

```bash
npm run new:widget -- countdowns "Countdowns"
npm run dev
```

## Develop

```bash
npm ci
npm run dev           # API on :3000, Vite dev server on :5173 (proxies /api)
npm run check         # typecheck + tests + production build; must pass before anything merges
npm run check:layout  # every screen on a phone and an iPad, light and dark (needs Chrome or Edge)
```

- `server/`: the Hono API and the SQLite database (Drizzle ORM). After changing `server/db/schema.ts`, run `npx drizzle-kit generate` and commit the new migration.
- `web/`: the React web app (an installable PWA). Calendar, chores, meals, weather and the Overview widgets are features in `web/src/features/`. [docs/features.md](docs/features.md) explains how to add one.
- `custom/`: a fork's own widgets and features ([custom/README.md](custom/README.md)).
- `shared/`: types the server and the web app both use.
- `server/meals/deals/`: grocery deals, from the store adapters in `custom/` ([docs/adding-a-grocery-store.md](docs/adding-a-grocery-store.md)).
- `ops/`: deploy, rollback and service scripts (PowerShell, Windows only).
- `scripts/`: the layout check and the icon generator.

## Contributing

Fork it and make it yours. Fixes and features that would help every household are welcome back: see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as [SECURITY.md](SECURITY.md) explains.

## License

[MIT](LICENSE)
