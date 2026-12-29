# Contributing to NoteCore

Bug reports, ideas, documentation and code are all welcome. Write in English or French, and be kind to each other.

## Report a problem

Check that it is not [already reported](https://github.com/NICE-DEV226/NoteCore/issues) and that it still happens in the latest version. Then open an issue with:

- your version of NoteCore and your system;
- the steps to see the problem;
- what you expected, and what happened instead;
- a screenshot or the error message, if you have one.

## Suggest a change

Open an issue before you start on anything large. Describe the need first: who has it, and when. [Where NoteCore is going](README.md#where-notecore-is-going) lists what is planned.

## Send a pull request

1. Fork the repository and create a branch from `main`: `feat/short-name` or `fix/short-name`.
2. Make one change per pull request, in small commits that each pass the tests. Messages follow [Conventional Commits](https://www.conventionalcommits.org), in English: `fix(tasks): use the singular when one task is done`.
3. Run the checks below.
4. Open the pull request against `main`. Say why the change is needed and how you checked it. For the interface, add a screenshot in both themes.

## Set up

[Building NoteCore](docs/building.md) lists the tools and the Linux packages. To work on the interface only:

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173, with sample data
```

The full app runs with `wails dev` from `backend/`.

## Check your work

| Command | Expected |
| --- | --- |
| `cd frontend && npm run check` | No error, no warning |
| `cd frontend && npm test` | All tests pass |
| `cd backend && gofmt -l .` | Prints nothing |
| `cd backend && go vet ./...` | Prints nothing |
| `cd backend && go test ./...` | All tests pass |

## Rules of the code

- **Front and back stay separate.** The interface (Svelte 5, TypeScript) talks to Go only through the Wails bindings. SQLite is the only source of truth.
- **Everything works with the keyboard**, text has a contrast of at least 4.5:1, and an icon alone has a tooltip and an accessible name. [Design](docs/design.md) gives the other rules of the interface.
- **Notes are never lost.** Any code that writes, imports, restores or deletes comes with a test.
- Older code comments are in French. New ones can be in either language.

### Add or change a text

The interface is written in English, with a French translation.

- In the interface: `tr('Move to…')`, with values as `tr('Delete “{title}”?', { title })` and plurals with `trn(n, '{n} note', '{n} notes')`. Add the French text to `frontend/src/lib/fr.ts`.
- In Go: `lang.T("…")`, `lang.Sprintf` or `lang.Errorf`. Add the French text to `backend/internal/lang/fr.go`.

The tests fail if a translation is missing.

## Learn how it works

- [Architecture](docs/architecture/ARCHITECTURE.md) (in French): data, storage, security
- [Technical decisions](docs/architecture) (in French): ADR-001 to ADR-010
- [Design](docs/design.md): the interface and the studies behind it
