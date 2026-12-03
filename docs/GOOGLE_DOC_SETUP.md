# Setting up Google Doc sync

**Sync to Google Doc** writes your words into a Google Doc in your own Google Drive. It signs in with Chrome's built-in Google sign-in, and Google only allows that for an extension it knows. So when you load Swedish Sidekick yourself, you create a free Google sign-in client for your copy and put its ID in `manifest.json`. This takes about ten minutes and you only do it once.

You don't need this to use Swedish Sidekick. Without it, **Export** gives you all your words as a CSV spreadsheet.

## 1. Find your extension ID

1. Load the extension (see the [README](../README.md#install)).
2. Open `chrome://extensions` and find Swedish Sidekick. Copy its **ID**, a string of 32 letters like `abcdefghijklmnopabcdefghijklmnop`.

The ID depends on the folder you loaded. If you move or rename the folder and load it again, the ID changes, and you need to update the client in step 4.

## 2. Create a Google Cloud project

1. Go to the [Google Cloud console](https://console.cloud.google.com/) and sign in with the Google account whose Drive you want the Doc in.
2. Create a new project, for example "Swedish Sidekick". No billing account is needed.
3. Open **APIs & Services → Library**, search for **Google Docs API** and click **Enable**.

## 3. Set up the consent screen

1. Open **Google Auth Platform** (also listed as **OAuth consent screen**). Click **Get started** if it asks.
2. App name: anything, for example "Swedish Sidekick". Support email: your own address.
3. Audience: **External**.
4. Under **Audience → Test users**, add your own Google address (and the address of anyone else using your copy). While the app is in Testing, only these accounts can sign in. That's fine for personal use.
5. Under **Data access**, add the scope `https://www.googleapis.com/auth/documents` (Google Docs API, "See, edit, create, and delete all your Google Docs documents").

## 4. Create the client

1. Go to **Google Auth Platform → Clients** and click **Create client**.
2. Application type: **Chrome Extension**.
3. Name: anything.
4. **Item ID**: paste your extension ID from step 1.
5. Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.

## 5. Put the client ID in the extension

1. Open `manifest.json` in the extension folder.
2. Replace the value of `"client_id"` inside `"oauth2"` with your client ID. Leave `"scopes"` as it is.

   ```json
   "oauth2": {
     "client_id": "YOUR-CLIENT-ID.apps.googleusercontent.com",
     "scopes": ["https://www.googleapis.com/auth/documents"]
   }
   ```

3. Save the file, then click the reload icon on Swedish Sidekick's card in `chrome://extensions`.
4. Open the side panel and click **Sync to Google Doc**. Google asks you to choose your account. Because the app is unverified and in Testing, it shows a warning: click **Continue** (it's your own app). Allow access to Google Docs.

The first sync creates a Doc called "Swedish Sidekick" in your Drive, and later syncs add only the words that aren't there yet.

If you update the extension with `git pull` or a new ZIP, keep your client ID in `manifest.json` (a new ZIP overwrites it, so paste it in again).

## What the extension can do with this access

The `documents` scope lets the extension create and edit Google Docs. It only creates its own Doc and writes to that Doc. It doesn't read your other files or your Drive.

You can remove its access any time at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Troubleshooting

| What you see | What it means |
|---|---|
| "bad client id" | The `client_id` in `manifest.json` isn't a Chrome Extension client for this extension ID. Check steps 4 and 5, and that the Item ID matches the ID in `chrome://extensions` now. |
| "Access blocked" or "has not completed the Google verification process" | Your Google account isn't a test user. Add it in step 3.4. |
| "Google Docs API has not been used in project … or it is disabled" | Enable the Google Docs API (step 2.3). It can take a few minutes to take effect. |
| Sync worked before, now asks you to sign in again | Google can expire sign-ins for apps in Testing after about a week. Sign in again. |
