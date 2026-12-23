# Adding a feature

Everything the app does beyond the shell (clock, nav bar, Settings, the Overview grid) is a **feature**: Calendar, Chores, Weather and Today are all built this way. A feature is a folder. The app finds it on its own, so adding one doesn't mean editing `App.tsx`, the nav or the Overview.

**Making something for your own fork?** Put it in `custom/<id>/` and start with [custom/README.md](../custom/README.md). It's the same kind of feature, in a folder that updates never touch. The steps below are for features in the main repo.

A feature can provide any of these:

| Piece | What it is | Example |
|---|---|---|
| `widgets` | A panel on the Overview's 2×2 grid. Families add, move, resize, swap and remove widgets on the Overview itself (**+** → Edit Widgets). | Today, Up Next |
| `views` | A screen of its own at `#/<id>`, optionally with what the **+** button does there. | Chores; Calendar's Day/Week/Month |
| `nav` | A tab in the top bar: a plain label, or a custom component. | Chores; Calendar's expanding tab |
| `addActions` | An entry in the Overview's **+** menu. | New Event, New Chore |
| `settings` | A group in Settings, between People and Overview. | Google Calendar, Weather |
| `header` | Something next to the date in the top bar. | Weather |
| `notice` | A message above every screen while something needs attention; renders nothing otherwise. | Calendar's "reconnect" |
| `setup` | An optional step in first-run setup, after "Who lives here?". | Weather, Google Calendar |

## Checklist

Say the feature is `countdowns`.

### 1. Web: `web/src/features/countdowns/feature.tsx`

```tsx
import { defineFeature } from '../types.ts';
import { CountdownsWidget } from './CountdownsWidget.tsx';

export default defineFeature({
  id: 'countdowns', // same as the folder name
  widgets: [
    {
      id: 'countdowns', // saved in the Overview layout, so never rename it
      title: 'Countdowns',
      description: 'Days until the next big things',
      size: 'single', // or 'wide' (a row) or 'tall' (a column): what it gets when it's added, if there's room
      order: 30, // default position: free quadrants fill down the left column, then the right (Today is 10, Up Next 20)
      component: CountdownsWidget,
    },
  ],
});
```

That's all it takes to get a widget on the Overview. Everything else for the feature goes in the same folder.

### 2. Web: the widget

A widget renders **inside** its panel, so start with the header and leave out the `<section className="panel">`:

```tsx
import { WidgetHeader } from '../../components/WidgetHeader.tsx';
import { useShell } from '../../shell.tsx';

export function CountdownsWidget() {
  const { now } = useShell();
  return (
    <>
      <WidgetHeader title="Countdowns" />
      <div className="widget-body">…</div>
    </>
  );
}
```

`widget-body` fills the rest of the panel and scrolls when there's more than fits. A widget can be any of the three sizes, so check it at each; it's told which one it has as the `shape` prop (`WidgetProps`), if it wants to show more when it has room.

If a widget throws, only that widget is replaced with "isn't working right now", and it tries again every minute. The rest of the screen carries on. The same goes for a feature's screen, nav tab, header, sheets and Settings group.

`useShell()` gives every view, widget and sheet:

- `now`: the current time (ticks every second).
- `go(view)`: switches screens.
- `params`: the query string of the current `#/view?…` URL.
- `openSheet(close => <MySheet onClose={close} />)`: opens a modal sheet on top of any already open. Sheets close by themselves when the screen changes.

To open another feature's sheets, use its helpers. For example, `openEvent`/`openAddEvent` live in `features/calendar/sheets.tsx`, and `openChoreSheet` in `features/chores/sheets.tsx`. Give your own feature a `sheets.tsx` like those when its sheets need opening from more than one place.

For data, use `useQuery('/countdowns')` from `web/src/api.ts`. It caches for offline use, polls, and refetches after any `invalidateAll()`. Call `invalidateAll()` after every write.

### 3. Web: a screen and a tab (optional)

```tsx
views: [{ id: 'countdowns', component: CountdownsView, fab: { label: 'Add countdown', run: (shell) => openCountdownSheet(shell) } }],
nav: { order: 30, label: 'Countdowns', view: 'countdowns' }, // Calendar is 10, Chores 20
addActions: [{ label: 'New Countdown', order: 30, run: (shell) => openCountdownSheet(shell) }],
```

Views take no props: read what they need from `useShell()`. Leave out `fab` and the **+** button hides on that screen.

If a new household should be offered something once, when they first open the app, add a step to first-run setup. Usually it's the same component as the feature's Settings group. It must save as it goes and be skippable:

```tsx
setup: { order: 30, title: 'Countdowns', description: 'Add the dates your family is counting down to.', component: CountdownsSettings },
```

### 4. Server: `server/countdowns/routes.ts` (only if it stores data)

```ts
import { Hono } from 'hono';
import type { Db } from '../db/index.ts';

export function countdownRoutes(db: Db['db']) {
  const app = new Hono();
  app.get('/countdowns', (c) => c.json(/* … */));
  return app;
}
```

Then add one line to `server/features.ts`:

```ts
{ id: 'countdowns', routes: ({ db }) => countdownRoutes(db) },
```

Routes are mounted under `/api`. Start every path with the feature id (`server/features.test.ts` checks this, and that no two features share a path). Put types the server and web app both use in `shared/countdowns.ts`.

`server/http.ts` has what routes need, so don't write your own: `errorHandler('countdowns', 'Countdown request failed')` for `app.onError`, `HttpError` to throw (or extend) for a message and status the family should see, and `idParam`, `dateParam` and `jsonObject` for checking input. Day strings (`YYYY-MM-DD`) and their helpers (`ymd`, `parseYmd`) are in `shared/dates.ts`, for the server and the web app alike.

**People:** who lives in the house is `getPeople(db)` from `server/people.ts`, and `useAppData().people` / `personById(id)` in the web app. Store a person as their `id`, never their name. People can be added and removed in Settings, so:

- `personById` returns nothing for someone who's been removed. Show their old records without a name ("Someone") rather than failing.
- If the feature stores something that would keep *acting* on a removed person (an assignment, a reminder, a subscription), give its line in `server/features.ts` a `personRemoved` that clears it. History of what someone did can keep the id.

```ts
{ id: 'countdowns', routes: ({ db }) => countdownRoutes(db), personRemoved: ({ db }, personId) => new CountdownStore(db).unassign(personId) },
```

**Storage:** for a handful of values, use `getSetting`/`setSetting` from `server/settings.ts` with a key like `countdowns.list`. For real records, add tables to `server/db/schema.ts`, run `npx drizzle-kit generate`, and commit the new migration in `server/db/migrations/` (`server/db/migrations.test.ts` fails if you forget, or if two branches made the same migration number). Look at `server/chores/` for a store, routes and tests.

**Asking an AI:** `ai.askJson(prompt, validate)` from `server/ai/index.ts` asks whichever AI the household set up and gives back checked JSON. Don't call `server/claude/` directly, and make the feature useful without an AI. See [ai.md](ai.md).

**Background work:** give the feature's line a `start`. It runs once when the server starts and can return a function that stops it. Check `config.preview` first.

**Notifications:** to send a push to someone's phone, take `push` from the feature context and call `push.notify([chore.personId], { title, body, url: '/#/countdowns' })` (`null` instead of the list for everyone). It sends nothing in a preview or in tests; see `server/notifications/push.ts`. Anything that runs on a timer must take `{ preview }` and not start in one, like `startChoreReminders`.

### 5. Tests and the gate

- Put pure logic (sorting, grouping, date math) in a plain `.ts` file next to the components, with a `.test.ts` beside it. See `features/today/plan.ts`.
- Server routes get a test like `server/chores/routes.test.ts`, run against an in-memory database.
- `npm run check` must pass.
- `npm run check:layout` must pass too: it opens every view, tab and **+** sheet on a phone and the iPad, light and dark, and flags anything off-screen, squeezed or overlapping (see the check-layout skill in `.claude/skills/`). Give a new feature some sample data in `seed()` in `scripts/check-layout.ts` so its screens get checked with content in them. (The sample household there is two people, Alex and Sam: use `alex.id` and `sam.id`.) `web/src/features/registry.test.ts` checks the real registry. A clashing feature, view or widget id, or a nav tab pointing at a missing view, fails here, before it can reach the fridge.

## Rules of thumb

- **Stay inside the feature folder.** Shared building blocks (`components/`, `dates.ts`, `api.ts`, `data.tsx`) can be imported freely. Importing another feature's exported helpers (its `sheets.tsx`, hooks, item components) is fine too. If you find yourself editing `App.tsx`, `MainNav.tsx` or `OverviewView.tsx` for a feature, the framework is missing something: add that to the framework instead.
- **Fridge first:** tap targets of at least 56px, readable from across the kitchen. Reuse the existing classes (`panel-header`, `title-2`, `upcoming-list`, `empty-state`, `row`, …) so it looks like the rest of the app in both light and dark mode.
- **Ids are forever:** widget ids are saved in people's Overview layout, and view ids are URLs. Rename the title, never the id.
- **New widgets appear automatically** for everyone, in a free quadrant if there is one (otherwise they start off). Set `defaultEnabled: false` for something people should add for themselves in Edit Widgets.
