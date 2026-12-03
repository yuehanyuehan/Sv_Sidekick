# Setting up your Claude API key

Swedish Sidekick uses your own Claude API key to look up words. You pay only for what you use, billed to your own account. Each lookup is a small request to a fast model, so a few dollars of credit lasts a long time.

## Get a key

1. Create an account in the [Claude Console](https://platform.claude.com/). This is separate from a Claude chat subscription (Pro or Max doesn't include API use).
2. Add a small amount of credit to the account.
3. Set a monthly spend limit, so a mistake or leak cannot cost you more than you expect.
4. Open [API keys](https://platform.claude.com/settings/keys), click **Create key** and copy it. It starts with `sk-ant-` and is shown only once.

## Add it to the extension

1. Open the Swedish Sidekick side panel.
2. Paste the key into the **Connect Claude** card at the top and click **Save**.
3. Look up a word to confirm it works.

## Where your key goes

- It is stored only in your browser on this device.
- It is sent only to the Claude API when you look up a word.
- It is not sent to the developer and not stored in your Google Doc.

## Good practice

- Treat the key like a password. Do not share it or paste it into other sites.
- If you think it has leaked, delete it in the Claude Console and create a new one.
- Check your usage in the console from time to time.

## Troubleshooting

| What you see | What to do |
|---|---|
| The key banner keeps coming back | The key was rejected. Check that you copied all of it, and that it is a Claude key (`sk-ant-…`), not a key from another service. |
| Cards stay on "loading" | Your credit may be used up or you may be rate-limited. Check the Claude Console. |
| The speaker button is silent | Your system may have no Swedish voice installed. Add one in your operating system's speech settings. |
