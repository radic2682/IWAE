<p align="center">
  <img src="public/iwae-logo.png" width="96" alt="IWAE logo">
</p>

<h1 align="center">IWAE: PDF notes woven to their source</h1>

<p align="center">
  <strong>Interwoven Writing and Evidence</strong><br>
  Read your PDFs, highlight what matters, and turn it into notes that always link back to the exact spot in the source.
</p>

<p align="center">
  <img alt="Version 0.2.20" src="https://img.shields.io/badge/version-0.2.20-2563eb">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24c8db">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca">
  <img alt="Platform: Windows (macOS coming soon)" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20soon-0078d4">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-16a34a">
</p>

<p align="center"><a href="https://sunhong.dev/en/apps/iwae/">Website</a> · <a href="README.ko.md">한국어</a></p> <!-- release-scan-allow: the author publishes this blog address on purpose -->

<p align="center">
  <img src="docs/images/hero.gif" width="900" alt="Selecting a sentence in a paper to get a memo in the note pane, scrolling away and clicking the memo to jump back, splitting the pane with Ctrl+B % to open a second paper, and switching to the light theme and back">
</p>

> **Status:** alpha. Reading, memos, notes and storage work well, but the interface and file formats may still change.

## Why IWAE

Most PDF readers open one file at a time and leave the organizing to your file manager. Reference managers organize well, but they want metadata and keep your files in their own library. IWAE sits in between.

- **Your folder is the library.** Open any folder (a **Vault**) and its PDFs and Markdown files appear as they are on disk. Nothing is imported or locked in.
- **Highlight, and the memo is already there.** Select a sentence and a memo opens in the note, joined to the highlight by a line. Click the memo later and the PDF jumps back to that sentence.
- **Read side by side.** tmux-style panes (prefix key: `Ctrl+Space` recommended, `Ctrl+B` default), screens and sessions, dragging tabs and panes, and tabs you can pull out into a new app window. A note is a tab too, so it sits in a pane beside the document.
- **Yours, and local.** Everything is stored in your Vault folder. Only text you choose to translate with a cloud service, or an external AI you connect yourself, ever leaves your PC.

<p align="center">
  <img src="docs/images/split-view.png" width="900" alt="IWAE with a folder tree on the left, two papers side by side in panes and a note pane on the right whose memos are joined to the highlights by connector lines">
</p>

## Quick start

1. [Install IWAE](#install) and open it. Choose **Start with an example** to get a Vault with example documents, or **Open my folder** to use your own (an empty folder gets the example too). On the first run IWAE also asks for a prefix key. `Ctrl+Space` is recommended and preselected; choose **Later** to keep the default, `Ctrl+B`.
2. The example opens for you: **IWAE User Guide**, a tutorial PDF, and the **Tour of IWAE** note sit side by side on the same color channel. Click a memo card in the note and the PDF jumps to the sentence it was written for.
3. A short tour starts on the first run. It follows the real loop: highlight, memo card, color channel, region capture, format bar, panes, prefix key, search, menu and translator. Run **Getting started** again from the command palette (`Ctrl+K`) any time. After an update, **What's new tour** shows what changed.
4. Every chapter of the guide has a “Try it” box that you do on the same PDF: highlight a sentence, capture a figure, translate a paragraph. Then add a memo of your own.

<p align="center">
  <img src="docs/images/tour.gif" width="900" alt="The Getting started tour on the first run: the User Guide and the example note side by side, then a welcome card, the highlighted sentence, its memo card, the color channel dot and region capture explained one by one">
</p>

The guide ([PDF](public/sample-vault/iwae-manual.en.pdf), [한국어 PDF](public/sample-vault/iwae-manual.pdf)) is 12 pages and starts with a one-page summary. Every feature is listed in [docs/FEATURES.ko.md](docs/FEATURES.ko.md) (Korean only).

## Features

### Organize your Vault

- A folder tree of the Vault: PDFs and Markdown files in their real folders, with new folder, rename, move, refresh and drag-in import.
- Open several Vaults one at a time; the page and tabs you left open come back on the next start.
- **Library view:** a table of every document with paper details (title, authors, year) that you can edit in place, sort, star and group into collections. Details are filled from the PDF or Crossref, and you can copy a BibTeX citation.
- **Versions:** group the draft, revised and final files of one document and switch between them.
- **Import from GitHub:** bring in a folder of Markdown documents; the toolbar tells you when there are new commits.

<p align="center">
  <img src="docs/images/library.gif" width="900" alt="Expanding the library, switching between cards and a table, filtering to recently opened documents, and opening a paper from its card">
</p>

Right-click a document, choose **Group with another file as versions…**, and pick the other file. A version chip then appears in the top row to switch versions, and **PDF tools → Compare text with another version** lists what changed line by line.

<p align="center">
  <img src="docs/images/versions.gif" width="900" alt="Grouping a PDF and its revised copy as versions, switching versions from the top row, and comparing the text of the two versions in PDF tools">
</p>

### Read side by side

- Every document gets a tab, and tabs live in **panes**. Panes split the tmux way: press the prefix key (`Ctrl+Space` recommended, `Ctrl+B` default), then `%` or `"` to split, arrow keys to move, `z` to zoom and `x` to close. The “⋯” menu in a pane head and the command palette (`Ctrl+K`) do the same. The pane head also has zoom and close buttons.
- A **screen** is a set of panes (templates: Reading, Note left, Compare). The ＋ in the screen tabs makes a blank screen at once; right-click it for the templates. A **session** saves several screens under a name. **Floating panes** sit over the screen.
- Drag tabs like browser tabs: reorder, move to another pane, **drop on a pane edge to split**, **drag out into a new app window**. Dragging a pane head swaps or moves panes. A PDF dropped from outside the app opens in the pane under the cursor instead of being imported.
- While the prefix key is pending, a chip in the top row shows it. Prefix then `?` opens the key list, and `c` makes a new screen, which gets its own tab in the top row.
- The color dot in a pane head is its **color channel**. Panes with the same color are linked, so a highlight in a document pane and its memo in a note pane are joined by a line. The line also reaches panes that are not side by side (stacked, diagonal or further away); far lines stay faint until you point at the memo or its highlight.
- **New window** (`Ctrl+Shift+N`) is a second app window on the same session. Changes sync live and are merged, never overwritten.
- Single page, two- or three-page spreads, continuous scroll, fit width, fit page, rotation, dark-mode color inversion.
- Hover a link or a reference such as `Table 5` or `Section 3.2` to preview it; click to jump and go back with the mouse back button.

<p align="center">
  <img src="docs/images/tab-drag.gif" width="900" alt="Reordering tabs, dragging a tab to a pane edge to split the view, moving a tab into another pane's tab strip, and docking one to the bottom edge">
</p>

<p align="center">
  <img src="docs/images/workspace.gif" width="900" alt="Splitting a pane with Ctrl+B and a double quote, opening a paper in the new pane, creating a new screen with Ctrl+B c, going back with Ctrl+B p, dragging a pane head to swap two panes, and opening the key list with Ctrl+B ?">
</p>

### Highlight, memo, and jump back

Select text and a memo opens in the note. The memo is linked to its highlight by a connector line that crosses panes and takes the highlight's color. Click the memo and the PDF returns to the spot. Opening a note from the left bar when only one pane is shown puts it as a tab in that pane.

<p align="center">
  <img src="docs/images/memo.gif" width="900" alt="Selecting a sentence in a PDF, writing a memo for it in the note pane, scrolling away, then clicking the memo to jump back to the highlighted sentence">
</p>

| Tool | What it does |
| --- | --- |
| Select text | Highlight text and open a memo for it in the note. |
| Region capture | Box a table or figure and add it to the note as an image, resizable afterwards. With no note open it shows a notice instead of opening one. |
| Highlight | Paint passages in your own named colors (up to eight) without writing a memo. |
| Box memo | Attach a memo box in the page margin, connected by a line. |
| Text box, pen, line, arrow, shapes, eraser | Write and draw directly on the page. The eraser also removes highlights and box memos. |

Box a chart or table to add it to the note as an image, with your description:

<p align="center">
  <img src="docs/images/region.gif" width="900" alt="Choosing region capture, boxing a bar chart in the PDF, and the chart appearing in the note with a description">
</p>

### Notes that stay linked

A note is built from blocks, and one note can mix memos from several PDFs and Markdown files. A note is a tab like any other, so it opens in its own pane, scrolls on its own and has its own zoom. Drag memo blocks onto another note pane to move them, or hold `Alt` when you drop to link them. `Ctrl+Shift+M` opens or closes a note beside the document. Memos, Markdown and PDF text boxes, and canvas text share one **format bar**. The grip at the far left of the top bar tools floats the whole toolbar, for PDFs, Markdown and notes alike, and it stays where you put it until you dock it back.

<p align="center">
  <img src="docs/images/memo-drag.gif" width="900" alt="Two note panes side by side: dragging a memo card into the other note with a drop line, then Alt-dragging another card to link it, marked with a link badge">
</p>

- **Memo:** your comment with its sources underneath; click a source to jump to it. A memo can hold several sources, including captured regions.
- **ID and title (tickets):** give any memo a free-form ID such as `REQ-01` and a title, which is handy for tracking requirements. IWAE suggests the next number and warns about an ID already used in the note. Type an ID at the start of a memo and it turns into the ID badge.
- **Section** groups the blocks under it; collapse it or drag it as one unit. **Text** is free writing with bold, lists, tables and code.
- Select several blocks (Ctrl+click or Shift+click) and drag them together.
- **A note per PDF:** each PDF can have its own notes, listed under it in the left bar, with a note switcher in the note tab title.
- **Wide note view:** drag the note pane wide and the cards are centered in a wide column. Region pictures in cards stop at a sensible size instead of growing with the pane.
- **Minimap:** turn on a VS Code style minimap from the note to see the whole note and jump around. It is off by default.

<p align="center">
  <img src="docs/images/ticket.gif" width="900" alt="Adding the ID SLEEP-01 and a title to a memo, then giving the next memo the suggested ID SLEEP-02 and a title">
</p>

### Left bar: explorer, outline, thumbnails, tools, search

- **Explorer:** documents and notes of the Vault.
- **Outline:** the table of contents and your bookmarks.
- **Thumbnails:** page previews with a rectangle showing what is on screen.
- **PDF tools:** a set of tools that unfold in place (below).
- **Search:** this document, or every document in the Vault. File names, folders, PDF text and Markdown content in one place; a result opens at the matching passage. Pages without a text layer are read locally with the bundled PaddleOCR models and cached per file.

<p align="center">
  <img src="docs/images/search.gif" width="900" alt="Searching the whole Vault for the word canopy and opening the first result at the matching passage">
</p>

The left bar, the note pane and the library each zoom separately with Ctrl+wheel (80 to 150%, 100% is the default).

### PDF tools

Everything runs on your PC. Most tools can apply to the original or write a copy.

| Group | Tools |
| --- | --- |
| Text | OCR (recognize scanned text); compare the text of two versions |
| Annotations | Import existing annotations from the PDF; save a PDF with annotations (your highlights, memos and drawings flattened into the pages); save with sensitive info removed (the covered text is really deleted) |
| Pages | Edit pages (reorder, rotate, remove, insert from another PDF; highlights follow their pages and the original is backed up first); extract pages; split by chapters; merge; delete blank pages; auto-fix sideways and upside-down scans |
| Layout | Add page numbers, add watermark, crop margins, N-up, compress |
| Export | Export pages as PNG, text to Markdown, save unlocked copy of a password-protected PDF |

<p align="center">
  <img src="docs/images/pdf-tools.gif" width="900" alt="Running Add page numbers as a copy from PDF tools, then briefly opening the page editor">
</p>

### Translation

Translate a selection without replacing the original text. Each source line in a note also has a small translate button that shows the translation under it. The **translator** is a panel over the app window. Open or close it with the translator button in the top row or the prefix key followed by `w`.

<p align="center">
  <img src="docs/images/translate.gif" width="900" alt="Translating a selected sentence into Korean, then pressing the translate button on a memo to show the translation under its source">
</p>

- **Local:** Ollama on your own PC. Nothing leaves the machine.
- **Cloud:** Google Translate (no key), Azure Translator, DeepL, OpenAI, Anthropic or Gemini. The selected text is sent to the service you choose. API keys are kept in the operating system's credential store.
- **Translation cache:** a text translated once into the same language is reused from storage, without another request. Turn it off or clear it in **Settings → Translation**. Translations stay in the Vault's `.iwae` folder.

### Markdown

Markdown files open in tabs next to your PDFs, with headings, tables, code, task lists and an outline. Highlights, memos and region captures work the same way as in a PDF, and the memos go into the same notes.

<p align="center">
  <img src="docs/images/markdown.gif" width="900" alt="Selecting a list item in a Markdown file and writing a memo for it in the note">
</p>

### Themes and colors

- Light, dark or follow the system, with four built-in color schemes.
- Any accent color you like, with a contrast check.
- **Your own themes:** set eight base colors per brightness and the rest is derived; live editor with preview and contrast warnings; export and import themes as files.
- **Your own highlight colors:** up to eight named colors.
- Interface size, Korean or English, and six Markdown document themes.

<p align="center">
  <img src="docs/images/themes.gif" width="900" alt="Changing brightness, color scheme and accent color, then trying colors in the new-theme editor">
</p>

### Safe by design

- Undo and redo for highlights, drawings and memo notes, merged so another window's changes survive.
- Atomic saves with a journal, earlier states kept for a limited time, conflicting edits kept side by side, and a trash folder.
- Automatic backup of the whole Vault as a zip on the schedule you pick.
- Updates are checked, signature-verified, and installed only after you confirm.

### Working with AI agents

IWAE has no built-in chat. Instead it lets an external agent (for example Claude Code) work with your Vault through a local [MCP](https://modelcontextprotocol.io) server.

1. Turn it on in **Settings → External AI connection**. It is off by default.
2. Run the command shown there once, for example:

   ```bash
   claude mcp add --transport http iwae http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"
   ```

The agent can search the Vault (`search_vault`), read pages as text or as images (`read_page`, `page_image`), point you to a passage (`show_location`), and add, change or remove memos and notes (`memo_*`, `note_*`). It cannot modify your PDF files. The server listens on `127.0.0.1` only, requires the token, and rejects requests that come from a web browser.

## Keyboard shortcuts

On macOS use `⌘` instead of `Ctrl`. The full list is in **Settings → Shortcuts & mouse**.

| Keys | Action |
| --- | --- |
| `Ctrl+Shift+P` / `Ctrl+K` | Command palette (commands, PDF tools and documents) |
| Prefix key (`Ctrl+Space` recommended, `Ctrl+B` default) | Next key: `%` `"` split, arrows move, `z` zoom, `x` close, `c` new screen, `n` `p` switch screens, `f` floating panes, `w` translator, `?` key list |
| `Ctrl+Shift+N` | New window |
| `Ctrl+,` | Settings |
| `Ctrl+F` / `Ctrl+Shift+F` | Find in this document / search all documents |
| `Ctrl+Shift+L` | Expand or collapse the library |
| `Ctrl+Tab` / `Ctrl+W` | Next tab / close tab |
| `Ctrl+Shift+M` | Open or close a note beside the document |
| `Ctrl+\` | Change the number of panes (1, 2, 3) |
| `Ctrl+G` | Go to page |
| `Alt+←` / `Alt+→` | Back / forward through document jumps (also the mouse back and forward buttons) |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `T` `P` `L` `A` `R` `O` `X` `E` | Text box, pen, line, arrow, rectangle, ellipse, redact, eraser (`Esc` turns the tool off) |
| Right button + drag | Mouse gestures: ↓ bottom, ↑ top, ← back, → forward, ㄴ close tab, ㄱ reopen closed tab |

## Your data and privacy

```text
your-vault/
├── *.pdf, *.md       your documents, left as they are
├── Notes/*.iwnote     notes (Korean vaults use 노트/)
└── .iwae/            highlights, bookmarks, indexes, translation cache, sessions, history, trash
```

- IWAE is local-first. Documents, highlights, notes, search indexes and the translation cache live in your Vault folder. Copy, back up or sync it with any tool.
- **What can leave your PC:** the text you select when you translate with a **cloud** provider you chose, the update check, and requests from an external AI agent only after you turn that connection on yourself (it listens on `127.0.0.1` only). Local translation and OCR never leave the machine.
- Cloud API keys are kept in the operating system's credential store, not in the Vault.

## Install

Installers are published on the [Releases](https://github.com/radic2682/IWAE/releases) page.

**Windows**

- `IWAE_<version>_x64-setup.exe`: recommended. Installs for the current user.
- `IWAE_<version>_x64_en-US.msi`: for managed deployment.
- The installer is not code-signed yet, so Windows SmartScreen may say "Windows protected your PC" on the first run. Click **More info → Run anyway**. Every update is still verified with IWAE's own signature before it installs.

**macOS** (12 or newer, Apple silicon and Intel)

- A Mac installer is not published yet; it will come with a later release. Until then you can [build from source](#build-from-source) on a Mac.
- Builds are not notarized by Apple yet, so the first launch shows a warning. Open **System Settings → Privacy & Security** and click **Open Anyway** once.

**Updates:** release builds check for updates, verify the signature, and install only after you confirm. Settings → Updates controls automatic checks and pre-downloading.

## Build from source

You need Node.js 22 or newer, the Rust stable toolchain, and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) (on Windows: Microsoft C++ Build Tools and WebView2).

```bash
git clone https://github.com/radic2682/IWAE.git
cd IWAE
npm ci
npm run tauri dev
```

`npm run dev` starts a browser-only preview of the interface. Opening files, rendering PDFs and other desktop features need the Tauri app.

| Command | Purpose |
| --- | --- |
| `npm run tauri dev` | Run the desktop app in development mode |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript type check |
| `npm run build` | Type-check and build the frontend |
| `npm run test:e2e` | Browser and visual regression tests (Playwright) |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust tests |
| `node scripts/build-sample-manual.mjs` | Rebuild the tutorial PDFs in `public/sample-vault/` from `docs/manual/` (needs Edge or Chrome) |
| `npm run release:check` | Check release prerequisites |
| `npm run release:build` | Build the installers |
| `npm run release:local` | Build, verify and publish a release from this PC (see below) |

### Releasing from this PC

Releases are built locally on Windows and uploaded with the GitHub CLI (the release workflow only runs manually).

1. Bump the version in `package.json`, commit, then tag and push: `git tag v<version>` and `git push origin v<version>`. The script never creates or pushes tags; the tag must point at HEAD and the working tree must be clean.
2. Put the signing secrets in `C:\Workspace\.iwae-release\release.env` (outside the repo; override the location with `IWAE_RELEASE_ENV`), one `KEY=VALUE` per line: `TAURI_SIGNING_PRIVATE_KEY` (or `TAURI_SIGNING_PRIVATE_KEY_PATH` pointing to a key file), `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (may be empty) and `IWAE_UPDATER_PUBLIC_KEY`. These are the same values stored as GitHub secrets. Values already set in the environment win, and secrets are never printed.
3. `npm run release:local -- --dry-run` shows the plan and what is missing. `npm run release:local` runs the tests, builds, verifies and collects everything into `dist-release/v<version>/` together with `latest.json`.
4. Add `--publish` to create the GitHub release (`--clobber` to overwrite an existing one). `--mac-dir <folder>` adds a Mac build (`*.dmg`, `*.app.tar.gz`, `*.app.tar.gz.sig`); without it the release is Windows-only and Mac users will not get the update.

Release notes live in `docs/releases/`.

## Technology

| Layer | Technology |
| --- | --- |
| Desktop shell | Tauri 2, Rust |
| Interface | React 19, TypeScript, Vite |
| PDF | PDFium (native) |
| OCR | PaddleOCR.js, ONNX Runtime Web |
| Tests | Vitest, Testing Library, Playwright, Rust tests |

```text
src/            interface (app, pdf viewer, core logic, i18n, styles)
src-tauri/      native side (storage, PDF, translation, search index, MCP server)
scripts/        release, installer, OCR checks and the tutorial PDF build
docs/manual/    tutorial PDF sources (Korean and English)
docs/releases/  release notes
```

## Contributing

Issues and focused pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the checks to run before a pull request, and [SECURITY.md](SECURITY.md) to report a vulnerability. Questions go to [Discussions](https://github.com/radic2682/IWAE/discussions); the [FAQ](docs/FAQ.md) and the [roadmap](docs/ROADMAP.md) answer the common ones.

## License

MIT. Third-party components and bundled assets are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
