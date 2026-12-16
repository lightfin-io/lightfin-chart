/** Create an element with an optional class and text. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** A toolbar/menu button. `icon` is one of {@link ICONS}; `label` is visible text. */
export function button(
  opts: { label?: string; icon?: keyof typeof ICONS; title?: string },
  onClick: (e: MouseEvent) => void,
): HTMLButtonElement {
  const b = el('button', opts.label ? 'lf-btn' : 'lf-btn lf-btn-icon')
  b.type = 'button'
  if (opts.icon) b.innerHTML = ICONS[opts.icon]
  if (opts.label) b.append(opts.label)
  if (opts.title) {
    b.title = opts.title
    b.setAttribute('aria-label', opts.title)
  }
  b.addEventListener('click', onClick)
  return b
}

/** A popover entry: an icon and/or label, with `role` for menus (default `menuitem`). */
export function menuItem(
  opts: { label: string; icon?: keyof typeof ICONS; role?: string },
  onClick: (e: MouseEvent) => void,
): HTMLButtonElement {
  const b = button({ icon: opts.icon }, onClick)
  b.className = 'lf-btn'
  // Own element so an icon appended beside the label stays out of the name.
  const label = el('span')
  label.textContent = opts.label
  b.append(label)
  b.setAttribute('role', opts.role ?? 'menuitem')
  return b
}

function chartIcon(content: string, strokeWidth = 1.2): string {
  return `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`
}

/** Drawing-tool icons: 28×28 filled geometry, shown at 24px on the left toolbar and in its flyouts. */
function drawIcon(inner: string): string {
  return `<svg viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">${inner}</svg>`
}

const n = (v: number) => {
  const s = (Math.round(v * 100) / 100).toFixed(2)
  return s.replace(/\.?0+$/, '')
}

/** Hollow vertex: 2.5 outer / 1.5 inner. */
const ring = (cx: number, cy: number) =>
  `<path fill-rule="evenodd" d="M${n(cx)} ${n(cy)}m-2.5 0a2.5 2.5 0 1 1 5 0a2.5 2.5 0 1 1-5 0m1 0a1.5 1.5 0 1 1 3 0a1.5 1.5 0 1 1-3 0"/>`

const rings = (...pts: [number, number][]) =>
  pts.map(([x, y]) => ring(x, y)).join('')

/** 1px filled segment, shortened so it meets the rings instead of crossing them. */
function seg(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  trimStart = 2.6,
  trimEnd = 2.6,
  width = 1,
): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy)
  if (len < trimStart + trimEnd + 0.2) return ''
  const ux = dx / len
  const uy = dy / len
  const px = (-uy * width) / 2
  const py = (ux * width) / 2
  const sx = x1 + ux * trimStart
  const sy = y1 + uy * trimStart
  const ex = x2 - ux * trimEnd
  const ey = y2 - uy * trimEnd
  return `<path d="M${n(sx + px)} ${n(sy + py)}L${n(ex + px)} ${n(ey + py)}L${n(ex - px)} ${n(ey - py)}L${n(sx - px)} ${n(sy - py)}z"/>`
}

const chain = (pts: [number, number][], closed = false) => {
  let s = ''
  for (let i = 0; i < pts.length - 1; i++)
    s += seg(pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1])
  if (closed && pts.length > 2)
    s += seg(
      pts[pts.length - 1]![0],
      pts[pts.length - 1]![1],
      pts[0]![0],
      pts[0]![1],
    )
  return s
}

const hbar = (x: number, y: number, w: number) =>
  `<path d="M${n(x)} ${n(y - 0.5)}h${n(w)}v1h${n(-w)}z"/>`

const vbar = (x: number, y: number, h: number) =>
  `<path d="M${n(x - 0.5)} ${n(y)}v${n(h)}h1v${n(-h)}z"/>`

const poly = (pts: [number, number][]) =>
  `<path d="M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}z"/>`

function rectRing(x: number, y: number, w: number, h: number, t = 1): string {
  return `<path fill-rule="evenodd" d="M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}zM${n(x + t)} ${n(y + t)}h${n(w - 2 * t)}v${n(h - 2 * t)}h${n(2 * t - w)}z"/>`
}

function ellipseRing(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  t = 1,
): string {
  const loop = (rxx: number, ryy: number) =>
    `M${n(cx - rxx)} ${n(cy)}a${n(rxx)} ${n(ryy)} 0 1 1 ${n(rxx * 2)} 0a${n(rxx)} ${n(ryy)} 0 1 1 ${n(-rxx * 2)} 0`
  return `<path fill-rule="evenodd" d="${loop(rx, ry)}${loop(rx - t, ry - t)}"/>`
}

function arrowHead(
  tipX: number,
  tipY: number,
  fromX: number,
  fromY: number,
  size = 4.2,
): string {
  const dx = tipX - fromX
  const dy = tipY - fromY
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const px = -uy
  const py = ux
  const bx = tipX - ux * size
  const by = tipY - uy * size
  return poly([
    [tipX, tipY],
    [bx + px * size * 0.55, by + py * size * 0.55],
    [bx - px * size * 0.55, by - py * size * 0.55],
  ])
}

/** A sampled curve as one 1px stroke, cut back from its ends to meet the rings. */
function trace(
  f: (t: number) => [number, number],
  trimStart = 2.6,
  trimEnd = 2.6,
  steps = 40,
): string {
  const pts = Array.from({ length: steps + 1 }, (_, i) => f(i / steps))
  const [sx, sy] = pts[0]!
  const [ex, ey] = pts[steps]!
  const kept = pts.filter(
    ([x, y]) =>
      Math.hypot(x - sx, y - sy) >= trimStart &&
      Math.hypot(x - ex, y - ey) >= trimEnd,
  )
  const d = kept.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')
  return `<path fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" d="M${d}"/>`
}

/** The point at angle `a` (radians, clockwise from 3 o'clock) on a circle. */
const polar = (
  cx: number,
  cy: number,
  r: number,
  a: number,
): [number, number] => [cx + r * Math.cos(a), cy + r * Math.sin(a)]

const quadAt =
  (a: [number, number], c: [number, number], b: [number, number]) =>
  (t: number): [number, number] => {
    const u = 1 - t
    return [
      u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
      u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
    ]
  }

/** Original 6-unit-tall letterforms for pattern labels. */
const LETTERS: Record<string, string> = {
  W: 'M.3 .4 1.6 5.7 3.15 .4 4.7 5.7 6.2 .4',
  Y: 'M.3 .4 2.15 3.15 V5.8 M4  .4 2.15 3.15',
  Z: 'M.3 .5 H5.1 L.3 5.5 H5.1',
  A: 'M.4 5.7 2.25 .4 4.1 5.7 M1.05 3.65 H3.45',
  C: 'M4.15 1.15A2.1 2.1 0 1 0 4.15 4.85',
  E: 'M4.2 .45 H.45 V5.55 H4.2 M.45 3 H3.15',
  S: 'M4 .95A1.65 1.65 0 0 0 1.15 1.75 1.45 1.45 0 0 0 2.55 3.1 1.45 1.45 0 0 1 3.95 4.45 1.65 1.65 0 0 1 .95 5.2',
  '1': 'M1.15 1.45 2.35 .4 V5.7',
  '5': 'M4.2 .45 H.5 V2.55 H2.45A1.65 1.65 0 1 1 .7 5.4',
}

const letter = (ch: string, x: number, y: number) => {
  const d = LETTERS[ch]
  if (!d) return ''
  return `<path fill="none" stroke="currentColor" stroke-width="1.15" stroke-linejoin="miter" stroke-linecap="square" transform="translate(${n(x)} ${n(y)})" d="${d}"/>`
}

const ELLIOTT_WAVE: [number, number][] = [
  [4, 20],
  [11, 13],
  [18, 20],
  [25, 13],
]

const elliott = (left: string, right: string) =>
  drawIcon(
    chain(ELLIOTT_WAVE) +
      rings(...ELLIOTT_WAVE) +
      letter(left, 5.2, 1.05) +
      letter(right, 20.4, 1.05),
  )

/** Inline SVG icons (static strings; no external assets). */
export const ICONS = {
  candlestick: chartIcon(
    `
    <path d="M5.5 4v11M12.5 2v12"/>
    <path d="M3.5 7h4v5h-4zM10.5 5h4v6h-4z" fill="currentColor" stroke="none"/>`,
    0.9,
  ),
  hollowCandles: chartIcon(
    `
    <path d="M5.5 4v3m0 5v3M12.5 2v12"/>
    <path d="M3.5 7h4v5h-4z"/>
    <path d="M10.5 5h4v6h-4z" fill="currentColor" stroke="none"/>`,
    0.9,
  ),
  volumeCandles: chartIcon(
    `
    <path d="M4 4v3m0 5v3M12 2v12"/>
    <path d="M2.75 7h2.5v5h-2.5z"/>
    <path d="M8.5 5h7v6h-7z" fill="currentColor" stroke="none"/>`,
    0.9,
  ),
  bar: chartIcon(
    `
    <path d="M5.5 3v12M3.5 6h2M5.5 12h2M12.5 2.5v11M10.5 10h2M12.5 5h2"/>
  `,
    0.9,
  ),
  highLow: chartIcon(
    '<rect x="3.5" y="6.5" width="4" height="8"/><rect x="10.5" y="3.5" width="4" height="8"/>',
    0.9,
  ),
  heikinAshi: chartIcon(
    `
    <path d="M5.5 5v2m0 6v3M12.5 2v2m0 6v3"/>
    <path d="M3.5 7h4v6h-4zM10.5 4h4v6h-4zM4 12l3-3m4 0 3-3"/>`,
    0.9,
  ),
  line: chartIcon('<path d="M2.5 13.5l4-5 3 3 6-8"/>'),
  lineWithMarkers: chartIcon(
    `
    <path d="m2.5 13.5 3-3.75m2.1-.2 1 1m2-.25 5-6.8"/>
    <circle cx="6.5" cy="8.5" r="1.5"/><circle cx="9.5" cy="11.5" r="1.5"/>`,
    0.9,
  ),
  stepLine: chartIcon('<path d="M2.5 14h4V9h4v2h3V4h2.5"/>'),
  area: chartIcon(`
    <path d="M2.5 12l4-5 3 3 6-7v12.5h-13z" fill="currentColor" fill-opacity=".25" stroke="none"/>
    <path d="M2.5 12l4-5 3 3 6-7"/>`),
  hlcArea: chartIcon(
    `
    <path d="m2.5 8 4-4 3.5 2.5 5.5-4v7l-5.5 5-3.5-2.5-4 3z" fill="currentColor" fill-opacity=".18" stroke="none"/>
    <path d="m2.5 8 4-4 3.5 2.5 5.5-4m-13 9.5 4-4 3.5 2.5 5.5-4.5m-13 9 4-3 3.5 2.5 5.5-5"/>`,
    0.9,
  ),
  baseline: chartIcon(`
    <path d="M2 9h14" stroke-dasharray="1 2"/>
    <path d="m2.5 13.5 4-7.5 4 6 5-8"/>`),
  columns: chartIcon(
    '<path d="M2.5 15.5h13m-12-2v-5h2v5zm4.5 0v-10h2v10zm4.5 0v-7h2v7z"/>',
    0.9,
  ),
  chartTypeChevron: chartIcon('<path d="m4.5 7 4.5 4 4.5-4"/>'),
  indicators: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2.5 14.5c3-.5 3.5-10 6.5-10s3.5 6 6.5 6"/>
    <path d="M2.5 3v12.5H16"/>
  </svg>`,
  indicatorPane: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 162 162">
    <g fill="none" fill-rule="evenodd" stroke="currentColor" stroke-width="6">
      <path d="M3 3h156v156H3z"/>
      <path stroke-linecap="square" d="M5.288 111.5h151.424"/>
    </g>
  </svg>`,
  calendar: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.5" y="3.5" width="13" height="12" rx="1.5"/>
    <path d="M2.5 7.5h13M6 2v3M12 2v3"/>
  </svg>`,
  fullscreen: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 7V3.5H7M11 3.5h3.5V7M14.5 11v3.5H11M7 14.5H3.5V11"/>
  </svg>`,
  exitFullscreen: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M7 3.5V7H3.5M11 3.5V7h3.5M14.5 11H11v3.5M7 14.5V11H3.5"/>
  </svg>`,
  eye: `<svg class="lf-icon-fine" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M1.5 9s3-5.5 7.5-5.5S16.5 9 16.5 9 13.5 14.5 9 14.5 1.5 9 1.5 9z"/>
    <circle cx="9" cy="9" r="2.25"/>
  </svg>`,
  eyeOff: `<svg class="lf-icon-fine" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2.5 2.5l13 13M7.4 7.4a2.25 2.25 0 003.2 3.2M5 5.2C2.9 6.6 1.5 9 1.5 9s3 5.5 7.5 5.5c1.4 0 2.7-.5 3.8-1.2M14.6 11.9C15.9 10.6 16.5 9 16.5 9S13.5 3.5 9 3.5c-.6 0-1.2.1-1.8.2"/>
  </svg>`,
  settings: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="9" cy="9" r="2.25"/>
    <path d="M9 1.75v2M9 14.25v2M3.87 3.87l1.42 1.42M12.71 12.71l1.42 1.42M1.75 9h2M14.25 9h2M3.87 14.13l1.42-1.42M12.71 5.29l1.42-1.42"/>
  </svg>`,
  resetSettings: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 448">
  <g fill="currentColor" fill-rule="evenodd">
    <path d="M121.858 158.999H29V66.144h18.57v74.285h74.288z"/>
    <path d="M224 419c-107.48 0-195-87.52-195-195h18.57c0 97.268 79.162 176.43 176.43 176.43S400.43 321.268 400.43 224 321.268 47.57 224 47.57c-48.054 0-93.09 19.036-126.517 53.511l-52.467 55.017-13.462-12.769 52.463-55.133C121.161 50.01 170.84 29 224 29c107.48 0 195 87.52 195 195s-87.52 195-195 195"/>
    <path fill-rule="nonzero" d="M224 289.001c-35.866 0-65.001-29.136-65.001-65.001s29.136-65.001 65.001-65.001 65.001 29.136 65.001 65.001-29.136 65.001-65.001 65.001m0-111.428c-25.65 0-46.427 20.777-46.427 46.427S198.35 270.427 224 270.427 270.427 249.65 270.427 224 249.65 177.573 224 177.573"/>
  </g>
</svg>`,
  close: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/>
  </svg>`,
  movePaneUp: chartIcon('<path d="M9 14V4m-4 4 4-4 4 4"/>'),
  movePaneDown: chartIcon('<path d="M9 4v10m-4-4 4 4 4-4"/>'),
  maximizePane: chartIcon('<rect x="3.5" y="3.5" width="11" height="11" rx="1.5"/>'),
  restorePane: chartIcon(
    '<path d="M7 3.5h7.5V9"/><path d="M3.5 7h7.5v7.5h-7.5z"/>',
  ),
  collapsePane: chartIcon('<path d="M4 13.5h10M6.2 8.2 9 11l2.8-2.8"/>'),
  expandPane: chartIcon('<path d="M4 13.5h10M6.2 11 9 8.2 11.8 11"/>'),
  search: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="7.75" cy="7.75" r="4.75"/>
    <path d="M11.5 11.5l3.5 3.5"/>
  </svg>`,
  cursor: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M5 2.5v11l3-2.75 2 4.5 2-.9-2-4.4h4z"/>
  </svg>`,
  trendline: drawIcon(seg(6, 22, 22, 6) + rings([6, 22], [22, 6])),
  infoLine: drawIcon(
    seg(6, 22, 22, 6) + rings([6, 22], [22, 6]) + rectRing(16.5, 17, 9, 7.5, 1),
  ),
  trendAngle: drawIcon(
    seg(6, 22, 22, 6) +
      hbar(6, 22, 16) +
      `<path fill="none" stroke="currentColor" stroke-width="1" d="M11.6 22a5.4 5.4 0 0 0-3.6-5.1"/>` +
      rings([6, 22], [22, 6]),
  ),
  hline: drawIcon(hbar(2, 14, 10) + hbar(16, 14, 10) + ring(14, 14)),
  vline: drawIcon(vbar(14, 2, 10) + vbar(14, 16, 10) + ring(14, 14)),
  rectangle: drawIcon(
    rectRing(5, 6, 18, 16, 1) + rings([5, 6], [23, 6], [23, 22], [5, 22]),
  ),
  fib: drawIcon(
    hbar(3, 5, 22) +
      hbar(3, 11, 19) +
      hbar(3, 17, 22) +
      hbar(6, 23, 19) +
      rings([4, 23], [24, 11]),
  ),
  text: drawIcon(`<path d="M6 5h16v2.15h-6.95V24h-2.1V7.15H6z"/>`),
  trash: `<svg class="lf-icon-fine" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 5h12M7 5V3.5h4V5M4.5 5l.75 10h7.5l.75-10M7.5 8v4.5M10.5 8v4.5"/>
  </svg>`,
  undo: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6.5 4L3 7.5 6.5 11M3 7.5h7a4 4 0 010 8H8"/>
  </svg>`,
  redo: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M11.5 4L15 7.5 11.5 11M15 7.5H8a4 4 0 000 8h2"/>
  </svg>`,
  ray: drawIcon(
    seg(6, 22, 14, 14) + seg(14, 14, 25, 3, 2.6, 0) + rings([6, 22], [14, 14]),
  ),
  extendedLine: drawIcon(
    seg(2, 26, 10, 18, 0, 2.6) +
      seg(10, 18, 18, 10) +
      seg(18, 10, 26, 2, 2.6, 0) +
      rings([10, 18], [18, 10]),
  ),
  arrow: drawIcon(
    seg(6, 22, 21, 7, 2.6, 3.4) +
      arrowHead(22.5, 5.5, 6, 22, 4.4) +
      ring(6, 22),
  ),
  hray: drawIcon(hbar(8.5, 14, 17.5) + ring(6, 14)),
  crossline: drawIcon(
    hbar(2, 14, 10) +
      hbar(16, 14, 10) +
      vbar(14, 2, 10) +
      vbar(14, 16, 10) +
      ring(14, 14),
  ),
  channel: drawIcon(
    seg(7, 19, 19, 7) +
      seg(11, 24, 20, 15) +
      seg(20, 15, 25, 10, 2.6, 0) +
      rings([19, 7], [7, 19], [20, 19]),
  ),
  regression: drawIcon(
    seg(6, 19, 22, 10) +
      seg(5, 12, 23, 3, 0, 0) +
      seg(5, 25, 23, 16, 0, 0) +
      rings([6, 19], [22, 10]),
  ),
  flatTopBottom: drawIcon(
    seg(6, 13, 22, 6) +
      seg(6, 22, 22, 22) +
      rings([6, 22], [6, 13], [22, 22], [22, 6]),
  ),
  disjointChannel: drawIcon(
    seg(6, 11, 22, 5) +
      seg(6, 18, 22, 23) +
      rings([6, 11], [22, 5], [6, 18], [22, 23]),
  ),
  pitchfork: drawIcon(
    seg(6, 12, 23, 4) +
      seg(6, 22, 23, 13) +
      seg(16, 22, 25, 18, 2.6, 0) +
      seg(6, 12, 6, 22) +
      rings([6, 22], [6, 12], [16, 22]),
  ),
  schiffPitchfork: drawIcon(
    seg(8, 12, 23, 4) +
      seg(6, 22, 23, 13) +
      seg(16, 22, 25, 18, 2.6, 0) +
      seg(8, 12, 6, 22) +
      seg(6, 22, 4, 25, 2.6, 0, 1) +
      rings([8, 12], [16, 22], [4, 22]),
  ),
  modifiedSchiffPitchfork: drawIcon(
    seg(9, 12, 23, 5) +
      seg(6, 22, 23, 14) +
      seg(16, 22, 25, 19, 2.6, 0) +
      seg(9, 12, 6, 22) +
      rings([6, 22], [9, 12], [16, 22]),
  ),
  insidePitchfork: drawIcon(
    seg(11, 14, 23, 6) +
      seg(6, 22, 23, 14) +
      seg(18, 22, 25, 19, 2.6, 0) +
      seg(11, 14, 6, 22) +
      rings([6, 22], [11, 14], [18, 22]),
  ),
  fibExtension: drawIcon(
    hbar(4, 25, 21) +
      hbar(4, 21, 21) +
      hbar(7, 17, 18) +
      seg(5, 16, 5, 10, 0, 2.6) +
      seg(5, 10, 18, 5) +
      rings([18, 5], [5, 10], [5, 16]),
  ),
  fibChannel: drawIcon(
    seg(6, 13, 22, 4) +
      seg(6, 20, 22, 11) +
      seg(6, 23, 22, 14, 0, 0) +
      rings([6, 13], [6, 20], [22, 4]),
  ),
  fibTimeZone: drawIcon(
    vbar(6, 4, 17) +
      vbar(11, 4, 17) +
      vbar(17, 4, 17) +
      vbar(24, 4, 17) +
      rings([6, 21], [11, 21]),
  ),
  fibSpeedFan: drawIcon(
    seg(5, 23, 5, 5, 2.6, 0) +
      seg(5, 23, 23, 23, 2.6, 0) +
      seg(5, 23, 23, 11) +
      seg(5, 23, 14, 5, 2.6, 0) +
      rings([5, 23], [17, 11]),
  ),
  trendFibTime: drawIcon(
    vbar(12, 4, 18) +
      vbar(17, 4, 18) +
      vbar(24, 4, 18) +
      seg(5, 10, 10, 23) +
      rings([5, 10], [10, 23], [17, 23]),
  ),
  fibCircles: drawIcon(
    ellipseRing(14, 14, 10, 10, 1) +
      ellipseRing(14, 14, 6.5, 6.5, 1) +
      ellipseRing(14, 14, 3.2, 3.2, 1) +
      rings([22, 7], [7, 22]),
  ),
  fibSpiral: (() => {
    const pts: [number, number][] = []
    const cx = 13.5
    const cy = 15
    for (let i = 0; i <= 42; i++) {
      const t = i / 42
      const ang = t * Math.PI * 2.35 + Math.PI * 0.85
      const r = 1.1 + t * 10.8
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r])
    }
    let d = ''
    for (let i = 0; i < pts.length - 1; i++)
      d += seg(
        pts[i]![0],
        pts[i]![1],
        pts[i + 1]![0],
        pts[i + 1]![1],
        0,
        0,
        1.15,
      )
    return drawIcon(d + rings([13.5, 16.5], [19.5, 10.5]))
  })(),
  fibSpeedArcs: drawIcon(
    `<path fill-rule="evenodd" d="M4 23a10 10 0 0 1 20 0h-1a9 9 0 0 0-18 0zm3 0a7 7 0 0 1 14 0h-1a6 6 0 0 0-12 0zm3 0a4 4 0 0 1 8 0h-1a3 3 0 0 0-6 0z"/>` +
      rings([14, 10], [14, 19]),
  ),
  fibWedge: drawIcon(
    seg(6, 23, 23, 23) +
      seg(6, 23, 6, 6) +
      `<path fill-rule="evenodd" d="M23 23A17 17 0 0 0 6 6v1a16 16 0 0 1 16 16zm-6 0A11 11 0 0 0 6 12v1a10 10 0 0 1 10 10z"/>` +
      rings([6, 6], [23, 23], [6, 23]),
  ),
  pitchfan: drawIcon(
    seg(6, 22, 23, 6) +
      seg(6, 22, 23, 22) +
      seg(6, 22, 23, 14) +
      seg(8, 10, 18, 20) +
      rings([6, 22], [8, 10], [18, 20]),
  ),
  gannFan: drawIcon(
    seg(6, 22, 12, 4, 2.6, 0) +
      seg(6, 22, 16, 4, 2.6, 0) +
      seg(6, 22, 24, 4, 2.6, 0) +
      seg(6, 22, 24, 12, 2.6, 0) +
      seg(6, 22, 24, 17, 2.6, 0) +
      rings([6, 22], [16, 13]),
  ),
  gannBox: drawIcon(
    rectRing(4, 4, 20, 20, 1) +
      hbar(4, 9, 20) +
      hbar(4, 14, 20) +
      hbar(4, 19, 20) +
      vbar(9, 4, 20) +
      vbar(14, 4, 20) +
      vbar(19, 4, 20) +
      rings([4, 24], [24, 4]),
  ),
  gannSquareFixed: drawIcon(
    rectRing(4, 4, 20, 20, 1) +
      seg(4, 24, 24, 4, 0, 2.6) +
      seg(4, 24, 24, 14, 0, 0) +
      `<path fill-rule="evenodd" d="M4 14a10 10 0 0 1 10 10h-1a9 9 0 0 0-9-9z"/>` +
      ring(24, 4),
  ),
  gannSquare: drawIcon(
    rectRing(4, 4, 20, 20, 1) +
      seg(4, 24, 24, 4) +
      seg(4, 24, 24, 14, 0, 0) +
      `<path fill-rule="evenodd" d="M4 14a10 10 0 0 1 10 10h-1a9 9 0 0 0-9-9z"/>` +
      rings([4, 24], [24, 4]),
  ),
  cyclicLines: drawIcon(
    vbar(6, 4, 9) +
      vbar(6, 16.5, 8) +
      vbar(12, 4, 20) +
      vbar(23, 4, 20) +
      rings([6, 14], [12, 14]),
  ),
  timeCycles: drawIcon(
    `<path fill-rule="evenodd" d="M3 15a6 6 0 0 1 12 0h-1a5 5 0 0 0-10 0zm10 0a6 6 0 0 1 12 0h-1a5 5 0 0 0-10 0z"/>` +
      rings([9, 18], [19, 18]),
  ),
  sineLine: (() => {
    const pts: [number, number][] = []
    for (let i = 0; i <= 24; i++) {
      const t = i / 24
      pts.push([3 + t * 22, 14 - Math.sin(t * Math.PI * 2) * 8])
    }
    let d = ''
    for (let i = 0; i < pts.length - 1; i++)
      d += seg(
        pts[i]![0],
        pts[i]![1],
        pts[i + 1]![0],
        pts[i + 1]![1],
        0,
        0,
        1.15,
      )
    return drawIcon(d + rings([9.5, 7.5], [19.5, 21]))
  })(),
  elliottImpulse: elliott('1', '5'),
  elliottCorrection: elliott('A', 'C'),
  elliottTriangle: elliott('A', 'E'),
  elliottDoubleCombo: elliott('W', 'Y'),
  elliottTripleCombo: elliott('W', 'Z'),
  headAndShoulders: (() => {
    const pts: [number, number][] = [
      [3, 23],
      [6, 11],
      [10, 18],
      [14, 5],
      [18, 18],
      [22, 11],
      [25, 23],
    ]
    return drawIcon(chain(pts) + seg(10, 18, 18, 18) + rings(...pts))
  })(),
  xabcd: (() => {
    const pts: [number, number][] = [
      [5, 22],
      [9, 6],
      [13, 13],
      [21, 7],
      [24, 20],
    ]
    return drawIcon(chain(pts) + rings(...pts))
  })(),
  cypher: (() => {
    const pts: [number, number][] = [
      [5, 22],
      [9, 6],
      [13, 13],
      [21, 7],
      [24, 20],
    ]
    return drawIcon(chain(pts) + rings(...pts) + letter('C', 1.2, 20.2))
  })(),
  abcd: (() => {
    const a: [number, number] = [5, 22]
    const b: [number, number] = [8, 8]
    const c: [number, number] = [20, 21]
    const d: [number, number] = [23, 6]
    return drawIcon(
      seg(a[0], a[1], b[0], b[1]) +
        seg(b[0], b[1], c[0], c[1]) +
        seg(c[0], c[1], d[0], d[1]) +
        seg(a[0], a[1], c[0], c[1]) +
        rings(a, b, c, d),
    )
  })(),
  trianglePattern: (() => {
    const pts: [number, number][] = [
      [3, 22],
      [10, 5],
      [12, 18],
      [19, 9],
      [24, 16],
    ]
    return drawIcon(chain(pts) + seg(3, 22, 24, 16) + rings(...pts))
  })(),
  threeDrives: (() => {
    const pts: [number, number][] = [
      [3, 18],
      [7, 6],
      [10, 16],
      [15, 4],
      [18, 13],
      [25, 3],
    ]
    return drawIcon(
      chain(pts) + seg(3, 22, 25, 24, 0, 0) + rings(...pts, [3, 22], [25, 24]),
    )
  })(),
  ellipse: drawIcon(
    ellipseRing(14, 14, 11, 8, 1) + rings([14, 6], [25, 14], [14, 22], [3, 14]),
  ),
  triangle: drawIcon(
    `<path fill-rule="evenodd" d="M6 6v16h16L6 6zm1 2.4L20.2 21H7z"/>` +
      rings([6, 6], [6, 22], [22, 22]),
  ),
  rotatedRectangle: drawIcon(
    seg(4, 14, 13, 5) +
      seg(13, 5, 23, 15, 2.6, -0.5) +
      seg(23, 15, 18.5, 19.5, -0.5) +
      seg(18.5, 19.5, 14, 24, 2.6, -0.5) +
      seg(14, 24, 4, 14, -0.5) +
      rings([4, 14], [13, 5], [18.5, 19.5]),
  ),
  path: drawIcon(
    chain([
      [5, 22],
      [10, 9],
      [18, 19],
    ]) +
      seg(18, 19, 23.6, 5, 2.6, 4) +
      arrowHead(23.6, 5, 18, 19, 4.4) +
      rings([5, 22], [10, 9], [18, 19]),
  ),
  polyline: (() => {
    const pts: [number, number][] = [
      [5, 11],
      [14, 4],
      [24, 12],
      [19, 23],
      [8, 20],
    ]
    return drawIcon(chain(pts, true) + rings(...pts))
  })(),
  circle: drawIcon(
    trace(
      t => polar(14, 14, 10, -Math.PI / 4 + 0.27 + t * (Math.PI * 2 - 0.54)),
      0,
      0,
      56,
    ) + rings([14, 14], polar(14, 14, 10, -Math.PI / 4)),
  ),
  arc: drawIcon(
    trace(t => polar(14, 18, 10, Math.PI - 0.3 + t * (Math.PI / 2 + 0.3))) +
      trace(t => polar(14, 18, 10, Math.PI * 1.5 + t * (Math.PI / 2 + 0.3))) +
      rings(polar(14, 18, 10, Math.PI - 0.3), [14, 8], polar(14, 18, 10, 0.3)),
  ),
  curve: drawIcon(
    trace(quadAt([4, 22], [11, 0], [24, 14])) + rings([4, 22], [24, 14]),
  ),
  doubleCurve: drawIcon(
    trace(t =>
      t < 0.5
        ? quadAt([4, 21], [6, 5], [14, 14])(t * 2)
        : quadAt([14, 14], [22, 23], [24, 7])(t * 2 - 1),
    ) + rings([4, 21], [24, 7]),
  ),
  sector: drawIcon(
    seg(6, 22, ...polar(6, 22, 17, -0.2)) +
      seg(6, 22, ...polar(6, 22, 17, -1.35)) +
      trace(t => polar(6, 22, 17, -0.2 - t * 1.15)) +
      rings([6, 22], polar(6, 22, 17, -0.2), polar(6, 22, 17, -1.35)),
  ),
  arrowMarker: (() => {
    // Tail (5, 23) to tip (23, 5): a block arrow along the diagonal.
    const k = Math.SQRT1_2
    const side = (x: number, y: number, w: number): [number, number] => [
      x + k * w,
      y + k * w,
    ]
    const neck: [number, number] = [23 - k * 10.5, 5 + k * 10.5]
    return drawIcon(
      poly([
        side(5, 23, 2.8),
        side(...neck, 2.8),
        side(...neck, 7),
        [23, 5],
        side(...neck, -7),
        side(...neck, -2.8),
        side(5, 23, -2.8),
      ]),
    )
  })(),
  brush: drawIcon(
    `<path d="M16.8 3.2l4 4-7.2 7.2-4-4zM12.8 15.2c-1.8 2.6-4.4 4.2-8.4 4.2H3v-1.4c0-4 1.6-6.6 4.2-8.4z"/>`,
  ),
  highlighter: drawIcon(
    `<path d="M15.2 2.4l6.4 6.4-8.2 8.2-2.2-2.2 1.1-1.1-2.2-2.2-1.1 1.1-2.2-2.2zM8.4 16.2l-5.2 5.2 3.4 1.3 5.2-5.2z"/>`,
  ),
  callout: drawIcon(
    `<path fill-rule="evenodd" d="M5 5h18v12H10l-5 5V5zm1 1v13.2L8.8 16H22V6z"/>`,
  ),
  priceLabel: drawIcon(
    `<path fill-rule="evenodd" d="M7 5h16v14H7l-4-7 4-7zm.6 1.1L4.5 12l3.1 5.9H22V6.1z"/>` +
      ring(7, 22),
  ),
  arrowUpMark: drawIcon(`<path d="M14 3.2l8 8.2h-5v13.2h-6V11.4H6z"/>`),
  arrowDownMark: drawIcon(`<path d="M14 24.8l8-8.2h-5V3.4h-6v13.2H6z"/>`),
  flag: drawIcon(
    `<path d="M6 3.2h1.2v21.6H6zm1.2.6h14.2L16.4 10l5 6.2H7.2z"/>`,
  ),
  longPosition: drawIcon(
    hbar(8, 5, 17) +
      hbar(5, 14, 20) +
      hbar(8, 23, 17) +
      `<path d="M14 9.5h1v3.5h3.5v1H14z"/>` +
      rings([6, 5], [6, 23]),
  ),
  shortPosition: drawIcon(
    hbar(8, 5, 17) +
      hbar(5, 14, 20) +
      hbar(8, 23, 17) +
      letter('S', 13.4, 8.4) +
      rings([6, 5], [6, 23]),
  ),
  measure: drawIcon(
    `<path fill-rule="evenodd" d="M5 5h18v18H5V5zm1 1v16h16V6z"/>` +
      rings([5, 23], [23, 5]),
  ),
  priceRange: drawIcon(
    vbar(14, 5, 18) +
      arrowHead(14, 4.2, 14, 14, 3.6) +
      arrowHead(14, 23.8, 14, 14, 3.6) +
      rings([7, 24], [22, 5]),
  ),
  dateRange: drawIcon(
    hbar(5, 14, 18) +
      arrowHead(4.2, 14, 14, 14, 3.6) +
      arrowHead(23.8, 14, 14, 14, 3.6) +
      rings([5, 22], [24, 7]),
  ),
  magnet: `<svg class="lf-icon-fine" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 2.5v6.5a5 5 0 0010 0V2.5h-3V9a2 2 0 01-4 0V2.5zM4 5.5h3M11 5.5h3"/>
  </svg>`,
  stayDrawing: drawIcon(
    `<path d="M4.2 23.2l1.4-4.6 10.2-10.2 3.4 3.4-10.2 10.2zM16.2 7.2l3.4 3.4 2.2-2.2-3.4-3.4z"/>` +
      `<path fill-rule="evenodd" d="M18.2 16.2h7.2v7.6h-7.2zm1 1.1v5.4h5.2v-5.4z"/>` +
      `<path d="M20.2 16.2v-1.6a1.8 1.8 0 0 1 3.6 0v1.6h-1.1v-1.6a.7.7 0 0 0-1.4 0v1.6z"/>`,
  ),
  lock: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3.75" y="8" width="10.5" height="7.5" rx="1.25"/>
    <path d="M6 8V5.75a3 3 0 016 0V8"/>
  </svg>`,
  unlock: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3.75" y="8" width="10.5" height="7.5" rx="1.25"/>
    <path d="M6 8V5.75a3 3 0 015.75-1.2"/>
  </svg>`,
  more: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="4" cy="9" r="1" fill="currentColor"/>
    <circle cx="9" cy="9" r="1" fill="currentColor"/>
    <circle cx="14" cy="9" r="1" fill="currentColor"/>
  </svg>`,
  clone: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="6.5" y="6.5" width="9" height="9" rx="1"/>
    <path d="M11.5 4V3.5a1 1 0 00-1-1h-7a1 1 0 00-1 1v7a1 1 0 001 1H4"/>
  </svg>`,
  lineColor: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 13L13 3.5l1.5 1.5L5 14.5H3.5z"/>
  </svg>`,
  fill: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 9.5L8.5 4l5.5 5.5-4.5 4.5a1.5 1.5 0 01-2 0zM6 2l2.5 2M14.5 12.5s1.25 1.5 1.25 2.25a1.25 1.25 0 01-2.5 0c0-.75 1.25-2.25 1.25-2.25z"/>
  </svg>`,
  textColor: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.5 14L9 3l4.5 11M6.25 10h5.5"/>
  </svg>`,
  lineEnds: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2 9h9.5"/>
    <path d="M11 5.5L15.5 9 11 12.5z" fill="currentColor"/>
  </svg>`,
  grip: `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g fill="currentColor" stroke="none">
      <circle cx="7" cy="4.5" r="1"/>
      <circle cx="11" cy="4.5" r="1"/>
      <circle cx="7" cy="9" r="1"/>
      <circle cx="11" cy="9" r="1"/>
      <circle cx="7" cy="13.5" r="1"/>
      <circle cx="11" cy="13.5" r="1"/>
    </g>
  </svg>`,
}

export type IconName = keyof typeof ICONS
