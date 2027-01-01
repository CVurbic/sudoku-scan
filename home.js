// Igre, the home (notes/mockups/nova-pocetna-9.html): one game at a time. A card per level with your stamp, today's
// Ljestvica beside them, one button that says what comes next, and every game along the bottom. A solved game keeps
// its cards; there is no other start screen. Loaded after the games.

// A game's picture, drawn from its own pieces in its colour (currentColor).
const D_ART = {
  sud: () => { let s = ''; const f = [0, 4, 8, 10, 15, 21, 23, 30, 33, 38, 40, 44, 47, 52, 56, 60, 63, 67, 70, 76, 80];
    for (let i = 0; i < 81; i++) s += `<rect x="${i % 9 * 10 + (i % 9 / 3 | 0) * 2}" y="${(i / 9 | 0) * 10 + (i / 27 | 0) * 2}" width="9" height="9" rx="1.5" fill="currentColor" opacity="${f.includes(i) ? .9 : .14}"/>`;
    return `<svg viewBox="0 0 94 94">${s}</svg>`; },
  din: () => { let s = ''; const m = 'ESEDSDDESEDSSDDESEEDSESDDSEDSEESDSED';
    for (let i = 0; i < 36; i++) { const x = i % 6 * 16 + 8, y = (i / 6 | 0) * 16 + 8;
      s += `<rect x="${x - 7.5}" y="${y - 7.5}" width="15" height="15" rx="3" fill="currentColor" opacity=".1"/>`;
      if (m[i] === 'E') s += `<ellipse cx="${x}" cy="${y + .5}" rx="4.2" ry="5.3" fill="currentColor"/>`;
      if (m[i] === 'D') s += `<circle cx="${x}" cy="${y}" r="4.6" fill="none" stroke="currentColor" stroke-width="2"/>`; }
    return `<svg viewBox="0 0 96 96">${s}</svg>`; },
  nit: () => { let s = ''; for (let i = 0; i < 36; i++) s += `<circle cx="${i % 6 * 16 + 8}" cy="${(i / 6 | 0) * 16 + 8}" r="2" fill="currentColor" opacity=".25"/>`;
    const p = [[0,0],[1,0],[2,0],[2,1],[1,1],[0,1],[0,2],[0,3],[1,3],[1,2],[2,2],[3,2],[3,1],[3,0],[4,0],[5,0],[5,1],[4,1],[4,2],[5,2],[5,3],[4,3],[3,3],[2,3]].map(([x, y]) => `${x * 16 + 8},${y * 16 + 8}`).join(' ');
    return `<svg viewBox="0 0 96 96">${s}<polyline points="${p}" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="8" r="5" fill="currentColor"/></svg>`; },
  min: () => { let s = ''; const g = '..1F2...1222..1x1....111.......1221..';
    for (let i = 0; i < 36; i++) { const x = i % 6 * 16, y = (i / 6 | 0) * 16, c = g[i] || '.', open = c !== 'x' && c !== 'F' && (i % 6 + (i / 6 | 0)) % 3 !== 0;
      s += `<rect x="${x + .5}" y="${y + .5}" width="15" height="15" rx="2.5" fill="currentColor" opacity="${open ? .08 : .35}"/>`;
      if (open && /\d/.test(c)) s += `<text x="${x + 8}" y="${y + 12}" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">${c}</text>`;
      if (c === 'F') s += `<path d="M${x + 6} ${y + 13}V${y + 3}l6 3-6 3" fill="currentColor"/>`; }
    return `<svg viewBox="0 0 96 96">${s}</svg>`; },
  pas: () => `<svg viewBox="0 0 110 90">${[-18, -6, 6, 18].map((r, i) => `<rect x="37" y="12" width="36" height="52" rx="4" transform="rotate(${r} 55 95)" fill="${i === 3 ? 'var(--surface)' : 'currentColor'}" opacity="${i === 3 ? 1 : .25 + i * .2}" stroke="currentColor" stroke-width="${i === 3 ? 1.5 : 0}"/>`).join('')}<path d="M68 47l-5-4.7a3 3 0 0 1 5-3.4 3 3 0 0 1 5 3.4z" fill="#c2352b" transform="rotate(18 55 95)"/></svg>`,
  mj: () => `<svg viewBox="0 0 96 90">${[[0,2,0],[1,2,0],[2,2,0],[3,2,0],[.5,1,0],[1.5,1,0],[2.5,1,0],[1,0,0],[2,0,0],[1,1.2,1],[2,1.2,1],[1.5,.6,2]].map(([x, y, z]) => { const X = 8 + x * 20 - z * 3, Y = 10 + y * 24 - z * 3;
    return `<rect x="${X + 2}" y="${Y + 2}" width="18" height="23" rx="3" fill="currentColor" opacity=".55"/><rect x="${X}" y="${Y}" width="18" height="23" rx="3" fill="var(--surface)" stroke="currentColor" stroke-opacity=".5"/><circle cx="${X + 9}" cy="${Y + 11.5}" r="4" fill="none" stroke="currentColor" stroke-width="1.6"/>`; }).join('')}</svg>`,
};
// The games in the strip's order. board: the leaderboard's level of each card; today: today's saved games (null: not begun);
// open: the daily at a level; again: Nova igra (levels: it asks which one first).
const oneToday = key => { const g = tLoad(key); return g?.date === dayKey() ? g : null; };
const HOME = [
  { g: 'sud', n: 'Sudoku', get board() { return [0, 1, 2, 3].slice(0, levelsOn()).map(sudBoard); }, today: () => readDay().levels, open: l => openDaily(l, dayOn), again: (l, b) => newRandom(l, b), levels: true },
  { g: 'din', n: 'Dinango', board: T_BOARD, today: tToday, open: openTango, again: tangoGame, levels: true },
  { g: 'nit', n: 'Nit', board: [4], today: () => [oneToday('nitDaily')], open: () => openNit(), again: nitGame },
  { g: 'min', n: 'Minolovac', board: M_BOARD, today: mToday, open: openMino, again: minoGame, levels: true },
  { g: 'pas', n: 'Pasijans', board: [6], today: () => [oneToday('pasDaily')], open: () => openPas(), again: () => pasGame() },
  { g: 'mj', n: 'Mahjong', board: [7], today: () => [oneToday('mjDaily')], open: () => openMj(), again: () => mjGame() }];
const hArt = g => { const t = document.createElement('template'); t.innerHTML = `<span class="ico" data-g="${g}">${D_ART[g]().replace('<svg', '<svg aria-hidden="true"')}</span>`; return t.content.firstChild; };
const el = (tag, className, textContent) => Object.assign(document.createElement(tag), { className }, textContent !== undefined && { textContent });

// Where a card stands: { done, late: solved on a later day, ms: the leaderboard's number, going: the clock so far }.
function cardState(G, l, saved, day) {
  const done = !!(saved?.solvedAt || saved?.endedAt);
  return { done, late: done && G.g === 'sud' && !!dailyLate()[`${day}/${l}`], going: !done && saved?.elapsed || 0,
    ms: !done ? null : G.g === 'pas' ? pasDone()[day] ?? pScore(0, saved.elapsed) : saved.elapsed };
}
let homePick = null, homeOf = '', homeSt = [], homeAll = [];   // homePick: the game chosen (its g; null: the first with something left); homeSt: its cards' states; homeAll: solved per game today
try { homePick = sessionStorage.sudokuHome || null; } catch {}
const homeGame = () => HOME.find(G => G.g === homePick) ?? HOME.find(G => G.today().some(s => !(s?.solvedAt || s?.endedAt))) ?? HOME[0];
const homeDay = G => G.g === 'sud' ? dayOn : dayKey();   // only the sudoku has older days
const nextGame = () => HOME.find((G, i) => homeAll[i] < G.board.length);
// The sudoku's home has two pages: three cards (Dnevni, Nova igra, Duel), and Dnevni (the calendar and that day's cards).
let homeCal = false, calMonth = null;   // calMonth "YYYY-MM": another month leafed to
try { homeCal = !!sessionStorage.sudokuCal; } catch {}
const CAL_FROM = '2026-11-01';   // the first days there were dailies to play
const calOn = () => $('games').dataset.page === 'cal';
function showCal(on) {
  homeCal = on;
  calMonth = null;
  dayOn = dayKey();
  drawHome();
}
function pickGame(g) {
  homePick = g;
  if (g !== 'sud') dayOn = dayKey();
  try { g ? sessionStorage.sudokuHome = g : sessionStorage.removeItem('sudokuHome'); } catch {}
}
// Home at a game: where every game's ‹ Igre leads.
function home(g) { pickGame(g); go('games'); }
function showGames() {
  window.inbox?.();   // duel.js (loaded after): challenges sent to the account
  drawHome();
}

function drawHome() {
  if (!dayOn || dayOn > dayKey() || !homeCal) dayOn = dayKey();
  try { sessionStorage.sudokuDayOn = dayOn === dayKey() ? '' : dayOn; } catch {}
  const G = homeGame(), sud = G.g === 'sud', day = homeDay(G), today = day === dayKey(), saved = today ? G.today() : readDay(day).levels, all = HOME.reduce((n, x) => n + x.board.length, 0);
  homeAll = HOME.map(x => x.today().filter(s => s?.solvedAt || s?.endedAt).length);
  homeSt = saved.map((s, l) => cardState(G, l, s, day));
  const n = homeAll.reduce((a, b) => a + b), of = [G.g, day, ...homeSt.map(s => s.done)].join();
  if (of !== homeOf) {   // another game or day, or something solved: the next one to play comes first
    homeOf = of;
    const going = homeSt.findIndex(s => s.going), left = homeSt.findIndex(s => !s.done);
    cardLvl = going >= 0 ? going : left >= 0 ? left : homeSt.length - 1;
  }
  $('games').dataset.g = G.g;
  $('games').dataset.page = !sud ? '' : homeCal ? 'cal' : 'cards';
  try { homeCal ? sessionStorage.sudokuCal = '1' : sessionStorage.removeItem('sudokuCal'); } catch {}
  $('menuTitle').textContent = calOn() ? 'Dnevni' : G.n;
  $('modeDaily').querySelector('span').textContent = 'Kalendar, ' + new Date().toLocaleDateString('hr', { day: 'numeric', month: 'numeric' });
  $('modeDaily').querySelector('.day').textContent = new Date().getDate();
  const min = Math.ceil((new Date().setHours(24, 0, 0, 0) - Date.now()) / 60000), rest = n === all && today;
  $('menuDate').replaceChildren(rest ? el('b', '', 'Sve riješeno') : new Date(day + 'T12:00').toLocaleDateString('hr', { weekday: 'long', day: 'numeric', month: 'long' }), document.createElement('br'),
    rest ? `Nove igre za ${min >= 60 ? `${min / 60 | 0} h ` : ''}${min % 60} min` : el('b', '', today ? `Riješeno ${n} od ${all}` : 'Raniji dan'));
  $('dayLate').hidden = today;
  $('hcards').classList.toggle('solo', G.board.length === 1);
  $('hcards').classList.toggle('four', homeSt.length === 4);
  $('homeDays').replaceChildren(...homeSt.map((s, l) => homeCard(G, l, s, saved[l], day)));
  $('menuDots').replaceChildren(...G.board.length === 1 ? [] : homeSt.map((s, l) => {
    const b = Object.assign(el('button', s.done ? 'done' : ''), { ariaLabel: DAILY[l][0], onclick: () => toCard(l) });
    b.append(document.createElement('i'));
    return b;
  }));
  for (const b of $('hstrip').querySelectorAll('.sw')) {
    const i = HOME.findIndex(x => x.g === b.dataset.g), x = HOME[i], full = homeAll[i] === x.board.length;
    b.ariaCurrent = x === G ? 'true' : null;
    b.ariaLabel = `${x.n}, riješeno ${homeAll[i]} od ${x.board.length}`;
    b.classList.toggle('full', full);
    const done = x.today().map(s => !!(s?.solvedAt || s?.endedAt));
    b.querySelector('.bars').replaceChildren(...x.board.map((_, l) => el('i', done[l] ? 'on' : '')));
  }
  if (calOn()) drawCal();
  // the quiet ones; Nova igra is the main button itself once everything today is solved
  $('newBtn').hidden = n === all && today;
  $('scanBtn').hidden = $('drillBtn').hidden = !sud;
  drawResume(sud && !homeCal);
  xwTile();
  toCard(cardLvl, true);
  homeRows();
}
function homeCard(G, l, s, saved, day) {
  const solo = G.board.length === 1, name = solo ? 'Danas' : DAILY[l][0], c = el('div', 'lc'), pickB = el('button', 'pick'), nm = el('div', 'nm'), pic = el('div', 'pic');
  if (!solo) c.dataset.l = l;
  pickB.ariaLabel = `${name}, ${s.done ? `riješeno za ${lvClock(G.board[l], s.ms)}` : s.going ? `u tijeku, ${clock(s.going)}` : 'novo'}`;
  pickB.onclick = () => l !== cardLvl ? toCard(l) : openCard();
  nm.append(el('b', '', name), el('span', 'say'));   // say: the stamp's line in words, where four cards are small (style.css)
  if (s.done && !['pas', 'mj'].includes(G.g)) {   // their end has nothing to look at
    const b = Object.assign(el('button', 'sol', 'Rješenje'), { onclick: () => { toCard(l, true); openCard(); } });
    b.ariaLabel = `Rješenje, ${name.toLowerCase()}`;
    nm.append(b);
  }
  // squares, not digits: the digits show with the clock running (Kreni)
  if (G.g === 'sud') pic.append(saved ? miniGrid({ givens: saved.givens, done: saved.values }, saved.solvedAt) : miniGrid({ givens: dayLayout(day, l) ?? sampleGrid(l) }));
  else pic.append(hArt(G.g).firstChild);
  c.append(pickB, nm, pic);
  return c;
}

// The card chosen: tapped, swiped to the middle (phone) or by the arrows. The button and Ljestvica speak of it.
function toCard(l, still) {
  const s = $('homeDays');
  if (still || !cardsScroll(s)) setCard(l);
  if (cardsScroll(s)) s.scrollTo({ left: l * cardStep(s), behavior: still || reduced() ? 'instant' : 'smooth' });
}
function setCard(l) {
  cardLvl = l;
  for (const id of ['homeDays', 'menuDots']) [...$(id).children].forEach((b, k) => { b.classList.toggle('on', k === l); (b.querySelector('.pick') ?? b).ariaCurrent = String(k === l); });
  const G = homeGame(), s = homeSt[l], left = homeSt.findIndex(x => !x.done), low = k => G.board.length > 1 ? ' ' + DAILY[k][0].toLowerCase() : '', next = nextGame();
  const [text, act] = !s.done ? [s.going ? `Nastavi, ${clock(s.going)}` : 'Igraj' + low(l), openCard]
    : left >= 0 ? [`Dalje:${low(left)}`, () => toCard(left)]
    : homeDay(G) !== dayKey() ? ['Današnji sudoku', () => { calMonth = null; dayOn = dayKey(); drawHome(); }]
    : next ? [`Dalje: ${next.n}`, () => { pickGame(next.g); drawHome(); }]
    : ['Nova igra', newGame];
  $('cardGo').firstChild.textContent = text;
  $('cardGo').onclick = act;
  drawRank();
  stampPlay();
}
async function openCard() {   // made on the first tap (up to ~1 s): the board dims meanwhile
  const G = homeGame(), l = cardLvl, b = $('homeDays').children[l], s = homeSt[l];
  if (!s.done && !s.going) { b.ariaBusy = 'true'; await new Promise(r => setTimeout(r, 30)); b.ariaBusy = null; }
  if (view === 'games') G.open(l);
}
function newGame() {
  const G = homeGame();
  if (!G.levels) return G.again();
  $('newTitle').lastChild.textContent = G.g === 'min' ? '' : 'sa savjetima';
  $('newSheet').showModal();
}
$('newBtn').onclick = newGame;
[...$('newLevels').children].forEach((b, l) => b.onclick = () => { const G = homeGame(); if (G.g !== 'sud') $('newSheet').close(); G.again(l, b); });
$('homeDays').onscroll = () => {
  const s = $('homeDays');
  if (!cardsScroll(s)) return;
  const l = Math.max(0, Math.min(s.children.length - 1, Math.round(s.scrollLeft / cardStep(s))));
  if (l !== cardLvl) setCard(l);
};
addEventListener('resize', () => view === 'games' && toCard(cardLvl, true));
addEventListener('keydown', e => {
  if (view !== 'games' || !/^Arrow(Left|Right)$/.test(e.key) || !$('themes').hidden || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  toCard(Math.max(0, Math.min(homeSt.length - 1, cardLvl + (e.key === 'ArrowRight' ? 1 : -1))), true);
});

// --- Today's times of the game on screen: they stamp the cards (your place, or how many solved it) and fill Ljestvica.
const dayRows = {};   // "day/board" → [{ name, ms }] by time; null: did not load. Kept, so a revisit shows at once
let rowsAsk = 0;
async function homeRows() {
  const G = homeGame(), day = homeDay(G), boards = homeSt.map((_, l) => G.board[l]), ask = ++rowsAsk, key = b => `${day}/${b}`;
  drawStamps();
  await lbFlush();
  const rows = await Promise.all(boards.map(b => lb(`select=name,ms&day=eq.${day}&level=eq.${b}&order=ms,created_at&limit=1000`).then(r => r.ok ? r.json() : Promise.reject()))).catch(() => null);
  boards.forEach((b, l) => dayRows[key(b)] = rows ? rows[l] : dayRows[key(b)] ?? null);
  if (ask !== rowsAsk || view !== 'games') return;   // another game was chosen meanwhile
  drawStamps();
  drawRank();
  stampPlay();
}
// A card's board with you in it: { list: [{ place, name, ms, me, late }], place, n }. Equal times share a place. Solved
// on a later day you are not on it: "(3)", where you would have been.
function cardRows(l) {
  const G = homeGame(), rows = dayRows[`${homeDay(G)}/${G.board[l]}`], s = homeSt[l];
  if (!rows) return null;
  const mine = s.done && !s.late ? rows.findIndex(r => r.name === lbName() && r.ms === s.ms) : -1, others = rows.filter((_, i) => i !== mine);
  const list = others.map(r => ({ ...r, place: others.filter(o => o.ms < r.ms).length + (s.done && !s.late && s.ms < r.ms ? 1 : 0) + 1 }));
  if (!s.done) return { list, n: rows.length };
  const faster = others.filter(r => r.ms < s.ms).length;
  list.splice(faster, 0, { name: lbName() || 'Ti', ms: s.ms, place: faster + 1, me: true, late: s.late });
  return { list, n: rows.length, place: faster + 1 };
}
const placeText = r => r.late ? `(${r.place}.)` : r.place + '.';
const RANK_ROWS = 6;   // 3 on Dnevni, in a box of one height
function drawRank() {
  const rows = calOn() ? 3 : RANK_ROWS, G = homeGame(), l = cardLvl, b = cardRows(l), failed = dayRows[`${homeDay(G)}/${G.board[l]}`] === null, box = $('rankBox');
  $('rankTitle').textContent = 'Ljestvica' + (G.board.length > 1 ? ', ' + DAILY[l][0].toLowerCase() : '');
  $('rankAll').hidden = !b || b.list.length <= rows;
  if (b) $('rankAll').textContent = `Svih ${b.list.length}`;
  $('ranksBtn').disabled = !b?.list.length;
  const [first] = b?.list ?? [], say = b ? first ? `${first.name}, ${lvClock(G.board[l], first.ms)}` : 'Još nitko nije riješio.' : failed ? 'Nema mreže, igrati možeš.' : 'Ljestvica se učitava…';
  $('ranksBtn').replaceChildren(...first ? [el('span', 'medal', '1')] : [], el('b', '', say), ...first ? [el('u', '', 'Ljestvica')] : []);
  if (failed) {
    const again = Object.assign(el('button', 'look', 'Pokušaj ponovno'), { onclick: () => { G.board.forEach(x => delete dayRows[`${homeDay(G)}/${x}`]); drawRank(); homeRows(); } });
    return box.replaceChildren(el('p', '', 'Nema mreže, pa ni ljestvice. Igrati možeš, rezultat šaljemo kasnije.'), again);
  }
  if (!b) { const ol = el('ol', 'wait'); ol.ariaLabel = 'Ljestvica se učitava'; ol.append(...[44, 60, 36].map(w => { const li = el('li', ''), i = el('i', ''); i.style.width = w + '%'; li.append(el('span', ''), i); return li; })); return box.replaceChildren(ol); }
  if (!first) return box.replaceChildren(el('p', '', 'Još nitko nije riješio. Budi prvi.'));
  let show = b.list.slice(0, rows);
  const me = b.list.find(r => r.me);
  if (me && !show.includes(me)) show = [...show.slice(0, -1), me];
  const ol = el('ol', '');
  ol.append(...show.map(r => { const li = el('li', [r.me && 'me', !r.late && PODIUM[r.place]].filter(Boolean).join(' ')); li.append(el('span', '', r.late ? `(${r.place})` : r.place), el('b', '', r.name), el('span', '', lvClock(G.board[l], r.ms))); return li; }));
  box.replaceChildren(ol);
}
$('ranksBtn').onclick = $('rankAll').onclick = () => { rankLvl = cardLvl; go('lead'); };

const PODIUM = { 1: 'p1st', 2: 'p2nd', 3: 'p3rd' };   // gold, silver, bronze (style.css)
// The stamp on a card's board. A new result, or a place changed since you last saw it, lands once (stampPlay).
function drawStamps() {
  const G = homeGame(), day = homeDay(G), seen = stampSeen();
  [...$('homeDays').children].forEach((card, l) => {
    const s = homeSt[l], b = cardRows(l), st = el('span', 'stamp'), num = el('b', ''), sub = el('small', ''), key = `${day}/${G.board[l]}`, was = seen[key];
    card.querySelector('.stamp')?.remove();
    if (!s.done) {
      st.classList.add('empty');
      num.textContent = '?';
      sub.textContent = b ? b.n ? `${b.n} riješilo` : 'još nitko' : '';
    } else {
      num.textContent = b ? placeText({ place: b.place, late: s.late }) : '✓';
      sub.textContent = lvClock(G.board[l], s.ms).split(' · ')[0];
      if (s.late) st.classList.add('late'); else if (PODIUM[b?.place]) st.classList.add(PODIUM[b.place]);
      if (b && !s.late && was !== b.place) { Object.assign(st.dataset, { key, place: b.place, ...was && { was } }); if (was) num.textContent = was + '.'; else st.classList.add('wait'); }
    }
    st.append(num, sub);
    card.querySelector('.say').textContent = s.going ? 'U tijeku' : sub.textContent;
    card.querySelector('.pic').append(st);
  });
}
const stampSeen = () => { try { return JSON.parse(localStorage.sudokuStamps || '{}'); } catch { return {}; } };
// Only on a card you can see (the phone: the one in the middle); once, then it just stands there.
function stampPlay() {
  if (view !== 'games') return;
  [...$('homeDays').children].forEach((card, i) => {
    const s = card.querySelector('.stamp[data-place]');
    if (!s || cardsScroll($('homeDays')) && i !== cardLvl) return;
    const { key, place, was } = s.dataset, num = s.querySelector('b'), out = 'cubic-bezier(.23, 1, .32, 1)';
    delete s.dataset.place;
    s.classList.remove('wait');
    try { localStorage.sudokuStamps = JSON.stringify({ ...stampSeen(), [key]: +place }); } catch {}
    if (reduced()) { num.textContent = place + '.'; return s.animate([{ opacity: 0 }, {}], 200); }
    if (!was) {   // slammed down, the card gives under it
      s.animate([{ transform: 'scale(2.1) rotate(-6deg)', opacity: 0 }, { opacity: 1, offset: .5 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: 250, easing: 'cubic-bezier(.77, 0, .175, 1)', fill: 'backwards' });
      return card.animate([{ scale: 1 }, { scale: .965 }, { scale: 1 }], { duration: 260, delay: 490, easing: out });
    }
    setTimeout(() => num.animate([{}, { transform: 'translateY(-40%)', opacity: 0 }], { duration: 150, easing: out }).finished.then(() => {
      num.textContent = place + '.';
      num.animate([{ transform: 'translateY(40%)', opacity: 0 }, {}], { duration: 220, easing: out });
    }), 350);
  });
}

// The strip: every game, its bars filled as its levels are solved. A tap shows the game's cards.
$('hstrip').prepend(...HOME.map(G => {
  const b = Object.assign(el('button', 'sw'), { id: { sud: 'tileSudoku', din: 'tileTango', nit: 'tileNit', min: 'tileMino', pas: 'tilePas', mj: 'tileMj' }[G.g] }), ico = hArt(G.g);
  b.dataset.g = G.g;
  ico.insertAdjacentHTML('beforeend', '<span class="ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>');
  b.append(ico, G.n, el('span', 'bars'));
  b.onclick = e => {
    homeCal = false;
    pickGame(G.g);
    drawHome();
    if (e.detail && !reduced()) $('hcards').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });   // not from the keyboard
  };
  return b;
}));
// Dnevni's calendar: a tick for a day with all its levels solved, else a dot a level (solved, solved later, begun).
function drawCal() {
  const today = dayKey(), [y, m] = (calMonth ?? dayOn).split('-').map(Number), month = `${y}-${String(m).padStart(2, '0')}`;
  const first = new Date(y, m - 1, 1), pad = (first.getDay() + 6) % 7, len = new Date(y, m, 0).getDate();
  const done = dailyDone(), late = dailyLate(), all = dayStore(), blank = n => '<span class="e"></span>'.repeat(n);
  const cells = Array.from({ length: len }, (_, i) => {
    const d = new Date(y, m - 1, i + 1), date = dayKey(d);
    const r = [0, 1, 2, 3].slice(0, levelsOn(date)).map(l => done[`${date}/${l}`] ? 'f' : late[`${date}/${l}`] ? 'l' : all[date]?.[l]?.elapsed && !all[date][l].solvedAt ? 's' : '');
    const n = r.filter(x => x === 'f' || x === 'l').length;
    const marks = n === r.length ? '✓' : r.some(x => x) ? r.map(x => `<i class="${x}"></i>`).join('') : '';
    return `<button class="day${n === r.length ? ' full' : ''}${date === today ? ' today' : ''}" data-day="${date}"${date > today || date < CAL_FROM ? ' disabled' : ''} aria-pressed="${date === dayOn}" aria-label="${d.toLocaleDateString('hr', { day: 'numeric', month: 'long' })}, riješeno ${n} od ${r.length}">${i + 1}<em aria-hidden="true">${marks}</em></button>`;
  }).join('');
  // always six weeks, so nothing under the calendar moves from month to month
  $('cal').innerHTML = `<div class="mh"><button data-m="-1" aria-label="Prethodni mjesec"${month <= CAL_FROM.slice(0, 7) ? ' disabled' : ''}>‹</button><b>${first.toLocaleDateString('hr', { month: 'long', year: 'numeric' })}</b><button data-m="1" aria-label="Sljedeći mjesec"${month >= today.slice(0, 7) ? ' disabled' : ''}>›</button></div>
    <div class="g">${['po', 'ut', 'sr', 'če', 'pe', 'su', 'ne'].map(x => `<span>${x}</span>`).join('')}${blank(pad)}${cells}${blank(42 - pad - len)}</div>
    <div class="legend"><span>✓ sve riješeno</span><span><i class="f"></i> riješena razina</span><span><i class="s"></i> započeta</span><span><i class="l"></i> riješena kasnije</span></div>`;
}
$('cal').onclick = e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const { m, day } = b.dataset;
  if (m) {
    const [y, was] = (calMonth ?? dayOn).split('-').map(Number);
    calMonth = dayKey(new Date(y, was - 1 + +m, 1)).slice(0, 7);
    drawCal();
  } else {
    calMonth = day.slice(0, 7);
    dayOn = day;
    drawHome();
  }
  $('cal').querySelector((m ? `[data-m="${m}"]` : `[data-day="${day}"]`) + ':not(:disabled)')?.focus({ preventScroll: true });
};
$('dayBack').onclick = () => showCal(false);

// The three cards' pictures, in the theme's own colours.
{
  const grid = (x, y, w, c, fill) => { const q = w / 3; return `<g transform="translate(${x} ${y})"><rect width="${w}" height="${w}" rx="${w * .12}" fill="var(--surface)" stroke="${c}" stroke-width="3.5"/>${fill.map(i => `<rect x="${i % 3 * q + 4}" y="${(i / 3 | 0) * q + 4}" width="${q - 8}" height="${q - 8}" rx="3" fill="${c}" opacity=".55"/>`).join('')}<path d="M${q} 3V${w - 3}M${2 * q} 3V${w - 3}M3 ${q}H${w - 3}M3 ${2 * q}H${w - 3}" stroke="${c}" stroke-width="1.5" opacity=".6"/></g>`; };
  const ink = 'color-mix(in srgb, var(--text) 80%, transparent)', art = body => `<svg class="art" viewBox="0 0 200 130" aria-hidden="true">${body}</svg>`;
  [art(`<rect x="42" y="14" width="116" height="106" rx="12" fill="var(--surface)" stroke="${ink}" stroke-width="3"/><path d="M42 40V26q0-12 12-12h92q12 0 12 12v14z" fill="var(--hard)"/><path d="M70 8v14M130 8v14" stroke="${ink}" stroke-width="6" stroke-linecap="round"/><text class="day" x="100" y="98" text-anchor="middle" font-size="52" font-weight="700" fill="var(--text)"></text>`),
    art(`<g transform="rotate(-9 70 74)">${grid(34, 38, 74, ink, [1, 5])}</g><g transform="rotate(10 140 62)">${grid(108, 30, 64, 'var(--medium)', [0, 8])}</g><circle cx="152" cy="100" r="20" fill="var(--medium)"/><path d="M152 90v20M142 100h20" stroke="#1d1a14" stroke-width="4" stroke-linecap="round"/>`),
    art(`<g transform="rotate(-10 58 70)">${grid(18, 30, 80, 'var(--c-sud)', [0, 3, 4, 6])}</g><g transform="rotate(10 142 70)">${grid(102, 30, 80, 'var(--hard)', [2, 4, 5, 8])}</g><path d="M112 6L86 70h16L90 124l30-74h-17z" fill="var(--medium)" stroke="var(--ground)" stroke-width="4"/>`)]
    .forEach((svg, i) => $('modes').children[i].insertAdjacentHTML('afterbegin', svg));
}
$('modeDaily').onclick = () => showCal(true);
$('modeNew').onclick = () => newGame();
$('modeDuel').onclick = () => $('duelBtn').click();

// No screen scrolls (Povijest, a list, aside). style.css fits the usual sizes; on anything still too tall, in turn: the help
// text goes, the board shrinks, and what is left is scaled as a whole.
// shortcut: CSS zoom last; a screen that lands there often should get its own layout.
const FIT = { game: 'board', tango: 'tb', nit: 'nb', mino: 'mb', pas: 'pt', mj: 'mjWrap' };
let fitFor, zoomed;
function squeeze() {
  const root = document.documentElement, over = () => root.scrollHeight - innerHeight;
  const main = $(view === 'games' ? 'hmain' : view), board = FIT[view] && $(FIT[view]);
  if (zoomed) zoomed.style.zoom = zoomed.style.width = zoomed.style.alignSelf = '';
  zoomed = null;
  // a board keeps its size until the screen changes, so nothing jumps under a finger
  const key = [view, innerWidth, innerHeight].join();
  if (key !== fitFor) {
    fitFor = key;
    document.body.classList.remove('tight');
    for (const id of Object.values(FIT)) $(id).style.width = $(id).style.justifySelf = $(id).style.alignSelf = '';
    if (view === 'pas') drawPas();
    if (view === 'mj') drawMj();
  }
  if (['past', 'xw', 'xwplay'].includes(view) || over() <= 0) return;
  document.body.classList.add('tight');
  for (let i = 0; board && i < 4 && over() > 0; i++) {
    const { offsetWidth: w, offsetHeight: h } = board, next = Math.max(Math.min(w, 220), Math.floor(w - over() * Math.max(1, w / h)));
    if (next >= w) break;
    Object.assign(board.style, { width: next + 'px', justifySelf: 'center', alignSelf: view === 'game' && innerWidth >= 880 ? 'start' : 'center' });
    if (view === 'pas') drawPas();
    if (view === 'mj') drawMj();
  }
  if (over() <= 0) return;
  zoomed = main;
  Object.assign(main.style, { width: main.offsetWidth + 'px', alignSelf: 'center' });   // same layout, only smaller
  let z = 1;
  for (let i = 0; i < 6; i++) {
    const o = over(), h = main.getBoundingClientRect().height;
    if (o <= 0 || h <= o + 1) break;
    main.style.zoom = z *= (h - o - 1) / h;
  }
}
let squeezing;
const squeezeSoon = () => { cancelAnimationFrame(squeezing); squeezing = requestAnimationFrame(squeeze); };
new MutationObserver(squeezeSoon).observe($('games'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-g', 'data-page'] });
new MutationObserver(squeezeSoon).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
new ResizeObserver(squeezeSoon).observe(document.body);   // the page grew: a tip, a note, a list
addEventListener('resize', squeezeSoon);
document.fonts.ready.then(squeezeSoon);

// The header. Igre: today, at the first game with something left.
$('tabGames').onclick = () => { homeCal = false; dayOn = dayKey(); home(null); };
$('tabPast').onclick = () => go('past');
