/** The sample note offered by the guide. It teaches by using what it describes. */

import { lang } from '../i18n.ts';

const EN = `# Welcome to NoteCore

This is a sample note: change it or delete it, it is yours.

## Write

The text looks the way it will read: **bold**, *italic*, ==highlighted==, lists, quotes, tables…

- The title goes at the top, and saving is automatic.
- “Insert”, above the text, adds an image, a file or a table.

## Review

To test yourself, select a word then “Card”: the {{c1::kernel}} manages {{c2::processes}} and memory.

Which key flips a card? :: Space

Click “Review”, on the left, to try these three cards.
`;

const FR = `# Bienvenue dans NoteCore

Ceci est une note d'exemple : modifiez-la ou supprimez-la, elle est à vous.

## Écrire

Le texte s'affiche tel qu'il se lira : **gras**, *italique*, ==surligné==, listes, citations, tableaux…

- Le titre se tape en haut, l'enregistrement est automatique.
- « Insérer », au-dessus du texte, ajoute une image, un fichier ou un tableau.

## Réviser

Pour vous tester, choisissez un mot puis « Carte » : le {{c1::noyau}} gère les {{c2::processus}} et la mémoire.

Quelle touche retourne une carte ? :: Espace

Cliquez sur « Réviser », à gauche, pour essayer ces trois cartes.
`;

export const SAMPLE_NOTE = lang === 'fr' ? FR : EN;
