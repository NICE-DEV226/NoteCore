# Using NoteCore

## Write

You read the note while you write it: Markdown symbols stay in the file, the editor shows the result. Type Markdown if you know it, or use the toolbar.

| Mode | Use |
| --- | --- |
| Edit | Write the note |
| Markdown | Source text on the left, formatted note on the right |
| Preview | Read the formatted note |
| Mind map | See the headings and lists of the note as a diagram |

| Shortcut | Action |
| --- | --- |
| `Ctrl K` | Palette: find a note or run a command |
| `Ctrl N` | New note |
| `Ctrl S` | Save now (saving is automatic) |
| `Ctrl \` | Focus mode |
| `Ctrl ,` | Settings |
| `Ctrl B`, `Ctrl I` | Bold, italic |
| `Ctrl J` | Turn the selected word into a review card |
| `Ctrl L` | Link |
| `Ctrl Z`, `Ctrl Shift Z` | Undo, redo |

On macOS, use `Cmd` instead of `Ctrl`.

## Organize

- **Folders** can be nested. Drag a note onto a folder, or a folder onto another; `Ctrl` or `Shift` + click selects several. With the keyboard: *Move to…* for a note, *Move into…* for a folder.
- **Search by tag.** Type `#cell` in the palette (`Ctrl K`) or in the search of a list to keep the notes with that tag; `#cell membrane` also looks for the word *membrane* in them. Several tags can be combined, and accents and capitals do not matter.
- **Unsorted** holds the notes without a folder, each with a suggestion based on the words and tags of the notes you have already filed. *Move* accepts it. Nothing moves without you.
- **Tags**: under the title of a note, *Add a tag* lists the tags you already use while you type. `Enter` picks one or creates it. Click a tag to see its notes.
- **Rename, merge or delete a tag**: the `⋯` button next to it in the sidebar. The change applies to every note. Rename it to a name that already exists, and the two tags become one.
- **Templates.** *New folder* can create a whole structure (project, research, team, term…). It is an indented text you edit before confirming, and you can save your own.
- **Deleting a folder** keeps what is inside: its notes and subfolders move up one level.

## Link notes

- **Make a link**: type `[[`, then a few letters of the title. `Enter` picks the note. It works in table cells too. Or select words and press `Ctrl L`.
- **A note that does not exist yet**: finish the title anyway. The first time you open the link, NoteCore offers to create the note.
- **Who links here**: under the text, *Linked from* names the notes that lead to this one.
- **Rename freely**: the links to a note follow its new title.

## Tasks

A checkbox in a note is a task. The **Tasks** page gathers the open ones, note by note. Ticking one there ticks it in the note. The menu entry appears with your first checkbox.

## Review

- Select a word, then *Card*, to hide it; or fill in a question and its answer. The card lives in the note. In the file it is written `{{c1::word::hint}}` or `Question :: Answer`.
- A session works from the keyboard: `Space` shows the answer, `1` to `4` rate it, `Z` undoes. The FSRS algorithm picks the next date, on your computer.
- To review **one note**, click its card count at the bottom of the window. To review **one folder** and its subfolders, use its `⋯` menu. These sessions have no daily limit of new cards, and can go on with the cards that are not due, for instance before an exam.
- The **Review** page lists every card under its note. Filter by a word, a note or a folder. The pencil corrects a question on the spot, or takes you to a hidden word in its note; the bin removes a card. Both change the note itself: a removed question leaves the text, a removed hidden word becomes an ordinary word again.
- On Home, each card is a square that shrinks as you forget it. The time slider shows what will be left on a given date if you do not review until then.

## Read attachments

- **From a note**: click an attachment (the pill under the title) or an image. In the viewer, `←` `→` move between files, `+` `-` zoom, `Esc` closes.
- **All files at once**: *Attachments* in the sidebar. Filter by type or by name, and use the note name under a file to go back to its context.
- **What can be shown**: images, PDF, Markdown, text and code, CSV tables, the contents of a `.zip` archive (list only), audio and video.
- **Search inside**: the search reads text files and PDFs, by their content or their name. In the palette (`Ctrl K`), a result opens the PDF at the page that was found. A new PDF is read in the background, within seconds. A scanned or protected PDF has no text to read: only its name can be found. Several words are searched on the same page.
- **Open with another app**: the *Open* button in the viewer. For your safety, only passive types (documents, images, sound, video, archives) are handed to the system. Read any other file in NoteCore, or save it with *Save*.

## Share notes without the Internet

1. Open the note (or the folder), then the **Share** button in the top bar, or `Ctrl K` → *Share notes offline…*.
2. Choose **what to send**: this note, this folder or all your notes.
3. Choose the **format**: *NoteCore package* keeps folders, tags and attachments and imports back exactly as it was; *Markdown (.zip)* can be read anywhere.
4. Optional: a **password** (NoteCore package only). Recommended on shared Wi-Fi. If you lose it, the package cannot be read.
5. Send it:
   - **Save a file…**, then pass it on like any file: USB stick, Bluetooth, shared folder.
   - **Send over the local network** shows a link and a **QR code**. On the other device, scan the code (a phone downloads the file in its browser) or, in NoteCore, choose *Import → From another device* and paste the address. The link works **once** and expires after **10 minutes**.

> Both devices must be on **the same network**: the Wi-Fi of the room, or a phone hotspot. No Internet connection is needed. On Windows, the firewall asks for permission the first time: choose *Private networks*.

## Import

*Settings → Data → Import notes* (or `Ctrl K` → *Import notes…*). NoteCore reads `.notecore` packages, export archives (`.zip`) and Markdown files (`.md`) from other tools, including the title and tags in their header.

**Importing never overwrites anything.** A note identical to one of yours is skipped, so importing the same package twice adds nothing. A different note with the same title is added next to it, with “(imported)” in its title. A report says what was imported, skipped or added.

## Change the language

*Settings → Appearance → Language*. By default, NoteCore follows your computer: French if it is in French, English otherwise.

## Troubleshooting

| Message or problem | Likely cause |
| --- | --- |
| “No local network found” | The computer is on no Wi-Fi or cable. Join the same network as the other device, or turn on a hotspot. |
| The other device cannot reach the link | Not the same network, or a firewall: allow NoteCore on *private networks*. Some public Wi-Fi keeps devices apart; use a hotspot. |
| “This transfer was already used or has expired” | The link works once, for 10 minutes. Send again. |
| “Wrong password, or damaged file” | A typing mistake, or a file changed on the way. |
| “Address refused: it is not on the local network” | NoteCore only receives from devices on your local network, never from an Internet address. |
