// Duel: two people, the same sudoku, live; the faster one wins. No server code: each device sends its whole
// state over a public Supabase Realtime channel "duel-<code>" (plain Phoenix protocol, no supabase-js) on
// every change and every 3 s, so a locked phone, a lost network or a reload mend themselves. Each device
// times itself from its own start. The duel is this tab's (sessionStorage); its results are kept in duelLog.
// On the board the duel object is the task (task.duel = the code): solo, like the daily (an Izazov: below).
// ponytail: whoever has the link is in, and times are self-reported; fine between friends.

const DUEL_WS = 'wss://fgllmnemukhouwyebfop.supabase.co/realtime/v1/websocket?vsn=1.0.0&apikey=' + LB_KEY;
let duel = null;   // { duel: code, me, level, round, givens, solution, ready, start, ms, values, notes, elapsed, foe, on }
let duelSock = null, duelRef = 0, duelLvl = 1, duelSent = '', duelPhase = '', duelWatching = false, duelCompare = false, duelWPrev = '';

const duelName = () => { try { return localStorage.duelName || lbName() || authGet()?.email.split('@')[0] || ''; } catch { return ''; } };
const duelSave = () => { try { duel ? sessionStorage.sudokuDuel = JSON.stringify(duel) : sessionStorage.removeItem('sudokuDuel'); } catch {} };
const duelFilled = () => [...duel.values].filter((v, i) => v !== '0' && !duel.givens[i]).length;   // filled, not right: nothing is judged
const duelBlanks = () => duel.givens.filter(d => !d).length;
const duelFoe = () => duel.foe?.round === duel.round ? duel.foe : null;   // the friend, in this round
const duelFoeName = () => duel.foe?.name || 'Prijatelj';
// A duel is timed to the hundredth.
const duelClock = ms => `${clock(ms)},${String(Math.floor(ms / 10) % 100).padStart(2, '0')}`;

function duelPush(topic, event, payload) {
  if (duelSock?.readyState === 1) duelSock.send(JSON.stringify({ topic, event, payload, ref: String(++duelRef) }));
}
function duelSend() {
  if (!duel) return;
  duelPush('realtime:duel-' + duel.duel, 'broadcast', { type: 'broadcast', event: 's', payload: { id: duel.me, u: authGet()?.id, name: duelName(), level: duel.level,
    round: duel.round, givens: duel.givens.join(''), ready: duel.ready, filled: duelFilled(), ms: duel.ms,
    steps: duel.ms ? ghostSteps(duel.givens, duel.log ?? []) : undefined,   // done: my whole race, for theirs
    values: duelFoe()?.ms && !duel.ms ? duel.values : undefined,
    notes: duelFoe()?.ms && !duel.ms ? duel.notes : undefined,
    num: duelFoe()?.ms && !duel.ms ? duel.num : undefined } });   // only once the friend is done: they may watch
}
function duelConnect() {
  duelSock?.close();
  if (duel.ghost) return void (duelSock = null);   // an Izazov plays a recording: nothing to talk to
  const s = duelSock = new WebSocket(DUEL_WS);
  s.onopen = () => { duelPush('realtime:duel-' + duel.duel, 'phx_join', { config: { broadcast: { self: false }, private: false } }); duelSend(); };
  s.onmessage = e => { try { const m = JSON.parse(e.data); if (s === duelSock && m.event === 'broadcast') duelHear(m.payload.payload); } catch (err) { console.error(err); } };
  s.onclose = () => s === duelSock && duel && setTimeout(() => s === duelSock && duel && duelConnect(), 2000);
}

// A round's clean slate.
function duelRound(givens, solution, level, round) {
  duelWatching = duelCompare = false;
  Object.assign(duel, { givens, solution, level, round, ready: false, start: null, ms: null, values: '0'.repeat(81), notes: [], elapsed: 0, log: undefined, nlog: undefined });
  duelSent = '';
}

// The friend's state: from outside, so only what checks out is taken.
function duelHear(m) {
  if (!duel || typeof m?.id !== 'string' || m.id === duel.me || !Number.isInteger(m.round) || !/^\d{81}$/.test(m.givens) || ![0, 1, 2].includes(m.level)) return;
  if (duel.foe && m.id !== duel.foe.id && Date.now() - duel.foe.seen < 10000) return;   // a third one with the link
  const fresh = !duel.foe, wasDone = !!duel.foe?.ms;
  // A rematch: the higher round wins; both pressed at once: the lower id's sudoku.
  if (m.round > duel.round || (m.round === duel.round && !duel.start && m.givens !== duel.givens.join('') && m.id < duel.me)) {
    const g = [...m.givens].map(Number), sols = solve(g, 2);
    if (sols.length !== 1) return;
    const was = task === duel;
    duelRound(g, sols[0], m.level, m.round);
    if (was) { clearBoard(); loadSaved(); if (view === 'game') go('duel'); }   // the last round's board goes
  }
  duel.foe = { id: m.id, name: String(m.name || '').slice(0, 20), round: m.round, ready: m.ready === true,
    filled: Math.min(81, Math.max(0, m.filled | 0)), ms: Number.isFinite(m.ms) && m.ms > 0 ? m.ms : null, seen: Date.now(), told: duel.foe?.told, u: UUID.test(m.u) ? m.u : undefined,
    steps: m.round === duel.round && typeof m.steps === 'string' && ghostRun(m.steps, duelBlanks()) ? m.steps : null,
    values: /^\d{81}$/.test(m.values) ? m.values : null,
    notes: Array.isArray(m.notes) && m.notes.length === 81 && m.notes.every(n => typeof n === 'string' && /^[1-9]{0,9}$/.test(n)) ? m.notes : null,
    num: Number.isInteger(m.num) && m.num > 0 && m.num < 10 ? m.num : 0 };
  if (m.u && duel.befriended !== m.u) befriendLater(duel.befriended = String(m.u), duel.foe.name);   // played live = friends
  if (duel.foe.ms && duel.start && !duel.ms && m.round === duel.round && duel.foe.told !== m.round) {
    duel.foe.told = m.round;
    say(`*${duelFoeName()}*: riješeno za ${duelClock(duel.foe.ms)}. Dovrši i ti!`);
  }
  if (fresh || (duel.foe.ms && !wasDone)) duelSend();   // answer at once, not in 3 s (and show the board to a finished friend)
  duelStep();
}

// Izazov: a duel against someone's recorded solve, from a link (&iz=steps&od=name). A step is a cell filled
// ("-": erased), written as the tenths of a second since the step before, in base 36. A leading "_": solved with
// help (Savjet, right / wrong shown), so whoever is challenged gets the same.
function ghostSteps(givens, log) {
  const full = new Set(), out = [];
  let last = 0;
  for (const [i, d, t] of log) {
    if (givens[i] || !!d === full.has(i)) continue;
    d ? full.add(i) : full.delete(i);
    const at = Math.round(t / 100);
    out.push((d ? '' : '-') + (at - last).toString(36));
    last = at;
  }
  return out.join('.');
}
// → [[ms, cells filled by then]], or null: a link is outside input.
function ghostRun(s, blanks) {
  if (!/^-?[0-9a-z]{1,6}(\.-?[0-9a-z]{1,6}){0,300}$/.test(s)) return null;
  let at = 0, n = 0;
  const run = s.split('.').map(x => [at += parseInt(x.replace('-', ''), 36) * 100, n += x[0] === '-' ? -1 : 1]);
  return n === blanks ? run : null;
}
const unhelped = s => String(s ?? '').replace(/^_/, '');
const recording = () => (solo() ? '' : '_') + ghostSteps(task.givens, state().log);   // '_': solved with help
function duelGhost(givens, solution, steps, name, cid, u) {   // cid: sent to my account (inbox) by u, not by link
  const help = steps.startsWith('_'), run = ghostRun(steps.slice(+help), givens.filter(d => !d).length);
  if (!run) { home('sud'); return say('Ovaj izazov nije ispravan.', Infinity); }
  if (duel?.ghost?.steps !== steps) {
    duelOpen('iz' + Date.now().toString(36), givens, solution,
      Math.min(2, Math.max(0, LEVELS.indexOf(diffLevel(difficulty(givens, solution))))), { steps, help, run, ms: run.at(-1)[0], name: String(name || 'Prijatelj').slice(0, 20) });
  }
  if (cid) Object.assign(duel.ghost, { cid, u });
  go('duel');
}
// The recording as the friend, at this moment of my solve (once I am done: their whole time).
function ghostPlay() {
  const g = duel?.ghost;
  if (!g) return;
  const t = duel.ms ? Infinity : duel.start ? Date.now() - duel.start : -1, done = t >= g.ms;
  let filled = 0;
  for (const [at, n] of g.run) { if (at > t) break; filled = n; }
  duel.foe = { id: 'ghost', name: g.name, round: 0, ready: true, filled, ms: done ? g.ms : null, seen: Date.now(), values: null, notes: null, num: 0, told: duel.foe?.told, u: g.u, steps: unhelped(g.steps) };
  if (done && !duel.ms && !duel.foe.told) { duel.foe.told = true; say(`*${g.name}*: riješeno za ${duelClock(g.ms)}. Dovrši i ti!`); }
}

// Both ready → the start, 3 s ahead. Then everything that shows it.
function duelStep() {
  if (!duel) return;
  ghostPlay();
  if (!duel.start && duel.ready && duelFoe()?.ready) {
    duel.start = Date.now() + 3000;
    duelBoard();
  }
  duelLog();
  duelSave();
  duelShow();
}

// A result as soon as anyone finishes (they started together, so the first one in has won); the other's time later.
function duelLog() {
  const foeMs = duelFoe()?.ms ?? null;
  if (duel.ghost?.cid && duel.ms && !duel.ghost.sent) {   // the sender hears by itself
    duel.ghost.sent = true;
    stash('sudokuReplies', q => ({ ...q, [duel.ghost.cid]: { ms: Math.round(duel.ms), steps: ghostSteps(duel.givens, duel.log ?? []) } }));
    inbox();
  }
  if (!duel.start || (!duel.ms && !foeMs)) return;
  try {
    const all = JSON.parse(localStorage.duelLog || '{}'), id = `${duel.duel}-${duel.round}`;
    // u: their account; givens, mine, his: the sudoku and both recordings (ghostSteps), for the race
    all[id] = { at: duel.start, help: duel.ghost?.help || undefined, level: duel.level, foe: duelFoeName(), ms: duel.ms, foeMs: foeMs ?? all[id]?.foeMs ?? null, u: duel.foe?.u ?? all[id]?.u,
      givens: duel.givens.join(''), mine: duel.ms ? ghostSteps(duel.givens, duel.log ?? []) : null, his: duelFoe()?.steps || all[id]?.his || null };
    localStorage.duelLog = JSON.stringify(all);
  } catch {}
}

// duelLog, the latest first; with one friend: by account where both know it, else by name (it survives a new phone).
const duelAll = () => Object.entries(stashed('duelLog', {})).map(([id, e]) => ({ id, ...e })).sort((a, b) => b.at - a.at);
const duelGames = f => duelAll().filter(e => f.id && e.u ? e.u === f.id : e.foe.toLowerCase() === f.name.toLowerCase());
// 1: mine, -1: theirs, 0: a tie. No time of mine: they finished and I did not; none of theirs: I did, first.
const duelWon = e => e.ms == null ? -1 : e.foeMs == null ? 1 : Math.sign(e.foeMs - e.ms);
const tally = list => [list.filter(e => duelWon(e) > 0).length, list.filter(e => duelWon(e) < 0).length];
// By friend's name: { name, at, n, won, lost }.
function duelStats() {
  const by = new Map();
  for (const e of duelAll()) {
    const key = e.foe.toLowerCase(), f = by.get(key) || { name: e.foe, at: e.at, n: 0, won: 0, lost: 0 }, w = duelWon(e);
    by.set(key, f);
    f.n++;
    if (w < 0) f.lost++; else if (w) f.won++;
  }
  return [...by.values()];
}
const duels = n => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'duel' : 'duela'}`;
const duelDay = (at, time) => {
  const d = new Date(at), y = new Date(), hm = time ? ' ' + d.toLocaleTimeString('hr', { hour: 'numeric', minute: '2-digit' }) : '';
  y.setDate(y.getDate() - 1);
  return dayKey(d) === dayKey() ? 'danas' + hm : dayKey(d) === dayKey(y) ? 'jučer' + hm : d.toLocaleDateString('hr', { day: 'numeric', month: 'numeric' });
};
function duelFriends() {   // "Tvoji dueli": everyone I have played; a tap opens the games
  const list = duelStats();
  $('dNone').hidden = !!list.length;
  $('dList').replaceChildren(...list.map(f => {
    const li = cel('li', {}), b = cel('button', {}), who = cel('span', { className: 't' });
    who.append(cel('b', { textContent: f.name }), cel('small', { textContent: `Zadnji: ${duelDay(f.at)} · ${duels(f.n)}` }));
    b.append(duelAv({ name: f.name }), who, cel('b', { textContent: `${f.won} : ${f.lost}`, className: 'n' }));
    b.onclick = () => { $('dFriends').close(); duelGamesShow({ id: friends.find(x => x.name.toLowerCase() === f.name.toLowerCase())?.friend_id, name: f.name }); };
    li.append(b);
    return li;
  }));
  $('dFriends').showModal();
}

// The duel's sudoku on the board (under a veil until the start).
function duelBoard() {
  task = duel;
  clearHint();
  lastProbs = null;
  lastVecs = Array.from({ length: 81 }, () => []);
  restore(duel);
  celebrated = duel.ms ? duel.solution.join('') : null;
  showTask();
  markConflicts();
  go('game');
  duelTick();
}

// The clock and the countdown; the race on the board.
function duelTick() {
  ghostPlay();
  if (!duel) return;
  if (!duel.start) return duelShow();
  const left = duel.start - Date.now(), on = task === duel && left > 0;
  $('count').hidden = !on;
  if (on) {
    const n = String(Math.ceil(left / 1000));
    if ($('count').textContent !== n) $('count').textContent = n;
    paused = true;
    $('game').classList.add('veiled');
  } else if (task === duel && paused) {
    paused = false;
    $('game').classList.remove('veiled');
  }
  if (!duel.ms) duel.elapsed = Math.max(0, -left);
  const num = task === duel ? +$('cands').dataset.hit || 0 : 0;   // the digit lit on my board: armed, or the picked cell's
  if (!duel.ms && duelFoe()?.ms && num !== duel.num) { duel.num = num; duelSend(); }
  if (task === duel) $('timer').textContent = duelClock(duel.ms ?? duel.elapsed);
  duelShow();
}

// Saved (saveState) from the board: keep it and tell the friend when it changed something they see.
function duelChanged() {
  duelSave();
  const sig = `${duel.values} ${duel.ms} ${duel.notes}`;   // the board, not the count: a digit changed for another is seen too
  if (sig !== duelSent) { duelSent = sig; duelSend(); duelShow(); }
}

// checkSolved on the duel's board.
function duelSolved() {
  duel.ms = duel.elapsed = Math.max(10, Math.floor((Date.now() - duel.start) / 10) * 10);   // to the hundredth, as shown
  duelChanged();
  duelStep();
  const wait = ripple(inputs.map((_, i) => i), 0, 32);
  setTimeout(() => duel?.ms && view === 'game' && task === duel && go('duel'), wait + 200);
}

function duelRace() {
  const on = !!duel?.start && task === duel;
  $('race').hidden = !on;
  if (!on) return;
  const f = duelFoe(), all = duelBlanks();
  for (const [lane, name, filled, ms] of [[$('race').children[0], duelName() || 'Ti', duelFilled(), duel.ms], [$('race').children[1], duelFoeName(), f?.filled ?? 0, f?.ms]]) {
    lane.querySelector('.dav').textContent = name[0].toUpperCase();
    lane.querySelector('.run').style.transform = `translateX(${(ms ? 1 : Math.min(1, filled / all)) * 100}%)`;
    lane.querySelector('b').textContent = ms ? duelClock(ms) : `${filled}/${all}`;
    lane.ariaLabel = `${name}: ${ms ? 'riješeno za ' + duelClock(ms) : `${filled} od ${all}`}`;
  }
}

// Watching the friend (once I am done, they still play): the board of their digits, live. A cell's digit
// that appears flashes (CSS .new), their notes too; nothing judged. The clock is mine (we started together).
const dWCells = [...Array(81)].map(() => document.createElement('i'));
$('dWGrid').append(...dWCells);
const dSolCells = [...Array(81)].map(() => document.createElement('i'));   // mine, solved, to compare with
$('dWSol').append(...dSolCells);
function duelWatchShow(canWatch, watching, f) {
  $('dWatch').hidden = !canWatch;
  $('dWatchCard').hidden = $('dWBack').hidden = $('dWCmp').hidden = !watching;
  if (!watching) return void (duelWPrev = '');
  const blanks = duelBlanks(), n = [...f.values].filter((v, i) => v !== '0' && !duel.givens[i]).length, here = Date.now() - f.seen < 8000;
  $('dWFoe').textContent = $('dWCap').textContent = duelFoeName();
  $('dWMine').hidden = $('dWCap').hidden = !duelCompare;
  $('dWatchCard').classList.toggle('cmp', duelCompare);
  $('dWCmp').textContent = duelCompare ? 'Sakrij moje rješenje' : 'Usporedi sa svojim';
  if (duelCompare) dSolCells.forEach((el, i) => { el.textContent = duel.solution[i]; el.className = duel.givens[i] ? 'g' : ''; });
  $('dWAv').textContent = duelFoeName()[0].toUpperCase();
  $('dWN').textContent = `${n} od ${blanks}`;
  $('dWLive').textContent = here ? 'Uživo' : 'Nema veze';
  $('dWLive').classList.toggle('off', !here);
  $('dWatchCard').classList.toggle('off', !here);
  $('dWClock').textContent = duelClock(Math.max(0, Date.now() - duel.start));
  $('dWFill').style.transform = `scaleX(${n / blanks})`;
  $('dWGrid').ariaLabel = `Ploča: ${duelFoeName()}, ${n} od ${blanks} polja`;
  if (!duelWPrev) dWCells.forEach(el => { el.textContent = ''; el.className = ''; delete el.dataset.v; });   // a new look: nothing flashes
  [...$('dWPad').children].forEach((el, i) => el.classList.toggle('on', f.num === i + 1));
  $('dWPad').ariaLabel = f.num ? `Odabrana brojka: ${f.num}` : 'Nema odabrane brojke';
  dWCells.forEach((el, i) => {
    const t = duel.givens[i] ? String(duel.givens[i]) : f.values[i] === '0' ? '' : f.values[i];
    const n = t ? '' : f.notes?.[i] || '', key = t || 'n' + n;
    el.classList.toggle('same', !!f.num && t === String(f.num));
    for (const s of el.children) s.classList.toggle('hit', !!f.num && s.textContent === String(f.num));
    if (el.dataset.v === key) return;
    el.dataset.v = key;
    el.textContent = t;
    el.className = duel.givens[i] ? 'g' : n ? 'n' : '';
    if (n) el.replaceChildren(...[...'123456789'].map(d => Object.assign(document.createElement('span'), { textContent: n.includes(d) ? d : '' })));
    if (t && duelWPrev && !duel.givens[i]) { void el.offsetWidth; el.classList.add('new'); }   // className reset above restarts the flash
    el.classList.toggle('same', !!f.num && t === String(f.num));
    for (const s of el.children) s.classList.toggle('hit', !!f.num && s.textContent === String(f.num));
  });
  duelWPrev = f.values;
}

// --- The cards. A face: the level, me, the score (or "vs") and them, a line under; coloured by its level (CSS). ---
const duelAv = p => cel('span', { className: `dav${p.neu ? ' neu' : ''}${p.on ? ' on' : ''}${p.won ? ' won' : ''}`, textContent: p.neu ? '+' : (p.name[0] || '?').toUpperCase() });
function duelFace({ level, me, foe, mid = '', line = [], code, race }) {
  const face = cel('span', { className: 'face' }), nm = cel('span', { className: 'nm' }), vs = cel('span', { className: 'dvs' }), foot = cel('span', { className: 'dline' });
  const side = (p, cls) => { const s = cel('span', { className: cls }); s.append(duelAv(p), cel('span', { className: 'n', textContent: p.name }), cel('small', { textContent: p.note || '' })); return s; };
  const strong = cel('strong', {});
  face.dataset.l = level;
  nm.append(stairs(level), cel('b', { textContent: LEVELS[level][1] }));
  strong.append(...[mid].flat());
  vs.append(side(me, 'me'), strong, side(foe, 'foe'));
  foot.append(...line);
  face.append(nm, vs, foot);
  if (code) face.append(cel('span', { id: 'dKod', textContent: code }));
  raceable(face, race);
  return face;
}
// The score; a digit that differs from the score before rolls over once (duelRoll).
const duelScore = (now, was = now) => [0, 1].flatMap(i => { const d = cel('span', { className: 'dg', textContent: now[i] }); d.was = was[i]; return i ? [cel('span', { textContent: ':' }), d] : [d]; });
function duelRoll(root) {
  for (const d of root.querySelectorAll('.dg')) {
    if (d.was === +d.textContent) continue;
    const a = cel('i', { textContent: d.was, ariaHidden: 'true' }), b = cel('i', { textContent: d.textContent }), y = reduced() ? 0 : 45, o = { duration: 400, delay: 500, easing: 'ease', fill: 'both' };
    d.replaceChildren(a, b);
    a.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(-${y}%)` }], o).onfinish = () => a.isConnected && d.replaceChildren(b.textContent);
    b.animate([{ opacity: 0, transform: `translateY(${y}%)` }, { opacity: 1, transform: 'none' }], o);
  }
}
const duelGap = ms => ms < 10000 ? `${(ms / 1000).toFixed(2).replace('.', ',')}\u00a0s` : ms < 59500 ? `${Math.round(ms / 1000)}\u00a0s` : clock(ms);
function duelLine(e) {
  const w = duelWon(e), who = w > 0 ? 'Ti' : e.foe;
  return !w ? 'Izjednačeno' : e.ms == null || e.foeMs == null ? `${who} brže` : `${who} brže za ${duelGap(Math.abs(e.ms - e.foeMs))}`;
}
const duelTag = text => cel('span', { className: 'dtag', textContent: text });

// The screen: who (a circle; '' = someone new) and the level (the card in the middle), then one button.
// Opened, it turns to the friend and the level of an unseen result; seen, the server hears it (fresh: new in this visit).
let found = '', foundShown = '';   // a username picked in the search, not a friend (yet)
const foundWaits = () => sentRows.some(r => r.to_name === found);   // one unanswered challenge per stranger
let palSel, palCur = '', palAuto = true, palsSig = '', cardSig = '', fresh = [], rolled = '';
function duelEnter() {
  palAuto = true;
  fresh = [];
  palsSig = cardSig = '';
  found = $('dQ').value = '';
  duelShow();
}
function palSeen(r) { social(`challenges?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify({ seen: true }) }); }
function duelNew() {
  const me = authGet()?.id, played = friends.map(f => [f, duelGames({ id: f.friend_id, name: f.name })])
    .sort((a, b) => (b[1][0]?.at || 0) - (a[1][0]?.at || 0) || a[0].name.localeCompare(b[0].name, 'hr'));
  const news = inboxRows.filter(r => r.from_id === me && friends.some(f => f.friend_id === r.to_id));
  const theirs = inboxRows.filter(r => r.from_id !== me && friends.some(f => f.friend_id === r.from_id));   // to play
  if (palAuto && (news.length || theirs.length)) { palSel = news[0]?.to_id ?? theirs[0].from_id; duelLvl = (news[0] ?? theirs[0]).level; palAuto = false; }
  palCur = palSel === '' || friends.some(f => f.friend_id === palSel) ? palSel : played[0]?.[0].friend_id ?? '';
  const seen = news.filter(r => r.to_id === palCur);
  if (seen.length) {
    fresh.push(...seen);
    inboxRows = inboxRows.filter(r => !seen.includes(r));
    seen.forEach(palSeen);
    inboxShow();
  }
  const [f, games] = played.find(([f]) => f.friend_id === palCur) ?? [null, []], waits = f => news.filter(r => r.to_id === f.friend_id && r.to_id !== palCur).length;
  if (palCur) found = '';
  $('dFind').classList.toggle('off', !!palCur);
  const sig = JSON.stringify([found, palCur, played.map(([f]) => [f.friend_id, f.name, palOnline(f), waits(f)]), games.map(e => [e.id, e.ms, e.foeMs]), fresh.map(r => r.id), sentRows.map(r => r.id), theirs.map(r => r.id)]);
  if (sig === palsSig) return;   // a list redrawn under the finger would eat the tap
  palsSig = sig;
  if (racing?.matches('.face')) stopRace();   // one in the games' sheet goes on
  const all = tally(games);
  $('dHead').textContent = 'Izazovi';
  $('dSub').textContent = found ? `${found}: ${foundWaits() ? 'čeka odgovor' : 'još niste igrali'}` : !f ? 'Isti sudoku, tko će brže?' : games.length ? `${f.name}, ukupno ${all.join(' : ')}` : `${f.name}: još niste igrali`;
  $('dCards').replaceChildren(...[0, 1, 2].map(l => {
    const b = cel('button', { className: 'lcard' }), list = games.filter(e => e.level === l), last = list[0], ask = theirs.find(r => r.from_id === palCur && r.level === l), got = fresh.filter(r => r.to_id === palCur && r.level === l), back = got.filter(r => r.reply_ms > 0);
    const line = found ? [foundWaits() ? 'Čeka odgovor' : 'Još niste igrali'] : !f ? ['Pošalji link ili kod'] : back.length > 1 ? [duelTag(`${back.length} ${back.length % 10 > 1 && back.length % 10 < 5 && (back.length < 11 || back.length > 14) ? 'nova' : 'novih'}`), 'Pogledaj rezultate']
      : back.length ? [duelTag('Novo'), duelLine(last)] : got.length ? [duelTag('Novo'), 'Izazov odbijen']
      : ask ? [duelTag('Novo'), `vrijeme ${clock(ask.ms)}`]
      : last ? [duelLine(last)] : [sentRows.some(r => r.to_id === palCur && r.level === l) ? 'Čeka odgovor' : 'Još niste igrali'];
    b.append(duelFace({ level: l, me: { name: 'Ti', won: last && duelWon(last) > 0 }, foe: f ? { name: f.name, on: palOnline(f), won: last && duelWon(last) < 0 } : found ? { name: found } : { name: 'Netko novi', neu: true },
      mid: last ? duelScore(tally(list), tally(list.filter(e => !back.some(r => e.id === 'ch-' + r.id)))) : 'vs', line, race: last }));
    b.onclick = () => l !== duelLvl ? duelCard(l) : f && duelGamesShow({ id: f.friend_id, name: f.name });
    return b;
  }));
  $('dDots').replaceChildren(...[0, 1, 2].map(l => { const b = cel('button', { ariaLabel: LEVELS[l][1], onclick: () => duelCard(l) }); b.append(cel('i', {})); return b; }));
  const left = $('dWho').scrollLeft;
  $('dWho').hidden = !friends.length;
  $('dWho').replaceChildren(...[...played.map(([f]) => f), null].map(f => {
    const b = cel('button', { ariaPressed: String((f?.friend_id ?? '') === palCur) }), asks = theirs.filter(r => r.from_id === f?.friend_id), n = f && waits(f) + asks.length;
    b.append(duelAv(f ? { name: f.name, on: palOnline(f) } : { neu: true }), cel('span', { className: 'n', textContent: f?.name ?? 'Novi' }));
    if (n) b.append(cel('span', { className: 'bdg', textContent: n, ariaLabel: `Novo: ${n}` }));
    b.onclick = () => {
      palSel = f?.friend_id ?? '';
      palAuto = false;
      found = $('dQ').value = '';
      if (n) duelLvl = (news.find(r => r.to_id === palSel) ?? asks[0]).level;
      duelNew();
    };
    return b;
  }));
  $('dWho').scrollLeft = left;
  duelCard(duelLvl, true);
  if (found && found !== foundShown) for (const el of $('dCards').querySelectorAll('.foe'))   // they arrive on the card
    el.animate([{ opacity: 0, filter: 'blur(2px)', transform: reduced() ? 'none' : 'scale(.94)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.23,1,.32,1)' });
  foundShown = found;
  const roll = palCur + fresh.map(r => r.id);
  if (fresh.length && roll !== rolled) duelRoll($('dCards'));
  rolled = roll;
}
function duelCard(i, still) {
  const s = $('dCards');
  if (still || !cardsScroll(s)) setDuelCard(i, still);
  if (cardsScroll(s)) s.scrollTo({ left: i * cardStep(s), behavior: still || reduced() ? 'instant' : 'smooth' });
  cardDepth(s);
}
function setDuelCard(i, still) {
  duelLvl = i;
  for (const id of ['dCards', 'dDots']) [...$(id).children].forEach((b, k) => b.ariaCurrent = String(k === i));
  const f = friends.find(f => f.friend_id === palCur), on = f && palOnline(f);
  $('dGo').disabled = !!found && foundWaits();
  $('dLater').hidden = !on;
  fadeText($('dGo').firstChild, found ? foundWaits() ? 'Čeka odgovor' : 'Pošalji izazov' : !f ? 'Pošalji poziv' : fresh.some(r => r.to_id === palCur && r.level === i && r.reply_ms > 0) ? 'Revanš' : on ? 'Igraj uživo' : 'Pošalji izazov', still);
}
$('dCards').onscroll = () => {
  const s = $('dCards');
  if (!s.children.length || !cardsScroll(s)) return;
  cardDepth(s);
  const i = Math.max(0, Math.min(2, Math.round(s.scrollLeft / cardStep(s))));
  if (i !== duelLvl) setDuelCard(i);
};
$('dCards').onpointerdown = () => { palAuto = false; };
addEventListener('resize', () => view === 'duel' && duelPhase === 'new' && duelCard(duelLvl, true));
addEventListener('keydown', e => {
  if (view !== 'duel' || duelPhase !== 'new' || !/^Arrow(Left|Right)$/.test(e.key) || e.target.matches('input') || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  palAuto = false;
  duelCard(Math.max(0, Math.min(2, duelLvl + (e.key === 'ArrowRight' ? 1 : -1))), true);
});

// The games with one friend, one row per sudoku: which one, when, both times; a race where both recordings are here.
function duelGamesShow(f) {
  const games = duelGames(f).slice(0, 60), row = (l, givens, at, times, right, isNew, race) => {
    const li = cel('li', {}), can = duelRuns(race), b = cel(can ? 'button' : 'div', { className: 'dgm' }), th = cel('span', { className: 'th' }), t = cel('span', { className: 't' }), r = cel('span', { className: 'r' });
    th.dataset.l = l;
    th.append(/^\d{81}$/.test(givens) ? miniGrid({ givens }) : stairs(l));   // before 27. 12. 2026. the sudoku was not kept
    t.append(cel('b', { textContent: `${LEVELS[l]?.[1] ?? ''} · ${duelDay(at, true)}` }), cel('small', { textContent: times }));
    if (isNew) r.append(duelTag('Novo'));
    r.append(cel('span', { textContent: right }));
    b.append(th, t, r);
    raceable(b, race);
    li.append(b);
    return li;
  };
  const sent = f.id ? sentRows.filter(r => r.to_id === f.id) : [], time = ms => ms == null ? '…' : clock(ms), isNew = e => fresh.some(r => 'ch-' + r.id === e.id);
  $('dGamesT').replaceChildren(f.name, ' ', cel('small', { textContent: games.length ? `ukupno ${tally(duelGames(f)).join(' : ')}` : '' }));
  $('dGamesL').replaceChildren(...sent.map(r => row(r.level, r.givens, r.created_at, `Ti ${clock(r.ms)} · ${f.name} …`, 'Čeka odgovor')),
    ...games.sort((a, b) => isNew(b) - isNew(a)).map(e => row(e.level, e.givens, e.at, `Ti ${time(e.ms)} · ${f.name} ${time(e.foeMs)}`, duelLine(e), isNew(e), e)));
  if (!$('dGamesL').children.length) $('dGamesL').append(cel('li', { textContent: 'Još niste igrali.' }));
  $('dGamesHint').hidden = !$('dGamesL').querySelector('.can');
  $('dGames').showModal();
}

// --- The race: both recordings again, a whole game in 10 s, the two heads side by side; then why it was lost
// (the slower one's longest stop), then the result. On hover, or a tap where nothing else opens. ---
const RACE_S = 10;
let racing = null, raceRaf = 0, raceWait = 0;
function duelRuns(e) {   // → [mine, theirs], each [[ms, cells filled by then]], or null
  if (!e?.mine || !e.his || !/^\d{81}$/.test(e.givens)) return null;
  const n = [...e.givens].filter(d => d === '0').length, a = ghostRun(String(e.mine), n), b = ghostRun(String(e.his), n);
  return a && b && [a, b];
}
function raceable(el, e) { if (duelRuns(e)) { el.classList.add('can'); el.game = e; } }
function raceOff(host) {
  if (!host.classList.contains('racing')) return;
  host.classList.remove('racing');
  host.querySelector('.drace').remove();
  for (const el of host.querySelector('.dvs, .t').children) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease' });
}
function stopRace() {
  clearTimeout(raceWait);
  cancelAnimationFrame(raceRaf);
  if (!racing) return;
  raceOff(racing);
  racing.querySelector('.dline, .r').replaceChildren(...racing.rest);
  racing = null;
}
function raceRun(host) {
  stopRace();
  racing = host;
  const e = host.game, runs = duelRuns(e), names = ['Ti', e.foe], won = duelWon(e), lost = won > 0 ? 1 : won < 0 ? 0 : -1, blanks = runs[0].at(-1)[1];
  const stop = runs.map(run => run.reduce((m, [at], i) => { const s = at - (run[i - 1]?.[0] ?? 0); return s > m.s ? { s, n: run[i - 1]?.[1] ?? 0, at } : m; }, { s: 0, n: 0, at: 0 }));   // s long, with n cells filled, until at
  const why = lost < 0 ? 'Izjednačeno' : stop[lost].s > stop[1 - lost].s ? `${names[lost]}: stanka ${clock(stop[lost].s)} na ${stop[lost].n + 1}. polju` : `${names[lost]}: sporije cijelim putem`;
  const box = cel('span', { className: 'drace' }), out = host.querySelector('.dline, .r'), end = Math.max(runs[0].at(-1)[0], runs[1].at(-1)[0]), W = end * .055;
  box.append(...names.map((name, i) => { const lane = cel('span', { className: 'dlane' }), at = cel('i', {}); at.hidden = i !== lost || !why.includes('stanka'); lane.append(at, duelAv({ name })); return lane; }));
  host.rest = [...out.childNodes];
  host.classList.add('racing');
  host.querySelector('.dvs, .t').append(box);
  box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease' });
  const lanes = [...box.children], heads = lanes.map(l => l.lastChild), wide = heads[0].offsetWidth, room = lanes[0].clientWidth - wide;
  // Every cell pushes its head on gradually (over 2 W), so it glides and really stands still only in a long stop.
  const soft = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
  if (lost >= 0) lanes[lost].firstChild.style.left = `${wide / 2 + room * stop[lost].n / blanks}px`;
  let ahead = -1;
  const show = t => {
    const done = t >= end + W, pos = runs.map(run => run.reduce((s, [at, n], i) => s + (n - (run[i - 1]?.[1] ?? 0)) * soft((t - at + W) / (2 * W)), 0));
    if (done) ahead = lost < 0 ? -1 : 1 - lost; else if (Math.abs(pos[0] - pos[1]) > .8) ahead = pos[0] > pos[1] ? 0 : 1;
    heads.forEach((h, i) => { h.style.transform = `translateX(${room * Math.max(0, pos[i]) / blanks}px)`; h.classList.toggle('lead', i === ahead); });
    if (lost >= 0 && t >= stop[lost].at - stop[lost].s / 2) lanes[lost].firstChild.classList.add('on');
    out.textContent = done ? why : clock(Math.max(0, Math.min(end, t)));
    if (done) raceWait = setTimeout(() => {   // the reason is read, then the result; it stays until the pointer leaves
      raceOff(host);
      host.matches('.face') ? out.textContent = duelLine(e) : out.replaceChildren(...host.rest);
      out.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease' });
    }, 2000);
    return done;
  };
  if (reduced()) return show(end + W);
  const t0 = performance.now(), step = now => { if (!show(-W + (now - t0) / (RACE_S * 1000) * (end + 2 * W))) raceRaf = requestAnimationFrame(step); };
  raceRaf = requestAnimationFrame(step);
}
document.addEventListener('pointerover', e => {
  if (view !== 'duel' || e.pointerType !== 'mouse') return;
  const h = e.target.closest('.dgm.can, #dCards [aria-current="true"] > .can, #dCard > .can');
  if (h && h === racing) return;
  stopRace();
  if (h) raceWait = setTimeout(() => raceRun(h), 250);   // passing over is not asking
});
document.addEventListener('click', e => {
  const h = view === 'duel' && e.target.closest('.dgm.can, #dCard > .can');
  if (h && !h.classList.contains('racing')) raceRun(h);   // over: once more
});

// The duel's screen: new (whom, which level), the waiting room, the result, watching; and its button in the header.
function duelShow() {
  duelRace();
  $('duelBtn').querySelector('.t').textContent = duel ? 'Nastavi duel' : 'Izazovi';
  if (view !== 'duel') return;
  const f = duel && duelFoe(), ghost = duel?.ghost, on = f && !f.ms;   // on: they still play
  const phase = !duel ? 'new' : !duel.start ? 'lobby' : !duel.ms ? 'play' : duelWatching && on ? 'watch' : 'end';
  if (phase === 'play') return duelBoard();
  if (phase !== duelPhase) palsSig = cardSig = '';
  duelPhase = phase;
  for (const el of $('duel').querySelectorAll('[data-in]')) el.hidden = !el.dataset.in.split(' ').includes(phase);
  $('dInbox').hidden = phase !== 'new' || !$('dInbox').children.length;
  $('dNoName').hidden ||= !!duelName();
  duelWatchShow(phase === 'end' && on && !!f.values, phase === 'watch', f);
  if (phase === 'watch') return;
  if (phase === 'new') { $('dWho').hidden = !friends.length; $('dFind').hidden = !!authGet() && myUser == null; duelNew(); return setDuelCard(duelLvl, true); }
  const name = duelName() || 'Ti', foe = duelFoeName();
  let card, head, sub, go;
  if (phase === 'lobby') {
    const here = duel.foe && Date.now() - duel.foe.seen < 8000;
    if (ghost) $('dCopy').hidden = $('dAlt').hidden = true;
    head = ghost ? 'Izazov' : 'Čekaonica';
    sub = ghost ? `${ghost.name} te izaziva. Dok rješavaš, vidiš njihov napredak, bez brojeva.${ghost.help ? ' Imaš istu pomoć: Savjet i što je točno.' : ''}` : 'Kreće kad ste oboje spremni';
    go = ghost ? 'Kreni' : duel.ready ? 'Čekamo prijatelja…' : 'Spreman';
    card = { level: duel.level, me: { name, note: ghost ? '' : duel.ready ? 'Spreman ✓' : 'Stisni Spreman' }, code: ghost ? null : duel.duel,
      foe: { name: foe, on: !ghost && here, note: ghost ? `Riješeno za ${duelClock(ghost.ms)}` : here ? f?.ready ? 'Spreman ✓' : 'Ovdje je' : duel.foe ? 'Nema veze' : 'Čekamo…' } };
  } else {
    const games = duelGames({ id: duel.foe?.u, name: foe }), id = `${duel.duel}-${duel.round}`, e = games.find(e => e.id === id) ?? { ms: duel.ms, foeMs: f?.ms ?? null, foe }, w = duelWon(e);
    const list = games.filter(e => e.level === duel.level), pal = ghost?.cid && friends.some(f => f.friend_id === ghost.u);
    $('dAnalysis').hidden = !duel.log?.length;
    $('dGo').hidden = !!ghost?.cid && !pal;   // by account it is sent already (duelLog)
    head = on || !f ? 'Prvi na cilju!' : !w ? 'Izjednačeno' : w > 0 ? 'Pobjeda!' : `${foe}: brže`;
    sub = on || !f ? `${foe} još rješava: ${f?.filled ?? 0} od ${duelBlanks()}` : `${foe}, ukupno ${tally(games).join(' : ')}`;
    go = ghost && !pal ? 'Javi rezultat' : 'Revanš';
    card = { level: duel.level, me: { name, note: duelClock(duel.ms), won: w > 0 }, foe: { name: foe, note: f?.ms ? duelClock(f.ms) : '…', won: w < 0 },
      score: [tally(list), tally(list.filter(e => e.id !== id))], line: f?.ms ? [duelLine(e)] : [], race: e };
  }
  $('dHead').textContent = head;
  $('dSub').textContent = sub;
  $('dGo').firstChild.textContent = go;
  $('dGo').disabled = phase === 'lobby' && duel.ready;
  const sig = JSON.stringify(card);
  if (sig === cardSig) return;   // called 5 times a second: a race under way stays
  cardSig = sig;
  stopRace();
  $('dCard').replaceChildren(duelFace({ ...card, mid: card.score ? duelScore(...card.score) : '' }));
  if (card.score && rolled !== duel.duel + duel.round) { rolled = duel.duel + duel.round; duelRoll($('dCard')); }
}

const duelLink = () => `${shareLink(duel.givens)}&vs=${duel.duel}`;
const duelInvite = () => duelShare(duelLink(), `Sudoku duel (${LEVELS[duel.level][1]}): isti sudoku, tko će brže? Kod: ${duel.duel}`);
async function duelShare(url, text) {
  if (navigator.share) try { return await navigator.share({ title: 'Sudoku Scan', text, url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); say('Kopirano. Pošalji prijatelju.'); }
  catch { say(url, Infinity); }
}
const duelId = () => Math.random().toString(36).slice(2, 8).padEnd(6, '0');
// The code: the level's letter (L, S, T) and 5 characters (no I, L, O, 0, 1) that also seed the sudoku, so
// whoever types it makes the same one (makeDaily is the dailies' way: the same for everyone).
const DUEL_CODE = /^[LST][A-Z0-9]{5}$/;
const duelCode = lvl => 'LST'[lvl] + Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.random() * 31 | 0]).join('');
const duelSeed = code => makeDaily('d' + code, 'LST'.indexOf(code[0]));

function duelOpen(code, givens, solution, level, ghost) {
  duel = { duel: code, me: duelId(), foe: null, ghost };
  duelRound(givens, solution, level, 0);
  duelSave();
  duelConnect();
}
// A link with &vs= (openShared, the sudoku already checked).
function duelJoin(givens, solution, code) {
  if (duel?.duel !== code) duelOpen(code, givens, solution, Math.min(2, Math.max(0, LEVELS.indexOf(diffLevel(difficulty(givens, solution))))));
  go('duel');
}
function duelQuit() {
  const was = task === duel;
  duelWatching = duelCompare = false;
  duel = null;
  duelSock?.close();
  duelSock = null;
  duelSave();
  if (was) { clearBoard(); loadSaved(); }
  go('games');
  duelShow();
}

$('duelBtn').onclick = () => { inbox(); duel?.start && !duel.ms ? duelBoard() : go('duel'); };
$('duelBack').onclick = () => go('games');
$('dName').oninput = () => { try { localStorage.duelName = $('dName').value.trim(); } catch {} duelShow(); };
$('dName').onchange = duelSend;
$('dGo').onclick = async () => {
  const btn = $('dGo'), pal = duel ? duel.ghost?.cid && duel.ms && friends.find(f => f.friend_id === duel.ghost.u) : friends.find(f => f.friend_id === palCur);
  if (pal && duel) { duelLvl = duel.level; duelQuit(); return palChallenge(pal, btn); }
  if (pal) return palOnline(pal) ? palLive(pal, btn) : palChallenge(pal, btn);
  if (!duel && found) return palChallenge({ name: found, user: found }, btn);
  if (duel?.ghost && duel.ms) return duelShare(location.origin + location.pathname,
    `Sudoku izazov: riješio sam za ${duelClock(duel.ms)}, a ${duel.ghost.name} za ${duelClock(duel.ghost.ms)}.`);
  if (duel && !duel.start) { duel.ready = true; duelSend(); return duelStep(); }
  btn.disabled = true;
  btn.firstChild.textContent = 'Pripremam…';
  await new Promise(r => setTimeout(r, 30));   // let that show before the work (newRandom's way)
  const lvl = duel ? duel.level : duelLvl, code = duel ? null : duelCode(lvl), p = makeDaily('d' + (code || Math.random()), lvl);
  btn.disabled = false;
  if (duel) {   // Revanš: the next round, ready at once
    const was = task === duel;
    duelRound(p.givens, p.solution, lvl, duel.round + 1);
    if (was) { clearBoard(); loadSaved(); }
    duel.ready = true;
    duelSend();
    return duelStep();
  }
  duelOpen(code, p.givens, p.solution, lvl);
  duelShow();
  duelInvite();
};
$('dHave').onclick = () => { $('dJoin').showModal(); $('dCode').focus(); };
$('dMore').onclick = $('dNoName').onclick = () => { $('dName').value = duelName(); $('dUserGo').hidden = !authGet() || myUser == null; $('dUserGo').textContent = myUser ? `Username: ${myUser}` : 'Izaberi username'; $('dNameS').showModal(); $('dName').focus(); };
$('dAll').onclick = duelFriends;
$('dLater').onclick = () => palChallenge(friends.find(f => f.friend_id === palCur), $('dLater'));
$('dGames').onclose = stopRace;
for (const id of ['dGames', 'dFriends', 'dJoin', 'dNameS', 'dUser']) $(id).addEventListener('click', e => e.target === $(id) && $(id).close());
$('dCode').onkeydown = e => { if (e.key === 'Enter') $('dJoinGo').click(); };   // no value back: false would swallow the key
$('dCode').oninput = () => {
  const el = $('dCode'), c = el.value = el.value.toUpperCase().replace(/[^A-Z0-9]/g, ''), ok = DUEL_CODE.test(c), say = $('dSay');
  say.textContent = c.length < 6 ? '' : ok ? `${LEVELS['LST'.indexOf(c[0])][1]} sudoku` : 'Taj kod ne postoji';
  say.className = c.length < 6 ? '' : ok ? 'ok' : 'bad';
  $('dJoinGo').disabled = !ok;
  el.classList.remove('bad');
  el.ariaInvalid = 'false';
  if (c.length === 6 && !ok) { void el.offsetWidth; el.classList.add('bad'); el.ariaInvalid = 'true'; }   // reflow: the shake plays again
};
$('dJoinGo').onclick = async () => {
  const btn = $('dJoinGo'), code = $('dCode').value;
  if (!DUEL_CODE.test(code)) return;
  btn.disabled = true;
  btn.textContent = 'Pripremam…';
  await new Promise(r => setTimeout(r, 30));
  const p = duelSeed(code);
  btn.textContent = 'Pridruži se';
  $('dJoin').close();
  duelOpen(code, p.givens, p.solution, 'LST'.indexOf(code[0]));
  $('dCode').value = $('dSay').textContent = '';
  duelShow();
};
$('dCopy').onclick = async () => {
  const b = $('dCopy'), l = b.lastElementChild;
  try { await navigator.clipboard.writeText(duel.duel); } catch { return say(duel.duel, Infinity); }
  b.classList.add('done');
  l.textContent = 'Kopirano ✓';
  setTimeout(() => { l.textContent = 'Kopiraj kod'; b.classList.remove('done'); }, 1400);
};
$('dAlt').onclick = duelInvite;
$('dWatch').onclick = () => { duelWatching = true; duelShow(); };
$('dWBack').onclick = () => { duelWatching = duelCompare = false; duelShow(); };
$('dWCmp').onclick = () => { duelCompare = !duelCompare; duelShow(); };
$('dQuit').onclick = () => { duelQuit(); go('duel'); };
// --- Izazovi po računu (notes/izazovi.sql): whoever opens my challenge link signed in, or plays a live duel
// with me, becomes a friend (both ways); friends get the next ones straight to their account and see them on Igre, and the result comes back.
// Signed out, offline or without the tables: links, as before. ---
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let myUser = null, friends = [], inboxRows = [], sentRows = [];   // myUser: '' none yet, null not known (or no notes/username.sql)   // sentRows: mine, not answered yet
const stashed = (k, none) => { try { return JSON.parse(localStorage[k]) || none; } catch { return none; } };
function stash(k, change) { try { localStorage[k] = JSON.stringify(change(stashed(k, {}))); } catch {} }   // waits for a network and a sign-in
async function social(path, o = {}) {
  const t = await authToken();
  if (!t) return null;
  return fetch(LB.replace('scores?', path), { ...o, headers: { apikey: LB_KEY, Authorization: 'Bearer ' + t, 'Accept-Profile': 'sudokuscan', 'Content-Profile': 'sudokuscan',
    'Content-Type': 'application/json', ...o.headers } }).catch(() => null);
}
// openShared: a challenge link with the sender's account on it.
function befriendLater(id, name) {
  if (!UUID.test(id) || id === authGet()?.id) return;
  stash('sudokuBefriend', q => ({ ...q, [id]: String(name || '').slice(0, 20) }));
  inbox();
}
// What waits goes out, then friends and what is new for me comes in.
async function inbox() {
  const me = authGet()?.id;
  if (!me) { myUser = null; friends = []; inboxRows = []; sentRows = []; palSock?.close(); palSock = null; return inboxShow(); }
  for (const [key, body] of Object.entries(stashed('sudokuSends', {}))) {
    const { to_user: to, givens, steps, level, ms } = body;
    const r = to ? await social('rpc/send_challenge', { method: 'POST', body: JSON.stringify({ to_username: to, p_givens: givens, p_steps: steps, p_level: level, p_ms: ms }) })
      : await social('challenges', { method: 'POST', body: JSON.stringify(body) });
    if (to && r?.ok) sendSaid[key] = await r.json();
    if (r?.ok || r?.status === 400 || r?.status === 403) stash('sudokuSends', q => (delete q[key], q));   // 403: no longer a friend
  }
  for (const [id, name] of Object.entries(stashed('sudokuBefriend', {}))) {
    const r = await social('rpc/befriend', { method: 'POST', body: JSON.stringify({ other: id, my_name: duelName() || 'Prijatelj', other_name: name }) });
    if (r?.ok) stash('sudokuBefriend', q => (delete q[id], q));
  }
  for (const [id, v] of Object.entries(stashed('sudokuReplies', {}))) {   // -1: declined, else { ms, steps } (before: the ms alone)
    const send = body => UUID.test(id) && social(`challenges?id=eq.${id}&to_id=eq.${me}`, { method: 'PATCH', body: JSON.stringify(body) }), ms = v.ms ?? v;
    let r = await send(v.steps ? { reply_ms: ms, reply_steps: v.steps } : { reply_ms: ms });
    if (r?.status === 400 && v.steps) r = await send({ reply_ms: ms });   // a server without notes/izazovi-utrka.sql: the time alone
    if (r?.ok) stash('sudokuReplies', q => (delete q[id], q));
  }
  const [u, f, c] = await Promise.all([social(`usernames?select=username&user_id=eq.${me}`),
    social(`friends?select=friend_id,name&user_id=eq.${me}&order=name`),
    social(`challenges?select=*&or=(and(to_id.eq.${me},reply_ms.is.null),and(from_id.eq.${me},seen.is.false))&order=created_at.desc&limit=60`)]);
  myUser = u?.ok ? (await u.json())[0]?.username ?? '' : null;
  if (f?.ok) friends = await f.json();
  palConnect();
  if (view === 'duel') duelShow();
  if (!c?.ok) return;
  const waiting = stashed('sudokuReplies', {}), rows = (await c.json()).filter(r => !waiting[r.id]);
  sentRows = rows.filter(r => r.from_id === me && r.reply_ms == null);
  inboxRows = rows.filter(r => !sentRows.includes(r) && !fresh.some(o => o.id === r.id));
  for (const r of rows) if (fresh.some(o => o.id === r.id)) palSeen(r);   // shown already, the server did not hear
  // A reply to mine counts in the record like any duel (once: keyed by the challenge).
  for (const r of inboxRows) if (r.from_id === me && r.reply_ms > 0) stash('duelLog', all => ({ ...all,
    ['ch-' + r.id]: { at: Date.parse(r.created_at), level: r.level, foe: r.to_name, ms: r.ms, foeMs: r.reply_ms,
      u: r.to_id, givens: r.givens, mine: unhelped(r.steps), his: unhelped(r.reply_steps) || null } }));
  inboxShow();
  if (view === 'duel') duelShow();
}
const cel = (tag, props) => Object.assign(document.createElement(tag), props);
function cardRow(name, title, sub, ...buttons) {
  const li = cel('li', {}), who = cel('span', { className: 'who' });
  who.append(cel('b', { textContent: title }), cel('small', { textContent: sub }));
  li.append(cel('span', { className: 'dav', textContent: (name[0] || '?').toUpperCase() }), who, ...buttons);
  return li;
}
function inboxShow() {
  const me = authGet()?.id;
  invites = invites.filter(i => Date.now() - i.at < INVITE_MS);
  const incoming = inboxRows.filter(r => r.from_id !== me), li = (l, el) => { el.dataset.l = l; return el; };
  const list = rows => [...invites.map(i => {
    const go = cel('button', { textContent: 'Igraj', className: 'go' }), x = cel('button', { textContent: '✕', className: 'x', ariaLabel: 'Odbij' });
    go.onclick = () => palJoin(i);
    x.onclick = () => { invites = invites.filter(o => o !== i); inboxShow(); };
    return li('LST'.indexOf(i.code[0]), cardRow(i.name, `${i.name} te zove uživo`, LEVELS['LST'.indexOf(i.code[0])][1], go, x));
  }), ...rows.map(r => {
    const mine = r.from_id === me, name = String(mine ? r.to_name : r.from_name);
    const x = cel('button', { textContent: '✕', className: 'x', ariaLabel: mine ? 'Makni' : 'Odbij' });
    x.onclick = async () => {
      x.disabled = true;
      const res = await social(`challenges?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify(mine ? { seen: true } : { reply_ms: -1 }) });
      if (!res?.ok) { x.disabled = false; return say('Nije uspjelo. Pokušaj ponovno.'); }
      inboxRows = inboxRows.filter(o => o.id !== r.id);   // the row on screen may be older than the list
      inboxShow();
    };
    if (mine) return r.reply_ms < 0 ? cardRow(name, `${name}: izazov odbijen`, LEVELS[r.level]?.[1] || '', x)
      : cardRow(name, `${name}: izazov riješen`, `${r.reply_ms > r.ms ? 'Pobjeda!' : r.reply_ms < r.ms ? 'Brže od tebe.' : 'Izjednačeno.'} Ti ${duelClock(r.ms)}, ${name} ${duelClock(r.reply_ms)}`, x);
    const go = cel('button', { textContent: 'Igraj', className: 'go' });
    go.onclick = () => {
      const g = /^\d{81}$/.test(r.givens) && [...r.givens].map(Number), sols = g ? solve(g) : [];
      if (sols.length !== 1) return say('Ovaj izazov nije ispravan.');
      duelGhost(g, sols[0], String(r.steps), name, r.id, r.from_id);
    };
    return li(r.level, cardRow(name, `${name} te izaziva`, `${LEVELS[r.level]?.[1] || ''} · za pobijediti ${clock(r.ms)}`, go, x));
  })];
  stackShow(list(inboxRows), [...invites.map(i => 'i' + i.code), ...inboxRows.map(r => r.id + ':' + r.reply_ms)]);
  $('dInbox').replaceChildren(...list(incoming));   // the duel screen: only what I can play
  for (const el of document.querySelectorAll('[data-new]')) Object.assign(el, { hidden: !incoming.length, textContent: incoming.length, ariaLabel: `Novih izazova: ${incoming.length}` });
  $('dInbox').hidden = duelPhase !== 'new' || !$('dInbox').children.length;
}
// Igre's inbox is a stack: one in front, the others' edges under it. A mouse over it (or a tap, the number, a
// keyboard's focus) unfolds it. A card that stays keeps its element, so the others slide into a gap.
function stackShow(cards, keys) {
  const ul = $('inbox'), old = new Map([...ul.querySelectorAll('li[data-k]')].map(li => [li.dataset.k, li]));
  cards = cards.map((li, i) => { li.dataset.k = keys[i]; return old.get(keys[i]) ?? li; });
  for (const li of [...ul.children]) if (li.dataset.k && !cards.includes(li)) li.remove();
  cards.forEach((li, i) => { li.style.setProperty('--i', i); if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i]); });   // the DOM in the stack's order
  ul.style.setProperty('--n', cards.length);
  ul.hidden = !cards.length;
  ul.classList.toggle('many', cards.length > 1);
  $('stackMore').firstChild.textContent = cards.length;
  stackOpen(cards.length > 1 && ul.classList.contains('open'));
}
// now: from the keyboard, at once.
function stackOpen(open, now) {
  const ul = $('inbox');
  ul.classList.toggle('now', !!now);
  ul.classList.toggle('open', open);
  ul.querySelectorAll('li[data-k]').forEach((li, i) => li.inert = !open && i > 0);
  $('stackMore').firstChild.ariaExpanded = String(open);
}
const stacked = () => $('inbox').classList.contains('many');
$('inbox').onclick = e => {
  if (!stacked()) return;
  const b = e.target.closest('button'), open = $('inbox').classList.contains('open'), key = !e.detail;
  if (b?.closest('#stackMore')) stackOpen(!open, key);
  else if (b?.closest('#stackFold')) stackOpen(false, key);
  else if (b?.classList.contains('go')) stackOpen(false);
  else if (!b) stackOpen(!open || !!e.target.closest('li'));   // a card opens it; the dimmed ground folds it
};
$('inbox').onpointerenter = $('inbox').onpointerleave = e => { if (e.pointerType === 'mouse' && stacked()) stackOpen(e.type === 'pointerenter'); };
$('inbox').addEventListener('focusin', e => { if (stacked() && e.target.matches(':focus-visible') && !e.target.closest('#stackMore')) stackOpen(true, true); });
addEventListener('click', e => { if (!e.composedPath().includes($('inbox'))) stackOpen(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('inbox').classList.contains('open')) stackOpen(false, true); });

// The solved card's "Izazovi prijatelja": this sudoku with my solve's recording, to a friend's account or as a link.
function challengeLink() {
  const me = authGet()?.id;
  duelShare(`${shareLink(task.givens)}&iz=${recording()}&od=${encodeURIComponent(duelName())}${me ? '&u=' + me : ''}`,
    `Sudoku izazov (${LEVELS[task.level][1]}): riješio sam za ${clock(state().elapsed)}. Možeš li brže?`);
}
function friendsShow() {
  if (!friends.length) { $('friends').close(); return challengeLink(); }
  const sent = { from_name: duelName() || 'Prijatelj', givens: task.givens.join(''), steps: recording(), level: Math.min(2, task.level), ms: Math.round(state().elapsed) };
  $('frSub').textContent = `Tvoje vrijeme ${clock(sent.ms)}. Prijatelj rješava isti sudoku protiv tvoje snimke.`;
  const stats = duelStats();
  $('frList').replaceChildren(...friends.map(f => {
    const s = stats.find(x => x.name.toLowerCase() === f.name.toLowerCase());
    const b = cel('button', { textContent: 'Izazovi', className: 'go' }), x = cel('button', { textContent: '✕', className: 'x', ariaLabel: `Makni: ${f.name}` });
    b.onclick = async () => {
      b.disabled = true;
      const r = await social('challenges', { method: 'POST', body: JSON.stringify({ ...sent, to_id: f.friend_id, to_name: f.name }) });
      b.textContent = r?.ok ? 'Poslano ✓' : 'Nije poslano';
      b.disabled = !!r?.ok;
    };
    x.onclick = async () => {
      if (!confirm(`Maknuti s popisa: ${f.name}?`)) return;
      const r = await social('rpc/unfriend', { method: 'POST', body: JSON.stringify({ other: f.friend_id }) });
      if (!r?.ok) return say('Nije uspjelo. Pokušaj ponovno.');
      friends = friends.filter(o => o !== f);
      x.parentElement.remove();
    };
    return cardRow(f.name, f.name, s ? `ti ${s.won} : ${s.lost}` : 'Još bez rezultata', b, x);
  }));
  if (!$('friends').open) $('friends').showModal();
}
// --- Izazov po usernameu (notes/username.sql): suggestions from 3 letters; a friend picked there is that friend. ---
let sugRows = [], sugAt = 0, sugAsk = 0, sugTimer;
async function findUsers(q) {   // → [{ username, friend_id }], or null: no answer
  const r = await social('rpc/find_users', { method: 'POST', body: JSON.stringify({ q }) });
  return r?.ok ? r.json() : null;
}
function sugShow(open) {
  $('dSug').classList.toggle('open', open);
  $('dQ').ariaExpanded = String(open);
  if (!open) $('dQ').removeAttribute('aria-activedescendant');   // the rows stay while it fades
}
function sugMark(i) {
  sugAt = i;
  [...$('dSug').children].forEach((li, k) => li.ariaSelected = String(k === i));
  $('dQ').setAttribute('aria-activedescendant', 'sug' + i);
}
function sugDraw(rows, q) {
  sugRows = rows || [];
  $('dSug').replaceChildren(...sugRows.map((u, i) => {
    const li = cel('li', { id: 'sug' + i, role: 'option' }), t = cel('span', { className: 't' }), b = cel('b', {}), pal = u.friend_id && friends.find(f => f.friend_id === u.friend_id), s = duelGames({ id: u.friend_id, name: pal ? pal.name : u.username });
    b.append(cel('mark', { textContent: u.username.slice(0, q.length) }), u.username.slice(q.length));
    t.append(b, cel('small', { textContent: [pal ? `Prijatelj: ${pal.name}` : null, s.length ? `${tally(s).join(' : ')}` : pal ? null : 'Još niste igrali'].filter(Boolean).join(', ') }));
    li.append(duelAv({ name: u.username }), t);
    li.onclick = () => sugPick(u);
    li.onpointermove = e => e.pointerType === 'mouse' && sugAt !== i && sugMark(i);
    return li;
  }));
  if (!sugRows.length) {
    const li = cel('li', { className: 'none', role: 'presentation' }), link = cel('button', { type: 'button', textContent: 'Pošalji link' });
    link.onclick = () => { $('dQ').value = ''; $('dQ').blur(); $('dGo').click(); };
    li.append(cel('span', { textContent: rows ? 'Nitko nema taj username' : 'Nema veze. Pokušaj ponovno.' }), ...rows ? [link] : []);
    $('dSug').append(li);
  }
  sugShow(true);
  sugRows.length ? sugMark(0) : $('dQ').removeAttribute('aria-activedescendant');
}
function sugPick(u) {
  const pal = friends.find(f => f.friend_id === u.friend_id);
  palSel = pal ? pal.friend_id : '';
  palAuto = false;
  found = pal ? '' : u.username;
  $('dQ').value = found;
  $('dQ').blur();
  duelNew();
}
function sugType() {
  const q = $('dQ').value.trim().toLowerCase(), ask = ++sugAsk;
  clearTimeout(sugTimer);
  if (found) { found = ''; duelNew(); }
  if (q.length < 3) return sugShow(false);
  sugTimer = setTimeout(async () => {
    const rows = await findUsers(q);
    if (ask === sugAsk && document.activeElement === $('dQ')) sugDraw(rows, q);
  }, 200);
}
// On a phone the keyboard covers the lower half: what is above the field leaves, and it slides up (FLIP).
function findLift(up) {
  const el = $('dFind'), was = el.getBoundingClientRect().top;
  $('duel').classList.toggle('finding', up && innerWidth < 800);
  const d = was - el.getBoundingClientRect().top;
  if (d && !reduced()) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.32,.72,0,1)' });
  if (!up && duelPhase === 'new') duelCard(duelLvl, true);
}
function userSheet() {
  $('dNameS').close();
  $('dUserIn').value = myUser || '';
  $('dUserSay').textContent = '3 do 20 znakova: slova bez kvačica, brojke, točka, crtica';
  $('dUserSave').disabled = true;
  $('dUser').showModal();
  $('dUserIn').focus();
}
$('dQ').onfocus = () => {
  if (!authGet()) { $('dQ').blur(); return $('acctBar').onclick(); }   // signed out: sign in first
  if (myUser === '') { $('dQ').blur(); return userSheet(); }
  palAuto = false;
  palSel = '';
  findLift(true);
  if (!found) sugType();
};
$('dQ').onblur = () => { sugAsk++; clearTimeout(sugTimer); sugShow(false); findLift(false); };
$('dQ').oninput = sugType;
$('dQ').onkeydown = e => {
  if (e.key === 'Escape') return void $('dQ').blur();
  if (!$('dSug').classList.contains('open') || !sugRows.length) return;
  if (e.key === 'Enter') sugPick(sugRows[sugAt]);
  if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); sugMark((sugAt + (e.key === 'ArrowDown' ? 1 : -1) + sugRows.length) % sugRows.length); }
};
$('dSug').onpointerdown = $('dQX').onpointerdown = e => e.preventDefault();   // the field keeps its focus until the choice
$('dQX').onclick = () => { $('dQ').value = ''; sugType(); $('dQ').focus(); };
let userAsk = 0;
$('dUserIn').oninput = async () => {
  const n = $('dUserIn').value.trim().toLowerCase(), ask = ++userAsk, say = t => $('dUserSay').textContent = t;
  $('dUserSave').disabled = true;
  if (!/^[a-z0-9._-]{3,20}$/.test(n)) return say('3 do 20 znakova: slova bez kvačica, brojke, točka, crtica');
  const rows = await findUsers(n);
  if (ask !== userAsk) return;
  const taken = rows?.some(u => u.username === n);
  say(!rows ? 'Nema veze. Pokušaj ponovno.' : taken ? 'Zauzet, probaj drugi' : n === myUser ? 'To je tvoj username' : 'Slobodan');
  $('dUserSave').disabled = !rows || taken || n === myUser;
};
$('dUserSave').onclick = async () => {
  const n = $('dUserIn').value.trim().toLowerCase();
  $('dUserSave').disabled = true;
  const r = await social('usernames?on_conflict=user_id', { method: 'POST', body: JSON.stringify({ user_id: authGet()?.id, username: n }), headers: { Prefer: 'resolution=merge-duplicates' } });
  if (!r?.ok) { $('dUserSave').disabled = false; return $('dUserSay').textContent = r?.status === 409 ? 'Zauzet, probaj drugi' : 'Nije spremljeno. Pokušaj ponovno.'; }
  myUser = n;
  $('dUser').close();
};
$('dUserGo').onclick = userSheet;
$('dUserIn').onkeydown = e => { if (e.key === 'Enter' && !$('dUserSave').disabled) $('dUserSave').click(); };

// --- Online and live invitations: every signed-in app listens on its own public channel "u-<account>"; only who
// knows the account (a friend) can ask there. A ping is answered while the app is on screen. ---
const INVITE_MS = 180000, ONLINE_MS = 12000;
let palSock = null, pals = {}, invites = [], beat = 0;   // pals: friend id → when it last answered
const palTopic = id => 'realtime:u-' + id;
function palSend(topic, event, payload) {
  if (palSock?.readyState === 1) palSock.send(JSON.stringify({ topic, event, payload, ref: String(++duelRef) }));
}
const palSay = (id, msg) => palSend(palTopic(id), 'broadcast', { type: 'broadcast', event: 'p', payload: { from: authGet()?.id, ...msg } });
const palJoinTopic = id => palSend(palTopic(id), 'phx_join', { config: { broadcast: { self: false }, private: false } });
let palJoined = new Set();
function palTopics() {
  for (const id of [authGet()?.id, ...friends.map(f => f.friend_id)]) if (id && palSock?.readyState === 1 && !palJoined.has(id)) { palJoined.add(id); palJoinTopic(id); }
}
function palConnect() {
  if (palSock && palSock.readyState < 2) return palTopics();
  const s = palSock = new WebSocket(DUEL_WS);
  palJoined = new Set();
  s.onopen = () => { palTopics(); setTimeout(palPing, 500); };
  s.onmessage = e => { try { const m = JSON.parse(e.data); if (s === palSock && m.event === 'broadcast') palHear(m.topic, m.payload.payload); } catch (err) { console.error(err); } };
  s.onclose = () => s === palSock && setTimeout(() => s === palSock && authGet() && palConnect(), 5000);
}
function palHear(topic, m) {
  const me = authGet()?.id, f = friends.find(x => x.friend_id === m?.from);   // from outside: friends only
  if (!me || !f) return;
  if (m.t === 'pong' && topic === palTopic(f.friend_id)) { pals[f.friend_id] = Date.now(); if (view === 'duel') duelShow(); }
  if (topic !== palTopic(me)) return;
  if (m.t === 'ping' && !document.hidden) palSay(me, { t: 'pong' });
  if (m.t === 'invite' && DUEL_CODE.test(m.code)) {
    const inv = { name: f.name, code: m.code, at: Date.now() };
    invites = [inv, ...invites.filter(i => i.name !== f.name)];
    inboxShow();
    say(`*${f.name}* te zove na duel uživo.`, 15000, ['Igraj', () => palJoin(inv)]);
  }
}
const palOnline = f => Date.now() - (pals[f.friend_id] || 0) < ONLINE_MS;
// Who is here, asked while the list is on screen.
function palPing() {
  if (view === 'duel' && !duel && !document.hidden) for (const f of friends) palSay(f.friend_id, { t: 'ping' });
}
setInterval(() => {
  palPing();
  if (view === 'duel' && !duel) duelShow();   // someone may have left
  if (++beat % 5 === 0) palSend('phoenix', 'heartbeat', {});
  if (invites.some(i => Date.now() - i.at >= INVITE_MS)) inboxShow();
}, 5000);
async function palLevel(btn) {   // → the level picked, after the button had time to show it is working
  const t = btn.querySelector('b') || btn, label = t.textContent;
  btn.disabled = true;
  t.textContent = 'Pripremam…';
  await new Promise(r => setTimeout(r, 30));
  setTimeout(() => { btn.disabled = false; if (t.textContent === 'Pripremam…') t.textContent = label; });   // after the work
  return duelLvl;
}
function palJoin(inv) {
  invites = invites.filter(o => o !== inv);
  inboxShow();
  const p = duelSeed(inv.code);
  duelOpen(inv.code, p.givens, p.solution, 'LST'.indexOf(inv.code[0]));
  go('duel');
}
async function palLive(f, btn) {
  const lvl = await palLevel(btn), code = duelCode(lvl), p = duelSeed(code);
  duelOpen(code, p.givens, p.solution, lvl);
  duelShow();
  palSay(f.friend_id, { t: 'invite', code });
}
async function palChallenge(f, btn) {
  const lvl = await palLevel(btn);
  startGame(makeDaily('r' + Math.random(), lvl), lvl, { challenge: { to_id: f.friend_id, to_user: f.user, to_name: f.name } });
  say(`Riješi sada. Kad završiš, šalje se samo: *${f.name}*.`, 6000);
}
const sendSaid = {};   // queue key → what send_challenge answered
// A game started by "Pošalji izazov" is solved: it goes to that friend by itself (kept until the server has it).
async function challengeSend() {
  const { to_id, to_user, to_name } = task.challenge, key = (to_id || to_user) + task.givens.join('');
  stash('sudokuSends', q => ({ ...q, [key]: { to_id, to_user, to_name, from_name: duelName() || 'Prijatelj', givens: task.givens.join(''), steps: recording(), level: Math.min(2, task.level), ms: Math.round(state().elapsed) } }));
  delete task.challenge;
  saveState();
  const line = $('solvedText').textContent;
  $('solvedText').textContent = `${line} · Šaljem izazov…`;
  await inbox();
  const no = { pending: `${to_name} već ima tvoj izazov na čekanju`, none: `nitko nema username ${to_name}`, noname: 'prvo izaberi svoj username' }[sendSaid[key]];
  $('solvedText').textContent = `${line} · ${no ? `Izazov nije poslan: ${no}` : stashed('sudokuSends', {})[key] ? `Izazov još nije poslan, ide kad bude mreže: ${to_name}` : `Izazov poslan: ${to_name}`}`;
}
// The board's "Odustani": out of a duel or an Izazov (one sent to my account is declined, so the sender hears), or
// "Izazovi" called off while still solving: the sudoku stays as an ordinary game.
$('giveUp').onclick = () => {
  if (task.challenge) {
    if (!confirm(`Otkazati izazov za: ${task.challenge.to_name}? Sudoku ostaje kao obična igra.`)) return;
    delete task.challenge;
    saveState();
    showTask();   // an ordinary game: its help is back
    restore(task);
    return markConflicts();
  }
  if (!confirm(duel.ghost ? 'Odustati od izazova?' : 'Odustati od duela?')) return;
  const cid = duel.ghost?.cid;
  if (cid) stash('sudokuReplies', q => ({ ...q, [cid]: -1 }));
  duelQuit();
  if (cid) inbox();
};
$('solvedChallenge').onclick = friendsShow;
$('frLink').onclick = challengeLink;   // straight from the tap: navigator.share needs it
$('frClose').onclick = () => $('friends').close();
addEventListener('visibilitychange', () => !document.hidden && view === 'games' && inbox());
inbox();

setInterval(duelTick, 200);
// The hundredths run: only the clock on show, between the ticks.
setInterval(() => {
  if (!duel?.start || duel.ms || Date.now() < duel.start) return;
  const el = view === 'game' && task === duel ? $('timer') : view === 'duel' && duelWatching ? $('dWClock') : null;
  if (el) el.textContent = duelClock(Date.now() - duel.start);
}, 47);
setInterval(duelSend, 3000);
setInterval(() => duelPush('phoenix', 'heartbeat', {}), 25000);
// Back after a reload: the duel, and the screen it was on.
addEventListener('pagehide', () => { if (duel) { duel.on = view === 'duel' ? 'duel' : view === 'game' && task === duel ? 'game' : ''; duelSave(); } });
function duelResume() {
  try { duel = JSON.parse(sessionStorage.sudokuDuel || 'null'); } catch {}
  if (!duel) return;
  duelConnect();
  if (duel.on === 'game') duelBoard();
  else if (duel.on === 'duel') go('duel');
  else duelShow();
}
