# Your own widgets and features

This folder is for your fork. Whatever you put here shows up in the app by itself, and updates to Tackboard never touch it, so pulling them in stays easy.

## Add a widget

```bash
npm run new:widget -- countdowns "Countdowns"
npm run dev
```

That makes `custom/countdowns/` with a working widget. Open the app and it's on the Overview if there was a free spot. If not, tap **+**, then **Edit Widgets**, and add it. Then change `CountdownsWidget.tsx` to show what you want.

- Import what you need from `../../web/src/kit.ts`: `useShell` (the time, switching screens, opening sheets), `useQuery`, `put` and friends (the API), `useAppData` (the people), `WidgetHeader`, `Sheet`, form controls and icons.
- Put the content in `<div className="widget-body">`, which scrolls when there's more than fits.
- The widget gets its size as `shape`: `'single'`, `'wide'` or `'tall'`.
- For styles, add a `.css` file and import it from `feature.tsx`. The app's colours are variables like `var(--accent)`, which follow light and dark.
- Never change the widget's `id` once it's in use: it's how the Overview remembers where the widget goes.

To remove a widget for good, delete its folder.

## Save things on the server

Add `custom/countdowns/server.ts`. It's found when the server starts.

```ts
import { Hono } from 'hono';
import { getSetting, jsonObject, setSetting, type ServerFeature } from '../../server/kit.ts';

export default {
  id: 'countdowns', // same as the folder
  routes: ({ db }) =>
    new Hono()
      .get('/countdowns', (c) => c.json(getSetting(db, 'countdowns.list', { items: [] })))
      .put('/countdowns', async (c) => {
        const list = await jsonObject(c);
        setSetting(db, 'countdowns.list', list);
        return c.json(list);
      }),
} satisfies ServerFeature;
```

In the widget, that's `useQuery('/countdowns')` to read and `put('/countdowns', …)`, then `invalidateAll()`, to save. Every path starts with the feature's id.

A server feature can also have:

- **`tables`**: SQL for tables of its own, such as `['CREATE TABLE countdowns (id INTEGER PRIMARY KEY, title TEXT)']`. Each script runs once. To change a table later, add another script to the end of the list. Don't edit `server/db/schema.ts` for this: your migrations would clash with the ones in updates.
- **`dealStores`**: grocery stores to read deals from. [docs/adding-a-grocery-store.md](../docs/adding-a-grocery-store.md) walks through one.
- **`start(ctx)`**: work that runs in the background. It's called once when the server starts, and can return a function that stops it. Do nothing when `ctx.config.preview` is true.
- **`personRemoved(ctx, personId)`**: clears what would keep acting on someone removed in Settings.

## More than a widget

A feature can also have its own screen, a tab, a Settings group and an entry in the **+** menu. [docs/features.md](../docs/features.md) describes them all. They work the same here.

## Check it

- `npm run check` runs the type check, all tests (yours too: `custom/**/*.test.ts`) and the build.
- `npm run check:layout` looks at every widget at every size on a phone and an iPad, in light and dark. To give yours sample data, or to open a sheet it wouldn't find, add `custom/<id>/layout-check.ts`:

```ts
import type { LayoutCheck } from '../../scripts/layout-check-types.ts';

export default {
  id: 'countdowns',
  seed: async ({ api }) => void (await api('PUT', '/countdowns', { items: [{ title: 'Summer holiday', date: '2030-07-01' }] })),
} satisfies LayoutCheck;
```
