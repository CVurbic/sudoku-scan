// "Analiza" after a solved sudoku: the solve replayed move by move, with the mistakes and the long stops
// explained. Made from the board's log (markConflicts in sudoku.js): base = 81 digits when it began,
// log = [cell, digit (0 = erased), ms on the clock].
const STALL_MS = 30000;   // shorter pauses are just looking

// The board before each move and what was worth saying there: { boards: (log.length + 1) × 81, events: { move: [..] } }
function analyse(givens, solution, base, log) {
  const boards = [[...base].map(Number)], events = {};
  for (const [i, d] of log) { const b = boards.at(-1).slice(); b[i] = d; boards.push(b); }
  const known = k => boards[k].map((d, i) => d === solution[i] ? d : 0);   // what the board really told then
  const add = (k, e) => (events[k] ??= []).push(e);
  log.map(([, , t], k) => ({ k, wait: t - (log[k - 1]?.[2] ?? 0) })).filter(s => s.k && s.wait >= STALL_MS)
    .sort((a, b) => b.wait - a.wait).slice(0, 3).forEach(({ k, wait }) => {
      const s = hint(known(k));
      add(k, { type: 'stall', short: `Zastoj ${clock(wait)}`, cell: s?.cell, digit: s?.digit, area: s?.area,
        why: `Stajao si ${clock(wait)}. ${s?.tech ? `${s.answer}\n\nKako se to vidjelo (${s.tech.name}):\n${s.why}` : 'Tada je trebala naprednija tehnika.'}` });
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
  const notes = Array(81).fill('');   // as pencilled before the next move
  for (const [i, n, at] of nlog) if (at <= k) notes[i] = n;
  aCells.forEach((el, i) => {
    let t = boards[k][i] || '', c = givens[i] ? 'g' : '';
    if (!here.length && log[k - 1]?.[0] === i) c += ' last';
    for (const e of here) {
      if (e.area?.includes(i)) c += ' area';
      if (i === e.cell) { t = e.digit; c += e.type === 'err' ? ' bad' : ' ghost'; }
      if (i === e.conflict) c += ' conf';
    }
    if (!t && notes[i]) {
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
  $('aHead').textContent = here.length ? `${here.map(e => e.short).join(' · ')} · ${clock(log[k][2])}` : `Potez ${k} od ${log.length}`;
  $('aWhy').textContent = here.length ? here.map(e => e.why + (notes[e.cell] ? `\nBilješke u tom polju: ${[...notes[e.cell]].join(', ')}.` : '')).join('\n\n') : k === log.length ? 'Riješeno.' : 'Povuci klizač ili skoči na grešku ili zastoj.';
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
$('solvedAnalysis').onclick = () => openAnalysis(state(), task.givens, task.solution);
$('dAnalysis').onclick = () => openAnalysis(duel, duel.givens, duel.solution);
