import type { NoteCoreApi } from './contract';
import { tr } from '../i18n.ts';
import { sameTag } from '../tags';
import { subtreeIds } from '../utils/folders';
import type { Folder, FolderSpec, FolderSuggestion, InboxItem, MasteryRow, Note, NotePatch, ReviewCard, ReviewScope, SearchHit } from './types';

/**
 * Implémentation en mémoire du contrat NoteCoreApi.
 * Existe uniquement tant que le backend Go n'est pas branché (phase 1
 * du cahier des charges). Les délais simulés exercent les états de
 * sauvegarde (`saved`, `dirty`, `saving`).
 */

let counter = 0;
function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter.toString().padStart(4, '0')}`;
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
/** Petit délai simulé pour exercer les états d'interface. */
const delay = (ms = 120) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Réglages locaux (table `settings` en production). Le mock ne survit
 * pas au rechargement : c'est un substitut en mémoire, pas un stockage
 * durable.
 */
const settings: Record<string, string> = {};

/**
 * Pièces jointes en mémoire (table `attachments` en production). Les
 * octets restent en base64 pour refléter le transport réel.
 */
interface MockAttachment {
  id: string;
  noteId: string;
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
  dataBase64: string;
}
const attachments: MockAttachment[] = [];

// Historique de versions factice : chaque updateNote avec titre ou
// contenu modifié empile une version, comme le fait le vrai backend.
interface MockVersion {
  id: string;
  noteId: string;
  title: string;
  content: string;
  createdAt: string;
}
const noteVersions: MockVersion[] = [];

function makeFolder(name: string, ageMinutes: number): Folder {
  return {
    id: newId('folder'),
    name,
    createdAt: minutesAgo(ageMinutes),
    updatedAt: minutesAgo(ageMinutes)
  };
}

function makeNote(
  title: string,
  content: string,
  folderId: string | null,
  tags: string[],
  updatedMinutes: number,
  createdMinutes = updatedMinutes + 1440 * 3,
  isPinned = false
): Note {
  return {
    id: newId('note'),
    title,
    content,
    folderId,
    isPinned,
    tags,
    createdAt: minutesAgo(createdMinutes),
    updatedAt: minutesAgo(updatedMinutes)
  };
}

function buildSeed(): { notes: Note[]; folders: Folder[] } {
  const courses = { ...makeFolder('Courses', 60 * 24 * 10), color: 'bleu' };
  const projects = { ...makeFolder('Projects', 60 * 24 * 9), color: 'violet' };
  const algorithms = { ...makeFolder('Algorithms', 60 * 24 * 7), color: 'orange' };

  const notes: Note[] = [
    makeNote(
      'Operating systems — processes',
      `## Key ideas

A **process** is a running program ==with its own context==.

The usual states:

1. Ready
2. Running
3. Blocked, waiting for input or output
4. Terminated

## Scheduling

To review: the *quantum*, and how round-robin shares the processor.

\`\`\`c
// a simple scheduling loop (pseudocode)
while (!queue_empty()) {
    next = next_process();
    swap_context(&current, &next);
}
\`\`\`

> A context switch is pure overhead: the processor does no useful work meanwhile.

See also [the course page](https://example.org/os).`,
      courses.id,
      ['os', 'systems'],
      95,
      60 * 24 * 8,
      true
    ),
    makeNote(
      'Databases — useful SQL queries',
      `## Joins

- \`INNER JOIN\`: matching rows only
- \`LEFT JOIN\`: every row of the left table
- \`CROSS JOIN\`: Cartesian product

## Example

\`\`\`sql
SELECT n.title, f.name
  FROM notes n
  LEFT JOIN folders f ON f.id = n.folder_id
 WHERE n.is_pinned = 1
 ORDER BY n.updated_at DESC;
\`\`\`

\`NOT NULL\` and \`UNIQUE\` are integrity constraints.`,
      courses.id,
      ['sql', 'databases'],
      40
    ),
    makeNote(
      'Quicksort',
      `## Principle

1. Choose a pivot.
2. Partition the array around it.
3. Sort both parts recursively.

\`\`\`python
def quicksort(t):
    if len(t) <= 1:
        return t
    pivot = t[0]
    small = [x for x in t[1:] if x <= pivot]
    large = [x for x in t[1:] if x > pivot]
    return quicksort(small) + [pivot] + quicksort(large)
\`\`\`

Average complexity ==O(n log n)==, worst case O(n²).`,
      algorithms.id,
      ['algorithms', 'python'],
      60 * 24 * 2
    ),
    makeNote(
      'Thesis — decision log',
      `## Done

- Research question approved.
- Reading list down to twelve papers.

## To do

- [x] Draft the outline
- [ ] Contact the second reviewer
- [ ] Clean the interview data

## Open question

Is one term enough for the interviews?`,
      projects.id,
      ['thesis'],
      15,
      60 * 24 * 12,
      true
    ),
    makeNote(
      'Networks — the layered model',
      `Each layer only talks to the one below it:

- **Application**: HTTP, SMTP, DNS
- **Transport**: TCP or UDP
- **Internet**: IP, routing
- **Link**: Wi-Fi, Ethernet, cable

A \`MAC\` address belongs to the link layer, an IP address to the one above.

See [RFC 1122](https://www.rfc-editor.org/rfc/rfc1122).`,
      courses.id,
      ['networks'],
      60 * 24 * 5
    ),
    makeNote(
      'JavaScript — how `this` is decided',
      `From the most common case to the rarest:

1. Method call: \`obj.m()\` → \`obj\`
2. Plain call: \`f()\` → \`undefined\` in strict mode
3. \`new\`: the instance being built
4. \`call\`, \`apply\`, \`bind\`: the value you pass

\`\`\`js
const account = {
  total: 0,
  add(n) { this.total += n; }
};
account.add(5); // this === account
\`\`\`

> An arrow function keeps the \`this\` of the code around it.`,
      projects.id,
      ['javascript'],
      230
    )
  ];

  return { notes, folders: [courses, projects, algorithms] };
}

const seed = buildSeed();

// --- révision (substitut en mémoire : analyse simplifiée, planification naïve) ---

interface MockCard {
  id: string;
  noteId: string;
  key: string;
  kind: 'cloze' | 'qa';
  front: string;
  back: string;
  state: number;
  reps: number;
  due: number;
  last: number | null;
  log: Array<{ at: number; prev: Pick<MockCard, 'state' | 'reps' | 'due' | 'last'> & { id: string } }>;
}
const mockCards: MockCard[] = [];
const mockLog: MockCard['log'] = [];
const mockReview = { newPerDay: 20, retention: 0.9 };

function deriveCards(noteId: string, content: string): void {
  const found = new Map<string, { kind: 'cloze' | 'qa'; front: string; back: string }>();
  for (const line of content.split('\n')) {
    const re = /\{\{c(\d+)::(.+?)(?:::(.+?))?\}\}/g;
    const ns = new Set([...line.matchAll(re)].map((m) => m[1]));
    for (const n of ns) {
      found.set(`c${n}`, {
        kind: 'cloze',
        front: line.replace(re, (_m, k, a, h) => (k === n ? (h ? `[${h}]` : '[…]') : a)),
        back: line.replace(re, (_m, k, a) => (k === n ? `==${a}==` : a))
      });
    }
    const qa = !ns.size && line.match(/^(?:[-*+]\s+)?(.*?\S) :: (\S.*)$/);
    if (qa) found.set(`q:${qa[1].toLowerCase()}`, { kind: 'qa', front: qa[1], back: qa[2] });
  }
  for (const [key, d] of found) {
    const ex = mockCards.find((c) => c.noteId === noteId && c.key === key);
    if (ex) Object.assign(ex, d);
    else
      mockCards.push({ id: newId('card'), noteId, key, ...d, state: 0, reps: 0, due: Date.now(), last: null, log: [] });
  }
  for (let i = mockCards.length - 1; i >= 0; i--) {
    if (mockCards[i].noteId === noteId && !found.has(mockCards[i].key)) mockCards.splice(i, 1);
  }
}

const humanizeMs = (ms: number): string =>
  ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} d`;

function intervalFor(c: MockCard, rating: 1 | 2 | 3 | 4): number {
  if (rating === 1) return 10 * 60_000;
  const days = [0, 0, 1, 3, 7][rating] * Math.pow(2, c.reps);
  return Math.max(rating === 2 ? 20 * 3_600_000 : 86_400_000, days * 86_400_000);
}

/** The cards of a note, of a folder and its subfolders, or all of them. */
function cardsIn(scope: ReviewScope): MockCard[] {
  if (scope.noteId) return mockCards.filter((c) => c.noteId === scope.noteId);
  if (!scope.folderId) return mockCards;
  const inside = subtreeIds(seed.folders, scope.folderId);
  return mockCards.filter((c) => inside.has(seed.notes.find((n) => n.id === c.noteId)?.folderId ?? ''));
}

function cardView(c: MockCard): ReviewCard {
  const note = seed.notes.find((n) => n.id === c.noteId);
  return {
    id: c.id,
    noteId: c.noteId,
    noteTitle: note?.title ?? '',
    kind: c.kind,
    front: c.front,
    back: c.back,
    state: c.state,
    reps: c.reps,
    intervals: {
      again: humanizeMs(intervalFor(c, 1)),
      hard: humanizeMs(intervalFor(c, 2)),
      good: humanizeMs(intervalFor(c, 3)),
      easy: humanizeMs(intervalFor(c, 4))
    }
  };
}

const eod = () => new Date(new Date().setHours(24, 0, 0, 0)).getTime();

// More subjects, to see the home page of someone in the middle of a year.
{
  const more: Array<[string, string, string, string[]]> = [
    ['French', 'jaune', 'Climate vocabulary', [
      'drought :: la sécheresse', 'flood :: une inondation', 'sea level rise :: la montée des eaux', 'greenhouse gas :: un gaz à effet de serre',
      'renewable energy :: une énergie renouvelable', 'carbon footprint :: une empreinte carbone', 'wildfire :: un feu de forêt',
      'to curb emissions :: freiner les émissions', 'endangered species :: une espèce menacée', 'heatwave :: une canicule',
      'to tackle :: s’attaquer à', 'landfill :: une décharge', 'sustainable :: durable', 'fossil fuel :: un combustible fossile',
      'to melt :: fondre', 'ice sheet :: une calotte glaciaire', 'crop :: une culture', 'shortage :: une pénurie', 'livestock :: le bétail',
      'to deplete :: épuiser', 'awareness :: une prise de conscience', 'policy :: une politique publique'
    ]],
    ['Cell biology', 'vert', 'The eukaryotic cell', [
      'Where does cellular respiration happen? :: In the mitochondria', 'Where does photosynthesis happen? :: In the chloroplast',
      'What does a ribosome do? :: It assembles proteins', 'What does the nucleus hold? :: DNA',
      'Role of the Golgi apparatus? :: Sorting and modifying proteins', 'Role of a lysosome? :: Digesting waste',
      'What is the membrane made of? :: A lipid bilayer', 'Phases of mitosis? :: Prophase, metaphase, anaphase, telophase',
      'How much ATP from one glucose? :: About 30', 'What is osmosis? :: Water moving across the membrane',
      'What does messenger RNA do? :: It carries the copy of a gene', 'What is apoptosis? :: Programmed cell death'
    ]],
    ['History', 'rouge', 'Europe from 1815 to 1914', [
      'Congress of Vienna? :: 1815', 'Springtime of nations? :: 1848', 'Italian unification? :: 1861', 'German unification? :: 1871',
      'Berlin conference? :: 1884–1885', 'Entente Cordiale? :: 1904', 'Assassination in Sarajevo? :: 28 June 1914'
    ]]
  ];
  for (const [name, color, title, lines] of more) {
    const folder = { ...makeFolder(name, 60_000), color };
    seed.folders.push(folder);
    seed.notes.push(makeNote(title, `# ${title}\n\n${lines.join('\n')}`, folder.id, [], 60 * 24 * 9));
  }
}

// A few sample cards, written the way a user would.
{
  const extra: Record<string, string> = {
    Networks: '\n\n## To remember\n- The {{c1::OSI}} model has {{c2::7}} layers.\n- Which transport protocol is reliable? :: TCP\n- {{c3::UDP::protocol}} favors speed.',
    Operating: '\n\n## To remember\nA {{c1::process}} has its own {{c2::address space}}.\nWhich system call creates a process? :: fork()',
    SQL: '\n\nA {{c1::LEFT JOIN}} keeps every row of the {{c2::left}} table.'
  };
  for (const n of seed.notes) {
    const hit = Object.keys(extra).find((k) => n.title.includes(k));
    if (hit) n.content += extra[hit];
    deriveCards(n.id, n.content);
  }
  mockCards.forEach((c, i) => {
    // Une carte sur trois est due, une sur trois apprise récemment ; au-delà
    // des premières, les anciennetés et les stabilités varient.
    const wave = (i * 7) % 11;
    if (i % 3 === 0) Object.assign(c, { state: 2, reps: 3, due: Date.now() + (i < 9 ? -3_600_000 : wave * 86_400_000), last: Date.now() - (4 + wave * 3) * 86_400_000 });
    if (i % 3 === 1 || (i > 9 && wave > 3)) Object.assign(c, { state: 2, reps: 2 + (wave % 5), due: Date.now() + 5 * 86_400_000, last: Date.now() - (1 + wave) * 86_400_000 });
  });
}

// Fichiers joints d'exemple (lecture, vue « Fichiers »).
{
  const reseaux = seed.notes.find((n) => n.title.includes('Networks'));
  const os = seed.notes.find((n) => n.title.includes('Operating'));
  const demo: Array<[string | undefined, string, string, string]> = [
    [reseaux?.id, 'networks-lecture.pdf', 'application/pdf', 'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUiA1IDAgUl0gL0NvdW50IDIgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA0MjAgNTk1XSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNyAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCAxMzUgPj4Kc3RyZWFtCkJUIC9GMSAyNCBUZiA0MCA1MjAgVGQgKE5ldHdvcmtzIC0gbGVjdHVyZSBub3RlcyApIFRqIEVUIEJUIC9GMSAxMyBUZiA0MCA0ODAgVGQgKFJlYWQgaW5zaWRlIE5vdGVDb3JlLCB3aXRoIG5vIHN5c3RlbSBwbHVnLWluLiAgKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA0MjAgNTk1XSAvQ29udGVudHMgNiAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNyAwIFIgPj4gPj4gPj4KZW5kb2JqCjYgMCBvYmoKPDwgL0xlbmd0aCAxMDcgPj4Kc3RyZWFtCkJUIC9GMSAyNCBUZiA0MCA1MjAgVGQgKFBhZ2UgMikgVGogRVQgQlQgL0YxIDEzIFRmIDQwIDQ4MCBUZCAoUGFnZXMgYXJlIGRyYXduIHdoZW4geW91IHJlYWNoIHRoZW0uICApIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKNyAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCnhyZWYKMCA4CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMjEgMDAwMDAgbiAKMDAwMDAwMDI0NyAwMDAwMCBuIAowMDAwMDAwNDMzIDAwMDAwIG4gCjAwMDAwMDA1NTkgMDAwMDAgbiAKMDAwMDAwMDcxNyAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDggL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjc4NwolJUVPRgo='],
    [reseaux?.id, 'layered-model.svg', 'image/svg+xml', 'PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0ODAiIGhlaWdodD0iMzAwIiBmb250LWZhbWlseT0ic2Fucy1zZXJpZiIgZm9udC1zaXplPSIyMCI+PHJlY3Qgd2lkdGg9IjQ4MCIgaGVpZ2h0PSIzMDAiIGZpbGw9IiNmNmY1ZjEiLz48ZyBmaWxsPSIjMWMxYzIwIj48cmVjdCB4PSI5MCIgeT0iNDAiIHdpZHRoPSIzMDAiIGhlaWdodD0iNDYiLz48cmVjdCB4PSI5MCIgeT0iOTYiIHdpZHRoPSIzMDAiIGhlaWdodD0iNDYiLz48cmVjdCB4PSI5MCIgeT0iMjA4IiB3aWR0aD0iMzAwIiBoZWlnaHQ9IjQ2Ii8+PC9nPjxyZWN0IHg9IjkwIiB5PSIxNTIiIHdpZHRoPSIzMDAiIGhlaWdodD0iNDYiIGZpbGw9IiNmNWU2MjUiLz48ZyB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmaWxsPSIjZmZmIj48dGV4dCB4PSIyNDAiIHk9IjcwIj5BcHBsaWNhdGlvbjwvdGV4dD48dGV4dCB4PSIyNDAiIHk9IjEyNiI+VHJhbnNwb3J0PC90ZXh0Pjx0ZXh0IHg9IjI0MCIgeT0iMjM4Ij5MaW5rPC90ZXh0Pjx0ZXh0IHg9IjI0MCIgeT0iMTgyIiBmaWxsPSIjMWMxYzIwIj5JbnRlcm5ldDwvdGV4dD48L2c+PC9zdmc+'],
    [reseaux?.id, 'protocols.csv', 'text/csv', 'TGF5ZXI7UHJvdG9jb2w7UG9ydApBcHBsaWNhdGlvbjtIVFRQOzgwCkFwcGxpY2F0aW9uO0hUVFBTOzQ0MwpUcmFuc3BvcnQ7VENQOy0KVHJhbnNwb3J0O1VEUDstCkludGVybmV0O0lQOy0K'],
    [os?.id, 'lab-log.txt', 'text/plain', 'IyBMYWIgbG9nCgoyMDI2LTEwLTE4ICB0d28gcHJvY2Vzc2VzLCBvbmUgcGlwZQoyMDI2LTEwLTE5ICBtZWFzdXJlZCB0aGUgY29udGV4dCBzd2l0Y2gKMjAyNi0xMC0yMCAgd3JvdGUgdGhlIHJlcG9ydAo='],
    [os?.id, 'processes-lab.zip', 'application/zip', 'UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==']
  ];
  demo.forEach(([noteId, filename, mime, data], i) => {
    if (!noteId) return;
    attachments.push({
      id: newId('att'), noteId, filename, mime, size: Math.round((data.length * 3) / 4),
      createdAt: minutesAgo(30 + i * 90), dataBase64: data
    });
  });
}

/** Suggestion naïve du mock : mots et étiquettes en commun (le vrai calcul est dans le backend Go). */
function mockSuggest(noteId: string, limit: number): FolderSuggestion[] {
  const note = seed.notes.find((n) => n.id === noteId);
  if (!note) return [];
  const words = (t: string) => new Set(t.toLowerCase().match(/[a-zàâçéèêëîïôûùü]{4,}/g) ?? []);
  const mine = words(`${note.title} ${note.content}`);
  const out: FolderSuggestion[] = [];
  for (const f of seed.folders) {
    const others = seed.notes.filter((n) => n.folderId === f.id && n.id !== noteId);
    if (!others.length) continue;
    const pool = new Set<string>();
    for (const o of others) for (const w of words(`${o.title} ${o.content}`)) pool.add(w);
    const shared = [...mine].filter((w) => pool.has(w));
    const tags = note.tags.filter((t) => others.some((o) => o.tags.includes(t)));
    const score = Math.min(0.95, shared.length / Math.max(8, mine.size) * 1.6 + tags.length * 0.25);
    if (score < 0.1) continue;
    const path: string[] = [];
    for (let cur: Folder | undefined = f; cur; cur = seed.folders.find((x) => x.id === cur?.parentId)) path.unshift(cur.name);
    out.push({
      folderId: f.id, path, score: Math.round(score * 1000) / 1000, tags: tags.slice(0, 3), terms: shared.slice(0, 3),
      confidence: score >= 0.45 ? 'high' : score >= 0.25 ? 'medium' : 'low'
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// Un peu d'arborescence et quelques notes à classer, pour montrer la boîte « À classer ».
{
  const cours = seed.folders.find((f) => f.name === 'Courses');
  const reseaux = seed.notes.find((n) => n.title.includes('Networks'));
  const os = seed.notes.find((n) => n.title.includes('Operating'));
  if (cours) {
    const td = { ...makeFolder('Tutorials', 60 * 24 * 5), parentId: cours.id };
    const tp = { ...makeFolder('Labs', 60 * 24 * 5), parentId: cours.id };
    seed.folders.push(td, tp);
    if (os) os.folderId = td.id;
  }
  if (reseaux) reseaux.folderId = cours?.id ?? reseaux.folderId;
  seed.notes.push(
    makeNote('Firewalls and NAT', 'NAT translates private IP addresses into a public one; a firewall filters packets by protocol and by TCP or UDP port. Routing and gateway.', null, ['networks'], 25),
    makeNote('The Linux scheduler', 'The kernel scheduler picks the next process: priority, quantum, round-robin, context switch and run queues.', null, [], 55),
    makeNote('Interview questions', 'How do you keep what you read? What do you do with a note a month later?', null, [], 130)
  );
}

export const mockApi: NoteCoreApi = {
  async listNotes() {
    await delay();
    return seed.notes
      .filter((n) => !n.deletedAt)
      .map((n) => ({ ...n, tags: [...n.tags] }));
  },

  async listTrashedNotes() {
    await delay();
    return seed.notes
      .filter((n) => n.deletedAt)
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
      .map((n) => ({ ...n, tags: [...n.tags] }));
  },

  async restoreNote(id) {
    await delay();
    const n = seed.notes.find((x) => x.id === id);
    if (!n?.deletedAt) throw new Error('note introuvable dans la corbeille');
    delete n.deletedAt;
    return { ...n, tags: [...n.tags] };
  },

  async deleteNoteForever(id) {
    await delay();
    const idx = seed.notes.findIndex((n) => n.id === id);
    if (idx !== -1) seed.notes.splice(idx, 1);
    // Cascade : les pièces jointes de la note disparaissent.
    for (let i = attachments.length - 1; i >= 0; i--) {
      if (attachments[i].noteId === id) attachments.splice(i, 1);
    }
  },

  async emptyTrash() {
    await delay();
    const doomed = new Set(seed.notes.filter((n) => n.deletedAt).map((n) => n.id));
    seed.notes = seed.notes.filter((n) => !n.deletedAt);
    for (let i = attachments.length - 1; i >= 0; i--) {
      if (doomed.has(attachments[i].noteId)) attachments.splice(i, 1);
    }
    return doomed.size;
  },

  async listFolders() {
    await delay();
    return seed.folders.map((f) => ({ ...f }));
  },

  async createNote(data) {
    await delay();
    const note = makeNote(
      data.title?.trim() ? data.title : tr('Untitled'),
      '',
      data.folderId ?? null,
      [],
      0
    );
    seed.notes.push(note);
    return { ...note };
  },

  async updateNote(id, { keepDate, ...patch }: NotePatch) {
    await delay();
    const idx = seed.notes.findIndex((n) => n.id === id);
    if (idx === -1) throw new Error('note introuvable');
    const prev = seed.notes[idx];
    const next = { ...prev, ...patch, updatedAt: keepDate ? prev.updatedAt : minutesAgo(0) };
    if ((patch.title !== undefined && patch.title !== prev.title) ||
        (patch.content !== undefined && patch.content !== prev.content)) {
      noteVersions.push({
        id: newId('ver'), noteId: id,
        title: next.title, content: next.content, createdAt: minutesAgo(0),
      });
    }
    seed.notes[idx] = next;
    if (patch.content !== undefined) deriveCards(id, patch.content);
    return { ...seed.notes[idx], tags: [...seed.notes[idx].tags] };
  },

  async listNoteVersions(noteId) {
    await delay();
    return noteVersions
      .filter((v) => v.noteId === noteId)
      .slice(-100)
      .reverse()
      .map((v) => ({ id: v.id, title: v.title, createdAt: v.createdAt, chars: v.content.length }));
  },

  async getNoteVersion(versionId) {
    await delay();
    const v = noteVersions.find((x) => x.id === versionId);
    if (!v) throw new Error('version introuvable');
    return { id: v.id, title: v.title, content: v.content, createdAt: v.createdAt, chars: v.content.length };
  },

  async restoreNoteVersion(noteId, versionId) {
    await delay();
    const v = noteVersions.find((x) => x.id === versionId && x.noteId === noteId);
    if (!v) throw new Error('version introuvable');
    const patch: NotePatch = { title: v.title, content: v.content };
    return this.updateNote(noteId, patch);
  },

  async deleteNote(id) {
    await delay();
    // Corbeille : la note est mise de côté, rien n'est détruit — ses
    // pièces jointes et ses cartes la suivent jusqu'à la suppression
    // définitive (deleteNoteForever / emptyTrash).
    const n = seed.notes.find((x) => x.id === id);
    if (n && !n.deletedAt) n.deletedAt = minutesAgo(0);
  },

  async createFolder(name, parentId) {
    await delay();
    const clean = name.trim();
    const parent = parentId ?? null;
    if (seed.folders.some((f) => (f.parentId ?? null) === parent && f.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`a folder “${clean}” already exists here (upper and lower case count as the same)`);
    }
    const folder = { ...makeFolder(clean, 0), parentId: parent };
    seed.folders.push(folder);
    return { ...folder };
  },

  async createFolderTree(parentId, tree) {
    await delay();
    const created: Folder[] = [];
    let existing = 0;
    const rootIds: string[] = [];
    const walk = (parent: string | null, nodes: FolderSpec[], top: boolean): void => {
      for (const sp of nodes) {
        const name = sp.name.trim();
        let f = seed.folders.find((x) => (x.parentId ?? null) === parent && x.name.toLowerCase() === name.toLowerCase());
        if (f) existing += 1;
        else {
          f = { ...makeFolder(name, 0), parentId: parent };
          seed.folders.push(f);
          created.push({ ...f });
        }
        if (top) rootIds.push(f.id);
        walk(f.id, sp.children ?? [], false);
      }
    };
    walk(parentId, tree, true);
    return { created, existing, rootIds };
  },

  async moveFolder(id, parentId) {
    await delay();
    const f = seed.folders.find((x) => x.id === id);
    if (!f) throw new Error('dossier introuvable');
    for (let cur: string | null | undefined = parentId; cur; cur = seed.folders.find((x) => x.id === cur)?.parentId) {
      if (cur === id) throw new Error('a folder cannot be moved into itself or one of its subfolders');
    }
    f.parentId = parentId;
  },

  async moveNotes(noteIds, folderId) {
    await delay();
    for (const id of noteIds) {
      const n = seed.notes.find((x) => x.id === id);
      if (n) n.folderId = folderId;
    }
  },

  async suggestFolders(noteId) {
    await delay(60);
    return mockSuggest(noteId, 3);
  },

  async inbox() {
    await delay(60);
    const items: InboxItem[] = seed.notes
      .filter((n) => !n.folderId)
      .map((n) => ({ noteId: n.id, suggestions: mockSuggest(n.id, 2) }));
    return items.sort((a, b) => (b.suggestions[0]?.score ?? -1) - (a.suggestions[0]?.score ?? -1));
  },

  async renameFolder(id, name) {
    await delay();
    const idx = seed.folders.findIndex((f) => f.id === id);
    if (idx === -1) throw new Error('dossier introuvable');
    seed.folders[idx] = { ...seed.folders[idx], name: name.trim(), updatedAt: minutesAgo(0) };
    return { ...seed.folders[idx] };
  },

  async setFolderColor(id, color) {
    await delay();
    const f = seed.folders.find((x) => x.id === id);
    if (!f) throw new Error('dossier introuvable');
    f.color = color;
  },

  async deleteFolder(id) {
    await delay();
    const idx = seed.folders.findIndex((f) => f.id === id);
    if (idx === -1) throw new Error('dossier introuvable');
    const parent = seed.folders[idx].parentId ?? null;
    seed.folders.splice(idx, 1);
    // Rien n'est perdu : notes et sous-dossiers montent d'un niveau.
    for (const f of seed.folders) if (f.parentId === id) f.parentId = parent;
    const affected = seed.notes.filter((n) => n.folderId === id);
    for (const n of affected) n.folderId = parent;
    return affected.map((n) => ({ ...n }));
  },

  async renameTag(from, to) {
    await delay();
    for (const n of seed.notes) n.tags = [...new Set(n.tags.map((t) => (sameTag(t, from) ? to : t)))];
  },

  async deleteTag(tag) {
    await delay();
    for (const n of seed.notes) n.tags = n.tags.filter((t) => !sameTag(t, tag));
  },

  async searchNotes(query) {
    await delay();
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return seed.notes
      .filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
      )
      .map((n) => ({
        noteId: n.id,
        title: n.title,
        excerpt: n.content.slice(0, 120)
      })) satisfies SearchHit[];
  },

  // Les dialogs d'enregistrement système n'existent pas hors application
  // native : le mock refuse explicitement plutôt que simuler un succès.
  async exportNote() {
    await delay();
    throw new Error("L'export est disponible dans l'application native.");
  },

  async startupReport() {
    // Mock en mémoire : aucun schéma n'est migré, donc aucune copie.
    await delay();
    return '';
  },

  async exportAllNotes() {
    await delay();
    throw new Error("L'export est disponible dans l'application native.");
  },

  async createBackup() {
    await delay();
    throw new Error('La sauvegarde est disponible dans l’application native.');
  },

  async inspectBackup() {
    await delay();
    throw new Error('La restauration est disponible dans l’application native.');
  },

  async restoreBackup() {
    await delay();
    throw new Error('La restauration est disponible dans l’application native.');
  },

  async getSettings() {
    await delay();
    return { ...settings };
  },

  async setSetting(key, value) {
    await delay();
    settings[key] = value;
  },

  // --- export Markdown unidirectionnel (miroir simulé en mémoire) ---

  async markdownExportDir() {
    await delay();
    return settings['markdownExportDir'] ?? '';
  },

  async chooseMarkdownExportDir() {
    await delay();
    // Pas de dialogue système dans le mock : on propose un dossier type.
    settings['markdownExportDir'] = '/tmp/notecore-export';
    return settings['markdownExportDir'];
  },

  async setMarkdownExportDir(dir) {
    await delay();
    if (dir) settings['markdownExportDir'] = dir;
    else delete settings['markdownExportDir'];
  },

  // --- pièces jointes (ADR-006) ---

  async addAttachment(noteId, filename, mime, dataBase64) {
    await delay();
    if (!seed.notes.some((n) => n.id === noteId)) {
      throw new Error('note introuvable');
    }
    const att: MockAttachment = {
      id: newId('att'),
      noteId,
      filename: filename.trim() || 'fichier',
      mime: mime || 'application/octet-stream',
      size: Math.floor((dataBase64.length * 3) / 4),
      createdAt: minutesAgo(0),
      dataBase64
    };
    attachments.push(att);
    return {
      id: att.id,
      noteId: att.noteId,
      filename: att.filename,
      mime: att.mime,
      size: att.size,
      createdAt: att.createdAt
    };
  },

  async listAttachments(noteId) {
    await delay();
    return attachments
      .filter((a) => a.noteId === noteId)
      .map((a) => ({
        id: a.id,
        noteId: a.noteId,
        filename: a.filename,
        mime: a.mime,
        size: a.size,
        createdAt: a.createdAt
      }));
  },

  async readAttachment(id) {
    await delay();
    const att = attachments.find((a) => a.id === id);
    if (!att) throw new Error('attachment not found');
    return { mime: att.mime, filename: att.filename, dataBase64: att.dataBase64 };
  },

  async deleteAttachment(id) {
    await delay();
    const idx = attachments.findIndex((a) => a.id === id);
    if (idx !== -1) attachments.splice(idx, 1);
  },

  async reviewStats() {
    await delay(40);
    const intro = mockCards.filter((c) => c.state !== 0).length;
    const due = mockCards.filter((c) => c.state !== 0 && c.due <= eod()).length;
    const fresh = Math.min(mockCards.filter((c) => c.state === 0).length, Math.max(0, mockReview.newPerDay - 0 * intro));
    const day = 86_400_000;
    const activity = Array.from({ length: 14 }, (_v, i) => (i === 13 ? mockLog.length : [0, 3, 8, 0, 12, 5, 9, 14, 0, 6, 11, 7, 10][i] ?? 0));
    return {
      due,
      new: fresh,
      total: mockCards.length,
      reviewedToday: mockLog.length,
      nextDue: due === 0 && mockCards.length ? new Date(Date.now() + day).toISOString() : '',
      streak: 4,
      activity
    };
  },

  async reviewNext(scope) {
    await delay(40);
    const cards = cardsIn(scope);
    const learned = cards.filter((c) => c.state !== 0).sort((a, b) => a.due - b.due);
    const next =
      learned.find((c) => c.due <= eod()) ??
      cards.find((c) => c.state === 0) ??
      (scope.since ? learned.find((c) => (c.last ?? 0) < Date.parse(scope.since!)) : undefined);
    return next ? cardView(next) : null;
  },

  async reviewCards() {
    await delay(40);
    return mockCards
      .map((c) => {
        const lines = (seed.notes.find((n) => n.id === c.noteId)?.content ?? '').split('\n');
        const mark = c.kind === 'cloze' ? `{{${c.key}::` : `${c.front} ::`;
        return {
          id: c.id,
          noteId: c.noteId,
          key: c.key,
          kind: c.kind,
          front: c.front,
          back: c.back,
          state: c.state,
          due: c.state ? new Date(c.due).toISOString() : '',
          lines: lines.flatMap((l, i) => (l.includes(mark) ? [i] : []))
        };
      })
      .sort((a, b) => a.noteId.localeCompare(b.noteId) || a.lines[0] - b.lines[0]);
  },

  async reviewCount(scope) {
    await delay(20);
    const cards = cardsIn(scope);
    const learned = cards.filter((c) => c.state !== 0);
    const later = learned.filter((c) => c.due > eod());
    const since = scope.since ? Date.parse(scope.since) : Infinity;
    return {
      total: cards.length,
      due: learned.length - later.length,
      new: cards.length - learned.length,
      ahead: later.filter((c) => (c.last ?? 0) < since).length,
      nextDue: later.length && later.length === learned.length ? new Date(Math.min(...later.map((c) => c.due))).toISOString() : ''
    };
  },

  async reviewAnswer(cardId, rating) {
    await delay(40);
    const c = mockCards.find((x) => x.id === cardId);
    if (!c) throw new Error('carte introuvable');
    mockLog.push({ at: Date.now(), prev: { id: c.id, state: c.state, reps: c.reps, due: c.due, last: c.last } });
    c.due = Date.now() + intervalFor(c, rating);
    c.state = rating === 1 ? 1 : 2;
    c.reps += 1;
    c.last = Date.now();
  },

  async reviewUndo() {
    await delay(40);
    const entry = mockLog.pop();
    if (!entry) return null;
    const c = mockCards.find((x) => x.id === entry.prev.id);
    if (!c) return null;
    Object.assign(c, entry.prev);
    return cardView(c);
  },

  async reviewMastery() {
    await delay(40);
    const rows: MasteryRow[] = [];
    for (const f of seed.folders) {
      const ids = new Set(seed.notes.filter((n) => n.folderId === f.id).map((n) => n.id));
      const cs = mockCards.filter((c) => ids.has(c.noteId));
      if (!cs.length) continue;
      const learned = cs.filter((c) => c.state !== 0);
      rows.push({ kind: 'folder', id: f.id, label: f.name, cards: cs.length, learned: learned.length, due: learned.filter((c) => c.due <= eod()).length, retention: learned.length ? 0.86 : 0 });
    }
    return rows;
  },

  async reviewMemory() {
    await delay(40);
    return {
      // Courbe FSRS par défaut, telle que le moteur la transmet.
      decay: -0.1542,
      factor: Math.pow(0.9, 1 / -0.1542) - 1,
      cards: mockCards.map((c) => ({
        noteId: c.noteId,
        folderId: seed.notes.find((n) => n.id === c.noteId)?.folderId ?? '',
        stability: c.last ? Math.pow(1.8, c.reps) : 0,
        seen: c.last ? new Date(c.last).toISOString() : ''
      }))
    };
  },

  async reviewSettings() {
    return { ...mockReview };
  },

  async setReviewSettings(newPerDay, retention) {
    mockReview.newPerDay = newPerDay;
    mockReview.retention = retention;
  },

  async unreadPdfs() {
    return [];
  },
  async savePdfText() {},
  async pdfPage() {
    return 0;
  },
  async listAllAttachments() {
    await delay(40);
    return attachments.map((a) => ({
      id: a.id, noteId: a.noteId, filename: a.filename, mime: a.mime, size: a.size, createdAt: a.createdAt,
      noteTitle: seed.notes.find((n) => n.id === a.noteId)?.title ?? '', folderId: seed.notes.find((n) => n.id === a.noteId)?.folderId ?? null
    }));
  },

  async listArchive() {
    return { entries: [{ name: 'cours/', size: 0, isDir: true }, { name: 'cours/notes.txt', size: 1204, isDir: false }], truncated: false };
  },

  async openAttachment() {
    throw new Error('Opening with the system is available in the application.');
  },

  async shareToFile() {
    throw new Error("L'enregistrement est disponible dans l'application native.");
  },

  async shareStart() {
    await delay(200);
    return { urls: ['http://192.168.1.24:41823/s/Zk3p0wX-demo'], filename: 'Cours.notecore', size: 20480, expiresAt: new Date(Date.now() + 600_000).toISOString(), encrypted: false, notes: 3, attachments: 1 };
  },

  async shareStatus() {
    return { state: 'waiting' as const };
  },

  async shareStop() {},

  async importFromFile() {
    throw new Error("L'import est disponible dans l'application native.");
  },

  async importMarkdownFolder() {
    throw new Error("L'import est disponible dans l'application native.");
  },

  async importFromUrl() {
    throw new Error("L'import est disponible dans l'application native.");
  },

  async importPending() {
    throw new Error("L'import est disponible dans l'application native.");
  },

  async cancelPending() {},

  async appInfo() {
    return { os: 'linux', dataDir: '~/.config/NoteCore', databasePath: '~/.config/NoteCore/notecore.db' };
  },

  async checkForUpdate() {
    await delay();
    return { current: '0.4.0', latest: '', available: false, url: '', name: '' };
  },

  async applyUpdate() {
    await delay();
    return { method: 'mock', message: 'Simulated update (browser preview).', restart: false };
  },

  onUpdateProgress() {
    return () => {};
  },

  // Dans un navigateur, c'est `beforeunload` qui prévient.
  onCloseRequest() {
    return () => {};
  },
  async confirmClose() {},
  async cancelClose() {},

  async openExternal(url: string) {
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  // L'enregistrement passe par un dialog système : indisponible hors
  // application native (comme l'export).
  async saveAttachment() {
    await delay();
    throw new Error("L'enregistrement est disponible dans l'application native.");
  }
};
