Ledger — Notes & Diary
A handwriting notebook + daily diary app: pen/highlighter/eraser drawing, multiple
notebooks with multiple pages, a dated diary with optional sketches, autosave on
your device, and one-tap backup to Google Drive.
No account, no backend, no build step — it's plain HTML/CSS/JS.
What "backup to Drive" actually does
There's no way for a small self-contained app like this to silently push data to
your Drive account in the background — that needs a Google sign-in + API access,
which means a real backend and an OAuth review from Google.
Instead, the Backup button does the next best thing: it packages all your
notebooks and diary entries into one file and opens your phone's normal share
sheet — where Google Drive is one of the apps you can tap. One tap after
that, and the file is in your Drive. Same button also falls back to a plain
download if your browser doesn't support file sharing.
Your notes also autosave to the device itself on every stroke, so day-to-day you
don't need to think about backup at all — it's there for whenever you want an
off-device copy.
Restore does the reverse: pick a previously exported `.json` file and it
replaces what's on the device.
Step 1 — Put it online (required — phones won't install a `file://` page)
Easiest free option, no coding:
Create a free GitHub account if you don't have one, and a new repository.
Upload every file in this folder (`index.html`, `manifest.json`, `sw.js`,
`icon-192.png`, `icon-512.png`, `app.js`) to the repo root.
In the repo, go to Settings → Pages, set the source branch, save.
GitHub gives you a URL like `https://yourname.github.io/ledger/`. That's your
live app.
(Netlify Drop or Vercel work too, if you'd rather drag-and-drop the folder.)
Step 2 — Use it as an app right away (no `.apk` needed)
Open that URL on your Android phone in Chrome → menu → Add to Home screen.
It installs like a real app: its own icon, full screen, works offline. For most
people this is the whole job done.
Step 3 — If you specifically want a `.apk` file
Go to pwabuilder.com on any browser.
Paste your GitHub Pages URL and let it scan the site.
Choose Android → Generate Package.
It hands you a signed `.apk` (and an `.aab` for the Play Store) built from
this exact app.
That's it — no Android Studio, no SDK, nothing installed on your end.
Notes on the data
Everything is stored in the browser's local storage on your phone, as vector
strokes (not images), so it stays small even with lots of pages.
Clearing your browser's site data / uninstalling the app deletes it — that's
exactly why the Backup button exists. Get in the habit of tapping it now and
then, especially before switching phones.
