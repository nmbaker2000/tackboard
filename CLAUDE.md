# Tackboard

Family calendar and chores dashboard for a fridge iPad.

- **New features, widgets, screens or Settings groups:** follow [docs/features.md](docs/features.md). Each one is a folder in `web/src/features/<id>/` (found automatically) plus, if it needs an API, `server/<id>/` and one line in `server/features.ts`. Don't wire features into `App.tsx`, `MainNav.tsx` or `OverviewView.tsx`.
- **In someone's own fork** (not the main repo), new features and widgets go in `custom/<id>/` instead, so updates never conflict; follow [custom/README.md](custom/README.md). The main repo keeps nothing in `custom/` but that README.
- **A grocery store's deals:** an adapter in `custom/<id>/`, listed in that feature's `dealStores`. The main repo includes no stores; follow [docs/adding-a-grocery-store.md](docs/adding-a-grocery-store.md).
- **People** are added and removed in Settings, so never name a person in code. Store their `id`, cope with an id nobody has any more, and clear anything that would keep acting on a removed person through `personRemoved` in `server/features.ts` (see "People" in [docs/features.md](docs/features.md)).
- `npm run check` (typecheck, tests, build) must pass before anything merges.
- Before opening a PR that changes anything under `web/`, run `npm run check:layout` and follow the **check-layout** skill ([.claude/skills/check-layout/SKILL.md](.claude/skills/check-layout/SKILL.md)): it checks every screen on a phone and the fridge iPad, light and dark. Fix what it finds and look over the screenshots of the screens you changed.
- After changing `server/db/schema.ts`, run `npx drizzle-kit generate` and commit the migration.
- Don't edit `ops/`.
