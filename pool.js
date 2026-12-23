// HARD_TRIES for sudoku.js: per day from NEW_TECH, the first Teško try (dailyTry) in the level's range whose
// hardest technique is needed at least twice. Runs the app's own sudoku code in Node, no browser.
// Usage: node pool.js [days=730] [from day=0] > tries.txt   (~6 s a day), then paste the string into HARD_TRIES.
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/sudoku.js', 'utf8');
const cut = (a, b) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)); };
const ctx = {};
vm.createContext(ctx);
vm.runInContext(cut('// --- Sudoku logic.', '// Digits 1-9') + cut('const DAILY =', 'const dayKey') +
  ';this.m = { dailyTry, makeDaily, hint, reveal, BANDS, DAILY, NEW_TECH, HARD_TRIES };', ctx);
const { dailyTry, makeDaily, hint, reveal, BANDS, DAILY, NEW_TECH, HARD_TRIES } = ctx.m;

// node pool.js layouts > layouts.js: where each day's givens stand, per level (only the cells, no digits), for the
// menu's boards; as many days as HARD_TRIES has. 81 bits as 16 base-36 characters, three levels a day. (~10 min)
if (process.argv[2] === 'layouts') {
  let out = '';
  for (let day = 0; day < HARD_TRIES.length / 2; day++) {
    const date = new Date(Date.parse(NEW_TECH) + day * 864e5).toISOString().slice(0, 10);
    for (let lvl = 0; lvl < 3; lvl++)
      out += BigInt('0b' + makeDaily(date, lvl).givens.map(d => +!!d).join('')).toString(36).padStart(16, '0');
    process.stderr.write(date + '\n');
  }
  console.log(`// Made by pool.js (node pool.js layouts > layouts.js): per day from NEW_TECH, the givens' cells of the three dailies.\nconst DAILY_LAYOUTS = '${out}';`);
  process.exit();
}

// node pool.js drills [seconds=600] [seed]: tops drills.js up to 12 sudokus per technique and per pair of them
// ("Vježbaj tehnike"), each unsolvable without any one of its techniques. A technique alone: even all the
// others together don't do. (pointing+claiming is rare: about one in ten minutes.)
if (process.argv[2] === 'drills') {
  const file = __dirname + '/drills.js', ALL = ['pointing', 'claiming', 'pair', 'hiddenPair', 'xWing', 'yWing'];
  vm.runInContext(fs.readFileSync(file, 'utf8') + ';this.d = { DRILLS, fullGrid, shuffle, rng, hash, solve };', ctx);
  const { DRILLS: all, fullGrid, shuffle, rng, hash, solve } = ctx.d, seed = process.argv[4] || String(Date.now());
  const solved = (givens, only) => { const g = givens.slice(); for (let h; h = hint(g, false, only);) g[h.cell] = h.digit; return g.every(Boolean); };
  const put = (k, g) => { if ((all[k] ??= []).length < 12) all[k].push(g.join('')); };
  for (let n = 0, end = Date.now() + (+process.argv[3] || 600) * 1000; Date.now() < end; n++) {
    const r = rng(hash(`${seed}#${n}`)), g = fullGrid(r);
    for (const i of shuffle([...Array(81).keys()], r)) {
      if (g.filter(Boolean).length <= 25) break;
      const v = g[i];
      g[i] = 0;
      if (solve(g, 2).length !== 1) g[i] = v;
    }
    if (solved(g, [])) continue;
    const alone = ALL.filter(k => solved(g, [k])), rest = ALL.filter(k => !alone.includes(k));
    if (alone.length === 1 && !solved(g, rest)) put(alone[0], g);
    rest.forEach((a, i) => rest.slice(i + 1).forEach(b => solved(g, [a, b]) && put(`${a}+${b}`, g)));
  }
  fs.writeFileSync(file, `// Made by pool.js (node pool.js drills): sudokus that need just these techniques (TECH keys).\nconst DRILLS = ${JSON.stringify(all, null, 1)};\n`);
  console.log(Object.entries(all).map(([k, v]) => `${k} ${v.length}`).join('\n'));
  process.exit();
}

// How often the hardest technique was needed (as difficulty() counts it).
function hardestCount({ givens, solution }) {
  const g = givens.slice();
  let hardest = 0, n = 0;
  while (g.some(d => !d)) {
    const h = hint(g) || reveal(g, solution), k = BANDS.findIndex(([t]) => t.includes(h.tech));
    if (k > hardest) { hardest = k; n = 0; }
    if (k === hardest) n++;
    g[h.cell] = h.digit;
  }
  return n;
}

const [, , lo, hi] = DAILY[2], days = +process.argv[2] || 730, from = +process.argv[3] || 0;
let out = '';
for (let day = from; day < from + days; day++) {
  const date = new Date(Date.parse(NEW_TECH) + day * 864e5).toISOString().slice(0, 10);
  let k = 0;
  for (; k < 36 * 36; k++) {
    const p = dailyTry(date, 2, k);
    if (p.diff >= lo && p.diff < hi && hardestCount(p) >= 2) break;
  }
  if (k === 36 * 36) throw new Error(`${date}: no try passed`);
  out += k.toString(36).padStart(2, '0');
  process.stderr.write(`${date} ${k}\n`);
}
console.log(out);
