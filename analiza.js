// "Analiza" after a solved sudoku: the solve replayed move by move, with the mistakes and the long stops
// explained. Made from the board's log (markConflicts in sudoku.js): base = 81 digits when it began,
// log = [cell, digit (0 = erased), ms on the clock].
const STALL_MS = 60000;   // shorter pauses are just looking or getting organised

// A long stop's single, one reason at a time: [{ t: sentence, src: cells that rule out, ray, out: cells crossed }].
// null (advanced techniques): explained in text only.
function stallSteps(s, g) {
  const d = s?.digit, win = { win: true, t: `Ostalo je samo jedno polje. Tu ide ${d}.` };
  if (s?.tech === TECH.full) return [{ t: `U ${s.unit.loc} ostalo je jedno prazno polje.` }, { ...win, t: `Od 1–9 fali samo ${d}. Tu ide ${d}.` }];
  if (s?.tech === TECH.hidden) {
    const done = new Set();
    return [{ t: `U ${s.unit.loc} još nema ${d}. Gdje može?` }, ...s.beams.map((v, n) => {
      const j = v.cells.find(j => s.blockers.includes(j)), out = s.crossed.filter(i => v.cells.includes(i) && !done.has(i));
      out.forEach(i => done.add(i));
      return { src: [j], ray: v.kind === 'box' ? '' : ray(j, v.cells.filter(i => s.unit.cells.includes(i)), v.kind), out, t: `Ovaj ${d} zauzima ${v.name}.` };
    }).filter(f => f.out.length), win];
  }
  if (s?.tech === TECH.naked) {
    const left = new Set(s.blockers), i = s.cell;
    return [{ t: 'Koji broj može u ovo polje?' }, ...[['U redu', ROWS[i / 9 | 0]], ['U stupcu', COLS[i % 9]], ['U kvadratu', BOXES.find(u => u.cells.includes(i))]].flatMap(([where, u]) => {
      const src = u.cells.filter(j => left.delete(j));
      return src.length ? [{ src, t: `${where} već ${src.length > 1 ? 'stoje' : 'stoji'} ${src.map(j => g[j]).sort().join(', ')}.` }] : [];
    }), { ...win, t: `Od 1–9 fali samo ${d}. Tu ide ${d}.` }];
  }
  return null;
}
// From the edge of cell j to the far side of the cells it rules out, along its row or column (90×90 box).
function ray(j, cells, kind) {
  const row = kind === 'row', at = i => row ? i % 9 : i / 9 | 0, c = at(j), xs = cells.map(at);
  const [a, b] = c < Math.min(...xs) ? [c + 1, Math.max(...xs) + 1] : [c, Math.min(...xs)], mid = (row ? j / 9 | 0 : j % 9) * 10 + 5;
  return row ? `M${a * 10} ${mid} H${b * 10}` : `M${mid} ${a * 10} V${b * 10}`;
}

// The board before each move and what was worth saying there: { boards: (log.length + 1) × 81, events: { move: [..] } }
function analyse(givens, solution, base, log) {
  const boards = [[...base].map(Number)], events = {};
  for (const [i, d] of log) { const b = boards.at(-1).slice(); b[i] = d; boards.push(b); }
  const known = k => boards[k].map((d, i) => d === solution[i] ? d : 0);   // what the board really told then
  const add = (k, e) => (events[k] ??= []).push(e);
  log.map(([, , t], k) => ({ k, wait: t - (log[k - 1]?.[2] ?? 0) })).filter(s => s.k && s.wait >= STALL_MS)
    .sort((a, b) => b.wait - a.wait).slice(0, 3).forEach(({ k, wait }) => {
      const g = known(k), s = hint(g);
      add(k, { type: 'stall', short: `Zastoj ${clock(wait)}`, cell: s?.cell, digit: s?.digit, tech: s?.tech, area: s?.area, play: stallSteps(s, g),
        why: `Stajao si ${clock(wait)}. ${s?.tech ? `${s.tech.name}:\n${s.why}\n${s.answer}` : 'Tada je trebala naprednija tehnika.'}` });
    });
  log.forEach(([i, d], k) => {
    if (!d || d === solution[i]) return;
    const g = known(k);
    g[i] = 0;
    const res = judgeMove(g, i, d, solution), clear = res.step || res.conflict !== undefined;
    add(k, { type: 'err', short: `${clear ? 'Greška' : 'Nagađanje'}: ${d}`, cell: i, digit: d, conflict: res.conflict, area: res.step?.area,
      why: `Upisao si ${d} u ${cellName(i)}. ` + (clear ? res.text
        : `Tada se ništa nije sukobljavalo, ali su bili mogući brojevi ${candidates(g, i).join(', ')}: to je bilo nagađanje.`) });
  });
  return { boards, events };
}

const aCells = [...Array(81)].map(() => document.createElement('i'));
$('aGrid').append(...aCells);
let an = null;   // the one open: { givens, log, boards, events, k }

// The stop on show, played step by step: { k, e, f: step, paths: [[path, step]], timer, on }
const A_HOLD = 2100, aStill = matchMedia('(prefers-reduced-motion: reduce)');
let player = null;

// Rays and crosses are made once per stop; a step only switches them on (transitions: a jump never restarts).
function aStart(e) {
  const paths = [], add = (n, cls, d, wait, dur) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    for (const [a, v] of Object.entries({ d, class: cls, pathLength: 1, style: `--wait: ${wait}ms; --dur: ${dur}ms` })) p.setAttribute(a, v);
    paths.push([p, n]);
  };
  e.play.forEach((f, n) => {
    if (f.ray) add(n, 'ray', f.ray, 150, 280);
    (f.out || []).forEach((i, m) => {
      const x = i % 9 * 10, y = (i / 9 | 0) * 10;
      add(n, 'x', `M${x + 3} ${y + 3} l4 4`, 300 + m * 70, 130);
      add(n, 'x', `M${x + 7} ${y + 3} l-4 4`, 350 + m * 70, 130);
    });
  });
  $('aLines').replaceChildren(...paths.map(([p]) => p));
  $('aSteps').replaceChildren(...e.play.map((_, n) => Object.assign(document.createElement('button'), {
    ariaLabel: `Korak ${n + 1} od ${e.play.length}`, onclick: () => { aShow(n); aRun(false); } })));
  player = { e, f: 0, paths };
}

function aShow(n) {
  player.f = n;
  const { e, paths } = player, f = e.play[n], seen = e.play.slice(0, n + 1);
  aCells.forEach((el, i) => el.classList.toggle('src', seen.some(x => x.src?.includes(i))));
  aCells[e.cell].classList.toggle('win', !!f.win);
  aCells[e.cell].replaceChildren(...f.win ? [Object.assign(document.createElement('b'), { textContent: e.digit })] : []);
  for (const [p, step] of paths) { p.classList.toggle('on', step <= n); p.classList.toggle('now', step === n); }
  $('aWhy').textContent = f.t;
  [...$('aSteps').children].forEach((b, j) => { b.classList.toggle('done', j <= n); b.ariaCurrent = j === n ? 'step' : null; });
}

function aRun(on) {
  clearTimeout(player.timer);
  const last = player.f === player.e.play.length - 1;
  player.on = on && !last;
  $('aPlay').textContent = player.on ? '❚❚ Pauza' : last ? '↻ Ponovi' : '▶ Dalje';
  if (player.on) player.timer = setTimeout(() => { aShow(player.f + 1); aRun(true); }, A_HOLD);
}

function aStop() {
  clearTimeout(player?.timer);
  player = null;
  $('aLines').replaceChildren();
}

function openAnalysis(st, givens, solution) {
  an = { givens, log: st.log, nlog: st.nlog ?? [], ...analyse(givens, solution, st.base, st.log) };
  const all = Object.values(an.events).flat(), errs = all.filter(e => e.type === 'err').length, stops = all.length - errs;
  an.k = +Object.keys(an.events)[0] || 0;
  $('aTime').textContent = clock(st.ms ?? st.elapsed ?? 0);
  $('aSum').textContent = all.length ? `Greške: ${errs} · duži zastoji: ${stops}` : 'Bez grešaka i dužih zastoja.';
  $('aRange').max = an.log.length;
  $('aMarks').replaceChildren(...Object.entries(an.events).flatMap(([k, list]) => list.map(e =>
    Object.assign(document.createElement('i'), { className: e.type, style: `left: ${k / an.log.length * 100}%` }))));
  showAnalysis();
  $('analysis').showModal();
}

function showAnalysis() {
  const { k, log, nlog, boards, events, givens } = an, here = events[k] || [];
  aStop();
  const anim = here.length === 1 && here[0].play ? here[0] : null;
  const notes = Array(81).fill('');   // as pencilled before the next move
  for (const [i, n, at] of nlog) if (at <= k) notes[i] = n;
  aCells.forEach((el, i) => {
    let t = boards[k][i] || '', c = givens[i] ? 'g' : '';
    if (!here.length && log[k - 1]?.[0] === i) c += ' last';
    for (const e of here) {
      if (e.area?.includes(i)) c += ' area';
      if (i === e.cell && anim && anim.tech !== TECH.hidden) c += ' aim';
      if (i === e.cell && !anim) { t = e.digit; c += e.type === 'err' ? ' bad' : ' ghost'; }
      if (i === e.conflict) c += ' conf';
    }
    if (!t && notes[i] && !anim) {   // pencil marks would drown the crosses
      c += ' n';
      el.replaceChildren(...[...'123456789'].map(d => Object.assign(document.createElement('span'), { textContent: notes[i].includes(d) ? d : '' })));
    } else el.textContent = t;
    el.className = c;
  });
  $('aGrid').ariaLabel = `Ploča nakon ${k} od ${log.length} poteza`;
  $('aRange').value = k;
  const keys = Object.keys(events).map(Number);
  $('aPrev').disabled = !keys.some(x => x < k);
  $('aNext').disabled = !keys.some(x => x > k);
  $('aPlayer').hidden = !anim;
  $('aHead').textContent = anim ? `${anim.short} · mogao se upisati ${anim.digit}` : here.length ? `${here.map(e => e.short).join(' · ')} · ${clock(log[k][2])}` : `Potez ${k} od ${log.length}`;
  $('aWhy').textContent = here.length ? here.map(e => e.why + (notes[e.cell] ? `\nBilješke u tom polju: ${[...notes[e.cell]].join(', ')}.` : '')).join('\n\n') : k === log.length ? 'Riješeno.' : 'Povuci klizač ili skoči na grešku ili zastoj.';
  if (!anim) return;
  aStart(anim);
  aShow(0);
  aRun(!aStill.matches);
}

const aJump = dir => {
  const keys = Object.keys(an.events).map(Number), k = dir > 0 ? keys.find(x => x > an.k) : keys.reverse().find(x => x < an.k);
  if (k === undefined) return;
  an.k = k;
  showAnalysis();
};
$('aPrev').onclick = () => aJump(-1);
$('aNext').onclick = () => aJump(1);
$('aRange').oninput = () => { an.k = +$('aRange').value; showAnalysis(); };
$('aClose').onclick = () => $('analysis').close();
$('analysis').addEventListener('close', aStop);
$('aPlay').onclick = () => {
  if (player.on) return aRun(false);
  if (player.f === player.e.play.length - 1) aShow(0);
  else if (aStill.matches) aShow(player.f + 1);
  aRun(!aStill.matches);
};
$('solvedAnalysis').onclick = () => openAnalysis(state(), task.givens, task.solution);
$('dAnalysis').onclick = () => openAnalysis(duel, duel.givens, duel.solution);
