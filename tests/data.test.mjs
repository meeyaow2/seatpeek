import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildModel, describe, areaGroups, pointIn, insidePolygon } from '../dist/js/model.js';

const read = file => JSON.parse(readFileSync(new URL(`../dist/data/${file}`, import.meta.url)));
const index = read('index.json');
const venues = Object.fromEntries(index.venues.map(item => [item.id, read(item.file)]));
const models = index.layouts.map(item => { const layout = read(item.file); return buildModel(venues[layout.venue], layout); });

test('the index matches its files and has a default layout', () => {
  assert.ok(index.layouts.some(item => item.id === index.defaultLayout));
  for (const item of index.venues) assert.equal(venues[item.id].id, item.id);
  for (const [i, item] of index.layouts.entries()) { assert.equal(models[i].layout.id, item.id); assert.equal(models[i].layout.venue, item.venue); }
});

test('every venue fact is sourced or marked unknown, and every source is dated', () => {
  for (const venue of Object.values(venues)) for (const fact of venue.facts) {
    if (fact.status === 'unknown') assert.match(fact.value, /Not provided/);
    else assert.ok(venue.sources.some(source => source.id === fact.source), `${venue.id}: ${fact.label}`);
  }
  for (const source of [...Object.values(venues), ...models.map(model => model.layout)].flatMap(item => item.sources)) {
    assert.match(source.checked, /^\d{4}-\d\d-\d\d$/); assert.ok(source.supports);
    if (source.file) assert.ok(existsSync(new URL(`../dist/${source.file}`, import.meta.url)), source.file);
  }
});

test('section ids are unique and every layout reference exists', () => {
  for (const { venue, layout, sections } of models) {
    assert.equal(new Set(sections.map(section => section.id)).size, sections.length, layout.id);
    const ids = new Set(venue.sections.map(section => section.id));
    for (const id of [...Object.keys(layout.sections), ...layout.closed, ...layout.inferred]) assert.ok(ids.has(id), `${layout.id}: ${id}`);
    for (const id of layout.closed) assert.ok(!layout.sections[id], `${id} is both closed and on sale`);
    for (const section of sections) if (section.category) assert.ok(layout.categories[section.category], section.id);
  }
});

test('illustrative layouts carry no categories, prices or restricted-view claims', () => {
  for (const model of models.filter(model => model.layout.kind === 'illustrative')) {
    assert.deepEqual(model.layout.categories, {});
    for (const section of model.open) { const facts = describe(model, section); assert.equal(facts.price, 'Not provided'); assert.equal(facts.ticket, 'Not provided'); assert.equal(facts.restricted, false); }
  }
});

test('EXhOrizon keeps its uncertainty and restricted sections', () => {
  const model = models.find(model => model.layout.id === 'exhorizon-2026');
  assert.equal(model.layout.categoryStatus, 'unverified');
  assert.deepEqual(model.layout.inferred, ['208', '209', '214', '215', '218', '224', '227', '228', '233', '234']);
  assert.equal(describe(model, model.byId.get('208')).inferred, true);
  assert.deepEqual(model.open.filter(section => describe(model, section).restricted).map(section => section.id), ['208', '234', '308', '334']);
});

test('camera points fall inside every section', () => {
  for (const model of models) for (const section of model.open) assert.ok(insidePolygon(pointIn(section, .5, .5), section.polygon), `${model.layout.id} ${section.id}`);
});

test('every open section can be reached from the section picker', () => {
  for (const model of models) assert.equal(areaGroups(model).flatMap(group => group.sections).length, model.open.length);
});

test('sections in the same ring do not overlap', () => {
  for (const venue of Object.values(venues)) for (const a of venue.sections) for (const b of venue.sections) {
    if (a === b || a.tier !== b.tier) continue;
    // The traced concert plan draws these two corner sections touching.
    if (venue.id === 'singapore-indoor-stadium' && ['313', '314'].includes(a.id) && ['313', '314'].includes(b.id)) continue;
    for (const u of [.2, .5, .8]) for (const v of [.2, .5, .8]) assert.ok(!insidePolygon(pointIn(a, u, v), b.polygon), `${venue.id}: ${a.id} and ${b.id}`);
  }
});
