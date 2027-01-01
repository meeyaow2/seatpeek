// The 3D arena. It draws any venue and layout from the data files.
// Heights, rows, chairs, people and stage dressing are illustrative.
import { bounds, colourOf } from './plan.js';
import { centroid, pointIn, insidePolygon } from './model.js';
import { createPerformer, merged, paintScreen } from './show.js';

const STAGE_TOP = 2.2;
// Auto starts from the device and only ever steps down, when measured frames stay slow.
// "lite" drops decoration, far-crowd motion and live stage lights, and holds Concert mode to 30 frames a second.
export const TIERS = {
  high: { ratio: 2, pixels: Infinity, chairs: 20000, near: 160, fine: 6, far: 9000, spots: 2, washes: 2, beams: 9 },
  mid: { ratio: 1.5, pixels: Infinity, chairs: 9000, near: 80, fine: 4.5, far: 3000, spots: 0, washes: 2, beams: 9 },
  low: { ratio: 1, pixels: 700000, chairs: 3600, near: 14, fine: 0, far: 800, spots: 0, washes: 0, beams: 3, lite: true }
};
let loading = null;

const script = src => new Promise((resolve, reject) => {
  const tag = document.createElement('script'); tag.src = src; tag.onload = resolve;
  tag.onerror = () => { tag.remove(); reject(new Error(`${src} did not load`)); }; document.head.append(tag);
});
// Three.js and the crowd are only fetched when a 3D view is first needed.
export function loadArena() {
  loading ||= script('three.min.js').then(() => script('crowd.js')).then(() => window.THREE).catch(error => { loading = null; throw error; });
  return loading;
}

export const heightAt = (section, v) => {
  const tier = section.tierInfo;
  return tier ? tier.base + Math.min(tier.rows - 1, Math.floor(v * tier.rows)) * tier.rise : 0;
};

export function createArena(THREE, canvas, { onPick, onLook, onLost, onRestored, quality = 'auto' }) {
  const coarse = matchMedia('(pointer:coarse)').matches, light = coarse || (navigator.hardwareConcurrency || 8) <= 4;
  const start = light ? 'mid' : 'high'; let auto = !TIERS[quality], tier = auto ? start : quality, LIMITS = TIERS[tier];
  const reduced = matchMedia('(prefers-reduced-motion:reduce)');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  let ratio = Math.min(devicePixelRatio || 1, LIMITS.ratio);
  renderer.setPixelRatio(ratio);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, .1, 1200);
  const house = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); scene.add(house, sun, sun.target);
  const temp = new THREE.Object3D(), UP = new THREE.Vector3(0, 1, 0), vec = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ---------- Building one venue and layout ---------- */

  // Shading painted into the shape itself: darker towards the floor, at no cost per frame.
  function shaded(geometry, bottom) {
    const p = geometry.attributes.position, colors = []; geometry.computeBoundingBox(); const { min, max } = geometry.boundingBox;
    for (let i = 0; i < p.count; i++) { const k = bottom + (1 - bottom) * (p.getY(i) - min.y) / (max.y - min.y); colors.push(k, k, k); }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); return geometry;
  }
  // One chair: a pan, a leaning back and a pedestal, without the faces nobody sees.
  function chairShape(lite) {
    const piece = (w, h, d, y, z, lean, color, skip) => { const box = new THREE.BoxGeometry(w, h, d).toNonIndexed(), part = new THREE.BufferGeometry(); for (const name of ['position', 'normal']) { const list = box.attributes[name].array, keep = []; for (let side = 0; side < 6; side++) if (!skip.includes(side)) keep.push(...list.subarray(side * 18, side * 18 + 18)); part.setAttribute(name, new THREE.Float32BufferAttribute(keep, 3)); } temp.position.set(0, y, z); temp.rotation.set(lean, 0, 0); temp.scale.set(1, 1, 1); temp.updateMatrix(); return { geometry: part, color, matrix: temp.matrix.clone() }; };
    if (lite) return merged(THREE, [piece(.56, .44, .5, .24, 0, 0, '#a8a8a8', [0, 1, 3, 5]), piece(.56, .5, .07, .74, -.24, -.16, '#ffffff', [0, 1, 3])]);
    return merged(THREE, [piece(.48, .1, .44, .44, .02, -.08, '#c9c9c9', [3, 5]), piece(.48, .5, .07, .74, -.24, -.16, '#ffffff', [3]), piece(.1, .4, .26, .2, 0, 0, '#3c3c3c', [2, 3])]);
  }
  // Moves every edge inwards, for the recess under the stage lip.
  function inset(polygon, by) {
    const area = polygon.reduce((sum, a, i) => { const b = polygon[(i + 1) % polygon.length]; return sum + a[0] * b[1] - b[0] * a[1]; }, 0), way = Math.sign(area), n = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l * way, (b[0] - a[0]) / l * way]; };
    return polygon.map((p, i) => { const a = n(polygon.at(i - 1), p), b = n(p, polygon[(i + 1) % polygon.length]), k = by / Math.max(.5, 1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]; });
  }
  const sheet = (size, paint) => { const face = document.createElement('canvas'); face.width = face.height = size; paint(face.getContext('2d'), size); return new THREE.CanvasTexture(face); };

  // Nearly everything shares a few simple matte materials, which keeps start-up and frames quick.
  // Many boxes in one draw call. Each can carry its own colour and section.
  class Boxes {
    constructor() { this.items = []; }
    box(w, h, d, x, y, z, color, turn = 0, zone = null, lean = 0) {
      temp.position.set(x, y, z); temp.rotation.set(0, turn, lean); temp.scale.set(w, h, d); temp.updateMatrix();
      this.items.push({ matrix: temp.matrix.clone(), color, zone });
    }
    beam(a, b, size, color) {
      const from = vec(...a), to = vec(...b), length = from.distanceTo(to); if (length < .001) return;
      temp.position.copy(from).add(to).multiplyScalar(.5); temp.quaternion.setFromUnitVectors(UP, to.sub(from).normalize()); temp.scale.set(size, length, size); temp.updateMatrix();
      this.items.push({ matrix: temp.matrix.clone(), color, zone: null });
    }
    build(parent, { shape = shaded(new THREE.BoxGeometry(1, 1, 1), 1) } = {}) {
      const mesh = new THREE.InstancedMesh(shape, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, this.items.length)), color = new THREE.Color();
      this.items.forEach((item, i) => { mesh.setMatrixAt(i, item.matrix); mesh.setColorAt(i, color.set(item.color)); });
      mesh.count = this.items.length; mesh.frustumCulled = false; mesh.userData.items = this.items; parent.add(mesh); return mesh;
    }
  }

  function slab(polygon, top, depth, color, parent, options = {}) {
    const shape = new THREE.Shape(polygon.map(p => new THREE.Vector2(p[0], p[1])));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }); geometry.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, ...options }));
    mesh.position.y = top; parent.add(mesh); return mesh;
  }
  // All painted lines of an arena end up in one draw.
  let lines = { at: [], colors: [] };
  function edge(polygon, y, color, closed = true) {
    const c = new THREE.Color(color); for (let i = closed ? 0 : 1; i < polygon.length; i++) for (const p of [polygon.at(i - 1), polygon[i]]) { lines.at.push(p[0], y, p[1]); lines.colors.push(c.r, c.g, c.b); }
  }
  function drawLines(parent) {
    const shape = new THREE.BufferGeometry(); shape.setAttribute('position', new THREE.Float32BufferAttribute(lines.at, 3)); shape.setAttribute('color', new THREE.Float32BufferAttribute(lines.colors, 3));
    parent.add(new THREE.LineSegments(shape, new THREE.LineBasicMaterial({ vertexColors: true }))); lines = { at: [], colors: [] };
  }
  function badge(text, x, y, z, zone) {
    const face = document.createElement('canvas'); face.width = 192; face.height = 84; const c = face.getContext('2d');
    c.fillStyle = 'rgba(11,20,36,.9)'; c.beginPath(); c.roundRect(3, 3, 186, 78, 20); c.fill();
    c.fillStyle = '#fff'; c.font = `700 ${text.length > 4 ? 44 : 57}px Arial`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 96, 45);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(face), depthWrite: false, fog: false }));
    sprite.position.set(x, y, z); Object.assign(sprite.userData, { zone, width: text === 'STAGE' ? 56 : text.length > 4 ? 46 : 36 }); return sprite;
  }
  function hull(list) {
    const p = [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = source => { const out = []; for (const a of source) { while (out.length > 1 && cross(out.at(-2), out.at(-1), a) <= 0) out.pop(); out.push(a); } return out.slice(0, -1); };
    return [...half(p), ...half(p.reverse())];
  }

  function buildSeating(world, model) {
    const { venue, layout } = model, risers = new Boxes(), chairs = [], steps = new Boxes(), rails = new Boxes(), extras = new Boxes(), people = [];
    const look = venue.look, focus = layout.stage.main, turnTo = p => Math.atan2(focus[0] - p[0], focus[1] - p[1]);
    // Chairs never show real seat counts. Large venues get wider spacing to stay light.
    const wanted = model.open.length > 100 ? 1.05 : .66;
    for (const section of model.sections) {
      const tier = section.tierInfo;
      if (!tier) {
        const color = colourOf(model, section), pad = slab(section.polygon, .1, .1, color, world.group); pad.userData.zone = section.id; world.pads.push(pad);
        section.polygon.forEach((a, i) => { const b = section.polygon[(i + 1) % section.polygon.length]; if (section.kind === 'standing') { rails.beam([a[0], .95, a[1]], [b[0], .95, b[1]], .07, '#697586'); rails.beam([a[0], 0, a[1]], [a[0], .95, a[1]], .07, '#697586'); } });
        const from = pointIn(section, .5, 0), to = pointIn(section, .5, 1), rows = Math.max(3, Math.min(24, Math.floor(Math.hypot(from[0] - to[0], from[1] - to[1]) / 1.05)));
        for (let row = 0; row < rows; row++) {
          const v = (row + .5) / rows, a = pointIn(section, .03, v), b = pointIn(section, .97, v), width = Math.hypot(a[0] - b[0], a[1] - b[1]), count = Math.max(1, Math.floor(width / .85));
          for (let i = 0; i < count; i++) { const at = pointIn(section, .03 + .94 * (i + .5) / count, v); if (section.kind === 'seated') chairs.push({ at, y: .1, zone: section.id, scale: 1, front: false }); people.push({ at, y: .1, standing: section.kind === 'standing', zone: section.id, row, i }); }
        }
        continue;
      }
      const turn = Math.atan2(-section.outward[0], -section.outward[1]);
      const first = pointIn(section, .5, 0), last = pointIn(section, .5, 1), depth = Math.hypot(first[0] - last[0], first[1] - last[1]) / tier.rows;
      for (let row = 0; row < tier.rows; row++) {
        const v = (row + .5) / tier.rows, a = pointIn(section, .02, v), b = pointIn(section, .98, v), width = Math.hypot(a[0] - b[0], a[1] - b[1]), y = heightAt(section, v), slope = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        const front = section.front && insidePolygon([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], section.front.polygon);
        risers.box(width, tier.rise + .5, depth * 1.03, (a[0] + b[0]) / 2, y - (tier.rise + .5) / 2, (a[1] + b[1]) / 2, '#737f8e', slope, section.id);
        risers.items.at(-1).front = front;
        const aisle = Math.min(.22, 1.1 / (width || 1));
        for (let half = 0; half < 2; half++) { const s = pointIn(section, .02 + aisle / 2, v + (half - .5) / 2 / tier.rows); steps.box(aisle * width * .9, .16, depth / 2, s[0], y - .06 + (half ? tier.rise / 2 : 0), s[1], half ? '#8d98a8' : '#a7b1bf', slope); }
        if (section.closed) continue;
        const count = Math.max(1, Math.floor(width * (1 - aisle) / wanted));
        for (let i = 0; i < count; i++) {
          const at = pointIn(section, .02 + aisle + (i + .5) / count * (.96 - aisle), v);
          const vip = section.front ? insidePolygon(at, section.front.polygon) : false;
          chairs.push({ at, y, turn, zone: section.id, scale: wanted / .66, front: vip }); people.push({ at, y, standing: false, zone: section.id, row, i });
        }
      }
      // A guard rail along the front of every tier, which also makes the levels easier to read.
      const a = pointIn(section, .01, 0), b = pointIn(section, .99, 0), y = tier.base, length = Math.hypot(a[0] - b[0], a[1] - b[1]);
      rails.beam([a[0], y + .95, a[1]], [b[0], y + .95, b[1]], .08, '#8390a3'); extras.beam([a[0], y + .5, a[1]], [b[0], y + .5, b[1]], .05, '#8390a3');
      for (let d = 0; d <= length; d += 2.2) { const k = d / length; extras.beam([a[0] + (b[0] - a[0]) * k, y, a[1] + (b[1] - a[1]) * k], [a[0] + (b[0] - a[0]) * k, y + .95, a[1] + (b[1] - a[1]) * k], .06, '#8390a3'); }
      // A pale fascia under the rail marks where each tier begins.
      rails.box(length, .34, .14, (a[0] + b[0]) / 2, y - .2, (a[1] + b[1]) / 2, '#9aa6b8', -Math.atan2(b[1] - a[1], b[0] - a[0]));
      const base = tier.base - tier.rise - .5;
      if (base > .1) rails.box(length, base, .25, (a[0] + b[0]) / 2, base / 2, (a[1] + b[1]) / 2, '#1c2a42', -Math.atan2(b[1] - a[1], b[0] - a[0]));
    }
    const step = Math.max(1, chairs.length / LIMITS.chairs), shown = Array.from({ length: Math.floor(chairs.length / step) }, (_, i) => chairs[Math.floor(i * step)]);
    // Every eighth chair first, then the next: drawing fewer then thins all sections evenly, without a rebuild.
    const ordered = [0, 4, 2, 6, 1, 5, 3, 7].flatMap(first => shown.filter((_, i) => i % 8 === first)); world.capacity = step > 1 ? LIMITS.chairs : Infinity;
    const seat = new Boxes();
    for (const chair of ordered) {
      const turn = chair.turn ?? turnTo(chair.at), s = chair.scale; chair.turn = turn;
      seat.box(s, 1, s, chair.at[0], chair.y, chair.at[1], look.seat, turn, chair.zone); seat.items.at(-1).front = chair.front;
    }
    const box = bottom => shaded(new THREE.BoxGeometry(1, 1, 1), bottom);
    world.risers = risers.build(world.group, { shape: box(.25) }); world.seats = seat.build(world.group, { shape: chairShape() }); world.chairShapes = [world.seats.geometry, chairShape(true)];
    steps.build(world.group, { shape: box(.5) }); rails.build(world.group); world.extras = [extras.build(world.group)];
    world.people = people.map((person, i) => ({ point: vec(person.at[0], person.y, person.at[1]), angle: turnTo(person.at), standing: person.standing, zone: person.zone, hash: (person.row * 31 + person.i * 17 + i * 7) % 101 }));
  }

  function buildStage(world, model) {
    const { stage } = model.layout, group = world.group, solids = new Boxes(), extras = new Boxes(), fittings = new Boxes(), theme = model.layout.theme;
    // A thick deck with a lip, over a recessed skirt with uprights. Only the outline comes from the plan.
    const boards = sheet(128, (c, n) => { c.fillStyle = '#fff'; c.fillRect(0, 0, n, n); c.fillStyle = '#ececec'; c.fillRect(0, 0, n / 2, n / 2); c.fillRect(n / 2, n / 2, n / 2, n / 2); c.strokeStyle = '#8d8d8d'; c.lineWidth = 2; c.strokeRect(0, 0, n / 2, n / 2); c.strokeRect(n / 2, n / 2, n / 2, n / 2); }); boards.wrapS = boards.wrapT = THREE.RepeatWrapping; boards.repeat.set(.2, .2); boards.anisotropy = 4;
    const deck = slab(stage.outline, STAGE_TOP, .36, '#3d4653', group, { map: boards }), under = inset(stage.outline, .3); deck.name = 'stage';
    slab(under, STAGE_TOP - .36, STAGE_TOP - .36, '#171c24', group);
    under.forEach((a, i) => { const b = under[(i + 1) % under.length], length = Math.hypot(a[0] - b[0], a[1] - b[1]), posts = Math.floor(length / 1.8); for (let j = 0; j <= posts && length > .6; j++) { const k = posts ? j / posts : .5; extras.box(.1, STAGE_TOP - .36, .1, a[0] + (b[0] - a[0]) * k, (STAGE_TOP - .36) / 2, a[1] + (b[1] - a[1]) * k, '#38424f'); } });
    edge(stage.outline, STAGE_TOP + .04, '#cdd6e6'); edge(stage.outline, .12, '#0b111a');
    if (stage.inset) edge(stage.inset, STAGE_TOP + .03, '#8e99a7');
    for (const seam of stage.seams || []) edge(seam, STAGE_TOP + .02, '#414954', false);
    if (model.layout.soundDesk) { slab(model.layout.soundDesk, 1.3, 1.3, '#24282b', group); const at = centroid(model.layout.soundDesk); for (let i = -1; i < 2; i++) solids.box(1.2, .3, 1.6, at[0] + i * 1.7, 1.45, at[1], '#3c4858'); }

    // Stage dressing is built facing +x, then turned to match the layout.
    const dress = new THREE.Group(); group.add(dress);
    let span = 24, depth = 0;
    if (stage.back) {
      const [a, b] = stage.back, across = [b[0] - a[0], b[1] - a[1]]; span = Math.hypot(...across);
      let forward = [across[1] / span, -across[0] / span]; if (forward[0] * stage.facing[0] + forward[1] * stage.facing[1] < 0) forward = forward.map(value => -value);
      dress.position.set((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2); dress.rotation.y = Math.atan2(-forward[1], forward[0]);
      depth = Math.hypot(stage.main[0] - dress.position.x, stage.main[1] - dress.position.z);
    } else dress.position.set(stage.main[0], 0, stage.main[1]);
    const k = span / 36, kit = new Boxes(), art = document.createElement('canvas'); art.width = 1024; art.height = 448; paintScreen(art.getContext('2d'), 1024, 448, 0, false, theme);
    world.screen = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(art), side: THREE.DoubleSide }); world.art = art; world.theme = theme;
    const screen = (w, h, x, y, z, turn) => { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), world.screen); mesh.position.set(x, y, z); mesh.rotation.y = turn; dress.add(mesh); return mesh; };
    const top = 16 * k, front = stage.back ? 7 * k : 9;
    world.lights = [];
    if (stage.back) {
      kit.box(.6 * k, 13.5 * k, 35 * k, .3 * k, 8.6 * k, 0, '#080c13');
      for (const [z, width] of [[0, 18], [-13.3, 7.8], [13.3, 7.8]]) { kit.box(.3, 10.4 * k, (width + .4) * k, .75 * k, 8.8 * k, z * k, '#363b43'); screen(width * k, 10 * k, .75 * k + .25, 8.8 * k, z * k, Math.PI / 2); }
      for (const x of [-.8 * k, front]) {
        for (const z of [-span / 2, span / 2]) { for (const o of [0, .5 * k]) kit.beam([x + o, 0, z], [x + o, top, z], .2 * k, '#4d5768'); for (let y = 0; y < top; y += 2 * k) fittings.beam([x, y, z], [x + .5 * k, y + 2 * k, z], .09 * k, '#4d5768'); }
        for (const o of [0, .7 * k]) kit.beam([x, top + o, -span / 2], [x, top + o, span / 2], .2 * k, '#4d5768');
        for (let z = -span / 2; z < span / 2 - .1; z += 3 * k) fittings.beam([x, top, z], [x, top + .7 * k, Math.min(z + 3 * k, span / 2)], .09 * k, '#4d5768');
      }
      for (const z of [-span / 2, span / 2]) kit.beam([-.8 * k, top, z], [front, top, z], .2 * k, '#4d5768');
      // Hanging speakers curve towards the seats, with subs standing on the deck.
      for (const side of [-1, 1]) {
        const z = side * (span / 2 - 1.1 * k); let x = 3 * k, y = 13.4 * k, lean = 0;
        kit.beam([x, y, z], [x, top, z], .08 * k, '#5b667a'); kit.beam([x, top, z], [x, top, side * span / 2], .14 * k, '#4d5768');
        for (let i = 0; i < 8; i++) { lean -= i * .012; y -= .53 * k * Math.cos(lean); x += .53 * k * Math.sin(lean); kit.box(1.1 * k, .48 * k, 1.45 * k, x, y, z, '#232b38', 0, null, lean); fittings.box(.04 * k, .36 * k, 1.3 * k, x + .56 * k * Math.cos(lean), y + .56 * k * Math.sin(lean), z, '#3a4557', 0, null, lean); }
        for (const o of [0, 1]) { kit.box(1.1 * k, .8 * k, 1.5 * k, 2.6 * k, STAGE_TOP + (.42 + o * .84) * k, z, '#1b222d'); fittings.box(.04, .62 * k, 1.3 * k, 3.16 * k, STAGE_TOP + (.42 + o * .84) * k, z, '#323c4c'); }
      }
      for (const [z, w, h] of [[-6, 6, .48], [0, 3.1, .78], [6, 6, .48]]) { kit.box(2.6, h, w * k, depth - .3, STAGE_TOP + h / 2, z * k, '#2b323d'); kit.box(2.66, .05, w * k + .06, depth - .3, STAGE_TOP + h, z * k, '#6d7889'); kit.box(.45, h / 2, w * k * .6, depth + 1.22, STAGE_TOP + h / 4, z * k, '#343c48'); }
    } else {
      // A stage seen from all sides: four hanging screens over the middle.
      kit.box(11, .5, 11, 0, 21.5, 0, '#4d5768');
      for (let i = 0; i < 4; i++) { const turn = i * Math.PI / 2; screen(12, 6, Math.sin(turn) * 6.2, 17.5, Math.cos(turn) * 6.2, turn); }
      for (const x of [-5, 5]) for (const z of [-5, 5]) kit.beam([x, 21.5, z], [x, 60, z], .08, '#4d5768');
    }
    // Spread out from the middle, so the first few still cover the stage.
    for (const i of [4, 1, 7, 2, 6, 0, 3, 5, 8]) {
      const at = stage.back ? [front, top - .6 * k, (i / 8 - .5) * span * .86] : [Math.cos(i * Math.PI * 2 / 9) * front, 20.6, Math.sin(i * Math.PI * 2 / 9) * front];
      kit.box(.5 * k, .6 * k, .5 * k, ...at, '#1b2433');
      fittings.beam([at[0], at[1] + .3 * k, at[2]], [at[0], at[1] + .7 * k, at[2]], .12 * k, '#5b667a');
      world.lights.push(at);
    }
    world.performers = [-7, -3.5, 0, 3.5, 7].map((z, i) => {
      const figure = createPerformer(THREE, i), turn = i * Math.PI * 2 / 5;
      figure.position.set(...(stage.back ? [depth, STAGE_TOP + (i === 2 ? .78 : .48), z * k] : [Math.cos(turn) * 4, STAGE_TOP, Math.sin(turn) * 4])); figure.rotation.y = stage.back ? Math.PI / 2 : Math.PI / 2 - turn;
      figure.userData.base = figure.position.clone(); figure.userData.turn = figure.rotation.y; dress.add(figure); return figure;
    });
    kit.build(dress); solids.build(group); world.extras.push(extras.build(group), fittings.build(dress)); world.dress = dress;
    const lenses = new THREE.InstancedMesh(new THREE.SphereGeometry(.24 * k, 8, 6), new THREE.MeshBasicMaterial(), 9), tone = new THREE.Color(); dress.add(lenses); lenses.frustumCulled = false;
    world.lights.forEach((at, i) => { temp.position.set(at[0] + .1 * k, at[1] - .3 * k, at[2]); temp.rotation.set(0, 0, 0); temp.scale.set(1, 1, 1); temp.updateMatrix(); lenses.setMatrixAt(i, temp.matrix); lenses.setColorAt(i, tone.set(i % 2 ? '#d2b5ff' : '#a8d8ff')); });
    // Beams exist in every layout but only show in Concert mode. No strobing.
    world.rig = new THREE.Group(); world.rig.visible = false; dress.add(world.rig);
    // All nine beams are one draw. Each fades out towards the floor.
    const cones = world.cones = new THREE.InstancedMesh(shaded(new THREE.ConeGeometry(3.2 * k, 1, 14, 1, true), .03), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .2, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }), 9); cones.frustumCulled = false; world.rig.add(cones); dress.updateMatrixWorld();
    world.beams = world.lights.map((at, i) => {
      const color = ['#70f1de', '#b287ff', '#659cff', '#7bf3e5', '#ca8be9', '#54cce3', '#a2d6ff', '#a99dff', '#6bdfd2'][i];
      cones.setColorAt(i, tone.set(color));
      let spot = null; if (i === 1 || i === 2) { spot = new THREE.SpotLight(color, 4, 90 * k, .3, .8, 1); spot.position.set(...at); world.rig.add(spot, spot.target); }
      const reach = stage.runway && i % 3 === 1 ? dress.worldToLocal(vec(stage.runway.focus[0], STAGE_TOP, stage.runway.focus[1])) : null;
      return { spot, from: vec(...at), to: reach || world.performers[i % 5].userData.base.clone() };
    });
    world.washes = []; for (const [z, color] of [[-7, '#9778ff'], [7, '#68dbc8']]) { const wash = new THREE.PointLight(color, 1.9, 34 * k, 1); world.washes.push(wash); wash.position.set(depth + 3, 6 * k, z * k); world.rig.add(wash); }
  }

  // The floor carries soft painted shadows under the stage and the first tier, in one draw.
  function floor(world, model, outline) {
    const { size, group } = world, map = sheet(512, (c, n) => {
      const path = polygon => { polygon.forEach((p, i) => c[i ? 'lineTo' : 'moveTo']((p[0] - size.x) / size.w * n, (p[1] - size.z) / size.h * n)); c.closePath(); };
      c.fillStyle = '#2f4058'; c.fillRect(0, 0, n, n); for (let i = 0; i < 400; i++) { c.fillStyle = i % 2 ? '#ffffff05' : '#0000000a'; c.fillRect((i * 389.3) % n, (i * 617.9) % n, 10 + i % 27, 7 + i % 17); }
      c.shadowColor = '#050a12'; c.fillStyle = '#101a2a';
      for (const [list, blur] of [[model.sections.filter(section => section.tierInfo).map(section => section.polygon), n * .03], [[model.layout.stage.outline], n * .045]]) { c.shadowBlur = blur; c.beginPath(); list.forEach(path); c.fill(); }
    }); map.flipY = false; map.repeat.set(1 / size.w, 1 / size.h); map.offset.set(-size.x / size.w, -size.z / size.h); map.anisotropy = 4;
    const geometry = new THREE.ShapeGeometry(new THREE.Shape(outline.map(p => new THREE.Vector2(p[0], p[1])))); geometry.rotateX(Math.PI / 2);
    geometry.index.array.reverse(); geometry.attributes.normal.array.forEach((value, i, list) => { list[i] = i % 3 === 1 ? 1 : 0; });
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map })); mesh.position.y = -.01; group.add(mesh);
  }

  function buildShell(world, model) {
    const { size, group } = world, { venue } = model, footprint = hull([...venue.sections.flatMap(section => section.polygon), ...model.layout.stage.outline]), middle = centroid(footprint);
    const grow = scale => footprint.map(p => [middle[0] + (p[0] - middle[0]) * scale, middle[1] + (p[1] - middle[1]) * scale]);
    slab(grow(1.1), -.12, .3, '#152237', group); slab(grow(1.05), -.06, .1, '#25364d', group); floor(world, model, grow(.99));
    for (const scale of [1.06, 1.1]) edge(grow(scale), .02, '#5f7391');
    // The roof and walls only appear from inside, so the overview stays open.
    const shell = world.shell = new THREE.Group(); shell.visible = false; group.add(shell);
    const cx = size.x + size.w / 2, cz = size.z + size.h / 2, ribs = new Boxes(), flat = color => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, vertexColors: true });
    if (venue.look.roof === 'dome') {
      // The roof has to clear every section, or the top corners would look at it from outside.
      const reach = Math.max(1, ...venue.sections.flatMap(section => section.polygon.map(p => Math.hypot((p[0] - cx) / (size.w * .55), (p[1] - cz) / (size.h * .57), (heightAt(model.byId.get(section.id), .99) + 4) / 78)))) * 1.04, rx = size.w * reach, rz = size.h * reach;
      const dome = new THREE.Mesh(shaded(new THREE.SphereGeometry(1, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), 1.5), flat('#2b3850')); dome.scale.set(rx * .56, 80 * reach, rz * .58); dome.position.set(cx, 0, cz); shell.add(dome);
      const at = (turn, up) => [cx + Math.cos(turn) * Math.sin(up) * rx * .55, Math.cos(up) * 78 * reach, cz + Math.sin(turn) * Math.sin(up) * rz * .57];
      for (let i = 0; i < 28; i++) for (let j = 1; j < 8; j++) { const turn = i * Math.PI / 14, up = j * Math.PI / 16; ribs.beam(at(turn, up), at(turn, up + Math.PI / 16), .7, '#66758f'); if (j % 2) ribs.beam(at(turn, up), at(turn + Math.PI / 14, up), .5, '#66758f'); }
    } else {
      const w = size.w * 1.04, d = size.h * 1.08, top = 33, add = (bw, bh, bd, x, y, z, color) => { const mesh = new THREE.Mesh(shaded(new THREE.BoxGeometry(bw, bh, bd), bh > 2 ? .5 : 1), flat(color)); mesh.position.set(x, y, z); shell.add(mesh); };
      add(w, 1, d, cx, top, cz, '#2a3448'); for (const side of [-1, 1]) { add(1, top, d, cx + side * w / 2, top / 2, cz, '#3a465e'); add(w, top, 1, cx, top / 2, cz + side * d / 2, '#3a465e'); }
      for (let i = 0; i <= 10; i++) { const x = cx - w / 2 + w * i / 10, z = cz - d / 2 + d * i / 10; ribs.beam([x, 30, cz - d / 2], [x, 30, cz + d / 2], .3, '#8b95a6'); ribs.beam([cx - w / 2, 30.6, z], [cx + w / 2, 30.6, z], .25, '#8b95a6'); }
    }
    ribs.build(shell);
  }

  function buildWorld(model) {
    const world = { model, group: new THREE.Group(), labels: new THREE.Group(), pads: [], size: bounds(model, .02) };
    world.scale = Math.max(world.size.w, world.size.h) / 100;
    buildShell(world, model); buildSeating(world, model); buildStage(world, model); drawLines(world.group);
    for (const section of model.open) { const at = section.tierInfo ? pointIn(section, .5, .6) : section.centre; world.labels.add(badge(section.short, at[0], (section.tierInfo ? heightAt(section, .6) : 1.4) + 1.9 * world.scale, at[1], section.id)); }
    const { main } = model.layout.stage; world.labels.add(badge('STAGE', main[0], 5.2 * world.scale, main[1], null));
    world.group.add(world.labels); trim(world); return world;
  }
  // Applies a quality level to a finished arena, by showing and hiding. Nothing is rebuilt.
  function trim(world) {
    const all = world.seats.userData.items.length; world.seats.geometry = world.chairShapes[LIMITS.lite ? 1 : 0];
    world.seats.count = all <= LIMITS.chairs ? all : Math.ceil(all / 8 * Math.max(1, Math.floor(LIMITS.chairs / all * 8)));
    for (const mesh of world.extras) mesh.visible = !LIMITS.lite; world.cones.count = LIMITS.beams;
    // At the lowest setting the five performers stand still, as one shape.
    if (LIMITS.lite && !world.cast) { const parts = []; for (const figure of world.performers) { figure.updateMatrixWorld(true); figure.traverse(item => { if (item.isMesh) parts.push({ geometry: item.geometry, matrix: world.dress.matrixWorld.clone().invert().multiply(item.matrixWorld) }); }); } world.cast = new THREE.Mesh(merged(THREE, parts), new THREE.MeshLambertMaterial({ vertexColors: true })); world.dress.add(world.cast); }
    for (const figure of world.performers) figure.visible = !LIMITS.lite; if (world.cast) world.cast.visible = Boolean(LIMITS.lite);
  }
  function dispose(world) {
    world.chairShapes.forEach(shape => shape.dispose());
    world.group.traverse(item => { item.geometry?.dispose(); for (const material of [item.material].flat()) if (material) { material.map?.dispose(); material.dispose(); } item.dispose?.(); });
    world.group.removeFromParent();
  }

  /* ---------- State ---------- */

  let world = null, active = false, onScreen = true, disposed = false, lost = false, raf = 0, frames = 0, builds = 0, tints = 0, crowds = 0, last = 0, dirty = true;
  const state = { mode: 'orbit', section: null, compared: [], u: .5, v: .5, eye: 1.2, people: true, show: false, paused: reduced.matches, facing: 'stage' };
  const orbit = { az: Math.PI * .75, el: .75, zoom: 1 }, look = { yaw: 0, pitch: 0, fov: 55 };
  let move = null;
  const pose = { at: vec(0, 60, 60), to: vec(0, -1, -1).normalize(), fov: 42 };

  const crowdGroup = new THREE.Group(), near = []; scene.add(crowdGroup);
  let farPeople = null, sticks = null, crowdKey = '';
  const crowd = window.createHumanCrowd(THREE, crowdGroup, near, () => eye());
  // Distant people: about 60 triangles each, with separate skin, hair, top and trousers.
  const farShapes = new Map(), farTime = { value: 0 };
  function farShape(standing, raised) {
    const lite = Boolean(LIMITS.lite), id = [standing, raised, lite].join(); if (farShapes.has(id)) return farShapes.get(id);
    const hip = standing ? .91 : .53, list = { position: [], normal: [], part: [] };
    const put = (geometry, x, y, z, part) => { const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position; g.translate(x, y, z); for (const name of ['position', 'normal']) list[name].push(...g.attributes[name].array); for (let i = 0; i < p.count; i++) list.part.push(typeof part === 'function' ? part(p.getY(i) - y, p.getZ(i) - z) : part); };
    const torso = new THREE.LatheGeometry([[.15, 0], [.2, .4], [.05, .53]].map(p => new THREE.Vector2(...p)), lite ? 4 : 6); torso.scale(1, 1, .68); put(torso, 0, hip, 0, 0);
    const head = new THREE.SphereGeometry(1, lite ? 5 : 6, lite ? 3 : 4); head.scale(.1, .135, .105); put(head, 0, hip + .67, 0, (y, z) => y > .05 || z < -.03 ? 2 : 1);
    if (standing) put(new THREE.CylinderGeometry(.15, .11, .88, 5, 1, true), 0, .46, 0, 3); else { put(new THREE.BoxGeometry(.33, .15, .46), 0, .5, .2, 3); if (!lite) put(new THREE.BoxGeometry(.28, .42, .12), 0, .22, .38, 3); }
    if (raised) put(new THREE.CylinderGeometry(.03, .045, .5, 4, 1, true), .21, hip + .6, .08, 1);
    const shape = new THREE.BufferGeometry(); for (const name in list) shape.setAttribute(name, new THREE.Float32BufferAttribute(list[name], name === 'part' ? 1 : 3)); farShapes.set(id, shape); return shape;
  }
  function farMaterial() {
    const material = new THREE.MeshLambertMaterial();
    material.onBeforeCompile = shader => {
      shader.uniforms.farTime = farTime;
      shader.vertexShader = `attribute float part; attribute float tone; uniform float farTime;\n${shader.vertexShader}`
        .replace('#include <color_vertex>', `float skin = fract(tone * 7.3), dye = fract(tone * 3.7) * fract(tone * 5.1);
          vColor = part < .5 ? instanceColor : part < 1.5 ? mix(vec3(.84, .64, .52), vec3(.42, .27, .2), skin * skin) : part < 2.5 ? mix(vec3(.07, .06, .06), vec3(.32, .21, .14), dye) : mix(vec3(.11, .13, .18), vec3(.3, .34, .42), fract(tone * 2.9));`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.x += sin(farTime * (.5 + tone * .5) + tone * 40.) * .045 * smoothstep(.6, 1.7, position.y);');
    };
    return material;
  }

  // An outline, a pin and a column of light. They mark a section, never a seat.
  const marker = new THREE.Group(), overlay = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false }); scene.add(marker);

  const eyeAt = (section, u, v, height) => { const at = pointIn(section, u, v); return vec(at[0], heightAt(section, v) + height + (section.tierInfo ? 0 : .1), at[1]); };
  const eye = () => state.section ? eyeAt(state.section, state.u, state.v, state.eye) : vec(0, 40, 0);
  const lookTarget = (model, facing) => { const { stage } = model.layout, at = facing === 'runway' && stage.runway ? stage.runway.focus : stage.main; return vec(at[0], 3.6, at[1]); };
  const centre = () => vec(world.size.x + world.size.w / 2, 2, world.size.z + world.size.h / 2);

  function goal() {
    if (state.mode === 'pov' && state.section) {
      const at = eye(), direct = lookTarget(world.model, state.facing).sub(at).normalize(), yaw = Math.atan2(direct.x, direct.z) + look.yaw, pitch = Math.max(-1.2, Math.min(1.2, Math.asin(direct.y) + look.pitch));
      return { at, to: vec(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), fov: look.fov };
    }
    const fov = 42, vertical = fov * Math.PI / 360, across = Math.atan(Math.tan(vertical) * camera.aspect);
    const far = Math.max(world.size.w * .5 / Math.tan(across), world.size.h * .47 / Math.tan(vertical)) * 1.06 / orbit.zoom;
    const from = vec(Math.sin(orbit.az) * Math.cos(orbit.el), Math.sin(orbit.el), Math.cos(orbit.az) * Math.cos(orbit.el));
    return { at: centre().addScaledVector(from, far), to: from.clone().negate(), fov };
  }
  // Every camera change travels from the current pose, unless motion is reduced.
  function travel(duration = 1100) { move = reduced.matches || !active ? null : { at: pose.at.clone(), to: pose.to.clone(), fov: pose.fov, start: 0, duration }; kick(); }

  function tint() {
    if (!world) return;
    tints++; const inside = state.mode === 'pov', id = state.section?.id, dim = new THREE.Color('#18233a'), color = new THREE.Color(), { layout, byId } = world.model;
    const paint = (item, fallback, i = 0) => {
      const section = byId.get(item.zone);
      if (section.closed) return color.set('#27344d');
      // Inside, seats vary a little in shade and each tier has its own depth of grey.
      if (inside) return color.set(fallback).multiplyScalar(section.tierInfo ? .8 + Math.min(.2, section.tierInfo.base / 60) + (i % 7) * .014 : 1);
      color.set(item.front ? layout.categories[section.front.category].color : colourOf(world.model, section));
      return id && id !== item.zone && !state.compared.includes(item.zone) ? color.lerp(dim, .42) : color;
    };
    const fill = (mesh, fallback) => { mesh.userData.items.forEach((item, i) => mesh.setColorAt(i, paint(item, fallback, i))); mesh.instanceColor.needsUpdate = true; };
    fill(world.risers, '#66738a'); fill(world.seats, world.model.venue.look.seat);
    for (const pad of world.pads) pad.material.color.copy(paint({ zone: pad.userData.zone }, inside ? '#33415c' : null));
  }

  function mark() {
    for (const part of [...marker.children]) { part.geometry.dispose(); part.material.dispose(); marker.remove(part); }
    const section = state.section; marker.visible = Boolean(section) && state.mode !== 'pov'; if (!marker.visible) return;
    const s = Math.max(1, world.scale), n = section.outward, along = section.polygon.map(p => p[0] * n[0] + p[1] * n[1]), low = Math.min(...along), high = Math.max(...along);
    const corners = section.polygon.map((p, i) => vec(p[0], heightAt(section, (along[i] - low) / (high - low || 1)) + .5, p[1]));
    for (const [radius, color, order] of [[.42, '#141031', 20], [.24, '#ffffff', 21]]) corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length], length = a.distanceTo(b); if (length < .01) return;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(radius * s, radius * s, length + radius * s, 6), overlay(color)); bar.position.copy(a).add(b).multiplyScalar(.5); bar.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize()); bar.renderOrder = order; marker.add(bar);
    });
    const y = heightAt(section, .5), pin = new THREE.Mesh(new THREE.ConeGeometry(1.4 * s, 3.4 * s, 20), overlay('#ffffff')); pin.rotation.x = Math.PI; pin.position.set(section.centre[0], y + 4.6 * s, section.centre[1]); pin.renderOrder = 22;
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(s, 2 * s, 36 * s, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#bca9ff', transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); beacon.position.set(section.centre[0], y + 18 * s, section.centre[1]);
    marker.add(pin, beacon);
  }

  function clearFar() { farPeople?.children.forEach(mesh => { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }); sticks?.geometry.dispose(); sticks?.material.map.dispose(); sticks?.material.dispose(); farPeople?.removeFromParent(); sticks?.removeFromParent(); farPeople = sticks = null; }
  // Detailed people sit close to the camera. The rest are simple shapes, up to a limit.
  function fillCrowd() {
    const visible = state.people && (state.mode === 'pov' || state.show); crowdGroup.visible = visible; if (farPeople) farPeople.visible = visible; if (sticks) sticks.visible = visible;
    if (!visible) return;
    const inside = state.mode === 'pov' && state.section, key = [world.model.layout.id, state.show, inside ? [state.section.id, state.u, state.v].join() : ''].join('|'); if (key === crowdKey) return; crowdKey = key; crowds++;
    const from = eye(), ranked = world.people.map(person => ({ person, d: Math.hypot(person.point.x - from.x, person.point.z - from.z) }));
    if (inside) ranked.sort((a, b) => a.d - b.d);
    const close = inside ? ranked.filter(item => item.d > .9 && item.d < 26).slice(0, LIMITS.near) : [], rest = inside ? ranked.filter(item => item.d > .9).slice(close.length) : ranked, step = Math.max(1, rest.length / LIMITS.far);
    near.splice(0, near.length, ...close.map(item => item.person)); crowd.rebuild(state.show ? 'show' : 'normal', world.model.layout.theme === 'exhorizon', LIMITS.fine);
    clearFar();
    const shown = Array.from({ length: Math.floor(rest.length / step) }, (_, i) => rest[Math.floor(i * step)].person), clothes = ['#36445a', '#6b4a3f', '#6a6e80', '#a79f93', '#43525b', '#67506a', '#868f8c', '#232a35', '#7c423d', '#30363f', '#4d6378'], color = new THREE.Color();
    // Up close a glow would hang in the air like a lamp, so only people further off get one.
    const lit = inside ? shown.filter(person => Math.hypot(person.point.x - from.x, person.point.z - from.z) > 9) : shown, points = new Float32Array(lit.length * 3); farPeople = new THREE.Group(); scene.add(farPeople);
    lit.forEach((person, i) => points.set([person.point.x + .2, person.point.y + 1.85, person.point.z], i * 3));
    for (const upright of [true, false]) {
      const group = shown.filter(person => (person.standing || state.show) === upright); if (!group.length) continue;
      const shape = farShape(upright, state.show).clone(), tones = new Float32Array(group.length), mesh = new THREE.InstancedMesh(shape, farMaterial(), group.length); mesh.frustumCulled = false;
      group.forEach((person, i) => {
        const seed = (person.hash * 131 + i * 977) % 1009; tones[i] = seed / 1009;
        temp.position.copy(person.point); temp.rotation.set((seed % 7 - 3) * .012, person.angle + (seed % 23 - 11) * .025, (seed % 11 - 5) * .01); temp.scale.set(.92 + seed % 13 / 70, .88 + seed % 19 / 100, 1); temp.updateMatrix();
        mesh.setMatrixAt(i, temp.matrix); mesh.setColorAt(i, color.set(clothes[seed % clothes.length]).multiplyScalar(.8 + seed % 29 / 90));
      });
      shape.setAttribute('tone', new THREE.InstancedBufferAttribute(tones, 1)); farPeople.add(mesh);
    }
    if (state.show) { const cloud = new THREE.BufferGeometry(); cloud.setAttribute('position', new THREE.BufferAttribute(points, 3)); sticks = new THREE.Points(cloud, new THREE.PointsMaterial({ map: sheet(32, (c, n) => { const glow = c.createRadialGradient(n / 2, n / 2, 1, n / 2, n / 2, n / 2); glow.addColorStop(0, '#fff'); glow.addColorStop(.45, '#ffffffd0'); glow.addColorStop(1, '#fff0'); c.fillStyle = glow; c.fillRect(0, 0, n, n); }), color: '#cfeaff', size: .42 * Math.max(1, world.scale * .8), transparent: true, opacity: .85, depthWrite: false, blending: THREE.AdditiveBlending })); sticks.frustumCulled = false; scene.add(sticks); }
  }

  // Number labels keep one readable size on screen. Where two would touch, the nearer one shows,
  // and the chosen and compared sections always do. Zooming in makes room for the rest.
  const spot = new THREE.Vector3();
  function placeLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight, placed = [], gap = world.model.venue.sections.length > 100 ? Math.max(1, 9 / orbit.zoom) : 1, half = Math.tan(camera.fov * Math.PI / 360); camera.updateMatrixWorld();
    const rank = zone => zone === null ? 1 : zone === state.section?.id ? 0 : state.compared.includes(zone) ? 2 : 3;
    const list = world.labels.children.map(sprite => { spot.copy(sprite.position).applyMatrix4(camera.matrixWorldInverse); const depth = -spot.z; spot.applyMatrix4(camera.projectionMatrix); return { sprite, depth, x: (spot.x + 1) * w / 2, y: (1 - spot.y) * h / 2, rank: rank(sprite.userData.zone) }; });
    for (const { sprite, depth, x, y, rank } of list.sort((a, b) => a.rank - b.rank || a.depth - b.depth)) {
      const width = sprite.userData.width, a = width / 2 + gap, b = width * .4375 / 2 + gap / 2, show = depth > 0 && (rank === 0 || !placed.some(other => Math.abs(x - other.x) < a + other.a && Math.abs(y - other.y) < b + other.b));
      sprite.visible = show; if (!show) continue; placed.push({ x, y, a, b });
      const size = width * 2 * half * depth / h; sprite.scale.set(size, size * .4375, 1); sprite.material.depthTest = rank !== 0; sprite.renderOrder = rank === 0 ? 30 : 1;
    }
  }

  let showTime = 0, painted = -1000;
  function mood() {
    if (!world) return; const on = state.show;
    // One soft key light does the modelling. In Concert mode it comes from the stage instead.
    house.intensity = on ? LIMITS.lite ? .46 : .32 : .8; house.color.set(on ? '#7f93c6' : '#f3f6ff'); house.groundColor.set(on ? '#1a2740' : '#97a2b6'); sun.intensity = on ? .36 : .5; sun.color.set(on ? '#8fc4ff' : '#fff0dc');
    const { main, inRound } = world.model.layout.stage, mid = centre(); if (on && !inRound) { sun.position.set(main[0], 16 * world.scale, main[1]); sun.target.position.set(mid.x, 2, mid.z); } else { sun.position.set(-45, 80, 35); sun.target.position.set(0, 0, 0); }
    world.beams.filter(beam => beam.spot).forEach((beam, i) => { beam.spot.visible = i < LIMITS.spots; }); world.washes.forEach((wash, i) => { wash.visible = i < LIMITS.washes; });
    scene.fog = on ? new THREE.FogExp2('#07111e', .0038 / world.scale) : null; renderer.setClearColor(on ? 0x060d18 : state.mode === 'pov' ? 0x101b2b : 0x0c1525);
    world.rig.visible = on; if (world.lit !== on) { world.lit = on; paintScreen(world.art.getContext('2d'), 1024, 448, showTime, on, world.theme); world.screen.map.needsUpdate = true; } perform(0);
  }
  function perform(now) {
    const t = showTime;
    for (const [i, beam] of world.beams.entries()) {
      const end = beam.to.clone(); end.x += Math.sin(t * .32 + i) * .6; end.z += Math.sin(t * .43 + i * 1.7) * .9; const length = beam.from.distanceTo(end);
      temp.position.copy(beam.from).add(end).multiplyScalar(.5); temp.quaternion.setFromUnitVectors(UP, beam.from.clone().sub(end).normalize()); temp.scale.set(1, length, 1); temp.updateMatrix(); world.cones.setMatrixAt(i, temp.matrix); beam.spot?.target.position.copy(end);
    }
    world.cones.instanceMatrix.needsUpdate = true; if (!LIMITS.lite) farTime.value = t;
    world.performers.forEach((figure, i) => { figure.rotation.y = figure.userData.turn + (state.show ? Math.sin(t * .65 + i) * .065 : 0); figure.userData.arms.forEach((arm, j) => { arm.rotation.x = state.show ? Math.sin(t * .85 + i + j) * .1 : 0; arm.rotation.z = state.show ? (j ? -1 : 1) * (.06 + Math.max(0, Math.sin(t * .45 + i)) * .12) : 0; }); });
    if (state.show && !LIMITS.lite && now - painted > 120) { painted = now; paintScreen(world.art.getContext('2d'), 1024, 448, t, true, world.theme); world.screen.map.needsUpdate = true; }
  }

  /* ---------- Drawing: only when something changes ---------- */

  const awake = () => active && onScreen && !document.hidden && !lost && !disposed && world;
  const animating = () => Boolean(move) || (state.show && !state.paused);
  function kick() { dirty = true; if (!raf && awake()) { last = 0; raf = requestAnimationFrame(draw); } }
  // Auto quality. Frame times are added up across camera moves and Concert mode, skipping the first
  // frames of each run. Two slow windows in a row count as sustained. It then steps down once, and
  // only when nothing is moving or being touched. It never steps back up, so it cannot flicker.
  const WINDOW = 20; let run = 0, timed = 0, spent = 0, strikes = 0, due = false;
  const settle = () => { run = timed = spent = strikes = 0; due = false; };
  function pace(gap, fresh) {
    if (!auto || tier === 'low' && ratio <= 1 || !animating()) { run = 0; return; }
    run = fresh ? 0 : run + 1; if (run < 3) return;
    timed++; spent += gap; if (timed < WINDOW) return;
    strikes = spent / timed > 40 ? strikes + 1 : 0; timed = spent = 0; if (strikes > 1) due = true;
  }
  function stepDown() {
    settle(); if (ratio > 1) { ratio = Math.max(1, ratio - .5); fit(); return; }
    tier = tier === 'high' ? 'mid' : 'low'; LIMITS = TIERS[tier]; crowdKey = ''; trim(world); mood(); fillCrowd(); fit();
  }
  function draw(now) {
    raf = 0; if (!awake()) return; raf = -1; // Busy, so nothing below can start a second loop.
    // The lowest setting holds Concert mode to 30 frames a second. Touch and camera moves are never held back.
    if (LIMITS.lite && last && !move && !dirty && now - last < 30) { raf = requestAnimationFrame(draw); return; }
    const gap = last ? Math.min(100, now - last) : 16; pace(gap, !last); last = now;
    const end = goal();
    if (move) {
      move.start ||= now; const k = Math.min(1, (now - move.start) / move.duration), ease = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      pose.at.lerpVectors(move.at, end.at, ease); pose.to.lerpVectors(move.to, end.to, ease); if (pose.to.lengthSq() < .0001) pose.to.copy(end.to); pose.to.normalize(); pose.fov = move.fov + (end.fov - move.fov) * ease; if (k === 1) move = null;
    } else { pose.at.copy(end.at); pose.to.copy(end.to); pose.fov = end.fov; }
    if (state.show && !state.paused) { showTime += gap / 1000; perform(now); crowd.tick(now); }
    world.shell.visible = state.mode === 'pov' && !move; world.labels.visible = state.mode !== 'pov';
    // Leaving a section, the camera starts inside its outline and beam. Show them once it has backed away.
    if (state.section) marker.visible = state.mode !== 'pov' && Math.hypot(pose.at.x - state.section.centre[0], pose.at.y - heightAt(state.section, .5), pose.at.z - state.section.centre[1]) > 30 * world.scale;
    camera.position.copy(pose.at); camera.up.copy(UP); camera.lookAt(pose.at.clone().add(pose.to)); if (Math.abs(camera.fov - pose.fov) > .001) { camera.fov = pose.fov; camera.updateProjectionMatrix(); }
    if (world.labels.visible) placeLabels();
    dirty = false; renderer.render(scene, camera); frames++;
    if (state.mode === 'pov') onLook([pose.at.x, pose.at.z], [pose.to.x, pose.to.z]);
    if (due && !move && !pointers.size) stepDown();
    raf = animating() || dirty ? requestAnimationFrame(draw) : 0;
  }
  function fit() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(ratio, Math.sqrt(LIMITS.pixels / (w * h)))); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); kick(); }

  const sizes = new ResizeObserver(fit); sizes.observe(canvas);
  new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; if (onScreen) kick(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); lost = true; onLost(); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; crowdKey = ''; onRestored(); kick(); });

  /* ---------- Mouse and touch ---------- */

  const pointers = new Map(); let pinch = 0, travelled = 0;
  function turn(dx, dy) {
    move = null;
    if (state.mode === 'pov') { look.yaw -= dx; look.pitch = Math.max(-.65, Math.min(.65, look.pitch + dy * .8)); }
    else { orbit.az -= dx * 1.4; orbit.el = Math.max(.34, Math.min(1.5, orbit.el + dy * 1.2)); }
    kick();
  }
  function zoomBy(factor) { move = null; if (state.mode === 'pov') look.fov = Math.max(30, Math.min(85, look.fov / factor)); else orbit.zoom = Math.max(.6, Math.min(3.2, orbit.zoom * factor)); kick(); }
  canvas.addEventListener('pointerdown', event => { pointers.set(event.pointerId, [event.clientX, event.clientY]); if (pointers.size === 1) travelled = 0; pinch = 0; if (event.pointerType === 'mouse') canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => {
    const before = pointers.get(event.pointerId); if (!before) return; const now = [event.clientX, event.clientY], dx = now[0] - before[0], dy = now[1] - before[1]; pointers.set(event.pointerId, now); travelled += Math.abs(dx) + Math.abs(dy);
    if (pointers.size > 1) { const [a, b] = [...pointers.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomBy(gap / pinch); pinch = gap; return; }
    if (travelled > 5) turn(dx * .004, dy * .004);
  });
  canvas.addEventListener('pointerup', event => {
    const single = pointers.size === 1; pointers.delete(event.pointerId); pinch = 0; if (due) kick(); if (!single || travelled > 5 || state.mode === 'pov' || !world) return;
    const box = canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1), camera);
    const hit = ray.intersectObjects([world.risers, ...world.pads])[0]; if (!hit) return;
    const id = hit.object.userData.zone || world.risers.userData.items[hit.instanceId].zone; if (!world.model.byId.get(id).closed) onPick(id);
  });
  for (const name of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(name, event => { pointers.delete(event.pointerId); pinch = 0; });
  // A plain wheel scrolls the page. Ctrl, Command or a trackpad pinch zooms.
  canvas.addEventListener('wheel', event => { if (!event.ctrlKey && !event.metaKey) return; event.preventDefault(); zoomBy(Math.exp(-event.deltaY * .005)); }, { passive: false });

  /* ---------- Still previews for the comparison ---------- */

  const stills = new Map();
  function still(model, section, eyeHeight) {
    const id = [model.layout.id, section.id, eyeHeight.toFixed(2)].join('|'); if (stills.has(id)) return stills.get(id); if (lost) return null;
    const own = world?.model.layout.id === model.layout.id, view = own ? world : buildWorld(model), before = world, show = state.show, hidden = [crowdGroup, marker, farPeople, sticks].filter(Boolean).map(item => [item, item.visible]);
    const w = 480, h = 300, target = new THREE.WebGLRenderTarget(w, h), shot = new THREE.PerspectiveCamera(58, w / h, .1, 1200), mode = state.mode, chosen = state.section;
    if (!own) { before.group.visible = false; scene.add(view.group); }
    world = view; state.show = false; state.mode = 'pov'; state.section = null; tint(); mood();
    hidden.forEach(([item]) => { item.visible = false; }); view.labels.visible = false; const shell = view.shell.visible; view.shell.visible = true;
    shot.position.copy(eyeAt(section, .5, .5, eyeHeight)); shot.lookAt(lookTarget(model, 'stage')); renderer.setRenderTarget(target); renderer.render(scene, shot);
    const pixels = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels); renderer.setRenderTarget(null); target.dispose();
    const flat = document.createElement('canvas'); flat.width = w; flat.height = h; const c = flat.getContext('2d'), image = c.createImageData(w, h); for (let y = 0; y < h; y++) image.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); c.putImageData(image, 0, 0);
    view.shell.visible = shell; state.show = show; state.mode = mode; state.section = chosen; world = before; if (!own) { dispose(view); before.group.visible = true; }
    hidden.forEach(([item, value]) => { item.visible = value; }); tint(); mood(); kick();
    const url = flat.toDataURL('image/jpeg', .82); stills.set(id, url); return url;
  }

  function facingAz(section) {
    const f = world.model.layout.stage.facing, n = section.outward, across = [-f[1], f[0]], side = n[0] * across[0] + n[1] * across[1] >= 0 ? 1 : -1;
    // Look across the arena at the section, keeping the stage in the picture.
    const straight = Math.abs(n[0] * f[0] + n[1] * f[1]) > .75, d = straight ? [-n[0] * .45 + across[0] * .9 * -side, -n[1] * .45 + across[1] * .9 * -side] : [-n[0] + f[0] * .55, -n[1] + f[1] * .55]; return Math.atan2(d[0], d[1]);
  }

  return {
    setQuality(next) {
      auto = !TIERS[next]; tier = auto ? start : next; LIMITS = TIERS[tier]; ratio = Math.min(devicePixelRatio || 1, LIMITS.ratio); settle(); stills.clear(); if (!world) return;
      // Only asking for more chairs than were built needs a rebuild.
      if (world.capacity < LIMITS.chairs) { const { model } = world; dispose(world); world = buildWorld(model); scene.add(world.group); tint(); builds++; } else trim(world);
      crowdKey = ''; mood(); fillCrowd(); fit();
    },
    setModel(model) { if (world) dispose(world); world = buildWorld(model); builds++; scene.add(world.group); state.section = null; crowdKey = ''; clearFar(); near.length = 0; crowd.rebuild('normal'); orbit.az = Math.PI * .75; orbit.el = .75; orbit.zoom = 1; move = null; mark(); tint(); mood(); fillCrowd(); fit(); },
    // Changes only what differs, so a posture change does not redraw the arena.
    set(next) {
      const before = { ...state }; Object.assign(state, next); if (!world) return;
      if (state.mode === 'pov' && !state.section) state.mode = 'orbit';
      const place = ['mode', 'section', 'facing', 'u', 'v', 'eye'].some(name => before[name] !== state[name]), repaint = place || before.compared.join() !== state.compared.join();
      if (before.mode !== state.mode || before.section !== state.section || before.facing !== state.facing) { look.yaw = look.pitch = 0; if (before.mode !== state.mode) look.fov = 55; if (state.mode === 'orbit' && state.section && before.section !== state.section) { orbit.az = facingAz(state.section); orbit.el = .8; orbit.zoom = 1; } travel(before.mode === state.mode ? 850 : 1300); }
      if (repaint) { mark(); tint(); } if (place || before.show !== state.show) mood(); fillCrowd(); crowd.setPaused(state.paused); kick();
    },
    overview() { orbit.zoom = 1; orbit.el = .75; orbit.az = state.section ? facingAz(state.section) : Math.PI * .75; travel(); },
    face() { look.yaw = look.pitch = 0; look.fov = 55; travel(600); },
    activate(on) { active = on; if (on) fit(); else if (raf > 0) { cancelAnimationFrame(raf); raf = 0; } },
    turn, zoomBy, still, stats: () => ({ frames, builds, tints, crowds, running: Boolean(raf), ratio: renderer.getPixelRatio(), tier, auto, moving: Boolean(move), yaw: look.yaw, mode: state.mode, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, memory: { ...renderer.info.memory }, labels: world ? world.labels.children.filter(label => label.visible).map(label => label.userData.zone) : [] })
  };
}
