# The "Groceries" Apple Shortcut

Apple Notes has no API, so the shopping list reaches a shared note through a Shortcut on each iPhone (and the fridge iPad, if you want the button to work there too). The **Send to Notes** button on Meals → Shopping List opens `shortcuts://run-shortcut?name=Groceries`, which runs it.

The Shortcut downloads the current shopping list (the dates picked under Meals → Dates; Monday to Sunday unless changed) as plain text, one item per line, and appends it to the note. The text has the items still to buy in aisle order (produce, meat, dairy, pantry, frozen, bakery, other), then the extras. Ticked items, items marked **Have it**, and pantry staples are left out.

It's a one-time setup per device.

## Before you start

- Find the server's address, the one you open the app at (the Tailscale one, `https://<pc-name>.<tailnet>.ts.net`). Below it's written as `https://<server>`.
- Make sure the shared grocery note exists in Notes and is shared with everyone who shops. Give it an easy name, such as **Groceries**.
- Open `https://<server>/api/meals/shopping/export.txt` in Safari on the phone once. It should show the current shopping dates' items (or a blank page if nothing is planned). If it doesn't load, the phone can't reach the server, and the Shortcut won't either.

## Build the Shortcut

1. Open **Shortcuts** and tap **+** to make a new Shortcut.
2. Rename it to exactly **Groceries** (tap the name at the top → Rename). The app opens it by this name, so the spelling and capital G matter.
3. Add the **Text** action and type `https://<server>/api/meals/shopping/export.txt` into it.
4. Add **Get Contents of URL**. It takes the Text from step 3 as its URL. Leave the method as **GET**.
5. Add **Append to Note**.
   - Tap **Note** and pick the shared grocery note.
   - Tap the text field and choose **Contents of URL** (the output of step 4).
6. Optional: add **Show Notification** with "Groceries added to Notes" so you know it ran.
7. Tap **Done**.

The first time it runs, Shortcuts asks whether **Groceries** may connect to your server and use Notes. Tap **Always Allow** for both, so later runs need no taps.

To send other dates than the current ones, add `?start=YYYY-MM-DD&days=N` to the address in step 3. Usually you won't need this: it follows the dates saved in the app.

## Use it

1. In the app, go to **Meals → Shopping List**, tick off anything you already have, and add extras.
2. Tap **Send to Notes**. Shortcuts opens, runs **Groceries**, and the lines appear at the bottom of the note.

## Tip: make the lines checkable

The items arrive as plain lines, not a checklist. To turn them into one in Notes, select the new lines (tap and hold the first, drag to the last) and tap the **checklist** button (the circle with a tick) in the toolbar above the keyboard. Then you can tick items off in the store.

## If it doesn't work

- **"Shortcut not found"** when tapping Send to Notes: the Shortcut isn't named exactly `Groceries` on this device.
- **An empty append:** nothing is planned for the week and there are no extras, or everything is ticked off.
- **An error about the URL:** check the address works in Safari (see "Before you start"). The phone needs Tailscale switched on, as it does for the app.
