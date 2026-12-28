<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img alt="NoteCore" src="docs/assets/logo.svg" width="340">
  </picture>
</p>

# NoteCore

[![CI](https://github.com/NICE-DEV226/NoteCore/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/NICE-DEV226/NoteCore/actions/workflows/ci.yml)

Une application de bureau pour écrire ses notes, les retrouver et s'en souvenir. Tout reste sur votre ordinateur : pas de compte, pas de serveur, et des notes en Markdown que vous pouvez emporter à tout moment.

**[Télécharger](https://github.com/NICE-DEV226/NoteCore/releases/latest)** pour Windows, Linux ou macOS · [Installer pas à pas](docs/installation.md) · [Utiliser NoteCore](docs/utilisation.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/notes-sombre.png">
  <img alt="NoteCore : les dossiers et les étiquettes à gauche, la liste des notes au milieu, une note ouverte à droite" src="docs/assets/notes-clair.png">
</picture>

**État du projet.** NoteCore est développé activement. La dernière version publiée est la 0.7.2 ; l'interface montrée ici, l'éditeur sans symboles et la page Tâches viennent après elle et arriveront avec la prochaine.

## Ce qu'on y fait

- **Écrire.** La note se lit pendant qu'on l'écrit : le Markdown reste dans le fichier, ses symboles ne s'affichent pas. Tableaux, code, images, formules LaTeX (à activer dans les paramètres), PDF et autres fichiers joints jusqu'à 10 Mio.
- **Ranger.** Des dossiers imbriqués et des étiquettes. Une note sans dossier reçoit une proposition, calculée sur votre ordinateur à partir de celles que vous avez déjà rangées ; vous décidez.
- **Retrouver.** Recherche dans le texte de toutes les notes, extraits surlignés, liens d'une note à l'autre. `Ctrl K` ouvre une note ou lance une commande.
- **Avancer.** Les cases à cocher de toutes les notes sont réunies sur une page Tâches.
- **Se souvenir.** Cachez un mot, ou écrivez une question : la carte de révision reste dans la note. [FSRS](https://github.com/open-spaced-repetition/fsrs4anki/wiki/ABC-of-FSRS) choisit quand vous la remontrer.
- **Partager sans Internet.** Un fichier, ou un envoi direct entre deux appareils du même réseau, avec mot de passe facultatif.

## Est-ce pour vous ?

NoteCore réunit les notes et la révision dans une seule application, sans abonnement ni extension à installer. En contrepartie, il ne fait pas tout :

| Si vous cherchez… | NoteCore | Regardez plutôt |
| --- | --- | --- |
| Vos notes synchronisées entre ordinateur et téléphone | Non | Obsidian, Joplin, Notion |
| Écrire à plusieurs dans le même document | Non | Notion, Google Docs |
| Un grand choix d'extensions | Non | Obsidian |
| Des paquets de cartes déjà faits | Non | Anki |
| Des notes et leurs révisions au même endroit, hors ligne | Oui | |

## Installer

| Système | Fichier de la [dernière version](https://github.com/NICE-DEV226/NoteCore/releases/latest) |
| --- | --- |
| Windows 10 et 11 | `…-windows-x64-setup.exe`, sans droits administrateur |
| Debian, Ubuntu 22.04+ | `…-linux-amd64.deb` |
| Arch, Manjaro | `…-x86_64.pkg.tar.zst` |
| Autres Linux | `…-linux-x64.tar.gz`, puis `./install.sh` |
| macOS (Apple Silicon et Intel) | `…-macos-universal.zip` |

Les applications Windows et macOS ne sont pas signées par un certificat payant : le système vous avertit au premier lancement. Le [guide d'installation](docs/installation.md) dit quoi faire, et comment vérifier l'empreinte des fichiers.

Pour mettre à jour, installez la nouvelle version par-dessus l'ancienne. Vos notes sont dans un autre dossier.

## Vos données

Les notes, les fichiers joints et l'état des révisions tiennent dans une seule base SQLite, dont vous connaissez [l'emplacement](docs/installation.md#où-sont-vos-notes). Vous pouvez la sauvegarder et la restaurer depuis l'application, et exporter toutes vos notes en Markdown avec leurs fichiers.

Il n'y a pas de télémétrie. NoteCore se connecte à Internet dans quatre cas : pour demander à GitHub s'il existe une nouvelle version (désactivable), pour la télécharger si vous l'acceptez, quand vous cliquez sur un lien ou une image distante, et pour installer WebView2 sous Windows s'il manque.

## Construire et contribuer

L'interface tourne seule, sur des données d'exemple. Il faut Node 22.6 ou plus récent :

```bash
git clone https://github.com/NICE-DEV226/NoteCore
cd NoteCore/frontend
npm install
npm run dev        # http://localhost:5173
```

L'application complète demande aussi Go 1.27, Wails et, sous Linux, WebKitGTK 4.1 : voir la [procédure de build](docs/procedure-build.md). Avant une pull request :

```bash
cd frontend && npm run check && npm test
cd ../backend && gofmt -l . && go vet ./... && go test ./...
```

[CONTRIBUTING.md](CONTRIBUTING.md) explique comment signaler un problème ou proposer un changement.

## Documentation

- [Utiliser NoteCore](docs/utilisation.md) : écrire, ranger, réviser, partager, dépanner
- [Installer NoteCore](docs/installation.md) : chaque système, mises à jour, réseau et données
- [Architecture](docs/architecture/ARCHITECTURE.md) et [décisions techniques](docs/architecture) : Go, Wails, Svelte et SQLite, et pourquoi
- [Design](docs/design.md) : les règles de l'interface et les études qui les appuient
- [Notes de version](docs/release-notes)

## Licence

[Apache 2.0](LICENSE)
