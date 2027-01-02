# Building NoteCore

## What you need

- **Go 1.27+** (same as `backend/go.mod`)
- **Node 22.6+ and npm** (`npm test` runs TypeScript directly)
- **Wails CLI v2.16.0**, the version the CI uses:

  ```bash
  go install github.com/wailsapp/wails/v2/cmd/wails@v2.16.0
  ```

- On Linux, a C compiler, GTK 3 and WebKitGTK 4.1:

  ```bash
  sudo pacman -S gcc pkgconf gtk3 webkit2gtk-4.1 npm                             # Arch, Manjaro
  sudo apt install gcc pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev npm         # Debian, Ubuntu 22.04+
  ```

> A Wails CLI newer than the library in `go.mod` rewrites `go.mod` on the first `wails build` or `wails dev`. Check `git status` afterwards and, if needed, run `git checkout -- backend/go.mod backend/go.sum`.

## Interface only

The interface runs in a browser with sample data:

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173
npm run check    # types and components
npm test
```

## Back end tests

```bash
cd backend
go test ./...
```

They cover migrations, storage, search and deletion rules.

## Full desktop app

From `backend/`, `wails build` compiles the interface, copies it into `frontenddist/` and compiles the Go app:

```bash
cd backend
$(go env GOPATH)/bin/wails build
./build/bin/notecore
```

**On Linux, Wails asks for `webkit2gtk-4.0`, but recent systems provide 4.1.** Give it a copy of the 4.1 description under the old name:

```bash
pkgdir=$(mktemp -d)
cp "$(pkg-config --variable=pcfiledir webkit2gtk-4.1)/webkit2gtk-4.1.pc" "$pkgdir/webkit2gtk-4.0.pc"
PKG_CONFIG_PATH=$pkgdir $(go env GOPATH)/bin/wails build
```

Copy the file as it is: its `Libs` field must keep pointing to `-lwebkit2gtk-4.1`.

> The interface is embedded in the binary. After building it by hand, use `npm run build:wails`, which also copies it. `wails build -s` skips the interface, so it can ship an old one.

For development with live reload, run `wails dev`. Vite answers on `http://localhost:5173`, and the version connected to Go on `http://localhost:34115`.

The app you build uses the [same database](installation.md#where-your-notes-are) as the one you installed. To work on test data on Linux, start it with another folder: `XDG_CONFIG_HOME=$(mktemp -d) ./build/bin/notecore`.

## Windows

The Windows version needs no C compiler, so it also builds from Linux:

```bash
cd backend
CGO_ENABLED=0 $(go env GOPATH)/bin/wails build -platform windows/amd64
```

The result is `build/bin/notecore.exe`, a standalone file. It needs the WebView2 runtime, included in Windows 11 and in up-to-date Windows 10; the app offers to install it if it is missing.

For the installer, add NSIS (`sudo apt install nsis`):

```bash
CGO_ENABLED=0 $(go env GOPATH)/bin/wails build -platform windows/amd64 -clean -nsis -webview2 embed
```

- The source of the installer is `build/windows/installer/project.nsi`: per user, no administrator rights, English and French. `wails_tools.nsh` and `tmp/` are generated and not tracked.
- Uninstalling removes the program and the WebView2 cache, **never** the notes in `%APPDATA%\NoteCore`.
- The icon is `build/windows/icon.ico`, drawn from `assets/notecore-icon.svg`.

## Linux packages

- **Archive**: the binary, `packaging/linux/install.sh`, the menu entry, the icon and the software center page.
- **.deb**: `VERSION=0.2.0 nfpm package -p deb -f packaging/nfpm.yaml -t dist/`, with nfpm from `go install github.com/goreleaser/nfpm/v2/cmd/nfpm@v2.46.3`.
- **Arch**: `cd packaging/aur && makepkg -si`. NoteCore is not on the AUR; the package builds from this repository, without the Wails CLI.
- **AppImage**: the binary with GTK and WebKitGTK around it. Build it, then start it on a system that has neither:

  ```bash
  docker run --rm -v "$PWD:/work" -w /work ubuntu:22.04 packaging/appimage/build.sh backend/build/bin/notecore notecore.AppImage
  docker run --rm --init -v "$PWD:/work" -w /work debian:12 packaging/appimage/test.sh notecore.AppImage
  ```

  WebKitGTK only gets its security fixes when a new version of NoteCore is published, whereas the other packages use the one of the system. That is why the `.deb` and Arch packages come first in the installation guide.

After changing the `PKGBUILD`, run `makepkg --printsrcinfo > .SRCINFO`. For a new version, update `pkgver`, then the checksums with `updpkgsums`.

Two things in the `PKGBUILD` are easy to break:

1. **The `webkit2gtk-4.0` copy** described above. Without it, the build stops on `Package webkit2gtk-4.0 was not found`. An older Go cache can hide the problem: test with `GOCACHE=$(mktemp -d)`.
2. **The build tags.** Without `-tags "desktop production"`, `go build` succeeds but the app quits at once with “Wails applications will not build without the correct build tags”.

## Sign and publish a version

What a version must pass before this step is in [Versions](releases.md).

The app installs an update only if `SHA256SUMS` carries the maintainer's signature. The private key stays on the maintainer's computer: never in the repository, nor in GitHub secrets, where a stolen account would be enough to use it.

**Once**, create the key (choose a passphrase) and put its public half in the app:

```bash
ssh-keygen -t ed25519 -C notecore-release -f ~/.ssh/notecore-release
cp ~/.ssh/notecore-release.pub backend/internal/bindings/release_key.pub
```

Commit `release_key.pub` and keep a copy of the private key somewhere safe. **If the key is lost or changed**, installed versions will refuse every later update, and people will have to install one by hand.

**For each version:**

1. Push the tag `vX.Y.Z`. `release.yml` runs the tests, builds every file and puts them in a draft that users cannot see.
2. Run `packaging/sign-release.sh vX.Y.Z`. It checks the checksums, signs, makes sure the key is the one in the app, then publishes.

Publishing also puts the presentation page (`site/`) online, on [notecore-app.vercel.app](https://notecore-app.vercel.app).

A draft published by hand without a signature breaks nothing: the app announces the version but will not install it by itself.

To try the packaging without publishing, use *Run workflow* on the Release workflow.

## The presentation page

`site/` is plain HTML, CSS and JavaScript, with nothing to build: `python3 -m http.server --directory site`. The Site workflow sends it to Vercel: a private preview for each pull request that changes it, and online when a version is published or when you run the workflow on `main`.

It needs one secret, `VERCEL_TOKEN`. Create a token on [vercel.com/account/tokens](https://vercel.com/account/tokens), limited to the team that owns the project, then paste it when this command asks for it:

```bash
gh secret set VERCEL_TOKEN --repo NICE-DEV226/NoteCore
```
