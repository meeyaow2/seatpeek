// Browser checks. Needs Playwright with Chromium; axe-core is optional (AXE=path/to/axe.min.js).
// Run everything with "npm run test:browser", or name groups: "npm run test:browser -- music compare".
// YouTube is replaced by a stand-in player, so these checks do NOT prove that real songs play.
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((request, response) => {
  let file = path.join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname)); if (file.endsWith(path.sep)) file += 'index.html';
  fs.readFile(file, (error, body) => { response.writeHead(error ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain' }); response.end(body); });
});
const PLAYER = `window.calls=[];window.YT={PlayerState:{ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5},Player:class{
  constructor(id,o){this.o=o;this.t=0;window.players=(window.players||0)+1;const f=document.createElement('iframe');f.title='Stand-in player';f.srcdoc='x';document.getElementById(id).replaceWith(f);window.frame0=f;setTimeout(()=>o.events.onReady({}),30)}
  say(data,call){if(call)calls.push(call);this.o.events.onStateChange({data})} loadVideoById(id){this.t=0;this.say(1,'load '+id)} cueVideoById(){this.say(5)} playVideo(){this.say(1,'play')} pauseVideo(){this.say(2,'pause')} stopVideo(){this.say(5,'stop')} getCurrentTime(){return this.t} seekTo(t){this.t=t} unMute(){} destroy(){calls.push('destroy')}}};onYouTubeIframeAPIReady()`;

let browser, base; const desk = { viewport: { width: 1280, height: 900 } }, phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
async function open(query = '', options = {}, before) {
  const context = await browser.newContext({ ...desk, ...options }), page = await context.newPage(); page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.route(/fonts\.g/, route => route.abort()); await page.route(/youtube\.com\/iframe_api/, route => route.fulfill({ contentType: 'text/javascript', body: PLAYER }));
  if (before) await before(page, context);
  await page.goto(base + 'dist/index.html' + query); return page;
}
const ready = page => page.waitForFunction(() => window.seatpeekStats && !document.getElementById('arena').hidden);
const text = (page, selector) => page.locator(selector).innerText();
const settled = page => page.waitForFunction(() => { const s = window.seatpeekStats(); return !s.moving && !s.running; }, null, { timeout: 60000 });
const pick = async (page, id) => { await page.fill('#section', id); await page.press('#section', 'Enter'); };

const groups = {
  async music() {
    const page = await open('?view=plan&zone=211'); await page.waitForFunction(() => document.getElementById('selection').textContent === 'Section 211');
    const tab = () => page.evaluate(() => { const box = document.getElementById('soundtrack-tab'), { width, height } = box.getBoundingClientRect(); return { says: box.textContent.replace(/\s+/g, ' ').trim(), phase: box.dataset.phase, width, height }; });
    const before = await tab(); assert.equal(before.says, 'Music Open player'); assert.ok(before.height >= 44);
    await page.click('#soundtrack-tab'); await page.waitForFunction(() => window.players === 1); await page.waitForTimeout(100); await page.click('#soundtrack-play');
    await page.evaluate(() => { frame0.id = 'first'; calls.length = 0; });
    await page.click('#playlist-minimise'); assert.equal(await page.isVisible('#soundtrack-tab'), true); const song = await page.evaluate(() => document.getElementById('playlist-title').textContent);
    assert.equal((await tab()).says, `Music Playing ${song}`); assert.equal(await page.evaluate(() => document.getElementById('soundtrack-tab').getAnimations({ subtree: true }).length), 0, 'nothing keeps moving');
    await page.selectOption('#venue', 'national-stadium'); await page.waitForFunction(() => /national-stadium/.test(location.search));
    await page.selectOption('#layout', 'national-centre-stage'); await page.waitForFunction(() => /centre/.test(location.search));
    await pick(page, '112'); await page.click('#add-compare'); await pick(page, '425'); await page.click('#add-compare'); await page.click('#compare-clear'); await page.click('#favourite');
    await page.click('#soundtrack-tab'); await page.click('#music-close'); await page.click('#soundtrack-tab');
    assert.deepEqual(await page.evaluate(() => [calls, window.players, document.querySelectorAll('#first').length]), [[], 1, 1], 'nothing touched the player');
    const box = await page.locator('#soundtrack-panel').boundingBox(); assert.ok(box.x + box.width > 1240 && box.y + box.height > 860, 'bottom right');
    await page.click('#playlist-stop'); assert.deepEqual(await page.evaluate(() => calls), ['stop']); assert.match((await tab()).says, /^Music Stopped/);
    await page.click('#crowd-show'); assert.equal(await page.evaluate(() => window.players), 1); assert.deepEqual(page.errors, []);
  },
  async tab() {
    for (const width of [320, 390, 1280]) {
      const page = await open('?view=plan&zone=211', width < 700 ? { ...phone, viewport: { width, height: 700 } } : desk); await page.waitForSelector('#add-compare:visible');
      const look = () => page.evaluate(() => { const tab = document.getElementById('soundtrack-tab'), seen = id => { const box = tab.querySelector(id).getBoundingClientRect(); return box.width > 5 && getComputedStyle(tab.querySelector(id)).clipPath === 'none'; }, { width, height, right } = tab.getBoundingClientRect(), fits = id => { const item = tab.querySelector(id); return item.scrollWidth <= item.clientWidth + 1 || getComputedStyle(item).display === 'inline'; }; return { music: seen('.tab-music'), state: seen('.tab-state'), title: seen('.tab-title'), cut: (seen('.tab-state') && !fits('.tab-state')) || tab.scrollWidth > tab.clientWidth + 1, width, height, right }; });
      const check = (view, title) => { assert.ok(width < 700 ? view.music : view.music || view.state, `${width} label`); assert.equal(view.title, title); assert.ok(!view.cut && view.height >= 44 && view.width <= 300 && view.right <= width, `${width} ${JSON.stringify(view)}`); };
      check(await look(), false);
      await page.click('#soundtrack-tab'); await page.waitForFunction(() => window.players === 1); await page.waitForTimeout(100); await page.click('#soundtrack-play'); await page.click('#playlist-minimise'); check(await look(), true);
      assert.equal(await text(page, '#tab-state'), 'Playing'); await page.click('#soundtrack-tab'); await page.click('#soundtrack-play'); await page.click('#music-close'); assert.equal(await text(page, '#tab-state'), 'Paused'); check(await look(), true);
      // Scrolled to the end, nothing useful is left under the tab.
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(200);
      assert.deepEqual(await page.evaluate(() => { const a = document.getElementById('soundtrack-tab').getBoundingClientRect(); return [...document.querySelectorAll('main button, footer p')].filter(item => { const b = item.getBoundingClientRect(); return b.width && b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top; }).map(item => item.textContent); }), [], `${width} covered`);
      await page.keyboard.press('Tab'); await page.focus('#soundtrack-tab'); assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none'); await page.context().close();
    }
  },
  async cards() {
    const query = '?view=plan&zone=208&compare=exhorizon-2026:208,super-show-9-2022:L,national-end-stage:425';
    for (const width of [820, 1024, 1440]) {
      const page = await open(query, { viewport: { width, height: 900 } }); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 3);
      const rows = await page.evaluate(() => [...document.querySelectorAll('.compare-card')].map(card => [...card.querySelectorAll(':scope > :not(dl), dl > *')].map(part => { const box = part.getBoundingClientRect(); return { top: Math.round(box.top), left: Math.round(box.left), clipped: part.scrollWidth > part.clientWidth + 1 }; })));
      if (new Set(rows.map(card => card[0].left)).size === 3) rows[0].forEach((part, i) => assert.deepEqual(new Set(rows.map(card => card[i].top)).size, 1, `${width} row ${i} lines up`)); else assert.ok(width < 1000, 'side by side from 1000px');
      assert.ok(rows.flat().every(part => !part.clipped)); await page.context().close();
    }
    const small = await open(query, { ...phone, viewport: { width: 320, height: 640 } }); await small.waitForFunction(() => document.querySelectorAll('.compare-card').length === 3); const boxes = await small.evaluate(() => [...document.querySelectorAll('.compare-card')].map(card => { const box = card.getBoundingClientRect(); return [box.left, box.top, box.right, box.bottom]; })); assert.ok(boxes[1][1] >= boxes[0][3] && boxes[2][1] >= boxes[1][3] && boxes.every(box => box[2] <= 320), 'stacked'); assert.deepEqual(await small.locator('.compare-card').first().locator('.key dt').allInnerTexts(), ['Stage position', 'Viewing direction', 'Seating tier', 'Price']);
    const live = await open(query); await live.waitForFunction(() => document.querySelectorAll('.preview img').length === 3, null, { timeout: 60000 }); for (const caption of await live.locator('figcaption').allInnerTexts()) assert.match(caption, /^Illustrative 3D view from the middle of the (section|block), facing the main stage/); assert.equal(await live.locator('.preview .mini-map[role=img]').count(), 0);
    const flat = await open(query, {}, page => page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = (get => function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest); })(HTMLCanvasElement.prototype.getContext); })); await flat.waitForTimeout(2500); for (const caption of await flat.locator('figcaption').allInnerTexts()) assert.equal(caption, 'Section location and viewing direction.'); assert.match(await flat.locator('.preview .mini-map').first().getAttribute('aria-label'), /^Map showing where Section 208 is/); assert.equal(await flat.locator('.preview img').count(), 0);
  },
  async posture() {
    const page = await open('?zone=211&view=pov'); await ready(page); const eye = () => page.inputValue('#eyeheight'); assert.equal(await eye(), 'seated', 'seats start seated');
    const trip = async expected => { for (const mode of ['#crowd-show', '#crowd-normal']) { await page.click(mode); assert.equal(await eye(), expected, `${expected} after ${mode}`); assert.match(await page.evaluate(() => location.search), new RegExp(`eye=${expected}`)); } };
    await trip('seated'); await page.selectOption('#eyeheight', 'standing'); await trip('standing'); await page.selectOption('#eyeheight', 'seated'); await trip('seated');
    // The choice holds from seat to seat. A pen has its own, and starts standing.
    await page.selectOption('#eyeheight', 'standing'); await pick(page, '230'); assert.equal(await eye(), 'standing'); await page.selectOption('#eyeheight', 'seated'); await page.click('#crowd-show'); await pick(page, '212'); assert.equal(await eye(), 'seated', 'Concert mode does not decide for a new section');
    await pick(page, 'PA'); assert.equal(await eye(), 'standing'); await pick(page, '211'); assert.equal(await eye(), 'seated'); assert.equal(await page.getByLabel('Your posture').count(), 1);
    for (const eyes of ['standing', 'seated']) for (const zone of ['211', 'PA']) { const shared = await open(`?zone=${zone}&view=pov&eye=${eyes}`); await ready(shared); assert.equal(await shared.inputValue('#eyeheight'), eyes); await shared.click('#crowd-show'); assert.equal(await shared.inputValue('#eyeheight'), eyes, `${eyes} link in ${zone}`); await shared.context().close(); }
    assert.deepEqual(page.errors, []);
  },
  async lowest() {
    const page = await open('?layout=exhorizon-2026&zone=211&view=pov&eye=standing&compare=exhorizon-2026:211,exhorizon-2026:324'); await ready(page); await settled(page); const stats = () => page.evaluate(() => window.seatpeekStats());
    await page.selectOption('#quality', 'mid'); await page.click('#soundtrack-tab'); await page.waitForFunction(() => window.players === 1); await page.waitForTimeout(100); await page.click('#soundtrack-play'); await page.click('#playlist-minimise'); await page.evaluate(() => { frame0.id = 'first'; calls.length = 0; });
    const builds = (await stats()).builds, keep = async step => { assert.equal(await page.inputValue('#eyeheight'), 'standing', step); assert.deepEqual(await page.locator('.compare-card h3').allInnerTexts(), ['Section 211', 'Section 324'], step); assert.deepEqual(await page.evaluate(() => [calls, window.players, document.querySelectorAll('#first').length, document.getElementById('tab-state').textContent]), [[], 1, 1, 'Playing'], step); };
    for (const level of ['low', 'mid', 'low', 'auto', 'low']) { await page.selectOption('#quality', level); await settled(page); await keep(level); }
    const low = await stats(); assert.equal(low.builds, builds, 'changing quality rebuilds nothing'); assert.ok(low.ratio <= 1 && low.calls < 80 && low.triangles < 140000, `${low.calls} draws, ${low.triangles} triangles`);
    // Posture, comparison and facing must not rebuild the arena or the crowd.
    await page.selectOption('#eyeheight', 'seated'); await page.click('#face-runway'); await settled(page); await page.click('#favourite'); const after = await stats(); assert.equal(after.builds, low.builds); assert.equal(after.crowds, low.crowds, 'the crowd stays'); const painted = after.tints; await page.click('#favourite'); await page.uncheck('#people'); await page.check('#people'); assert.equal((await stats()).tints, painted, 'nothing is repainted');
    // Still when nothing moves, and when the arena is off screen or hidden.
    await settled(page); const quiet = (await stats()).frames; await page.waitForTimeout(500); assert.equal((await stats()).frames, quiet); await page.click('#crowd-show'); await page.evaluate(() => document.querySelector('.viewer').scrollIntoView()); await page.waitForTimeout(400); const moving = (await stats()).frames; await page.waitForTimeout(1500); const rate = ((await stats()).frames - moving) / 1.5; assert.ok(rate > 2 && rate < 34, `${rate} frames a second`);
    await page.evaluate(() => document.querySelector('footer').scrollIntoView()); await page.waitForTimeout(300); const away = (await stats()).frames; await page.waitForTimeout(500); assert.equal((await stats()).frames, away, 'off screen');
    await page.evaluate(() => { document.querySelector('.viewer').scrollIntoView(); Object.defineProperty(document, 'hidden', { value: true, configurable: true }); }); await page.waitForTimeout(300); const hidden = (await stats()).frames; await page.waitForTimeout(500); assert.equal((await stats()).frames, hidden, 'hidden tab');
    assert.equal((await stats()).tier, 'low', 'a chosen level never changes by itself'); assert.deepEqual(page.errors, []);
  },
  async auto() {
    // Frames are slowed on purpose. Concert mode is off, so only camera moves are timed.
    const slow = page => page.addInitScript(() => { const real = requestAnimationFrame.bind(window); window.requestAnimationFrame = call => real(() => setTimeout(() => call(performance.now()), 55)); });
    const page = await open('?zone=211', phone, slow); await ready(page); const stats = () => page.evaluate(() => window.seatpeekStats()), seen = []; let last = '';
    for (let i = 0; i < 14; i++) { await page.click(i % 2 ? '#overview' : '#seatview'); await settled(page); const now = await stats(), key = `${now.tier} ${now.ratio}`; if (key !== last) { seen.push(key); last = key; } if (now.tier === 'low') break; }
    assert.deepEqual(seen.filter(key => !/^mid 1$|^low 1$/.test(key)).length <= 1, true, seen.join()); assert.equal(last, 'low 1', seen.join()); assert.equal((await stats()).builds, 1, 'stepping down rebuilds nothing'); console.log('  auto:', seen.join(' > '));
    for (let i = 0; i < 2; i++) { await page.click(i % 2 ? '#overview' : '#seatview'); await settled(page); } assert.equal((await stats()).tier, 'low', 'it stays down');
    await page.selectOption('#quality', 'mid'); await page.click('#seatview'); for (let i = 0; i < 6; i++) { await page.click(i % 2 ? '#seatview' : '#overview'); await settled(page); } assert.equal((await stats()).tier, 'mid', 'a manual choice is respected'); assert.deepEqual(page.errors, []);
  },
  async quality() {
    const page = await open('?zone=211&view=pov'); await ready(page); await settled(page); const stats = () => page.evaluate(() => window.seatpeekStats());
    await page.selectOption('#quality', 'high'); await settled(page); const high = await stats(); assert.equal(high.tier, 'high'); assert.ok(high.calls < 160 && high.triangles < 1100000, `${high.calls} draws, ${high.triangles} triangles`);
    await page.selectOption('#quality', 'low'); await settled(page); const low = await stats(); assert.ok(low.tier === 'low' && low.triangles < high.triangles / 2, `${low.triangles} at the lowest setting`); assert.equal(await text(page, '#selection'), 'Section 211');
    await page.click('#overview'); await settled(page); assert.ok((await stats()).labels.includes('211'), 'labels stay'); await page.reload(); await ready(page); assert.equal((await stats()).tier, 'low', 'the choice is kept');
    // Auto steps down by itself when frames are slow, which software rendering always is.
    await page.selectOption('#quality', 'auto'); const before = await stats(); await page.click('#seatview'); await page.click('#crowd-show'); await page.click('#music-close'); await page.evaluate(() => document.getElementById('viewer').scrollIntoView()); await page.waitForFunction(tier => { const now = window.seatpeekStats(); return now.auto && now.tier !== tier; }, before.tier, { timeout: 60000 }); assert.equal(await page.inputValue('#eyeheight'), 'seated', 'the crowd stands, the viewer does not');
    await page.click('#crowd-normal'); assert.equal(await page.inputValue('#eyeheight'), 'seated'); assert.deepEqual(page.errors, []);
    // The stadium's top corners once sat outside the roof and saw a blank wall.
    const corner = await open('?view=plan&compare=national-end-stage:606,national-end-stage:645'); await corner.waitForFunction(() => document.querySelectorAll('.preview img').length === 2, null, { timeout: 60000 }); for (const size of await corner.locator('.preview img').evaluateAll(list => list.map(item => item.src.length))) assert.ok(size > 14000, `corner picture ${size}`);
    const handheld = await open('?zone=211', phone); await ready(handheld); assert.equal((await handheld.evaluate(() => window.seatpeekStats())).tier, 'mid', 'phones start lighter');
    const ahead = await open('?layout=national-end-stage&zone=425&view=pov'); await ready(ahead); await ahead.click('#face-runway'); await ahead.waitForFunction(() => document.getElementById('toast').textContent); assert.match(await text(ahead, '#toast'), /straight ahead, in line with the main stage/);
  },
  async venues() {
    const page = await open(); await ready(page);
    assert.match(await text(page, '#legend-title'), /unverified/); assert.match((await page.locator('#layout option').allInnerTexts()).join('|'), /^2026 [\s\S]*\|2022 \(past\)/);
    await pick(page, '208'); assert.match(await text(page, '#selection-categories'), /Inferred, unverified/); assert.match(await text(page, '#source-status'), /not confirmed/);
    await page.selectOption('#layout', 'super-show-9-2022'); await page.waitForFunction(() => /super-show/.test(location.search));
    await page.waitForFunction(() => document.getElementById('toast').textContent); assert.match(await text(page, '#toast'), /208 is not in this layout/); assert.equal(await text(page, '#selection'), 'No section selected');
    await pick(page, '221'); assert.match(await text(page, '#ticket-error'), /not on sale/);
    await pick(page, '330'); assert.match(await text(page, '#selection-categories'), /From the event plan[\s\S]*CAT 6 · S\$198/);
    await page.selectOption('#layout', 'exhorizon-2026'); await page.waitForFunction(() => /exhorizon/.test(location.search)); assert.equal(await text(page, '#selection'), 'Section 330', 'a shared section stays selected'); await pick(page, '211');
    await page.selectOption('#venue', 'national-stadium'); await page.waitForFunction(() => /national-end/.test(location.search));
    assert.match(await text(page, '#layout-summary'), /Not a real event/); for (const option of await page.locator('#layout option').allInnerTexts()) assert.match(option, /^Illustrative layout/); assert.equal(await text(page, '#selection'), 'No section selected', 'a section is not carried to another venue'); await pick(page, '107a'); assert.match(await text(page, '#selection-categories'), /not provided/); assert.deepEqual(page.errors, []);
  },
  async compare() {
    const page = await open('?view=plan'); await page.waitForSelector('#area-options button');
    for (const id of ['211', '330', 'pen a']) { await pick(page, id); await page.click('#add-compare'); }
    assert.match(await text(page, '#tray'), /Comparing 3 of 3/);
    await pick(page, '219'); await page.click('#add-compare'); assert.match(await text(page, '#tray'), /Replace which section with 219/);
    await page.click('.tray-chip >> text=330'); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 3 && /219/.test(document.getElementById('compare-list').textContent));
    assert.deepEqual(await page.locator('.compare-card h3').allInnerTexts(), ['Section 211', 'Section 219', 'Standing Pen A']);
    const tops = await page.locator('.compare-card dt').evaluateAll(items => items.filter(item => item.textContent === 'Price').map(item => Math.round(item.getBoundingClientRect().top))); assert.equal(new Set(tops).size, 1, 'rows line up');
    assert.doesNotMatch(await text(page, '#compare'), /\bscore\b|\d+ ?(m|metres|°)\b/i);
    await page.click('[aria-label="Replace Section 211"]'); await pick(page, '231'); assert.match(await text(page, '#add-compare'), /Swap in for 211/); await page.click('#add-compare');
    await page.waitForFunction(() => /Section 231/.test(document.getElementById('compare-list').textContent));
    await page.click('[aria-label="Remove Standing Pen A from comparison"]'); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 2);
    await page.waitForFunction(() => document.querySelectorAll('.preview img').length === 2, null, { timeout: 60000 });
    const pictures = await page.locator('.preview img').evaluateAll(items => items.map(item => item.src)); assert.equal(new Set(pictures).size, 2, 'each section has its own picture'); assert.ok(pictures.every(src => src.length > 8000), 'pictures are not blank');
    await page.click('#compare-clear'); assert.equal(await page.isVisible('#compare-empty'), true); await page.click('#compare-undo'); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 2); assert.deepEqual(page.errors, []);
  },
  async links() {
    const page = await open('?view=plan&layout=national-end-stage&zone=425&compare=national-end-stage:425,exhorizon-2026:PA'); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 2);
    assert.equal(await text(page, '#selection'), 'Section 425'); assert.match(await text(page, '#compare-note'), /different layouts/); assert.deepEqual((await page.locator('.card-event').allInnerTexts()).map(title => title.replace(' (past)', '')), ['Illustrative layout · End stage', '2026 · EXO PLANET #6 · EXhOrizon']);
    await page.click('#favourite'); await page.click('.tray-chip >> text=425'); await page.goto(base + 'dist/index.html'); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 1);
    assert.match(await text(page, '#favourites'), /Section 425/); await page.click('.saved-open'); await page.waitForFunction(() => document.getElementById('selection').textContent === 'Section 425' && /national-end/.test(location.search));
    const old = await open('?zone=330&view=plan&eye=standing&height=150&people=0&row=3&seat=12'); await old.waitForFunction(() => document.getElementById('selection').textContent === 'Section 330');
    assert.match(await text(old, '#ticket-note'), /Row 3, Seat 12\. It does not change/); assert.equal(await old.inputValue('#viewer-height'), '150');
    const bad = await open('?layout=gone&zone=9&view=plan&compare=gone:1'); await bad.waitForFunction(() => /not available/.test(document.getElementById('toast').textContent)); assert.equal(await text(bad, '#selection'), 'No section selected');
    const front = await browser.newContext(desk).then(context => context.newPage()); await front.route(/fonts\.g|youtube/, route => route.abort()); await front.goto(base + '?zone=212&view=plan'); await front.waitForFunction(() => document.getElementById('selection')?.textContent === 'Section 212');
  },
  async shared() {
    const mine = { favourites: ['exhorizon-2026:214'], compare: ['exhorizon-2026:214', 'super-show-9-2022:L'] }, stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('seatpeek.v1')));
    const sender = await open('?view=plan&layout=national-end-stage&zone=425'); await sender.waitForSelector('#add-compare:visible'); const empty = await sender.evaluate(() => location.search);
    for (const id of ['425', '112', '107a']) { await pick(sender, id); await sender.click('#add-compare'); } const full = await sender.evaluate(() => location.search);
    const receive = (query, saved) => open(query, {}, page => page.addInitScript(value => { if (!localStorage.getItem('seatpeek.v1')) localStorage.setItem('seatpeek.v1', JSON.stringify(value)); }, saved));
    const cards = page => page.locator('.compare-card h3').allInnerTexts();
    for (const saved of [mine, { favourites: [], compare: [] }, { favourites: [], compare: ['national-end-stage:112', 'national-end-stage:425'] }]) {
      const page = await receive(full, saved); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 3);
      assert.deepEqual(await cards(page), ['Section 425', 'Section 112', 'Section 107A']); assert.deepEqual((await stored(page)).compare, saved.compare, 'opening a link changes nothing saved');
      await page.click('#favourite'); assert.deepEqual((await stored(page)).compare, saved.compare, 'nor does saving a section'); await page.reload(); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 3); assert.deepEqual(await cards(page), ['Section 425', 'Section 112', 'Section 107A']);
    }
    for (const query of [empty, '?zone=330&view=plan']) {
      const page = await receive(query, mine); await page.waitForSelector('#add-compare:visible'); await page.waitForTimeout(300); assert.deepEqual(await cards(page), [], `${query} shows no comparison`);
      await page.click('#compare-mine'); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 2); assert.deepEqual(await cards(page), ['Section 214', 'Floor block L']);
    }
    const bare = await receive('', mine); await bare.waitForFunction(() => document.querySelectorAll('.compare-card').length === 2); assert.deepEqual(sender.errors, []);
  },
  async labels() {
    for (const [name, options] of [['phone', { ...phone, viewport: { width: 320, height: 640 } }], ['desktop', desk]]) for (const layout of ['national-end-stage', 'exhorizon-2026']) {
      const page = await open(`?layout=${layout}&view=plan&zone=${layout[0] === 'n' ? '107A' : '230'}`, options); await page.waitForSelector('.plan-label.selected'); await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))); // Numbers are placed just before the first paint.
      const look = () => page.evaluate(() => { const shown = [...document.querySelectorAll('.plan-label')].filter(text => text.style.display !== 'none'), boxes = shown.map(text => text.getBoundingClientRect()); let touching = 0; boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (a.left + 1 < b.right && a.right - 1 > b.left && a.top + 3 < b.bottom && a.bottom - 3 > b.top) touching++; })); return { count: shown.length, touching, small: Math.min(...shown.map(text => text.getAttribute('font-size') * Math.hypot(text.getScreenCTM().a, text.getScreenCTM().b))), chosen: shown.some(text => text.classList.contains('selected')) }; });
      const first = await look(); assert.equal(first.touching, 0, `${name} ${layout}`); assert.ok(first.small >= 8.4, `${name} ${layout} ${first.small}px`); assert.ok(first.chosen);
      for (let i = 0; i < 5; i++) await page.click('#plus'); const near = await look(); assert.ok(near.count >= first.count && near.touching === 0 && near.small >= 8.4, `${name} ${layout} zoomed`); if (name === 'phone' && layout[0] === 'n') assert.ok(near.count > first.count * 1.5, `${first.count} to ${near.count} labels`); console.log(`  ${name} ${layout}: ${first.count} numbers, ${near.count} zoomed in`);
      const total = await page.evaluate(async file => { const data = await (await fetch(file)).json(); return data.sections.length; }, `data/venues/${layout[0] === 'n' ? 'national-stadium' : 'singapore-indoor-stadium'}.json`); const listed = new Set(); for (const tab of await page.locator('#area-tabs button').all()) { await tab.click(); for (const text of await page.locator('#area-options button').allInnerTexts()) listed.add(text); } assert.ok(listed.size >= total, 'every section is in the finder'); await page.context().close();
    }
  },
  async failures() {
    const none = await open('?zone=211&view=pov&compare=exhorizon-2026:211', {}, page => page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, { apply: (f, self, args) => /webgl/.test(args[0]) ? null : Reflect.apply(f, self, args) }); }));
    await none.waitForSelector('#scene-fallback:visible'); assert.equal(await none.isVisible('.plan-svg'), true); await none.locator('#plan-view [data-zone="PA"]').click(); assert.equal(await text(none, '#selection'), 'Standing Pen A');
    await none.click('#add-compare'); await none.waitForFunction(() => document.querySelectorAll('.compare-card .mini-map').length === 2);
    let fail = true; const data = await open('?view=plan', {}, page => page.route(/exhorizon-2026\.json/, route => fail ? route.abort() : route.continue())); await data.waitForSelector('#load-error:visible'); fail = false; await data.click('#load-retry'); await data.waitForSelector('.plan-section'); assert.equal(await data.isVisible('#load-error'), false);
    let broken = true; const three = await open('', {}, page => page.route(/three\.min\.js/, route => broken ? route.abort() : route.continue())); await three.waitForSelector('#scene-fallback:visible'); broken = false; await three.click('#fallback-retry'); await ready(three);
    const blocked = await open('?view=plan&zone=211', {}, page => page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }))); await blocked.waitForSelector('#add-compare:visible'); await blocked.click('#add-compare'); assert.match(await text(blocked, '#tray'), /Comparing 1/);
    for (const page of [none, data, three, blocked]) assert.deepEqual(page.errors, []);
  },
  async views() {
    const requests = [], lazy = await open('?view=plan&zone=211', {}, page => page.on('request', request => requests.push(request.url()))); await lazy.waitForSelector('.plan-section'); await lazy.waitForTimeout(600); assert.ok(!requests.some(url => /three\.min/.test(url)), '3D is not fetched for the plan');
    await lazy.click('#seatview'); await ready(lazy); await settled(lazy);
    assert.match(await text(lazy, '#scene-label'), /Illustrative view from the middle of Section 211/); assert.equal(await lazy.isVisible('#mini-map svg'), true);
    const aim = () => lazy.locator('.mini-eye').getAttribute('transform'), stage = await aim(); await lazy.click('#face-runway'); await settled(lazy); assert.notEqual(await aim(), stage, 'the runway is another direction'); await lazy.click('#face-stage'); await settled(lazy); assert.equal(await aim(), stage);
    await lazy.focus('#scene'); await lazy.keyboard.press('ArrowRight'); await settled(lazy); assert.notEqual(await aim(), stage, 'arrow keys look around'); await lazy.keyboard.press('0'); await settled(lazy); assert.equal(await aim(), stage);
    await lazy.click('#overview'); await settled(lazy); assert.equal(await text(lazy, '#selection'), 'Section 211');
    const still = (await lazy.evaluate(() => seatpeekStats().frames)); await lazy.waitForTimeout(500); assert.equal(await lazy.evaluate(() => seatpeekStats().frames), still, 'no drawing while nothing moves'); assert.deepEqual(lazy.errors, []);
  },
  async motion() {
    const page = await open('?zone=211&view=orbit'); await ready(page); await settled(page); await page.click('#crowd-show'); await page.click('#playlist-minimise'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForFunction(() => seatpeekStats().running);
    const frames = () => page.evaluate(() => seatpeekStats().frames);
    await page.evaluate(() => scrollTo(0, 99999)); await page.waitForTimeout(1500); const away = await frames(); await page.waitForTimeout(700); assert.equal(await frames(), away, 'paused off screen');
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForFunction(value => seatpeekStats().frames > value, away);
    await page.click('#planview'); await page.waitForTimeout(400); const flat = await frames(); await page.waitForTimeout(500); assert.equal(await frames(), flat, 'paused behind the plan'); await page.click('#orbit');
    await page.waitForFunction(value => seatpeekStats().frames > value, flat); await page.click('#pause-motion'); await settled(page); assert.equal(await text(page, '#pause-motion'), 'Resume motion');
    const calm = await open('?zone=211&view=orbit&crowd=show', { reducedMotion: 'reduce' }); await ready(calm); assert.equal(await text(calm, '#pause-motion'), 'Resume motion', 'starts paused'); await calm.evaluate(() => EXOPlaylist.close());
    await calm.click('#seatview'); assert.equal(await calm.evaluate(() => seatpeekStats().moving), false, 'no camera travel'); assert.deepEqual([...page.errors, ...calm.errors], []);
  },
  async touch() {
    const page = await open('?zone=211&view=orbit', phone); await ready(page); await settled(page);
    const client = await page.context().newCDPSession(page), box = await page.locator('#scene').boundingBox(), x = box.x + 120, y = box.y + box.height * .6;
    const swipe = async (dx, dy) => { await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let i = 1; i <= 10; i++) { await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 10, y: y + dy * i / 10 }] }); await page.waitForTimeout(20); } await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(600); };
    await swipe(0, -220); assert.ok(await page.evaluate(() => scrollY) > 80, 'a vertical swipe over the 3D arena scrolls the page');
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300); const frames = await page.evaluate(() => seatpeekStats().frames); await swipe(90, 0); assert.ok(await page.evaluate(() => seatpeekStats().frames) > frames, 'a sideways swipe turns the arena'); assert.equal(await page.evaluate(() => scrollY), 0);
    await page.tap('#planview'); await swipe(0, -200); assert.ok(await page.evaluate(() => scrollY) > 80, 'and over the plan'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
    await page.locator('.plan-section[data-zone="PB"]').tap(); assert.equal(await text(page, '#selection'), 'Standing Pen B'); assert.deepEqual(page.errors, []);
  },
  async layout() {
    const axe = process.env.AXE && fs.readFileSync(process.env.AXE, 'utf8'); if (!axe) console.log('  axe skipped: set AXE to run it');
    const query = '?layout=national-end-stage&zone=425&view=plan&row=12&seat=8&compare=exhorizon-2026:211,exhorizon-2026:VIP-W,national-end-stage:425';
    await Promise.all([[320, 640], [360, 740], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]].map(async ([width, height]) => {
      const page = await open(query, { viewport: { width, height }, hasTouch: width < 900, isMobile: width < 900, reducedMotion: 'reduce' }); await page.waitForFunction(() => document.querySelectorAll('.compare-card').length === 3); await page.waitForTimeout(300);
      const found = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, cut: [...document.querySelectorAll('main button, main select')].filter(item => item.offsetParent && item.scrollWidth > item.clientWidth + 1).map(item => item.id || item.textContent), small: [...document.querySelectorAll('button, select, input:not([type=checkbox])')].filter(item => item.offsetParent).map(item => [item.id || item.textContent, item.getBoundingClientRect()]).filter(([, box]) => box.width < 44 || box.height < 44).map(([name]) => name), tab: document.getElementById('soundtrack-tab').getBoundingClientRect().right <= innerWidth }));
      assert.deepEqual(found, { over: 0, cut: [], small: [], tab: true }, `${width}px`);
      if (axe) { await page.evaluate(axe); for (const dialog of [false, true]) { if (dialog) await page.click('#about'); const problems = await page.evaluate(() => axe.run().then(result => result.violations.map(item => `${item.id}: ${item.nodes.slice(0, 3).map(node => node.target)}`))); assert.deepEqual(problems, [], `${width}px axe`); } }
      assert.deepEqual(page.errors, []); await page.context().close();
    }));
  },
  async keyboard() {
    const page = await open('?view=plan'); await page.waitForSelector('#area-options button'); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.className), 'skip-link');
    await page.focus('#area-options button'); await page.keyboard.press('Enter'); assert.equal(await text(page, '#selection'), 'Section 208'); assert.equal(await page.evaluate(() => document.activeElement.textContent), '208', 'focus stays on the section');
    await page.focus('#add-compare'); await page.keyboard.press('Enter'); await page.focus('#tray-go'); await page.keyboard.press('Enter'); assert.equal(await page.evaluate(() => document.activeElement.id), 'compare-heading');
    await page.waitForSelector('.compare-card'); await page.focus('.compare-card [aria-label^=Remove]'); await page.keyboard.press('Enter'); assert.equal(await page.evaluate(() => document.activeElement.id), 'compare-heading');
    await page.focus('#about'); await page.keyboard.press('Enter'); assert.equal(await page.isVisible('#accuracy .facts'), true); await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => document.activeElement.id), 'about');
    await page.focus('#scene'); assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none'); assert.deepEqual(page.errors, []);
  }
};

(async () => {
  await new Promise(done => server.listen(0, done)); base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  let failed = 0; for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(groups)) { const start = Date.now(); try { await groups[name](); console.log(`PASS ${name} (${((Date.now() - start) / 1000).toFixed(1)}s)`); } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack.split('\n').slice(0, 14).join('\n')}`); } for (const context of browser.contexts()) await context.close(); }
  await browser.close(); server.close(); process.exitCode = failed ? 1 : 0;
})();
