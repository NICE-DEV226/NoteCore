// Le visiteur fait ce que fait l'application : il cache un mot, puis on le lui redemande.
const $ = (q, root = document) => root.querySelector(q);
const make = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', textContent: text ?? '' });

// --- surligner un mot de la note ---------------------------------------------
const text = $('#text');
const words = [];
for (const node of [...text.childNodes]) {
  if (node.nodeType === Node.ELEMENT_NODE) {
    // Les mots proposés s'atteignent aussi au clavier.
    const word = make('span', 'word', node.textContent);
    word.tabIndex = 0;
    word.setAttribute('role', 'button');
    word.setAttribute('aria-pressed', 'false');
    node.replaceWith(word);
    words.push(word);
    continue;
  }
  const parts = document.createDocumentFragment();
  for (const part of node.textContent.split(/([\p{L}\p{N}]+)/u)) {
    if (!/^[\p{L}\p{N}]{3,}$/u.test(part)) {
      parts.append(part);
      continue;
    }
    const word = make('span', 'word', part);
    words.push(word);
    parts.append(word);
  }
  node.replaceWith(parts);
}
let picked = [];
text.addEventListener('click', (event) => {
  const word = event.target.closest('.word');
  if (word) toggle(word);
});
text.addEventListener('keydown', (event) => {
  if (!event.target.matches('.word[role]') || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  toggle(event.target);
});
function toggle(word) {
  picked = picked.includes(word) ? picked.filter((w) => w !== word) : [...picked, word];
  const on = picked.includes(word);
  word.classList.toggle('on', on);
  if (word.role) word.setAttribute('aria-pressed', String(on));
  collect();
}

const cards = $('.cards');
function collect() {
  const n = picked.length;
  cards.hidden = n === 0;
  $('.tally').textContent = `${n} card${n > 1 ? 's' : ''}`;
  const stack = $('.stack');
  while (stack.children.length > Math.min(n, 8)) stack.lastChild.remove();
  while (stack.children.length < Math.min(n, 8)) stack.append(make('i'));
  $('#hint').textContent = ['Try it: click a word you want to remember.', 'That is a card. You will be asked again further down.'][n] ?? `${n} cards. You will be asked again further down.`;
  ask(0);
}

// --- la redemander en bas de page ---------------------------------------------
const answers = $('#answers');
/** Une phrase de la note, avec le mot remplacé par un blanc. */
function sentence(word) {
  const range = document.createRange();
  range.selectNodeContents(text);
  range.setEndBefore(word);
  const at = range.toString().length;
  const all = text.textContent;
  const from = all.lastIndexOf('. ', at) < 0 ? 0 : all.lastIndexOf('. ', at) + 2;
  const stop = all.indexOf('. ', at + word.textContent.length);
  const to = stop < 0 ? all.length : stop + 1;
  return [all.slice(from, at), word.textContent, all.slice(at + word.textContent.length, to)];
}
const button = (label, className, action) => {
  const b = make('button', className, label);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
};
function ask(index, moved = false) {
  // Rien de choisi : la page pose une question quand même.
  const deck = picked.length ? picked : [words.find((w) => w.textContent === 'Hermann Ebbinghaus')];
  const [before, word, after] = sentence(deck[index]);
  const blank = make('span', 'blank', word);
  blank.setAttribute('aria-hidden', 'true');
  const hidden = make('span', 'hidden', 'hidden word');
  $('#question').replaceChildren(before, blank, hidden, after);
  $('#origin').textContent = picked.length
    ? `Card ${index + 1} of ${deck.length}, made by you at the top of the page.`
    : 'A card from the note at the top of the page.';
  const show = button('Show answer', 'button', () => {
    blank.classList.add('shown');
    blank.removeAttribute('aria-hidden');
    hidden.remove();
    const next = () => (index + 1 < deck.length ? ask(index + 1, true) : finish(deck.length));
    answers.replaceChildren(button('Again', 'plain', next), button('I knew it', 'button', next));
    answers.lastChild.focus({ preventScroll: true });
  });
  answers.hidden = false;
  answers.replaceChildren(show);
  if (moved) show.focus({ preventScroll: true });
}
function finish(n) {
  $('#origin').textContent = n > 1 ? `${n} cards seen. The session is over.` : 'The session is over.';
  $('#question').textContent = 'In NoteCore, your answer decides the day the card comes back.';
  const get = Object.assign(make('a', 'button', $('[data-download]').textContent), { href: $('[data-download]').href });
  answers.replaceChildren(get, button('Start again', 'plain', () => ask(0, true)));
  get.focus({ preventScroll: true });
}
ask(0);

// --- le surligneur passe sur les mots importants des titres --------------------
const seen = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      target.classList.add('drawn');
      seen.unobserve(target);
    }
  },
  { rootMargin: '0px 0px -18% 0px' }
);
for (const mark of document.querySelectorAll('.pass')) seen.observe(mark);

// --- la courbe d'oubli : mêmes formules que frontend/src/lib/utils/memory.ts ----
const DECAY = -0.1542;
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
const recall = (days, stability) => Math.pow(1 + (FACTOR * days) / stability, DECAY);
const side = (value) => 0.25 + 0.75 * Math.pow(Math.min(1, Math.max(0, (value - 0.5) / 0.5)), 1.3);
const DECKS = [
  ['History', [4, 9, 2, 31, 14, 6, 52, 3, 18, 7, 25, 11, 5, 40, 8, 2]],
  ['Biology', [22, 6, 12, 3, 45, 9, 70, 16, 5, 28, 2, 13]],
  ['French', [60, 34, 8, 21, 90, 15, 4, 48, 27, 10, 6, 75, 19, 38, 12, 55, 3, 24]]
];
const day = $('#day');
const rows = DECKS.map(([name, stabilities]) => {
  const row = make('div', 'row');
  const squares = make('div');
  squares.setAttribute('aria-hidden', 'true');
  for (const _ of stabilities) squares.append(make('i'));
  row.append(make('b', '', name), squares, make('span'));
  $('#rows').append(row);
  return { row, squares, stabilities };
});
const date = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'long' });
function travel() {
  const days = Number(day.value);
  let total = 0;
  let count = 0;
  for (const { row, squares, stabilities } of rows) {
    const values = stabilities.map((s) => recall(days + 1, s));
    values.forEach((v, i) => squares.children[i].style.setProperty('--s', side(v).toFixed(3)));
    const sum = values.reduce((a, b) => a + b, 0);
    row.lastChild.textContent = `${Math.round((100 * sum) / values.length)}%`;
    total += sum;
    count += values.length;
  }
  const share = Math.round((100 * total) / count);
  $('#state').textContent = days === 0 ? `Today, ${share}% remembered` : `On ${date.format(Date.now() + days * 86_400_000)}, ${share}% if you do not review`;
  day.setAttribute('aria-valuetext', $('#state').textContent);
  day.style.setProperty('--at', `${(100 * days) / 90}%`);
}
day.addEventListener('input', travel);
travel();

// --- le bon fichier pour ce visiteur --------------------------------------------
const agent = navigator.userAgent;
const mobile = /Android|iPhone|iPad|Mobile/.test(agent);
const os = mobile ? null : /Windows/.test(agent) ? 'windows' : /Mac OS X/.test(agent) ? 'macos' : /Linux/.test(agent) ? 'linux' : null;
const main = $('[data-download]');
if (os === null || os === 'linux') main.href = '#download';
if (mobile) main.textContent = 'See the downloads';
else if (os) main.textContent = `Download for ${{ windows: 'Windows', macos: 'macOS', linux: 'Linux' }[os]}`;
for (const row of document.querySelectorAll(`tr[data-os="${os}"]`)) row.classList.add('mine');
// Sans réponse de GitHub, les liens mènent à la page des versions.
fetch('https://api.github.com/repos/NICE-DEV226/NoteCore/releases/latest')
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then(({ assets }) => {
    for (const link of document.querySelectorAll('[data-file]')) {
      const file = assets.find((a) => a.name.endsWith(link.dataset.file));
      if (file) link.href = file.browser_download_url;
      // A package added since the last release: nothing to offer yet.
      else link.closest('tr').hidden = true;
    }
    if (os === 'windows' || os === 'macos') main.href = $(`tr[data-os="${os}"] a`).href;
  })
  .catch(() => undefined);
