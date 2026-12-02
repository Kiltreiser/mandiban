# 鬼話 GuiHua · Ghost Talk

A horror-flavoured Taiwan Mandarin vocabulary trainer with spaced repetition. Traditional characters, Taiwan (MOE) readings, zhuyin or pinyin. Runs in any modern browser and installs as an app on Android. Works offline once loaded.

## Using it

- **Exorcise** is your daily session: words that are due come first, then a few new words a day. Each new word is shown to you before you're quizzed on it.
- **Quick 5** is a short session for low-energy days.
- Learned words you miss come back as **ghosts** 👻. Clear them in later sessions, or all at once in a **boss fight**.
- The **注 / pīn / —** button at the top right switches the reading aid between zhuyin, pinyin and off.
- **Grammar:** new material alternates between a word and a sentence pattern. Pattern cards are tested by filling a gap (the wrong options are the usual confusions: 不/沒, 的/得/地, 又/再…), by building the sentence from shuffled pieces, and by reading or hearing it. Vocabulary with example sentences also gets fill-the-gap questions once you know it.
- **Pause** a deck to keep it out of your daily sessions while you focus on something else.

### Install on Android
Open the site in Chrome, then use the menu (⋮) and choose **Add to Home screen** or **Install app**.

### Audio
Audio uses your device's built-in voices. For a Taiwan accent:
- **Android:** Settings → Text-to-speech → Google speech engine → install **Chinese (Taiwan)**.
- **Windows:** Settings → Time & language → Speech → add **Chinese (Traditional, Taiwan)**. Chrome and Edge also include online Taiwan voices.

### Moving between devices
Progress is stored in each browser. Use **Settings → Export backup** on one device and **Import backup** on the other. Backups from the original single-file 鬼話 page also import.

## Decks

Built-in decks live in [`decks/`](decks/) and are listed in [`decks/index.json`](decks/index.json). The app picks up changes to them automatically and keeps your progress.

| Category | Decks |
|---|---|
| 恐怖 · Horror | First Frights (A1–A2), Haunted House (A2–B1), Taiwan Ghost Lore (B1), Scream Lines (phrases) |
| 句型 · Grammar & Patterns | Basics (A1), Building Up (A2), Out and About (everyday Taiwan) |
| 學校 · School | Classroom language |
| 家與狗 · Home & Dogs | Household and dog words |
| 桌遊 · Pathfinder | Tabletop RPG terms |
| 寫作 · Writing | Writing and fiction terms |

Readings were checked against the Ministry of Education's 重編國語辭典修訂本. Tone changes on 一 and 不 aren't marked: words are shown with their dictionary tones, as Pleco and the TOCFL lists do.

### Adding your own

In the app, **Add decks** accepts a file, a link, or pasted text:

- **Tab- or comma-separated** text, one word per line. A header row is optional. Columns:
  `hanzi  pinyin  english  example  example_pinyin  example_english  notes  level`
- Only `hanzi` is required. Pinyin can use tone marks (`kǒngbù`), tone numbers (`kong3bu4`) or zhuyin (`ㄎㄨㄥˇ ㄅㄨˋ`).
- Optional first lines set the deck details:
  ```
  # name: 恐怖 5 · Film Night
  # category: 恐怖 · Horror
  # emoji: 🎬
  # description: Words mined from 咒
  ```
- **Grammar cards**: set `type` to `pattern` and make `hanzi` a whole example sentence. Extra columns:
  `pattern` (e.g. `S + 還沒 + V`), `pattern_english`, `cloze` (the part to blank; `因為…所以` makes two gaps), `distractors` (wrong answers, separated by `/`), `chunks` (the sentence in 3–5 pieces for word-order practice, separated by `/`), `alt_order` (other correct orders, written out, separated by `/`). See [`decks/grammar-1.tsv`](decks/grammar-1.tsv).
- **Pleco** flashcard exports, JSON (`{"name": "...", "cards": [{"hanzi": "...", ...}]}`) and old GuiHua rows (`["鬼","guǐ","ghost"],`) also work.
- **Links** can be raw GitHub files, Gists, or a Google Sheet published as CSV. Linked decks get an **Update from link** button.
- Importing into an existing deck, or re-importing a deck under the same name, keeps your progress.

The **🤖 AI formatting prompt** button gives you a prompt to paste into Claude or another AI along with any word list (a textbook unit, a film's vocabulary, etc.). The AI then returns it in this format.

To add a deck to the built-in set, put the `.tsv` file in `decks/`, add it to `decks/index.json`, and check it:

```bash
node tools/check-decks.mjs
```

## Development

Plain HTML, CSS and JavaScript modules. There's no build step and nothing to install. To run it locally:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

- `js/pinyin.js`: pinyin/zhuyin parsing and conversion. Run the tests with `node tools/test-pinyin.mjs`.
- `js/deckio.js`: deck import and export.
- `js/srs.js`: scheduling (review gaps of 1, 3, 7, 14, 30, 60, 120 and 240 days), XP and streaks.
- `js/app.js`: the interface.
- `sw.js`: offline cache. Bump `VERSION` when adding new app files.

Hosted with GitHub Pages: Settings → Pages → Deploy from a branch → `main` / root.
