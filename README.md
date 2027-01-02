<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img alt="NoteCore" src="docs/assets/logo.svg" width="340">
  </picture>
</p>

# NoteCore

[![CI](https://github.com/NICE-DEV226/NoteCore/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/NICE-DEV226/NoteCore/actions/workflows/ci.yml)

A desktop app to write notes, find them again and remember what is in them. It works offline, without an account, and your notes stay on your computer in a format you can take anywhere.

**[Download](https://github.com/NICE-DEV226/NoteCore/releases/latest)** for Windows, Linux or macOS · [Install step by step](docs/installation.md) · [User guide](docs/using-notecore.md) · [Website](https://notecore-app.vercel.app)

<a href="docs/assets/demo.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/note-light.webp">
    <img alt="One minute in NoteCore: a note on photosynthesis is written, linked to another note and given a review card. Then a search, a review, the note filed in the suggested folder, and the memory view one month ahead." src="docs/assets/demo.webp">
  </picture>
</a>

One minute in the app, filmed in one take: write, link a note, make a card, search, review, file the note, see what you will still remember. [Open the video](docs/assets/demo.mp4) to pause or go back.

> NoteCore is in active development. The latest release is 0.8.3: [see what changed](docs/release-notes/v0.8.3.md).

## Write and see the result

You write in the formatted page itself. The file stays plain Markdown, but its symbols are not displayed. Tables, code, images, LaTeX formulas (turn them on in Settings › Text) and attachments up to 10 MiB all live in the note, and PDFs open without leaving the app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/note-dark.webp">
  <img alt="A note about network layers in NoteCore. Three words are highlighted as review cards, and a question with its answer sits in the text." src="docs/assets/note-light.webp">
</picture>

`Ctrl K` finds a note by its title, its content, its tags or the text of its PDFs, or runs any command. Notes can link to each other, and the checkboxes of all your notes are gathered on one Tasks page.

## Remember what you wrote

Select a word and turn it into a review card, or write a question and its answer. The card stays in the note: edit the sentence and the card follows.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/review-dark.webp">
  <img alt="A review card: the hidden word is revealed, with four answers from Again to Easy and the delay each one gives." src="docs/assets/review-light.webp" width="620">
</picture>

[FSRS](https://github.com/open-spaced-repetition/fsrs4anki/wiki/ABC-of-FSRS) picks the next date from your answers. On the home page, each card is a square that shrinks as you forget it, and a slider shows what will be left on a given day.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/memory-dark.webp">
  <img alt="The memory view set one month ahead: 77% remembered without review, with one row of squares per folder." src="docs/assets/memory-light.webp">
</picture>

## Keep things in order

Write first, file later. NoteCore compares a loose note with those you have already filed and suggests a folder. The comparison runs on your computer, and nothing moves until you agree.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sort-dark.webp">
  <img alt="Three unsorted notes, each with a suggested folder, how likely it is, and a Move button." src="docs/assets/sort-light.webp">
</picture>

To pass notes on, save them as a file or send them straight to a device on the same Wi-Fi, with a password if you like. No Internet needed.

## Where NoteCore is going

The aim is one place to capture, understand, learn and reuse what you know, whatever your field. Not built yet, in the order planned:

1. **Research.** Import a reference from a DOI or a BibTeX file, annotate a PDF, and cite the source in a note.
2. **Your notes on all your devices**, phone included, with sync you can choose to turn on.
3. **Writing together** in the same notes.
4. **Extensions and connections** to the tools you already use.

One rule will not change: your notes stay on your computer, readable offline and exportable, whether or not you use the rest.

[The vision](docs/vision.md) explains this order, and [Versions](docs/releases.md) lists what is left before 1.0.

Have a need or an idea? [Open an issue](https://github.com/NICE-DEV226/NoteCore/issues).

## Install

| System | File in the [latest release](https://github.com/NICE-DEV226/NoteCore/releases/latest) |
| --- | --- |
| Windows 10 and 11 | `…-windows-x64-setup.exe`, no administrator rights needed |
| Debian, Ubuntu 22.04+ | `…-linux-amd64.deb` |
| Arch, Manjaro | `…-x86_64.pkg.tar.zst` |
| Any other Linux | `…-linux-x86_64.AppImage`, one file to make executable and open |
| macOS (Apple Silicon and Intel) | `…-macos-universal.zip` |

Windows and macOS show a warning the first time, because the app does not carry a paid certificate. The [installation guide](docs/installation.md) says what to do and how to check the files.

To update, install the new version over the old one. Your notes live in a separate folder.

## Your data

Notes, attachments and review progress sit in one SQLite database, and you know [where it is](docs/installation.md#where-your-notes-are). You can back it up and restore it from the app, or export everything as Markdown with its files.

There is no telemetry. NoteCore goes online only to ask GitHub for the latest version number (you can turn this off), to download an update you accepted, to open a link or a remote image you clicked, and to install WebView2 on Windows if it is missing.

The interface is in English and French, and follows the language of your computer.

## Build and contribute

The interface runs on its own with sample data. You need Node 22.6 or later:

```bash
git clone https://github.com/NICE-DEV226/NoteCore
cd NoteCore/frontend
npm install
npm run dev        # http://localhost:5173
```

The full app also needs Go 1.27, Wails and, on Linux, WebKitGTK 4.1: see [Building NoteCore](docs/building.md). Before a pull request:

```bash
cd frontend && npm run check && npm test
cd ../backend && gofmt -l . && go vet ./... && go test ./...
```

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to report a problem or suggest a change.

## Documentation

- [User guide](docs/using-notecore.md): write, organize, review, share, troubleshoot
- [Installation](docs/installation.md): each system, updates, network and data
- [Design](docs/design.md): the rules of the interface and the studies behind them
- [Architecture](docs/architecture/ARCHITECTURE.md) and [technical decisions](docs/architecture) (in French)
- [Vision](docs/vision.md) and [versions](docs/releases.md): where the project is going, and the way to 1.0
- [Release notes](docs/release-notes)

## License

[Apache 2.0](LICENSE)
