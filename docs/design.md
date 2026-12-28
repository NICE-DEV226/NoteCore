# Le design de NoteCore

Ce document s'adresse à qui modifie l'interface. Il dit ce qu'on a décidé, pourquoi, et comment vérifier qu'on ne l'a pas cassé.

## Le principe

NoteCore est un outil de travail sur la connaissance. Il doit convenir à un étudiant comme à un laboratoire, une entreprise ou une institution : l'interface reste neutre, dense et calme, et chaque domaine apporte son vocabulaire par ses modèles de dossiers, pas par l'habillage.

Quatre règles en découlent.

1. **L'encre agit.** Elle habille la barre latérale, l'action principale, la sélection et le focus. Une seule action pleine par zone. Le reste est du papier.
2. **Le surligneur marque ce qu'on veut retenir** : un passage surligné, un mot caché, un terme trouvé, le nombre de cartes à revoir. Rien d'autre n'est jaune.
3. **Les autres couleurs sont des repères.** Un petit carré désigne un dossier ; aucune surface n'est colorée.
4. **Un module ne se montre que s'il sert.** Sans carte de révision, rien ne parle de mémoire.

Un premier essai représentait les dossiers par des couvertures de cahier. Il a été écarté : trop scolaire pour les domaines visés, et il mettait la révision au centre d'une application qui n'est pas faite que pour cela.

## L'accueil

Dans l'ordre : reprendre une note, traiter ce qui attend, ouvrir un dossier. La mémoire vient en dernier. Un futur module ajoute une ligne à « À traiter » ou un bloc en bas de page ; il ne réorganise pas l'accueil.

## L'encre et le surligneur

Jusqu'à la 0.7.2, l'accent était un indigo, à la teinte 275. Ce n'était pas une marque : c'était celle de tout le monde.

Sur les logos de 40 applications de notes, d'étude et de recherche qui ont une vraie couleur, 18 se tiennent entre le bleu et le violet. Linear est exactement à la teinte 275, Obsidian à 293. Le jaune de surligneur, vers 100, tombe dans l'un des deux intervalles les plus larges où personne n'est installé, entre Google Keep (82) et ORCID (124). Relevé fait en décembre 2026 sur les couleurs publiées par [Simple Icons](https://simpleicons.org) ; la liste des applications est un choix, pas un échantillon tiré au sort.

La couleur seule ne suffit pas à se faire reconnaître. Sur 1 162 signes de marque, les formes sont attribuées à la bonne marque bien plus souvent que les couleurs : 40 % de notoriété contre 12 %, 71 % d'unicité contre 39 % ([Phua et coll., 2026](https://doi.org/10.1080/02650487.2026.2637295), chiffres lus dans [ce compte rendu](https://bemacci.com/news/logonuzu-kaldirsak-markanizi-tanirlar-mi/)). NoteCore a donc une forme, **le carré**, et une couleur qui a un sens.

- **Le carré** est le noyau du logo, le repère d'un dossier et l'unité de mémoire. C'est la même forme partout.
- **Le jaune est celui d'un geste** que tout le monde connaît. iA Writer a fait pareil avec son curseur : un détail utile, rendu visible, [est devenu la marque](https://ia.net/topics/making-icons-fresh).
- **L'action principale est à l'encre**, blanche dans la barre latérale et dans le thème sombre. Plus aucun bouton n'est en couleur : la couleur redevient lisible.

On peut remplacer l'encre par une teinte dans les paramètres. Le surligneur, lui, ne change pas. Qui avait choisi une couleur la garde ; l'indigo d'origine, jamais choisi, laisse la place à l'encre.

`frontend/scripts/test-theme.ts` vérifie les contrastes dans les deux thèmes et la barre latérale : 4,5:1 au moins pour tout texte, 7:1 pour les actions, 3:1 pour le trait sous un mot caché, qui se voit donc sans distinguer le jaune.

## Le symbole

Un N à deux montants, dont la diagonale s'ouvre sur un carré jaune. Il garde la silhouette hexagonale et le carré de l'ancien logo, sans ses traits fins : à 16 et 24 px, taille d'une barre des tâches, ils se bouchaient et on ne lisait plus de lettre.

- Il se dessine en une forme et un carré, sur une grille de 100 par 110, et retombe sur lui-même après un demi-tour.
- Il prend la couleur du texte ; le carré est toujours jaune.
- Dans `icon.ico`, les tailles 16 à 32 portent un N plus grand dans la tuile. La source est `backend/assets/notecore-icon.svg`.

## La liste de notes

On la parcourt du regard pour retrouver une note, on ne la lit pas. Chaque chose a donc une place fixe.

- **Trois colonnes** : le repère du dossier, le titre, la date courte. Le titre commence toujours au même endroit.
- **Une seule ligne sous le titre**, plus pâle : le dossier, puis le début du texte. Les titres internes de la note en sont retirés, ils répétaient le sien.
- **Pas d'étiquettes dans les lignes.** Elles mélangeaient deux classements dans le même espace.
- **Toutes les lignes ont la même hauteur** : la liste ne monte que celles qui se voient, et reste fluide avec des milliers de notes (`utils/rows.ts`).

## Les étiquettes

Une liste de A à Z, le même `#` devant chacune, le nombre de notes à droite. Les sept plus utilisées d'abord visibles, les autres à la demande.

L'ancien nuage grossissait les étiquettes fréquentes. Les mesures vont contre : l'ordre alphabétique fait trouver plus vite, et une taille variable n'apporte rien de sûr par rapport à une liste ([Halvey et Keane, 2007](https://archives.iw3c2.org/www2007/htmlposters/poster988/index.html), [Hearst et Rosner, 2008](https://people.ischool.berkeley.edu/~hearst/papers/tagclouds.pdf)).

## Les carrés de mémoire

Chaque carte de révision est un carré, celui du logo, sur la ligne de son dossier.

| Carré | Sens |
|---|---|
| Plein | Vous vous en souvenez presque sûrement |
| De plus en plus petit | La probabilité de s'en souvenir baisse |
| Contour vide | Carte jamais apprise |

La valeur est la probabilité de rappel calculée par FSRS, le moteur de révision. Elle n'est ni un score ni une récompense : elle baisse toute seule avec le temps et remonte quand on révise.

**Le curseur du temps**, sur l'accueil, évalue la même courbe à une date à venir : « le 27 janvier, 77 % en mémoire si vous ne révisez pas d'ici là ». Il ne modifie rien et ne planifie rien.

Choix de réalisation :

- **La taille, pas la transparence.** Un carré plus petit reste lisible dans les deux thèmes et quelle que soit la vision des couleurs. Un carré pâli, non.
- **L'échelle commence à 50 %.** En dessous, la carte est à réapprendre ; l'écart utile est au-dessus. La taille n'est donc pas proportionnelle à la probabilité, et la valeur exacte est toujours écrite à côté.
- **Chaque carte garde sa place**, de la plus ancienne à la plus récente.
- **Une seule source pour la courbe.** Le moteur Go transmet les paramètres (`review.Memory`) ; un test compare le résultat à celui de FSRS.
- **Deux tracés SVG par ligne**, quel que soit le nombre de cartes, pour que le curseur reste fluide. Au-delà de la place disponible, un carré représente la moyenne de plusieurs cartes.

On retrouve les carrés dans la barre d'état d'une note, dans l'avancement d'une séance et dans son bilan, où ils passent de leur valeur d'avant à celle d'après.

**Limites.** La probabilité est une estimation du modèle, avec ses réglages par défaut : elle n'est pas ajustée à chaque personne.

## Couleur

Les couleurs sont écrites en `oklch`, dont la clarté suit la perception. Les huit couleurs de dossier ont été calculées pour rester distinctes deux à deux, y compris avec un daltonisme : leurs clartés sont étalées, pas seulement leurs teintes.

| Écart le plus faible entre deux couleurs | Première palette | Palette actuelle |
|---|---|---|
| Vision normale | 8,6 | 14,4 |
| Protanopie | 7,7 | 9,3 |
| Deutéranopie | 3,5 | 9,6 |
| Tritanopie | 2,2 | 6,6 |

L'écart est une distance dans l'espace OKLab, multipliée par 100. `frontend/scripts/test-covers.ts` impose un minimum de 6, et un contraste de 4,5:1 pour le texte. Il s'exécute avec `npm test`.

La couleur aide à identifier un dossier ; on ne prétend pas qu'elle aide à apprendre, les études sont partagées ([synthèse favorable au guidage visuel](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5576760/), [essai sans bénéfice de la couleur](https://link.springer.com/article/10.1007/s11423-026-10745-5)). Le nom du dossier accompagne toujours sa couleur.

## Texte

- **Interface : Atkinson Hyperlegible Next**, dessinée par le Braille Institute pour distinguer les lettres qui se ressemblent.
- **Titres : Bricolage Grotesque.**
- **Texte des notes : Source Serif 4**, 46 rem de large.
- Cinq tailles d'interface, de `--t-xs` à `--t-xl`. Pas d'étiquettes en capitales.

## Mouvement

On anime pour expliquer d'où vient ce qui apparaît, et d'autant moins que le geste est fréquent.

| Fréquence du geste | Exemple | Animation |
|---|---|---|
| Cent fois par jour, ou au clavier | Palette, réponse à une carte, frappe | Aucune |
| Quelques fois par jour | Survol, boîte de dialogue, curseur du temps | `--quick` (120 ms) ou `--move` (220 ms) |
| Rare | Bilan de séance | 700 ms, une seule fois |
| Le geste de la marque | Surligner un passage, cacher un mot : le trait passe de gauche à droite | 280 ms |

- Une seule courbe, `--ease`.
- On anime `transform` et `opacity`, pas la mise en page.
- Avec « réduire les animations » dans le système, tout est immédiat.

## Ce qu'on évite

Objets imités (cahiers, étagères), grandes surfaces colorées, dégradés, flou, bandes colorées sur le côté, tuiles pastel, étiquettes en capitales, félicitations automatiques. Une icône seule a toujours une infobulle et un nom accessible.

## Ce qui a nourri ces choix

- [Linear, refonte de l'interface](https://linear.app/now/how-we-redesigned-the-linear-ui) : couleurs perceptuelles, moins de couleur dans le cadre, peu de variables. [Celle de 2026](https://linear.app/now/behind-the-latest-design-refresh) ajoute : « Don't compete for attention you haven't earned ».
- [Emil Kowalski, Great animations](https://emilkowal.ski/ui/great-animations) : durées courtes, rien sur les gestes au clavier.
- [Family Values, Benji Taylor](https://benji.org/family-values) : un élément se déplace au lieu de disparaître ; le plaisir se réserve aux moments rares.
- [Things 3, analyse de MacStories](https://www.macstories.net/reviews/things-3-beauty-and-delight-in-a-task-manager/) : la position porte le sens.
- [Data Mountain, Microsoft Research](https://www.microsoft.com/en-us/research/wp-content/uploads/1999/01/interact99.pdf) : on retrouve des documents à leur place même après des mois.

Des outils de cartes comme RemNote ou Anki planifient et mesurent déjà la mémoire. Parmi les applications de notes étudiées, aucune ne la montrait dans l'interface des notes elle-même. C'est une observation sur cet échantillon, pas une preuve d'antériorité.
