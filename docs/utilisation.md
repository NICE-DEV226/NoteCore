# Utiliser NoteCore

## Écrire

La note se lit pendant qu'on l'écrit : les symboles Markdown restent dans le fichier, l'éditeur affiche le résultat. Vous pouvez taper le Markdown si vous le connaissez, ou passer par la barre d'outils.

| Mode | Usage |
| --- | --- |
| Éditer | Écrire la note |
| Markdown | Le texte source à gauche, la note mise en page à droite |
| Aperçu | Lire la note mise en page |
| Brainstorm | Organiser les idées en plan |
| Carte mentale | Voir ce plan en schéma |

| Raccourci | Action |
| --- | --- |
| `Ctrl K` | Palette : chercher une note ou lancer une commande |
| `Ctrl N` | Nouvelle note |
| `Ctrl S` | Enregistrer maintenant (l'enregistrement est automatique) |
| `Ctrl \` | Mode concentration |
| `Ctrl ,` | Paramètres |
| `Ctrl B`, `Ctrl I` | Gras, italique |
| `Ctrl J` | Cacher le mot choisi dans une carte de révision |
| `Ctrl L` | Lien |
| `Ctrl Z`, `Ctrl Maj Z` | Annuler, rétablir |

Sur macOS, `Cmd` remplace `Ctrl`.

## Ranger

- **Dossiers.** Ils s'imbriquent. Glissez une note sur un dossier, ou un dossier sur un autre ; `Ctrl` ou `Maj` + clic en choisit plusieurs. Au clavier : *Ranger dans…* et *Déplacer ce dossier…*.
- **À classer.** Les notes sans dossier s'y trouvent, avec une proposition calculée d'après le vocabulaire et les étiquettes des notes déjà rangées. *Ranger* l'accepte. Rien n'est déplacé sans vous.
- **Modèles.** *Nouveau dossier* peut créer toute une structure (projet, recherche, équipe, semestre…). C'est un texte indenté que vous modifiez avant de valider et que vous pouvez enregistrer.
- **Supprimer un dossier** garde son contenu : notes et sous-dossiers remontent d'un niveau.

## Tâches

Une case à cocher dans une note est une tâche. La page **Tâches** réunit toutes celles qui restent, note par note. En cocher une ici la coche dans la note. L'entrée du menu apparaît avec la première case.

## Réviser

- Choisissez un mot puis *Carte* pour le cacher, ou remplissez une question et sa réponse. La carte vit dans la note ; dans le fichier, elle s'écrit `{{c1::mot::indice}}` ou `Question :: Réponse`.
- Une séance se fait au clavier : `Espace` montre la réponse, `1` à `4` la note, `Z` annule. L'algorithme FSRS choisit la date suivante, sur votre ordinateur.
- Sur l'accueil, chaque carte est un carré qui rapetisse à mesure que vous l'oubliez. Le curseur du temps montre ce qu'il en restera à une date donnée sans révision d'ici là.

## Lire ses fichiers joints

- **Dans une note** : cliquez sur un fichier joint (la pastille sous le titre) ou sur une image. La visionneuse s'ouvre : `←` `→` pour passer d'un fichier à l'autre, `+` `-` pour zoomer, `Échap` pour fermer.
- **Tous les fichiers d'un coup** : *Fichiers* dans la barre latérale. Filtrez par type (PDF, image, tableau…) ou par nom, et cliquez sur *Aller à la note* pour retrouver le contexte.
- **Ce qui s'affiche** : images, PDF, Markdown, texte et code, tableaux CSV, contenu d'une archive `.zip` (liste, sans extraction), audio et vidéo.
- **Ouvrir avec une autre application** : bouton *Ouvrir* de la visionneuse. Pour votre sécurité, seuls les types passifs (documents, images, son, vidéo, archives) sont confiés au système ; tout autre fichier se lit dans NoteCore ou s'enregistre avec *Enregistrer*.

## Partager des notes sans Internet

1. Ouvrez la note (ou le dossier) puis le bouton **Partager** de la barre du haut — ou `Ctrl/Cmd+K` → « Partager des notes… ».
2. Choisissez **ce qui part** : cette note, ce dossier ou toutes vos notes.
3. Choisissez le **format** : *Paquet NoteCore* (garde dossiers, étiquettes et fichiers joints ; se réimporte à l'identique) ou *Markdown (.zip)* (lisible partout, sans NoteCore).
4. Facultatif : un **mot de passe** (paquet NoteCore). Conseillé sur un Wi-Fi partagé ; s'il est perdu, le paquet est illisible.
5. Transmettez :
   - **Enregistrer un fichier…** : puis donnez-le comme n'importe quel fichier — clé USB, Bluetooth, dossier partagé, messagerie locale.
   - **Envoyer sur le réseau local** : un lien et un **QR code** s'affichent. Sur l'autre appareil, scannez le code (un téléphone télécharge le fichier dans son navigateur) ou, avec NoteCore, *Importer → Depuis un autre appareil* et collez l'adresse. Le lien **ne sert qu'une fois** et expire au bout de **10 minutes**.

> Les deux appareils doivent être sur **le même réseau** : Wi-Fi de la salle, ou point d'accès / partage de connexion d'un téléphone. Aucune connexion à Internet n'est nécessaire. Sous Windows, le pare-feu demande l'autorisation la première fois : choisissez *Réseaux privés*.

## Importer

*Paramètres → Données → Importer des notes* (ou `Ctrl/Cmd+K` → « Importer des notes… »). NoteCore lit les paquets `.notecore`, les archives d'export (`.zip`) et les fichiers Markdown (`.md`) d'autres outils, en reconnaissant leur en-tête de titre et d'étiquettes.

**Importer n'écrase jamais rien** : une note identique à l'une des vôtres est ignorée (réimporter le même paquet n'ajoute donc rien), une note de même titre mais différente est ajoutée à côté avec « (importée) » dans son titre. Un rapport indique ce qui a été importé, ignoré ou ajouté.

## Dépannage

| Symptôme | Cause probable |
| --- | --- |
| « Aucun réseau local détecté » | L'ordinateur n'est connecté à aucun Wi-Fi ni câble : rejoignez le même réseau que l'autre appareil, ou activez un point d'accès. |
| L'autre appareil n'atteint pas le lien | Pas le même réseau, ou pare-feu : autorisez NoteCore sur les *réseaux privés*. Certains Wi-Fi publics isolent les appareils entre eux — utilisez un point d'accès. |
| « Cet envoi a déjà été utilisé ou a expiré » | Le lien ne sert qu'une fois, 10 minutes : relancez un envoi. |
| « Mot de passe incorrect, ou fichier altéré » | Mauvaise saisie, ou fichier modifié pendant le transfert. |
| « Adresse refusée : elle n'est pas sur le réseau local » | La réception n'accepte que des appareils de votre réseau local, jamais une adresse sur Internet. |
