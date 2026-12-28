# Le design de NoteCore

Ce document s'adresse à qui modifie l'interface. Il dit ce qu'on a décidé, pourquoi, et comment vérifier qu'on ne l'a pas cassé.

## Le principe

NoteCore ressemble au matériel d'un étudiant : des cahiers de couleur, du papier, de l'encre. L'interface s'efface devant le texte, et la seule chose qu'elle montre avec insistance est utile : ce dont on se souvient, et ce qu'on est en train d'oublier.

Trois règles en découlent.

1. **L'encre du logo habille la barre latérale ; le reste est du papier.**
2. **La couleur désigne une matière, jamais une décoration.** Un écran sans matière n'a pas de couleur, hors accent.
3. **L'accent marque l'action principale, la sélection et le focus.** Une seule action pleine par zone.

## Les carrés de mémoire

Chaque carte de révision est un carré, celui du logo, sur la couverture de sa matière.

| Carré | Sens |
|---|---|
| Plein | Vous vous en souvenez presque sûrement |
| De plus en plus petit | La probabilité de s'en souvenir baisse |
| Contour vide | Carte jamais apprise |

La valeur est la probabilité de rappel calculée par FSRS, le moteur de révision. Elle n'est ni un score ni une récompense : elle baisse toute seule avec le temps et remonte quand on révise.

**Le curseur du temps**, sur l'accueil, évalue la même courbe à une date à venir : « le 27 janvier, 77 % en mémoire si vous ne révisez pas d'ici là ». Il ne modifie rien et ne planifie rien.

Choix de réalisation :

- **La taille, pas la transparence.** Un carré plus petit reste lisible sur les huit couleurs, avec un daltonisme et dans les deux thèmes. Un carré pâli, non.
- **L'échelle commence à 50 %.** En dessous, la carte est à réapprendre ; l'écart utile est au-dessus. La taille n'est donc pas proportionnelle à la probabilité, et la valeur exacte est toujours écrite à côté.
- **Chaque carte garde sa place**, de la plus ancienne à la plus récente. On reconnaît un cahier à son motif.
- **Une seule source pour la courbe.** Le moteur Go transmet les paramètres (`review.Memory`) ; un test compare le résultat à celui de FSRS.
- **Deux tracés SVG par cahier**, quel que soit le nombre de cartes, pour que le curseur reste fluide. Au-delà de la place disponible, un carré représente la moyenne de plusieurs cartes.

On retrouve les carrés dans la barre d'état d'une note, dans l'avancement d'une séance et dans son bilan, où ils passent de leur valeur d'avant à celle d'après.

**Limites.** La probabilité est une estimation du modèle, avec ses réglages par défaut : elle n'est pas ajustée à chaque personne. Une matière sans carte garde une couverture unie, sans jugement.

## Couleur

Les couleurs sont écrites en `oklch`, dont la clarté suit la perception. Les huit couvertures ont été calculées pour rester distinctes deux à deux, y compris avec un daltonisme : leurs clartés sont étalées, pas seulement leurs teintes.

| Écart le plus faible entre deux couvertures | Première palette | Palette actuelle |
|---|---|---|
| Vision normale | 8,6 | 14,4 |
| Protanopie | 7,7 | 9,3 |
| Deutéranopie | 3,5 | 9,6 |
| Tritanopie | 2,2 | 6,6 |

L'écart est une distance dans l'espace OKLab, multipliée par 100. `frontend/scripts/test-covers.ts` impose un minimum de 6, et un contraste de 4,5:1 pour le texte. Il s'exécute avec `npm test`.

La couleur aide à identifier une matière ; on ne prétend pas qu'elle aide à apprendre, les études sont partagées ([synthèse favorable au guidage visuel](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5576760/), [essai sans bénéfice de la couleur](https://link.springer.com/article/10.1007/s11423-026-10745-5)). Le nom de la matière accompagne toujours sa couleur.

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
| Changement de vue à la souris | Un cahier devient l'en-tête de sa liste | `--scene` (280 ms) |
| Rare | Bilan de séance | 700 ms, une seule fois |

- Courbe `--ease` par défaut ; `--spring` pour un objet qu'on déplace. Le ressort retombe sur `--ease` si le moteur ne connaît pas `linear()`.
- On anime `transform` et `opacity`, pas la mise en page.
- Le passage du cahier à la liste utilise les View Transitions (`utils/motion.ts`). Sans elles, la vue change d'un coup.
- Avec « réduire les animations » dans le système, tout est immédiat.

## Ce qu'on évite

Dégradés, flou, bandes colorées sur le côté, tuiles pastel, étiquettes en capitales, félicitations automatiques. Une icône seule a toujours une infobulle et un nom accessible.

## Ce qui a nourri ces choix

- [Linear, refonte de l'interface](https://linear.app/now/how-we-redesigned-the-linear-ui) : couleurs perceptuelles, moins de couleur dans le cadre, peu de variables.
- [Emil Kowalski, Great animations](https://emilkowal.ski/ui/great-animations) : durées courtes, rien sur les gestes au clavier.
- [Family Values, Benji Taylor](https://benji.org/family-values) : un élément se déplace au lieu de disparaître ; le plaisir se réserve aux moments rares.
- [Things 3, analyse de MacStories](https://www.macstories.net/reviews/things-3-beauty-and-delight-in-a-task-manager/) : la position porte le sens.
- [Data Mountain, Microsoft Research](https://www.microsoft.com/en-us/research/wp-content/uploads/1999/01/interact99.pdf) : on retrouve des documents à leur place même après des mois.

Des outils de cartes comme RemNote ou Anki planifient et mesurent déjà la mémoire. Parmi les applications de notes étudiées, aucune ne la montrait dans l'interface des notes elle-même. C'est une observation sur cet échantillon, pas une preuve d'antériorité.
