# The design of NoteCore

For anyone who changes the interface: what was decided, why, and how to check that it still holds.

## The principle

NoteCore is a tool for working with knowledge. It has to suit a student as well as a lab, a company or an institution. So the interface stays neutral, dense and calm, and each field brings its own words through folder templates, not through decoration.

Four rules follow.

1. **Ink acts.** It colors the sidebar, the main action, the selection and the focus. One solid action per area. The rest is paper.
2. **The highlighter marks what you want to remember**: a highlighted passage, a hidden word, a term found, the number of cards to review. Nothing else is yellow.
3. **Other colors are markers.** A small square stands for a folder; no surface is colored.
4. **A module shows up only when it is useful.** With no review card, nothing mentions memory.

An early version drew folders as notebook covers. It was dropped: too close to school for the fields we aim at, and it put review at the center of an app that does more than that.

## Home

In this order: go back to a note, deal with what is waiting, open a folder. Memory comes last. A future module adds a line to “To do” or a block at the bottom of the page; it does not rearrange Home.

## Ink and highlighter

Up to 0.7.2 the accent was an indigo, at hue 275. That was not a brand: it was everyone's.

Among the logos of 40 note, study and research apps that have a real color, 18 sit between blue and purple. Linear is exactly at hue 275, Obsidian at 293. Highlighter yellow, around 100, falls in one of the two widest gaps where nobody is settled, between Google Keep (82) and ORCID (124). Measured in December 2026 on the colors published by [Simple Icons](https://simpleicons.org). The list of apps is a choice, not a random sample.

Color alone does not make a brand recognizable. Over 1,162 brand elements, shapes are matched to the right brand far more often than colors: 40% fame against 12%, 71% uniqueness against 39% ([Phua et al., 2026](https://doi.org/10.1080/02650487.2026.2637295), figures read in [this summary](https://bemacci.com/news/logonuzu-kaldirsak-markanizi-tanirlar-mi/)). So NoteCore has a shape, **the square**, and one color that means something.

- **The square** is the core of the logo, the marker of a folder and the unit of memory. The same shape everywhere.
- **The yellow belongs to a gesture** everyone knows. iA Writer did the same with its cursor: a useful detail, made visible, [became the brand](https://ia.net/topics/making-icons-fresh).
- **The main action is in ink**, white in the sidebar and in the dark theme. No button is colored any more, so color can be read again.

The ink can be replaced by a hue in the settings. The highlighter does not change. People who had chosen a color keep it; the original indigo, which nobody had chosen, gives way to ink.

`frontend/scripts/test-theme.ts` checks contrast in both themes and in the sidebar: at least 4.5:1 for all text, 7:1 for actions, and 3:1 for the line under a hidden word, which can therefore be seen without telling yellow apart.

## The symbol

An N with two stems, whose diagonal opens onto a yellow square. It keeps the hexagonal outline and the square of the former logo without its thin lines: at 16 and 24 px, the size of a taskbar, they closed up and no letter could be read.

- It is drawn as one shape and one square, on a 100 by 110 grid, and is the same after a half turn.
- It takes the color of the text; the square is always yellow.
- In `icon.ico`, sizes 16 to 32 carry a larger N in the tile. The source is `backend/assets/notecore-icon.svg`.

## The list of notes

People scan it to find a note; they do not read it. So each thing has a fixed place.

- **Three columns**: the folder marker, the title, the short date. Titles always start at the same spot.
- **One line under the title**, paler: the folder, then the start of the text. Headings from the note are left out, because they repeated the title.
- **No tags in the rows.** They mixed two ways of sorting in the same space.
- **All rows have the same height**: the list only draws the visible ones and stays smooth with thousands of notes (`utils/rows.ts`).

## Tags

A list from A to Z, the same `#` before each, the number of notes on the right. The seven most used show first, the others on demand.

**Typing a tag** lists the ones that exist, with the number of notes of each: two tags for one idea, like `cell` and `cells`, usually come from not remembering the first. A tag that starts like the typed text is selected; otherwise, creating a new one is. The name to create always stays in the list.

**Renaming and merging share one window.** They are the same gesture, and the window says which of the two will happen before you confirm, because a merge cannot be undone.

The former cloud made frequent tags bigger. Measurements go against it: alphabetical order is faster to search, and variable size brings no reliable gain over a list ([Halvey and Keane, 2007](https://archives.iw3c2.org/www2007/htmlposters/poster988/index.html), [Hearst and Rosner, 2008](https://people.ischool.berkeley.edu/~hearst/papers/tagclouds.pdf)).

## The memory squares

Each review card is a square, the one from the logo, on the row of its folder.

| Square | Meaning |
|---|---|
| Full | You almost certainly remember it |
| Smaller and smaller | You are less and less likely to remember it |
| Empty outline | Card never learned |

The value is the probability of recall computed by FSRS, the review engine. It is neither a score nor a reward: it goes down by itself over time and up again when you review.

**The time slider**, on Home, reads the same curve at a later date: “on January 27, 77% remembered if you do not review until then”. It changes nothing and schedules nothing.

How it is built:

- **Size, not transparency.** A smaller square stays readable in both themes and with any color vision. A faded one does not.
- **The scale starts at 50%.** Below that, the card has to be learned again; the useful difference is above. So size is not proportional to probability, and the exact value is always written beside it.
- **Each card keeps its place**, from oldest to newest.
- **One source for the curve.** The Go engine sends the parameters (`review.Memory`); a test compares the result with FSRS.
- **Two SVG paths per row**, however many cards there are, so the slider stays smooth. When space runs out, one square stands for the average of several cards.

The squares also appear in the status bar of a note, in the progress of a session and in its summary, where they move from their value before to their value after.

**Limits.** The probability is an estimate from the model with its default settings. It is not fitted to each person.

## Color

Colors are written in `oklch`, whose lightness follows perception. The eight folder colors were computed to stay distinct from each other, color blindness included: their lightness is spread out, not only their hues.

| Smallest gap between two colors | First palette | Current palette |
|---|---|---|
| Normal vision | 8.6 | 14.4 |
| Protanopia | 7.7 | 9.3 |
| Deuteranopia | 3.5 | 9.6 |
| Tritanopia | 2.2 | 6.6 |

The gap is a distance in OKLab, times 100. `frontend/scripts/test-covers.ts` requires at least 6, and a contrast of 4.5:1 for text. It runs with `npm test`.

Color helps to spot a folder. We do not claim that it helps to learn, since studies disagree ([a review in favor of visual cues](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5576760/), [a trial that found no benefit from color](https://link.springer.com/article/10.1007/s11423-026-10745-5)). The name of the folder always comes with its color.

## Type

- **Interface: Atkinson Hyperlegible Next**, drawn by the Braille Institute to tell similar letters apart.
- **Titles: Bricolage Grotesque.**
- **Text of the notes: Source Serif 4**, 46 rem wide.
- Five interface sizes, from `--t-xs` to `--t-xl`. No labels in capitals.

## Motion

Motion explains where something comes from. The more frequent the gesture, the less it moves.

| How often | Example | Motion |
|---|---|---|
| A hundred times a day, or from the keyboard | Palette, answering a card, typing | None |
| A few times a day | Hover, dialog, time slider | `--quick` (120 ms) or `--move` (220 ms) |
| Rarely | End of a session | 700 ms, once |
| The gesture of the brand | Highlighting a passage, hiding a word: the stroke goes from left to right | 280 ms |

- One curve, `--ease`.
- `transform` and `opacity` move, not the layout.
- With “reduce motion” set in the system, everything is immediate.

## What we avoid

Imitated objects (notebooks, shelves), large colored surfaces, gradients, blur, colored stripes on the side, pastel tiles, labels in capitals, automatic congratulations. An icon alone always has a tooltip and an accessible name.

## What fed these choices

- [Linear, how the interface was redesigned](https://linear.app/now/how-we-redesigned-the-linear-ui): perceptual colors, less color in the frame, few variables. [The 2026 one](https://linear.app/now/behind-the-latest-design-refresh) adds: “Don't compete for attention you haven't earned”.
- [Emil Kowalski, Great animations](https://emilkowal.ski/ui/great-animations): short durations, nothing on keyboard gestures.
- [Family Values, Benji Taylor](https://benji.org/family-values): an element moves instead of disappearing; delight is kept for rare moments.
- [Things 3, reviewed by MacStories](https://www.macstories.net/reviews/things-3-beauty-and-delight-in-a-task-manager/): position carries meaning.
- [Data Mountain, Microsoft Research](https://www.microsoft.com/en-us/research/wp-content/uploads/1999/01/interact99.pdf): people find documents by their place, even months later.

Among the note apps we looked at, none showed memory inside the notes themselves. That is an observation on this sample, not proof of being first.
