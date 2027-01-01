import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../dist/js/model.js';

const read = file => JSON.parse(readFileSync(new URL(`../dist/data/${file}`, import.meta.url)));
const index = read('index.json');
const model = id => { const layout = read(`layouts/${id}.json`); return m.buildModel(read(`venues/${layout.venue}.json`), layout); };
const exo = model('exhorizon-2026'), show9 = model('super-show-9-2022'), end = model('national-end-stage'), round = model('national-centre-stage');
const state = { venue: 'national-stadium', layout: 'national-end-stage', section: '112', view: 'pov', eye: 'seated', height: 170, people: false, crowd: 'normal', row: '4', seat: '9', compare: ['exhorizon-2026:211', 'national-end-stage:112'] };

test('switching layout changes stage, floor and closed sections but not the venue', () => {
  assert.equal(exo.venue.id, show9.venue.id);
  assert.ok(m.findSection(exo, '221') && !m.findSection(exo, '221').closed);
  assert.equal(m.findSection(show9, '221').closed, true);
  assert.equal(m.findSection(exo, 'L'), null);
  assert.equal(m.findSection(show9, 'L').kind, 'seated');
  assert.throws(() => m.buildModel(end.venue, exo.layout));
});

test('sections can be typed the way people write them', () => {
  for (const [typed, id] of [['section 211', '211'], [' 310 ', '310'], ['pen a', 'PA'], ['Standing Pen B', 'PB'], ['a', 'PA']]) assert.equal(m.findSection(exo, typed)?.id, id, typed);
  assert.equal(m.findSection(end, '107a').id, '107A');
  assert.equal(m.findSection(exo, '999'), null);
  assert.equal(m.findSection(exo, ''), null);
});

test('descriptions are qualified and never give a distance or an angle', () => {
  for (const item of [exo, show9, end, round]) for (const section of item.open) {
    const facts = m.describe(item, section);
    for (const text of [facts.mainStage, facts.runway, facts.viewing, ...facts.pros, ...facts.cons]) assert.doesNotMatch(text, /\d|°|metre|best/i, text);
  }
});

test('viewing sides are given as the viewer faces the stage', () => {
  // The stage faces +x and East is +z. Facing the stage from the back, East is on the left.
  assert.match(m.describe(exo, exo.byId.get('212')).viewing, /left/);
  assert.match(m.describe(exo, exo.byId.get('229')).viewing, /right/);
  assert.equal(m.describe(exo, exo.byId.get('220')).band, 'front');
  assert.equal(m.describe(end, end.byId.get('150')).band, 'behind');
  assert.equal(m.describe(round, round.byId.get('112')).band, 'round');
  assert.equal(m.describe(round, round.byId.get('112')).runway, 'No runway in this layout');
});

test('prices show only where the plan gives them', () => {
  assert.equal(m.describe(exo, exo.byId.get('214')).price, 'S$348, if this category is right');
  assert.equal(m.describe(show9, show9.byId.get('330')).price, 'S$198');
  assert.equal(m.describe(exo, exo.byId.get('211')).price, 'S$388 (front part), S$348 (rest of the section), if these categories are right');
  assert.equal(m.describe(end, end.byId.get('112')).price, 'Not provided');
});

test('comparison holds three sections, without repeats', () => {
  let list = [];
  for (const key of ['x:1', 'x:2', 'x:3']) list = m.addToCompare(list, key).list;
  assert.equal(m.addToCompare(list, 'x:2').result, 'already');
  const full = m.addToCompare(list, 'x:4');
  assert.equal(full.result, 'full'); assert.equal(full.list.length, 3);
  assert.deepEqual(m.replaceInCompare(list, 'x:2', 'x:4'), ['x:1', 'x:4', 'x:3']);
  assert.deepEqual(m.replaceInCompare(list, 'x:2', 'x:3'), list);
});

test('favourites and comparison survive a reload, and bad storage is ignored', () => {
  const data = {}, storage = { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
  assert.equal(m.save(storage, { favourites: ['x:1'], compare: ['x:1', 'y:2'] }), true);
  assert.deepEqual(m.loadSaved(storage), { favourites: ['x:1'], compare: ['x:1', 'y:2'] });
  data['seatpeek.v1'] = '{broken'; assert.deepEqual(m.loadSaved(storage), { favourites: [], compare: [] });
  data['seatpeek.v1'] = '{"favourites":[1,"bad","x:1","x:1"],"compare":["a:1","a:2","a:3","a:4"]}';
  assert.deepEqual(m.loadSaved(storage), { favourites: ['x:1'], compare: ['a:1', 'a:2', 'a:3'] });
  const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); } };
  assert.deepEqual(m.loadSaved(blocked), { favourites: [], compare: [] }); assert.equal(m.save(blocked, { favourites: [], compare: [] }), false);
});

test('a shared link restores the venue, layout, section and comparison', () => {
  const link = m.parseLink(m.buildLink(state), index);
  for (const key of ['layout', 'view', 'eye', 'height', 'people', 'row', 'seat', 'compare']) assert.deepEqual(link[key], state[key], key);
  assert.equal(link.zone, '112'); assert.deepEqual(link.notices, []);
});

test('links from the first version of Seatpeek still open', () => {
  const link = m.parseLink('?zone=330&view=plan&eye=standing&height=150&people=0&crowd=show&row=3&seat=12', index);
  assert.equal(link.layout, 'exhorizon-2026'); assert.equal(link.zone, '330'); assert.equal(link.view, 'plan');
  assert.equal(link.eye, 'standing'); assert.equal(link.height, 150); assert.equal(link.people, false); assert.equal(link.crowd, 'show'); assert.equal(link.row, '3');
  assert.deepEqual(link.compare, [], 'an old link has no comparison, whatever the visitor saved'); assert.deepEqual(link.notices, []);
  assert.equal(m.findSection(exo, m.parseLink('?zone=pen%20a&depth=0.15&side=0.85', index).zone).id, 'PA');
  assert.equal(m.parseLink('?crowd=concert', index).crowd, 'show');
});

test('damaged links open something sensible and say so', () => {
  const link = m.parseLink('?venue=national-stadium&layout=gone&zone=112&view=nope&height=999&row=-1&depth=9&compare=gone:1,exhorizon-2026:211,x,exhorizon-2026:212,exhorizon-2026:213,exhorizon-2026:214', index);
  assert.equal(link.layout, 'national-end-stage'); assert.equal(link.view, 'orbit'); assert.equal(link.height, 165); assert.equal(link.row, ''); assert.equal(link.depth, '0.5');
  assert.equal(link.compare.length, 3); assert.equal(link.notices.length, 3);
  assert.equal(m.parseLink('?venue=nowhere', index).layout, 'exhorizon-2026');
});

test('unverified categories are never worded as fact', () => {
  for (const id of ['208', '234', '308', '334']) {
    const facts = m.describe(exo, exo.byId.get(id));
    for (const text of [facts.restrictedNote, facts.cons.at(-1)]) assert.equal(text, 'May be restricted view — inferred from the supplied plan; confirm with the organiser.');
  }
  for (const section of exo.open) { const facts = m.describe(exo, section); assert.match(facts.ticket, /^May be /); assert.match(facts.price, /right$/); assert.doesNotMatch([facts.restrictedNote, ...facts.cons].join(), /Sold as|Listed as/); }
  assert.ok(m.describe(show9, show9.byId.get('209')).cons.includes('Sold as restricted view on the event plan.'), 'a plan that prints it clearly keeps the plain wording');
});

test('titles lead with the year or say the layout is illustrative', () => {
  const on = '2026-12-31';
  assert.equal(m.layoutTitle(exo.layout, on), '2026 (past) · EXO PLANET #6 · EXhOrizon');
  assert.equal(m.layoutTitle(exo.layout, '2026-07-26'), '2026 · EXO PLANET #6 · EXhOrizon');
  assert.match(m.layoutTitle(show9.layout, on), /^2022 \(past\)/);
  for (const item of [end, round]) assert.match(m.layoutTitle(item.layout, on), /^Illustrative layout · /);
  for (const item of index.layouts) { const { layout } = model(item.id); for (const key of ['name', 'kind', 'date']) assert.equal(item[key], layout[key], `${item.id} ${key}`); }
});

test('a link always states its comparison, and only the bare address leaves it open', () => {
  const none = m.buildLink({ ...state, compare: [] }); assert.match(none, /compare=/); assert.deepEqual(m.parseLink(none, index).compare, []);
  const order = ['national-end-stage:112', 'exhorizon-2026:VIP-W', 'super-show-9-2022:L']; assert.deepEqual(m.parseLink(m.buildLink({ ...state, compare: order }), index).compare, order);
  assert.equal(m.parseLink('', index).compare, null); assert.equal(m.parseLink('?utm_source=x', index).compare, null);
});
