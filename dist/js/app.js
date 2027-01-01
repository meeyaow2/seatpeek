// The page: pickers, views, section finder, comparison and saved sections.
import * as m from './model.js';
import { createPlan, miniMap, colourOf } from './plan.js';
import { loadArena, createArena } from './arena.js';

const $ = id => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) key === 'class' ? node.className = value : key.includes('-') ? node.setAttribute(key, value) : node[key] = value;
  node.append(...children.filter(child => child !== null && child !== undefined && child !== '')); return node;
};
// localStorage itself can throw when a browser blocks it.
const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const touch = matchMedia('(pointer:coarse)').matches;

let index, model, plan, arena = null, mini = null, previewsReady = false;
let threeState = 'idle'; // idle, loading, ready or failed
const saved = m.loadSaved(storage);
const state = { view: 'orbit', section: null, eye: 'seated', posture: {}, height: 165, people: true, crowd: 'normal', row: '', seat: '', depth: '0.5', side: '0.5', facing: 'stage', group: '', compare: saved.compare, favourites: saved.favourites, replacing: null, choosing: null, paused: matchMedia('(prefers-reduced-motion:reduce)').matches };

/* ---------- Data ---------- */

const files = new Map(), models = new Map();
function read(file) {
  if (!files.has(file)) files.set(file, fetch(`data/${file}`).then(response => { if (!response.ok) throw new Error(`${file}: ${response.status}`); return response.json(); }).catch(error => { files.delete(file); throw error; }));
  return files.get(file);
}
async function loadModel(id) {
  if (!models.has(id)) {
    const item = index.layouts.find(layout => layout.id === id), venue = index.venues.find(entry => entry.id === item.venue);
    models.set(id, m.buildModel(...await Promise.all([read(venue.file), read(item.file)])));
  }
  return models.get(id);
}

/* ---------- Messages ---------- */

let toastTimer;
function toast(text) { const box = $('toast'); box.textContent = ''; clearTimeout(toastTimer); requestAnimationFrame(() => { box.textContent = text; box.classList.add('show'); }); toastTimer = setTimeout(() => box.classList.remove('show'), 4200); }
function setText(id, text) { if ($(id).textContent !== text) $(id).textContent = text; }
const press = (id, on) => { $(id).setAttribute('aria-pressed', String(on)); $(id).classList.toggle('active', on); };

/* ---------- Link and storage ---------- */

const standing = section => section?.kind === 'standing';
function syncLink() {
  const search = m.buildLink({ ...state, venue: model.venue.id, layout: model.layout.id, section: state.section?.id, standing: standing(state.section) });
  try { history.replaceState(null, '', search); } catch { /* Some embedded previews block this. */ }
}
// A comparison opened from a link does not replace the visitor's own until they change it.
function store() { if (!storage || !m.save(storage, { favourites: state.favourites, compare: state.linked ? m.loadSaved(storage).compare : state.compare })) toast('This browser is blocking storage, so your list lasts until you close the page.'); }

/* ---------- Venue and layout ---------- */

function fillPickers() {
  $('venue').replaceChildren(...index.venues.map(venue => new Option(venue.name, venue.id, false, venue.id === model.venue.id)));
  $('layout').replaceChildren(...index.layouts.filter(layout => layout.venue === model.venue.id).map(layout => new Option(title(layout), layout.id, false, layout.id === model.layout.id)));
}

let request = 0;
async function openLayout(id, { announce = true } = {}) {
  const turn = ++request; $('viewer').setAttribute('aria-busy', 'true');
  try {
    const next = await loadModel(id); if (turn !== request) return false;
    // The same number in another venue is a different place, so it is not carried over.
    const before = state.section?.id, sameVenue = model?.venue.id === next.venue.id; model = next;
    const same = before && sameVenue && model.byId.get(before); state.section = same && !same.closed ? same : null;
    if (!state.section) state.row = state.seat = '';
    if (state.facing === 'runway' && !model.layout.stage.runway) state.facing = 'stage';
    state.group = ''; $('load-error').hidden = true;
    fillPickers(); plan.setModel(model); if (arena) arena.setModel(model);
    if (state.view === 'pov' && !state.section) state.view = 'orbit';
    render(); renderAccuracy();
    if (announce) toast(before && !state.section ? `${title(model.layout)}. ${sameVenue ? `Section ${before} is not in this layout, so pick another.` : `Pick a section at the ${model.venue.name}.`}` : `Showing ${title(model.layout)}, ${model.venue.name}.`);
    return true;
  } catch {
    if (turn !== request) return false;
    if (model) fillPickers(); else $('viewer').classList.add('empty');
    $('load-error').hidden = false; $('load-retry').onclick = () => model ? openLayout(id) : start();
    return false;
  } finally { if (turn === request) $('viewer').removeAttribute('aria-busy'); }
}

/* ---------- Choosing a section ---------- */

// A posture the visitor picked is kept for seats and for pens separately. Until then seats
// start seated and pens standing. Crowd mode never changes it: that is what other people do.
const place = () => standing(state.section) ? 'pen' : 'seat';
const posture = () => state.posture[place()] || (place() === 'pen' ? 'standing' : 'seated');
const setPosture = eye => { state.posture[place()] = eye; state.eye = eye; };

function choose(section, { row = '', seat = '', from = 'map' } = {}) {
  const changed = state.section !== section;
  Object.assign(state, { section, row, seat, group: section.tier });
  if (changed) state.eye = posture();
  if (changed) state.facing = 'stage';
  $('section').value = section.kind === 'tier' ? section.id : section.name; $('row').value = row; $('seat').value = seat;
  fieldError('');
  render();
  setText('ticket-status', from === 'form' ? `${section.name} is marked on the map.` : `${section.name} selected.`);
}

function fieldError(text, id = 'section') {
  for (const field of ['section', 'row', 'seat']) $(field).removeAttribute('aria-invalid');
  setText('ticket-error', text); if (text) { setText('ticket-status', ''); $(id).setAttribute('aria-invalid', 'true'); $(id).focus(); }
}

function setView(view, { reveal = false } = {}) {
  if (view === 'pov' && !state.section) { toast('Pick a section first, then open its view.'); return; }
  if (view !== 'plan' && threeState === 'failed') { toast('3D is not available. The seating plan and comparison still work.'); view = 'plan'; }
  state.view = view; render();
  if (reveal) $('viewer').scrollIntoView({ block: 'start', behavior: state.paused ? 'auto' : 'smooth' });
}

/* ---------- 3D: loaded only when a 3D view is needed ---------- */

const quality = () => { try { return storage?.getItem('seatpeek.quality') || 'auto'; } catch { return 'auto'; } };

async function need3D() {
  if (threeState === 'loading' || threeState === 'ready' || threeState === 'failed') return;
  threeState = 'loading'; renderScene();
  try {
    const THREE = await loadArena();
    arena = createArena(THREE, $('arena'), {
      onPick: id => choose(model.byId.get(id)),
      quality: quality(), onLook: (at, direction) => mini?.look?.(at, direction),
      onLost: () => { threeState = 'lost'; renderScene(); }, onRestored: () => { threeState = 'ready'; renderScene(); }
    });
    arena.setModel(model); threeState = 'ready'; window.seatpeekStats = arena.stats;
  } catch (error) { arena = null; threeState = 'failed'; console.info('Seatpeek 3D is unavailable:', error.message); if (state.view !== 'plan') state.view = 'plan'; }
  render(); drawPreviews();
}

/* ---------- Rendering the page from state ---------- */

function renderScene() {
  if (!model) return;
  if (state.view !== 'plan' && threeState === 'idle') { need3D(); return; }
  const live = state.view !== 'plan' && threeState === 'ready', pov = state.view === 'pov', section = state.section, { stage } = model.layout;
  $('arena').hidden = !live; $('plan-view').hidden = live;
  $('scene-loading').hidden = !(state.view !== 'plan' && threeState === 'loading');
  $('scene-fallback').hidden = !['failed', 'lost'].includes(threeState) || (threeState === 'lost' && state.view === 'plan');
  setText('fallback-text', threeState === 'lost' ? 'The 3D arena stopped. The browser may bring it back by itself.' : '3D is not available in this browser, so the seating plan is shown. You can still pick and compare sections.');
  for (const [id, view] of [['orbit', 'orbit'], ['planview', 'plan'], ['seatview', 'pov']]) press(id, state.view === view);
  $('viewer').classList.toggle('showing-view', pov);
  $('pov-controls').hidden = !pov; $('face-runway').hidden = !stage.runway;
  $('eyeheight').value = state.eye; $('people').checked = state.people;
  setText('scene-label', pov ? `Illustrative view from ${section.kind === 'tier' ? 'the middle of ' : ''}${section.name}${standing(section) ? `, ${depthName()} of the pen` : section.kind === 'seated' ? ', middle of the block' : ''}` : model.layout.kind === 'illustrative' ? 'Illustrative layout, not a real event · not to scale' : 'Illustrative model · not to scale');
  setText('gesture', state.view === 'plan' || !live ? `${touch ? 'Tap' : 'Click'} a section${model.venue.sections.length > 100 ? ' · Zoom in for more numbers' : touch ? ' · Pinch to zoom' : ''}` : pov ? 'Drag to look around' : `Drag to turn · ${touch ? 'Pinch' : 'Ctrl + scroll'} to zoom · ${touch ? 'Tap' : 'Click'} a section`);
  $('scene').setAttribute('aria-label', `${model.venue.name}, ${title(model.layout)}. ${pov ? `Illustrative view from ${section.name}` : state.view === 'plan' ? 'Seating plan' : '3D overview'}`);
  $('pause-motion').hidden = !(live && state.crowd === 'show'); setText('pause-motion', state.paused ? 'Resume motion' : 'Pause motion');
  $('mini').hidden = !(pov && live);
  if (pov && live && mini?.key !== `${model.layout.id}:${section.id}`) { mini = miniMap(model, section); mini.key = `${model.layout.id}:${section.id}`; $('mini-map').replaceChildren(mini); }
  plan.mark(section?.id, state.compare.map(m.parseKey).filter(key => key.layout === model.layout.id).map(key => key.section));
  if (arena) {
    arena.activate(live);
    arena.set({ mode: pov ? 'pov' : 'orbit', section, compared: comparedHere(), u: standing(section) ? sideToU(section) : .5, v: standing(section) ? Number(state.depth) : .5, eye: m.eyeLevel(state.height, state.eye), people: state.people, show: state.crowd === 'show', paused: state.paused, facing: state.facing });
  }
}
let comparedCache = [];
function comparedHere() { const next = state.compare.map(m.parseKey).filter(key => key.layout === model.layout.id).map(key => key.section); if (next.join() !== comparedCache.join()) comparedCache = next; return comparedCache; }
const depthName = () => ({ 0.15: 'front', 0.5: 'middle', 0.85: 'back' })[state.depth];
// "Left" is the visitor's left as they face the stage. Pens point away from it.
const sideToU = () => 1 - Number(state.side);

const swatch = color => { const mark = make('span', { class: 'swatch', 'aria-hidden': 'true' }); mark.style.setProperty('--swatch', color); return mark; };

function statusChip(facts) {
  if (!facts.categories.length) return null;
  if (facts.status === 'documented') return make('li', { class: 'documented' }, 'From the event plan');
  return make('li', { class: 'unverified' }, facts.inferred ? 'Inferred, unverified' : 'Unverified');
}

function renderSelection() {
  const section = state.section, facts = section && m.describe(model, section);
  setText('selection', section ? section.name : 'No section selected');
  const note = section && (standing(section) ? '' : [state.row && `Row ${state.row}`, state.seat && `Seat ${state.seat}`].filter(Boolean).join(', '));
  setText('selecteddetail', section ? `${facts.tier}. ${facts.viewing}.` : 'Pick a section on the map, or use the section finder.');
  setText('ticket-note', note ? `Your ticket note: ${note}. It does not change the map or the view.` : '');
  $('selection-categories').replaceChildren(...(section ? [statusChip(facts), ...facts.categories.map(category => make('li', {}, swatch(category.color), `${category.label} · ${model.layout.currency}${category.price}`)), facts.restricted ? make('li', { class: 'warn' }, facts.sure ? 'Restricted view' : 'May be restricted view') : null, facts.categories.length ? null : make('li', {}, 'Category and price: not provided')].filter(Boolean) : []));
  setText('source-status', !section ? '' : [facts.inferred ? model.layout.inferredNote : model.layout.categoryNote, section.kind !== 'tier' ? model.layout.areaNote : ''].filter(Boolean).join(' '));
  $('selection-actions').hidden = !section; if (!section) return;
  const key = m.keyFor(model.layout.id, section.id), compared = state.compare.includes(key), kept = state.favourites.includes(key);
  setText('add-compare', state.replacing ? compared ? 'Already in your comparison' : `Swap in for ${shortName(state.replacing)}` : compared ? 'Remove from compare' : 'Add to compare');
  $('add-compare').classList.toggle('on', compared && !state.replacing);
  $('favourite').setAttribute('aria-pressed', String(kept)); setText('favourite-text', kept ? 'Saved' : 'Save');
  $('open-view').hidden = state.view === 'pov';
}

function renderLegend() {
  const { layout, venue } = model, categories = Object.values(layout.categories);
  setText('legend-title', categories.length ? `Ticket categories${layout.categoryStatus === 'unverified' ? ' (unverified)' : ''}` : 'Seating rings');
  $('legend-list').replaceChildren(...(categories.length ? categories.map(category => make('li', {}, swatch(category.color), `${category.name} · ${layout.currency}${category.price}${category.restricted ? ' · restricted' : ''}`)) : venue.tiers.map(tier => make('li', {}, swatch(colourOf(model, model.sections.find(section => section.tier === tier.id))), tier.name))));
  setText('legend-note', [layout.categoryNote, layout.priceNote, layout.closed.length ? layout.closedNote : ''].filter(Boolean).join(' '));
  const label = { event: m.isPast(layout, today()) ? 'Past event' : 'Event plan', illustrative: 'Illustrative layout' }[layout.kind];
  setText('layout-kind', label); $('layout-kind').className = `kind ${layout.kind}`;
  setText('layout-summary', [layout.kind === 'event' ? layout.dateLabel.replace(', past event', '') : 'Not a real event', layout.summary].join('. '));
}
const today = () => new Date().toLocaleDateString('en-CA');
const title = layout => m.layoutTitle(layout, today());

function renderFinder() {
  const groups = m.areaGroups(model); if (!groups.some(group => group.id === state.group)) state.group = groups[0].id;
  const group = groups.find(item => item.id === state.group), focused = document.activeElement?.dataset?.key;
  $('area-tabs').replaceChildren(...groups.map(item => make('button', { type: 'button', class: item === group ? 'active' : '', 'aria-pressed': String(item === group), 'data-key': `tab-${item.id}`, onclick: () => { state.group = item.id; renderFinder(); } }, item.label)));
  setText('area-caption', group.caption);
  $('area-options').className = `area-options${group.id === 'floor' ? ' pit-options' : ''}`;
  $('area-options').replaceChildren(...group.sections.map(section => make('button', { type: 'button', class: `area-option${section === state.section ? ' selected-area' : ''}`, 'aria-pressed': String(section === state.section), 'data-key': `area-${section.id}`, 'aria-label': section.name, onclick: () => choose(section) }, section.category ? swatch(colourOf(model, section)) : null, section.kind === 'tier' ? section.id : section.name)));
  if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  $('section-options').replaceChildren(...model.open.map(section => new Option(section.kind === 'tier' ? section.id : section.name)));
  $('section').placeholder = `e.g. ${model.open.find(section => section.kind === 'tier').id}`;
  const pen = group.id === 'floor' && (state.section?.tier === 'floor' ? standing(state.section) : group.sections[0].kind === 'standing');
  $('standing-position').hidden = !pen; $('assigned-seats').hidden = pen;
  $('pen-depth').value = state.depth; $('pen-side').value = state.side;
}

function renderSetup() {
  $('viewer-height').value = state.height;
  setText('height-summary', `Estimated eye level: ${Math.round(m.eyeLevel(state.height, 'seated') * 100)} cm seated, ${Math.round(m.eyeLevel(state.height, 'standing') * 100)} cm standing.`);
  press('crowd-normal', state.crowd === 'normal'); press('crowd-show', state.crowd === 'show');
  setText('crowd-description', state.crowd === 'show' ? 'House lights down, with simulated performers, lightsticks and moving beams. The crowd stands, but your own posture stays as you set it. Starts the soundtrack.' : 'House lights on, with a seated crowd and relaxed standing areas.');
}

/* ---------- Comparison ---------- */

const shortName = key => { const { layout, section } = m.parseKey(key), item = models.get(layout)?.byId.get(section); return item ? item.kind === 'tier' ? section : item.name : section; };

function setCompare(list, message) { state.compare = list; state.choosing = null; state.linked = false; $('compare-mine').hidden = true; store(); render(); if (message) toast(message); }
function toggleCompare() {
  const key = m.keyFor(model.layout.id, state.section.id), name = state.section.name;
  if (state.replacing) {
    if (state.compare.includes(key)) { toast(`${name} is already in your comparison. Pick a different section.`); return; }
    const old = shortName(state.replacing), list = m.replaceInCompare(state.compare, state.replacing, key); state.replacing = null; setCompare(list, `${name} replaced ${old}.`); return;
  }
  if (state.compare.includes(key)) { setCompare(state.compare.filter(item => item !== key), `${name} removed from your comparison.`); return; }
  const { list, result } = m.addToCompare(state.compare, key);
  if (result === 'full') { state.choosing = key; renderTray(); toast(`You can compare ${m.MAX_COMPARE} sections. Choose one to replace.`); $('tray').querySelector('button')?.focus(); return; }
  setCompare(list, `${name} added. ${list.length} of ${m.MAX_COMPARE} sections.`);
}

const tag = id => models.has(id) ? m.layoutTag(models.get(id).layout) : '';
let drawnTray = '';
function renderTray() {
  const tray = $('tray'), items = state.compare; tray.hidden = !items.length;
  // Redraw only when something changed, so keyboard focus is not lost.
  const drawn = [items.map(key => `${key} ${shortName(key)}`), state.choosing, state.replacing].join('|'); if (drawn === drawnTray) return; drawnTray = drawn;
  if (!items.length) { tray.replaceChildren(); return; }
  if (state.choosing) {
    tray.replaceChildren(make('p', { class: 'tray-title' }, `Replace which section with ${shortName(state.choosing)}?`), make('div', { class: 'tray-items' }, ...items.map(key => make('button', { type: 'button', class: 'tray-chip', onclick: () => { const next = state.choosing, old = shortName(key); setCompare(m.replaceInCompare(items, key, next), `${shortName(next)} replaced ${old}.`); $('add-compare').focus({ preventScroll: true }); } }, shortName(key))), make('button', { type: 'button', class: 'text-button', onclick: () => { state.choosing = null; renderTray(); $('add-compare').focus({ preventScroll: true }); } }, 'Cancel')));
    return;
  }
  const several = new Set(items.map(key => m.parseKey(key).layout)).size > 1;
  tray.replaceChildren(make('p', { class: 'tray-title' }, state.replacing ? `Pick a section to swap in for ${shortName(state.replacing)}` : `Comparing ${items.length} of ${m.MAX_COMPARE}`),
    make('div', { class: 'tray-items' }, ...items.map(key => { const chip = make('button', { type: 'button', class: 'tray-chip', onclick: () => { setCompare(items.filter(item => item !== key), `${shortName(key)} removed.`); ($('tray').querySelector('button') || $('add-compare')).focus({ preventScroll: true }); } }, `${shortName(key)} `, several ? make('small', {}, tag(m.parseKey(key).layout)) : null, make('span', { class: 'sr-only' }, ', remove from comparison'), make('span', { 'aria-hidden': 'true' }, '×')); return chip; })),
    state.replacing ? make('button', { type: 'button', class: 'text-button', onclick: () => { state.replacing = null; render(); } }, 'Cancel') : make('button', { type: 'button', class: 'tray-go', id: 'tray-go', onclick: showCompare }, items.length > 1 ? 'See comparison' : 'See details'));
}
function showCompare() { $('compare').scrollIntoView({ block: 'start', behavior: state.paused ? 'auto' : 'smooth' }); $('compare-heading').focus({ preventScroll: true }); }

let comparisonTurn = 0;
async function renderCompare() {
  const turn = ++comparisonTurn, items = [...state.compare];
  $('compare-empty').hidden = items.length > 0; $('compare-clear').hidden = !items.length; $('compare-share').hidden = !items.length;
  const loaded = await Promise.all(items.map(async key => { const { layout, section } = m.parseKey(key); try { const its = await loadModel(layout), found = its.byId.get(section); return { key, model: its, section: found && !found.closed ? found : null }; } catch { return { key, failed: true }; } }));
  if (turn !== comparisonTurn) return;
  // Sections that no longer exist are dropped. A failed download is kept so it can be retried.
  const gone = loaded.filter(item => !item.section && !item.failed).map(item => item.key);
  if (gone.length) { state.compare = state.compare.filter(key => !gone.includes(key)); toast('A compared section is not available in its layout, so it was removed.'); render(); return; }
  renderTray();
  const layouts = new Set(loaded.map(item => m.parseKey(item.key).layout));
  setText('compare-note', !items.length ? '' : layouts.size > 1 ? 'These sections come from different layouts. “Closest” and “furthest” describe a section within its own layout, so they cannot be compared across layouts.' : items.length === 1 ? 'Add another section to see them side by side.' : 'Positions are described within this layout. Seatpeek does not pick a best seat, because that depends on what matters to you.');
  $('compare-list').style.setProperty('--count', items.length);
  $('compare-list').replaceChildren(...loaded.map((item, i) => { const card = item.failed ? failedCard(item.key) : compareCard(item); card.style.setProperty('--column', i + 1); return card; }));
  drawPreviews();
}
function failedCard(key) { return make('li', { class: 'compare-card failed' }, make('h3', {}, m.parseKey(key).section), make('p', {}, 'This section’s layout did not load.'), make('button', { type: 'button', class: 'secondary', onclick: renderCompare }, 'Try again'), removeButton(key, m.parseKey(key).section)); }
const removeButton = (key, name) => make('button', { type: 'button', class: 'card-action', 'aria-label': `Remove ${name} from comparison`, onclick: () => { setCompare(state.compare.filter(item => item !== key), `${name} removed.`); $('compare-heading').focus({ preventScroll: true }); } }, 'Remove');

function compareCard({ key, model: its, section }) {
  const facts = m.describe(its, section), { layout, venue } = its;
  const status = facts.categories.length ? facts.status === 'documented' ? 'From the event plan' : facts.inferred ? 'Inferred from a low-resolution plan, unverified' : 'Unverified, from a low-resolution plan' : '';
  const line = (name, value, note, key) => make('div', { class: key ? 'key' : '' }, make('dt', {}, name), make('dd', {}, value, note ? make('small', {}, note) : null));
  const map = miniMap(its, section); map.removeAttribute('aria-hidden'); map.setAttribute('role', 'img'); map.setAttribute('aria-label', `Map showing where ${section.name} is. ${facts.viewing}.`);
  // The caption matches what is shown: a map first, then a 3D picture if one can be drawn.
  const view = make('figure', { class: 'preview', 'data-key': key }, make('div', { class: 'preview-image' }, map), make('figcaption', {}, 'Section location and viewing direction.'));
  const points = (title, list, kind, none) => make('div', { class: `points ${kind}` }, make('h4', {}, title), list.length ? make('ul', {}, ...list.map(text => make('li', {}, text))) : make('p', {}, none));
  const card = make('li', { class: 'compare-card' },
    make('div', { class: 'card-head' }, make('h3', {}, section.name), make('p', { class: 'card-event' }, title(layout)), make('p', { class: 'card-venue' }, `${venue.name}${layout.kind === 'illustrative' ? ' · not a real event' : ''}`)),
    view,
    make('dl', {},
      // The four main differences come first and stand out.
      line('Stage position', facts.near, 'To the main stage, within this layout only', true), line('Viewing direction', facts.viewing, layout.kind === 'event' ? 'Estimated from the plan' : 'Estimated from Seatpeek’s drawing', true), line('Seating tier', facts.tier, facts.height, true), line('Price', facts.price, facts.price === m.NOT_PROVIDED ? '' : facts.sure ? 'Printed on the plan, not a live price' : 'Category price on the plan, not a live price', true),
      line('Ticket category', facts.ticket, status), line('Runway', facts.runway), line('Restricted view', facts.restrictedNote)),
    points('In its favour', facts.pros, 'pros', 'Nothing specific documented.'), points('Worth knowing', facts.cons, 'cons', 'No additional limitations documented; sightlines remain unverified.'),
    make('div', { class: 'card-actions' },
      make('button', { type: 'button', class: 'card-action', 'aria-label': `${threeState === 'failed' ? 'Show on plan' : 'Open view'}: ${section.name}`, onclick: () => openKey(key, 'pov') }, threeState === 'failed' ? 'Show on plan' : 'Open view'),
      make('button', { type: 'button', class: 'card-action', 'aria-label': `Replace ${section.name}`, onclick: async () => { if (layout.id !== model.layout.id) await openLayout(layout.id, { announce: false }); state.replacing = key; state.choosing = null; setView(state.view === 'pov' ? 'orbit' : state.view, { reveal: true }); $('scene').focus({ preventScroll: true }); toast(`Pick a section to swap in for ${section.name}.`); } }, 'Replace'),
      removeButton(key, section.name)));
  card.querySelectorAll(':scope > :not(dl), dl > *').forEach((part, i) => part.style.setProperty('--row', i + 1)); return card;
}

// Preview pictures are drawn one at a time, once the comparison is on screen.
let drawing = false;
async function drawPreviews() {
  if (drawing || !previewsReady || !state.compare.length) return;
  if (threeState === 'idle') { await need3D(); }
  if (threeState !== 'ready') return; drawing = true;
  try {
    for (let box; (box = document.querySelector('.preview:not([data-drawn])'));) {
      box.dataset.drawn = 'yes'; await new Promise(resolve => setTimeout(resolve, 30));
      const { layout, section } = m.parseKey(box.dataset.key), its = await loadModel(layout), item = its.byId.get(section); if (!box.isConnected) continue;
      const url = arena.still(its, item, m.eyeLevel(state.height, standing(item) ? 'standing' : 'seated')); if (!url) break;
      const map = box.querySelector('.mini-map'), middle = `the middle of ${item.kind === 'tier' ? 'the section' : item.kind === 'standing' ? 'the pen' : 'the block'}`; map.classList.add('corner'); map.removeAttribute('role'); map.removeAttribute('aria-label'); map.setAttribute('aria-hidden', 'true');
      box.querySelector('.preview-image').prepend(make('img', { src: url, alt: `Illustrative 3D view of the main stage from the middle of ${item.name}`, width: 480, height: 300 }));
      box.querySelector('figcaption').textContent = `Illustrative 3D view from ${middle}, facing the main stage. Not a measured sightline.`;
    }
  } finally { drawing = false; }
}

/* ---------- Saved sections ---------- */

async function openKey(key, view) {
  const { layout, section } = m.parseKey(key);
  if (!index.layouts.some(item => item.id === layout)) { toast('That layout is no longer available.'); return; }
  if (layout !== model.layout.id && !await openLayout(layout, { announce: false })) return;
  const found = model.byId.get(section); if (!found || found.closed) { toast('That section is not available in this layout.'); return; }
  choose(found); setView(view && threeState !== 'failed' ? view : state.view === 'pov' ? 'pov' : state.view, { reveal: true }); $('scene').focus({ preventScroll: true });
}
async function renderFavourites() {
  const items = state.favourites; $('favourites-empty').hidden = items.length > 0;
  await Promise.allSettled([...new Set(items.map(key => m.parseKey(key).layout))].filter(id => index.layouts.some(item => item.id === id)).map(loadModel)); if (items !== state.favourites) return;
  $('favourites').replaceChildren(...items.map(key => { const { layout } = m.parseKey(key), name = models.get(layout)?.byId.get(m.parseKey(key).section)?.name || `Section ${shortName(key)}`; return make('li', {}, make('button', { type: 'button', class: 'saved-open', onclick: () => openKey(key) }, make('strong', {}, name), make('small', {}, tag(layout) || 'Layout not available')), make('button', { type: 'button', class: 'saved-remove', 'aria-label': `Remove ${name} from saved sections`, onclick: () => { state.favourites = items.filter(item => item !== key); store(); render(); toast(`${name} is no longer saved.`); $('saved-heading').focus({ preventScroll: true }); } }, '×')); }));
}

/* ---------- Sources and accuracy, from the data files ---------- */

function renderAccuracy() {
  const { venue, layout } = model, statuses = { verified: 'Verified', approximate: 'Approximate', unknown: 'Unknown' };
  const chip = status => make('span', { class: `status ${status}` }, statuses[status]);
  const sources = list => make('ul', { class: 'sources' }, ...list.map(source => make('li', {}, source.url || source.file ? make('a', { href: source.url || source.file, target: '_blank', rel: 'noopener' }, source.title) : source.title, make('small', {}, `Checked ${new Date(source.checked).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}. ${source.supports}`))));
  $('accuracy').replaceChildren(
    make('h3', {}, venue.name), make('p', {}, venue.address), make('dl', { class: 'facts' }, make('div', {}, make('dt', {}, 'Map and heights'), make('dd', {}, chip(venue.geometry.status), venue.geometry.note)), ...venue.facts.map(fact => make('div', {}, make('dt', {}, fact.label), make('dd', {}, chip(fact.status), fact.value)))), sources(venue.sources),
    make('h3', {}, title(layout)), make('p', {}, [layout.categoryNote, layout.priceNote, layout.areaNote].filter(Boolean).join(' ')),
    ...(layout.inferred.length ? [make('p', {}, `For ${layout.inferred.join(', ')}, the number and category are inferred from colours and section order, not confirmed.`)] : []), sources(layout.sources));
  $('exo-notes').hidden = layout.theme !== 'exhorizon';
}

/* ---------- One render for everything ---------- */

function render() { renderFinder(); renderSelection(); renderLegend(); renderSetup(); renderTray(); renderScene(); renderFavourites(); renderCompareIfChanged(); syncLink(); }
let comparedKey = null;
function renderCompareIfChanged() { const key = `${state.compare.join()}|${threeState === 'failed'}|${state.height}`; if (key !== comparedKey) { comparedKey = key; renderCompare(); } }

/* ---------- Events ---------- */

function bind() {
  plan = createPlan($('plan-view'), { onPick: id => { const section = model.byId.get(id); section.closed ? toast(`Section ${id} is not on sale in this layout.`) : choose(section); } });
  $('venue').onchange = event => openLayout(index.layouts.find(layout => layout.venue === event.target.value).id);
  $('layout').onchange = event => openLayout(event.target.value);
  $('orbit').onclick = () => setView('orbit'); $('planview').onclick = () => setView('plan'); $('seatview').onclick = () => setView('pov');
  $('open-view').onclick = $('pov').onclick = () => setView('pov', { reveal: true });
  $('overview').onclick = () => { setView('orbit'); $('orbit').focus({ preventScroll: true }); };
  // From some sections the runway is in line with the main stage, so the view hardly turns.
  const sameWay = () => { const { main, runway } = model.layout.stage, [x, z] = state.section.centre, turn = at => Math.atan2(at[0] - x, at[1] - z), gap = Math.abs(turn(main) - turn(runway.focus)); return Math.min(gap, 2 * Math.PI - gap) < .12; };
  const face = facing => { state.facing = facing; renderScene(); arena?.face(); toast(facing !== 'runway' ? 'Facing the main stage.' : sameWay() ? `The ${model.layout.stage.runway.name} is straight ahead, in line with the main stage.` : `Facing the ${model.layout.stage.runway.name}.`); };
  $('face-stage').onclick = () => face('stage'); $('face-runway').onclick = () => face('runway');
  $('quality').value = quality(); if (!$('quality').value) $('quality').value = 'auto';
  $('quality').onchange = event => { try { storage?.setItem('seatpeek.quality', event.target.value); } catch { /* lasts until the page closes */ } arena?.setQuality(event.target.value); };
  $('eyeheight').onchange = event => { setPosture(event.target.value); render(); };
  $('people').onchange = event => { state.people = event.target.checked; render(); };
  const zoom = factor => state.view === 'plan' || !arena ? plan.zoomBy(factor) : arena.zoomBy(factor), reset = () => state.view === 'plan' || !arena ? plan.reset() : state.view === 'pov' ? face(state.facing) : arena.overview();
  $('plus').onclick = () => zoom(1.25); $('minus').onclick = () => zoom(.8); $('reset').onclick = reset;
  $('scene').addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (turn) state.view === 'plan' || !arena ? plan.pan(...turn) : arena.turn(turn[0] * .1, state.view === 'pov' ? turn[1] * -.08 : turn[1] * -.08);
    else if (event.key === '+' || event.key === '=') zoom(1.25); else if (event.key === '-') zoom(.8); else if (event.key === '0') reset(); else return;
    event.preventDefault();
  });
  $('pause-motion').onclick = () => { state.paused = !state.paused; renderScene(); };
  $('add-compare').onclick = toggleCompare;
  $('favourite').onclick = () => { const key = m.keyFor(model.layout.id, state.section.id), kept = state.favourites.includes(key); state.favourites = kept ? state.favourites.filter(item => item !== key) : [...state.favourites, key]; store(); render(); toast(kept ? `${state.section.name} is no longer saved.` : `${state.section.name} saved on this device.`); };
  $('compare-clear').onclick = () => { const before = state.compare; state.replacing = null; setCompare([], 'Comparison cleared.'); $('compare-heading').focus({ preventScroll: true }); $('compare-undo').hidden = false; $('compare-undo').onclick = () => { $('compare-undo').hidden = true; setCompare(before, 'Comparison restored.'); }; };
  $('compare-start').onclick = () => { $('viewer').scrollIntoView({ block: 'start', behavior: state.paused ? 'auto' : 'smooth' }); $('scene').focus({ preventScroll: true }); };
  const copy = async () => { syncLink(); try { await navigator.clipboard.writeText(location.href); toast('Link copied.'); } catch { toast('Copy the link from your address bar.'); } };
  $('share').onclick = copy; $('compare-share').onclick = copy;
  $('ticket-form').onsubmit = event => {
    event.preventDefault(); const typed = $('section').value, section = m.findSection(model, typed);
    if (!typed.trim()) return fieldError('Enter a section, or pick one from the list.');
    if (!section) return fieldError(`We can’t find “${typed.trim().slice(0, 20)}” in this layout. Check the number, or pick a section from the list.`);
    if (section.closed) return fieldError(`Section ${section.id} is not on sale in this layout.`);
    const row = standing(section) ? '' : $('row').value.trim(), seat = standing(section) ? '' : $('seat').value.trim();
    if (row && !m.validTicketNumber(row)) return fieldError('Use a whole number for the row, such as 12.', 'row');
    if (seat && !m.validTicketNumber(seat)) return fieldError('Use a whole number for the seat, such as 8.', 'seat');
    choose(section, { row, seat, from: 'form' }); $('viewer').scrollIntoView({ block: 'start', behavior: state.paused ? 'auto' : 'smooth' });
  };
  $('pen-depth').onchange = event => { state.depth = event.target.value; render(); }; $('pen-side').onchange = event => { state.side = event.target.value; render(); };
  $('viewer-height').onchange = event => { const ok = m.validHeight(event.target.value.trim()); setText('height-error', ok ? '' : 'Enter a height from 90 to 220 cm.'); ok ? event.target.removeAttribute('aria-invalid') : event.target.setAttribute('aria-invalid', 'true'); if (ok) { state.height = Number(event.target.value); render(); } };
  $('crowd-normal').onclick = () => { state.crowd = 'normal'; render(); };
  $('crowd-show').onclick = () => { state.crowd = 'show'; render(); window.EXOPlaylist.concert(); };
  $('fallback-retry').onclick = () => { threeState = 'idle'; state.view = 'orbit'; render(); };
  $('about').onclick = () => $('info').showModal(); $('close').onclick = () => $('info').close();
  new IntersectionObserver(entries => { if (entries.at(-1).isIntersecting) { previewsReady = true; drawPreviews(); } }, { rootMargin: '200px' }).observe($('compare'));
}

async function start() {
  try { index = await read('index.json'); } catch { $('viewer').classList.add('empty'); $('load-error').hidden = false; $('load-retry').onclick = start; return; }
  const link = m.parseLink(location.search, index); $('viewer').classList.remove('empty');
  Object.assign(state, { height: link.height, people: link.people, crowd: link.crowd, depth: link.depth, side: link.side });
  if (link.compare) {
    state.compare = link.compare; state.linked = saved.compare.join() !== link.compare.join();
    // The visitor's own comparison stays stored, and one press brings it back.
    if (state.linked && saved.compare.length) { $('compare-mine').hidden = false; $('compare-mine').onclick = () => setCompare(saved.compare.filter(key => index.layouts.some(item => item.id === m.parseKey(key).layout)), 'Your saved comparison is back.'); }
  }
  state.compare = state.compare.filter(key => index.layouts.some(item => item.id === m.parseKey(key).layout));
  await Promise.allSettled([...new Set(state.compare.map(key => m.parseKey(key).layout))].map(loadModel));
  // Set the view after the layout, so a link to a section view does not load twice.
  state.view = link.view === 'plan' || !link.zone ? link.view : 'plan'; if (state.view === 'pov') state.view = 'orbit';
  if (!await openLayout(link.layout, { announce: false })) return;
  const section = m.findSection(model, link.zone), notices = [...link.notices];
  if (link.zone && (!section || section.closed)) notices.push(`Section ${link.zone.slice(0, 12)} is not in this layout.`);
  else if (section) { choose(section, standing(section) ? {} : { row: link.row, seat: link.seat }); setText('ticket-status', ''); }
  if (link.eye) setPosture(link.eye);
  state.view = link.view === 'pov' && !state.section ? 'orbit' : link.view; render();
  if (notices.length) toast(notices.join(' '));
  // A shared Concert link asks for the soundtrack, as the Concert button does.
  if (state.crowd === 'show') window.EXOPlaylist.concert();
}
bind(); start();
