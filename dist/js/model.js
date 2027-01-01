// Seatpeek's rules, with no page or 3D code, so they can be tested in Node.
// A "venue" holds permanent seating. A "layout" is one event's stage, floor and ticket plan.

export const MAX_COMPARE = 3;
export const NOT_PROVIDED = 'Not provided';
export const MAYBE_RESTRICTED = 'May be restricted view — inferred from the supplied plan; confirm with the organiser.';
const STORE_KEY = 'seatpeek.v1';
const VIEWS = ['orbit', 'plan', 'pov'];
const LINK_KEYS = ['venue', 'layout', 'zone', 'view', 'compare'];

/* ---------- Geometry ---------- */

export const centroid = polygon => polygon.reduce((sum, p) => [sum[0] + p[0] / polygon.length, sum[1] + p[1] / polygon.length], [0, 0]);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// A point inside a section: u runs across it, v runs from the front row to the back.
export function pointIn(section, u, v) {
  const n = section.outward, t = [-n[1], n[0]];
  const local = section.polygon.map(p => [p[0] * t[0] + p[1] * t[1], p[0] * n[0] + p[1] * n[1]]);
  const depths = local.map(p => p[1]), near = Math.min(...depths), far = Math.max(...depths);
  const depth = near + (far - near) * Math.max(.015, Math.min(.985, v));
  const crossings = [];
  local.forEach((a, i) => {
    const b = local[(i + 1) % local.length];
    if ((a[1] <= depth && b[1] > depth) || (b[1] <= depth && a[1] > depth)) crossings.push(a[0] + (depth - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
  });
  const low = Math.min(...crossings), high = Math.max(...crossings), across = low + (high - low) * u;
  return [n[0] * depth + t[0] * across, n[1] * depth + t[1] * across];
}

export function insidePolygon([x, z], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/* ---------- Joining a venue and an event layout ---------- */

export function buildModel(venue, layout) {
  if (layout.venue !== venue.id) throw new Error(`Layout ${layout.id} belongs to ${layout.venue}, not ${venue.id}`);
  const tiers = Object.fromEntries(venue.tiers.map(tier => [tier.id, tier]));
  const closed = new Set(layout.closed);
  const sections = venue.sections.map(section => ({
    ...section, kind: 'tier', name: `Section ${section.id}`, short: section.id, aliases: [], tierInfo: tiers[section.tier],
    centre: centroid(section.polygon), closed: closed.has(section.id),
    category: layout.sections[section.id]?.category || null, front: layout.sections[section.id]?.front || null
  }));
  const areas = layout.areas.map(area => ({ ...area, tier: 'floor', tierInfo: null, outward: layout.stage.facing, centre: centroid(area.polygon), closed: false, front: null }));
  const all = [...areas, ...sections];
  return { venue, layout, sections: all, open: all.filter(section => !section.closed), byId: new Map(all.map(section => [section.id, section])) };
}

export const normaliseSection = value => String(value ?? '').trim().toUpperCase().replace(/^SECTION\s*/, '');

export function findSection(model, value) {
  const id = normaliseSection(value);
  if (!id) return null;
  const bare = id.replace(/^STANDING\s+/, '');
  return model.byId.get(id) || model.sections.find(section => section.aliases.includes(id) || section.aliases.includes(bare) || section.name.toUpperCase() === id) || null;
}

export function areaGroups(model) {
  const groups = model.venue.tiers.map(tier => ({ id: tier.id, label: tier.label, caption: tier.name, sections: model.open.filter(section => section.tier === tier.id) }));
  const floor = model.open.filter(section => section.tier === 'floor');
  if (floor.length) {
    const standing = floor.every(section => section.kind === 'standing');
    groups.push({ id: 'floor', label: standing ? 'Standing' : 'Floor', caption: standing ? 'Standing areas on the floor' : 'Standing pens and seated blocks on the floor', sections: floor });
  }
  return groups;
}

// The year comes first, so a narrow picker never cuts it off.
export const isPast = (layout, today) => layout.kind === 'event' && layout.date < today;
export function layoutTitle(layout, today) {
  return layout.kind === 'event' ? `${layout.date.slice(0, 4)}${isPast(layout, today) ? ' (past)' : ''} · ${layout.name}` : `Illustrative layout · ${layout.name}`;
}
export const layoutTag = layout => layout.kind === 'event' ? `${layout.shortName} ${layout.date.slice(0, 4)}` : layout.shortName;

/* ---------- What a section is like ----------
   No source gives a reliable scale, so nothing here returns a distance or an angle in numbers. */

const third = (value, values) => {
  const rank = values.filter(other => other < value - 1e-9).length / Math.max(1, values.length - 1);
  return rank < 1 / 3 ? 0 : rank < 2 / 3 ? 1 : 2;
};

export function stageAngle(model, section) {
  const { main, facing } = model.layout.stage, dx = section.centre[0] - main[0], dz = section.centre[1] - main[1];
  return Math.acos(Math.max(-1, Math.min(1, (dx * facing[0] + dz * facing[1]) / (Math.hypot(dx, dz) || 1)))) * 180 / Math.PI;
}

export function describe(model, section) {
  const { layout, venue } = model, { stage } = layout, from = target => model.open.map(other => distance(other.centre, target));
  const mainThird = third(distance(section.centre, stage.main), from(stage.main));
  const runwayThird = stage.runway ? third(distance(section.centre, stage.runway.focus), from(stage.runway.focus)) : null;
  const angle = stage.inRound ? null : stageAngle(model, section);
  const right = (section.centre[0] - stage.main[0]) * stage.facing[1] - (section.centre[1] - stage.main[1]) * stage.facing[0];
  const side = right > 0 ? 'right' : 'left';
  const near = ['Among the closest sections', 'About midway', 'Among the furthest sections'], short = ['Among the closest', 'About midway', 'Among the furthest'];
  const band = angle === null ? 'round' : angle < 18 ? 'front' : angle < 42 ? 'slight' : angle < 68 ? 'wide' : angle < 95 ? 'side' : 'behind';
  const viewing = {
    round: 'Seen from all sides, so there is no single front',
    front: 'Faces the front of the stage',
    slight: `Slightly ${side} of centre, as you face the stage`,
    wide: `Well to the ${side}, as you face the stage`,
    side: `Side-on, from the ${side} as you face the stage`,
    behind: 'Behind or level with the front of the stage'
  }[band];

  const categories = [section.front && { ...layout.categories[section.front.category], part: 'front part' }, section.category && { ...layout.categories[section.category], part: section.front ? 'rest of the section' : '' }].filter(Boolean);
  const label = category => category.part && categories.length > 1 ? `${category.name} (${category.part})` : category.name;
  const restricted = categories.some(category => category.restricted);
  const inferred = layout.inferred.includes(section.id), sure = layout.categoryStatus === 'documented', may = text => sure ? text : `May be ${text}`;
  const floor = section.tier === 'floor';

  const pros = [], cons = [];
  if (band === 'front') pros.push('Faces the front of the stage.');
  if (mainThird === 0) pros.push('Among the closest to the main stage in this layout.');
  if (runwayThird === 0) pros.push(`Among the closest to the ${stage.runway.name}.`);
  if (!floor) pros.push(section.tierInfo === venue.tiers[0] ? 'Raised above the floor crowd.' : 'Higher up, with a wider look over the whole stage and floor.');
  if (floor) cons.push(section.kind === 'standing' ? 'Flat floor, so people in front can block your view. You stand throughout.' : 'Flat floor, so people in front can block your view.');
  if (mainThird === 2) cons.push('Among the furthest from the main stage. You may rely on the screens.');
  if (band === 'wide') cons.push('An angled view, so part of the stage set may be hidden.');
  if (band === 'side') cons.push('A side-on view. The set, screens or speakers may hide part of the stage.');
  if (band === 'behind') cons.push('Behind or beside the stage in this layout. It may not be sold, or may see very little.');
  if (restricted) cons.push(sure ? 'Sold as restricted view on the event plan.' : MAYBE_RESTRICTED);

  return {
    tier: floor ? (section.kind === 'standing' ? 'Floor, standing' : 'Floor, seated') : section.tierInfo.name,
    height: floor ? 'Floor level' : section.tierInfo.description,
    mainStage: `${near[mainThird]} ${mainThird === 0 ? 'to' : 'from'} the main stage`,
    runway: stage.runway ? `${near[runwayThird]} ${runwayThird === 0 ? 'to' : 'from'} the ${stage.runway.name}` : 'No runway in this layout',
    near: short[mainThird], viewing, band,
    restricted, restrictedNote: restricted ? sure ? 'Listed as restricted view on the event plan.' : MAYBE_RESTRICTED : layout.kind === 'event' ? sure ? 'None listed on the plan. That does not guarantee a clear view.' : 'None seen in our unverified reading of the plan. Confirm with the organiser.' : 'No information. This is not a real event.',
    categories: categories.map(category => ({ ...category, label: label(category) })),
    sure, ticket: categories.length ? may(categories.map(label).join(', ')) : NOT_PROVIDED,
    price: categories.length && categories.every(category => Number.isFinite(category.price)) ? categories.map(category => `${layout.currency}${category.price}${categories.length > 1 ? ` (${category.part})` : ''}`).join(', ') + (sure ? '' : categories.length > 1 ? ', if these categories are right' : ', if this category is right') : NOT_PROVIDED,
    status: layout.categoryStatus, inferred,
    pros, cons
  };
}

/* ---------- Comparison and favourites ---------- */

export const keyFor = (layoutId, sectionId) => `${layoutId}:${sectionId}`;
export function parseKey(key) {
  const cut = String(key).indexOf(':');
  return cut < 1 || cut === key.length - 1 ? null : { layout: key.slice(0, cut), section: key.slice(cut + 1) };
}
const cleanKeys = value => Array.isArray(value) ? [...new Set(value.filter(key => typeof key === 'string' && parseKey(key)))] : [];

export function addToCompare(list, key) {
  if (list.includes(key)) return { list, result: 'already' };
  if (list.length >= MAX_COMPARE) return { list, result: 'full' };
  return { list: [...list, key], result: 'added' };
}
export function replaceInCompare(list, oldKey, newKey) {
  if (!list.includes(oldKey) || list.includes(newKey)) return list;
  return list.map(key => key === oldKey ? newKey : key);
}

// Storage can be missing, full or blocked. Seatpeek keeps working without it.
export function loadSaved(storage) {
  try {
    const saved = JSON.parse(storage.getItem(STORE_KEY)) || {};
    return { favourites: cleanKeys(saved.favourites), compare: cleanKeys(saved.compare).slice(0, MAX_COMPARE) };
  } catch { return { favourites: [], compare: [] }; }
}
export function save(storage, { favourites, compare }) {
  try { storage.setItem(STORE_KEY, JSON.stringify({ favourites, compare })); return true; } catch { return false; }
}

/* ---------- Links ---------- */

const wholeNumber = value => /^\d{1,4}$/.test(String(value)) && Number(value) > 0;
export const validHeight = value => /^\d+$/.test(String(value)) && Number(value) >= 90 && Number(value) <= 220;
export const validTicketNumber = wholeNumber;

// Links from before venues existed have a "zone" but no "layout". They open the original event.
// A link decides the whole comparison, even when that is "none". Only the bare address
// returns null, which means: use what this visitor saved.
export function parseLink(search, index) {
  const q = new URLSearchParams(search), notices = [];
  let layout = index.layouts.find(item => item.id === q.get('layout'));
  let zone = normaliseSection(q.get('zone'));
  if (!layout && q.get('layout')) {
    layout = index.layouts.find(item => item.venue === q.get('venue'));
    notices.push('The layout in this link is not available, so another one is shown.');
    zone = '';
  }
  if (!layout && q.get('venue')) layout = index.layouts.find(item => item.venue === q.get('venue'));
  layout ||= index.layouts.find(item => item.id === index.defaultLayout);
  const asked = cleanKeys((q.get('compare') || '').split(',').map(key => key.trim()).filter(Boolean));
  const known = asked.filter(key => index.layouts.some(item => item.id === parseKey(key).layout));
  if (known.length < asked.length) notices.push('A compared section in this link is no longer available.');
  if (known.length > MAX_COMPARE) notices.push(`Only the first ${MAX_COMPARE} compared sections were kept.`);
  const part = value => ['0.15', '0.5', '0.85'].includes(value) ? value : '0.5';
  return {
    layout: layout.id, zone, notices,
    compare: [...q.keys()].some(key => LINK_KEYS.includes(key)) ? known.slice(0, MAX_COMPARE) : null,
    view: VIEWS.includes(q.get('view')) ? q.get('view') : 'orbit',
    eye: ['seated', 'standing'].includes(q.get('eye')) ? q.get('eye') : null,
    height: validHeight(q.get('height')) ? Number(q.get('height')) : 165,
    people: q.get('people') !== '0',
    crowd: ['show', 'concert'].includes(q.get('crowd')) ? 'show' : 'normal',
    row: wholeNumber(q.get('row')) ? q.get('row') : '', seat: wholeNumber(q.get('seat')) ? q.get('seat') : '',
    depth: part(q.get('depth')), side: part(q.get('side'))
  };
}

export function buildLink(state) {
  const q = new URLSearchParams({ venue: state.venue, layout: state.layout });
  if (state.section) q.set('zone', state.section);
  q.set('view', state.view);
  q.set('eye', state.eye);
  q.set('height', String(state.height));
  q.set('people', state.people ? '1' : '0');
  q.set('crowd', state.crowd);
  if (state.section && state.standing) { q.set('depth', state.depth); q.set('side', state.side); }
  else if (state.section) { if (state.row) q.set('row', state.row); if (state.seat) q.set('seat', state.seat); }
  q.set('compare', state.compare.join(','));
  // Colons and commas are safe in a query and keep the link readable.
  return '?' + q.toString().replace(/%3A/g, ':').replace(/%2C/g, ',');
}

// Standing eye level is height minus 11 cm. Seated is a 45 cm seat plus 46% of that.
export const eyeLevel = (height, posture) => { const standing = (height - 11) / 100; return posture === 'standing' ? standing : .45 + standing * .46; };
