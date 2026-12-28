# ADR-010 - Un éditeur qui cache les symboles du Markdown

## Statut

Accepté. Remplace le champ de texte brut de l'éditeur (V1).

## Contexte

Écrire une carte demandait de taper `{{c1::noyau}}` ou `Question :: Réponse`, un titre `## `, un lien `[texte](adresse)`. C'est une barrière pour qui ne connaît pas le Markdown, et du bruit à la relecture pour les autres. Mais le Markdown reste ce qui rend une note portable (§3.4, §6.5) et ce dont les cartes tirent leur identité (ADR-007) : il n'est pas question d'en changer.

## Décision

1. **Le document de l'éditeur est le texte Markdown lui-même**, tenu par CodeMirror 6. Rien n'est converti à l'ouverture ni à l'enregistrement ; ouvrir une note ne la modifie jamais. Les symboles sont masqués à l'affichage.
2. **L'éditeur et l'aperçu lisent avec les mêmes expressions** (`editor/markdown.ts`). `scripts/test-live.ts` tire 20 000 lignes au sort et vérifie que les deux montrent les mêmes mots.
3. **Les symboles ne réapparaissent pas sous le curseur.** Ils ne peuvent donc pas être réparés à la main : chaque frappe, suppression, coupure de ligne ou mise en forme passe par `editor/live/edit.ts`, qui rend toujours un Markdown bien formé. Un tirage au sort de milliers de gestes le vérifie.
4. **Ce qu'un symbole disait se dit autrement** : la barre d'outils indique la mise en forme sous le curseur ; un clic sur une carte ou un lien ouvre son réglage (indice, adresse).
5. **Le texte source reste accessible** (mode « Markdown », avec l'aperçu à côté).
6. **L'historique d'annulation reste celui de l'application** (`editor/history.ts`), partagé avec le plan et l'aperçu.

## Options considérées

- **Éditeur à document structuré** (ProseMirror, Tiptap, Milkdown) : la note serait convertie dans les deux sens. Rejeté : chaque aller-retour peut réécrire une note existante, et les cartes, liens `[[…]]` et pièces jointes demanderaient chacun leur conversion.
- **Montrer les symboles sur la ligne en cours** (Obsidian, Typora) : plus simple à écrire, mais les symboles restent sous les yeux précisément quand on écrit, et le texte bouge à chaque changement de ligne.
- **`@codemirror/lang-markdown`** : sa lecture suit CommonMark et diffère de la nôtre (surlignage, trous, formules). Deux lectures du même texte finiraient par se contredire.

## Conséquences

- Trois dépendances de plus (`@codemirror/state`, `view`, `commands`), MIT, embarquées dans l'application.
- Markdown ne sait pas tout écrire : un italique collé à un autre passage peut se perdre plutôt que de laisser voir des étoiles.
- Une mise en forme qui court sur plusieurs lignes d'un même paragraphe n'est pas reconnue par l'éditeur (l'aperçu, si) : ses symboles restent visibles.
- Une formule affiche son texte LaTeX quand le curseur y entre.
