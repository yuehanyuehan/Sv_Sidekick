# Swedish Sidekick

A Chrome extension that helps you learn Swedish while you read on the web. Select a word on any page to see what it means in that sentence, keep the words you want to learn in a side panel, and take them with you as a Google Doc or a spreadsheet.

![Swedish Sidekick: a word selected on a Swedish article opens a small card with its meaning and an Add button, and the side panel lists saved words with translations and examples](docs/screenshot.png)

## What it does

- Select a Swedish word on any page and tap **Learn** to see its meaning in a small card, then **Add to my words** to keep it. For a longer selection, tap **Translate** to see it in English, or use the right-click menu to add straight away. You can also type a word into the side panel.
- Each word is looked up with the Claude API, using the sentence it came from: translation, what it means in that sentence, an example, the word type, and for verbs and nouns their forms. A word that belongs to a phrase (*ge* in *ge upp*) becomes a card for the phrase.
- An EN/SV switch in the header flips every card between English explanations and explanations in simple Swedish.
- Click a card to fold it to one line. The button next to EN/SV folds or opens them all.
- The speaker button reads the word aloud using your browser's built-in Swedish voice.
- **Sync to Google Doc** adds your words to a Google Doc you own, grouped by day (optional, needs a one-time setup, see below).
- **Export** downloads the whole list as a CSV file you can open in Excel, Numbers or Google Sheets. It needs no setup.
- Light and dark themes.

## Install

The extension isn't in the Chrome Web Store. You load it into Chrome yourself, which takes about two minutes.

1. Download the code: click **Code → Download ZIP** on this page and unzip it, or run `git clone https://github.com/yuehanyuehan/Sv_Sidekick.git`.
2. Put the folder somewhere it can stay. Chrome loads the extension from this folder every time, so don't delete or move it later.
3. Open `chrome://extensions` in Chrome and turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.
5. Click the puzzle icon in Chrome's toolbar and pin **Swedish Sidekick**, then click it to open the side panel.
6. Paste your Claude API key when the panel asks for it (see the next section).

To update later, download the new code into the same folder (or `git pull`), then click the reload icon on the extension's card in `chrome://extensions`. Your saved words stay.

Works in Chrome and other Chromium browsers with side panel support (Edge, Brave, Arc may differ).

## Your Claude API key

Lookups use your own Claude API key, so usage is billed to your own account. You need an account in the [Claude Console](https://platform.claude.com/), which is separate from a Claude chat subscription. A lookup is a small request to a fast model, so a few dollars of credit goes a long way, and you can set a monthly spend limit in the console.

The key is stored only in your browser on this device and sent only to `api.anthropic.com`. Step-by-step: [docs/API_KEY_SETUP.md](docs/API_KEY_SETUP.md).

## Google Doc sync (optional)

Sync to Google Doc signs in with Google, and Google only allows that for an extension ID it knows. Because an unpacked extension gets its own ID on each computer, **you need to create your own Google sign-in client and put its ID in `manifest.json`**. It's free and takes about ten minutes: [docs/GOOGLE_DOC_SETUP.md](docs/GOOGLE_DOC_SETUP.md).

If you skip this, everything else works, and **Export** gives you your words as a spreadsheet. Pressing Sync without the setup shows a sign-in error ("bad client id").

## Privacy

There is no server. Swedish Sidekick only talks to:

| Where | What is sent | When |
|---|---|---|
| Claude API (`api.anthropic.com`) | The word you look up and the sentence around it, with your API key | When you tap Learn, Translate or add a word |
| Språkbanken dictionary API (`spraakbanken4.it.gu.se`) | The word or phrase you add (no key, no sentence) | When you add a word, to get its forms from SALDO and example sentences from Lexin |
| Google Docs API | Your saved words | Only when you press Sync to Google Doc |

Your saved words, settings and API key live in Chrome's local extension storage on your device. Nothing is sent to the developer. The extension can read pages you visit (it needs that to show the Learn chip on selected text), but it only uses the text you select and the sentence around it. Pronunciation uses your browser's built-in speech voices. Fonts and the animation player are bundled, so nothing else loads from the network.

Removing the extension deletes its local data. Words already synced stay in your Google Doc.

## Troubleshooting

| What you see | What to do |
|---|---|
| The key card keeps coming back | The key was rejected. Check that you copied all of it and that it starts with `sk-ant-`. |
| Cards stay on "loading" or fail | Your API credit may be used up, or you may be rate-limited. Check the Claude Console. |
| Sync says "bad client id" or "OAuth2 not granted" | Google sign-in isn't set up for your copy. Follow [docs/GOOGLE_DOC_SETUP.md](docs/GOOGLE_DOC_SETUP.md), or use Export. |
| The speaker is silent | Add a Swedish voice in your operating system's speech settings. |
| The Learn chip doesn't show on a page | Chrome doesn't let extensions run on `chrome://` pages, the Web Store or some PDFs. Reload the page after installing or updating. |

## Project layout

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3) |
| `background.js` | Service worker: Claude lookups, key storage, Google Docs sync |
| `content.js`, `content.css`, `wordcase.js` | Runs on web pages: Learn chip, peek card, fold handle |
| `sidepanel.html`, `sidepanel.js` | Side panel: word cards, onboarding, settings, export |
| `assets/`, `lib/` | Welcome animation and its player (lottie-web light, MIT) |
| `fonts/` | Inter (SIL Open Font License) |
| `icons/` | Extension icons |
| `docs/` | Setup guides and product requirements |

## Documentation

- [API key setup](docs/API_KEY_SETUP.md)
- [Google Doc sync setup](docs/GOOGLE_DOC_SETUP.md)
- [Product requirements](docs/PRD.md)
- [Changelog](CHANGELOG.md)

## Contributing

Found a bug or something confusing? [Open an issue](https://github.com/yuehanyuehan/Sv_Sidekick/issues/new/choose) and describe what happened. This is a personal project and isn't taking pull requests. You're welcome to fork it and change your own copy under the MIT license.

- Never commit an API key, `.env` file or `.pem` key to your fork. The extension has no key in its source; users supply their own.
- If you set up your own Google client for sync, that client ID goes only in your own copy of `manifest.json`.

## License

[MIT](LICENSE). Word forms come from [SALDO's morphology](https://spraakbanken.gu.se/en/resources/saldom) by Språkbanken Text, University of Gothenburg, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Example sentences come from [Lexin](https://sprakresurser.isof.se/lexin/) by the Institute for Language and Folklore (Isof), served by Språkbanken, also under CC BY 4.0. Bundled third-party files keep their own licenses: Inter font ([SIL Open Font License](fonts/LICENSE-Inter.txt)) and lottie-web ([MIT](lib/LICENSE-lottie-web.md)).
