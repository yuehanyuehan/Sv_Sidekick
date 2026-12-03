# Changelog

All notable changes to Swedish Sidekick.

## [Unreleased]

### Example sentences from Lexin
- When you add a word, Claude gets Lexin's senses for it (the learner dictionary from Isof), each with its example sentences, phrases included. If one of them uses the word with the same meaning as on the page, the card shows that dictionary sentence, with a capital letter and a full stop. Only when none fits does Claude write its own, as before.
- Lexin's compound lists ("vabb|dagar") are left out; only full sentences are offered.

### Footer wording
- The footer says "N not synced yet" instead of "N not sent yet", to match the Sync to Google Doc button.

### Word forms from a real dictionary
- When you add a word, its forms (en/ett, singular and plural, verb tenses) now come from SALDO, Språkbanken's open Swedish dictionary, instead of being written by AI. The AI note no longer shows for those words. SALDO is credited in the README.
- An inflected word finds its base form in the dictionary too (köpte → köpa, möss → mus).
- Phrases are kept. Select a phrase like "gick bort" and it gets the phrase's own forms (går bort, gick bort, gått bort). When the dictionary finds a phrase with the selected word in the page sentence (gick in "hon gick i pension"), Claude is told, so the card explains the phrase.
- Words the dictionary doesn't have (new slang, names), adjectives and adverbs work as before, with AI forms marked as unchecked. If the dictionary is slow or offline, the lookup goes ahead without it after 2.5 seconds.

### Smoother EN|SV flip
- While open cards turn over, their height eases to the new side's height over the same 0.6s, so the folded and open cards above and below glide instead of jumping. A card with Forms open eases from its old height too.

### Ready for others to try
- The README now walks a new user through installing the unpacked extension, getting a Claude API key, the optional Google Doc sync, Export, and what data goes where.
- New guide, docs/GOOGLE_DOC_SETUP.md, for creating your own Google sign-in client so Sync works on your copy.
- Removed three test screenshots from the project folder. .gitignore also skips packed extensions and editor folders.

### Click to fold word cards
- Click a word card to fold it to one line, and click it again to open it. A folded card shows the word and its type, plus the English on the EN side; in SV it shows only the word and its type.
- Clicking the speaker or remove button, a link or a field inside the card, or selecting text, doesn't fold it. The word itself can be focused with the keyboard and folded with Enter or Space.
- The speaker and remove buttons on a folded card show on hover.
- A new button in the header, between EN|SV and ⋯, folds every card, and then opens them all again. It has the same style as ⋯ and shows only when there are cards. Cards on screen fold or open with the same animation, in a short cascade from the top; the first card on screen keeps its place.
- Folded cards stay folded when the panel opens again (saved as `foldedIds`). New words arrive open.
- Switching EN|SV flips only open cards. Folded cards switch side at once. A card with Forms (More) open now flips too; before, it was rebuilt and changed without the animation.
- Folding and opening animate the card height (380ms) with the content fading, and the clicked card stays where it is in the list. A mouse click no longer leaves a focus ring on the word, the EN|SV switch or the fold-all button (Chrome carried it over from the word field).

### Calmer Google Doc
- The word list in the Doc uses one size, 11pt Inter. Hierarchy comes only from weight (medium for the word) and two colours (ink and one grey).
- Two columns with no lines and a 24pt gap between them (left column 168pt). Left: the word, with *en/ett* in grey before a noun and the base form in brackets after an inflected word (*köpte (köpa)*), and "≈ Liknar" under it. Right: the English, with the example under it in grey and the word itself in ink medium on a pale teal highlight.
- No type label. Words are separated by space instead of row lines.
- Day headings are 11pt semibold ink with space above and no rule. The year shows only for other years.
- The newest day is at the top, right under the title, and within a day the newest words come first. Days already in the Doc stay where they are.
- A day sent in an earlier layout gets a new section in this one.
- The word inside the example is no longer matched to the article *en/ett*.

### Google Doc layout
- Send to Google Doc writes each day as a heading with a thin ink line, then a two-column list with no visible grid. On the left is the word in Inter Medium with its type, en/ett and "form of" in grey. On the right, the first line has the English and Liknar, and the second line has the example sentence.
- The only teal is a pale highlight on the word inside its example, found the same way as in the panel (saved form, base form, listed forms, then a shared stem).
- New Docs are named "Swedish Sidekick" and open with "Swedish words" and one grey line, without the old tip.
- A day that already has a table in the old four-column layout gets a new section in the new layout. Older days are left as they are.

### Welcome animation
- The first onboarding screen opens with the "Prickhopp" animation in place of the "Välkommen!" line and the heading. The mark lands, the name slides in, and the two dots turn into umlauts and hop over the e's before going home. It plays once and holds on the name.
- The header hides its "Swedish Sidekick" name on that screen, so the name only shows once. A hidden heading keeps the screen named for screen readers.
- Light and dark versions follow the theme. With reduced motion it shows the last frame. The player is lottie-web's light build, bundled in lib/ (MIT), so nothing loads from the network.

### Peek flow clean-up
- The Learn chip shows the Sidekick dots instead of a +, so it no longer reads as "save". Only "Add to my words" carries a +.
- Adding an inflected word keeps it on its own card. When its dictionary form is already saved ("strypte" when "strypa" is in the list), the card is built from that word's lookup, so there's no new call, and the page card for "strypte" needs no call either.
- After Add, the card shows "Added" for a moment and closes on its own. "In my words" and "Open in panel" show when you look up a word that's already saved.
- The "Enter to add · Esc" hint is gone. Enter and Esc still work, and the Add button's tooltip mentions Enter.
- Errors on the page card are body text with a small red dot, and "Open side panel" and "Try again" are outlined buttons.
- Buttons follow three tiers: a solid pill for the main action, an outlined pill for secondary actions, and underlined text only within a line of text. The API key Save button is a pill, and Try again under a failed explanation is an outlined pill.
- The chip and the cards open at the end of the selection's last line, not the middle of a multi-line selection.
- "Recently looked up" is removed.
- Panel cards whose full lookup fails keep the meaning from the peek card, with one quiet line ("Details didn't load · Try again"). API key problems show only in the banner at the top; cards just say "Waiting for your API key".
- Send to Google Doc only sends words that have their meaning, so the Doc never gets empty rows. The footer says "2 not ready yet" while some are loading.
- The SV rows (Är, Liknar, Sägs, Ton) are inline, the same as Liknar on the page card.
- The page handle appears whenever the panel is closed, also with Chrome's own close button. It can be turned off in the ⋯ menu ("Page handle when closed").

### Peek card, and the panel is your saved list
- Select a Swedish word on any page (up to three words) and tap the **+ Learn** chip: a small card opens under it: the word, en/ett, its type, a short English meaning, "form of" and Liknar. "Add to my words" (or Enter) puts it in the panel; × or Esc closes it. A longer selection shows a "Translate" chip instead, so selecting a sentence to copy it never starts a lookup. Tapping it shows only the English translation, without repeating the selection, and with nothing to add.
- Nothing is looked up until you tap a chip. A word that already has a full lookup (it is or was in the panel) fills the card from that, with no call. Otherwise the card uses a small, fast lookup. The full lookup (forms, example, Swedish rows) runs only when a word is added, and the panel card shows the peek's meaning while it loads.
- Every word in the panel is saved: Send to Google Doc and Export take the whole list. The bookmark and its ribbon are gone; × still removes a word with Undo.
- Words already in your Google Doc show a quiet "Sent" tag. The footer reads "14 words · 3 not sent yet".
- The header has a fold button: it closes the panel and leaves a slim handle on the right edge of web pages, with the Sidekick mark. On hover the tab turns teal and the mark's two dots peek out; clicking the handle opens the panel again. (Chrome draws the side panel itself, so the handle can't sit on the panel.)
- The right-click menu reads "Add "…" to my words" and adds straight to the panel.
- The card is drawn in a closed shadow root, so a page's own CSS can't change it, and it follows the panel's light or dark theme.

### Send error can be closed
- The "Couldn’t send to Google Doc" message in the footer has a × next to Try again. Closing it hides the message and puts focus back on Send to Google Doc.

### New icon
- The Å icon is replaced by "Swiped over": two umlaut dots with a teal highlighter swipe across their lower half, on an ink tile. Its two ends are cut at different angles, like a chisel-tip marker.
- The manifest now declares the extension and toolbar icons (16, 32, 48 and 128 px), so Chrome shows the mark instead of a generic letter. The panel header and onboarding logo use the same mark.

### Swedish side and switch
- The header switch shows EN and SV side by side with the current one filled; one tap still flips it.
- The SV side of a card is Swedish throughout: böjning av, word-type tags (substantiv, verb, adjektiv, adverb, uttryck), Mer/Mindre, Böjningar, Visa engelska, Bestämd form and Swedish verb-form names.
- Forms open from a "Forms" toggle with the rows right under it. An (i) replaces the Unverified tag: "Written by AI, not checked against a dictionary."

### Mono Night (teal)
- The aurora look is gone: flat background with no colour pools, a plain border under the header, solid cards and a solid ink logo tile. Light uses zinc greys on white; dark is near-black with dark cards and a quiet 1px stroke.
- Teal is the one accent: the saved ribbon, the SV switch, focus rings and a Mono Night highlighter stroke over the example word.

### Small letters
- Saved words are written in small letters, like in a dictionary, even when they come from a headline in capitals or the start of a sentence. Abbreviations of 2–4 capitals (EU, SVT, NATO) keep their capitals, including inside compounds (EU-kommissionen). Words already saved are converted once when the panel opens.
- Names and proper nouns keep their capital letter (Stockholm, Försäkringskassan): the word lookup returns how a dictionary writes the word. Words looked up before this are looked up once more to get it.

### Scrollbar
- The panel's scrollbar follows the theme: a thin rounded thumb on a clear track, so dark mode no longer shows a white system scrollbar.

### Bookmark ribbon
- Unsaved, the bookmark is the plain outline icon to the left of the speaker button. Saving turns it into a narrow, long teal-to-violet aurora ribbon that drops from the card's top edge over the icon's place. Unsaving lifts the ribbon and the icon comes back.

### Smaller card type
- The word on a card is 18px (was 20px). Swedish text and the example are 14px (was 15px), the English gloss 13px (was 14px), and small notes 12px (was 12.5px).
- The word in the example sentence is Medium (500) with its teal underline, no longer bold. The word in Sägs is Medium too.
- The Liknar / Sägs / Ton labels are in sentence case, not all caps.
- The Enter hint in the add-word field is a small circle with an up arrow. It fills in once you type, and clicking it adds the word. The separate Learn button is gone.
- Every line height now comes from the design system's type tokens, including the add-word tip, the Forms rows and the Unverified tag.

### Aurora Mesh
- New look: monochrome ink on a faint, static teal and violet mesh, with slightly translucent cards. Dark cards have a very thin teal rim. The logo tile and a hairline under the header use the teal-to-violet aurora gradient.
- Inter throughout. The word on a card is Inter SemiBold 20px (was Bold 22px).
- Teal replaces green for saved and connected states.
- First-run onboarding: Welcome (highlighter demo), Connect (the key is checked before it's saved), then the empty panel with a first-word tip and a one-time coach mark on the level switch. People who already have a key skip it.
- The + opens a slide-down "Type a Swedish word…" field with a Learn button, and turns into ×.
- New words show a "Looking up…" skeleton card, then glow once when the explanation arrives.
- Word cards follow card B: the word and its type, an English gloss (EN) or Swedish rows Liknar / Sägs / Ton (SV), "form of", and an example with the word underlined. The header EN/SV switch flips every card in 3D and the card height follows. The sentence, its translation, the explanation, forms and word parts sit under "More".
- The bookmark on each card saves it; "Add to deck" is gone. The footer reads "Google Doc" and "Export N saved".
- The list ends with "That's the whole list. N words, bra jobbat!" and a small sparkle.
- Lookups also return the Swedish rows. Words saved earlier are looked up again the first time SV is shown.
- The empty panel is a tip card: "Highlight any Swedish word on a page".
- On web pages, saved words get a teal highlighter stroke, and the Learn chip is frosted white and sits under the selection.

### Changed
- Lookups now use the Claude API instead of Google's Gemini API. Model: `claude-haiku-5-5`, set by the `CLAUDE_MODEL` constant in `background.js`.
- The API key is sent in a request header and no longer in the web address.
- The API key is stored under a new name (`claudeApiKey`). Everyone who used the earlier build will see the key banner once and must paste a Claude key.
- Host permission for the Google AI service replaced with `https://api.anthropic.com/*`.
- Key banner text and placeholder now refer to a Claude API key (`sk-ant-…`).
- Side panel redesign: neutral black-and-gray palette for light and dark themes, with green and red kept for deck add/remove states.
- Word cards have a clearer hierarchy: larger word, medium-weight translation, secondary definition, and a soft example block with the word in bold.
- Word-type chips are small, lowercase and softly tinted (noun, verb, adjective, adverb, phrase).
- "Add to deck" is a quiet outline button; words in the deck show a green "Added to deck" button.
- Loading cards show a skeleton shimmer instead of dots.
- Footer shows how many words are in the deck, and its buttons are disabled when the deck is empty.
- The key banner is now a "Connect Claude" card with a link to get a key.
- Empty state reads "No words yet" and shows the "+ Learn" button.

### Added
- Words saved from a page keep the sentence around them (`context`) and the page title and URL (`source`). The sentence is sent with the lookup, and the card shows the sentence and an "In this sentence" explanation. Words typed in by hand and words saved before this change work as before.
- Cards show a short message instead of loading forever when a lookup fails: missing key, rejected key, out of credit (with an "Add credit" link to the API console billing page), monthly spend limit, rate limit, service busy, no internet, or an unreadable answer. Each message has a Retry button.
- Pressing the speaker when the device has no Swedish voice shows a one-line note saying how to add one.
- Lookups return one structured result (`unit`, `phrase`, `base_form`, `word_type`, `meaning`, `definition`, `example`, `context_explanation`, `forms`, `word_parts`). Cached results from earlier versions still display, and the Google Doc sync still gets translation, explanation and word type.
- Cards keep meaning and the saved sentence up front; the explanation, example and source page sit behind a "More" toggle.
- Phrases: a multi-word selection is looked up as one phrase, and a single word that belongs to a larger phrase or particle verb in its sentence (for example *ge* in *ge upp*) becomes a card for the phrase, with "You selected *ge*" and that word's own meaning underneath. If the phrase is already saved, the saved card is shown instead.
- Forms: an inflected word shows "Form of *base word*". Verbs list infinitive, present, past, supine (*har* + supine) and imperative; nouns show *en*/*ett*, singular and plural, with the definite forms in a collapsed detail. Compound words show their parts as buttons that look each part up. Forms come from the language model for now and are labelled **Unverified**; `docs/tests/forms-review.md` is the list for a Swedish speaker to check.
- Level setting (Beginner, Intermediate, Advanced) under the header, saved in extension storage. Every card explains the word in Swedish at that level ("In this sentence" for saved sentences, "Explanation" otherwise). Beginner also shows the English; Intermediate shows the word's English but hides the English of the explanation; Advanced shows only Swedish. "Show translation" reveals the English in one tap at every level. Changing level regenerates only the explanation (and keeps explanations already made for other levels); saved cards are not changed.
- "Translate sentence" on cards with a saved sentence: one tap shows the whole sentence in English, plus a line for each phrase or idiom in it. The translation is saved with the card.
- Saving a word that is already in the list shows the saved card (it pulses in the side panel, and the page button says "Already saved") instead of doing nothing. The saved sentence is kept.
- A rejected key (invalid or unauthorized) re-shows the key banner instead of leaving the card loading.
- Theme choice is remembered between sessions.
- Visible keyboard focus rings, and reduced motion when the system asks for it.

### Fixed
- Lookup requests no longer send `temperature`, which Claude Haiku 5.5 rejects; they use low effort and schema-checked JSON output (`output_config.format`) instead of stripping code fences.
- Adverbs were labelled with the verb colour because "adverb" contains "verb".

### Removed
- Old Gemini keys stored under `apiKey` are deleted on startup.

### Known gaps
- Pronunciation still depends on a Swedish voice being installed on the user's system; the extension can only point this out.
