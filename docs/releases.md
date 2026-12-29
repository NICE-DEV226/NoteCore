# Versions

What a version number means in NoteCore, what a version must pass before it goes out, and what is left before 1.0.

## What the number means

| Version | What it holds |
|---|---|
| **0.8.x** | One subject, finished from end to end, and the bugs found on the way. |
| **0.9.0** | Everything planned for 1.0 is there. From then on, only repairs. |
| **1.0.0** | Every point of [the last section](#10-is-ready-when) is true. |

After 1.0, NoteCore follows [semantic versioning](https://semver.org): the last number for repairs, the middle one for features, the first one when something you rely on changes.

An urgent repair (lost data, an app that does not start) goes out alone, at once, whatever the plan says.

## Before a version goes out

1. Its subject is finished. A half-done feature waits for the next version.
2. Someone has used the built app by hand, on a copy of real notes: every new gesture, then a tour of the other screens. This comes before the pull requests are opened, not after they are merged.
3. No known bug is left in what the version touches. The others are written down in the [issues](https://github.com/NICE-DEV226/NoteCore/issues).
4. The tests pass and the packages build for Windows, Linux and macOS.
5. The package has been installed over the previous version, and the notes are identical before and after.
6. The maintainer has worked with it for a few days.
7. The release notes say what changed for the person who uses it.

## The way to 1.0

| Version | Subject | Finished when |
|---|---|---|
| 0.8.2 | **Links** | Linking a note takes a few letters, a page shows who links to it, and renaming a note breaks nothing. |
| 0.8.3 | **Finding** | Tags can be suggested, renamed, merged and deleted. The search understands `#tag` and reads the text of PDFs. |
| 0.8.4 | **Remembering** | You can review one note or one folder, and see, correct or remove any card from a list. |
| 0.8.5 | **Simpler** | Fewer modes, settings and templates. The mind map takes you to the place you click. |
| 0.9.0 | **Freeze** | Nothing new. People outside the project use it, and what they report gets repaired in 0.9.x. |
| 1.0.0 | **Ready** | See below. |

The order can change with what users report. The number of versions can too: a subject that is not finished takes one more.

## 1.0 is ready when

- **Nothing gets lost.** No known bug can lose text, a file or review progress.
- **Nothing blocks.** Thirty days of daily use, on Linux and on Windows, without a bug that stops someone from working.
- **It explains itself.** Three people who have never seen NoteCore write a note, file it, link it, find it again, make a card and review it, without help.
- **It updates safely.** Every version since 0.8.0 updates to it and keeps everything.
- **It works for everyone.** Every action can be done from the keyboard, in English and in French, in the light and the dark theme.
- **It stays fast.** With 3,000 notes, typing, opening a note and searching show no delay.
- **You can leave with your notes.** A backup restored on another computer gives the same notes, and the Markdown export opens elsewhere.
