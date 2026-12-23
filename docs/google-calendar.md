# Connecting Google Calendar

This takes about 25 minutes, once. Until it's done, the app shows **demo data** (the orange badge at the top).

Tackboard doesn't come with a Google sign-in of its own: each household makes its own free Google Cloud "client", so the app talks to Google as you and nobody else is in between. That's what steps 2 and 3 are.

## 1. Make a shared "Family" calendar

1. In Google Calendar (on a computer), go to **Other calendars → + → Create new calendar** and name it **Family**.
2. Open its **Settings and sharing → Share with specific people → Add people**, add the Google account of everyone else in the house, and give them **Make changes to events**.
3. Optional: they can share their own calendars with you the same way (**See all event details**), so those can also show on the fridge.

Everyone can now add events to "Family" from the Calendar app on their phone. On iOS, add your Google account under Settings → Calendar → Accounts, then turn on the Family calendar. Those events show up on the fridge.

## 2. Create a Google Cloud project (gives the app permission to read and write your calendar)

1. Go to https://console.cloud.google.com/ and sign in with **your** Google account.
2. Use the project picker at the top to choose **New project** and name it `Tackboard`.
3. Go to **APIs & Services → Library**, search for **Google Calendar API**, and click **Enable**.
4. Go to **Google Auth Platform** (or **OAuth consent screen**) → **Get started**:
   - App name: `Tackboard`. User support email: you.
   - Audience: **External**.
   - Contact email: you. Agree to the policy and click **Create**.
5. Give Google the web pages it asks for. **Publish app** stays greyed out until the Branding page has a home page and a privacy policy, even for an app only you use. GitHub can host both for free:
   - On GitHub, create a **public** repository named `<your GitHub username>.github.io`. If you already have one, use it, but put the pages in a folder so they don't replace your site, and add that folder to the addresses below.
   - Read [index.html](google-pages/index.html) and [privacy.html](google-pages/privacy.html) from this repo's `docs/google-pages` folder. They describe Tackboard as it comes, so change them if your copy uses Google data differently. Then upload both with **Add file → Upload files**.
   - After a few minutes, check that `https://<username>.github.io/` opens. If it doesn't, go to the repository's **Settings → Pages**, choose **Deploy from a branch**, and pick `main`.
   - In Google Cloud, go to **Google Auth Platform → Branding**, fill these in, and save:

     | Field | Value |
     |---|---|
     | Application home page | `https://<username>.github.io/` |
     | Application privacy policy link | `https://<username>.github.io/privacy.html` |
     | Application terms of service link | leave empty |
     | Authorized domains | `<username>.github.io` (not just `github.io`) |

   Skip the logo. If Google asks you to prove you own the domain, use the HTML file method in [Search Console](https://search.google.com/search-console) and upload its file to the same repository.
6. **Audience → Publish app → Confirm**, so the status shows **In production**.
   ⚠️ This step matters. In "Testing" mode, Google expires the app's access every 7 days and the fridge quietly stops updating. You don't need to submit for verification.
   If you connected before publishing, connect again afterwards: a sign-in made in Testing mode keeps its 7-day limit. Google can take a few hours to apply the change; if Settings still shows an end date after reconnecting, wait and reconnect once more.
7. **Clients → Create client**:
   - Application type: **Desktop app**. Name: `Tackboard server`.
   - Click **Create**, then copy the **Client ID** and **Client secret**.

## 3. Give the IDs to the server

On the computer running Tackboard, create a file called `.env` in Tackboard's data folder. On a Windows install made with the `ops` scripts that's `%USERPROFILE%\skylight\data\.env` (in Notepad, choose "All files" when saving so it doesn't become `.env.txt`). Started with `npm start`, it's `data/.env` inside the project, or in the folder `DATA_DIR` points at.

```
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
```

Then restart the app. On the Windows service, from the repo folder:

```powershell
.\ops\restart.ps1
```

(Anywhere else, stop `npm start` and run it again.)

## 4. Connect

1. **On the computer running Tackboard**, open http://127.0.0.1:3000/#/settings and press **Connect Google Calendar**. (Use your port if you changed `PORT`.) This has to be done on that computer, in its own browser, because Google sends the browser back to `127.0.0.1` afterwards.
2. Pick your account. Google warns **"Google hasn't verified this app"**. That's expected for a personal app you made yourself: click **Advanced → Go to Tackboard (unsafe)**.
3. Allow access to your calendars. You'll land back on Settings with "Google Calendar connected."

## 5. Choose what shows

On the Settings screen (fridge or phone):

- **Shown / Hidden**: which calendars appear. Family and your main calendar are on by default.
- **Everyone / a person's name**: who a calendar belongs to, which controls the person dot on its events.
- **Make default**: where events added on the fridge go. Pick **Family**.
- Under **People**, check everyone's name and colour.

## If something goes wrong

- **The orange "Demo data" badge is still there:** the server didn't find the IDs. Check that the file is really named `.env`, not `.env.txt`, then restart the app.
- **"Access blocked: Tackboard has not completed the Google verification process":** the app is still in Testing mode. Do steps 2.5 and 2.6 (**Audience → Publish app**), then connect again. You should get the "hasn't verified this app" warning instead, which you can click past.
- **"Calendar disconnected" at the top of the screen:** Google no longer accepts the sign-in. Open Settings on the computer running Tackboard and press **Reconnect**. If this happens every week, the app is still in Testing mode (see step 2.6).
- **Settings says Google will end the sign-in on a date:** the sign-in has a time limit, almost always because the app was in Testing mode when you connected. Do steps 2.5 and 2.6, then press **Reconnect**. The date goes away once the connection is permanent.
- **It still disconnects now and then:** Google also ends a sign-in if you remove Tackboard's access from your Google account, if it goes unused for six months, or if the same client is connected more than 100 times.
- **To disconnect,** use Settings → Disconnect. You can also revoke access entirely at https://myaccount.google.com/permissions.
