// Duel: two people, the same sudoku, live; the faster one wins. No server code: each device sends its whole
// state over a public Supabase Realtime channel "duel-<code>" (plain Phoenix protocol, no supabase-js) on
// every change and every 3 s, so a locked phone, a lost network or a reload mend themselves. Each device
// times itself from its own start. The duel is this tab's (sessionStorage); its results are kept in duelLog.
// On the board the duel object is the task (task.duel = the code): solo, like the daily (an Izazov: below).
// ponytail: whoever has the link is in, and times are self-reported; fine between friends.

const DUEL_WS = 'wss://fgllmnemukhouwyebfop.supabase.co/realtime/v1/websocket?vsn=1.0.0&apikey=' + LB_KEY;
let duel = null;   // { duel: code, me, level, round, givens, solution, ready, start, ms, values, notes, elapsed, foe, on }
let duelSock = null, duelRef = 0, duelLvl = 1, duelSent = '', duelJoining = false, duelWatching = false, duelCompare = false, duelWPrev = '';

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
    filled: Math.min(81, Math.max(0, m.filled | 0)), ms: Number.isFinite(m.ms) && m.ms > 0 ? m.ms : null, seen: Date.now(), told: duel.foe?.told,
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
const recording = () => (solo() ? '' : '_') + ghostSteps(task.givens, state().log);   // '_': solved with help
function duelGhost(givens, solution, steps, name, cid) {   // cid: sent to my account (inbox), not by link
  const help = steps.startsWith('_'), run = ghostRun(steps.slice(+help), givens.filter(d => !d).length);
  if (!run) { go('menu'); return say('Ovaj izazov nije ispravan.', Infinity); }
  if (duel?.ghost?.steps !== steps) {
    duelOpen('iz' + Date.now().toString(36), givens, solution,
      Math.min(2, Math.max(0, LEVELS.indexOf(diffLevel(difficulty(givens, solution))))), { steps, help, run, ms: run.at(-1)[0], name: String(name || 'Prijatelj').slice(0, 20) });
  }
  if (cid) duel.ghost.cid = cid;
  go('duel');
}
// The recording as the friend, at this moment of my solve (once I am done: their whole time).
function ghostPlay() {
  const g = duel?.ghost;
  if (!g) return;
  const t = duel.ms ? Infinity : duel.start ? Date.now() - duel.start : -1, done = t >= g.ms;
  let filled = 0;
  for (const [at, n] of g.run) { if (at > t) break; filled = n; }
  duel.foe = { id: 'ghost', name: g.name, round: 0, ready: true, filled, ms: done ? g.ms : null, seen: Date.now(), values: null, notes: null, num: 0, told: duel.foe?.told };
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
    stash('sudokuReplies', q => ({ ...q, [duel.ghost.cid]: Math.round(duel.ms) }));
    inbox();
  }
  if (!duel.start || (!duel.ms && !foeMs)) return;
  try {
    const all = JSON.parse(localStorage.duelLog || '{}'), id = `${duel.duel}-${duel.round}`;
    all[id] = { at: duel.start, level: duel.level, foe: duelFoeName(), ms: duel.ms, foeMs: foeMs ?? all[id]?.foeMs ?? null };
    localStorage.duelLog = JSON.stringify(all);
  } catch {}
}

// duelLog by friend (by name: it survives their new phone), the latest first: { name, at, n, won, lost }.
// No time of mine: they finished and I did not; none of theirs: I did, first.
function duelStats() {
  let all = [];
  try { all = Object.values(JSON.parse(localStorage.duelLog || '{}')).sort((a, b) => b.at - a.at); } catch {}
  const by = new Map();
  for (const e of all) {
    const key = e.foe.toLowerCase(), f = by.get(key) || { name: e.foe, at: e.at, n: 0, won: 0, lost: 0 };
    by.set(key, f);
    f.n++;
    if (e.ms == null || (e.foeMs != null && e.foeMs < e.ms)) f.lost++;
    else if (e.foeMs == null || e.ms < e.foeMs) f.won++;
  }
  return [...by.values()];
}
const duels = n => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'duel' : 'duela'}`;
function duelFriends() {
  const list = duelStats();
  $('dFriends').hidden = !list.length;
  $('dList').replaceChildren(...list.map((f, i) => {
    const li = document.createElement('li'), el = (tag, text, cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
    const who = el('span', '', 't'), av = el('span', f.name[0].toUpperCase(), 'dav');
    av.style.background = `var(${['--hard', '--c-nit', '--c-mj', '--c-min'][i % 4]})`;
    const day = dayKey(new Date(f.at)) === dayKey() ? 'danas' : new Date(f.at).toLocaleDateString('hr', { day: 'numeric', month: 'numeric' });
    who.append(el('b', f.name), el('small', `Zadnji: ${day} · ${duels(f.n)}`));
    li.append(av, who, el('b', `${f.won} : ${f.lost}`, 'n'));
    li.ariaLabel = `${f.name}: tvojih pobjeda ${f.won}, njihovih ${f.lost}`;
    return li;
  }));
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
  if (!duel?.start) return duelShow();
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
  for (const id of ['dEnd', 'dScore', 'dGo', 'dQuit', 'dName']) if (watching) $(id).hidden = true;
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

// The duel's screen (invite, waiting room, result) and its row in the Sudoku menu.
function duelShow() {
  duelRace();
  $('duelBtn').querySelector('b').textContent = duel ? 'Nastavi duel' : 'Izazovi prijatelja';
  if (view !== 'duel') return;
  const phase = !duel ? 'new' : !duel.start ? 'lobby' : duel.ms ? 'end' : 'play';
  if (phase === 'play') return duelBoard();
  $('dNew').hidden = phase !== 'new';
  $('dLobby').hidden = phase !== 'lobby';
  $('dEnd').hidden = phase !== 'end';
  $('dName').hidden = phase === 'end';
  const ghost = duel?.ghost;
  $('dAlt').hidden = phase !== 'lobby' || !!ghost;
  $('dQuit').textContent = ghost ? 'Izađi iz izazova' : 'Izađi iz duela';
  $('dLobby').querySelector('.dkod').hidden = !!ghost;
  $('dLobby').querySelector('p').textContent = ghost ? `${ghost.name} te izaziva. Dok rješavaš, vidiš njihov napredak, bez brojeva.${ghost.help ? ' Imaš istu pomoć: Savjet i što je točno.' : ''}` : 'Kreće kad ste oboje spremni.';
  $('dQuit').hidden = phase === 'new';
  $('dScore').hidden = phase !== 'end';
  $('dFriends').hidden = true;
  $('dGo').hidden = false;
  const f0 = duel && duelFoe(), watching = phase === 'end' && duelWatching && !!f0 && !f0.ms;
  duelWatchShow(phase === 'end' && !watching && !!f0 && !f0.ms && !!f0.values, watching, f0);
  $('dOr').hidden = phase !== 'new';
  $('dHave').hidden = phase !== 'new' || duelJoining;
  $('dJoin').hidden = phase !== 'new' || !duelJoining;
  if (phase === 'new' && friends.length) $('dFriends').hidden = true;   // palsShow has them
  if (watching) return;
  if (phase === 'new') duelFriends();
  palsShow();
  $('dNew').querySelector('p').textContent = friends.length ? 'Uživo: istovremeno. Izazov: svatko kad stigne. Oboje bez pomoći.' : 'Isti sudoku, oboje krećete istovremeno. Bez Savjeta.';
  [...$('dLv').children].forEach((b, i) => b.ariaPressed = String(i === duelLvl));
  $('dGo').textContent = phase === 'new' ? friends.length ? 'Netko novi: pošalji poziv' : 'Pošalji poziv' : phase === 'end' ? ghost ? 'Javi rezultat' : 'Revanš' : ghost ? 'Kreni' : duel.ready ? 'Čekamo prijatelja…' : 'Spreman';
  $('dGo').disabled = phase === 'lobby' && duel.ready;
  if (phase === 'end' && ghost?.cid) $('dGo').hidden = true;   // already sent (duelLog)
  if (phase === 'new') return;
  const name = duelName() || 'Ti', foe = duelFoeName(), f = duelFoe();
  if (phase === 'lobby') {
    const here = duel.foe && Date.now() - duel.foe.seen < 8000;
    $('dTitle').textContent = `${ghost ? 'Izazov' : 'Duel'} · ${LEVELS[duel.level][1]}`;
    $('dKod').textContent = duel.duel;
    $('dMe').textContent = name;
    $('dFoe').textContent = foe;
    for (const [el, who, ready, there, away] of [[$('dMeS'), name, duel.ready, true, ''], [$('dFoeS'), foe, f?.ready, here, duel.foe ? 'Nema veze' : 'Čekamo…']]) {
      el.textContent = !there ? away : ready ? 'Spreman ✓' : 'Ovdje je';
      el.classList.toggle('ok', !!(there && ready));
      if (ghost && el === $('dFoeS')) el.textContent = `Riješeno za ${duelClock(ghost.ms)}`;
      el.parentElement.querySelector('.dav').textContent = who[0].toUpperCase();
    }
    return;
  }
  const his = f?.ms, won = !his || duel.ms < his, tie = his === duel.ms;
  $('dResult').textContent = !his ? 'Prvi na cilju!' : tie ? 'Izjednačeno' : won ? 'Pobjeda!' : `${foe}: brže`;
  $('dResultSub').textContent = !his ? `${foe} još rješava: ${f?.filled ?? 0} od ${duelBlanks()}.`
    : `Razlika ${(Math.abs(his - duel.ms) / 1000).toFixed(2).replace('.', ',')} s.`;
  $('dAnalysis').hidden = !duel.log?.length;
  const [a, b] = $('dTimes').children;
  a.className = won && !tie ? 'win' : '';
  b.className = !won && !tie ? 'win' : '';
  a.firstElementChild.textContent = name;
  a.lastElementChild.textContent = duelClock(duel.ms);
  b.firstElementChild.textContent = foe;
  b.lastElementChild.textContent = his ? duelClock(his) : '…';
  const s = duelStats().find(x => x.name.toLowerCase() === foe.toLowerCase());
  $('dScore').hidden = !s;
  if (!s) return;
  $('dTotal').textContent = `Ukupno, ${duels(s.n)}`;
  const [mine, , theirs] = $('dScoreRow').children;
  mine.firstElementChild.textContent = s.won;
  mine.firstElementChild.className = s.won > s.lost ? 'ahead' : '';
  mine.lastElementChild.textContent = name;
  theirs.firstElementChild.textContent = s.lost;
  theirs.firstElementChild.className = s.lost > s.won ? 'ahead' : '';
  theirs.lastElementChild.textContent = foe;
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
  duelJoining = duelWatching = duelCompare = false;
  duel = null;
  duelSock?.close();
  duelSock = null;
  duelSave();
  if (was) { clearBoard(); loadSaved(); }
  go('menu');
}

$('duelBtn').onclick = () => { inbox(); duel?.start && !duel.ms ? duelBoard() : go('duel'); };
$('duelBack').onclick = () => go('menu');
[...$('dLv').children].forEach((b, i) => b.onclick = () => { duelLvl = i; duelShow(); });
$('dName').value = duelName();
$('dName').oninput = () => { try { localStorage.duelName = $('dName').value.trim(); } catch {} duelShow(); };
$('dName').onchange = duelSend;
$('dGo').onclick = async () => {
  const btn = $('dGo');
  if (duel?.ghost && duel.ms) return duelShare(location.origin + location.pathname,
    `Sudoku izazov: riješio sam za ${duelClock(duel.ms)}, a ${duel.ghost.name} za ${duelClock(duel.ghost.ms)}.`);
  if (duel && !duel.start) { duel.ready = true; duelSend(); return duelStep(); }
  btn.disabled = true;
  btn.textContent = 'Pripremam…';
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
$('dHave').onclick = () => { duelJoining = true; duelShow(); $('dCode').focus(); };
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
  duelJoining = false;
  duelOpen(code, p.givens, p.solution, 'LST'.indexOf(code[0]));
  $('dCode').value = $('dSay').textContent = '';
  duelShow();
};
$('dCopy').onclick = async () => {
  const b = $('dCopy'), l = b.firstElementChild;
  try { await navigator.clipboard.writeText(duel.duel); } catch { return say(duel.duel, Infinity); }
  b.classList.add('done');
  l.textContent = 'Kopirano ✓';
  setTimeout(() => { l.textContent = 'Kopiraj'; b.classList.remove('done'); }, 1400);
};
$('dAlt').onclick = duelInvite;
$('dWatch').onclick = () => { duelWatching = true; duelShow(); };
$('dWBack').onclick = () => { duelWatching = duelCompare = false; duelShow(); };
$('dWCmp').onclick = () => { duelCompare = !duelCompare; duelShow(); };
$('dQuit').onclick = duelQuit;
// --- Izazovi po računu (notes/izazovi.sql): whoever opens my challenge link signed in, or plays a live duel
// with me, becomes a friend (both ways); friends get the next ones straight to their account and see them on Igre, and the result comes back.
// Signed out, offline or without the tables: links, as before. ---
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let friends = [], inboxRows = [];
const stashed = (k, none) => { try { return JSON.parse(localStorage[k]) || none; } catch { return none; } };
function stash(k, change) { try { localStorage[k] = JSON.stringify(change(stashed(k, {}))); } catch {} }   // waits for a network and a sign-in
async function social(path, o = {}) {
  const t = await authToken();
  if (!t) return null;
  return fetch(LB.replace('scores?', path), { ...o, headers: { apikey: LB_KEY, Authorization: 'Bearer ' + t, 'Accept-Profile': 'sudokuscan', 'Content-Profile': 'sudokuscan',
    'Content-Type': 'application/json' } }).catch(() => null);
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
  if (!me) { friends = []; inboxRows = []; palSock?.close(); palSock = null; return inboxShow(); }
  for (const [key, body] of Object.entries(stashed('sudokuSends', {}))) {
    const r = await social('challenges', { method: 'POST', body: JSON.stringify(body) });
    if (r?.ok || r?.status === 400 || r?.status === 403) stash('sudokuSends', q => (delete q[key], q));   // 403: no longer a friend
  }
  for (const [id, name] of Object.entries(stashed('sudokuBefriend', {}))) {
    const r = await social('rpc/befriend', { method: 'POST', body: JSON.stringify({ other: id, my_name: duelName() || 'Prijatelj', other_name: name }) });
    if (r?.ok) stash('sudokuBefriend', q => (delete q[id], q));
  }
  for (const [id, ms] of Object.entries(stashed('sudokuReplies', {}))) {
    const r = UUID.test(id) && await social(`challenges?id=eq.${id}&to_id=eq.${me}`, { method: 'PATCH', body: JSON.stringify({ reply_ms: ms }) });
    if (r?.ok) stash('sudokuReplies', q => (delete q[id], q));
  }
  const [f, c] = await Promise.all([social(`friends?select=friend_id,name&user_id=eq.${me}&order=name`),
    social(`challenges?select=*&or=(and(to_id.eq.${me},reply_ms.is.null),and(from_id.eq.${me},reply_ms.not.is.null,seen.is.false))&order=created_at.desc&limit=20`)]);
  if (f?.ok) friends = await f.json();
  palConnect();
  if (view === 'duel') duelShow();
  if (!c?.ok) return;
  const waiting = stashed('sudokuReplies', {});
  inboxRows = (await c.json()).filter(r => !waiting[r.id]);
  // A reply to mine counts in the record like any duel (once: keyed by the challenge).
  for (const r of inboxRows) if (r.from_id === me && r.reply_ms > 0) stash('duelLog', all => ({ ...all,
    ['ch-' + r.id]: { at: Date.parse(r.created_at), level: r.level, foe: r.to_name, ms: r.ms, foeMs: r.reply_ms } }));
  inboxShow();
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
  $('inbox').hidden = !inboxRows.length && !invites.length;
  $('inbox').replaceChildren(...invites.map(i => {
    const go = cel('button', { textContent: 'Igraj', className: 'go' }), x = cel('button', { textContent: '✕', className: 'x', ariaLabel: 'Odbij' });
    go.onclick = () => palJoin(i);
    x.onclick = () => { invites = invites.filter(o => o !== i); inboxShow(); };
    return cardRow(i.name, `${i.name} te zove uživo`, LEVELS['LST'.indexOf(i.code[0])][1], go, x);
  }), ...inboxRows.map(r => {
    const mine = r.from_id === me, name = String(mine ? r.to_name : r.from_name);
    const x = cel('button', { textContent: '✕', className: 'x', ariaLabel: mine ? 'Makni' : 'Odbij' });
    x.onclick = async () => {
      x.disabled = true;
      const res = await social(`challenges?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify(mine ? { seen: true } : { reply_ms: -1 }) });
      if (!res?.ok) { x.disabled = false; return say('Nije uspjelo. Pokušaj ponovno.'); }
      inboxRows = inboxRows.filter(o => o !== r);
      inboxShow();
    };
    if (mine) return r.reply_ms < 0 ? cardRow(name, `${name}: izazov odbijen`, LEVELS[r.level]?.[1] || '', x)
      : cardRow(name, `${name}: izazov riješen`, `${r.reply_ms > r.ms ? 'Pobjeda!' : r.reply_ms < r.ms ? 'Brže od tebe.' : 'Izjednačeno.'} Ti ${duelClock(r.ms)}, ${name} ${duelClock(r.reply_ms)}`, x);
    const go = cel('button', { textContent: 'Igraj', className: 'go' });
    go.onclick = () => {
      const g = /^\d{81}$/.test(r.givens) && [...r.givens].map(Number), sols = g ? solve(g) : [];
      if (sols.length !== 1) return say('Ovaj izazov nije ispravan.');
      duelGhost(g, sols[0], String(r.steps), name, r.id);
    };
    return cardRow(name, `${name} te izaziva`, `${LEVELS[r.level]?.[1] || ''} · vrijeme za pobijediti ${clock(r.ms)}`, go, x);
  }));
}
// The solved card's "Izazovi prijatelja": this sudoku with my solve's recording, to a friend's account or as a link.
function challengeLink() {
  const me = authGet()?.id;
  duelShare(`${shareLink(task.givens)}&iz=${recording()}&od=${encodeURIComponent(duelName())}${me ? '&u=' + me : ''}`,
    `Sudoku izazov (${LEVELS[task.level][1]}): riješio sam za ${clock(state().elapsed)}. Možeš li brže?`);
}
function friendsShow() {
  if (!friends.length) { $('friends').close(); return challengeLink(); }
  const sent = { from_name: duelName() || 'Prijatelj', givens: task.givens.join(''), steps: recording(), level: task.level, ms: Math.round(state().elapsed) };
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
// --- Online and live invitations: every signed-in app listens on its own public channel "u-<account>"; only who
// knows the account (a friend) can ask there. A ping is answered while the app is on screen. ---
const INVITE_MS = 180000, ONLINE_MS = 12000;
let palSock = null, pals = {}, invites = [], palsSig = '', beat = 0;   // pals: friend id → when it last answered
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
  if (m.t === 'pong' && topic === palTopic(f.friend_id)) { pals[f.friend_id] = Date.now(); palsShow(); }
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
  palsShow();
  if (++beat % 5 === 0) palSend('phoenix', 'heartbeat', {});
  if (invites.some(i => Date.now() - i.at >= INVITE_MS)) inboxShow();
}, 5000);
async function palLevel(btn) {   // → the level picked, after the button had time to show it is working
  btn.disabled = true;
  btn.textContent = 'Pripremam…';
  await new Promise(r => setTimeout(r, 30));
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
function palChallenge(f) {   // the level is asked here: the picker on top of the screen is for Uživo and invitations
  $('lvTitle').textContent = `Izazov za: ${f.name}`;
  const keys = [...$('lvKeys').children];
  keys.forEach((btn, lvl) => btn.onclick = async () => {
    const t = btn.querySelector('b'), label = t.textContent;
    keys.forEach(k => k.disabled = true);
    t.textContent = 'Pripremam…';
    await new Promise(r => setTimeout(r, 30));
    const p = $('lvPick').open && makeDaily('r' + Math.random(), lvl);   // closed meanwhile: called off
    keys.forEach(k => k.disabled = false);
    t.textContent = label;
    if (!p) return;
    $('lvPick').close();
    startGame(p, lvl, { challenge: { to_id: f.friend_id, to_name: f.name } });
    say(`Riješi sada. Kad završiš, šalje se samo: *${f.name}*.`, 6000);
  });
  $('lvPick').showModal();
}
// The duel screen's friends: who is online first, to play now; anyone to challenge.
function palsShow() {
  const show = view === 'duel' && !duel && !duelJoining && friends.length > 0;
  $('dPals').hidden = !show;
  if (!show) { palsSig = ''; return; }
  const stats = duelStats(), groups = [['Sada online', friends.filter(palOnline)], ['Ostali', friends.filter(f => !palOnline(f))]];
  const sig = JSON.stringify([groups, stats]);
  if (sig === palsSig) return;   // a list redrawn under the finger would eat the tap
  palsSig = sig;
  $('dPals').replaceChildren(...groups.filter(g => g[1].length).flatMap(([title, list]) => {
    const ul = cel('ul', { className: 'pals' });
    ul.append(...list.map(f => {
      const s = stats.find(x => x.name.toLowerCase() === f.name.toLowerCase()), on = palOnline(f);
      const ch = cel('button', { textContent: 'Izazovi', className: on ? '' : 'go' }), live = cel('button', { textContent: 'Uživo', className: 'go live' });
      ch.onclick = () => palChallenge(f);
      live.onclick = () => palLive(f, live);
      const li = cardRow(f.name, f.name, s ? `ti ${s.won} : ${s.lost}` : 'Još bez rezultata', ...on ? [live, ch] : [ch]);
      li.classList.toggle('on', on);
      return li;
    }));
    return [cel('h3', { textContent: title }), ul];
  }));
}
// A game started by "Izazovi" is solved: it goes to that friend by itself (kept until the server has it).
async function challengeSend() {
  const { to_id, to_name } = task.challenge, key = to_id + task.givens.join('');
  stash('sudokuSends', q => ({ ...q, [key]: { to_id, to_name, from_name: duelName() || 'Prijatelj', givens: task.givens.join(''), steps: recording(), level: task.level, ms: Math.round(state().elapsed) } }));
  delete task.challenge;
  saveState();
  const line = $('solvedText').textContent;
  $('solvedText').textContent = `${line} · Šaljem izazov…`;
  await inbox();
  $('solvedText').textContent = `${line} · ${stashed('sudokuSends', {})[key] ? `Izazov još nije poslan, ide kad bude mreže: ${to_name}` : `Izazov poslan: ${to_name}`}`;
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
$('lvPick').onclick = e => e.target === $('lvPick') && $('lvPick').close();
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
