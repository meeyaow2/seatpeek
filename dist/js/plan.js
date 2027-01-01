// The 2D plan and the small orientation map. Both are SVG, so they work without WebGL.
import { centroid } from './model.js';

const NS = 'http://www.w3.org/2000/svg';
export const NO_CATEGORY = '#5b7196';
const el = (name, attributes = {}, text) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
};
const points = polygon => polygon.map(p => p.join(',')).join(' ');
const RINGS = ['#6d95d6', '#8f7fd6', '#56a9a6', '#b687b3'];
// Without ticket categories, colour shows the ring a section is in.
export const colourOf = (model, section) => model.layout.categories[section.category]?.color || (Object.keys(model.layout.categories).length ? NO_CATEGORY : RINGS[model.venue.tiers.findIndex(tier => tier.id === section.tier) % RINGS.length] || NO_CATEGORY);

export function bounds(model, margin = .05) {
  const all = [...model.venue.sections.flatMap(section => section.polygon), ...model.layout.stage.outline, ...model.venue.compass.map(mark => mark.at)];
  const xs = all.map(p => p[0]), zs = all.map(p => p[1]), x = Math.min(...xs), z = Math.min(...zs), w = Math.max(...xs) - x, h = Math.max(...zs) - z, m = Math.max(w, h) * margin;
  return { x: x - m, z: z - m, w: w + 2 * m, h: h + 2 * m };
}

// Narrow diagonal sections get smaller labels, so neighbours do not collide.
function slim(section) {
  const [x, z] = section.outward, across = section.polygon.map(p => p[1] * x - p[0] * z);
  return section.kind === 'tier' && Math.abs(x) > .25 && Math.abs(z) > .25 ? Math.max(...across) - Math.min(...across) : Infinity;
}

function drawing(model, small) {
  const { layout, venue } = model, group = el('g'), size = bounds(model);
  for (const section of model.sections) {
    const shape = el('g', { class: `plan-section${section.closed ? ' closed' : ''}`, 'data-zone': section.id });
    shape.append(el('polygon', { points: points(section.polygon), fill: section.closed ? 'none' : colourOf(model, section) }));
    if (section.front && !small) shape.append(el('polygon', { points: points(section.front.polygon), fill: layout.categories[section.front.category].color }));
    group.append(shape);
  }
  group.append(el('polygon', { points: points(layout.stage.outline), class: 'plan-stage' }));
  if (small) return { group, size };
  if (layout.soundDesk) {
    const at = centroid(layout.soundDesk);
    group.append(el('polygon', { points: points(layout.soundDesk), class: 'plan-desk' }), el('text', { x: at[0], y: at[1], class: 'plan-note', 'font-size': size.w * .014 }, 'SOUND'));
  }
  // Labels go on top of every shape, sized to the narrower side of their section.
  for (const section of model.sections) {
    const xs = section.polygon.map(p => p[0]), zs = section.polygon.map(p => p[1]);
    const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...zs) - Math.min(...zs), text = section.short, turn = width < height * .55;
    const room = (turn ? height : width) * (section.kind === 'tier' ? .82 : .6), fits = Math.min(room / (text.length * .6), (turn ? width : height) * .8, slim(section) * .46);
    group.append(el('text', { x: section.centre[0], y: section.centre[1], 'data-fits': fits.toFixed(2), class: `plan-label${section.closed ? ' closed' : ''}`, 'data-label': section.id, ...(turn && { transform: `rotate(-90 ${section.centre[0]} ${section.centre[1]})` }) }, text));
  }
  const { main, facing } = layout.stage;
  group.append(el('text', { x: main[0], y: main[1], class: 'plan-stage-label', 'font-size': size.w * .022, ...(!layout.stage.inRound && Math.abs(facing[0]) > .5 && { transform: `rotate(-90 ${main[0]} ${main[1]})` }) }, 'STAGE'));
  for (const mark of venue.compass) group.append(el('text', { x: mark.at[0], y: mark.at[1], class: 'plan-note', 'font-size': size.w * .018 }, mark.label));
  return { group, size };
}

export function createPlan(container, { onPick }) {
  const svg = el('svg', { class: 'plan-svg', 'aria-hidden': 'true', preserveAspectRatio: 'xMidYMid meet' });
  container.append(svg);
  let model, size, zoom = 1, at = [0, 0], moved = false;
  const pointers = new Map(); let pinch = 0;
  // Numbers keep a readable size on screen. Where two would touch, one waits
  // until the plan is zoomed in. The selected section is always labelled.
  // The size comes from the observer, so a hidden plan never forces a layout.
  let shown = [0, 0];
  const label = () => {
    if (!size || !shown[0]) return; const perPixel = Math.max(size.w / zoom / shown[0], size.h / zoom / shown[1]);
    const rank = text => text.classList.contains('selected') ? 0 : text.classList.contains('lit') ? 1 : 2, placed = [];
    // A venue with many sections starts with few numbers, spaced out, and fills in with zoom.
    const gap = (model.venue.sections.length > 100 ? Math.max(1.5, 11 / zoom) : 1.5) * perPixel;
    for (const text of [...svg.querySelectorAll('.plan-label')].sort((a, b) => rank(a) - rank(b))) {
      const chosen = rank(text) < 2, section = model.byId.get(text.dataset.label), target = (section.kind === 'tier' ? 12 : 15) * perPixel, font = chosen ? target : Math.max(10 * perPixel, Math.min(target, +text.dataset.fits));
      const turned = text.hasAttribute('transform'), long = text.textContent.length * font * .62, w = (turned ? font : long) / 2, h = (turned ? long : font) / 2, [x, y] = section.centre, box = [x - w - gap, y - h - gap / 2, x + w + gap, y + h + gap / 2];
      const show = rank(text) === 0 || !placed.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]);
      text.style.display = show ? '' : 'none'; if (show) { text.setAttribute('font-size', font.toFixed(2)); placed.push(box); }
    }
  };
  new ResizeObserver(entries => { const { width, height } = entries.at(-1).contentRect; shown = [width, height]; label(); }).observe(svg);
  const frame = () => {
    const w = size.w / zoom, h = size.h / zoom, limit = [(size.w - w) / 2, (size.h - h) / 2];
    at = at.map((value, i) => Math.max(-limit[i], Math.min(limit[i], value)));
    svg.setAttribute('viewBox', [size.x + limit[0] + at[0], size.z + limit[1] + at[1], w, h].map(value => value.toFixed(2)).join(' '));
    // At normal zoom a vertical swipe scrolls the page. A zoomed plan takes the gesture instead.
    container.style.touchAction = zoom > 1.02 ? 'none' : 'pan-y';
    container.classList.toggle('zoomed', zoom > 1.02); label();
  };
  const zoomBy = factor => { zoom = Math.max(1, Math.min(8, zoom * factor)); frame(); };
  const pan = (dx, dz) => { at = [at[0] + dx, at[1] + dz]; frame(); };
  const unit = () => { const box = svg.getBoundingClientRect(); return Math.max(size.w / zoom / box.width, size.h / zoom / box.height); };

  container.addEventListener('pointerdown', event => { pointers.set(event.pointerId, [event.clientX, event.clientY]); if (pointers.size === 1) moved = false; pinch = 0; });
  container.addEventListener('pointermove', event => {
    const last = pointers.get(event.pointerId); if (!last) return;
    const next = [event.clientX, event.clientY];
    pointers.set(event.pointerId, next);
    if (pointers.size > 1) { const [a, b] = [...pointers.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomBy(gap / pinch); pinch = gap; moved = true; return; }
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) > 3) moved = true;
    if (zoom > 1.02) pan(-(next[0] - last[0]) * unit(), -(next[1] - last[1]) * unit());
  });
  const release = event => { pointers.delete(event.pointerId); pinch = 0; };
  container.addEventListener('pointerup', release); container.addEventListener('pointercancel', release); container.addEventListener('pointerleave', release);
  svg.addEventListener('click', event => { const id = event.target.closest('.plan-section')?.dataset.zone; if (id && !moved) onPick(id); });
  // Only a deliberate Ctrl or pinch wheel zooms, so the page keeps scrolling over the map.
  container.addEventListener('wheel', event => { if (!event.ctrlKey) return; event.preventDefault(); zoomBy(Math.exp(-event.deltaY * .01)); }, { passive: false });

  return {
    setModel(next) { model = next; const made = drawing(model); size = made.size; svg.replaceChildren(made.group); zoom = 1; at = [0, 0]; frame(); },
    mark(selected, compared = []) {
      svg.classList.toggle('has-selection', Boolean(selected));
      for (const shape of svg.querySelectorAll('.plan-section')) {
        shape.classList.toggle('selected', shape.dataset.zone === selected);
        shape.classList.toggle('compared', compared.includes(shape.dataset.zone));
      }
      for (const text of svg.querySelectorAll('.plan-label')) { text.classList.toggle('selected', text.dataset.label === selected); text.classList.toggle('lit', text.dataset.label === selected || compared.includes(text.dataset.label)); }
      const top = svg.querySelector('.plan-section.selected'), stage = svg.querySelector('.plan-stage');
      if (top) stage.before(top);
      label();
    },
    zoomBy, pan: (x, z) => pan(x * size.w * .08 / zoom, z * size.h * .08 / zoom),
    reset() { zoom = 1; at = [0, 0]; frame(); }
  };
}

// A small map: the stage, the chosen section and, when given, where the camera is looking.
export function miniMap(model, section, className = '') {
  const { group, size } = drawing(model, true), svg = el('svg', { viewBox: [size.x, size.z, size.w, size.h].map(value => value.toFixed(1)).join(' '), class: `mini-map ${className}`, 'aria-hidden': 'true' });
  svg.append(group);
  if (section) {
    group.querySelector(`[data-zone="${CSS.escape(section.id)}"]`)?.classList.add('selected');
    const r = size.w * .028, cone = el('path', { d: `M0 0L${-r * 2.4} ${-r * 6}A${r * 6.5} ${r * 6.5} 0 0 1 ${r * 2.4} ${-r * 6}Z`, class: 'mini-cone' }), dot = el('circle', { r, class: 'mini-dot' }), eye = el('g', { class: 'mini-eye' });
    eye.append(cone, dot); svg.append(eye);
    svg.look = (at, direction) => eye.setAttribute('transform', `translate(${at[0].toFixed(1)} ${at[1].toFixed(1)}) rotate(${(Math.atan2(direction[0], -direction[1]) * 180 / Math.PI).toFixed(1)})`);
    const main = model.layout.stage.main; svg.look(section.centre, [main[0] - section.centre[0], main[1] - section.centre[1]]);
  }
  return svg;
}
