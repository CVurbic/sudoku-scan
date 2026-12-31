// Rekordi i statistika (signed in; from the profile's row): my unhelped solves, the dailies and the duels, per
// level, and the friends' best dailies (notes/statistika.sql). Nothing new is stored: all is counted from what
// the games already keep. Loaded after duel.js (social, duelAll, duelWon, cel).

const addDay = (date, n) => { const d = new Date(date + 'T12:00'); d.setDate(d.getDate() + n); return dayKey(d); };
function longestRun(dates) {
  const set = new Set(dates);
  let best = 0;
  for (const d of set) {
    if (set.has(addDay(d, -1))) continue;
    let n = 1;
    while (set.has(addDay(d, n))) n++;
    best = Math.max(best, n);
  }
  return best;
}
// My solves of a level, oldest first: { at, ms, date (a daily solved on its day) }.
function solves(level) {
  const daily = (map, onDay) => Object.entries(map).filter(([k]) => k.endsWith('/' + level))
    .map(([k, r]) => ({ at: Date.parse(k.slice(0, 10) + 'T12:00'), ms: r.ms, date: onDay ? k.slice(0, 10) : null }));
  const duels = duelAll().filter(e => e.level === level && e.ms && !e.help).map(e => ({ at: e.at, ms: e.ms, date: null }));
  return [...daily(dailyDone(), true), ...daily(dailyLate()), ...duels].sort((a, b) => a.at - b.at);
}
function summary(list) {
  const last = list.slice(-10);
  return { n: list.length, best: list.length ? Math.min(...list.map(s => s.ms)) : null,
    avg: last.length ? last.reduce((sum, s) => sum + s.ms, 0) / last.length : null, run: longestRun(list.filter(s => s.date).map(s => s.date)) };
}
// The change since the last solve, as shown ('' : none).
function change(now, was, time) {
  if (was == null || now == null) return '';
  const d = time ? Math.floor(now / 1000) - Math.floor(was / 1000) : now - was;
  return !d ? '' : (d > 0 ? '+' : '−') + (!time ? Math.abs(d) : Math.abs(d) < 60 ? Math.abs(d) + ' s' : clock(Math.abs(d) * 1000));
}
function playTime() {
  const ms = [...Object.values(dailyDone()), ...Object.values(dailyLate()), ...duelAll()].reduce((sum, r) => sum + (r.ms || 0), 0)
    + saved().filter(e => !e.daily).reduce((sum, e) => sum + (e.time || 0), 0);
  const min = Math.round(ms / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

// → [{ name, me, best: [ms or null per level] }], me first; null: no answer (offline, or the SQL not run).
async function friendRecords() {
  const me = authGet()?.id;
  const [f, r] = await Promise.all([social(`friends?select=friend_id,name&user_id=eq.${me}&order=name`), social('rpc/friend_records', { method: 'POST', body: '{}' })]);
  if (!f?.ok || !r?.ok) return null;
  const rows = await r.json(), best = id => [0, 1, 2, 3].map(l => rows.find(x => x.user_id === id && x.level === sudBoard(l))?.ms ?? null);
  // Mine: this device may know a time the Ljestvica does not (no name given, not claimed yet).
  const mine = best(me).map((ms, l) => { const t = Math.min(ms ?? Infinity, ...solves(l).filter(s => s.date).map(s => s.ms)); return t < Infinity ? t : null; });
  return [{ name: 'Ti', me: true, best: mine }, ...(await f.json()).map(p => ({ name: p.name, best: best(p.friend_id) }))];
}
const ranked = (people, l) => people.filter(p => p.best[l] != null).sort((a, b) => a.best[l] - b.best[l]);
// The profile's row: the record closest to being mine.
function recordsLine(people) {
  if (!people || people.length < 2) return 'Tvoja vremena i nizovi';
  const gaps = [0, 1, 2, 3].map(l => { const top = ranked(people, l)[0]; return top && !top.me && people[0].best[l] != null ? [people[0].best[l] - top.best[l], l] : null; }).filter(Boolean);
  if (!gaps.length) return 'Tvoja vremena i usporedba s prijateljima';
  const [ms, l] = gaps.sort((a, b) => a[0] - b[0])[0];
  return `${LEVELS[l][1]}: fali ti ${ms < 60000 ? Math.max(1, Math.ceil(ms / 1000)) + '\u00a0s' : clock(ms)}`;
}
async function statsRow() {
  const small = $('acctStats').querySelector('small');
  small.textContent = recordsLine(null);
  if (authGet()) small.textContent = recordsLine(await friendRecords());
}

const ST_ICONS = ['<path d="M4 4h16v16H4zM9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16"/>', '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
  '<path d="M4 19h16M5 15l4-5 4 3 6-8"/>', '<path d="M5 21V4M5 5h13l-3 4 3 4H5"/>'];
const svg = (cls, box, body) => `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
const CUP = 'M10 4h28v14a14 14 0 0 1-28 0z';
const cup = (got, all, i) => svg(`sx-cup${got === all ? ' full' : ''}`, '0 0 48 60', `<clipPath id="sxc${i}"><path d="${CUP}"/></clipPath><path class="bg" d="${CUP}"/>
  <rect class="fill" clip-path="url(#sxc${i})" x="10" y="${32 - 28 * got / all}" width="28" height="${28 * got / all}"/>
  <path class="ln" d="${CUP}M10 9H4c0 7 3 11 8 11M38 9h6c0 7-3 11-8 11M24 32v12M14 56h20M17 56v-6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v6"/>`);
// The last three months, not before the first daily: days with at least one daily solved on the day.
function months() {
  const days = new Set(Object.keys(dailyDone()).map(k => k.slice(0, 10))), first = [...days].sort()[0]?.slice(0, 7), now = new Date();
  return [2, 1, 0].map(back => {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1), key = dayKey(d).slice(0, 7), name = d.toLocaleDateString('hr', { month: 'long' }).replace(/\.$/, '');
    return { key, name: name[0].toUpperCase() + name.slice(1), all: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), got: [...days].filter(x => x.startsWith(key)).length };
  }).filter((m, i) => i === 2 || first && m.key >= first);
}

let stLvl = null, stPeople, stAsk = 0;   // stPeople: undefined asked, null no answer
function drawStats() {
  if (view !== 'stats') return;
  const l = stLvl, list = solves(l), now = summary(list), was = list.length > 1 ? summary(list.slice(0, -1)) : null;
  const name = lbName() || authGet()?.email.split('@')[0] || '';
  $('stAv').textContent = (name[0] || '?').toUpperCase();
  $('stName').textContent = name;
  $('stTime').textContent = [0, 1, 2, 3].some(i => solves(i).length) ? `Uz sudoku ${playTime()}` : 'Riješi prvi dnevni i statistika kreće';
  [...$('stPills').children].forEach((b, i) => b.ariaPressed = String(i === l));
  $('stBody').dataset.l = l;
  $('stScore').parentNode.hidden = l === 3;   // no duels at Vrlo teško
  const cards = [['Riješeno', now.n, change(now.n, was?.n)], ['Najbolje vrijeme', now.best == null ? '–' : clock(now.best), change(now.best, was?.best, true)],
    ['Prosjek zadnjih 10', now.avg == null ? '–' : clock(now.avg), change(now.avg, was?.avg, true)], ['Najduži niz dana', now.run, change(now.run, was?.run)]];
  $('stCards').replaceChildren(...cards.map(([label, value, delta], i) => {
    const c = cel('div', { className: 'sx-card' });
    c.innerHTML = svg('i', '0 0 24 24', ST_ICONS[i]);
    c.append(cel('span', { textContent: label }), cel('b', { textContent: value }), ...delta ? [cel('em', { textContent: delta, title: 'Promjena od zadnje igre' })] : []);
    return c;
  }));
  const [won, lost] = tally(duelAll().filter(e => e.level === l));
  $('stScore').textContent = won + lost ? `${won} : ${lost}` : '';
  $('stNoDuel').hidden = !!(won + lost);
  $('stBar').hidden = !(won + lost);
  $('stBar').style.setProperty('--w', `${won / (won + lost || 1) * 100}%`);

  const people = stPeople, top = people ? ranked(people, l) : [], alone = people && people.length < 2;
  $('stPlace').textContent = !alone && top.some(p => p.me) ? `${top.findIndex(p => p.me) + 1}. od ${people.length}` : '';
  $('stNone').hidden = !!people && !alone && !!top.length;
  $('stNone').textContent = people === undefined ? 'Učitavam…' : !people ? 'Poredak nije dostupan. Pokušaj kasnije.' : alone ? 'Izazovi prijatelja pa usporedite vremena.' : 'Još nitko nema vrijeme na ovoj razini.';
  $('stInvite').hidden = !alone;
  $('stRank').replaceChildren(...(alone ? [] : top).map((p, i) => {
    const li = cel('li', { className: p.me ? 'me' : '' });
    li.append(cel('span', { className: 'no', textContent: i + 1 }), cel('span', { className: 'dav', textContent: (p.name[0] || '?').toUpperCase() }),
      cel('span', { className: 'nm', textContent: p.name }), cel('b', { textContent: clock(p.best[l]) }));
    return li;
  }));
  $('stCups').replaceChildren(...months().map((m, i) => {
    const f = cel('figure', {}), cap = cel('figcaption', {});
    f.innerHTML = cup(m.got, m.all, i);
    cap.append(cel('b', { textContent: `${m.got}/${m.all}` }), m.name);
    f.append(cap);
    return f;
  }));
}
async function showStats() {
  if (!authGet()) return go('games');
  stLvl ??= Math.max(0, [0, 1, 2, 3].map(l => solves(l).at(-1)?.at || 0).reduce((best, at, l, a) => at > a[best] ? l : best, 0));   // the level played last
  const ask = ++stAsk;
  stPeople = undefined;
  drawStats();
  const people = await friendRecords();
  if (ask !== stAsk) return;
  stPeople = people;
  drawStats();
}
$('stPills').onclick = e => { const b = e.target.closest('button'); if (b) { stLvl = [...$('stPills').children].indexOf(b); drawStats(); } };
$('stBack').onclick = () => go('games');
$('stInvite').onclick = () => go('duel');
$('acctStats').onclick = () => { $('acct').close(); go('stats'); };
