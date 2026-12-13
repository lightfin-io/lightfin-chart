import type { PlotRect } from '../chart/chart'
import type {
  DrawEnv,
  LabelAnchor,
  Resolved,
  ResolvedStyle,
  ToolSpec,
} from './draw'
import {
  HIT_SLOP,
  arrowHead,
  arrowLength,
  fillLabel,
  fillPolygon,
  line,
  stroke,
} from './draw'
import type { Px } from './geometry'
import {
  add,
  crisp,
  distToSegment,
  extendLine,
  inPolygon,
  mid,
  sub,
} from './geometry'
import { priceChange, timeChange } from './measure'
import type { LineEnds } from './types'

const has = (ends: LineEnds, end: 'start' | 'end') =>
  ends === end || ends === 'both'

/** Stroke `a`–`b`, extended and with arrowheads per the style. */
function drawLine(
  ctx: CanvasRenderingContext2D,
  a: Px,
  b: Px,
  style: ResolvedStyle,
): void {
  let [s, e] = extendLine(a, b, style.extend)
  // Stop the shaft short of an arrowhead so a thick line can't poke out of its tip.
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  const cut = len > 0 ? (arrowLength(style.lineWidth) * 0.8) / len : 0
  const headStart = has(style.arrow, 'start') && !has(style.extend, 'start')
  const headEnd = has(style.arrow, 'end') && !has(style.extend, 'end')
  if (headStart) s = { x: a.x + (b.x - a.x) * cut, y: a.y + (b.y - a.y) * cut }
  if (headEnd) e = { x: b.x - (b.x - a.x) * cut, y: b.y - (b.y - a.y) * cut }
  stroke(ctx, style)
  line(ctx, s, e)
  if (headStart) arrowHead(ctx, b, a, style)
  if (headEnd) arrowHead(ctx, a, b, style)
}

function hitLine(a: Px, b: Px, style: ResolvedStyle, p: Px): boolean {
  const [s, e] = extendLine(a, b, style.extend)
  return distToSegment(p, s, e) <= HIT_SLOP + style.lineWidth / 2
}

/** Above a line's midpoint. */
const midCaption = (a: Px, b: Px, style: ResolvedStyle): LabelAnchor => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2 - style.lineWidth - 3,
  align: 'center',
  baseline: 'bottom',
})

function drawLineStats(
  ctx: CanvasRenderingContext2D,
  r: Resolved,
  { pane, theme }: DrawEnv,
  stats: string[],
): void {
  if (r.ann.text) stats.push(r.ann.text)
  const { x, y } = mid(r.px[0]!, r.px[1]!)
  const text = stats.join('\n')
  const above =
    y + text.split('\n').length * r.style.fontSize * 1.3 + 9 >
    pane.top + pane.height
  fillLabel(
    ctx,
    r,
    text,
    {
      x,
      y: y + (above ? -6 : 6),
      align: 'center',
      baseline: above ? 'bottom' : 'top',
    },
    { color: theme.background, pad: 3 },
  )
}

/** Above the right end of a horizontal line at `y`. */
const rightCaption = (
  y: number,
  style: ResolvedStyle,
  pane: PlotRect,
): LabelAnchor => ({
  x: pane.left + pane.width - 4,
  y: y - style.lineWidth - 2,
  align: 'right',
  baseline: 'bottom',
})

function hLine(
  ctx: CanvasRenderingContext2D,
  y: number,
  x0: number,
  x1: number,
  style: ResolvedStyle,
  dpr: number,
): void {
  const cy = crisp(y, style.lineWidth, dpr)
  stroke(ctx, style)
  line(ctx, { x: x0, y: cy }, { x: x1, y: cy })
}

function vLine(
  ctx: CanvasRenderingContext2D,
  x: number,
  pane: PlotRect,
  style: ResolvedStyle,
  dpr: number,
): void {
  const cx = crisp(x, style.lineWidth, dpr)
  stroke(ctx, style)
  line(ctx, { x: cx, y: pane.top }, { x: cx, y: pane.top + pane.height })
}

/**
 * A channel's base line (first two points), its parallel through the third,
 * and the median between them. Offset vertically, so in price; sideways for
 * a vertical base.
 */
export function channelLines({ px: [a, b, c] }: Resolved): {
  base: [Px, Px]
  parallel: [Px, Px]
  median: [Px, Px]
} {
  const dx = b!.x - a!.x
  const offset =
    Math.abs(dx) < 1e-9
      ? { x: c!.x - a!.x, y: 0 }
      : { x: 0, y: c!.y - (a!.y + ((b!.y - a!.y) * (c!.x - a!.x)) / dx) }
  const half = { x: offset.x / 2, y: offset.y / 2 }
  return {
    base: [a!, b!],
    parallel: [add(a!, offset), add(b!, offset)],
    median: [add(a!, half), add(b!, half)],
  }
}

type Segment = readonly [Px, Px]

/** Two borders, run out per the style's `extend`, filled between. */
function drawBand(
  ctx: CanvasRenderingContext2D,
  style: ResolvedStyle,
  a: Segment,
  b: Segment,
): void {
  const [a0, a1] = extendLine(a[0], a[1], style.extend)
  const [b0, b1] = extendLine(b[0], b[1], style.extend)
  fillPolygon(ctx, style, [a0, a1, b1, b0])
  stroke(ctx, style)
  line(ctx, a0, a1)
  line(ctx, b0, b1)
}

function hitBand(style: ResolvedStyle, a: Segment, b: Segment, p: Px): boolean {
  const [a0, a1] = extendLine(a[0], a[1], style.extend)
  const [b0, b1] = extendLine(b[0], b[1], style.extend)
  return (
    distToSegment(p, a0, a1) <= HIT_SLOP ||
    distToSegment(p, b0, b1) <= HIT_SLOP ||
    inPolygon(p, [a0, a1, b1, b0])
  )
}

/** Above the higher border's midpoint. */
function bandCaption(style: ResolvedStyle, a: Segment, b: Segment) {
  const [s, e] = a[0].y + a[1].y < b[0].y + b[1].y ? a : b
  return midCaption(s, e, style)
}

/** A flat top/bottom's sloped border and the flat one under the same bars. */
const flatLines = ({ px: [a, b, c] }: Resolved): [Segment, Segment] => [
  [a!, b!],
  [
    { x: a!.x, y: c!.y },
    { x: b!.x, y: c!.y },
  ],
]

const disjointLines = ({ px: [a, b, c, d] }: Resolved): [Segment, Segment] => [
  [a!, b!],
  [c!, d!],
]

/**
 * A pitchfork's median and tines. The tines run parallel to the median
 * through the ends of the handle, B–C moved so its middle is on the median.
 */
function pitchforkLines({ ann, px: [a, b, c] }: Resolved): {
  origin: Px
  median: Segment
  tines: [Segment, Segment]
} {
  const m = mid(b!, c!)
  const fork = ann.style.pitchfork
  const origin =
    fork === 'schiff'
      ? { x: a!.x, y: (a!.y + b!.y) / 2 }
      : fork === 'modifiedSchiff' || fork === 'inside'
        ? mid(a!, b!)
        : a!
  const target = fork === 'inside' ? c! : m
  const dir = sub(target, origin)
  const shift = sub(target, m)
  const tine = (p: Px): Segment => {
    const s = add(p, shift)
    return extendLine(s, add(s, dir), 'end')
  }
  return {
    origin,
    median: extendLine(origin, target, 'end'),
    tines: [tine(b!), tine(c!)],
  }
}

const trendline = {
  points: 2,
  handles: [
    [0, 0],
    [1, 1],
  ],
  draw(ctx, r, env) {
    const {
      px: [a, b],
      style,
    } = r
    drawLine(ctx, a!, b!, style)
    if (r.ann.style.showStats) {
      drawLineStats(ctx, r, env, [priceChange(r, env), timeChange(r, env)])
    }
  },
  hit: ({ px: [a, b], style }, p) => hitLine(a!, b!, style, p),
  caption: ({ ann, px: [a, b], style }) =>
    ann.style.showStats ? undefined : midCaption(a!, b!, style),
} satisfies ToolSpec

export const LINE_TOOLS = {
  trendline,

  trendAngle: {
    points: trendline.points,
    handles: trendline.handles,
    hit: trendline.hit,
    draw(ctx, r, env) {
      const {
        px: [a, b],
        style,
      } = r
      drawLine(ctx, a!, b!, style)
      const [left, right] = a!.x <= b!.x ? [a!, b!] : [b!, a!]
      const dx = right.x - left.x
      const dy = right.y - left.y
      const angle = Math.atan2(dy, dx)
      const radius = Math.min(24, Math.hypot(dx, dy) / 2)
      if (radius >= 8 && Math.abs(angle) > 0.02) {
        stroke(ctx, { ...style, lineStyle: 'solid', lineWidth: 1 })
        line(ctx, left, { x: left.x + radius + 5, y: left.y })
        ctx.beginPath()
        ctx.arc(left.x, left.y, radius, 0, angle, angle < 0)
        ctx.stroke()
      }
      const degrees = Math.round((-angle * 1800) / Math.PI) / 10
      drawLineStats(ctx, r, env, [`${degrees}°`])
    },
  },

  hline: {
    points: 1,
    handles: [[0, 0]],
    badge: true,
    draw: (ctx, { px: [a], style }, { pane, dpr }) =>
      hLine(ctx, a!.y, pane.left, pane.left + pane.width, style, dpr),
    hit: ({ px: [a] }, p) => Math.abs(p.y - a!.y) <= HIT_SLOP,
    caption: ({ px: [a], style }, { pane }) => rightCaption(a!.y, style, pane),
  },

  hray: {
    points: 1,
    handles: [[0, 0]],
    badge: true,
    draw: (ctx, { px: [a], style }, { pane, dpr }) =>
      hLine(ctx, a!.y, a!.x, pane.left + pane.width, style, dpr),
    hit: ({ px: [a] }, p) =>
      p.x >= a!.x - HIT_SLOP && Math.abs(p.y - a!.y) <= HIT_SLOP,
    caption: ({ px: [a], style }, { pane }) => rightCaption(a!.y, style, pane),
  },

  vline: {
    points: 1,
    handles: [[0, 0]],
    draw: (ctx, { px: [a], style }, { pane, dpr }) =>
      vLine(ctx, a!.x, pane, style, dpr),
    hit: ({ px: [a] }, p) => Math.abs(p.x - a!.x) <= HIT_SLOP,
    // At the bottom, clear of the legend in the top-left.
    caption: ({ px: [a], style }, { pane }) => ({
      x: a!.x + style.lineWidth + 3,
      y: pane.top + pane.height - 4,
      align: 'left',
      baseline: 'bottom',
    }),
  },

  crossline: {
    points: 1,
    handles: [[0, 0]],
    badge: true,
    draw(ctx, { px: [a], style }, { pane, dpr }) {
      hLine(ctx, a!.y, pane.left, pane.left + pane.width, style, dpr)
      vLine(ctx, a!.x, pane, style, dpr)
    },
    hit: ({ px: [a] }, p) =>
      Math.abs(p.y - a!.y) <= HIT_SLOP || Math.abs(p.x - a!.x) <= HIT_SLOP,
    caption: ({ px: [a], style }) => ({
      x: a!.x + style.lineWidth + 4,
      y: a!.y - style.lineWidth - 3,
      align: 'left',
      baseline: 'bottom',
    }),
  },

  channel: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r) {
      const { style } = r
      const { base, parallel, median } = channelLines(r)
      drawBand(ctx, style, base, parallel)
      stroke(ctx, { ...style, lineStyle: 'dashed' })
      const [m0, m1] = extendLine(median[0], median[1], style.extend)
      line(ctx, m0, m1)
    },
    hit(r, p) {
      const { base, parallel } = channelLines(r)
      return hitBand(r.style, base, parallel, p)
    },
    caption: r => {
      const { base, parallel } = channelLines(r)
      return bandCaption(r.style, base, parallel)
    },
  },

  flatTopBottom: {
    points: 3,
    // The flat border's ends: its price, at the sloped border's times.
    handles: [
      [0, 0],
      [1, 1],
      [0, 2],
      [1, 2],
    ],
    draw(ctx, r, { previewPoints }) {
      const [sloped, flat] = flatLines(r)
      if (previewPoints === 2) {
        stroke(ctx, r.style)
        line(ctx, ...sloped)
      } else drawBand(ctx, r.style, sloped, flat)
    },
    hit: (r, p) => hitBand(r.style, ...flatLines(r), p),
    caption: r => bandCaption(r.style, ...flatLines(r)),
  },

  disjointChannel: {
    points: 4,
    clicks: 3,
    derive: ([a, b, c]) => [add(c!, sub(b!, a!))],
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ],
    draw(ctx, r, { previewPoints }) {
      const [first, second] = disjointLines(r)
      if (previewPoints === 2) {
        stroke(ctx, r.style)
        line(ctx, ...first)
      } else drawBand(ctx, r.style, first, second)
    },
    hit: (r, p) => hitBand(r.style, ...disjointLines(r), p),
    caption: r => bandCaption(r.style, ...disjointLines(r)),
  },

  pitchfork: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r) {
      const { style } = r
      const {
        origin,
        median,
        tines: [upper, lower],
      } = pitchforkLines(r)
      fillPolygon(ctx, style, [upper[0], upper[1], lower[1], lower[0]], 0.6)
      stroke(ctx, style)
      line(ctx, upper[0], lower[0])
      line(ctx, ...upper)
      line(ctx, ...lower)
      stroke(ctx, { ...style, lineStyle: 'dashed' })
      line(ctx, ...median)
      if (origin !== r.px[0]) line(ctx, r.px[0]!, origin)
    },
    hit(r, p) {
      const { median, tines } = pitchforkLines(r)
      return [[tines[0][0], tines[1][0]] as const, median, ...tines].some(
        ([a, b]) => distToSegment(p, a, b) <= HIT_SLOP,
      )
    },
    caption: ({ px: [a], style }) => ({
      x: a!.x,
      y: a!.y + style.lineWidth + 4,
      align: 'center',
      baseline: 'top',
    }),
  },

  regression: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    // On the fitted line, at the first and last bar it covers.
    handleAt: (r, i) => {
      const fit = r.fit
      if (!fit) return r.px[i]!
      const first = r.px[0]!.x <= r.px[1]!.x
      return (i === 0) === first ? fit.a : fit.b
    },
    draw(ctx, r) {
      const { style, fit } = r
      if (!fit) {
        stroke(ctx, { ...style, lineStyle: 'dashed' })
        line(ctx, r.px[0]!, r.px[1]!)
        return
      }
      const up = { x: 0, y: -fit.band }
      const down = { x: 0, y: fit.band }
      const top = [add(fit.a, up), add(fit.b, up)] as const
      const bottom = [add(fit.a, down), add(fit.b, down)] as const
      fillPolygon(ctx, style, [top[0], top[1], bottom[1], bottom[0]], 0.6)
      stroke(ctx, style)
      line(ctx, top[0], top[1])
      line(ctx, bottom[0], bottom[1])
      stroke(ctx, { ...style, lineStyle: 'dashed' })
      line(ctx, fit.a, fit.b)
    },
    hit({ px: [a, b], fit }, p) {
      if (!fit) return distToSegment(p, a!, b!) <= HIT_SLOP
      const up = { x: 0, y: -fit.band }
      const down = { x: 0, y: fit.band }
      return (
        distToSegment(p, fit.a, fit.b) <= HIT_SLOP ||
        inPolygon(p, [
          add(fit.a, up),
          add(fit.b, up),
          add(fit.b, down),
          add(fit.a, down),
        ])
      )
    },
    caption: r => {
      const fit = r.fit
      if (!fit) return midCaption(r.px[0]!, r.px[1]!, r.style)
      const off = { x: 0, y: -fit.band }
      return midCaption(add(fit.a, off), add(fit.b, off), r.style)
    },
  },
} satisfies Record<string, ToolSpec>
