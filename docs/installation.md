# Installer NoteCore

Les fichiers ci-dessous sont publiés sur la page des [releases](https://github.com/NICE-DEV226/NoteCore/releases), avec un fichier `SHA256SUMS` :

```bash
sha256sum -c SHA256SUMS --ignore-missing   # Linux ; sous Windows : Get-FileHash <fichier>
```

Les versions publiées après la 0.7.2 portent aussi une signature du mainteneur, `SHA256SUMS.sig`. L'application refuse d'installer une mise à jour qui ne la porte pas. Pour la vérifier vous-même, depuis le dépôt :

```bash
ssh-keygen -Y verify -f <(echo "notecore $(cat backend/internal/bindings/release_key.pub)") \
  -I notecore -n notecore-release -s SHA256SUMS.sig < SHA256SUMS
```

Installer, mettre à jour ou désinstaller NoteCore **ne touche jamais à vos notes** : elles vivent dans un dossier à part (voir « [Où sont vos notes](#où-sont-vos-notes) »).

Dans les noms de fichiers ci-dessous, `<version>` vaut par exemple `v0.7.2` (`0.7.2` pour le paquet Arch).

## Windows 10 / 11

| Fichier | Usage |
| --- | --- |
| `notecore-<version>-windows-x64-setup.exe` | **Recommandé.** Installateur sans droits administrateur : installe pour l'utilisateur dans `%LOCALAPPDATA%\Programs\NoteCore`, crée les raccourcis (menu Démarrer, bureau) et un désinstallateur (Paramètres → Applications). |
| `notecore-<version>-windows-x64.exe` | Exécutable autonome, sans installation (clé USB, poste verrouillé). |

NoteCore s'affiche avec le runtime **WebView2** (déjà présent sous Windows 11 et sur la plupart des Windows 10 à jour). L'installateur le détecte et ne le télécharge que s'il manque ; l'exécutable autonome le fait à son premier lancement. Dans ce seul cas, une connexion est nécessaire — une fois.

> Les exécutables ne sont pas signés numériquement : Windows SmartScreen peut afficher « Windows a protégé votre ordinateur ». Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**, après avoir vérifié l'empreinte.

## Linux

| Distribution | Commande |
| --- | --- |
| Arch, Manjaro | `sudo pacman -U notecore-<version>-1-x86_64.pkg.tar.zst`, ou `makepkg -si` dans `packaging/aur` pour compiler vous-même |
| Debian, Ubuntu et dérivés (22.04+) | `sudo apt install ./notecore-<version>-linux-amd64.deb` |
| Toutes les autres | `tar xzf notecore-<version>-linux-x64.tar.gz && cd notecore-<version>-linux-x64 && ./install.sh` |

`install.sh` installe **pour l'utilisateur courant**, sans `sudo`, dans `~/.local` ; `./install.sh --system` installe pour tous (`/usr/local`) et `./install.sh --uninstall` désinstalle. Il vérifie d'abord la présence de **WebKitGTK 4.1** et de **GTK 3** et, s'ils manquent, affiche la commande exacte pour votre distribution (pacman, apt, dnf, zypper).

Désinstaller : `sudo apt remove notecore` (deb), `sudo pacman -R notecore` (Arch), `./install.sh --uninstall` (archive).

## macOS

`notecore-<version>-macos-universal.zip` contient l'application pour les Mac Apple Silicon et Intel. Décompressez-la dans *Applications*.

> L'application n'est pas signée : macOS bloque le premier lancement. Ouvrez alors *Réglages Système → Confidentialité et sécurité* et choisissez **Ouvrir quand même**.

## Mettre à jour

**Installez la nouvelle version par-dessus l'ancienne : il n'est pas nécessaire de désinstaller.** Vos notes ne sont pas touchées (elles sont hors du dossier d'installation) ; si le schéma de la base évolue, une copie de sécurité est écrite avant la migration et son chemin s'affiche au lancement.

| Installation | Pour mettre à jour |
| --- | --- |
| Windows, installateur | Fermez NoteCore, lancez le nouvel installateur |
| Windows, exécutable autonome | Remplacez le fichier |
| Debian / Ubuntu | `sudo apt install ./notecore-<version>-linux-amd64.deb` |
| Archive Linux | Relancez `./install.sh` de la nouvelle archive |
| macOS | Remplacez l'application par la nouvelle |
| Arch | `sudo pacman -U` avec le nouveau paquet, ou `makepkg -si` dans `packaging/aur` (mettez d'abord le dépôt à jour : `git pull`) |

## À partir des sources

Voir [procedure-build.md](procedure-build.md).

Au premier lancement, un **guide de prise en main** présente l'essentiel et peut créer une note d'exemple ; il se rouvre depuis Paramètres → Aide.

## Où sont vos notes

Base locale SQLite, en mode WAL :

| Système | Emplacement                                          |
| ------- | ---------------------------------------------------- |
| Linux   | `~/.config/NoteCore/notecore.db`                     |
| macOS   | `~/Library/Application Support/NoteCore/notecore.db` |
| Windows | `%APPDATA%\NoteCore\notecore.db`                     |

**Export.** Une note part en fichier Markdown UTF-8 ; ses pièces jointes sont écrites dans un dossier frère `<titre>-assets/` et les références sont réécrites en chemins relatifs, de sorte que le document reste lisible sans NoteCore. Plusieurs notes produisent une archive versionnée accompagnée d'un manifeste JSON.

**Sauvegarde et restauration.** Une sauvegarde est une copie cohérente de la base (checkpoint SQLite préalable), accompagnée de métadonnées de format et de la version de schéma. Une restauration est relue dans une zone temporaire, validée, présentée en aperçu des conflits, puis appliquée par remplacement atomique ou import explicite — jamais en écrasant silencieusement des données.

**Mise à niveau.** Installer une version plus récente conserve vos notes : la base vit hors du dossier d'installation, donc remplacer le binaire ne touche à rien. Si la nouvelle version doit migrer le schéma de la base, une copie de celle-ci est écrite à côté — avant la moindre écriture — et son chemin est affiché au lancement. Rien n'est perdu, même si une migration venait à échouer.

**Réseau.** Aucun compte, aucune télémétrie, aucune synchronisation : vos notes ne quittent jamais l'ordinateur sans vous. NoteCore ne contacte Internet que dans ces cas :

- **au démarrage**, il demande à GitHub le numéro de la dernière version (désactivable dans Paramètres → Données), ou quand vous le demandez dans ces mêmes paramètres ;
- **si vous installez une mise à jour**, il la télécharge depuis GitHub et vérifie sa signature ;
- **si vous cliquez sur une image distante** ou un lien dans une note ;
- **sous Windows, à la première installation**, pour récupérer WebView2 s'il manque.

Le **partage sur le réseau local**, que vous lancez vous-même, reste entre vos appareils : un serveur éphémère (un fichier, un téléchargement, 10 minutes, jeton aléatoire) ou la réception d'un envoi, limitée aux adresses de votre réseau local. Sous Windows, le pare-feu peut demander l'autorisation la première fois (réseaux privés).

**Pièces jointes.** Les octets vivent dans la base (table `attachments`), donc sauvegardés et restaurés avec le reste, et supprimés avec leur note. Aucune copie externe, aucun service tiers.

**Cartes de révision.** Le texte d'une carte reste dans la note ; la base ne conserve que l'état d'apprentissage (tables `cards` et `review_log`), sauvegardé et restauré avec le reste. Supprimer une note supprime ses cartes. La planification est calculée localement.
