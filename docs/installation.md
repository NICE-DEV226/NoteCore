# Installing NoteCore

The files below are published on the [releases](https://github.com/NICE-DEV226/NoteCore/releases) page, with a `SHA256SUMS` file to check them:

```bash
sha256sum -c SHA256SUMS --ignore-missing   # Linux; on Windows: Get-FileHash <file>
```

Releases since 0.8.0 also carry a signature from the maintainer, `SHA256SUMS.sig`. The app refuses to install an update without it. To check it yourself, from the repository:

```bash
ssh-keygen -Y verify -f <(echo "notecore $(cat backend/internal/bindings/release_key.pub)") \
  -I notecore -n notecore-release -s SHA256SUMS.sig < SHA256SUMS
```

Installing, updating or uninstalling NoteCore **never touches your notes**: they live in a [separate folder](#where-your-notes-are).

In the file names below, `<version>` is for example `v0.8.3` (`0.8.3` for the Arch package).

## Windows 10 / 11

| File | Use |
| --- | --- |
| `notecore-<version>-windows-x64-setup.exe` | **Recommended.** Installs for the current user, without administrator rights, in `%LOCALAPPDATA%\Programs\NoteCore`. Adds shortcuts and an uninstaller (Settings → Apps). |
| `notecore-<version>-windows-x64.exe` | Standalone, nothing to install (USB stick, locked-down computer). |

NoteCore needs the **WebView2** runtime, already present on Windows 11 and most up-to-date Windows 10. The installer downloads it only if it is missing; the standalone file does so on first launch. That is the only time a connection is needed.

> The files are not digitally signed, so Windows SmartScreen may show “Windows protected your PC”. Check the checksum, then click **More info** and **Run anyway**.

## Linux

| Distribution | Command |
| --- | --- |
| Arch, Manjaro | `sudo pacman -U notecore-<version>-1-x86_64.pkg.tar.zst`, or `makepkg -si` in `packaging/aur` to build it yourself |
| Debian, Ubuntu and derivatives (22.04+) | `sudo apt install ./notecore-<version>-linux-amd64.deb` |
| All others (from 2022) | `chmod +x notecore-<version>-linux-x86_64.AppImage`, then open it |
| All others, with an installer | `tar xzf notecore-<version>-linux-x64.tar.gz && cd notecore-<version>-linux-x64 && ./install.sh` |

The **AppImage** installs nothing: it is one file that carries everything it needs, about 95 MB. Put it where you like. Your notes are in the same place as with the other packages, so you can switch from one to the other. One limit: it does not play MP4 videos or M4A sounds in its own window; **Open** hands them to your usual player.

`install.sh` installs **for the current user**, without `sudo`, in `~/.local`. `./install.sh --system` installs for everyone (`/usr/local`). It first checks that **WebKitGTK 4.1** and **GTK 3** are there and, if not, prints the exact command for your distribution (pacman, apt, dnf, zypper).

To uninstall: `sudo apt remove notecore` (deb), `sudo pacman -R notecore` (Arch), `./install.sh --uninstall` (archive), or delete the file (AppImage).

## macOS

`notecore-<version>-macos-universal.zip` contains the app for Apple Silicon and Intel Macs. Unzip it into *Applications*.

> The app is not signed, so macOS blocks the first launch. Open *System Settings → Privacy & Security* and choose **Open Anyway**.

## Update

**Install the new version over the old one; there is no need to uninstall.** Your notes are not touched. If the new version has to change the database, it first writes a copy next to it and shows you where on launch.

| Installed with | To update |
| --- | --- |
| Windows installer | Close NoteCore and run the new installer |
| Windows standalone file | Replace the file |
| Debian / Ubuntu | `sudo apt install ./notecore-<version>-linux-amd64.deb` |
| AppImage | *Update now* in the app replaces the file, or do it yourself |
| Linux archive | Run `./install.sh` from the new archive |
| macOS | Replace the app with the new one |
| Arch | `sudo pacman -U` with the new package, or `git pull` then `makepkg -si` in `packaging/aur` |

## First launch

A short **guide** shows the essentials and can create a sample note. Open it again from Settings → Help. To build from source, see [Building NoteCore](building.md).

## Where your notes are

One local SQLite database (WAL mode):

| System | Location |
| --- | --- |
| Linux | `~/.config/NoteCore/notecore.db` |
| macOS | `~/Library/Application Support/NoteCore/notecore.db` |
| Windows | `%APPDATA%\NoteCore\notecore.db` |

**Export.** A note becomes a UTF-8 Markdown file. Its attachments go into a `<title>-assets/` folder beside it, with relative links, so the document reads well without NoteCore. Several notes make a versioned archive with a JSON manifest.

**Backup and restore.** A backup is a consistent copy of the database. Before a restore, NoteCore reads the backup in a temporary place, checks it, shows you what it contains and asks for confirmation. It also keeps a copy of your current data.

**Attachments** are stored in the database, so they are backed up, restored and deleted with their note.

**Review cards.** The text of a card stays in the note; the database only keeps your progress. Deleting a note deletes its cards.

## Network

NoteCore has no account and no telemetry. It goes online only:

- **at startup**, to ask GitHub for the latest version number (turn it off in Settings → Data), or when you ask from the same page;
- **when you install an update**, to download it from GitHub and check its signature;
- **when you click a remote image** or a link in a note;
- **on Windows, at first install**, to get WebView2 if it is missing.

**Sharing over the local network**, which you start yourself, stays between your devices: a temporary server for one file, one download, 10 minutes, with a random address. Receiving only accepts addresses on your local network. On Windows, the firewall may ask for permission the first time (private networks).
