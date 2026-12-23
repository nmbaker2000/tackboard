---
name: check-layout
description: Check that Tackboard looks right on a phone (375×812) and the fridge iPad (1080×810), light and dark, before opening a PR. Use before any PR or commit that changes anything under web/ (components, CSS, a feature's screens or sheets), when finishing a feature request, or when asked to check mobile, iPad or layout.
---

# Check the layout on phone and iPad

Tackboard is used on a fridge iPad (landscape) and on iPhones. Layout bugs keep slipping through because a change
looks fine at one size: tab bars running off the screen, ingredient fields squeezed to a sliver, a text box drawn
on top of a menu. This check catches those before a PR.

## 1. Run it

```bash
npm run check:layout
```

It builds the app, runs it on port 3199 on a throwaway database with awkward sample data, and visits every screen
at phone and iPad size in light and dark mode. Every screen means every view, every tab inside a view, the sheet
behind each view's **+** button, the recipe sheet, Edit Widgets, and every widget at every size. It uses the Chrome or Edge already installed.

- `--no-build` skips the build when `dist/web` is current (right after `npm run check`).
- `--only=meals` limits it to views whose id contains `meals`, for a quicker loop while fixing.

It exits non-zero when it finds a **problem**:
- the page scrolls sideways, or something runs off the edge of the screen
- a text box or menu squeezed under 44px wide
- text spilling out of its box
- two controls drawn on top of each other, or a control sitting on top of text
- a console error

**Warnings** (tap targets under 44px on a phone or 56px on the iPad) don't fail the run, but fix them on screens
you touched.

## 2. Fix every problem

Each problem names the screen, device, theme and element, for example:

`✗ meals › Shopping List [phone light] controls overlap: input.search-input "Add an extra item" and select.shopping-servings …`

Fix it in CSS, usually inside a `@media (max-width: 760px)` block next to the feature's other styles (see
`web/src/features/meals/meals.css`). Common causes:
- a flex child missing `min-width: 0`
- a grid using `1fr` where it needs `minmax(0, 1fr)`
- fixed widths that don't add up on a 375px screen

Then run it again, with `--only=` while iterating. Don't change `scripts/layout-audit.ts` to silence a real
problem. If you're sure it's a false alarm, fix the audit narrowly and say so in the PR.

## 3. Look at the screenshots

The audit can't see blur, poor contrast, cramped or awkward layouts, or text too small to read across a kitchen.
`layout-report/report.md` lists every screen, and the PNGs sit beside it. Open the screenshots of **every screen
your change touches**, on phone and iPad and in both themes. Read them as images, and ask:

- Is everything readable at a glance? On the iPad, from across the kitchen?
- Do tap targets look big enough to hit with a thumb?
- Does it still look like the rest of the app in dark mode?
- Does anything look cramped, misaligned, or cut off by an ellipsis where the text matters?

Fix what you find and run the check again.

## 4. Keep the check useful

- **A new feature** with screens that only show something once there's data: add sample data to `seed()` in
  `scripts/check-layout.ts`, so its screens aren't just empty states. Make it awkward: long names, many rows.
- **A feature in `custom/`** brings its own `layout-check.ts` with sample data and steps (see `custom/README.md`), instead of editing the script.
- **A new sheet** that isn't behind a **+** button (for example, opened by tapping a card): add a step that opens
  it, like the recipe-sheet step in `scripts/check-layout.ts`.

## 5. In the PR

Add a short "Layout check" line to the PR body: the number of screens checked, that there were no problems, and
anything you fixed or judged from the screenshots.
