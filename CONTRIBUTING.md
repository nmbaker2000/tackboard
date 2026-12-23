# Contributing

This project is meant to be forked. Your household's dashboard is your own: change whatever you like in your fork, and you don't need to send anything back.

Changes that would help every household are welcome here:

- bug fixes, and anything that doesn't work on macOS, Linux or Windows
- better docs and setup steps
- features most families would use, switched off or out of the way until someone wants them

For anything bigger than a small fix, open an issue first so we can agree on it before you spend the time. Things that only make sense in your home belong in your fork.

## Working on it

You need Node.js 22 or newer.

```bash
npm ci
npm run dev    # the app on http://localhost:5173, with its API on :3000
npm run check  # typecheck, tests and build: must pass before a pull request
```

- [docs/features.md](docs/features.md) explains how to add a feature, widget, screen or settings group. Most changes stay inside one folder.
- If you changed anything under `web/`, run `npm run check:layout` too, and look over the screenshots it saves in `layout-report/`. It uses Chrome or Edge, or the browser at `CHROME_PATH`.
- If you changed `server/db/schema.ts`, run `npx drizzle-kit generate` and commit the migration.
- Use made-up names and places in tests, sample data and screenshots.

Please report security problems privately: see [SECURITY.md](SECURITY.md).
