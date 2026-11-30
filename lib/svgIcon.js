// A deliberately small SVG profile for third-party logos. Rebuild a safe document, never
// pass provider-controlled XML verbatim to a renderer or return it to the browser.
const sharp = require('sharp');

const MAX_BYTES = 48 * 1024;
const MAX_NODES = 160;
const MAX_DEPTH = 10;
const MAX_COMMANDS = 1300;
const SIZE = 96;
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const NUM = '-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const length = new RegExp(`^(${NUM})(?:px)?$`);
const dim = new Set(['x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'stroke-width', 'stroke-miterlimit']);
const opacity = new Set(['opacity', 'fill-opacity', 'stroke-opacity']);
const colors = new Set(['fill', 'stroke', 'color']);
const namedColor = /^(?:none|currentColor|transparent|black|white|gray|grey|silver|red|green|blue|navy|purple|orange|yellow|teal|lime)$/;
const safeColor = (s) => namedColor.test(s) || /^#[0-9a-f]{3,4}$|^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(s);
const numberList = (s) => {
  if (!/^[0-9.,\s-]+$/.test(s)) return null;
  const a = s.trim().split(/[\s,]+/);
  const nums = a.map(Number);
  return a.length <= MAX_COMMANDS && a.every((n) => new RegExp(`^${NUM}$`).test(n)) && nums.every((n) => Math.abs(n) <= 8192) ? nums : null;
};
const pathSafe = (s) => /^[Mm][AaCcHhLlMmQqSsTtVvZz0-9.,\s-]*$/.test(s)
  && (s.match(/[A-Za-z]/g)?.length || 0) <= MAX_COMMANDS
  && [...s.matchAll(new RegExp(NUM, 'g'))].every(([n]) => Math.abs(Number(n)) <= 8192);
const transformSafe = (s) => {
  if (s.length > 180) return false;
  const parts = [...s.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\(([\s.,0-9-]+)\)/g)];
  return parts.length > 0 && parts.length <= 4 &&
    !s.replace(/(?:matrix|translate|scale|rotate|skewX|skewY)\([\s.,0-9-]+\)/g, '').trim() &&
    parts.every((m) => {
      const nums = numberList(m[2]);
      const arity = { matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewX: [1], skewY: [1] };
      // Matrices/scales are kept tighter so nested transforms cannot produce huge render paths.
      return nums && arity[m[1]].includes(nums.length) && nums.every((v, i) => Math.abs(v) <= ((m[1] === 'scale' || (m[1] === 'matrix' && i < 4)) ? 8 : 8192));
    });
};

function sanitizeSvg(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_BYTES) return null;
  let input = bytes.toString('utf8').trim().replace(/^<\?xml\s+version=["']1\.0["'](?:\s+encoding=["']UTF-8["'])?\s*\?>\s*/i, '');
  if (!input || /[&\u0000\uFFFD]|<!|<\?/.test(input)) return null;
  let i = 0;
  let nodes = 0;
  let pathBudget = MAX_COMMANDS;
  let root = false;
  let finished = false;
  const stack = [];
  const out = [];
  const tag = /<\/?([A-Za-z][\w.-]*)([\s\S]*?)>/gy;
  const attr = /\s+([A-Za-z][\w.-]*)\s*=\s*("([^"<>]*)"|'([^'<>]*)')/gy;
  while (i < input.length) {
    while (/\s/.test(input[i] || '')) i++;
    if (i === input.length) break;
    tag.lastIndex = i;
    const t = tag.exec(input);
    if (!t || finished) return null;
    i = tag.lastIndex;
    const name = t[1];
    if (t[0].startsWith('</')) {
      if (t[2].trim() || stack.pop() !== name) return null;
      out.push(`</${name}>`);
      if (!stack.length) finished = true;
      continue;
    }
    if (++nodes > MAX_NODES || stack.length >= MAX_DEPTH || (!root ? name !== 'svg' : name !== 'g' && !SHAPES.has(name))) return null;
    if (root && !['svg', 'g'].includes(stack.at(-1))) return null;
    const self = /\/\s*$/.test(t[2]);
    if (!root && self) return null;
    const attrs = self ? t[2].replace(/\/\s*$/, '') : t[2];
    const checked = new Map();
    let offset = 0;
    while (offset < attrs.length && attrs.slice(offset).trim()) {
      attr.lastIndex = offset;
      const a = attr.exec(attrs);
      if (!a || checked.has(a[1])) return null;
      offset = attr.lastIndex;
      const k = a[1], v = (a[3] ?? a[4]).trim();
      if (v.length > 4096) return null;
      let ok = false;
      if (dim.has(k)) {
        const n = length.exec(v);
        ok = !!n && Math.abs(Number(n[1])) <= 8192;
      } else if (colors.has(k)) ok = safeColor(v);
      else if (opacity.has(k)) ok = /^\d?(?:\.\d+)?$/.test(v) && v !== '' && Number(v) >= 0 && Number(v) <= 1;
      else if (k === 'd' && name === 'path') {
        pathBudget -= (v.match(/[A-Za-z]/g)?.length || 0) + Math.ceil(v.length / 16);
        ok = pathBudget >= 0 && pathSafe(v);
      } else if (k === 'points' && ['polygon', 'polyline'].includes(name)) {
        const list = numberList(v);
        pathBudget -= list?.length || 0;
        ok = !!list && list.length >= 4 && list.length % 2 === 0 && pathBudget >= 0;
      } else if (k === 'transform' && root) ok = transformSafe(v);
      else if (k === 'xmlns' && !root) ok = v === 'http://www.w3.org/2000/svg';
      else if (k === 'viewBox' && !root) {
        const b = numberList(v);
        ok = !!b && b.length === 4 && b[2] >= 1 && b[3] >= 1 && Math.max(b[2] / b[3], b[3] / b[2]) <= 16;
      } else if (['fill-rule', 'clip-rule'].includes(k)) ok = /^(?:nonzero|evenodd)$/.test(v);
      else if (k === 'stroke-linejoin') ok = /^(?:miter|round|bevel)$/.test(v);
      else if (k === 'stroke-linecap') ok = /^(?:butt|round|square)$/.test(v);
      if (!ok) return null;
      checked.set(k, v);
    }
    if (!root) {
      const w = Number(length.exec(checked.get('width') || '')?.[1]);
      const h = Number(length.exec(checked.get('height') || '')?.[1]);
      if (!checked.has('viewBox')) {
        if (!(w >= 1 && h >= 1) || Math.max(w / h, h / w) > 16) return null;
        checked.set('viewBox', `0 0 ${w} ${h}`);
      }
      checked.set('xmlns', 'http://www.w3.org/2000/svg');
      checked.set('width', String(SIZE));
      checked.set('height', String(SIZE));
      root = true;
    }
    out.push(`<${name}${[...checked].map(([k, v]) => ` ${k}="${v}"`).join('')}${self ? '/' : ''}>`);
    if (!self) stack.push(name);
  }
  return finished && nodes >= 2 ? Buffer.from(out.join('')) : null;
}

async function svgToPng(input) {
  const safe = sanitizeSvg(input);
  if (!safe) return null;
  try {
    const png = await sharp(safe, { density: 72, limitInputPixels: SIZE * SIZE, failOn: 'warning' }).timeout({ seconds: 2 }).png().toBuffer();
    return png.length <= 128 * 1024 ? png : null;
  } catch { return null; }
}

module.exports = { sanitizeSvg, svgToPng };
