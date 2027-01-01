// End-to-end check in headless Chrome: OCR on real photos, solver, hints, check against solution.
// Usage: node test.js   (set CHROME to override the Chrome path)
const puppeteer = require('puppeteer-core');
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path');

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PRINTED = '070500106001040000005701000102000030304912605050000201000109400000030500503006090';
// handwritten.jpg: printed givens + the full grid written in by hand
const HW_GIVENS = '000000082830060017010090003000700051020508030540003000300080060690030074450000000';
const HW_FULL = '764351982839264517215897643983726451126548739547913826372489165698135274451672398';

// Four dailies a day are from 1. 1. 2027. on (EXTREME_FROM): before 3. 1. the whole test, here and in the pages, runs two days ahead.
const AHEAD = "if (Date.now() < +new Date(2027, 0, 3)) { const D = Date, now = () => D.now() + 1728e5; Date = class extends D { constructor(...a) { a.length ? super(...a) : super(now()); } static now() { return now(); } }; }";
(0, eval)(AHEAD);
const server = http.createServer((q, s) => fs.readFile(path.join(__dirname, (u => u === '/' ? 'index.html' : u)(q.url.split('?')[0])),   // ?s= share links
  (e, d) => e ? (s.writeHead(404), s.end()) : (s.writeHead(200), s.end(/^\/(\?|$)/.test(q.url) ? String(d).replace('<head>', '<head><script>' + AHEAD + '</script>') : d)))).listen(8768);

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGE ERROR', e.message));
  const open = async (task) => {
    await page.goto('http://localhost:8768/');
    await page.evaluate(t => t ? localStorage.sudokuTask = JSON.stringify(t) : localStorage.clear(), task);
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('file').disabled, { timeout: 120000 });
  };
  const scan = async f => {
    await (await page.$('#file')).uploadFile(path.join(__dirname, 'test', f));
    await page.waitForFunction(() => !/Tražim/.test(document.getElementById('msg').textContent));
  };
  const grid = () => page.evaluate(() => [...document.querySelectorAll('#grid input')].map(i => i.value || '0').join(''));
  const cls = c => page.evaluate(c => [...document.querySelectorAll('#grid input')].map((x, i) => x.classList.contains(c) ? i : -1).filter(i => i >= 0), c);

  // 0. "Instaliraj" in a browser tab once Chrome offers the install (it does here too: no service worker
  //    needed); the tap opens Chrome's prompt (faked: a real one would wait for a click) and the button goes.
  //    Safari on iPhone (navigator.standalone false) has no such event: the button gives instructions.
  await open(null);
  await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.prompted = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); dispatchEvent(e); });
  assert.strictEqual(await page.evaluate(() => installBtn.hidden), false, 'install: offered → button');
  await page.click('#installBtn');
  assert.deepStrictEqual(await page.evaluate(() => [window.prompted, installBtn.hidden]), [true, true], 'install: prompt, then gone');
  const ios = await browser.newPage();
  await ios.evaluateOnNewDocument(() => {   // Safari: navigator.standalone, and never a beforeinstallprompt
    Object.defineProperty(Navigator.prototype, 'standalone', { get: () => false });
    addEventListener('beforeinstallprompt', e => e.stopImmediatePropagation(), true);
  });
  await ios.goto('http://localhost:8768/');
  await ios.click('#installBtn');
  assert.ok(await ios.evaluate(() => /Dodaj na početni zaslon/.test(msg.textContent)), 'install: iPhone instructions');
  await ios.close();
  console.log('install: button on the offer, Chrome prompt, then gone; iPhone instructions');

  // Quick taps must not zoom on an iPhone: no element left at touch-action auto, no field under 16px (Safari zooms in on those; #xwLv: Križaljke are off).
  assert.deepStrictEqual(await page.evaluate(() => [[...document.querySelectorAll('body, body *')].filter(e => getComputedStyle(e).touchAction === 'auto').map(e => e.id || e.tagName),
    [...document.querySelectorAll('input:not([type=checkbox], [type=range], [type=file], [readonly]), select:not(#xwLv), textarea')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id)]), [[], []], 'zoom: none on a double tap or a focused field');
  const pinch = v => page.evaluate(v => { go(v); const e = new Event('gesturestart', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }, v);
  assert.deepStrictEqual([await pinch('game'), await pinch('games')], [true, true], 'zoom: no pinch on any screen');

  // 0-keys. A computer keyboard: the cursor steps onto printed cells, wraps over the edge, stays after a digit;
  //         nothing happens under the veil, behind a dialog or off the board.
  await page.evaluate(g => { clearBoard(); const d = [...g].map(Number); task = { givens: d, solution: solve(d)[0] }; showTask(); go('game'); }, PRINTED);
  const sel_ = () => page.evaluate('sel'), press = k => page.keyboard.press(k);
  await press('ArrowRight');
  assert.strictEqual(await sel_(), 0, 'keys: the first arrow shows the cursor');
  await press('ArrowRight');
  assert.strictEqual(await sel_(), 1, 'keys: stops on a printed cell');
  await press('9');
  assert.deepStrictEqual([(await grid())[1], await sel_()], ['7', 1], 'keys: a printed cell stays as it is');
  const lit9 = () => page.evaluate(() => [armed, padKeys[8].ariaPressed, inputs.every(x => x.classList.contains('same') === (x.value === '9'))]);
  assert.deepStrictEqual(await lit9(), [9, 'true', true], 'keys: a digit on a full cell presses the pad key, all of it lit');
  await press('ArrowRight');
  assert.deepStrictEqual(await lit9(), [9, 'true', true], 'keys: still lit while walking');
  await press('ArrowLeft');
  await press('9');
  assert.deepStrictEqual(await page.evaluate(() => [armed, sel, padKeys[8].ariaPressed]), [0, 1, 'false'], 'keys: the same digit again lets go, the cursor stays');
  await press('ArrowLeft');
  const first = String(await page.evaluate('task.solution[0]'));
  await press(first);
  assert.deepStrictEqual([(await grid())[0], await sel_(), (await cls('ok')).includes(0)], [first, 0, true], 'keys: digit in, cursor stays');
  await page.keyboard.down('Control'); await press('z'); await page.keyboard.up('Control');
  assert.deepStrictEqual([(await grid())[0], await sel_()], ['0', 0], 'keys: Ctrl+Z, cursor stays');
  await press('ArrowLeft');
  assert.strictEqual(await sel_(), 8, 'keys: over the left edge');
  await press('ArrowUp');
  assert.strictEqual(await sel_(), 80, 'keys: over the top edge');
  await press('ControlRight');
  assert.strictEqual(await page.evaluate('noting'), true, 'keys: right Ctrl tapped, notes on');
  await press('1'); await press('ControlRight');
  assert.deepStrictEqual(await page.evaluate('[noting, notes[80], sel]'), [false, [1], 80], 'keys: a note, right Ctrl tapped, notes off');
  await page.evaluate(() => addEventListener('keydown', e => window.lastPrevented = e.defaultPrevented));   // runs after the game's
  await page.keyboard.down('ControlRight'); await press('2');
  assert.deepStrictEqual(await page.evaluate('[noting, notes[80], lastPrevented]'), [true, [1, 2], true], 'keys: a note with right Ctrl held, not the browser\'s Ctrl+digit');
  await page.keyboard.up('ControlRight');
  assert.strictEqual(await page.evaluate('noting'), false, 'keys: a quick right Ctrl with a digit in it is a hold, not a tap');
  const holdCtrl = async () => { await page.keyboard.down('ControlRight'); await new Promise(r => setTimeout(r, 300)); const on = await page.evaluate('noting'); await page.keyboard.up('ControlRight'); return [on, await page.evaluate('noting')]; };
  assert.deepStrictEqual(await holdCtrl(), [true, false], 'keys: held, notes on only while down');
  await press('ControlRight');
  assert.deepStrictEqual(await holdCtrl(), [true, true], 'keys: held with notes on, they stay on');
  await press('ControlRight');
  for (const k of ['n', 'Shift', 'Space', 'ControlLeft']) await press(k);
  assert.strictEqual(await page.evaluate('noting'), false, 'keys: N, Shift, Space and left Ctrl do nothing');
  await page.keyboard.down('ControlLeft'); await press('3'); await page.keyboard.up('ControlLeft');
  assert.deepStrictEqual(await page.evaluate('[notes[80], lastPrevented]'), [[1, 2], false], 'keys: left Ctrl + a digit stays the browser\'s');
  await press('Backspace');
  await press('Escape');
  assert.strictEqual(await sel_(), null, 'keys: Esc');
  await page.evaluate(() => pause(true));
  await press('ArrowRight');
  assert.strictEqual(await sel_(), null, 'keys: nothing under the veil');
  await page.evaluate(() => { pause(false); $('more').showModal(); });
  await press('ArrowRight');
  assert.strictEqual(await sel_(), null, 'keys: nothing behind a dialog');
  await page.evaluate(() => { $('more').close(); go('games'); });
  await press('ArrowRight');
  assert.strictEqual(await sel_(), null, 'keys: nothing off the board');
  await page.evaluate(() => { clearBoard(); go('game'); });
  await page.setViewport({ width: 1280, height: 800 });
  await page.waitForFunction(() => getComputedStyle(keys).display !== 'none', { timeout: 3000 }).catch(() => {});   // the refit comes with the resize, a frame later
  assert.deepStrictEqual(await page.evaluate(() => [keysNotes.hidden, keysUndo.hidden, getComputedStyle(keys).display]), [true, true, 'block'], 'keys: the sheet, without notes and undo before a task');
  await page.setViewport({ width: 800, height: 600 });
  console.log('keys: arrows, digits, notes, Ctrl+Z, Esc; not under the veil, a dialog or off the board');
  await open(null);

  // 0a. Theme: a colour × Auto / Dan / Noć. Tema in the header opens the panel, a tap applies and leaves it open; Esc or a
  //     tap beside closes it; kept over a reload; Auto follows the phone at once; ⋯ in a game has the same choice.
  const phone = async v => { await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: v }]); await new Promise(r => setTimeout(r, 200)); };
  await phone('light');   // a light phone, whatever this machine is
  const theme = () => page.evaluate(() => { const d = document.documentElement; return [d.dataset.theme, d.dataset.when, d.dataset.n, getComputedStyle(d).backgroundColor, document.querySelector('meta[name=theme-color]').content].join(); });
  const SAND = 'rgb(209, 202, 189),#d1cabd', NIGHT = 'rgb(50, 45, 37),#322d25';
  assert.strictEqual(await theme(), 'pijesak,auto,dan,' + SAND, 'theme: Pijesak, Auto at first');
  await phone('dark');
  assert.strictEqual(await theme(), 'pijesak,auto,noc,' + NIGHT, 'theme: Auto follows the phone at once');
  await page.click('#themeBar');
  await page.click('#themes [data-w="dan"]');
  assert.strictEqual(await theme(), 'pijesak,dan,dan,' + SAND, 'theme: Dan over a dark phone');
  await page.click('#themes [data-t="menta"]');
  assert.deepStrictEqual([await theme(), await page.evaluate(() => [themes.hidden, [...document.querySelectorAll('#themes [aria-pressed="true"]')].map(b => b.textContent).join()])],
    ['menta,dan,dan,rgb(168, 215, 196),#a8d7c4', [false, 'Dan,Menta']], 'theme: Menta, the panel stays');
  await page.keyboard.press('Escape');
  assert.deepStrictEqual(await page.evaluate(() => [themes.hidden, document.activeElement.id]), [true, 'themeBar'], 'theme: Esc closes the panel');
  await page.click('#themeBar'); await page.click('#menuTitle');
  assert.strictEqual(await page.evaluate(() => themes.hidden), true, 'theme: a tap beside closes it');
  await page.reload();
  assert.strictEqual(await theme(), 'menta,dan,dan,rgb(168, 215, 196),#a8d7c4', 'theme: kept over a reload');
  await page.evaluate(() => more.showModal()); await new Promise(r => setTimeout(r, 300));
  await page.click('#themePick [data-t="lavanda"]'); await page.click('#themePick [data-w="noc"]');
  assert.deepStrictEqual([await theme(), await page.evaluate(() => more.open)], ['lavanda,noc,noc,rgb(46, 41, 67),#2e2943', true], 'theme: ⋯ → Tema');
  await page.click('#themePick [data-t="bordo"]');
  await phone('light');
  assert.deepStrictEqual([await theme(), await page.$$eval('#themePick .seg button:disabled', b => b.length)], ['bordo,noc,noc,rgb(36, 15, 16),#240f10', 3], 'theme: Bordo is always night');
  await phone('dark');
  // a theme picked before there was a night of each: the same look or the nearest
  for (const [old, now] of [['', 'pijesak,auto'], ['light', 'pijesak,dan'], ['dark', 'pijesak,noc'], ['nebo', 'nebo,dan'], ['lnoc', 'lavanda,noc'], ['mnoc', 'menta,noc']]) {
    await page.evaluate(o => { delete localStorage.themeWhen; localStorage.theme = o; }, old);
    await page.reload();
    assert.ok((await theme()).startsWith(now), `theme: the old "${old}" is ${now}`);
  }
  // Text on every ground and surface of every theme reads (4.5:1).
  assert.deepStrictEqual(await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }), probe = document.body.appendChild(document.createElement('i')), low = [];
    const lum = v => { probe.style.color = /easy|medium|hard|--c-/.test(v) ? `color-mix(in oklab, var(${v}) 56%, var(--text))` : `var(${v})`;   // the stamp's ink
      c.fillStyle = getComputedStyle(probe).color; c.fillRect(0, 0, 1, 1); const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map(x => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
    for (const [t] of THEMES) for (const w of ['dan', 'noc']) { paintTheme(t, w); for (const [a, b] of [['--text', '--ground'], ['--muted', '--ground'], ['--muted', '--surface'], ['--on-primary', '--primary'], ['--positive', '--surface'], ['--gold', '--goldbg'], ['--silver', '--silverbg'], ['--bronze', '--bronzebg'], ['--gold', '--surface'], ['--silver', '--surface'], ['--bronze', '--surface'], ...['--easy', '--medium', '--hard', '--c-sud', '--c-din', '--c-nit', '--c-min', '--c-pas', '--c-mj'].map(c => [c, '--surface'])]) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p), k = (x + .05) / (y + .05); if (k < 4.5) low.push(`${t} ${w} ${a} ${b} ${k.toFixed(2)}`); } }
    probe.remove();
    return low;
  }), [], 'theme: contrast');
  await page.evaluate(() => { delete localStorage.theme; delete localStorage.themeWhen; });
  await phone('light');
  await page.reload();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);   // no ripple before the cards: the tests read them at once (the ripple has its own test below)
  console.log('theme: 8 colours × Auto, Dan, Noć, from the header and ⋯, kept, old choices carried over, contrast');

  // 0b. Share: ⋯ → Podijeli gives a link (?s=) to this very sudoku; opened elsewhere (no history) it is a
  //     game with help; the address drops ?s; a broken link says so.
  await page.evaluate(() => { localStorage.sudokuTask = JSON.stringify({ givens: [...'070500106001040000005701000102000030304912605050000201000109400000030500503006090'].map(Number), solution: solve([...'070500106001040000005701000102000030304912605050000201000109400000030500503006090'].map(Number))[0] }); localStorage.sudokuView = 'game'; });
  await page.reload();
  const link = await page.evaluate(() => shareLink(task.givens));
  assert.ok(/\?s=[0-9a-z]{40,55}$/.test(link), 'share link: ' + link);
  await page.evaluate(() => localStorage.clear());
  await page.goto(link);
  assert.deepStrictEqual(await page.evaluate(() => [task.givens.join(''), task.random, game.hidden, location.search, gameName.textContent.startsWith('Nova igra · ')]),
    [PRINTED, true, false, '', true], 'shared link opens that sudoku as a game');
  await page.goto('http://localhost:8768/?s=zz');
  assert.ok(await page.evaluate(() => view === 'games' && homeGame().g === 'sud' && /ne vodi/.test(msg.textContent)), 'broken link: home + message');
  // A daily's link: that day, its card on the level (solo); another day, a game like any link.
  await page.goto(await page.evaluate(l => l + `&d=${dayKey()}.2`, link));
  assert.deepStrictEqual(await page.evaluate(() => [task?.daily === dayKey(), task?.level, paused, view, location.search]), [true, 2, true, 'game', ''], 'shared daily today: on the board, under the veil');
  await page.goto(link + '&d=2000-01-01.2');
  assert.deepStrictEqual(await page.evaluate(() => [task.random, paused]), [true, false], 'shared daily of another day: a game');
  console.log('share: link to this sudoku, opens as a game elsewhere, ?s dropped, broken link says so');
  await open(null);

  // 1. Printed puzzle: exact OCR, unique solution, hints step to the end and are always right.
  await scan('printed.jpg');
  assert.strictEqual(await grid(), PRINTED, 'printed OCR');
  // The same photo inverted (light on dark, as a dark-mode screenshot) reads the same.
  const dark = await page.evaluate(async () => {
    const im = await createImageBitmap(await (await fetch('/test/printed.jpg')).blob()), c = document.createElement('canvas');
    [c.width, c.height] = [im.width, im.height];
    const x = c.getContext('2d');
    x.filter = 'invert(1)';
    x.drawImage(im, 0, 0);
    const probs = await readGrid(await new Promise(r => c.toBlob(r, 'image/jpeg')));
    return probs?.map(best).join('');
  });
  assert.strictEqual(dark, PRINTED, 'inverted photo OCR');
  await page.click('#setTask');
  const solution = await page.evaluate(() => task.solution.join(''));
  const pill = await page.$eval('#diff', d => [d.hidden, d.textContent]);
  assert.ok(!pill[0] && /^Težina\d+% · /.test(pill[1]), 'difficulty pill: ' + pill[1]);
  // Tries during the first step ("5 in the top-right box goes to r2c8"): r1c8 clashes with row 1's 5, r2c8 is right.
  const typeIn = async (cell, d) => {   // tap the cell, then the pad key
    await page.evaluate(cell => document.querySelectorAll('#grid input')[cell].click(), cell);
    await page.evaluate(d => [...document.querySelectorAll('#pad button')].find(b => b.textContent === (d || '⌫')).click(), d);
  };
  const said = () => page.$eval('#explain', e => e.textContent);
  await page.click('#hintBtn');
  await typeIn(7, '5');
  assert.ok((await said()).startsWith('Ne može: 5 već postoji u redu 1'), await said());
  await typeIn(7, '');
  await typeIn(16, '5');
  assert.ok((await said()).startsWith('Točno! Tehnika: Jedino mjesto'), await said());
  console.log('scan tries: wrong → "Ne može: 5 već postoji u redu 1…", right → "Točno! Tehnika: Jedino mjesto…"');

  // Each step takes 3 presses (where to look → why → answer); the answer must always be right.
  let steps = 0, reveals = 0, celebrated = 0;
  const techs = {};
  for (let press = 0; press < 400; press++) {
    await page.click('#hintBtn');
    if (await page.evaluate(() => solved.open)) { celebrated++; await page.click('#solvedClose'); }   // the last answer completes the board
    const text = await page.$eval('#explain', e => e.textContent);
    if (text === 'Sve je riješeno!') break;
    if (press < 3) console.log(`first step, level ${press + 1}:`, text.replace(/\n/g, ' | '));
    if (press < 3) assert.strictEqual(await page.$eval('#hintLabel', l => l.textContent), ['Zašto?', 'Odgovor', 'Savjet'][press], 'Savjet label follows the level');
    const [cell] = await cls('hint');
    if (cell === undefined) {   // levels 1-2: marks but no answer yet
      const tech = text.match(/Tehnika: ([^(]+)/)?.[1].trim();
      if (tech) techs[tech] = (techs[tech] || 0) + 1;
      continue;
    }
    steps++;
    if (text.startsWith('Ovdje treba naprednija')) reveals++;
    assert.strictEqual((await grid())[cell], solution[cell], `step ${steps}: ${text}`);
  }
  assert.strictEqual(await grid(), solution);
  assert.strictEqual(celebrated, 1, '"Riješeno!" once');
  console.log(`printed: OCR 81/81, solved in ${steps} steps (${reveals} reveals), techniques shown:`, JSON.stringify(techs));

  // History: one entry for this puzzle, solved; the same puzzle again stays one entry; opening it brings it back.
  const hist = () => page.evaluate(() => saved().map(e => ({ key: e.key, givens: e.givens, done: [...e.done].filter(d => +d).length })));
  assert.deepStrictEqual(await hist(), [{ key: solution, givens: PRINTED, done: [...PRINTED].filter(d => d === '0').length }], 'history entry');
  await page.evaluate(() => remember(task.solution, task.givens, Array(81).fill(0)));
  assert.strictEqual((await hist()).length, 1, 'no duplicate');
  await page.click('#backBtn');
  assert.deepStrictEqual(await page.evaluate(() => [view, menuTitle.textContent, homeResume.hidden]), ['games', 'Sudoku', true], 'home: solved, so no Zadnja igra');
  await page.click('#tabPast');
  assert.strictEqual(await page.$eval('#historyList .hmeta b', b => b.textContent), 'Riješeno ✓');
  await page.click('#historyList .hrow');
  assert.deepStrictEqual([await page.evaluate(() => task.givens.join('')), await grid()], [PRINTED, solution], 'opened from history');
  console.log('history: one entry per puzzle, solved, reopens; Savjet label Savjet → Zašto? → Odgovor');

  // 1b. "Nova igra": a random sudoku with help and a clock; notes, undo, same-digit light, spent digits,
  //     the board (wrong digits and notes too) back after a reload.
  await page.click('#backBtn');
  await page.click('#modeNew');
  await page.click('#newLevels button');   // Lagano
  await page.waitForFunction(() => task?.random && !game.hidden);
  assert.ok(await page.evaluate(() => !newSheet.open && toast.classList.contains('on') && /Savjet/.test(msg.textContent)), 'first games: the Savjet tip');
  assert.deepStrictEqual(await page.evaluate(() => [hintBtn.hidden, undoBtn.hidden, undoBtn.disabled, solve(task.givens).length]), [false, false, true, 1], 'game: help, undo, one solution');
  const empty = await page.evaluate(() => task.givens.findIndex(d => !d));
  await page.evaluate(i => inputs[i].click(), empty);
  await page.click('#padNotes');
  for (const d of ['3', '5']) await page.evaluate(d => [...document.querySelectorAll('#pad button')].find(b => b.textContent === d).click(), d);
  assert.deepStrictEqual(await page.evaluate(i => [notes[i], sel, candCells[i].textContent], empty), [[3, 5], empty, '35'], 'notes: pencilled in, pad stays');
  await page.click('#padNotes');
  const wrongD = await page.evaluate(i => task.solution[i] % 9 + 1, empty);
  await page.evaluate(d => [...document.querySelectorAll('#pad button')].find(b => b.textContent === String(d)).click(), wrongD);
  assert.deepStrictEqual(await page.evaluate(i => [inputs[i].classList.contains('wrong'), notes[i].length, toast.classList.contains('on')], empty), [true, 0, false], 'game: judged, notes gone, the tip with them');
  await page.click('#undoBtn');
  assert.deepStrictEqual(await page.evaluate(i => [inputs[i].value, notes[i]], empty), ['', [3, 5]], 'undo: digit out, notes back');
  // Notes, drag: digit armed + notes on, a drag over empty cells of one row pencils it into each (and out again).
  const run = await page.evaluate(() => { for (let r = 0; r < 9; r++) { const c = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(j => r * 9 + j).filter(k => !task.givens[k] && !inputs[k].value); for (let j = 0; j + 2 < c.length; j++) if (c[j + 2] - c[j] === 2) return c.slice(j, j + 3); } });
  const mid = k => page.evaluate(k => { inputs[k].scrollIntoView({ block: 'center' }); const r = inputs[k].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, k);   // its row may be scrolled off the top
  const dragRun = async () => { const [x0, y0] = await mid(run[0]), [x2, y2] = await mid(run[2]); await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move((x0 + x2) / 2, y0, { steps: 4 }); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up(); };
  await page.click('#padNotes');
  await page.evaluate(() => [...document.querySelectorAll('#pad button')].find(b => b.textContent === '1').click());
  await page.evaluate(() => { window.vib = 0; navigator.vibrate = () => vib++; });
  await dragRun();
  assert.strictEqual(await page.evaluate(() => vib), 3, 'feedback: one buzz per note');
  await page.evaluate(() => localStorage.feel = '0');   // About: Zvuk i vibracija off
  assert.deepStrictEqual(await page.evaluate(r => r.map(k => notes[k].includes(1)), run), [true, true, true], 'drag: the armed digit pencilled into every cell crossed');
  await dragRun();
  assert.deepStrictEqual(await page.evaluate(r => r.map(k => notes[k].includes(1)), run), [false, false, false], 'drag again: pencilled out of all');
  assert.strictEqual(await page.evaluate(() => { const v = vib; delete localStorage.feel; return v; }), 3, 'feedback: off = silent');
  await page.click('#padNotes');
  await page.evaluate(() => arm(0));
  await new Promise(r => setTimeout(r, 350));   // the click guard after a drag
  const given = await page.evaluate(() => task.givens.findIndex(Boolean));
  await page.evaluate(i => inputs[i].click(), given);
  assert.ok(await page.evaluate(i => inputs.every((x, j) => x.classList.contains('same') === (x.value === inputs[i].value)) && inputs.some(x => x.classList.contains('peer')), given), 'same digit + peers lit');
  // Number first: no cell picked → the digit is armed (all of it lit); each empty cell tapped gets it; the
  // same key again puts it away.
  const key = d => page.evaluate(d => [...document.querySelectorAll('#pad button')].find(b => b.textContent === String(d)).click(), d);
  const [e1, e2] = await page.evaluate(() => inputs.flatMap((x, i) => x.value ? [] : [i]).slice(0, 2));
  const d1 = await page.evaluate(i => task.solution[i], e1);
  await key(d1);
  assert.deepStrictEqual(await page.evaluate(d => [armed, padKeys[d - 1].ariaPressed, inputs.every(x => x.classList.contains('same') === (x.value === String(d)))], d1),
    [d1, 'true', true], 'number first: armed, its digit lit');
  for (const i of [e1, e2]) await page.evaluate(i => inputs[i].click(), i);
  assert.deepStrictEqual(await page.evaluate(([a, b]) => [inputs[a].value, inputs[a].classList.contains('ok'), inputs[b].value, sel, armed], [e1, e2]),
    [String(d1), true, String(d1), null, d1], 'number first: each empty cell tapped gets it');
  await page.click('#undoBtn');
  await page.click('#undoBtn');
  await key(d1);
  assert.deepStrictEqual(await page.evaluate(([a, b]) => [armed, inputs[a].value, inputs[b].value], [e1, e2]), [0, '', ''], 'number first: put away');
  // Number first: the ninth of a digit arms the next one still missing; Poništi puts the board back.
  const [last, next, had] = await page.evaluate(d => {
    const at = inputs.flatMap((x, i) => !x.value && task.solution[i] === d ? [i] : []);
    for (const i of at.slice(0, -1)) { sel = i; setCell(d); }
    const left = n => inputs.filter(x => x.value === String(n)).length < 9;
    return [at.at(-1), [1, 2, 3, 4, 5, 6, 7, 8].map(i => (d - 1 + i) % 9 + 1).find(left), at.length];
  }, d1);
  await key(d1);
  await page.evaluate(i => inputs[i].click(), last);
  assert.deepStrictEqual(await page.evaluate(() => [armed, padKeys[armed - 1].ariaPressed]), [next, 'true'], 'number first: all nine placed → the next digit');
  await page.click('#undoBtn');
  assert.deepStrictEqual(await page.evaluate(i => [armed, inputs[i].value], last), [d1, ''], 'number first: Poništi picks that digit again');
  await page.evaluate(i => inputs[i].click(), last);
  await key(next);
  for (let i = 0; i < had; i++) await page.click('#undoBtn');
  await page.evaluate(([i, d]) => { sel = i; setCell(d); }, [empty, wrongD]);
  await new Promise(r => setTimeout(r, 1300));
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('file').disabled, { timeout: 120000 });
  assert.deepStrictEqual(await page.evaluate(i => [task.random, inputs[i].classList.contains('wrong'), task.elapsed > 0, gameName.textContent, game.hidden], empty), [true, true, true, 'Nova igra · Lagano', false], 'game back after reload');
  // ‹ Igre keeps the game: "Zadnja igra" brings it back as it was; the clock waits at home.
  const before = await grid();
  await page.click('#backBtn');
  const menuNow = await page.evaluate(() => [homeResume.hidden, homeResume.title, saved().length]);
  assert.ok(!menuNow[0] && /^Nova igra · Lagano · 1 od \d+$/.test(menuNow[1]) && menuNow[2] === 2, 'home: Nastavi, Povijest: ' + JSON.stringify(menuNow));
  const waited = await page.evaluate(() => task.elapsed);
  await new Promise(r => setTimeout(r, 1500));
  assert.strictEqual(await page.evaluate(() => task.elapsed), waited, 'clock stops at home');
  // A reload at home stays there (the game waits behind Zadnja igra).
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('file').disabled, { timeout: 120000 });
  assert.deepStrictEqual(await page.evaluate(() => [view, homeResume.hidden]), ['games', false], 'reload at home: still home');
  await page.click('#homeResume');
  assert.deepStrictEqual([await page.evaluate(() => game.hidden), await grid()], [false, before], 'Nastavi: the game as it was');
  // Stuck (NUDGE_MS without a move, shortened here): the bubble out of Savjet, once per game; a tap puts it away.
  await page.evaluate(() => { NUDGE_MS = 1500; idle = 0; });
  await page.waitForFunction(() => !nudge.hidden, { timeout: 5000 });
  await page.mouse.click(5, 300);
  assert.ok(await page.evaluate(() => nudge.hidden && task.nudged), 'nudge: shown, a tap hides it');
  await new Promise(r => setTimeout(r, 2500));
  assert.ok(await page.evaluate(() => nudge.hidden), 'nudge: once per game');
  // Savjet's techniques on the card, not as a minus.
  for (let k = 0; k < 3; k++) await page.click('#hintBtn');
  await page.evaluate(() => task.solution.forEach((d, i) => { if (!task.givens[i]) { sel = i; setCell(d); } }));
  const won = await page.evaluate(() => [solved.open, solvedText.textContent, solvedNext.hidden, solvedClose.hidden, padKeys.slice(0, 9).every(b => b.classList.contains('spent')), saved()[0].random, solvedTechs.hidden, techList.textContent]);
  assert.ok(won[0] && /^Vrijeme: \d+:\d\d$/.test(won[1]) && !won[2] && won[3] && won[4] && won[5] && !won[6] && /^\D+\d+×/.test(won[7]), 'game won: ' + JSON.stringify(won));
  await page.click('#solvedNext');
  await page.waitForFunction(k => task?.random && task.solution.join('') !== k && !task.elapsed, {}, solution);
  // The ripple: a finished row flashes out from the cell just filled; a solved board ripples across, then the card.
  await page.emulateMediaFeatures([]);
  const rip = await page.evaluate(async () => {
    const free = task.givens.map((g, i) => g ? -1 : i).filter(i => i >= 0), r0 = free.find(i => i < 9);
    for (let j = 0; j < 9; j++) if (j !== r0) inputs[j].value = task.solution[j];
    sel = r0; setCell(task.solution[r0]);
    const row = inputs[0].getAnimations().length > 0 && inputs[40].getAnimations().length === 0;
    const last = free.at(-1);
    inputs.forEach((x, i) => { if (i !== last) x.value = task.solution[i]; });
    sel = last; setCell(task.solution[last]);
    return [row, solved.open, inputs[40].getAnimations().length > 0];
  });
  assert.deepStrictEqual(rip, [true, false, true], 'ripple: a row, then the whole board; the card waits');
  await page.waitForFunction(() => solved.open, { timeout: 3000 });
  await page.evaluate(() => solved.close());
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  console.log('ripple: row, board, card after it');
  console.log('game: tip, help, notes, undo, light, reload, home (Zadnja igra, clock paused), stuck bubble once, techniques on the card, next one');
  await page.click('#backBtn');

  // 1a. Daily sudokus: for a date the same three puzzles on every run, each with one solution, easy < medium < hard.
  const gen = await page.evaluate(() => {
    const lv = [0, 1, 2].map(l => makeDaily('2026-10-26', l)), again = makeDaily('2026-10-26', 0);
    return { same: lv[0].givens.join('') === again.givens.join(''), unique: lv.every(p => solve(p.givens).length === 1), diffs: lv.map(p => p.diff) };
  });
  assert.ok(gen.same && gen.unique && gen.diffs[0] < 30 && gen.diffs[1] >= 30 && gen.diffs[1] < 55 && gen.diffs[2] >= 55 && gen.diffs[2] < 80, 'daily generator: ' + JSON.stringify(gen));
  // Teško from HARD_TRIES (pool.js): the day's listed try, unique, in range, made in one go.
  const pooled = await page.evaluate(() => { const t = performance.now(), p = makeDaily('2027-03-14', 2);
    return { ms: performance.now() - t, unique: solve(p.givens).length === 1, diff: p.diff, days: HARD_TRIES.length / 2 }; });
  assert.ok(pooled.unique && pooled.diff >= 55 && pooled.diff < 80 && pooled.days >= 730 && pooled.ms < 2000, 'pooled Teško: ' + JSON.stringify(pooled));
  // Vrlo teško (extreme.js): a year of them, none twice, each with one solution and past Teško; not before EXTREME_FROM, and
  // the list starts again after its end; on the leaderboard it is level 14; Dinango and the rest keep three levels.
  const extreme = await page.evaluate(() => {
    const t = performance.now(), n = EXTREME.length / 53, at = i => { const d = new Date(EXTREME_FROM + 'T12:00'); d.setDate(d.getDate() + i); return dayKey(d); };
    const all = Array.from({ length: n }, (_, i) => makeDaily(at(i), 3));
    return { n, ms: (performance.now() - t) / n, twice: n - new Set(all.map(p => p.givens.join(''))).size,
      bad: all.filter(p => p.givens.length !== 81 || solve(p.givens).length !== 1 || p.diff < 80 || p.givens.some((d, i) => d && d !== p.solution[i])).length,
      layout: dayLayout(at(5), 3).join('') === all[5].givens.map(d => +!!d).join(''), again: makeDaily(at(n), 3).givens.join('') === all[0].givens.join(''),
      levels: [levelsOn('2026-12-31'), levelsOn('2027-01-01'), readDay('2026-12-31').levels.length, readDay('2027-01-01').levels.length],
      boards: HOME.map(G => G.board.join()), names: [lvName(14), stairs(3).children.length, stairs(2).children.length] };
  });
  assert.ok(extreme.n >= 365 && extreme.ms < 500, 'Vrlo teško: ' + JSON.stringify(extreme));
  assert.deepStrictEqual([extreme.twice, extreme.bad, extreme.layout, extreme.again, extreme.levels, extreme.names], [0, 0, true, true, [3, 4, 3, 4], ['vrlo teško', 4, 3]], 'Vrlo teško: ' + JSON.stringify(extreme));
  assert.deepStrictEqual(extreme.boards.slice(0, 2), ['0,1,2,14', '8,9,10'], 'Vrlo teško: board numbers');
  // The menu's boards (layouts.js, pool.js): the givens' cells of what the generator makes, today and some day ahead; all days listed.
  const layouts = await page.evaluate(() => [dayKey(), '2027-06-30', '2028-10-01'].flatMap(d => [0, 1, 2].map(l =>
    dayLayout(d, l).join('') === makeDaily(d, l).givens.map(x => +!!x).join(''))).concat(DAILY_LAYOUTS.length === HARD_TRIES.length / 2 * 48, dayLayout('2030-01-01', 0) === null));
  assert.ok(layouts.every(Boolean), 'daily layouts: ' + layouts);
  // A board in the menu: that daily on the board under the veil (no digits, ▶ Kreni); the clock waits for it.
  // Then solo: no help buttons, a clashing digit shows red but is not judged, the clock runs, solving shows time + streak.
  // The cards: Lagano in the middle first; another one is chosen, not opened; the button speaks of the one chosen; arrows too.
  await page.click('#modeDaily');
  const cardNow = () => page.evaluate(() => [cardLvl, cardGo.textContent, [...homeDays.querySelectorAll('.pick')].map(b => b.ariaCurrent).join()]);
  assert.deepStrictEqual(await cardNow(), [0, 'Igraj lagano', 'true,false,false,false'], 'cards: Lagano first');
  await page.evaluate(() => homeDays.children[2].querySelector('.pick').click());
  await page.waitForFunction(() => cardLvl === 2);
  assert.deepStrictEqual([await cardNow(), await page.evaluate(() => view)], [[2, 'Igraj teško', 'false,false,true,false'], 'games'], 'cards: a tap beside chooses');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.strictEqual(await page.evaluate(() => cardLvl), 0, 'cards: arrows');
  await page.click('#cardGo');   // Lagano
  await page.waitForFunction(() => task?.daily && !game.hidden);
  await new Promise(r => setTimeout(r, 1200));
  assert.deepStrictEqual(await page.evaluate(() => [task.level, paused, veil.hidden, veilGo.textContent, veilNote.textContent, getComputedStyle(inputs[task.givens.findIndex(Boolean)]).color, daily.elapsed]),
    [0, true, false, 'Kreni', 'Sam, bez pomoći. Sat kreće s Kreni.', 'rgba(0, 0, 0, 0)', 0], 'daily: on the board under the veil, no digits, the clock waits');
  await page.click('#veilGo');
  await page.evaluate(() => { NUDGE_MS = 1000; idle = 0; });
  assert.deepStrictEqual(await page.evaluate(() => ['hintBtn', 'solveBtn', 'candsBtn', 'explainBtn'].map(id => $(id).hidden)), [true, true, true, true], 'daily: no help');
  const clash = await page.evaluate(() => {   // an empty cell + a digit already in its row
    const i = task.givens.findIndex(d => !d), d = task.givens.find((x, j) => x && (j / 9 | 0) === (i / 9 | 0));
    sel = i; setCell(d);
    return [inputs[i].classList.contains('bad'), inputs[i].classList.contains('wrong')];
  });
  assert.deepStrictEqual(clash, [true, false], 'daily: duplicate red, nothing judged');
  await new Promise(r => setTimeout(r, 2200));
  assert.ok(await page.evaluate(() => daily.elapsed >= 1000 && nudge.hidden), 'daily: the clock runs, no stuck bubble');
  await page.click('#backBtn');
  assert.deepStrictEqual(await page.evaluate(() => [homeResume.hidden, /^Nastavi, \d+:\d\d$/.test(cardGo.textContent), cardLvl]), [true, true, 0], 'cards: a daily under way is on its card');
  await page.click('#cardGo');   // Nastavi on today's daily: under the veil again ("Nastavi"); the clock stands
  const stood = await page.evaluate(() => daily.elapsed);
  await new Promise(r => setTimeout(r, 2200));
  assert.deepStrictEqual(await page.evaluate(() => [daily.elapsed, paused, veilGo.textContent, pauseBtn.hidden]), [stood, true, 'Nastavi', false], 'daily: back under the veil, the clock stands');
  await page.click('#veilGo');
  await page.click('#pauseBtn');   // ‖ by the clock: the veil again
  assert.deepStrictEqual(await page.evaluate(() => [paused, veilNote.textContent]), [true, 'Pauza. Sat stoji dok ne nastaviš.'], 'daily: ‖ pauses');
  await page.click('#veilGo');
  // Ljestvica against a stand-in for Supabase (fetch replaced in the page: nothing reaches the real table):
  // six players faster than you, one unique row per device/day/level, offline on demand.
  await page.evaluate(() => {
    const real = fetch, rows = [100, 200, 200, 400, 500, 600].map((ms, i) => ({ day: dayKey(), level: 0, name: 'P' + i, ms, device: 'd' + i }));
    window.lbDb = rows; window.lbOffline = false;
    window.fetch = async (url, o = {}) => {
      if (!String(url).startsWith(LB)) return real(url, o);
      if (lbOffline) throw new TypeError('Failed to fetch');
      const q = new URLSearchParams(url.slice(LB.length)), b = o.body && JSON.parse(o.body);
      if (o.method === 'POST') return rows.some(r => r.device === b.device && r.day === b.day && r.level === b.level) ? new Response('', { status: 409 }) : (rows.push(b), new Response(null, { status: 201 }));
      const dq = q.get('day'), hit = rows.filter(r => (dq.startsWith('gte.') ? r.day >= dq.slice(4) : r.day === dq.slice(3)) && r.level === +q.get('level').slice(3) && (!q.get('ms') || r.ms < +q.get('ms').slice(3)));
      if (o.method === 'HEAD') return new Response(null, { headers: { 'content-range': `*/${hit.length}` } });
      return Response.json(hit.sort((x, y) => x.ms - y.ms).slice(0, q.get('limit') ? +q.get('limit') : undefined).map(({ day, name, ms }) => ({ day, name, ms })));
    };
  });
  await page.evaluate(() => task.solution.forEach((d, i) => { if (!task.givens[i]) { sel = i; setCell(d); } }));
  const card = await page.evaluate(() => [solved.open, solvedText.textContent]);
  assert.ok(card[0] && /^Riješeno za \d+:\d\d · 1 dan zaredom/.test(card[1]), 'daily solved card: ' + card[1]);
  // No name yet: asked, nothing sent. Named: top five (equal times share a place) + your row apart.
  assert.deepStrictEqual(await page.evaluate(() => [lboard.hidden, lbJoin.hidden, lbHead.textContent, lbDb.length]), [false, false, 'Upiši se na današnju ljestvicu', 6], 'board: name asked first');
  await page.type('#lbName', '  Chris ');
  await page.click('#lbJoin button');
  await page.waitForFunction(() => lbList.children.length);
  const board = await page.evaluate(() => [lbJoin.hidden, lbHead.textContent, [...lbList.children].map(li => li.className + ':' + [...li.children].map(s => s.textContent).join('|'))]);
  assert.deepStrictEqual(board.slice(0, 2), [true, 'Danas, lagano · 7 igrača'], 'board: head');
  assert.deepStrictEqual(board[2].slice(0, 4), ['p1:1|P0|0:00', 'p2:2|P1|0:00', 'p2:2|P2|0:00', ':4|P3|0:00'], 'board: top, shared place, medals');
  assert.ok(/^me apart:7\|Chris\|\d+:\d\d$/.test(board[2][5]), 'board: your row ' + board[2][5]);
  // The climb before it: all six faster, nobody to pass → landed at once, everyone dark, the place as the board's.
  assert.deepStrictEqual(await page.evaluate(() => [lboard.dataset.climb, lbClimb.hidden, lbPlace.textContent, lbLine.textContent, lbSub.textContent, lbPlot.querySelectorAll('.cfig.ahead').length, lbLive.ariaHidden]),
    ['done', false, '7.', '7. od 7 danas', 'Riješeno, i to se broji', 6, null], 'climb: nobody slower, straight to the place');
  // The queue: kept offline, sent when back; a second send of the same (409) is done with too.
  const queue = await page.evaluate(async () => {
    lbOffline = true; lbQueue(dayKey(), 1, 90000);
    const off = [await lbFlush(), JSON.parse(localStorage.sudokuLbQueue).length];
    lbOffline = false; lbQueue(dayKey(), 1, 90000);
    return [...off, await lbFlush(), localStorage.sudokuLbQueue, lbDb.filter(r => r.level === 1 && r.name === 'Chris').length];
  });
  assert.deepStrictEqual(queue, [false, 1, true, '[]', 1], 'board: offline queue, 409');
  // The buttons: on to Srednje, the result to share quietly (this level, its place, a link to this daily); all three done: Podijeli first, all three, the app's link.
  assert.deepStrictEqual(await page.evaluate(() => [solvedClose.hidden, solvedLevel.hidden, solvedLevel.textContent, solvedShare.hidden, solvedShare.className, solvedShare.textContent]),
    [true, false, 'Srednje', false, 'quiet', 'Podijeli rezultat'], 'solved daily: buttons');
  await page.waitForFunction(() => /\(7\. od 7\)/.test(shareMsg.text));
  const shared = await page.evaluate(async () => { navigator.share = async d => window.sent = d; solvedShare.click(); await new Promise(r => setTimeout(r)); return sent; });
  assert.ok(/^Sudoku Scan · dnevni \d+\. \d+\.\nLagano \d+:\d\d \(7\. od 7\)\nMožeš li brže\?$/.test(shared.text) && shared.url.endsWith(`&d=${await page.evaluate(() => dayKey())}.0`), 'share: ' + JSON.stringify(shared));
  const allDone = await page.evaluate(async () => {
    const keep = days.levels.slice();
    days.levels[1] = { elapsed: 61000, solvedAt: 1 }; days.levels[2] = { elapsed: 125000, solvedAt: 1 };
    solvedButtons();
    const on = solvedLevel.textContent;   // Vrlo teško is what is left
    days.levels[3] = { elapsed: 754000, solvedAt: 1 };
    solvedButtons();
    await new Promise(r => setTimeout(r, 300));
    const r = [solvedLevel.hidden, solvedShare.className, solvedShare.textContent, shareMsg.text.split('\n').slice(1), shareMsg.url === location.origin + location.pathname, on];
    days.levels = keep; solvedButtons();
    return r;
  });
  assert.deepStrictEqual(allDone.slice(0, 3), [true, '', 'Podijeli'], 'all four done: Podijeli first');
  assert.strictEqual(allDone[5], 'Vrlo teško', 'after Teško: on to Vrlo teško');
  assert.ok(/^Lagano .+,Srednje 1:01 \(\d+\. od \d+\),Teško 2:05,Vrlo teško 12:34$/.test(allDone[3].join()) && allDone[4], 'all four done: ' + allDone[3].join(' | '));
  await page.emulateMediaFeatures([]);   // the climb is an animation: motion on again for it
  // The climb with someone to pass (Teško: 3 faster, 2 slower): under way, a tap on the line lands it at once.
  const climb = await page.evaluate(async () => {
    const wait = f => new Promise(r => { const t = () => f() ? r() : setTimeout(t, 20); t(); });
    lbDb.push(...[1000, 2000, 3000, 9e6, 8e6].map((ms, i) => ({ day: dayKey(), level: 2, name: 'Q' + i, ms, device: 'q' + i })));
    lbShow(dayKey(), 2, 5000);
    await wait(() => !lbClimb.hidden);
    const mid = [lboard.dataset.climb, lbLive.ariaHidden];
    lbPlot.dispatchEvent(new MouseEvent('click'));   // an svg has no .click()
    await wait(() => lboard.dataset.climb === 'done');
    const r = [...mid, lbPlace.textContent, lbLine.textContent, lbSub.textContent, lbClock.textContent, lbPlot.querySelectorAll('.cfig.beaten').length, lbPlot.querySelectorAll('.cfig.ahead').length, lbList.children.length];
    lbDb.splice(lbDb.findIndex(x => x.level === 2), 5);
    return r;
  });
  assert.deepStrictEqual(climb, [null, 'true', '4.', '4. od 6 danas', 'Iza tebe: 2 igrača', '0:05', 2, 3, 6], 'climb: tapped, landed on the board\'s place');
  // The top three: the run stops at 4th, the podium takes over; tapped, it lands at once (2nd: the third flies off; 1st: crowned).
  const podium = await page.evaluate(async () => {
    const wait = f => new Promise(r => { const t = () => f() ? r() : setTimeout(t, 20); t(); }), out = [];
    lbDb.push(...[1000, 2000, 3000, 9e6, 8e6].map((ms, i) => ({ day: dayKey(), level: 2, name: 'Q' + i, ms, device: 'q' + i })));
    for (const ms of [1500, 500]) {
      lbShow(dayKey(), 2, ms);
      await wait(() => !lbClimb.hidden && lboard.dataset.climb !== 'done');
      lbPlot.dispatchEvent(new MouseEvent('click'));
      await wait(() => lboard.dataset.climb === 'done');
      out.push([lbPlace.textContent, lbPlace.className, lbLine.textContent, lbSub.textContent, lbPlot.querySelectorAll('.cstep').length, [...lbPlot.querySelectorAll('.ccrown')].at(-1).style.opacity]);
    }
    lbDb.splice(lbDb.findIndex(x => x.level === 2), 5);
    return out;
  });
  assert.deepStrictEqual(podium, [['2.', 'p2', '2. od 6 danas', 'Q2 ispada s postolja', 3, '0'], ['1.', 'p1', '1. od 6 danas', 'Q0 pada s trona', 3, '1']], 'climb: the podium');
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.click('#solvedMenu');
  // The stamp on each card: your place and time where solved (Lagano), else how many solved it; noted as seen. Beside them that
  // card's Ljestvica: the first six, or five and you.
  await page.waitForFunction(() => homeDays.querySelector('.stamp b').textContent === '7.', { timeout: 10000 });   // the times from before the game first, then the new ones
  assert.deepStrictEqual(await page.evaluate(() => [...homeDays.children].map(c => c.querySelector('.stamp').textContent.replace(/\d+:\d\d$/, 'm:ss'))), ['7.m:ss', '?1 riješilo', '?još nitko', '?još nitko'], 'stamps: place, solved by');
  const rank = l => page.evaluate(l => { toCard(l, true); return [rankTitle.textContent, rankAll.hidden || rankAll.textContent, [...rankBox.querySelectorAll('li')].map(li => li.className + ':' + li.children[0].textContent + li.children[1].textContent).join(' ')]; }, l);
  assert.deepStrictEqual(await rank(0), ['Ljestvica, lagano', 'Svih 7', 'p1st:1P0 p2nd:2P1 me:7Chris'], 'home Ljestvica: on Dnevni two and you, last');
  assert.deepStrictEqual(await rank(1), ['Ljestvica, srednje', true, 'p1st:1Chris'], 'home Ljestvica: the card chosen');
  assert.deepStrictEqual([await rank(2), await page.evaluate(() => rankBox.textContent)], [['Ljestvica, teško', true, ''], 'Još nitko nije riješio. Budi prvi.'], 'home Ljestvica: nobody yet');
  assert.strictEqual(await page.evaluate(() => { toCard(0, true); return JSON.parse(localStorage.sudokuStamps)[`${dayKey()}/0`]; }), 7, 'stamps: seen once');
  // Ljestvica: the strip's day, one level: the top + you (marked where your own record says so),
  // medals on the podium; another level; yesterday from the strip. Under it, your places on the last 7 days.
  const ranks = () => page.evaluate(async () => { await showRanks();
    return [ranksDate.textContent === 'danas', ranksCount.textContent, [...ranksList.children].map(li => li.className + ':' + li.children[1].textContent).join(','),
      weekDays.lastChild.lastChild.textContent, weekSum.textContent]; });
  await page.evaluate(() => { dayOn = dayKey(); rankLvl = 0; });
  assert.deepStrictEqual(await ranks(), [true, '7 igrača', 'p1:P0,p2:P1,p2:P2,:P3,:P4,:P5,me:Chris', '7', 'Na vrijeme 1 od 7 danaNajbolje 7.'], 'ranks: today, Lagano');
  await page.evaluate(() => ranksLv.children[1].click());
  assert.deepStrictEqual(await ranks(), [true, '1 igrač', 'p1:Chris', '–', 'Na vrijeme 0 od 7 dana'], 'ranks: Srednje');
  await page.evaluate(() => {
    window.yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };
    window.cell = day => { calMonth = day.slice(0, 7); drawCal(); return $('cal').querySelector(`[data-day="${day}"]`); };
    ranksLv.children[0].click();
    home('sud');
    cell(yesterday()).click();
  });
  assert.deepStrictEqual(await ranks(), [false, 'Još nitko', '', '7', 'Na vrijeme 1 od 7 danaNajbolje 7.'], 'ranks: yesterday from the strip');
  assert.deepStrictEqual(await page.evaluate(() => [cal.querySelectorAll('.g > .day, .g > .e').length, cell(dayKey()).className, $('dayLate').hidden, cell(dayKey()).querySelector('i').className]),
    [42, 'day today', false, 'f'], 'calendar: six weeks, yesterday says "naknadno", today Lagano solved');
  // Today's daily typed in by hand: it is the daily again (solved already: no veil), no task with help.
  const retyped = await page.evaluate(() => {
    clearBoard();
    days.levels[0].givens.forEach((d, i) => inputs[i].value = d || '');
    entryLabel();
    setTask.click();
    return [task?.daily === dayKey(), task?.level, paused];
  });
  assert.deepStrictEqual(retyped, [true, 0, false], 'daily typed in: it is the daily (solved: no veil), no task with help');
  // Yesterday's daily, played now: its card says so; solved, the result is yours only (not sent, no
  // streak), the card says where you would have been, you as a ghost row; then on to today's.
  const late = await page.evaluate(async () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const day = dayKey(d), sentBefore = lbDb.length;
    lbDb.push({ day, level: 0, name: 'Y', ms: 1, device: 'y' }, { day, level: 0, name: 'Z', ms: 9e8, device: 'z' });
    openDaily(0, day);
    const said = veilNote.textContent.startsWith('Naknadno');
    veilGo.click();
    daily.elapsed = 5000;   // between Y (1 ms) and Z
    task.solution.forEach((v, i) => { if (!task.givens[i]) { sel = i; setCell(v); } });
    while (!lbList.children.length) await new Promise(r => setTimeout(r, 50));
    const r = [said, solved.open, /^Riješeno za \d+:\d\d · naknadno, samo tvoj rezultat$/.test(solvedText.textContent), lbHead.textContent,
      [...lbList.children].map(li => li.className + ':' + li.firstChild.textContent).join(','), lbDb.length - sentBefore, !!dailyLate()[`${day}/0`], !dailyDone()[`${day}/0`],
      solvedShare.hidden, solvedLevel.textContent];
    solvedMenu.click();
    return r.concat(cell(day).querySelector('i').className, homeDays.firstChild.querySelector('.stamp').classList.contains('late'));
  });
  assert.deepStrictEqual(late, [true, true, true, 'Na vrijeme bio bi 2. od 3', 'p1:1,ghost:(2),p2:2', 2, true, true, true, 'Današnji', 'l', true],
    'yesterday\'s daily: yours only, "bio bi 2.", ghost row, on to today\'s; the calendar marks it');
  // Another day says so, and all solved: back to today's; today all solved: on to the next game.
  const ends = await page.evaluate(() => {
    const was = localStorage.sudokuDays, y = dayOn, all = [0, 1, 2, 3].map(() => ({ givens: '0'.repeat(81), values: '1'.repeat(81), elapsed: 9000, solvedAt: 1 }));
    localStorage.sudokuDays = JSON.stringify({ ...JSON.parse(was), [y]: all, [dayKey()]: all });
    drawHome();
    const r = [dayLate.hidden, cardGo.textContent];
    cardGo.click();
    r.push(dayLate.hidden, dayOn === dayKey(), cardGo.textContent);
    localStorage.sudokuDays = was;
    drawHome();
    return r.concat(cardLvl, cardGo.textContent);   // Lagano solved above
  });
  assert.deepStrictEqual(ends, [false, 'Današnji sudoku', true, true, 'Dalje: Dinango', 1, 'Igraj srednje'], 'cards: what comes after');
  await page.evaluate(() => { toCard(1, true); ranksBtn.click(); });
  assert.deepStrictEqual(await page.evaluate(() => [view, rankLvl, ranksDate.textContent]), ['lead', 1, 'danas'], 'Ljestvica: at the card\'s level');
  await page.click('#leadBack');
  // Vrlo teško played: a card, sent as level 14, its Ljestvica and week; a day from before it has three cards, three levels and its tick.
  const hardest = await page.evaluate(async () => {
    const was = [localStorage.sudokuDays, localStorage.sudokuDailyDone], wait = f => new Promise(r => { const t = () => f() ? r() : setTimeout(t, 20); t(); });
    dayOn = dayKey(); homeCal = true; home('sud');
    toCard(3, true);
    const r = [cardGo.textContent, $('hcards').classList.contains('four')];
    cardGo.click();
    await wait(() => view === 'game' && !veil.hidden);
    r.push(task.level, hintBtn.hidden);
    veilGo.click();
    daily.elapsed = 754000;
    task.solution.forEach((v, i) => { if (!task.givens[i]) { sel = i; setCell(v); } });
    await wait(() => lbDb.some(x => x.level === 14 && x.name === 'Chris') && solved.open);
    r.push(!!dailyDone()[dayKey() + '/3'], lbDb.some(x => x.level === 3));
    solvedMenu.click();
    rankLvl = 3; await showRanks();
    r.push(ranksList.children.length, ranksLv.children[3].hidden, weekDays.lastChild.lastChild.textContent);
    const old = '2026-12-30', done = JSON.parse(localStorage.sudokuDailyDone);
    for (const l of [0, 1, 2]) done[old + '/' + l] = { ms: 60000 };
    localStorage.sudokuDailyDone = JSON.stringify(done);
    r.push(cell(old).classList.contains('full'));
    dayOn = old; home('sud');
    r.push(homeDays.children.length, $('hcards').classList.contains('four'));
    await showRanks();
    r.push(ranksLv.children[3].hidden, [...ranksLv.children].findIndex(b => b.ariaPressed === 'true'));
    [localStorage.sudokuDays, localStorage.sudokuDailyDone] = was;
    lbDb.splice(lbDb.findIndex(x => x.level === 14), 1);
    rankLvl = 0; homeCal = false; dayOn = dayKey(); go('games'); home('sud');
    return r;
  });
  assert.deepStrictEqual(hardest, ['Igraj vrlo teško', true, 3, true, true, false, 1, false, '1', true, 3, false, true, 2], 'Vrlo teško: played, sent, old day');
  await page.evaluate(() => { dayOn = dayKey(); days = readDay(); });
  console.log(`daily: same puzzles per date, levels ${gen.diffs.join("/")}%, on the board under the veil + Kreni, solo, duplicates only, clock (stands under the veil, ‖ pauses), "${card[1]}"; board: name once, top five + you, offline queue; Ljestvica: days, levels; typed in again → the daily`);

  // 1c. "Vježbaj tehnike": every sudoku of drills.js, shuffled, needs each of its techniques and no other; the page
  //     (at most two), straight to the technique with notes, Savjet, restart, history, solved → another; from the start;
  //     Nova igra lists its techniques.
  {
    const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
    p.on('pageerror', e => { throw e; });
    await p.setViewport({ width: 390, height: 844 });
    await p.goto('http://localhost:8768/');
    const bad = await p.evaluate(() => {
      const all = ['pointing', 'claiming', 'pair', 'hiddenPair', 'xWing', 'yWing'], bad = [];
      const solved = (givens, only) => { const g = givens.slice(); for (let h; h = hint(g, false, only);) g[h.cell] = h.digit; return g.every(Boolean); };
      const combos = all.flatMap((a, i) => [[a], ...all.slice(i + 1).map(b => [a, b])]);
      for (const keys of combos) DRILLS[keys.join('+')].forEach((_, n) => {
        const { givens, solution } = makeDrill(keys, (() => { let first = true; const r = rng(n + 1); return () => first ? (first = false, n / DRILLS[keys.join('+')].length + 1e-9) : r(); })());
        if (solve(givens).length !== 1 || !solved(givens, keys) || keys.some(k => solved(givens, keys.filter(x => x !== k)))
          || keys.length === 1 && solved(givens, all.filter(k => k !== keys[0]))) bad.push(keys.join('+') + ' ' + n);
      });
      return [combos.length, Object.keys(DRILLS).length, bad];
    });
    assert.deepStrictEqual(bad, [21, 21, []], 'drills: each sudoku needs just its techniques');
    await p.evaluate(() => home('sud'));
    await p.click('#drillBtn');
    assert.deepStrictEqual(await p.evaluate(() => [view, drillGo.textContent, drill.straight]), ['drill', 'Kreni: Kliješta', true], 'drill page: Y-Wing chosen first');
    for (const k of ['pair', 'xWing']) await p.evaluate(k => document.querySelector(`[data-tech="${k}"]`).click(), k);
    assert.strictEqual(await p.evaluate(() => drillGo.textContent), 'Kreni: Goli par + Pravokutnik', 'drill page: at most two');
    for (const k of ['pair', 'xWing']) await p.evaluate(k => document.querySelector(`[data-tech="${k}"]`).click(), k);
    assert.strictEqual(await p.evaluate(() => drillGo.disabled), true, 'drill page: none chosen');
    await p.evaluate(() => document.querySelector('[data-tech="yWing"]').click());
    await p.click('#drillGo');
    assert.deepStrictEqual(await p.evaluate(() => [view, gameName.textContent, techs.textContent, hint(knownGrid(), false, []), inputs.every((x, i) => x.value || notes[i].length > 1), inputs.some(x => x.classList.contains('wrong'))]),
      ['game', 'Vježba', 'Traži:KliještaPolja s 2 broja', null, true, false], 'drill: at the technique, notes in');
    await p.click('#hintBtn');
    assert.ok(await p.evaluate(() => /Y-Wing/.test(explain.textContent)), 'drill: Savjet shows the technique');
    await p.evaluate(() => techs.querySelector('button').click());   // the bubble may lie over it
    assert.ok(await p.evaluate(() => explain.textContent === `Kliješta (Y-Wing)\n${TECH.yWing.how}` && !hintState), 'drill: a tap on the technique says how it works');
    await p.evaluate(() => twosBtn.click());
    const twos = () => p.evaluate(() => inputs.flatMap((x, i) => x.classList.contains('two') ? [i] : []));
    const marked = await twos();
    assert.deepStrictEqual(marked, await p.evaluate(() => inputs.flatMap((x, i) => !x.value && notes[i].length === 2 ? [i] : [])), 'drill: the cells with two digits marked');
    await p.evaluate(() => hintBtn.click());
    assert.deepStrictEqual(await twos(), [], 'drill: not under Savjet');
    await p.evaluate(() => explainClose.click());
    assert.deepStrictEqual(await twos(), marked, 'drill: Zatvori brings them back');
    await p.evaluate(i => { sel = i; noting = true; setCell(notes[i][0]); noting = false; }, marked[0]);
    assert.deepStrictEqual(await twos(), marked.slice(1), 'drill: a note crossed out, no more two');
    await p.evaluate(() => { undoBtn.onclick(); twosBtn.click(); });
    assert.deepStrictEqual(await twos(), [], 'drill: off again');
    const start = await p.evaluate(() => [task.values, task.notes.join()].join('|'));
    await p.evaluate(() => { const i = inputs.findIndex(x => !x.value); sel = i; setCell(task.solution[i]); restartBtn.onclick(); });
    assert.strictEqual(await p.evaluate(() => [task.values, task.notes.join()].join('|')), start, 'drill: restart goes back to the technique');
    await p.reload();
    assert.deepStrictEqual(await p.evaluate(() => [view, task.drill, [task.values, task.notes.join()].join('|')]), ['game', ['yWing'], start], 'drill: back after a reload');
    await p.evaluate(() => { openTask(saved()[0]); });
    assert.deepStrictEqual(await p.evaluate(() => [gameName.textContent, techs.textContent, historyItem(saved()[0]).textContent.includes('Vježba · ')]), ['Vježba', 'Traži:KliještaPolja s 2 broja', true], 'drill: from the history');
    await p.evaluate(() => newDrill(['yWing'], true));
    const was = await p.evaluate(() => { const k = task.solution.join(''); inputs.forEach((x, i) => { if (!x.value) { sel = i; setCell(task.solution[i]); } }); return k; });
    await p.waitForFunction(() => solved.open);
    assert.strictEqual(await p.evaluate(() => solvedNext.textContent), 'Nova vježba', 'drill solved: another one');
    await p.click('#solvedNext');
    assert.deepStrictEqual(await p.evaluate(k => [task.drill, !!task.from, task.solution.join('') !== k, solved.open], was), [['yWing'], true, true, false], 'drill: the next, same techniques');
    await p.evaluate(() => go('drill'));
    await p.click('#drillFrom button:last-child');
    await p.click('#drillGo');
    assert.deepStrictEqual(await p.evaluate(() => [task.from === undefined, task.values === task.givens.join(''), notes.flat().length]), [true, true, 0], 'drill: from the start');
    await p.evaluate(() => { home('sud'); newLevels.children[0].click(); });
    await p.waitForFunction(() => task?.random && !task.drill && view === 'game');
    assert.ok(await p.evaluate(() => /^U sudokuu:Jedino mjesto/.test(techs.textContent) && solvedNext.textContent === 'Nova igra'), 'Nova igra: its techniques listed');
    await ctx.close();
    console.log('drills: 21 choices each needing just their techniques; page, straight / from the start, Savjet, restart, history, next; Nova igra lists its techniques');
  }

  // 1b. Harder puzzles: hint() steps (incl. Pointing / Naked Pair) must always give the solution digit.
  const hard = await page.evaluate((puzzles, printed) => {
    const techs = {};
    let reveals = 0;
    for (const p of puzzles) {
      const g = [...p].map(Number), sol = solve(g)[0];
      while (g.some(d => !d)) {
        for (const e of eliminations(g)) for (const [i, d] of e.removed) if (d === sol[i]) return { bad: `${p}: ${e.tech.name} ruled out ${d} at ${i}` };
        const h = hint(g) || reveal(g, sol);
        if (h.digit !== sol[h.cell]) return { bad: `${p}: ${h.tech?.name} put ${h.digit} at ${h.cell}` };
        if (h.tech) techs[h.tech.name] = (techs[h.tech.name] || 0) + 1; else reveals++;
        g[h.cell] = h.digit;
      }
    }
    return { techs, reveals, diffs: puzzles.map(p => difficulty([...p].map(Number), solve([...p].map(Number))[0])), easy: (g => difficulty(g, solve(g)[0]))([...printed].map(Number)) };
  }, ['000000010400000000020000000000050407008000300001090000300400200050100000000806000',
    '400000805030000000000700000020000060000080400000010000000603070500200000104000000',
    '100007090030020008009600500005300900010080002600004000300000010040000007007000300',
    '000105000140000670080002400063070010900000003010090520007200080026000035000409000',
    '000000907000420180000705026100904000050000040000507009920108000034059000507000000'], PRINTED);
  assert.ok(!hard.bad, hard.bad);
  console.log(`hard puzzles: every step right, techniques ${JSON.stringify(hard.techs)}, reveals ${hard.reveals}; difficulty ${hard.diffs.join('/')}%, printed.jpg ${hard.easy}%`);
  assert.ok(hard.diffs.every(d => d >= 0 && d <= 100) && hard.easy < Math.max(...hard.diffs), 'difficulty ranks the newspaper puzzle below the hard ones');
  assert.ok(hard.techs['Pokazivački par'] && hard.techs['Goli par'], 'advanced techniques used');

  // 1c. X-Wing and Y-Wing (positions from the Teško generator), explained step by step: Dalje walks the
  //     parts, each with its marks; the last one is the single; Odgovor puts the right digit.
  const WINGS = [['Pravokutnik', '060078000000600005800000040000900200320004180040010006400030000200107090030200010', '560478901004600805800000640000900204320004189040012006400030062200107090030200010'],
    ['Kliješta', '000500000080970002004000650900008000000000015030000207000002000046080700001040800', '000504378583976142004803659917258463000037915035091287000162534246385791351749826']];
  const wp = await browser.newPage();
  await wp.setViewport({ width: 390, height: 844 });
  await wp.goto('http://localhost:8768/');
  for (const [name, givens, known] of WINGS) {
    await wp.evaluate(gv => { const g = [...gv].map(Number); localStorage.sudokuTask = JSON.stringify({ givens: g, solution: solve(g)[0] }); localStorage.sudokuView = 'game'; }, givens);
    await wp.reload();
    await wp.evaluate(k => [...k].forEach((d, i) => { if (d !== '0' && !task.givens[i]) inputs[i].value = d; }), known);
    await wp.click('#hintBtn');
    if (name === 'Kliješta') assert.deepStrictEqual(await wp.evaluate(() => [inputs.some(x => x.classList.contains('focus')), inputs.every((x, i) => x.classList.contains('area') === (!x.value && candidates(knownGrid(), i).length === 2))]),
      [false, true], 'Y-Wing: first every cell with two digits, the three not given away');
    await wp.click('#hintBtn');
    const parts = [];
    for (;;) {
      parts.push(await wp.evaluate(() => [stepCount.textContent, hintLines.children.length, cands.querySelectorAll('.k, .x').length, explainBox.className]));
      if (await wp.evaluate(() => stepNext.hidden)) break;
      await wp.click('#stepNext');
    }
    await wp.click('#hintBtn');
    const done = await wp.evaluate(() => [hintState.h.tech.name, inputs[hintState.h.cell].value === String(task.solution[hintState.h.cell]), explainSteps.hidden, hintLines.children.length]);
    assert.deepStrictEqual(done, [name, true, true, 0], `${name}: answer`);
    assert.ok(parts.length >= 7 && parts.every(([c, , marks], k) => c === `${k + 1} od ${parts.length}` && marks > 0) && parts.some(([, lines]) => lines) &&
      parts.slice(0, 3).every(([, , , cls]) => /below/.test(cls)), `${name}: parts ${JSON.stringify(parts)}`);
  }
  await wp.close();
  console.log(`X-Wing, Y-Wing: explained in parts with Dalje, marks and lines, the bubble under the board; answer right`);

  // 1d. Tango: a fresh start is Igre. The dailies are three boards per date (Lagano, Srednje, Teško: one solution each,
  //     finished by Savjet's steps alone, with none / 1-3 / 4+ steps needing a whole line), solo; the strip shows
  //     Dinango's cards; three alike turn red; solved → the card (Igre, the next level, share), the tile and Povijest.
  //     Then Nova igra at a level with Savjet: a wrong cell first, then every step right to the end.
  await open(null);
  assert.strictEqual(await page.evaluate(() => view), 'games', 'start: Igre');
  assert.deepStrictEqual(await page.evaluate(() => [...Array(30)].map((_, d) => {
    const lv = d % 3, t = performance.now(), a = tMake(`tango#${lv}#2026-11-${d}`, lv), ms = performance.now() - t, g = a.giv.slice();
    let red = 0;
    for (let h; (h = tHint(g, a.signs)); ) { if (h.v !== a.sol[h.k]) return 'wrong step'; g[h.k] = h.v; red += h.rule === 'red'; }
    const [keep, lo, hi] = T_LV[lv];
    return [JSON.stringify(a) === JSON.stringify(tMake(`tango#${lv}#2026-11-${d}`, lv)), tSolve(a.giv, a.signs).length, g.join() === a.sol.join(), a.giv.filter(x => x >= 0).length >= keep, red >= lo && red <= hi, ms < 1500].join();
  }).filter(r => r !== 'true,1,true,true,true,true')), [], 'tango: same boards per date and level, one solution, Savjet finishes it, the level\'s line steps, fast');
  // Nit: one board per date; the path goes over all 36 cells, one step at a time; the knots and walls leave
  // it one way only (that very path), 7-12 knots, the first and last at the ends, made in well under a second.
  assert.deepStrictEqual(await page.evaluate(() => [...Array(20)].map((_, d) => {
    const t = performance.now(), a = nMake(`nit#2026-11-${d}`), ms = performance.now() - t, s = nSolve(a.knots, a.walls);
    return [JSON.stringify(a) === JSON.stringify(nMake(`nit#2026-11-${d}`)), new Set(a.path).size === 36 && a.path.every((k, i) => !i || nNear(a.path[i - 1]).includes(k)),
      s.length === 1 && s[0].join() === a.path.join(), a.knots.length >= 7 && a.knots.length <= 12 && a.knots[0] === a.path[0] && a.knots.at(-1) === a.path[35], ms < 500].join();
  }).filter(r => r !== 'true,true,true,true,true')), [], 'nit: same board per date, a full path, one solution, 7-12 knots, fast');
  console.log('nit: a board per date, the path over every cell, one way only');
  await page.click('#tileTango');
  assert.deepStrictEqual(await page.evaluate(() => [view, menuTitle.textContent, homeDays.children.length, cardGo.textContent, tileTango.ariaCurrent, scanBtn.hidden, menuDate.textContent.endsWith('Riješeno 0 od 13')]),
    ['games', 'Dinango', 3, 'Igraj lagano', 'true', true, true], 'tango: the strip shows its three cards, no sudoku tools');
  await page.click('#cardGo');
  await page.waitForFunction(() => view === 'tango');
  assert.deepStrictEqual(await page.evaluate(() => [view, tangoName.textContent, tHintBtn.hidden]), ['tango', 'Dinango · Lagano', true], 'tango daily: solo');
  const three = await page.evaluate(() => { const L = T_LINES.find(L => L.slice(0, 3).every(k => tg.giv[k] < 0)).slice(0, 3); L.forEach(k => tCells[k].click()); return L; });
  assert.strictEqual(await page.evaluate(k => tCells[k].classList.contains('bad'), three[2]), false, 'tango: the cell just tapped is not red yet');
  await page.waitForFunction(L => L.every(k => tCells[k].classList.contains('bad')), { timeout: 3000 }, three);   // after T_WAIT: three alike are red
  await page.click('#tClearBtn');
  await page.evaluate(() => tg.sol.forEach((v, k) => { if (tg.giv[k] < 0) { tCells[k].click(); if (v) tCells[k].click(); } }));
  await page.waitForFunction(() => solved.open);   // after the wave
  assert.deepStrictEqual(await page.evaluate(() => [solved.open, /^Lagano · \d+:\d\d · 1 dan zaredom$/.test(solvedText.textContent), solvedMenu.textContent, solvedLevel.textContent, solvedShare.textContent, lbHead.textContent]),
    [true, true, 'Igre', 'Srednje', 'Podijeli rezultat', 'Upiši se na današnju ljestvicu'], 'tango solved: the card, on to Srednje');
  await page.click('#solvedMenu');
  assert.deepStrictEqual(await page.evaluate(() => [view, menuTitle.textContent, tileTango.ariaLabel, tileTango.querySelectorAll('.bars .on').length]), ['games', 'Dinango', 'Dinango, riješeno 1 od 3', 1], 'tango: ‹ Igre is its cards, the strip says one of three');
  await page.click('#tabPast');
  assert.strictEqual(await page.$$eval('#tangoPast li', x => x.length), 1, 'tango: in Povijest');
  await page.click('#tabGames');
  await page.click('#tileTango');
  assert.deepStrictEqual(await page.evaluate(() => [cardLvl, cardGo.textContent, !!homeDays.firstChild.querySelector('.sol')]), [1, 'Igraj srednje', true], 'tango cards: Lagano solved with its Rješenje, Srednje next');
  await page.click('#newBtn');
  await page.evaluate(() => newLevels.children[1].click());
  assert.deepStrictEqual(await page.evaluate(() => [tangoName.textContent, tHintBtn.hidden, tg.lv]), ['Nova igra · Srednje', false, 1], 'tango game: at Srednje, with Savjet');
  await page.evaluate(() => { const k = tg.values.findIndex(v => v < 0); tCells[k].click(); if (tg.sol[k] === 0) tCells[k].click(); });
  await page.click('#tHintBtn');
  assert.strictEqual(await page.evaluate(() => tTip.title), 'Nešto ne štima', 'tango Savjet: a wrong cell first');
  await page.reload();
  assert.deepStrictEqual(await page.evaluate(() => [view, tangoName.textContent]), ['tango', 'Nova igra · Srednje'], 'tango: a reload goes on');
  assert.strictEqual(await page.evaluate(() => {
    for (let i = 0; i < 40 && !tg.solvedAt; i++) { tHintBtn.click(); if (tTip.v >= 0 && tTip.v !== tg.sol[tTip.k]) return 'wrong step'; tTipDo.click(); }
    return [!!tg.solvedAt, tb.classList.contains('won')].join();
  }), 'true,true', 'tango game: Savjet to the end, the wave');
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [solvedNext.hidden, solvedShare.hidden, getComputedStyle(solvedDino).display !== 'none', solvedFor.textContent, getComputedStyle(document.querySelector('#solved .tick')).display]),
    [false, true, true, '♥ za U', 'none'], 'tango game: then the card, the little dino and U\'s line, Nova igra');
  await page.click('#solvedMenu');
  console.log('tango: Igre first, three boards per date (unique, Savjet finishes them, line steps by level), its cards, solo daily, red rules, card → next level, strip, Povijest, game at a level with Savjet');

  // 1d2. Nit: the tile opens today's board, the thread starts on 1. A drag (the mouse as a finger, cells skipped
  //      by a fast move walked one by one) draws it; a knot out of turn stops it; a tap on it takes it back, a drag
  //      only within the piece since the last knot; Poništi undoes a drag; the whole path solves it → the knots pop, the card, the tile says ✓.
  await page.click('#tabGames');
  await page.click('#tileNit');
  await page.click('#cardGo');
  await page.waitForFunction(() => view === 'nit');
  assert.deepStrictEqual(await page.evaluate(() => [view, nitName.textContent, ng.date === dayKey(), ng.line.length]), ['nit', 'Nit · dnevni', true, 1], 'nit: the daily on 1');
  const nCell = k => page.evaluate(k => { const r = nb.getBoundingClientRect(), u = r.width / 380; return [r.left + (40 + k % 6 * 60) * u, r.top + (40 + (k / 6 | 0) * 60) * u]; }, k);
  const nDrag = async (cells, steps = 3) => {
    let [x, y] = await nCell(cells[0]);
    await page.mouse.move(x, y); await page.mouse.down();
    for (const k of cells.slice(1)) { [x, y] = await nCell(k); await page.mouse.move(x, y, { steps }); }
    await page.mouse.up();
  };
  const nPath = await page.evaluate(() => ng.path), nLine = () => page.evaluate(() => ng.line.join());
  await nDrag([nPath[0], nPath[5]], 1);   // one jump: walked cell by cell where the way is free
  const jumped = await page.evaluate(() => ng.line.length);
  await nDrag([nPath[0]]);   // back to 1
  await nDrag(nPath.slice(0, 12));
  assert.strictEqual(await nLine(), nPath.slice(0, 12).join(), 'nit: the drag draws the thread');
  const outOfTurn = await page.evaluate(() => { const k = ng.knots.at(-1); return nNear(ng.line.at(-1)).includes(k) ? null : (nTo(k), ng.line.at(-1) === k); });
  assert.notStrictEqual(outOfTurn, true, 'nit: the last knot out of turn stops the thread');
  await nDrag([nPath[9]]);
  assert.strictEqual(await nLine(), nPath.slice(0, 10).join(), 'nit: a tap on the thread takes it back');
  // A drag can't cross a piece between two knots, only the piece since the last one; a tap or Backspace can.
  assert.deepStrictEqual(await page.evaluate(() => {
    const was = ng.line, at = ng.knots.map(k => ng.path.indexOf(k)), p2 = at.find((p, i) => i && at[i + 1] > p + 2);   // a knot with room after it (30. 12. the 3 is right by the 2)
    ng.line = ng.path.slice(0, p2 + 3);
    const r = [nTo(ng.path[p2 - 1]), ng.line.length - p2, nTo(ng.path[p2 + 1]), ng.line.length - p2];
    ng.line = ng.path.slice(0, p2 + 3);
    r.push(nTo(ng.path[p2 - 1], true), ng.line.length - p2);
    ng.line = ng.path.slice(0, p2 + 3);
    r.push(nTo(ng.path[p2]), nTo(ng.path[p2 - 1]), ng.line.length - p2);   // back to that knot, on into the piece before
    ng.line = was;
    return r;
  }), [false, 3, true, 2, true, 0, true, true, 0], 'nit: a fixed piece stops a drag, a tap goes back, back on a knot opens the piece before');
  await page.click('#nUndoBtn');
  assert.strictEqual(await nLine(), nPath.slice(0, 12).join(), 'nit: Poništi undoes the last drag');
  await nDrag(nPath.slice(11));
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [!!ng.solvedAt, nb.classList.contains('won'), /^Riješeno za \d+:\d\d · 1 dan zaredom$/.test(solvedText.textContent), solvedMenu.textContent, solvedNext.hidden, ntools.hidden,
    solvedShare.hidden, solvedShare.textContent, lboard.hidden, lbHead.textContent, lbNow.level, shareMsg.text.split('\n')[0].startsWith('Nit · ')]),
    [true, true, true, 'Igre', true, true, false, 'Podijeli', false, 'Upiši se na današnju ljestvicu', 4, true], 'nit solved: knots pop, the card with Ljestvica (level 4) and Podijeli');
  await page.click('#solvedMenu');
  assert.deepStrictEqual(await page.evaluate(() => [view, tileNit.classList.contains('full'), /^Dalje: /.test(cardGo.textContent)]), ['games', true, true], 'nit: the strip says solved, on to the next game');
  await page.click('#tabPast');
  assert.deepStrictEqual(await page.evaluate(() => [nitPast.children.length, nitPastTitle.hidden, tangoPast.children.length]), [1, false, 1], 'nit: in Povijest, beside Dinango');
  await page.click('#tabGames');
  // Savjet (a game only): the next cell, Stavi draws it; a thread off the solution → back to its last right cell; to the end.
  // (nTip is the open tip; the box is $('nTip'))
  assert.strictEqual(await page.evaluate(() => { openNit(); return nHintBtn.hidden; }), true, 'nit daily: no Savjet');
  await page.click('#nitNew');
  assert.deepStrictEqual(await page.evaluate(() => {
    nHintBtn.click();
    const r = [nitName.textContent, nTip.title, nTip.k === ng.path[1], !!nb.querySelector('.nring'), $('nTip').hidden];
    nTipDo.click();
    return [...r, ng.line.join() === ng.path.slice(0, 2).join(), $('nTip').hidden];
  }), ['Nit · Nova igra', 'Sljedeći korak', true, true, false, true, true], 'nit Savjet: the next cell, Stavi');
  assert.strictEqual(await page.evaluate(() => {
    for (let i = 1; i < 30; i++) for (const j of nNear(ng.path[i])) {
      ng.line = ng.path.slice(0, i + 1);
      if (j === ng.path[i + 1] || ng.line.includes(j) || !nTo(j)) continue;
      nChanged(); nHintBtn.click();
      const r = [nTip.title, nTip.k === ng.path[i]];
      nTipDo.click();
      return [...r, ng.line.join() === ng.path.slice(0, i + 1).join()].join();
    }
    return 'no wrong step found';
  }), 'Nit je skrenula,true,true', 'nit Savjet: off the solution → Vrati');
  assert.strictEqual(await page.evaluate(() => { for (let i = 0; i < 40 && !ng.solvedAt; i++) { nHintBtn.click(); nTipDo.click(); } return !!ng.solvedAt; }), true, 'nit Savjet: to the end');
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [solvedNext.hidden, solvedShare.hidden, lboard.hidden]), [false, true, true], 'nit game: the card without a board, Nova igra');
  await page.click('#solvedMenu');
  console.log(`nit: the tile opens the daily, drag (a jump walked: ${jumped} cells), knots in turn, back, Poništi, solved → card (Ljestvica, Podijeli), tile, Povijest, Savjet in a game`);

  // 1d3. Minolovac: one board per date and level, its mines off the start and around it. The tile opens today's
  //      first daily (Lagano, 9 × 12, 16 mines) opened at the start. Mouse: right flags (again unflags), left opens; a number with its
  //      flags opens the rest around it. Finger: a tap opens, held 400 ms flags. A mine: +30 s, shown, the game goes
  //      on. A reload goes on; every safe cell open → the card (level 11, the fine in its line), on to Srednje (laid on its
  //      side on a wide screen), the tile, Povijest; Nova igra.
  assert.deepStrictEqual(await page.evaluate(() => [0, 1, 2].flatMap(lv => [...Array(10)].map((_, d) => {
    const a = mMake('mino#2026-11-' + d, lv), [, w, h, n] = M_LV[lv], g = mNew(a);
    return [JSON.stringify(a) === JSON.stringify(mMake('mino#2026-11-' + d, lv)), a.w === w && a.h === h && new Set(a.mines).size === n,
      [a.start, ...mNear(a.start, w, h)].every(k => !a.mines.includes(k)), g.open.length >= 9 && !g.hits.length].join();
  })).filter(r => r !== 'true,true,true,true')), [], 'mino: same board per date, its size and mines, none at the start, an opening');
  await page.click('#tileMino');
  await page.click('#cardGo');
  await page.waitForFunction(() => view === 'mino');
  assert.deepStrictEqual(await page.evaluate(() => [view, minoName.textContent, mg.date === dayKey(), mg.w, mg.h, mg.mines.length, mg.open.includes(mg.start), mb.children.length, minoLeft.textContent]),
    ['mino', 'Minolovac · Lagano', true, 9, 12, 16, true, 108, '16'], 'mino: the daily, opened at the start');
  const mAtCell = k => page.evaluate(k => { const r = mb.children[k].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, k);
  const mClick = async (k, button = 'left') => { const [x, y] = await mAtCell(k); await page.mouse.click(x, y, { button }); };
  const [mSafe, mMine] = await page.evaluate(() => { const edge = k => !mg.open.includes(k) && mNear(k, mg.w, mg.h).some(j => mg.open.includes(j));
    return [[...Array(mg.w * mg.h).keys()].find(k => edge(k) && !mg.mines.includes(k)), mg.mines.find(edge)]; });
  await mClick(mMine, 'right');
  assert.deepStrictEqual(await page.evaluate(k => [mg.flag.includes(k), !!mb.children[k].querySelector('svg'), minoLeft.textContent], mMine), [true, true, '15'], 'mino: right click flags');
  await mClick(mMine, 'right');
  assert.strictEqual(await page.evaluate(k => mg.flag.includes(k), mMine), false, 'mino: right click again unflags');
  await mClick(mSafe);
  assert.strictEqual(await page.evaluate(k => mg.open.includes(k) && mb.children[k].classList.contains('o'), mSafe), true, 'mino: left click opens');
  // a number: its mines flagged (by hand), a click on it opens the rest around it
  const chord = await page.evaluate(() => {
    const k = mg.open.find(k => mCount(mg, k) && mNear(k, mg.w, mg.h).some(j => !mg.open.includes(j) && !mg.mines.includes(j)));
    mNear(k, mg.w, mg.h).filter(j => mg.mines.includes(j) && !mg.flag.includes(j)).forEach(j => mFlag(mg, j));
    return k;
  });
  await mClick(chord);
  assert.strictEqual(await page.evaluate(k => mNear(k, mg.w, mg.h).every(j => mg.mines.includes(j) ? mg.flag.includes(j) : mg.open.includes(j)), chord), true, 'mino: a number with its flags opens the rest');
  // a finger: a tap opens, held flags (the ring while held)
  const touch = (k, type) => page.evaluate((k, type) => { const r = mb.children[k].getBoundingClientRect();
    mb.children[k].dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: true, clientX: r.left + 5, clientY: r.top + 5 })); }, k, type);
  const [tSafe, tMine] = await page.evaluate(() => { const shut = k => !mg.open.includes(k) && !mg.flag.includes(k);
    return [[...Array(mg.w * mg.h).keys()].find(k => shut(k) && !mg.mines.includes(k)), mg.mines.find(shut)]; });
  await touch(tMine, 'pointerdown');
  assert.strictEqual(await page.evaluate(k => mb.children[k].classList.contains('hold'), tMine), true, 'mino: a held finger fills the ring');
  await new Promise(r => setTimeout(r, 500));
  await touch(tMine, 'pointerup');
  assert.deepStrictEqual(await page.evaluate(k => [mg.flag.includes(k), mg.hits.length], tMine), [true, 0], 'mino: held 400 ms flags (and the release opens nothing)');
  await touch(tSafe, 'pointerdown'); await touch(tSafe, 'pointerup');
  assert.strictEqual(await page.evaluate(k => mg.open.includes(k), tSafe), true, 'mino: a tap opens');
  // a mine: +30 s, shown red, the clock flashes, the game goes on
  const [boom, tBefore] = await page.evaluate(() => [mg.mines.find(k => !mg.flag.includes(k)), mg.elapsed]);
  await mClick(boom);
  assert.deepStrictEqual(await page.evaluate(([k, t]) => [mg.hits.includes(k), mg.elapsed - t >= 30000, mb.children[k].classList.contains('x'), minoTimer.classList.contains('hit'), !mg.solvedAt], [boom, tBefore]),
    [true, true, true, true, true], 'mino: a mine is +30 s, red, and the game goes on');
  const opened = await page.evaluate(() => mg.open.length);
  await page.reload();
  assert.deepStrictEqual(await page.evaluate(() => [view, minoName.textContent, mg.open.length, mg.hits.length]), ['mino', 'Minolovac · Lagano', opened, 1], 'mino: a reload goes on');
  await page.evaluate(() => [...Array(mg.w * mg.h).keys()].filter(k => !mg.mines.includes(k)).forEach(k => mAct(k, false)));
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [!!mg.solvedAt, /^Lagano · \d+:\d\d \(1 mina, \+0:30\) · 1 dan zaredom$/.test(solvedText.textContent), solvedMenu.textContent, solvedNext.hidden,
    solvedShare.hidden, lboard.hidden, lbNow.level, lbNow.ms === mg.elapsed, shareMsg.text.split('\n')[0].startsWith('Minolovac Lagano · '), mb.querySelectorAll('.u svg').length, minoLeft.textContent, minoNew.hidden,
    solvedLevel.hidden, solvedLevel.textContent, solvedShare.className]),
    [true, true, 'Igre', true, false, false, 11, true, true, 15, '0', false, false, 'Srednje', 'quiet'], 'mino solved: the card with the fine, Ljestvica (level 11), on to Srednje; the mines flagged; Nova igra under the board');
  await page.click('#solvedLevel');
  assert.deepStrictEqual(await page.evaluate(() => [view, minoName.textContent, mg.date === dayKey(), mg.lv, mg.w, mg.h, mg.mines.length, mb.style.getPropertyValue('--w')]),
    ['mino', 'Minolovac · Srednje', true, 1, 10, 15, 28, '10'], 'mino: on to today\'s Srednje');
  // a wide screen: drawn on its side (15 across); a click opens the board's own cell
  await page.setViewport({ width: 1280, height: 800 });
  await page.waitForFunction(() => mb.style.getPropertyValue('--w') === '15');
  const lay = await page.evaluate(() => { const k = [...Array(mg.w * mg.h).keys()].find(k => !mg.open.includes(k) && !mg.mines.includes(k) && k % mg.w !== (k / mg.w | 0));
    return [k, (k % mg.w) * mg.h + (k / mg.w | 0)]; });
  await mClick(lay[1]);
  assert.deepStrictEqual(await page.evaluate(([k, d]) => [mg.open.includes(k), mb.children[d].classList.contains('o'), mb.children.length], lay), [true, true, 150], 'mino: laid on its side, a click opens its cell');
  await page.setViewport({ width: 800, height: 600 });
  await page.waitForFunction(() => mb.style.getPropertyValue('--w') === '10');
  await page.evaluate(() => go('games'));
  assert.deepStrictEqual(await page.evaluate(() => [tileMino.ariaLabel, tileMino.classList.contains('full')]), ['Minolovac, riješeno 1 od 3', false], 'mino: the strip says 1 of 3');
  await page.click('#tabPast');
  assert.deepStrictEqual(await page.evaluate(() => [minoPast.children.length, minoPastTitle.hidden, minoPast.querySelector('small').textContent.startsWith('Lagano · ')]), [1, false, true], 'mino: in Povijest');
  await page.click('#tabGames');
  await page.evaluate(() => minoGame(2));
  assert.deepStrictEqual(await page.evaluate(() => [minoName.textContent, mg.w, mg.h, mg.mines.length, !mg.date, minoNew.hidden]), ['Minolovac · Teško', 10, 18, 40, true, true], 'mino: Nova igra, Teško');
  await page.evaluate(() => [...Array(mg.w * mg.h).keys()].filter(k => !mg.mines.includes(k)).forEach(k => mAct(k, false)));
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [solvedText.textContent.startsWith('Vrijeme: '), solvedNext.hidden, solvedShare.hidden, lboard.hidden]), [true, false, true, true], 'mino game: the card without a board, Nova igra');
  await page.click('#solvedNext');
  assert.deepStrictEqual(await page.evaluate(() => [view, minoName.textContent, !mg.solvedAt]), ['mino', 'Minolovac · Teško', true], 'mino: Nova igra again at the same level');
  await page.evaluate(() => go('games'));
  console.log('minolovac: a board per date and level, the tile opens the daily, right click / held finger flags, chord, a mine +30 s, reload, solved → card (level 11) → Srednje, laid on its side, tile, Povijest, Nova igra');

  // 1d4. Pasijans: a deal per seed (52 different cards, 1–7 in the columns, 24 in the stock); the rules; the solver
  //      picks each day's deal (one it solves) fast; stuck spotted; the board's number (cards first, then time).
  //      The tile opens today's: no undo, a tap on the stock turns a card, a tap sends a card to its place, a drag
  //      drops it on a column; Završi ends it (cards counted); a reload goes on. Nova igra: undo, Savjet, the rest
  //      going up by itself, the card.
  assert.deepStrictEqual(await page.evaluate(() => {
    const C = n => P_RANK.indexOf(n.slice(0, -1)) + 13 * 'SHDC'.indexOf(n.slice(-1)), out = [];
    const a = pDeal('pas#x'), b = pDeal('pas#x'), all = [...a.cols.flat(), ...a.stock];
    out.push(JSON.stringify(a) === JSON.stringify(b), new Set(all).size === 52, a.cols.map(c => c.length).join(''), a.stock.length);
    out.push(pFits(C('9D'), [C('10S')]), pFits(C('9H'), [C('10D')]), pFits(C('9S'), [C('JD')]), pFits(C('KH'), []), pFits(C('QH'), []));
    const g = { cols: [[C('5C'), C('KS')], [C('QH')], [], [], [], [], []], down: [1, 0, 0, 0, 0, 0, 0], found: [0, 0, 0, 0], stock: [], waste: [C('AS')] };
    out.push(pDo(g, { f: 'w', t: 'f' }), g.found[0], pDo(g, { f: 1, j: 0, t: 0 }), g.cols[0].length, pDo(g, { f: 0, j: 1, t: 2 }), g.down[0], g.cols[0].join() === String(C('5C')), pDo(g, { f: 2, j: 0, t: 3 }));
    const t0 = performance.now(), days = [...Array(10)].map((_, d) => pDaily('2026-12-' + (d + 1)));
    out.push(days.every(d => Array.isArray(pSolve(d, 5000))), performance.now() - t0 < 5000, JSON.stringify(pDaily('2026-12-3')) === JSON.stringify(days[2]));
    const stuck = { cols: [[0, 1, 2, C('QD')], [3, 4, 5, 6, C('10H')], [], [7, 8, C('9D')], [9, 10, 11, C('QH')], [], [12, 13, C('10D')]], down: [3, 4, 0, 2, 3, 0, 2], found: [9, 8, 7, 7], stock: [C('JD')], waste: [C('JH')] };
    out.push(pStuck(stuck), pStuck(pDeal('pas#x')), pScore(52, 600000) < pScore(51, 60000), pScoreText(pScore(52, 221000)), pScoreText(pScore(31, 252000)));
    return out;
  }), [true, true, '1234567', 24, true, false, false, true, false, true, 1, true, 3, true, 0, true, true, true, true, true, true, false, true, '3:41', '31/52 · 4:12'],
    'pas: the deal, the rules, the daily solved and the same each time, stuck, the board number');
  await page.click('#tilePas');
  await page.click('#cardGo');
  await page.waitForFunction(() => view === 'pas');
  assert.deepStrictEqual(await page.evaluate(() => [view, pasName.textContent, pg.date === dayKey(), pasEnd.hidden, pasUndo.hidden, pasHint.hidden, pasNew.hidden, pt.querySelectorAll('.pc').length, pasCards.firstChild.textContent]),
    ['pas', 'Pasijans · dnevni', true, false, true, true, true, 29, '0'], 'pas: the daily: Završi only, 28 cards and the stock');
  const pAt = sel => page.evaluate(sel => { const r = pt.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + 12]; }, sel);
  await page.mouse.click(...await pAt('[data-at="s"]'));
  assert.deepStrictEqual(await page.evaluate(() => [pg.waste.length, pg.stock.length, !!pt.querySelector('[data-at="w"]')]), [1, 23, true], 'pas: a tap on the stock turns a card');
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  assert.strictEqual(await page.evaluate(() => pg.waste.length), 1, 'pas: no undo on the daily');
  // a column's card onto another (set up: 9♦ under 10♠ there), by a tap, then one dragged back
  const C = n => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(n.slice(0, -1)) + 13 * 'SHDC'.indexOf(n.slice(-1));
  // swapped in, not copied: the day's deal may already show one of them (24. 11.: a 9♦ face up in column 5 took the tap)
  await page.evaluate(put => { put.forEach((card, k) => { const old = pg.cols[k][k];
    for (const pile of [...pg.cols, pg.waste, pg.stock]) { const i = pile.indexOf(card); if (i >= 0) pile[i] = old; }
    pg.cols[k][k] = card; }); pg.down[0] = 0; drawPas(); document.getAnimations().forEach(a => a.finish()); }, [C('9D'), C('10S'), C('10C')]);   // a swapped card slides (FLIP): tap where it lands
  await page.mouse.click(...await pAt('[data-at="c0.0"]'));
  assert.deepStrictEqual(await page.evaluate(() => [pg.cols[0].length, pg.cols[1].length]), [0, 3], 'pas: a tap sends the card to a column it fits');
  await new Promise(r => setTimeout(r, 300));   // the slide (FLIP) over
  const [fx, fy] = await pAt('[data-at="c1.2"]'), [tx, ty] = await pAt('[data-at="c2.2"]');
  await page.mouse.move(fx, fy); await page.mouse.down(); await page.mouse.move((fx + tx) / 2, fy + 20, { steps: 4 }); await page.mouse.move(tx, ty + 30, { steps: 4 }); await page.mouse.up();
  assert.deepStrictEqual(await page.evaluate(() => [pg.cols[1].length, pg.cols[2].length]), [2, 4], 'pas: a drag drops the card on the column under it');
  const pMoves0 = await page.evaluate(() => pg.moves);
  await page.reload();
  assert.deepStrictEqual(await page.evaluate(() => [view, pasName.textContent, pg.moves]), ['pas', 'Pasijans · dnevni', pMoves0], 'pas: a reload goes on');
  await page.click('#pasEnd');
  await page.click('#msgAct');
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [!!pg.endedAt, solvedTitle.textContent, solved.classList.contains('stuck'), /^0 od 52 na temelju · \d+:\d\d · 1 dan zaredom$/.test(solvedText.textContent),
    lbNow.level, lbNow.ms >= 52 * P_HOUR, solvedShare.hidden, solvedNext.hidden, shareMsg.text.split('\n')[1].startsWith('0/52 · ')]),
    [true, 'Kraj igre', true, true, 6, true, false, true, true], 'pas: Završi ends the daily: the cards up, then the time (level 6)');
  await page.click('#solvedMenu');
  assert.deepStrictEqual(await page.evaluate(() => [view, solvedTitle.textContent, tilePas.classList.contains('full'), homeDays.querySelector('.stamp small').textContent, homeDays.querySelector('.sol')]), ['games', 'Riješeno!', true, '0/52', null], 'pas: the strip, the cards laid on the stamp; the card titled as before for the others');
  await page.click('#tabPast');
  assert.deepStrictEqual(await page.evaluate(() => [pasPast.children.length, pasPastTitle.hidden, /^0 od 52 · \d+:\d\d ✓$/.test(pasPast.querySelector('b').textContent)]), [1, false, true], 'pas: in Povijest');
  await page.click('#tabGames');
  // Nova igra: undo, Savjet (something outlined), then a game all face up: the cards go up by themselves → the card
  await page.evaluate(() => pasGame(true));
  assert.deepStrictEqual(await page.evaluate(() => [view, pasName.textContent, !pg.date, pasUndo.hidden, pasUndo.disabled, pasHint.hidden, pasNew.hidden, pasEnd.hidden]),
    ['pas', 'Pasijans', true, false, true, false, false, true], 'pas: Nova igra with Poništi, Savjet, Nova igra');
  await page.mouse.click(...await pAt('[data-at="s"]'));
  await page.click('#pasUndo');
  assert.deepStrictEqual(await page.evaluate(() => [pg.waste.length, pg.stock.length, pasUndo.disabled]), [0, 24, true], 'pas: Poništi takes the turn back');
  await page.evaluate(() => { pg = { ...pFresh(pDaily('2026-12-3')), hist: [] }; drawPas(); });
  await page.click('#pasHint');
  assert.strictEqual(await page.evaluate(() => pt.querySelectorAll('.hint').length), 1, 'pas: Savjet outlines a card');
  await page.evaluate(([ks, kh]) => {   // one king on the waste, one in a column, the rest up: a move to go
    pg = { cols: [[ks], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], found: [12, 12, 13, 13], stock: [], waste: [kh], moves: 0, elapsed: 61000, endedAt: null, hist: [] };
    drawPas();
  }, [C('KS'), C('KH')]);
  await new Promise(r => setTimeout(r, 300));
  await page.mouse.click(...await pAt('[data-at="w"]'));
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [pCards(pg), solvedTitle.textContent, solved.classList.contains('stuck'), /^Riješeno za 1:0\d · 2 poteza$/.test(solvedText.textContent), solvedNext.hidden, solvedShare.hidden, lboard.hidden]),
    [52, 'Riješeno!', false, true, false, true, true], 'pas: all face up → the rest goes up by itself, the card (no board)');
  await page.click('#solvedNext');
  assert.deepStrictEqual(await page.evaluate(() => [view, !pg.endedAt, pCards(pg)]), ['pas', true, 0], 'pas: Nova igra again');
  await page.evaluate(() => go('games'));
  console.log('pasijans: deal, rules, daily solver, stuck, board number, tile, stock, no undo, tap, drag, reload, Završi (level 6), tile, Povijest, Nova igra: undo, Savjet, auto-complete');

  // 1d5. Mahjong (logic only): three layouts with whole sets; the free rule on the turtle's half steps; every
  //      deal (365 dailies, 100 of each other layout) solved by its own path, the same per seed; Promiješaj
  //      half way solvable again, null on two stacked tiles; Savjet a free pair that matches.
  assert.deepStrictEqual(await page.evaluate(() => {
    const out = [], same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const play = (L, face, live, path) => path.every(([i, j]) => mjFree(L, live, i) && mjFree(L, live, j) && mjGrp(face[i]) === mjGrp(face[j]) && !(live[i] = live[j] = false)) && live.every(x => !x);
    for (const k of ['daily', 'quick', 'turtle']) out.push(MJ[k].pos.length, new Set(MJ[k].pos.map(String)).size === MJ_SET[k].length);
    const T = MJ.turtle, at = (x, y, z) => T.pos.findIndex(p => p.join() === [x, y, z].join()), all = T.pos.map(() => true), fr = (i, l = all) => mjFree(T, l, i);
    const noHead = [...all]; noHead[at(0, 7, 0)] = false;
    out.push(fr(at(0, 7, 0)), fr(at(2, 6, 0)), fr(at(2, 6, 0), noHead), fr(at(13, 7, 4)), fr(at(12, 6, 3)), mjWhy(T, all, at(12, 6, 3)).join() === String(at(13, 7, 4)),
      fr(at(28, 7, 0)), fr(at(26, 7, 0)), fr(at(24, 6, 0)), mjGrp('f0') === mjGrp('f3'), mjGrp('f0') === mjGrp('s0'));
    const t0 = performance.now(), days = [...Array(365)].map((_, d) => mjMake('daily', 'mj#' + d));
    out.push(days.every(g => g && same(g.face, MJ_SET.daily) && play(MJ.daily, g.face, g.face.map(() => true), g.path)), performance.now() - t0 < 3000,
      JSON.stringify(mjMake('daily', 'mj#2026-11-18')) === JSON.stringify(mjMake('daily', 'mj#2026-11-18')), JSON.stringify(days[0].face) !== JSON.stringify(days[1].face));
    for (const k of ['quick', 'turtle']) out.push([...Array(100)].every((_, s) => { const g = mjMake(k, 'x' + s); return g && same(g.face, MJ_SET[k]) && play(MJ[k], g.face, g.face.map(() => true), g.path); }));
    const L = MJ.daily, g = days[5], live = g.face.map(() => true);
    out.push(mjHint(L, g.face, live, g.path).join() === g.path[0].join(), mjPairs(L, g.face, live).length > 0);
    g.path.slice(0, 36).forEach(([i, j]) => live[i] = live[j] = false);
    const m = mjShuffle(L, g.face, live, 'mj#5#mix#1'), keep = g.face.filter((_, i) => !live[i]);
    out.push(!!m && same(m.face.filter((_, i) => live[i]), g.face.filter((_, i) => live[i])) && same(m.face.filter((_, i) => !live[i]), keep)
      && play(L, m.face, [...live], m.path));
    const two = L.pos.map(p => p.join() === '2,2,0' || p.join() === '2,2,1'), f2 = L.pos.map(() => 'd1');
    out.push(mjShuffle(L, f2, two, 'x'), mjPairs(L, f2, two).length);
    const r = rng(7), l2 = g.face.map(() => true);
    for (let k = 0; k < 10; k++) { const p = mjPairs(L, g.face, l2); if (!p.length) break; const [i, j] = p[r() * p.length | 0]; l2[i] = l2[j] = false; }
    const h = mjHint(L, g.face, l2, g.path);
    out.push(!mjPairs(L, g.face, l2).length || (mjFree(L, l2, h[0]) && mjFree(L, l2, h[1]) && mjGrp(g.face[h[0]]) === mjGrp(g.face[h[1]])));
    return out;
  }), [144, true, 72, true, 144, true, true, false, true, true, false, true, true, false, false, true, false,
    true, true, true, true, true, true, true, true, true, null, 0, true],
    'mahjong: layouts, the free rule, every deal solvable and the same per seed, Promiješaj, Savjet');
  console.log('mahjong: layouts 144/72/144, free rule (turtle head, tail, top), 365 dailies + 200 deals solvable, same per seed, Promiješaj (and null when stacked), Savjet');

  // 1d6. Mahjong on screen: the tile opens today's daily (144 tiles, the fines on the buttons); a blocked tap: red,
  //      yellow neighbours, why; a pair taps off; Poništi +10 s, Savjet +30 s (two outlined), Promiješaj +60 s (the same
  //      tiles, the same spots); a reload goes on; solved → card (level 7, the help shown), tile, Povijest. Nova igra:
  //      Brzi (72) free of fines; Kornjača small on this screen: Povećaj makes it 44 wide.
  await page.click('#tileMj');
  await page.click('#cardGo');
  await page.waitForFunction(() => view === 'mj');
  assert.deepStrictEqual(await page.evaluate(() => [view, mjName.textContent, jg.date === dayKey(), mjNew.hidden, mjb.querySelectorAll('.mt').length, mjLeft.textContent, mjUndo.disabled, mjUndo.lastChild.textContent, mjMix.lastChild.textContent]),
    ['mj', 'Mahjong · dnevni', true, true, 144, '0/72', true, '+10 s', '+60 s'], 'mj: the tile opens the daily');
  const jAt = i => page.evaluate(i => { const r = mjEls[i].querySelector('.f').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, i);
  const jBlk = await page.evaluate(() => jg.live.findIndex((x, k) => x && !mjFree(MJ.daily, jg.live, k) && !MJ.daily.up[k].some(j => jg.live[j])));
  await page.mouse.click(...await jAt(jBlk));
  assert.deepStrictEqual(await page.evaluate(i => [mjEls[i].classList.contains('why'), mjb.querySelectorAll('.by').length, /Zatvorena lijevo i desno/.test(mjLine.textContent), jSel], jBlk),
    [true, 2, true, -1], 'mj: a blocked tile: red, its two neighbours yellow, why');
  const [ja, jb] = await page.evaluate(() => jg.path[0]);
  await page.mouse.click(...await jAt(ja));
  assert.strictEqual(await page.evaluate(() => jSel), ja, 'mj: a free tile picked');
  await page.mouse.click(...await jAt(jb));
  assert.deepStrictEqual(await page.evaluate(([a, b]) => [jg.live[a], jg.live[b], jg.hist.length, mjEls[a].classList.contains('gone'), mjLeft.firstChild.textContent, jSel], [ja, jb]),
    [0, 0, 1, true, '1', -1], 'mj: a pair taps off');
  const jFace = await page.evaluate(() => JSON.stringify([...jg.face].sort()));
  await page.click('#mjUndo');
  assert.deepStrictEqual(await page.evaluate(([a, b]) => [jg.live[a], jg.live[b], jg.help, jg.elapsed >= 10000, mjTimer.dataset.fine, mjUndo.disabled], [ja, jb]), [1, 1, 10000, true, '+10 s', true], 'mj: Poništi +10 s');
  await page.click('#mjHint');
  assert.deepStrictEqual(await page.evaluate(() => [mjb.querySelectorAll('.hint').length, jg.help]), [2, 40000], 'mj: Savjet outlines a pair, +30 s');
  await page.click('#mjMix');
  assert.deepStrictEqual(await page.evaluate(f => [jg.help, jg.mix, JSON.stringify([...jg.face].sort()) === f, jg.live.every(Boolean)], jFace), [100000, 1, true, true], 'mj: Promiješaj +60 s, the same tiles');
  await page.reload();
  assert.deepStrictEqual(await page.evaluate(() => [view, mjName.textContent, jg.help, mjb.querySelectorAll('.mt').length]), ['mj', 'Mahjong · dnevni', 100000, 144], 'mj: a reload goes on');
  await page.evaluate(() => { jg.path.slice(0, 71).forEach(([i, j]) => jg.live[i] = jg.live[j] = 0); mjMark(); });
  const [jy, jz] = await page.evaluate(() => jg.path[71]);
  await page.mouse.click(...await jAt(jy));
  await page.mouse.click(...await jAt(jz));
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [!!jg.solvedAt, lbNow.level, lbNow.ms === jg.elapsed, /^Riješeno za \d+:\d\d \(pomoć \+1:40\) · 1 dan zaredom$/.test(solvedText.textContent), solvedShare.hidden, solvedNext.hidden, shareMsg.text.startsWith('Mahjong · ')]),
    [true, 7, true, true, false, true, true], 'mj: solved → the card (level 7, the help shown)');
  await page.click('#solvedMenu');
  assert.deepStrictEqual(await page.evaluate(() => [view, tileMj.classList.contains('full')]), ['games', true], 'mj: the strip');
  await page.click('#tabPast');
  assert.deepStrictEqual(await page.evaluate(() => [mjPast.children.length, mjPastTitle.hidden, /^Riješeno za \d+:\d\d ✓$/.test(mjPast.querySelector('b').textContent)]), [1, false, true], 'mj: in Povijest');
  await page.click('#tabGames');
  await page.evaluate(() => mjGame('quick', true));
  assert.deepStrictEqual(await page.evaluate(() => [view, mjName.textContent, !jg.date, mjNew.hidden, mjb.querySelectorAll('.mt').length, mjLeft.textContent, mjUndo.lastChild.textContent]),
    ['mj', 'Mahjong · Brzi', true, false, 72, '0/36', ''], 'mj: Nova igra · Brzi');
  const [qa, qb] = await page.evaluate(() => jg.path[0]);
  await page.mouse.click(...await jAt(qa)); await page.mouse.click(...await jAt(qb));
  await page.click('#mjUndo'); await page.click('#mjHint');
  assert.deepStrictEqual(await page.evaluate(() => [jg.hist.length, jg.help, jg.elapsed < 5000]), [0, 0, true], 'mj: Nova igra without fines');
  await page.click('[data-lay="turtle"]');
  assert.deepStrictEqual(await page.evaluate(() => [mjName.textContent, mjb.querySelectorAll('.mt').length, mjZoom.hidden]), ['Mahjong · Kornjača', 144, false], 'mj: Kornjača, small: Povećaj offered');
  await page.click('#mjZoom');
  assert.deepStrictEqual(await page.evaluate(() => [mjWrap.classList.contains('zoom'), mjEls[0].offsetWidth, mjZoom.textContent]), [true, 44, 'Cijela'], 'mj: Povećaj: 44 wide, Cijela back');
  await page.evaluate(() => { mjBig = false; go('games'); });
  console.log('mahjong on screen: tile → daily, blocked tap (red, yellow), pair off, Poništi/Savjet/Promiješaj fines, reload, solved (level 7), tile, Povijest, Nova igra Brzi without fines, Kornjača + Povećaj');

  // 1e. Križaljke: a topic from the server (answered here: no Claude in the test), woven on the device with
  // LJ/NJ/DŽ as one cell; on-screen keys fill a word, a wrong full word goes red, a reload goes on, all solved → done.
  const XW = 'AKTIVA PASIVA KONTO SALDO PRIHOD RASHOD OBVEZE FAKTURA PDV DOBIT GUBITAK STORNO OIB BRUTO NETO DUG IBAN KASA POREZ RAČUN KNJIGA KNJIŽENJE PLAĆANJE BUDŽET'.split(' ');
  await page.setRequestInterception(true);
  // the real server may have answered before this (today's daily): forgotten, so the fake one below is asked
  await page.evaluate(() => { const t = xwGet('xwTopics'); delete t[xwDayKey()]; xwSet('xwTopics', t); xwDayAsk = null; });
  const DAY = ['TIHANOĆ', 'BOR', 'JASLICE', 'BADNJAK', 'KOLEDA', 'BETLEHEM', 'ANĐEO', 'MARIJA', 'JOSIP', 'ADVENT', 'PASTIRI', 'ZVIJEZDA', 'CHAPLIN'];
  // two-word answers: several, as the day's grid (seeded by the date) may leave any one of them out
  const TWO = { TIHANOĆ: [4, 3], BETLEHEM: [4, 4], PASTIRI: [3, 4], ZVIJEZDA: [4, 4] };
  let dayAsks = 0;   // the daily's hints come on the second ask (made the hour after its terms)
  const xwRoute = r => !r.url().includes('/functions/v1/krizaljka') ? r.continue()
    : r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, content-type' },
      body: r.method() === 'OPTIONS' ? '' : r.url().includes('?dan=') ? (dayAsks++, JSON.stringify({ tema: 'Božić', uvod: 'Badnjak, polnoćka i Tiha noć.', sutra: 'Sveti Stjepan',
        pojmovi: DAY.map((w, i) => ({ slova: w.match(/LJ|NJ|DŽ|./gu), trag: 'Dnevni trag ' + i, ...dayAsks > 1 ? { trag2: 'Dnevni savjet ' + i } : {}, ...TWO[w] ? { rijeci: TWO[w] } : {} })) }))
        : r.method() === 'GET' ? JSON.stringify([{ kljuc: 'knjigovodstvo', tema: 'Knjigovodstvo', broj: 24, igrano: 1284 }, { kljuc: 'žabe', tema: 'Žabe', broj: 31, igrano: 2 }])
        : r.postData().includes('savjeti') ? JSON.stringify({ savjeti: XW.map(w => 'Savjet za ' + w.length) })
        : JSON.stringify({ tema: 'Knjigovodstvo', pojmovi: XW.map(w => ({ slova: w.match(/LJ|NJ|DŽ|./gu), trag: 'Trag ' + w.length })) }) });
  page.on('request', xwRoute);
  // Off (Chris, 19. 11.): not in the strip; xwBack = '1' brings them back for the rest.
  assert.deepStrictEqual(await page.evaluate(() => [XW_OFF, getComputedStyle(tileXw).display]), [true, 'none'], 'xw: off');
  await page.evaluate(() => { localStorage.xwBack = '1'; });
  await page.reload();
  await page.click('#tileXw');
  await page.waitForFunction(() => xwPop.childElementCount === 2);
  assert.deepStrictEqual(await page.evaluate(() => [xwPop.firstChild.textContent, xwChips.childElementCount, xwChips.hidden]),
    ['1Knjigovodstvo24 pojma1.284 igrača', 2, false], 'xw: everyone\'s topics ranked, quick picks');
  await page.type('#xwTopic', 'zab');
  assert.deepStrictEqual(await page.evaluate(() => [xwFound.textContent, xwGo.hidden]), ['Žabe31 pojam2 igrača', false], 'xw: the field finds a topic without č ć ž, offers a new one');
  await page.evaluate(() => { xwTopic.value = ''; });
  await page.type('#xwTopic', 'Knjigovodstvo');
  assert.strictEqual(await page.evaluate(() => xwGo.hidden), true, 'xw: no new topic when it is already there');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => view === 'xwplay');
  assert.deepStrictEqual(await page.evaluate(() => [xw.lvl, xwLv.value, xw.g.cols <= 9 && xw.g.rows <= 11, xw.words.every(w => w.i < 12), xw.words.length >= 6]),
    [0, '0', true, true, true], 'xw: a new topic starts at Lagano, a small grid of the easier half');
  await page.waitForFunction(() => !xwHint.hidden);   // the hints come in the background
  assert.strictEqual(await page.evaluate(() => { xwHint.click(); return xwClue.querySelector('em')?.textContent === xw.sel.hint && xwHint.hidden; }), true, 'xw: Savjet shows the second clue');
  await page.evaluate(() => { for (const ch of xw.sel.cells) [...xwKb.querySelectorAll('button')].find(b => b.textContent === ch).click(); });
  assert.strictEqual(await page.evaluate(() => xwSide.textContent.startsWith('1 od ')), true, 'xw: a word typed is solved');
  await page.evaluate(() => { for (let i = xw.sel.cells.length; i--;) [...xwKb.querySelectorAll('button')].find(b => b.textContent === 'Đ').click(); });
  assert.ok(await page.evaluate(() => document.querySelectorAll('#xg .bad').length > 0), 'xw: a wrong full word is red');
  const xwWas = await page.evaluate(() => xwSide.textContent);   // the wrong word may cross the solved one and undo it
  await page.reload();
  assert.deepStrictEqual(await page.evaluate(() => [view, xwSide.textContent]), ['xwplay', xwWas], 'xw: a reload goes on');
  assert.deepStrictEqual(await page.evaluate(() => {
    for (const w of xw.words) w.cells.forEach((ch, j) => { xw.sel = w; xw.k = w.at[j]; xwPut(ch); });   // cell by cell: the cursor skips filled ones
    return [xwDone.hidden, xwKb.hidden, xwDoneT.textContent, xwDoneS.textContent.endsWith('· 1 savjet'), xwNextLv.textContent, !!xwDoneSt.querySelector('.stairs .grow')];
  }), [false, true, 'Lagano riješeno ✓', true, 'Sljedeće: Srednje', true], 'xw: all solved → done, the hint counted, on to Srednje');
  await page.click('#xwNextLv');
  assert.deepStrictEqual(await page.evaluate(() => [xw.lvl, xw.words.length >= 10, xw.words.some(w => w.cells.includes('NJ')), [...xwLv.options].map(o => o.textContent).join()]),
    [1, true, true, 'Lagano ✓,Srednje,Teško'], 'xw: Srednje, all the terms (NJ one cell), Lagano ticked');
  // Teško: nothing on the way; the grid full with one wrong letter → "Ima 1 krivo slovo", where only when asked; no Savjet.
  await page.evaluate(() => { xwLv.value = '2'; xwLv.dispatchEvent(new Event('change')); });
  assert.deepStrictEqual(await page.evaluate(() => {
    const last = xw.words.at(-1), k = last.at[0];
    for (const w of xw.words) w.cells.forEach((ch, j) => { xw.sel = w; xw.k = w.at[j]; if (w.at[j] !== k) xwPut(ch); });
    xw.sel = last; xw.k = k; xwPut(last.cells[0] === 'Đ' ? 'A' : 'Đ');
    const r = [xw.lvl, xwCheck.hidden, xwCheck.querySelector('b').textContent, document.querySelectorAll('#xg .bad, #xg .ok').length, xwHint.hidden];
    xwShow.click();
    return [...r, document.querySelectorAll('#xg .bad').length];
  }), [2, false, 'Ima 1 krivo slovo', 0, true, 1], 'xw Teško: the count once full, nothing marked until "Pokaži gdje", no Savjet');
  await page.click('#xwBack');
  assert.strictEqual(await page.evaluate(() => xwCards.firstChild.querySelectorAll('.stairs i.f').length), 3, 'xw: the card shows Teško as three stairs');
  // Dnevna: a calendar sheet on top of Križaljke (not among your topics); Srednje, the same grid from the date on every
  // device, no clock, no levels, Savjet once its hints are made; a two-word answer has a dashed edge and (4, 3); solved →
  // the card with how many hints and tomorrow, no board.
  await page.waitForFunction(() => !xwDaily.hidden);
  assert.deepStrictEqual(await page.evaluate(() => [xwDaily.querySelector('.cal .d').textContent === String(new Date().getDate()), xwDaily.querySelector('b').textContent, xwCards.childElementCount]),
    [true, 'Božić', 1], 'xw daily: the sheet on top, not among your topics');
  assert.ok(await page.evaluate(() => xwGet('xwTopics')[xwDayKey()].pojmovi.every(p => !('trag2' in p))), 'xw daily: first loaded without hints');
  await page.click('#xwDaily');
  await page.waitForFunction(() => !xwHint.hidden);   // asked for again on opening: now with hints
  assert.deepStrictEqual(await page.evaluate(() => { const a = JSON.stringify(xw.g.lay); xwNew(xw.key, 1); return [xw.lvl, xwLvBox.hidden, !!document.getElementById('xwTimer'), xwHint.hidden, xwName.textContent, JSON.stringify(xw.g.lay) === a]; }),
    [1, true, false, false, 'Na današnji dan · Božić', true], 'xw daily: Srednje, the same grid again (seeded by the date), no clock, Savjet');
  await page.evaluate(() => xwHint.click());
  assert.deepStrictEqual(await page.evaluate(() => { const w = xw.words.find(w => w.rijeci); xw.sel = w; drawXw();
    return [!!document.querySelector(`#xg [data-k="${w.at[w.rijeci[0] - 1]}"]`).className.match(/ b[ad]\b/),
      document.querySelectorAll('#xg .ba, #xg .bd').length === xw.words.filter(w => w.rijeci).length, xwClue.textContent.includes(`(${w.rijeci.join(', ')})`), xwKb.textContent.includes('QW')]; }),
    [true, true, true, true], 'xw daily: a two-word answer has one dashed edge after its first word and (4, 3) by its clue; the keys have Q W');
  await page.evaluate(() => { for (const w of xw.words) w.cells.forEach((ch, j) => { xw.sel = w; xw.k = w.at[j]; xwPut(ch); }); });
  await page.waitForFunction(() => solved.open);
  assert.deepStrictEqual(await page.evaluate(() => [solvedText.textContent, solvedMenu.textContent, solvedTomorrow.querySelector('b').textContent,
    getComputedStyle(solvedTomorrow).display !== 'none', solvedShare.hidden, lboard.hidden, shareMsg.text.split('\n')[1], getComputedStyle(solvedFor).display]),
    ['1 savjet', 'Križaljke', 'Sutra: Sveti Stjepan', true, false, true, '✓ 1 savjet', 'none'], 'xw daily solved: the card with the hints, tomorrow, Podijeli, no board (no Dinango line)');
  await page.click('#solvedMenu');
  assert.deepStrictEqual(await page.evaluate(() => [view, xwDaily.querySelector('.xdgo small').textContent]), ['xw', 'Riješeno · 1 savjet ✓'], 'xw daily: Križaljke says it is solved');
  await page.click('#xwHome');
  assert.ok(await page.evaluate(() => tileXw.lastChild.textContent.startsWith('Knjigovodstvo · Teško ')), 'xw: the tile says the topic and its level');
  page.off('request', xwRoute);
  await page.setRequestInterception(false);
  console.log('križaljke: topic from the server, levels (Lagano small and easy, Srednje, Teško checked at the end), Savjet, NJ as one cell, keys, red wrong word, reload, done → next level, tile');

  // 1f. Igre on every size: nothing past the edge, the cards, Ljestvica and the button on the first screen, the strip whole;
  //     the header leads to Povijest and back; "Sve riješeno" keeps the cards and offers Nova igra.
  const fits = [];
  await page.evaluate(() => document.body.classList.add('xwoff'));   // as it is for everyone now
  for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 720], [1180, 820], [844, 390], [667, 375], [1024, 768], [820, 1180], [768, 1024], [430, 932], [390, 844], [375, 667], [360, 640], [320, 568]]) {
    await page.setViewport({ width: w, height: h });
    for (const g of ['cards', 'sud', 'din', 'nit', 'min', 'pas', 'mj']) fits.push(await page.evaluate(g => {
      homeCal = g === 'sud';
      home(g === 'cards' ? 'sud' : g);
      squeeze();
      const strip = hstrip.getBoundingClientRect(), wide = document.documentElement.scrollWidth - innerWidth, go = (g === 'cards' ? modes : cardGo).getBoundingClientRect().bottom, cut = [...hstrip.children].some(b => b.scrollWidth > b.clientWidth + 7);   // 7: the ✓ hangs over its picture
      const side = g !== 'cards' && !(innerHeight <= 520 && innerWidth > 640) && (innerWidth > 640 && getComputedStyle(rank).display === 'none' || innerWidth <= 640 && getComputedStyle(ranksBtn).display === 'none');
      return wide > 0 || document.documentElement.scrollHeight > innerHeight || strip.bottom > innerHeight + 1 || strip.right > innerWidth + 1 || go > strip.top || cut || side ? `${innerWidth}x${innerHeight} ${g}: ${[wide, strip.bottom, go, strip.top, cut, side]}` : '';
    }, g));
  }
  assert.deepStrictEqual(fits.filter(Boolean), [], 'home: fits at every size, every game');
  await page.evaluate(() => document.body.classList.remove('xwoff'));
  await page.setViewport({ width: 1440, height: 900 });
  await page.click('#tabPast');
  assert.deepStrictEqual(await page.evaluate(() => [view, tabPast.ariaCurrent, $('top').hidden]), ['past', 'page', false], 'header: Povijest');
  await page.click('#tabGames');
  assert.deepStrictEqual(await page.evaluate(() => [view, homeAll[HOME.indexOf(homeGame())] < homeGame().board.length]), ['games', true], 'header: Igre, at a game with something left');
  await page.evaluate(() => openTango(1));
  assert.ok(await page.evaluate(() => $('top').hidden), 'header: not over a game');
  await page.click('#tangoBack');
  assert.strictEqual(await page.evaluate(() => homeGame().g), 'din', 'a game leads back to its cards');
  assert.deepStrictEqual(await page.evaluate(() => {   // all thirteen solved
    const was = HOME.map(G => G.today);
    HOME.forEach(G => G.today = () => G.board.map(() => ({ solvedAt: 1, elapsed: 60000, givens: '0'.repeat(81), values: '1'.repeat(81) })));
    drawHome();
    const r = [menuDate.textContent.startsWith('Sve riješeno'), homeDays.children.length, cardGo.textContent, newBtn.hidden, hstrip.querySelectorAll('.full').length];
    HOME.forEach((G, i) => G.today = was[i]);
    drawHome();
    return r;
  }), [true, 3, 'Nova igra', true, 6], 'home: all solved, the cards stay');
  // The crossword on a big screen: every clue beside the grid, arrows, Tab, space, a clicked clue, N then J → NJ in one cell.
  await page.evaluate(() => xwNew('knjigovodstvo'));
  assert.deepStrictEqual(await page.evaluate(() => [xwA.children.length + xwD.children.length === xw.words.length, getComputedStyle(xwKb).display, getComputedStyle(xwA.parentNode).display]),
    [true, 'none', 'block'], 'xw big: the clue lists, no keys on screen');
  assert.strictEqual(await page.evaluate(() => {
    const w = xw.words.find(w => w.dir === 'a'), [r, c] = w.at[0].split(',').map(Number);
    xw.sel = w; xw.k = w.at[0]; drawXw();
    dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    return xw.k === `${r},${c + 1}` && xw.sel === w;
  }), true, 'xw big: an arrow moves along the word');
  assert.strictEqual(await page.evaluate(() => { const s = xw.sel; dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })); return xw.sel === xw.words[xw.words.indexOf(s) + 1]; }), true, 'xw big: Tab → the next clue');
  assert.strictEqual(await page.evaluate(() => { xwD.firstChild.click(); return xw.sel.dir === 'd' && xwD.firstChild.className === 'on'; }), true, 'xw big: a clicked clue is chosen');
  assert.strictEqual(await page.evaluate(() => {
    const w = xw.words.find(w => w.cells.indexOf('NJ') > 0), j = w.cells.indexOf('NJ');
    xw.sel = w; xw.k = w.at[j]; drawXw();
    for (const key of ['n', 'j']) dispatchEvent(new KeyboardEvent('keydown', { key }));
    return xw.g.fill[w.at[j]];
  }), 'NJ', 'xw big: N then J is NJ in one cell');
  await page.evaluate(() => go('games'));
  await page.setViewport({ width: 800, height: 600 });
  console.log('home: fits without scrolling at fourteen sizes with every game, header, backs, all solved; crossword on a big screen');

  // 2. Handwritten progress: every entry is right, so nothing may be flagged wrong.
  const hwSolution = await page.evaluate(g => solve([...g].map(Number))[0].join(''), HW_GIVENS);
  assert.strictEqual(hwSolution, HW_FULL, 'handwritten puzzle solution');
  const hwTask = { givens: [...HW_GIVENS].map(Number), solution: [...HW_FULL].map(Number) };
  await open(hwTask);
  await scan('handwritten.jpg');
  const ok = (await cls('ok')).length, maybe = await cls('maybe'), wrong = await cls('wrong');
  console.log(`handwritten: ok ${ok}, maybe ${maybe.length} [${maybe.map(i => `r${(i / 9 | 0) + 1}c${i % 9 + 1}`)}], wrong ${wrong.length}`);
  assert.strictEqual(wrong.length, 0, `correct handwriting flagged wrong: ${wrong.map(i => `r${(i / 9 | 0) + 1}c${i % 9 + 1}`)}`);

  // 3. Same photo, but pretend r4c1 (a clear handwritten 9) should be 1 → must be flagged wrong.
  hwTask.solution[27] = 1;
  await open(hwTask);
  await scan('handwritten.jpg');
  assert.deepStrictEqual(await cls('wrong'), [27], 'wrong entry not caught');
  console.log('wrong entry caught');

  // 3b. No task yet: the scan tells printed from handwritten, "Provjeri moje brojeve" takes the printed
  //     ones as the task and judges the handwritten ones.
  await open(null);
  await scan('handwritten.jpg');
  const entries = await cls('entry'), split = [...HW_GIVENS].map((d, i) => +d ? -1 : i).filter(i => i >= 0);
  const missed = split.filter(i => !entries.includes(i)).length, extra = entries.filter(i => !split.includes(i)).length;
  console.log(`printed/handwritten: ${split.length - missed}/${split.length} handwritten found, ${extra} printed called handwritten`);
  assert.ok(missed + extra <= 2, 'printed/handwritten split');
  assert.strictEqual(await page.$eval('#setTask', b => b.textContent), 'Provjeri moje brojeve');
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#grid input')]
    .every(x => x.classList.contains('given') === (!!x.value && !x.classList.contains('entry')))), 'every printed digit grey');
  // The user fixes the split: tap each wrong one, pad "Ovo je moj broj / tiskani broj".
  for (const i of [...split.filter(i => !entries.includes(i)), ...entries.filter(i => !split.includes(i))]) {
    await page.evaluate(i => document.querySelectorAll('#grid input')[i].click(), i);
    await page.click('#padKind');
  }
  assert.deepStrictEqual(await cls('entry'), split, 'split after fixing');
  await page.click('#setTask');
  assert.strictEqual(await page.evaluate(() => task.givens.join('')), HW_GIVENS, 'task = printed digits');
  const checked = { ok: (await cls('ok')).length, wrong: (await cls('wrong')).length };
  console.log(`check: ok ${checked.ok}, wrong ${checked.wrong}`);
  assert.strictEqual(checked.wrong, 0, 'correct handwriting flagged wrong');

  // 3c. A solved paper whose split missed (every digit printed): a duplicate = maybe a mistake on paper;
  //     none → "Provjeri" opens the "Riješeno!" card.
  await open(null);
  await scan('handwritten.jpg');
  console.log('solved paper: ' + await page.$eval('#msg', m => m.textContent));
  const fill = g => page.evaluate(g => {
    document.querySelectorAll('#grid input').forEach((x, i) => { x.value = g[i]; x.classList.remove('entry', 'low'); x.classList.add('given'); });
    markConflicts(); entryLabel();
  }, g);
  await fill('9' + HW_FULL.slice(1));   // r1 already has a 9
  assert.strictEqual(await page.$eval('#setTask', b => b.textContent), 'Provjeri');
  await page.click('#setTask');
  assert.ok(await page.evaluate(() => !task && /greška na papiru/.test(msg.textContent)), 'solved paper: a duplicate');
  await fill(HW_FULL);
  await page.click('#setTask');
  assert.deepStrictEqual(await page.evaluate(() => [task.givens.join(''), solved.open, solvedText.textContent]), [HW_FULL, true, 'Sve je točno.'], 'solved paper: Riješeno card');
  console.log('solved paper: duplicate flagged, right one → Riješeno');

  // 3d. Screenshots (PNG): this app in dark mode, light digits on dark, bold = given, regular = typed;
  //     a screen with only givens has no typed digits (the paper model would call some handwritten).
  await open(null);
  await scan('screenshot-dark.png');
  assert.strictEqual(await grid(), '341259786789364125562871934475692813236780459198543672913427568657938241824005397', 'dark screenshot OCR');
  const typedIn = ['100000011', '001010001', '100100100', '000001110', '100000101', '000110110', '101000010', '001011010', '011000000'].join('')
    .split('').flatMap((k, i) => k === '0' && ![41, 75, 76].includes(i) ? [i] : []);
  assert.deepStrictEqual(await cls('entry'), typedIn, 'dark screenshot: bold given, regular typed');
  // The same game with pencil notes (and highlighted cells): the plain picture's best "grid" is one 3×3 box,
  // the inverted one is the whole grid; notes are no digits.
  await open(null);
  await scan('screenshot-notes.png');
  const noted = '300059086089360025500800934005692813236080459198543672913000568657938241824005397';
  assert.strictEqual(await grid(), noted, 'screenshot with notes OCR');
  assert.deepStrictEqual(await cls('entry'), typedIn.filter(i => +noted[i]), 'screenshot with notes: given / typed');
  const onlyGivens = await page.evaluate(async g => {
    const c = document.createElement('canvas'), x = c.getContext('2d'), s = 100;
    c.width = 1080; c.height = 1500;
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.translate(90, 300); x.font = '60px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#111';
    [...g].forEach((d, i) => +d && x.fillText(d, (i % 9 + 0.5) * s, ((i / 9 | 0) + 0.55) * s));
    for (let k = 0; k <= 9; k++) { x.lineWidth = k % 3 ? 2 : 6; x.beginPath(); x.moveTo(k * s, 0); x.lineTo(k * s, 900); x.moveTo(0, k * s); x.lineTo(900, k * s); x.stroke(); }
    const probs = await readGrid(await new Promise(r => c.toBlob(r)));
    return [probs.map(best).join(''), lastPrinted.some(k => k === false)];
  }, PRINTED);
  assert.deepStrictEqual(onlyGivens, [PRINTED, false], 'screenshot, givens only: all printed');
  console.log('screenshots: dark one read, bold/regular told apart; givens only all printed');

  // 4. Live camera: printed.jpg turned 90° as a fake camera stream (MJPEG of the same frame) → the
  //    reading freezes, "Riješi" draws all 81 digits, tapping a cell + the number pad changes it.
  const jpg = await page.evaluate(async () => {
    const im = await createImageBitmap(await (await fetch('/test/printed.jpg')).blob()), c = document.createElement('canvas');
    const k = 960 / Math.max(im.width, im.height), w = im.width * k | 0, h = im.height * k | 0, x = c.getContext('2d');
    [c.width, c.height] = [h, w];
    x.translate(h / 2, w / 2); x.rotate(Math.PI / 2); x.drawImage(im, -w / 2, -h / 2, w, h);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  });
  await page.evaluate(() => localStorage.clear());
  await browser.close();
  const mjpeg = path.join(require('os').tmpdir(), 'sudoku-test.mjpeg');
  fs.writeFileSync(mjpeg, Buffer.concat(Array(300).fill(Buffer.from(jpg, 'base64'))));
  const cam = await puppeteer.launch({ executablePath: CHROME, headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${mjpeg}`] });
  const lp = await cam.newPage();
  lp.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await lp.goto('http://localhost:8768/');
  await lp.waitForFunction(() => !document.getElementById('liveBtn').disabled, { timeout: 120000 });
  assert.strictEqual(await lp.evaluate(() => view), 'games', 'a fresh start: Igre');
  await lp.click('#tileSudoku');   // Skeniraj lives on the sudoku's screen
  await lp.click('#scanBtn');
  await new Promise(r => setTimeout(r, 300));   // the sheet slides up
  await lp.click('#liveBtn');
  await lp.waitForFunction(() => live?.frozen, { timeout: 30000 });
  await new Promise(r => setTimeout(r, 500));   // the picture slides up (liftGrid)
  const frozen = await lp.evaluate(() => ({ digits: live.frozen.digits.join(''), solution: live.frozen.board?.solution.join(''), rot: live.frozen.rot }));
  assert.strictEqual(frozen.digits, PRINTED, 'live reading');
  assert.strictEqual(frozen.solution, solution, 'live solution');
  assert.strictEqual(await lp.evaluate(() => overlay.width === overlay.height), true, 'picture = the straightened grid');
  // Tap r1c1 on screen (empty, solution 4): a wrong 9 makes it unsolvable, 4 makes it solvable again.
  const tap = async i => {   // screen point of a cell centre, through the same projection the overlay uses
    const [x, y] = await lp.evaluate(i => {
      const f = live.frozen, o = overlay, r = o.getBoundingClientRect(), s = Math.min(r.width / o.width, r.height / o.height);
      const [vx, vy] = painter(o.getContext('2d')).P((i % 9 + 0.5) * S, ((i / 9 | 0) + 0.5) * S);
      return [r.left + (r.width - o.width * s) / 2 + vx * s, r.top + (r.height - o.height * s) / 2 + vy * s];
    }, i);
    await lp.mouse.click(x, y);
  };
  const pad = d => lp.evaluate(d => [...document.querySelectorAll('#pad button')].find(b => b.textContent === String(d)).click(), d);
  await tap(0);
  assert.deepStrictEqual(await lp.evaluate(() => [live.frozen.sel, pad.hidden]), [0, false], 'tap selects r1c1 and opens the pad');
  await pad('9');
  assert.deepStrictEqual(await lp.evaluate(() => [live.frozen.digits[0], !!live.frozen.board]), [9, false], 'wrong 9 → unsolvable');
  await tap(0);
  await pad('4');
  assert.deepStrictEqual(await lp.evaluate(() => [live.frozen.digits[0], !!live.frozen.board]), [4, true], '4 → solvable');
  // Tap a printed digit → "Ovo je moj broj" makes it handwritten (judged: right), again → printed.
  const own = await lp.evaluate(() => live.frozen.digits.findIndex((d, i) => d && solve(live.frozen.digits.map((x, j) => j === i ? 0 : x)).length === 1));
  await tap(own);
  await lp.click('#padKind');
  assert.deepStrictEqual(await lp.evaluate(i => [live.frozen.printed[i], live.frozen.entry[i]], own), [false, 'ok'], 'pad: printed → mine');
  await tap(own);
  await lp.click('#padKind');
  assert.strictEqual(await lp.evaluate(i => live.frozen.printed[i], own), true, 'pad: mine → printed');
  // A solved paper (all 81, every one printed): no duplicates → "Točno riješeno"; a duplicate → maybe a mistake on paper.
  const verdict = d => lp.evaluate(d => {
    const f = live.frozen;
    f.digits = [...d].map(Number); f.conf = f.conf.map(() => 1); f.printed = f.printed.map(() => true);
    resolve(); showFrozen();
    return [tipMain.textContent, tipSub.textContent, liveConfirm.disabled];
  }, d);
  const [right, dupe] = [await verdict(solution), await verdict(solution[1] + solution.slice(1))];
  assert.ok(right[0] === 'Točno riješeno ✓' && !right[2], 'live: solved paper ' + right);
  assert.ok(dupe[0] === 'Isti broj dvaput (crveno)' && /greška je na papiru/.test(dupe[1]) && dupe[2], 'live: solved paper with a duplicate ' + dupe);
  // Rescan → a fresh reading; "Potvrdi" puts it on the home board as the task and closes the camera.
  await lp.click('#liveRescan');
  assert.deepStrictEqual(await lp.evaluate(() => [live.frozen, video.paused]), [null, false], 'rescan unfreezes');
  await lp.waitForFunction(() => live?.frozen, { timeout: 30000 });
  await new Promise(r => setTimeout(r, 500));
  await lp.click('#liveConfirm');
  const home = () => lp.evaluate(() => [...document.querySelectorAll('#grid input')].map(i => i.value || '0').join(''));
  assert.deepStrictEqual(await lp.evaluate(() => [live, task.givens.join(''), task.solution.join('')]), [null, PRINTED, solution], 'Potvrdi → task on the home board');
  assert.strictEqual(await home(), PRINTED, 'home board shows the reading');
  assert.deepStrictEqual(await lp.evaluate(() => saved().map(e => e.key)), [solution], 'history: one entry');
  // Home: all notes filled in, edited like any note, undone; the explanation of a step can be hidden.
  const sheet = async () => { await lp.click('#moreBtn'); await new Promise(r => setTimeout(r, 300)); };
  const unsheet = async () => { await lp.evaluate(() => more.close()); await new Promise(r => setTimeout(r, 300)); };
  await sheet();
  await lp.click('#candsBtn');
  assert.ok(await lp.evaluate(() => !more.open && !cands.hidden && [...cands.querySelectorAll('span span')].filter(s => s.textContent).length > 100), 'all notes filled in, sheet closed');
  assert.deepStrictEqual(await lp.evaluate(() => {
    const k = notes.findIndex(n => n.length > 1), all = notes[k].join(''), d = notes[k][0], put = () => { sel = k; noting = true; setCell(d); noting = false; return candCells[k].textContent; };
    const res = [put() === all.slice(1), put() === all];
    undoBtn.click(); undoBtn.click(); undoBtn.click();
    return [...res, notes.flat().length];
  }), [true, true, 0], 'notes: one taken out, put back; Poništi takes the fill back');
  await sheet();
  assert.ok(await lp.evaluate(() => !paperBtn.hidden), 'paper check for a scanned sudoku');
  await unsheet();
  await lp.click('#hintBtn');
  // Held: see-through, also after the finger slides off the bubble; lifted: back.
  const at = await lp.evaluate(() => { const r = explain.getBoundingClientRect(); return [r.left + 20, r.top + 10]; });
  const peeking = () => lp.evaluate(() => explainBox.classList.contains('peek'));
  await lp.mouse.move(...at); await lp.mouse.down();
  const held = await peeking();
  await lp.mouse.move(at[0], 5, { steps: 5 });
  const slid = await peeking();
  await lp.mouse.up();
  assert.deepStrictEqual([held, slid, await peeking()], [true, true, false], 'hold to see under the bubble');
  await lp.click('#explainClose');
  assert.deepStrictEqual(await lp.evaluate(() => [getComputedStyle(explainBox).display, document.querySelectorAll('#grid .area, #grid .focus, #hintLines path').length, document.getElementById('hintLabel').textContent, explainBtn.ariaPressed]),
    ['none', 0, 'Savjet', 'true'], 'Zatvori: the bubble and its marks gone, the explanation still on');
  await lp.click('#hintBtn');
  assert.strictEqual(await lp.evaluate(() => getComputedStyle(explainBox).display), 'flex', 'the next Savjet explains again');
  await sheet();
  // ⋯ → 3D izgled: off, no slab, tiles or keycaps, and nothing moves; remembered.
  const look = () => lp.evaluate(() => [flatBtn.ariaPressed, ...['#grid', '#grid .given:not(.focus)', '#pad button:not([aria-pressed="true"])', '#undoBtn'].map(s => getComputedStyle(document.querySelector(s)).boxShadow !== 'none')]);
  const spots = () => lp.evaluate(() => JSON.stringify(['#grid', '#pad', '#tools'].map(s => document.querySelector(s).getBoundingClientRect())));
  const spots3d = await spots();
  assert.deepStrictEqual(await look(), ['true', true, true, true, true], '3D: on by default');
  await lp.click('#flatBtn');
  assert.deepStrictEqual([await look(), await lp.evaluate(() => localStorage.sudokuFlat), await spots()], [['false', false, false, false, false], '1', spots3d], '3D off: flat, the layout the same');
  await lp.click('#flatBtn');
  assert.deepStrictEqual([await look(), await lp.evaluate(() => localStorage.sudokuFlat)], [['true', true, true, true, true], '0'], '3D back on');
  await lp.click('#explainBtn');
  assert.deepStrictEqual(await lp.evaluate(() => [getComputedStyle(explainBox).display, explainBtn.ariaPressed]), ['none', 'false'], '⋯ → Objašnjenje off: no bubble');
  await lp.click('#explainBtn');
  await unsheet();
  assert.deepStrictEqual(await lp.evaluate(() => [getComputedStyle(explainBox).display, explainBtn.ariaPressed]), ['flex', 'true'], 'Objašnjenje brings it back');
  // An answer given at home survives scanning the paper again (history).
  await lp.click('#hintBtn'); await lp.click('#hintBtn');
  const answered = await lp.evaluate(() => hintState.h.cell);
  await sheet();
  await lp.click('#paperBtn');   // ⋯ → Provjeri papir kamerom
  await lp.waitForFunction(() => live?.frozen, { timeout: 30000 });
  await new Promise(r => setTimeout(r, 500));
  await lp.click('#liveConfirm');
  assert.strictEqual((await home())[answered], solution[answered], 'answer kept across scans');
  assert.strictEqual(await lp.evaluate(() => saved().length), 1, 'still one history entry');
  // Očisti → Sve: the user's digits go, the task stays.
  await lp.click('#clearBtn');
  await lp.click('#clearMenu [data-clear="all"]');
  await new Promise(r => setTimeout(r, 400));   // a quick second tap is not a yes
  await lp.click('#clearMenu [data-clear="all"]');
  await new Promise(r => setTimeout(r, 300));   // the old board has faded
  assert.deepStrictEqual([await home(), await lp.evaluate(() => task.givens.join(''))], [PRINTED, PRINTED], 'Očisti: sve');
  // The explanation off from before (not hidden in this game): Savjet says so once, with "Uključi".
  await new Promise(r => setTimeout(r, 300));
  await lp.evaluate(() => { setQuiet(true); quietTold = null; });
  await lp.click('#hintBtn');
  assert.deepStrictEqual(await lp.evaluate(() => [/isključeno/.test(msg.textContent), msgAct.textContent]), [true, 'Uključi'], 'Savjet: the explanation is off');
  await lp.click('#msgAct');
  assert.strictEqual(await lp.evaluate(() => explainBtn.ariaPressed), 'true', 'Uključi brings it back');
  // The sheet: a short drag snaps back, a long one closes it.
  const dragSheet = async dy => {
    await sheet();
    const r = await lp.evaluate(() => { const b = document.querySelector('.grab').getBoundingClientRect(); return [b.x + b.width / 2, b.y + 10]; });
    await lp.mouse.move(...r); await lp.mouse.down();
    await lp.mouse.move(r[0], r[1] + dy, { steps: 10 }); await lp.mouse.up();
    await new Promise(r => setTimeout(r, 400));
    return lp.evaluate(() => more.open);
  };
  assert.strictEqual(await dragSheet(12), true, 'sheet: a short slow drag snaps back');
  await unsheet();
  assert.strictEqual(await dragSheet(150), false, 'sheet: dragged down, closed');
  console.log(`live: frozen, rot ${frozen.rot}, tap + pad fix, printed/own toggle, Potvrdi → game, ⋯: candidates, explanation, paper check, restart; answers kept, one history entry`);
  // Sinkronizacija (sync.js): the merge loses nothing, in either order, and twice is once.
  const sp = await cam.newPage();
  await sp.goto('http://localhost:8768/');
  const sy = await sp.evaluate(() => {
    const S = (v, at = {}) => ({ v: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x : JSON.stringify(x)])), at });
    const J = (M, k) => JSON.parse(M.v[k]);
    const board = (o) => ({ date: '2026-11-23', elapsed: 0, solvedAt: null, ...o });
    const A = S({ sudokuDailyDone: { '2026-11-20/0': { ms: 500 }, '2026-11-21/1': { ms: 900 } }, nitDone: { '2026-11-22': 40 },
      tangoDone: { '2026-11-20': 61, '2026-11-23': [30, null, 90] }, pasDone: { '2026-11-23': 5000 },
      sudokuHistory: [{ key: 'a', last: 5 }, { key: 'b', last: 9, done: 'x' }],
      sudokuDays: { '2026-11-23': [board({ elapsed: 50, solvedAt: 1 }), null, board({ elapsed: 10 })] },
      tangoDaily1: board({ elapsed: 80, solvedAt: 7 }), minoDaily1: board({ date: '2026-11-22', elapsed: 99, solvedAt: 3 }),
      tangoGame: { g: 'computer' }, sudokuName: 'Chiki' }, { tangoDaily1: 10, tangoGame: 100 });
    const B = S({ sudokuDailyDone: { '2026-11-20/0': { ms: 400 }, '2026-11-22/2': { ms: 1200 } }, nitDone: { '2026-11-23': 35 },
      tangoDone: { '2026-11-20': [null, 70, 20], '2026-11-23': [25, 44, null] }, pasDone: { '2026-11-23': 3000 },
      sudokuHistory: [{ key: 'b', last: 12, done: 'y' }, { key: 'c', last: 1 }],
      sudokuDays: { '2026-11-23': [board({ elapsed: 20 }), board({ elapsed: 5 }), board({ elapsed: 30 })], '2026-11-22': [null, board({ solvedAt: 2 }), null] },
      tangoDaily1: board(), minoDaily1: board({ elapsed: 4 }),   // the phone only looked at today: fresh, and changed later
      tangoGame: { g: 'phone' }, sudokuName: '' }, { tangoDaily1: 999, tangoGame: 50 });
    const AB = syncMerge(A, B), BA = syncMerge(B, A), ABB = syncMerge(AB, B);
    const same = (X, Y) => SYNC_KEYS.every(k => X.v[k] === Y.v[k]);
    const loses = Object.keys(A.v).filter(k => SYNC_DONE.includes(k) && Object.keys(J(A, k)).some(d => !(d in J(AB, k))));
    return { commute: SYNC_KEYS.filter(k => k !== 'tangoGame' && AB.v[k] !== BA.v[k]), idem: same(AB, ABB), loses,
      done: J(AB, 'sudokuDailyDone'), nit: J(AB, 'nitDone'), tango: J(AB, 'tangoDone'), pas: J(AB, 'pasDone'),
      hist: J(AB, 'sudokuHistory').map(e => e.key + (e.done || '')), days: J(AB, 'sudokuDays'),
      td1: J(AB, 'tangoDaily1').solvedAt, mino: J(AB, 'minoDaily1').date, game: J(AB, 'tangoGame').g, name: AB.v.sudokuName,
      unknownLocal: J(syncMerge(S({ tangoGame: { g: 'here' } }), S({ tangoGame: { g: 'there' } })), 'tangoGame').g };
  });
  assert.deepStrictEqual(sy.commute, [], 'sync: the same in either order');
  assert.ok(sy.idem && !sy.loses.length, 'sync: twice is once, nothing dropped');
  assert.deepStrictEqual(sy.done, { '2026-11-20/0': { ms: 400 }, '2026-11-21/1': { ms: 900 }, '2026-11-22/2': { ms: 1200 } }, 'sync: done = union, the better ms');
  assert.deepStrictEqual(sy.nit, { '2026-11-22': 40, '2026-11-23': 35 }, 'sync: nitDone union');
  assert.deepStrictEqual(sy.tango, { '2026-11-20': [null, 61, 20], '2026-11-23': [25, 44, 90] }, 'sync: tangoDone per level, old number = Srednje');
  assert.deepStrictEqual(sy.pas, { '2026-11-23': 3000 }, 'sync: pasDone lower pScore');
  assert.deepStrictEqual(sy.hist, ['by', 'a', 'c'], 'sync: history union, newer entry, newest first');
  assert.deepStrictEqual(sy.days['2026-11-23'].map(l => l && [l.elapsed, !!l.solvedAt]), [[50, true], [5, false], [30, false]], 'sync: days per level, solved then longer');
  assert.ok(sy.days['2026-11-22'][1].solvedAt, 'sync: a day only the other device has');
  assert.strictEqual(sy.td1, 7, 'sync: a fresh daily changed later never beats a solved one');
  assert.strictEqual(sy.mino, '2026-11-23', 'sync: the newer day\'s daily');
  assert.strictEqual(sy.game, 'computer', 'sync: Nova igra changed last wins');
  assert.strictEqual(sy.name, 'Chiki', 'sync: a name beats none');
  assert.strictEqual(sy.unknownLocal, 'here', 'sync: no times yet: the local one');
  // Mid-game only the safe keys are written here, with only their times: a newer Nova igra elsewhere still wins next time.
  const sw = await sp.evaluate(() => {
    localStorage.clear();
    localStorage.tangoGame = '{"g":"computer"}'; localStorage.sudokuSyncAt = '{"tangoGame":100}';
    const R = { v: { tangoGame: '{"g":"phone"}', nitDone: '{"2026-11-23":35}' }, at: { tangoGame: 200 } };
    syncWrite(syncMerge(syncLocal(), R), SYNC_KEYS.filter(k => SYNC_SAFE.has(k)));
    const r = [localStorage.tangoGame, localStorage.nitDone, JSON.parse(syncMerge(syncLocal(), R).v.tangoGame).g,
      JSON.parse(syncMerge({ v: { tangoGame: '{"g":"here"}' }, at: {} }, R).v.tangoGame).g];
    localStorage.clear();
    return r;
  });
  assert.deepStrictEqual(sw, ['{"g":"computer"}', '{"2026-11-23":35}', 'phone', 'here'], 'sync: safe keys written mid-game, the newer game elsewhere still wins; no time here: local');
  console.log('sync: unions, better results, solved dailies kept, either order, idempotent, mid-game writes');
  {
// Analiza: a solved sudoku replayed, a wrong digit and a long stop explained.
  {
  const ctx = await cam.createBrowserContext(), p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await p.setViewport({ width: 390, height: 844 });
  await p.goto('http://localhost:8768/');
  await p.evaluate(() => newRandom(0, $('solvedNext')));
  await p.waitForFunction(() => view === 'game' && task?.random && task.log);
  await p.evaluate(() => {
    const blanks = task.givens.map((g, i) => g ? -1 : i).filter(i => i >= 0), put = (i, d) => { sel = i; setCell(d); };
    put(blanks[0], task.solution[blanks[0]]);
    padNotes.click();
    for (const i of [blanks[1], blanks[5]]) { sel = i; setCell(task.solution[i]); }
    padNotes.click();
    put(blanks[1], task.solution[blanks[1]] % 9 + 1);
    task.elapsed += 100000;
    for (const i of blanks.slice(1)) put(i, task.solution[i]);
  });
  await p.waitForFunction(() => solved.open);
  await p.click('#solvedAnalysis');
  const shown = () => p.evaluate(() => [aHead.textContent.split(' ')[0], aWhy.textContent.slice(0, 9), aGrid.querySelectorAll('.bad, .ghost').length]);
  assert.deepStrictEqual(await p.evaluate(() => [analysis.open, aSum.textContent]), [true, 'Greške: 1 · duži zastoji: 1'], 'analiza: what it found');
  assert.match((await shown()).join('|'), /^(Greška:|Nagađanje:)\|Upisao si\|1$/, 'analiza: the mistake');
  assert.deepStrictEqual(await p.evaluate(() => { const b = task.givens.map((g, i) => g ? -1 : i).filter(i => i >= 0), c = aGrid.children[b[5]];
    return [c.classList.contains('n'), c.textContent === String(task.solution[b[5]]), aWhy.textContent.includes('Bilješke u tom polju: ' + task.solution[b[1]] + '.')]; }),
    [true, true, true], 'analiza: the notes as they were');
  await p.click('#aNext');
  // The long stop plays: nothing filled in at first, the digit on the last step; pause holds, a dash jumps.
  const played = () => p.evaluate(() => [aHead.textContent.split(' ')[0], aPlayer.hidden, aSteps.children.length > 1, aPlay.textContent, aGrid.querySelectorAll('.win').length]);
  assert.deepStrictEqual(await played(), ['Zastoj', false, true, '❚❚ Pauza', 0], 'analiza: the long stop plays');
  await p.click('#aPlay');
  assert.strictEqual((await played())[3], '▶ Dalje', 'analiza: paused');
  await p.click('#aSteps button:last-child');
  assert.deepStrictEqual([...(await played()).slice(3), await p.evaluate(() => aWhy.textContent.includes('Tu ide ' + aGrid.querySelector('.win').textContent))], ['↻ Ponovi', 1, true], 'analiza: its last step');
  // Every single, on real boards: each crossed cell is one of the unit's empty ones, and only the target stays.
  assert.ok(await p.evaluate(() => {
    const g = task.givens.slice();
    for (let h; g.some(d => !d) && (h = hint(g)); g[h.cell] = h.digit) {
      const f = stallSteps(h, g);
      if (h.tech === TECH.hidden && f.flatMap(x => x.out || []).sort().join() !== [...h.crossed].sort().join()) return false;
      if (h.tech === TECH.naked && f.flatMap(x => x.src || []).length !== 8) return false;
    }
    return true;
  }), 'analiza: the steps cover what rules out');
  await p.evaluate(() => { aRange.value = aRange.max; aRange.oninput(); });
  assert.deepStrictEqual(await p.evaluate(() => [aWhy.textContent, [...aGrid.children].map(e => e.textContent).join('') === task.solution.join(''), aNext.disabled]), ['Riješeno.', true, true], 'analiza: the end');
  // Izazov: the same sudoku from the link, the sender's recording in the other lane.
  await p.evaluate(() => { window.shared = null; navigator.share = async d => { window.shared = d; }; localStorage.duelName = 'Chris'; });
  await p.click('#aClose');
  await p.click('#solvedChallenge');
  const sent = await p.evaluate(() => window.shared), givens = await p.evaluate(() => task.givens.join('')), ms = await p.evaluate(() => state().elapsed);
  assert.match(sent.url, /\?s=[0-9a-z]+&iz=_[-0-9a-z.]+&od=Chris$/, 'izazov: the link');
  const r = await (await cam.createBrowserContext()).newPage();
  r.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await r.setViewport({ width: 390, height: 844 });
  await r.goto(sent.url.replace(/^https?:\/\/[^/]+/, 'http://localhost:8768'));
  await r.waitForFunction(() => view === 'duel' && duelPhase === 'lobby');
  assert.deepStrictEqual(await r.evaluate(() => [dHead.textContent, dGo.textContent, dCard.querySelector('.foe .n').textContent, duel.givens.join(''), duel.ghost.ms, duelSock]),
    ['Izazov', 'Kreni', 'Chris', givens, Math.round(ms / 100) * 100, null], 'izazov: the invitation');
  await r.click('#dGo');
  await r.waitForFunction(() => view === 'game' && task.duel && count.hidden && !paused, { timeout: 10000 });
  // The recording was made with help, so the challenged one has it too.
  assert.deepStrictEqual(await r.evaluate(() => {
    const k = duel.givens.indexOf(0);
    sel = k; setCell(duel.solution[k] % 9 + 1);
    const out = [hintBtn.hidden, moreBtn.hidden, candsBtn.hidden, solveBtn.hidden, restartBtn.hidden, timer.hidden, inputs[k].classList.contains('wrong')];
    sel = k; setCell(0);
    return out;
  }), [false, false, false, true, true, false, true], 'izazov: the same help as the sender had');
  await r.evaluate(() => { duel.start -= duel.ghost.ms + 5000; });
  await r.waitForFunction(() => race.children[1].querySelector('b').textContent.includes(':'));
  await r.evaluate(() => duel.givens.forEach((g, i) => { if (!g) { sel = i; setCell(duel.solution[i]); } }));
  await r.waitForFunction(() => view === 'duel' && duelPhase === 'end', { timeout: 10000 });
  assert.deepStrictEqual(await r.evaluate(() => [dHead.textContent, dGo.textContent]), ['Chris: brže', 'Javi rezultat'], 'izazov: the end');
  await r.goto('http://localhost:8768/?s=' + new URL(sent.url).searchParams.get('s') + '&iz=1.2.zz');
  await r.waitForFunction(() => msg.textContent === 'Ovaj izazov nije ispravan.');
  await r.browserContext().close();
  // By account, the server stood in for: the friend's button, the card on Igre, play, the reply back.
  const U = n => `00000000-0000-4000-8000-00000000000${n}`;
  const fake = (pg, me, rows) => pg.evaluate((me, rows, friend) => {
    localStorage.sudokuAuth = JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4e9, id: me, email: 'a@b.test' });
    window.calls = [];
    const real = window.fetch;
    window.fetch = async (u, o = {}) => {
      if (!/\/rest\/v1\/(friends|challenges|usernames|rpc\/((un)?befriend|find_users|send_challenge))/.test(u)) return real(u, o);
      calls.push([o.method || 'GET', u.split('/v1/')[1].split('?')[0], o.body && JSON.parse(o.body)]);
      return new Response(o.method ? '[]' : JSON.stringify(u.includes('/friends?') ? [{ friend_id: friend, name: 'Marko' }] : rows), { status: 200 });
    };
    return inbox();
  }, me, rows, U(2));
  await fake(p, U(1), []);
  await p.click('#solvedChallenge');
  await p.click('#frList .go');
  await p.waitForFunction(() => frList.querySelector('.go').textContent === 'Poslano ✓');
  const row = await p.evaluate(() => calls.find(c => c[1] === 'challenges' && c[0] === 'POST')[2]);
  assert.deepStrictEqual([row.to_id, row.to_name, row.from_name, row.givens], [U(2), 'Marko', 'Chris', givens], 'izazov po računu: sent to the friend');
  const q = await (await cam.createBrowserContext()).newPage();
  q.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await q.setViewport({ width: 390, height: 844 });
  await q.goto(sent.url.replace(/^https?:\/\/[^/]+/, 'http://localhost:8768') + '&u=' + U(1));
  await q.waitForFunction(() => view === 'duel');
  await q.evaluate(() => duelQuit());
  await fake(q, U(2), [{ ...row, id: U(9), from_id: U(1), reply_ms: null, created_at: new Date().toISOString() }]);
  assert.deepStrictEqual(await q.evaluate(() => calls.find(c => c[1] === 'rpc/befriend')?.[2]), { other: U(1), my_name: 'a', other_name: 'Chris' }, 'izazov po računu: the link made friends');
  await q.evaluate(() => go('games'));
  await q.waitForSelector('#inbox .go', { visible: true });
  assert.deepStrictEqual(await q.evaluate(() => [...document.querySelectorAll('[data-new]')].map(e => e.hidden || e.textContent).join()), '1,1', 'izazov po računu: the number on Izazovi and on the Duel card');
  // Two or more on Igre stack up: the front one works, a tap on the stack unfolds it, Escape folds it.
  const stack = () => q.evaluate(() => [$('inbox').classList.contains('open'), [...$('inbox').querySelectorAll('li[data-k]')].map(li => +li.inert).join()]);
  await q.evaluate(() => { window.was = inboxRows; inboxRows = [...was, { ...was[0], id: 'two' }]; inboxShow(); });
  assert.deepStrictEqual(await stack(), [false, '0,1'], 'hrpa: folded');
  await q.evaluate(() => document.querySelector('#inbox li[data-k] .who').click());
  assert.deepStrictEqual(await stack(), [true, '0,0'], 'hrpa: unfolded');
  await q.keyboard.press('Escape');
  assert.deepStrictEqual(await stack(), [false, '0,1'], 'hrpa: folded again');
  await q.evaluate(() => { inboxRows = was; inboxShow(); });
  await q.evaluate(() => document.querySelector('#inbox .go').click());
  await q.waitForFunction(() => view === 'duel' && duelPhase === 'lobby');
  await q.click('#dGo');
  await q.waitForFunction(() => view === 'game' && task.duel && count.hidden && !paused, { timeout: 10000 });
  await q.evaluate(() => duel.givens.forEach((g, i) => { if (!g) { sel = i; setCell(duel.solution[i]); } }));
  await q.waitForFunction(() => view === 'duel' && duelPhase === 'end' && dGo.hidden && calls.some(c => c[0] === 'PATCH' && c[2].reply_ms > 0 && ghostRun(c[2].reply_steps, duelBlanks())), { timeout: 10000 });
  // A live duel makes friends too.
  await q.evaluate(u => { duel.foe = null; duelHear({ id: 'zzzzzz', u, name: 'Ana', round: duel.round, level: duel.level, givens: duel.givens.join('') }); }, U(3));
  await q.waitForFunction(u => calls.some(c => c[1] === 'rpc/befriend' && c[2].other === u && c[2].other_name === 'Ana'), { timeout: 10000 }, U(3));
  // The duel screen's friends: offline a challenge; online (answers a ping) also live, and the invitation arrives.
  await p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); duel = null; go('games'); duelBtn.click(); });
  await p.waitForFunction(() => dWho.children.length === 2 && dGo.textContent === 'Pošalji izazov' && dLater.hidden && dSub.textContent.startsWith('Marko'));
  await q.evaluate(u => { friends = [{ friend_id: u, name: 'Chris' }]; palConnect(); }, U(1));
  await p.waitForFunction(() => dGo.textContent === 'Igraj uživo' && !dLater.hidden && dWho.querySelector('.dav.on'), { timeout: 30000 });
  await p.evaluate(() => dGo.click());
  await q.waitForFunction(() => /Chris te zove uživo/.test(document.getElementById('inbox').textContent), { timeout: 10000 });
  await q.evaluate(() => { say(''); go('games'); });
  await q.evaluate(() => document.querySelector('#inbox .go').click());
  await q.waitForFunction(() => view === 'duel' && duelPhase === 'lobby');
  assert.strictEqual(await q.evaluate(() => duel.duel), await p.evaluate(() => duel.duel), 'prijatelji: live, the same duel');
  await p.evaluate(() => duelQuit());
  await q.evaluate(() => duelQuit());
  // "Pošalji izazov" there: solve a new one, it is sent by itself.
  await p.evaluate(() => { calls.length = 0; go('games'); duelBtn.click(); });
  await p.waitForFunction(() => view === 'duel' && duelPhase === 'new' && palCur);
  await p.evaluate(() => { duelCard(0, true); (dLater.hidden ? dGo : dLater).click(); });
  await p.waitForFunction(() => view === 'game' && task.challenge && task.log && task.level === 0);
  assert.deepStrictEqual(await p.evaluate(() => [hintBtn.hidden, candsBtn.hidden, techs.hidden, timer.hidden]), [true, true, true, false], 'prijatelji: an izazov is solved alone, like the daily');
  await p.evaluate(() => { const i = task.givens.indexOf(0); sel = i; setCell(task.solution[i]); });
  assert.strictEqual(await p.evaluate(() => inputs[task.givens.indexOf(0)].classList.contains('ok')), false, 'prijatelji: nothing judged');
  // Odustani: called off, an ordinary game; then once more, to send it.
  p.on('dialog', d => d.accept());
  await p.evaluate(() => giveUp.click());   // the starting toast lies over the name row
  assert.deepStrictEqual(await p.evaluate(() => ['challenge' in task, giveUp.hidden, view]), [false, true, 'game'], 'odustani: the challenge called off');
  assert.deepStrictEqual(await p.evaluate(() => [hintBtn.hidden, inputs[task.givens.indexOf(0)].classList.contains('ok')]), [false, true], 'odustani: the help is back');
  await p.evaluate(() => { go('games'); duelBtn.click(); });
  await p.waitForFunction(() => view === 'duel' && duelPhase === 'new' && palCur);
  await p.evaluate(() => { duelCard(1, true); (dLater.hidden ? dGo : dLater).click(); });
  await p.waitForFunction(() => view === 'game' && task.challenge && task.log);
  await p.evaluate(() => task.givens.forEach((g, i) => { if (!g) { sel = i; setCell(task.solution[i]); } }));
  await p.waitForFunction(() => solved.open && /Izazov poslan: Marko/.test(solvedText.textContent) && calls.some(c => c[0] === 'POST' && c[1] === 'challenges' && !c[2].steps.startsWith('_')), { timeout: 10000 });
  // Odustani from one sent to the account: out, and declined.
  await q.evaluate((g, s, id) => { calls.length = 0; duelGhost(g, solve(g)[0], s, 'Chris', id); dGo.click(); }, [...row.givens].map(Number), row.steps, U(8));
  await q.evaluate(() => { duel.start = Date.now(); });
  await q.waitForFunction(() => view === 'game' && task.duel && !giveUp.hidden && !paused, { timeout: 10000 });
  q.on('dialog', d => d.accept());
  await q.evaluate(() => giveUp.click());
  await q.waitForFunction(() => !duel && view === 'games' && calls.some(c => c[0] === 'PATCH' && c[2].reply_ms === -1), { timeout: 10000 });
  await fake(p, U(1), [{ ...row, id: U(9), from_id: U(1), reply_ms: row.ms + 60000, created_at: new Date().toISOString() }]);
  await p.evaluate(() => { friends.close?.(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); go('games'); });
  await p.waitForSelector('#inbox .x', { visible: true });
  assert.match(await p.evaluate(() => document.getElementById('inbox').textContent), /Marko: izazov riješenPobjeda!/, 'izazov po računu: the reply');
  assert.strictEqual(await p.evaluate(() => duelStats().find(x => x.name === 'Marko').won), 1, 'izazov po računu: counted');
  await p.click('#inbox .x');
  await p.waitForFunction(() => document.getElementById('inbox').hidden);
  // The screen: a score per level, what is new, the games, the race.
  const theirs = String(row.steps).replace(/^_/, ''), ago = h => new Date(Date.now() - h * 36e5).toISOString(), base = { ...row, from_id: U(1), created_at: ago(1), level: 1 };
  await p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); localStorage.duelLog = '{}'; });
  await fake(p, U(1), [{ ...base, id: U(4), reply_ms: row.ms + 60000, reply_steps: theirs }, { ...base, id: U(5), reply_ms: row.ms - 1000, created_at: ago(2) },
    { ...base, id: U(6), level: 2, reply_ms: null }, { ...base, id: U(7), level: 0, from_id: U(2), to_id: U(1), from_name: 'Marko', reply_ms: null }]);
  await p.evaluate(() => { duelLvl = 0; go('games'); duelBtn.click(); });
  const faces = () => p.evaluate(() => [...dCards.children].map(b => [b.querySelector('strong').textContent, b.querySelector('.dline').textContent]));
  await new Promise(r => setTimeout(r, 1200));   // the digit has rolled over
  assert.deepStrictEqual([await faces(), await p.evaluate(() => [duelLvl, dSub.textContent, dGo.textContent])],
    [[['vs', 'Novovrijeme 1:40'], ['1:1', '2 novaPogledaj rezultate'], ['vs', 'Čeka odgovor']], [1, 'Marko, ukupno 1 : 1', 'Revanš']], 'izazovi: opens on the news, a score per level');
  assert.ok(await p.evaluate(() => calls.filter(c => c[0] === 'PATCH' && c[2].seen).length) >= 2, 'izazovi: seen, both');
  assert.match(await p.evaluate(() => dInbox.innerText), /Marko te izaziva\s+Lagano/, 'izazovi: one to play, there too');
  await p.click('#dCards [aria-current="true"]');
  await new Promise(r => setTimeout(r, 300));   // the sheet slides in
  assert.deepStrictEqual(await p.evaluate(() => [dGames.open, dGamesT.textContent, [...dGamesL.children].map(li => [li.querySelector('.r').textContent, !!li.querySelector('.can'), !!li.querySelector('.mb')])]),
    [true, 'Marko ukupno 1 : 1', [['Čeka odgovor', false, true], ['NovoTi brže za 1:00', true, true], ['Novo' + 'Marko brže za 1,00\u00a0s', false, true]]], 'izazovi: the games, a race where both recordings are');
  await p.click('#dGamesL .can');
  await p.waitForFunction(() => dGamesL.querySelectorAll('.dlane .dav').length === 2 && /^\d+:\d\d$/.test(dGamesL.querySelector('.can .r').textContent));
  await p.waitForFunction(() => /^Izjednačeno$|stanka|sporije/.test(dGamesL.querySelector('.can .r').textContent), { timeout: 15000 });
  await p.waitForFunction(() => !dGamesL.querySelector('.drace') && dGamesL.querySelector('.can .r').textContent === 'NovoTi brže za 1:00', { timeout: 5000 });
  assert.deepStrictEqual(await p.evaluate(() => {   // why it was lost: the slower one's longest stop
    const li = document.createElement('div'), t = document.createElement('span'), r = document.createElement('span'), keep = window.matchMedia;
    li.innerHTML = ''; t.className = 't'; r.className = 'r'; li.append(t, r); document.body.append(li);
    window.matchMedia = () => ({ matches: true });   // reduced motion: the end at once
    const zeros = '0'.repeat(3) + '1'.repeat(78), steps = (...at) => ghostSteps([...zeros].map(Number), at.map((ms, i) => [i, 1, ms]));
    li.game = { givens: zeros, mine: steps(10000, 20000, 30000), his: steps(5000, 65000, 70000), ms: 30000, foeMs: 70000, foe: 'Ana' };
    raceRun(li);
    const out = [r.textContent, li.querySelectorAll('.lead').length, li.querySelector('.lead').textContent];
    stopRace(); li.remove(); window.matchMedia = keep;
    return out;
  }), ['Ana: stanka 1:00 na 2. polju', 1, 'T'], 'utrka: the reason');
  await p.evaluate(() => dGames.close());
  await p.keyboard.press('ArrowRight');
  assert.deepStrictEqual(await p.evaluate(() => [duelLvl, dGo.textContent !== 'Revanš']), [2, true], 'izazovi: arrows');
  await p.click('#dMore');
  assert.ok(await p.evaluate(() => dNameS.open && dName.value === 'Chris'), 'izazovi: my name in ⋯');
  await p.evaluate(() => dNameS.close());
  // By username (notes/username.sql): choose one, 3 letters suggest, a friend is that friend, a stranger gets a
  // challenge by name, and only one waits.
  await p.evaluate(() => {
    const f = window.fetch;
    window.users = [{ username: 'marko_99', friend_id: friends[0].friend_id }, { username: 'marina', friend_id: null }];
    window.mine = [];
    window.fetch = async (u, o = {}) => {
      const body = o.body && JSON.parse(o.body), reply = v => new Response(JSON.stringify(v), { status: 200 });
      if (u.includes('/usernames')) { if (o.method) { mine = [{ username: body.username }]; calls.push(['POST', 'usernames', body]); } return reply(mine); }
      if (u.includes('/rpc/find_users')) { calls.push(['POST', 'find', body]); return reply(users.filter(x => x.username.startsWith(body.q))); }
      if (u.includes('/rpc/send_challenge')) { calls.push(['POST', 'send', body]); return reply('ok'); }
      return f(u, o);
    };
    calls.length = 0;
    return inbox();
  });
  const pause = () => new Promise(r => setTimeout(r, 400));
  await p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); go('games'); duelBtn.click(); });
  await p.evaluate(() => [...dWho.children].at(-1).click());
  await p.click('#dQ');
  assert.ok(await p.evaluate(() => dUser.open), 'username: none yet, choose one first');
  await p.type('#dUserIn', 'marina');
  await pause();
  assert.deepStrictEqual(await p.evaluate(() => [dUserSay.textContent, dUserSave.disabled]), ['Zauzet, probaj drugi', true], 'username: taken');
  await p.type('#dUserIn', '_5');
  await pause();
  await p.click('#dUserSave');
  await p.waitForFunction(() => !dUser.open && myUser === 'marina_5');
  await p.click('#dQ');
  await p.type('#dQ', 'ma');
  await pause();
  assert.deepStrictEqual(await p.evaluate(() => [calls.some(c => c[1] === 'find' && c[2].q === 'ma'), dSug.classList.contains('open'), duel, getComputedStyle(dGo).display]),
    [false, false, null, 'none'], 'username: nothing under 3 letters; on a phone the field goes up');
  await p.type('#dQ', 'r');
  await p.waitForFunction(() => dSug.classList.contains('open') && dSug.children.length === 2);
  await p.keyboard.press('ArrowDown');
  assert.strictEqual(await p.evaluate(() => dQ.getAttribute('aria-activedescendant')), 'sug1', 'username: arrows');
  await p.keyboard.press('Enter');
  assert.deepStrictEqual(await p.evaluate(() => [found, dQ.value, dSub.textContent, dGo.textContent, dCards.children[1].querySelector('.foe .n').textContent, getComputedStyle(dGo).display !== 'none']),
    ['marina', 'marina', 'marina: još niste igrali', 'Pošalji izazov', 'marina', true], 'username: picked, on the card');
  await p.click('#dQX');
  await p.type('#dQ', 'xyz');
  await p.waitForFunction(() => /Nitko nema taj username/.test(dSug.textContent) && dGo.textContent === 'Pošalji poziv');
  await p.click('#dQX');
  await p.type('#dQ', 'marko');
  await p.waitForFunction(() => dSug.classList.contains('open') && /Prijatelj: Marko, \d : \d/.test(dSug.textContent));
  await p.click('#sug0');
  assert.deepStrictEqual(await p.evaluate(() => [found, palCur === friends[0].friend_id, getComputedStyle(dFind).visibility]), ['', true, 'hidden'], 'username: a friend is that friend');
  await p.evaluate(() => [...dWho.children].at(-1).click());
  await p.click('#dQ');
  await p.type('#dQ', 'mari');
  await p.waitForFunction(() => dSug.classList.contains('open') && dSug.children.length === 1);
  await p.click('#sug0');
  await p.click('#dGo');
  await p.waitForFunction(() => view === 'game' && task.challenge?.to_user === 'marina' && !task.challenge.to_id);
  await new Promise(r => setTimeout(r, 1200));   // some time on the clock
  await p.evaluate(() => inputs.forEach((x, i) => { if (!task.givens[i]) { sel = i; setCell(task.solution[i]); } }));
  await p.waitForFunction(() => solved.open && /Izazov poslan: marina/.test(solvedText.textContent), { timeout: 10000 });
  assert.deepStrictEqual(await p.evaluate(() => { const b = calls.find(c => c[1] === 'send')[2]; return [b.to_username, b.p_givens.length, b.p_ms > 0, localStorage.sudokuSends]; }), ['marina', 81, true, '{}'], 'username: sent by name');
  await p.evaluate(() => { solved.close(); go('games'); duelBtn.click(); sentRows = [{ to_name: 'marina', to_id: 'x', level: 1 }]; found = 'marina'; palSel = ''; palAuto = false; palsSig = ''; duelShow(); });
  assert.deepStrictEqual(await p.evaluate(() => [dGo.textContent, dGo.disabled]), ['Čeka odgovor', true], 'username: one challenge waits');
  await p.evaluate(() => { found = ''; sentRows = []; });
  // A server without reply_steps (400): the time goes alone.
  await q.evaluate(async id => {
    const f = window.fetch;
    window.fetch = (u, o = {}) => o.method === 'PATCH' && /reply_steps/.test(o.body) ? Promise.resolve(new Response('{}', { status: 400 })) : f(u, o);
    calls.length = 0;
    localStorage.sudokuReplies = JSON.stringify({ [id]: { ms: 5000, steps: '1.2' } });
    await inbox();
  }, U(9));
  assert.deepStrictEqual(await q.evaluate(() => [calls.find(c => c[0] === 'PATCH')[2], localStorage.sudokuReplies]), [{ reply_ms: 5000 }, '{}'], 'izazov po računu: an older server');
  await q.browserContext().close();
  await ctx.close();
  console.log('izazov: link, recording, race, result, bad link; by account: friend, send, card, reply, by username');
  console.log('analiza: replay, mistake, long stop, end');
  }

    // Duel: two players in separate storage, the socket faked through node: invite link, both ready, the race, a
  // winner and both logs, a reload mid-race, a rematch.
  const players = [], room = async () => {
    const ctx = await cam.createBrowserContext(), p = await ctx.newPage(), i = players.length;
    players.push({ ctx, p });
    p.on('pageerror', e => console.log('PAGE ERROR', e.message));
    await p.exposeFunction('wire', s => players.forEach((o, j) => j !== i && o.p.evaluate(s => window.sock?.onmessage({ data: s }), s).catch(() => {})));
    await p.evaluateOnNewDocument(() => {
      window.WebSocket = class { constructor() { this.readyState = 1; window.sock = this; setTimeout(() => this.onopen?.()); }
        send(s) { if (JSON.parse(s).event === 'broadcast') wire(s); } close() {} };
      navigator.share = async d => { window.shared = d.url; };
    });
    await p.setViewport({ width: 390, height: 844 });
    return p;
  };
  const A = await room(), B = await room();
  await A.goto('http://localhost:8768/');
  await A.evaluate(() => { localStorage.duelName = 'Chris'; go('games'); });
  await A.reload();
  await A.$eval('#duelBtn', b => b.click());
  await A.evaluate(() => duelCard(0, true));
  await A.click('#dGo');
  await A.waitForFunction(() => window.shared);
  const invite = await A.evaluate(() => window.shared);
  assert.ok(/\?s=[0-9a-z]+&vs=L[A-Z0-9]{5}$/.test(invite), 'duel: the invite link ' + invite);
  await B.goto('http://localhost:8768/');
  await B.evaluate(() => localStorage.duelName = 'Ana');
  await B.goto(invite.replace(/^https?:\/\/[^/]+/, 'http://localhost:8768'));
  await A.waitForFunction(() => document.querySelector('#dCard .foe .n')?.textContent === 'Ana');
  await B.waitForFunction(() => document.querySelector('#dCard .foe .n')?.textContent === 'Chris');
  await A.click('#dGo');
  await B.click('#dGo');
  for (const p of players.map(o => o.p)) await p.waitForFunction(() => view === 'game' && task.duel && !count.hidden);
  assert.deepStrictEqual(await A.evaluate(() => [document.querySelector('#hintBtn').hidden, moreBtn.hidden, pauseBtn.hidden, paused]), [true, true, true, true], 'duel: solo, no pause, waiting');
  for (const p of [A, B]) await p.waitForFunction(() => count.hidden && !paused, { timeout: 10000 });
  assert.strictEqual(await A.evaluate(() => task.givens.join('')), await B.evaluate(() => task.givens.join('')), 'duel: the same sudoku');
  const fill = (p, n) => p.evaluate(n => { let left = n; for (let i = 0; i < 81 && left; i++) if (!task.givens[i] && !inputs[i].value) { pick(i); setCell(task.solution[i]); left--; } }, n);
  await fill(B, 5);
  // Očisti: a row asks first, a quick second tap is not a yes; digits, notes or everything; Poništi brings it back.
  const left = () => B.evaluate(() => [inputs.filter((x, i) => x.value && !task.givens[i]).length, notes.flat().length, clearMenu.hidden]);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const open = async () => { await B.click('#clearBtn'); await wait(250); };
  const tap = async k => { await B.click(`#clearMenu [data-clear="${k}"]`); await wait(400); };
  await B.evaluate(() => { const k = inputs.findIndex((x, i) => !x.value && !task.givens[i]); noting = true; pick(k); setCell(1); setCell(9); noting = false; pick(null); });
  await B.setViewport({ width: 360, height: 730 });
  assert.ok(await B.evaluate(() => clearMenu.hidden && document.documentElement.scrollHeight <= innerHeight), 'duel on a 360×730 phone: no scroll, the closed Očisti menu included');
  await B.setViewport({ width: 390, height: 844 });
  await open();
  assert.deepStrictEqual(await B.evaluate(() => [...clearMenu.children].map(x => x.innerText.replace(/\s+/g, ' '))),
    ['Sve brojevi i bilješke', 'Brojevi 5 brojeva, bilješke ostaju', 'Bilješke 2 bilješke, brojevi ostaju'], 'očisti: the menu');
  await B.click('#clearMenu [data-clear="notes"]');
  await B.click('#clearMenu [data-clear="notes"]');
  assert.deepStrictEqual(await left(), [5, 2, false], 'očisti: a double tap clears nothing');
  assert.match(await B.evaluate(() => clearMenu.children[2].innerText), /Obriši 2 bilješke\?/, 'očisti: it asks, with the count');
  await wait(400);
  await tap('notes');
  assert.deepStrictEqual(await left(), [5, 0, true], 'očisti: the notes only');
  await B.click('#undoBtn');
  assert.deepStrictEqual(await left(), [5, 2, true], 'očisti: Poništi, the notes back');
  await open(); await tap('digits'); await tap('digits');
  assert.deepStrictEqual(await left(), [0, 2, true], 'očisti: the digits only');
  await B.click('#undoBtn');
  assert.deepStrictEqual(await left(), [5, 2, true], 'očisti: Poništi, the digits back');
  await open(); await tap('notes'); await wait(4000);
  assert.strictEqual(await B.evaluate(() => clearMenu.querySelectorAll('.ask').length), 0, 'očisti: the question goes after 4 s');
  await B.keyboard.press('Escape');
  assert.deepStrictEqual(await left(), [5, 2, true], 'očisti: Esc closes');
  await open(); await B.click('#timer');
  assert.ok(await B.evaluate(() => clearMenu.hidden), 'očisti: a tap elsewhere closes');
  await open(); await tap('all'); await tap('all');
  assert.deepStrictEqual(await left(), [0, 0, true], 'očisti: everything');
  await A.waitForFunction(() => /^0\//.test(race.children[1].querySelector('b').textContent));
  await fill(B, 5);
  await A.waitForFunction(() => /^5\//.test(race.children[1].querySelector('b').textContent));
  await B.reload();
  await B.waitForFunction(() => view === 'game' && task.duel && inputs.filter((x, i) => x.value && !task.givens[i]).length === 5);
  await fill(A, 81);
  await A.waitForFunction(() => view === 'duel' && dHead.textContent === 'Prvi na cilju!', { timeout: 10000 });
  await B.waitForFunction(() => /\d:\d\d/.test(race.children[1].querySelector('b').textContent));
  await fill(B, 81);
  await B.waitForFunction(() => view === 'duel' && dHead.textContent === 'Chris: brže', { timeout: 10000 });
  await A.waitForFunction(() => dHead.textContent === 'Pobjeda!');
  const log = p => p.evaluate(() => Object.values(JSON.parse(localStorage.duelLog)).map(e => [e.foe, e.ms < e.foeMs, e.ms > 0 && e.foeMs > 0]));
  assert.deepStrictEqual([await log(A), await log(B)], [[['Ana', true, true]], [['Chris', false, true]]], 'duel: both logs');
  await A.click('#dAnalysis');
  assert.ok(await A.evaluate(() => analysis.open && +aRange.max >= duelBlanks() && aGrid.children.length === 81), 'duel: Analiza of my own solve');
  await A.click('#aClose');
  for (const p of [A, B]) await p.waitForFunction(() => dCard.querySelector('.dline').textContent.includes('brže za') && !dCard.querySelector('.dg i'));
  const score = p => p.evaluate(() => [dSub.textContent, dCard.querySelector('strong').textContent, !!dCard.querySelector('.can')]);
  assert.deepStrictEqual([await score(A), await score(B)], [['Ana, ukupno 1 : 0', '1:0', true], ['Chris, ukupno 0 : 1', '0:1', true]], 'duel: the score on the end card, and a race');
  assert.deepStrictEqual(await A.evaluate(() => [localStorage.sudokuTask ?? null, (JSON.parse(localStorage.sudokuHistory || '[]')).length]), [null, 0], 'duel: not a task, not in Povijest');
  const first = await A.evaluate(() => duel.givens.join(''));
  await B.click('#dGo');
  await A.waitForFunction(() => view === 'duel' && duelPhase === 'lobby' && duel.round === 1);
  assert.notStrictEqual(await A.evaluate(() => duel.givens.join('')), first, 'duel: a rematch has a new sudoku');
  await A.click('#dGo');
  for (const p of [A, B]) await p.waitForFunction(() => view === 'game' && task.duel && task.round === 1);
  await A.click('#backBtn');
  await A.$eval('#duelBtn', b => b.click());
  assert.ok(await A.evaluate(() => view === 'game' && !!task.duel), 'duel: left and back');
  await A.evaluate(() => duelQuit());
  assert.deepStrictEqual(await A.evaluate(() => [view, duel, sessionStorage.sudokuDuel ?? null, race.hidden]), ['games', null, null, true], 'duel: quit');
  // The friends' list: by name, whatever its case; unfinished = lost, only mine = won, equal times = neither.
  await A.evaluate(() => { localStorage.duelLog = JSON.stringify({ a: { at: 1, foe: 'ana', ms: 5, foeMs: 9 }, b: { at: 3, foe: 'Ana', ms: null, foeMs: 9 }, c: { at: 2, foe: 'Ana', ms: 7, foeMs: 7 },
    d: { at: 4, foe: 'Marko', ms: 8, foeMs: null } }); });
  await A.$eval('#duelBtn', b => b.click());
  await A.click('#dAll');
  assert.deepStrictEqual(await A.evaluate(() => [...dList.children].map(li => [li.querySelector('.t b').textContent, li.querySelector('.n').textContent, /(\d+) duel/.exec(li.textContent)[1]])),
    [['Marko', '1 : 0', '1'], ['Ana', '1 : 1', '3']], 'duel: the friends list');
  await A.evaluate(() => { dFriends.close(); duelCard(0, true); });
  // The code: typed instead of the link; both make the same sudoku from it.
  // The fake socket has no channels: B leaves the old duel first, or its state would reach A's new one.
  await B.evaluate(() => duelQuit());
  await A.click('#dGo');
  await A.waitForFunction(() => view === 'duel' && duelPhase === 'lobby');
  const code = await A.evaluate(() => dKod.textContent);
  assert.ok(/^L[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{5}$/.test(code), 'duel: the code ' + code);
  await B.$eval('#duelBtn', b => b.click());
  assert.deepStrictEqual(await B.evaluate(() => [dJoin.open, dHave.hidden]), [false, false], 'duel: the code field is closed');
  await B.click('#dHave');
  assert.ok(await B.evaluate(() => dJoin.open && dJoinGo.disabled), 'duel: Imam kod opens the field, Pridruži se locked');
  await new Promise(r => setTimeout(r, 300));   // the sheet slides in
  await B.type('#dCode', 'xk7m2q');
  assert.deepStrictEqual(await B.evaluate(() => [dCode.value, dSay.textContent, dJoinGo.disabled, dCode.classList.contains('bad')]), ['XK7M2Q', 'Taj kod ne postoji', true, true], 'duel: a wrong code');
  await B.evaluate(() => { dCode.value = ''; });
  await B.type('#dCode', code.toLowerCase());
  assert.deepStrictEqual(await B.evaluate(() => [dSay.textContent, dJoinGo.disabled]), ['Lagano sudoku', false], 'duel: a good code');
  await B.click('#dJoinGo');
  await B.waitForFunction(() => view === 'duel' && duelPhase === 'lobby' && duel.start === null);
  await A.waitForFunction(() => document.querySelector('#dCard .foe .n')?.textContent === 'Ana');
  assert.strictEqual(await A.evaluate(() => duel.givens.join('')), await B.evaluate(() => duel.givens.join('')), 'duel: the same sudoku from the code');
  assert.strictEqual(await B.evaluate(() => dKod.textContent), code, 'duel: the code in both rooms');
  // Watching: the one who is done sees the other's board live; nothing was sent before that.
  await A.click('#dGo');
  await B.click('#dGo');
  for (const p of [A, B]) await p.waitForFunction(() => view === 'game' && task.duel && count.hidden && !paused, { timeout: 15000 });
  assert.strictEqual(await B.evaluate(() => duel.foe.values), null, 'duel: no board sent during the race');
  await fill(A, 5);
  await fill(B, 81);
  await B.waitForFunction(() => view === 'duel' && dHead.textContent === 'Prvi na cilju!', { timeout: 10000 });
  await B.waitForFunction(() => !dWatch.hidden);
  await B.click('#dWatch');
  assert.deepStrictEqual(await B.evaluate(() => [dWatchCard.hidden, dCard.hidden, dGo.hidden, dWBack.hidden, dWN.textContent.startsWith('5 od '), dWLive.textContent]), [false, true, true, false, true, 'Uživo'], 'duel: the watch screen');
  const cells = p => p.evaluate(() => [...dWGrid.children].map(e => e.textContent).join(''));
  const mine = p => p.evaluate(() => [...inputs].map(x => x.value || '').join(''));
  assert.strictEqual(await cells(B), await mine(A), 'duel: the watched board is the friend\'s');
  await fill(A, 3);
  await B.waitForFunction(() => dWN.textContent.startsWith('8 od '));
  assert.strictEqual(await cells(B), await mine(A), 'duel: the watched board follows');
  // Their pencil notes are watched too.
  const noted = await A.evaluate(() => { const k = [...inputs].findIndex((x, i) => !x.value && !task.givens[i]); noting = true; pick(k); setCell(1); setCell(9); noting = false; pick(null); return k; });
  await B.waitForFunction(k => dWGrid.children[k].className === 'n' && dWGrid.children[k].textContent === '19', {}, noted);
  // And the digit they have picked.
  await A.evaluate(() => arm(9));
  await B.waitForFunction(() => dWPad.children[8].className === 'on' && dWGrid.querySelector('span.hit')?.textContent === '9');
  await A.evaluate(() => arm(0));
  await B.waitForFunction(() => !dWPad.querySelector('.on'));
  assert.match(await B.evaluate(() => dWClock.textContent), /^\d+:\d\d,\d\d$/, 'duel: the clock in hundredths');
  // Compared with mine: my solved board beside theirs.
  await B.click('#dWCmp');
  assert.deepStrictEqual(await B.evaluate(() => [dWMine.hidden, dWCmp.textContent, [...dWSol.children].map(e => e.textContent).join('') === duel.solution.join('')]), [false, 'Sakrij moje rješenje', true], 'duel: compare with mine');
  await B.click('#dWCmp');
  assert.ok(await B.evaluate(() => dWMine.hidden && dWCap.hidden), 'duel: compare closed');
  await B.click('#dWBack');
  assert.deepStrictEqual(await B.evaluate(() => [dCard.hidden, dGo.hidden, dWatchCard.hidden, dWatch.hidden]), [false, false, true, false], 'duel: back to the result');
  await B.click('#dWatch');
  await fill(A, 81);
  await B.waitForFunction(() => view === 'duel' && dWatchCard.hidden && duelPhase === 'end' && dHead.textContent === 'Pobjeda!', { timeout: 10000 });
  for (const o of players) await o.ctx.close();
  console.log('duel: invite link, code, watch, notes, picked digit, clear board, compare, hundredths, lobby, countdown, race, reload, winner, logs, rematch, quit');
  }
  // Refresh stays put: the screens that used to fall back to Igre or to today, a solved board, a sudoku being typed in.
  {
  const r = await cam.newPage();
  await r.goto('http://localhost:8768/');
  const where = () => r.evaluate(() => [view, dayOn || dayKey(), homePick, view === 'game' ? inputs.map(x => x.value || 0).join('') : ''].join());
  const stays = async (name, f) => {
    await r.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await r.reload();
    await r.evaluate(f);
    const was = await where();
    await r.reload();
    assert.strictEqual(await where(), was, 'refresh: ' + name);
  };
  await stays('an older day', () => { home('sud'); $('modeDaily').click(); $('cal').querySelector('[data-m="-1"]').click(); $('cal').querySelector('.day:not(:disabled)').click(); });
  await stays('Ljestvica', () => { home('min'); go('lead'); });
  await stays('Izazovi', () => { go('games'); $('duelBtn').click(); });
  await stays('a solved game', () => { startGame(makeDaily('rx', 0), 0); task.values = task.solution.join(''); task.solvedAt = Date.now(); restore(task); showTask(); saveState(); });
  await stays('a sudoku being typed in', () => { $('manualBtn').click(); inputs[0].value = '5'; inputs[0].className = 'given'; });
  await r.close();
  console.log('refresh: older day, Ljestvica, Izazovi, solved board and a typed-in draft stay');
  }
  // The sudoku screens on an S24 (361×733): what is typed shows, and nothing scrolls or runs under a button. No class of
  // another part of the page may hide a cell (30. 12. 2026: the home's .ok did).
  {
  const p = await (await cam.createBrowserContext()).newPage(), wait = ms => new Promise(r => setTimeout(r, ms));
  p.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await p.setViewport({ width: 361, height: 733 });
  await p.goto('http://localhost:8768/');
  const over = () => p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  assert.deepStrictEqual(await p.evaluate(() => {
    const at = () => inputs.map(x => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.width > 0].map(Math.round).join(); }).join(' ');
    startGame(makeDaily('s24', 1), 1);
    const was = at(), out = [];
    for (const c of ['ok', 'wrong', 'maybe', 'hint', 'area', 'focus', 'same', 'low', 'entry', 'bad']) { inputs.forEach(x => x.classList.add(c)); if (at() !== was) out.push(c); inputs.forEach(x => x.classList.remove(c)); }
    task.givens.forEach((g, i) => { if (!g && inputs.filter(x => x.value).length < 60) { sel = i; setCell(task.solution[i]); } });
    return [out, at() === was, inputs.filter(x => x.classList.contains('ok')).length > 9];
  }), [[], true, true], 's24: every cell stays in its place, right digits too');
  // the pause with two rows of techniques
  await p.evaluate(() => { startGame(makeDrill(['xWing', 'yWing']), 2, { drill: ['xWing', 'yWing'] }); say(''); pause(true); });
  assert.deepStrictEqual([await over(), await p.evaluate(() => techs.offsetHeight > 40 && veilNote.getBoundingClientRect().bottom <= tools.getBoundingClientRect().top)], [0, true], 's24: the pause pushes nothing');
  // the scan's message leaves the board readable
  assert.ok(await p.evaluate(() => { pause(false); clearBoard(); showTask(); go('game'); say('Plavo = rukom, žuto = nesigurno, crveno = duplikat. Ispravi, pa *Provjeri moje brojeve*.', Infinity);
    const t = toast.offsetTop; return t >= grid.getBoundingClientRect().bottom && t + toast.offsetHeight <= tools.getBoundingClientRect().top; }), 's24: the message under the board');
  // an older day, challenges on Igre and on Izazovi
  const rows = n => p.evaluate(n => {
    friends = [{ friend_id: 'f', name: 'Maksimilijana_Petra1' }];
    inboxRows = Array.from({ length: n }, (_, i) => ({ id: 'r' + i, from_id: 'f', to_id: 'me', from_name: 'Maksimilijana_Petra1', to_name: 'Ti', level: 1, ms: 754000, givens: '', reply_ms: null }));
    window.inbox = async () => {};
    inboxShow();
  }, n);
  const day = back => p.evaluate(back => { const d = new Date(); d.setDate(d.getDate() - back); homeCal = !!back; dayOn = dayKey(d); pickGame('sud'); go('games'); }, back), fits = [];
  for (const n of [0, 1, 3]) for (const back of [0, 3]) { await rows(n); await day(back); await wait(100); fits.push(await over()); }
  assert.deepStrictEqual(fits, [0, 0, 0, 0, 0, 0], 's24: Igre fits with the note and the challenges');
  await rows(1);
  await p.evaluate(() => { localStorage.sudokuName = 'Ti'; go('duel'); }); await wait(300);
  assert.strictEqual(await over(), 0, 's24: Izazovi fits with one to play');
  assert.ok(await p.evaluate(() => dInbox.querySelector('.who b').getBoundingClientRect().right <= dInbox.querySelector('.go').getBoundingClientRect().left), 's24: a long name ends before the button');
  // the solved card: its buttons at hand however long the Ljestvica
  await p.evaluate(() => { solved.className = ''; lboard.hidden = false; lbList.replaceChildren(...Array.from({ length: 14 }, () => Object.assign(document.createElement('li'), { innerHTML: '<span>1</span><span>Ana</span><span>1:00</span>' }))); solved.showModal(); });
  await wait(400);
  assert.deepStrictEqual(await p.evaluate(() => { solved.scrollTop = 0; const r = solved.querySelector('.row').getBoundingClientRect(), d = solved.getBoundingClientRect(), k = solved.querySelector('.tick').getBoundingClientRect();
    return [solved.scrollHeight > solved.clientHeight, r.bottom <= d.bottom, Math.abs(k.left + k.right - d.left - d.right) < 2]; }), [true, true, true], 's24: the card\'s buttons in sight, the tick in the middle');
  await p.browserContext().close();
  console.log('s24: cells in place, pause, message, older day, challenges, long name, solved card');
  }
  {   // Rekordi i statistika (stats.js): signed out nothing, signed in my numbers and the friends' best dailies.
  const c = await cam.createBrowserContext(), p = await c.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.setViewport({ width: 390, height: 780 });
  await p.goto('http://localhost:8768/');
  assert.strictEqual(await p.evaluate(() => { go('stats'); return view; }), 'games', 'stats: not without signing in');
  const got = await p.evaluate(async () => {
    const day = back => { const d = new Date(); d.setDate(d.getDate() - back); return dayKey(d); };
    localStorage.sudokuAuth = JSON.stringify({ id: 'me', email: 'ti@primjer.hr', access: 'x', refresh: 'x', exp: Date.now() + 36e5 });
    localStorage.sudokuDailyDone = JSON.stringify({ [day(3) + '/1']: { ms: 300000 }, [day(2) + '/1']: { ms: 250000 }, [day(0) + '/1']: { ms: 239000 } });
    localStorage.duelLog = JSON.stringify({ a: { at: 1, level: 1, foe: 'Ana', ms: 100000, foeMs: 90000, help: true }, b: { at: 2, level: 1, foe: 'Ana', ms: 260000, foeMs: 270000 } });
    social = async path => ({ ok: true, json: async () => path.startsWith('friends') ? [{ friend_id: 'a', name: 'Aleksandra-Marija Kovačević-Horvatinčić' }]
      : [{ user_id: 'a', level: 1, ms: 224000 }] });
    go('stats');
    await new Promise(r => setTimeout(r, 100));
    return { cards: [...stCards.children].map(c => c.querySelector('b').textContent), score: stScore.textContent, place: stPlace.textContent,
      line: recordsLine(await friendRecords()), wide: document.documentElement.scrollWidth - innerWidth };
  });
  assert.deepStrictEqual(got, { cards: ['4', '3:59', '4:22', '2'], score: '1 : 1', place: '2. od 2', line: 'Srednje: fali ti 15\u00a0s', wide: 0 }, 'stats: the numbers');
  assert.deepStrictEqual(errors, [], 'stats: no page errors');
  await c.close();
  console.log('stats: signed in only, counts, records among friends, no sideways scroll');
  }
  await cam.close(); fs.unlinkSync(mjpeg); server.close();
  console.log('ALL OK');
})().catch(e => { console.error(e.message); process.exit(1); });
