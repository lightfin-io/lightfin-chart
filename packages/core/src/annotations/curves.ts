import type { ResolvedStyle, ToolSpec } from './draw'
import { HIT_SLOP, aboveTop, arrowHead, fillPath, stroke } from './draw'
import type { Px } from './geometry'
import { FAR, distToPolyline, distToSegment, hasEnd, mid } from './geometry'

const TAU = Math.PI * 2
// Samples per quadratic piece for hit-testing.
const SAMPLES = 24

const dist = (a: Px, b: Px) => Math.hypot(b.x - a.x, b.y - a.y)
const angle = (a: Px, b: Px) => Math.atan2(b.y - a.y, b.x - a.x)
const mod = (x: number, m: number) => ((x % m) + m) % m
/** An angle in [-π, π]. */
const wrap = (a: number) => a - TAU * Math.round(a / TAU)
const cross = (o: Px, a: Px, b: Px) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

const THREE = [
  [0, 0],
  [1, 1],
  [2, 2],
] as const

/** The circle through three points, or null when they're (nearly) in line. */
function circleThrough(a: Px, b: Px, c: Px): (Px & { r: number }) | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
  if (Math.abs(d) < 1e-9) return null
  const a2 = a.x * a.x + a.y * a.y
  const b2 = b.x * b.x + b.y * b.y
  const c2 = c.x * c.x + c.y * c.y
  const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d
  const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d
  const r = Math.hypot(a.x - x, a.y - y)
  return r > FAR ? null : { x, y, r }
}

/**
 * The control point of a quadratic Bézier from `a` to `b` that passes
 * through `m` halfway along, so a handle on `m` sits on the curve.
 */
const control = (a: Px, b: Px, m: Px): Px => ({
  x: 2 * m.x - (a.x + b.x) / 2,
  y: 2 * m.y - (a.y + b.y) / 2,
})

function quad(a: Px, c: Px, b: Px, out: Px[] = []): Px[] {
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES
    const u = 1 - t
    out.push({
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    })
  }
  return out
}

/** While the second point is placed, the third follows it: draw straight. */
const through = (a: Px, b: Px, m: Px, previewPoints?: number) =>
  previewPoints === 2 ? mid(a, b) : m

/** An S from `a` to `b`: two quadratics meeting at the middle, the first through `m`. */
function sCurve(a: Px, b: Px, m: Px): [Px, Px, Px, Px, Px] {
  const h = mid(a, b)
  const c1 = control(a, h, m)
  return [a, c1, h, { x: 2 * h.x - c1.x, y: 2 * h.y - c1.y }, b]
}

/** Stroke a path of quadratics `[start, control, end, control, end, …]`, with arrowheads. */
function drawQuads(
  ctx: CanvasRenderingContext2D,
  pts: readonly Px[],
  style: ResolvedStyle,
): void {
  stroke(ctx, style)
  ctx.beginPath()
  ctx.moveTo(pts[0]!.x, pts[0]!.y)
  for (let i = 1; i < pts.length; i += 2) {
    ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.y, pts[i + 1]!.x, pts[i + 1]!.y)
  }
  ctx.stroke()
  const n = pts.length
  if (hasEnd(style.arrow, 'start')) arrowHead(ctx, pts[1]!, pts[0]!, style)
  if (hasEnd(style.arrow, 'end'))
    arrowHead(ctx, pts[n - 2]!, pts[n - 1]!, style)
}

function hitQuads(pts: readonly Px[], style: ResolvedStyle, p: Px): boolean {
  const samples: Px[] = []
  for (let i = 1; i < pts.length; i += 2)
    quad(pts[i - 1]!, pts[i]!, pts[i + 1]!, samples)
  return distToPolyline(p, samples) <= HIT_SLOP + style.lineWidth / 2
}

/** A sector's radius, start angle, and signed sweep (the shorter way round). */
function sector([c, b, d]: readonly Px[]) {
  const from = angle(c!, b!)
  return { r: dist(c!, b!), from, sweep: wrap(angle(c!, d!) - from) }
}

/**
 * An arc's circle and the angles from its first point to its second, the way
 * round that passes its third; null when the three are in line.
 */
function arc([a, b, m]: readonly Px[]) {
  const o = circleThrough(a!, b!, m!)
  if (!o) return null
  const from = angle(o, a!)
  const to = angle(o, b!)
  const ccw = mod(angle(o, m!) - from, TAU) > mod(to - from, TAU)
  return { o, from, to, ccw }
}

export const CURVE_TOOLS = {
  circle: {
    points: 2,
    handles: THREE.slice(0, 2),
    draw(ctx, { px: [a, b], style }) {
      ctx.beginPath()
      ctx.arc(a!.x, a!.y, dist(a!, b!), 0, TAU)
      fillPath(ctx, style)
      stroke(ctx, style)
      ctx.stroke()
    },
    hit: ({ px: [a, b] }, p) => dist(a!, p) <= dist(a!, b!) + HIT_SLOP,
    caption: ({ px: [a, b] }) => ({
      x: a!.x,
      y: a!.y - dist(a!, b!) - 3,
      align: 'center',
      baseline: 'bottom',
    }),
  },

  arc: {
    points: 3,
    handles: THREE,
    draw(ctx, { px, style }) {
      const g = arc(px)
      ctx.beginPath()
      if (g) ctx.arc(g.o.x, g.o.y, g.o.r, g.from, g.to, g.ccw)
      else {
        ctx.moveTo(px[0]!.x, px[0]!.y)
        ctx.lineTo(px[1]!.x, px[1]!.y)
      }
      // Filling closes the arc with its chord; the stroke stays on the arc.
      fillPath(ctx, style)
      stroke(ctx, style)
      ctx.stroke()
    },
    hit({ px: [a, b, m] }, p) {
      const o = circleThrough(a!, b!, m!)
      if (!o) return distToSegment(p, a!, b!) <= HIT_SLOP
      // Inside the circle, on the arc's side of the chord.
      const side = Math.sign(cross(a!, b!, m!))
      return (
        dist(o, p) <= o.r + HIT_SLOP &&
        (side * cross(a!, b!, p)) / (dist(a!, b!) || 1) >= -HIT_SLOP
      )
    },
    caption: ({ px }) => aboveTop(px),
  },

  curve: {
    points: 3,
    handles: THREE,
    draw(ctx, { px: [a, b, m], style }, { previewPoints }) {
      const c = control(a!, b!, through(a!, b!, m!, previewPoints))
      drawQuads(ctx, [a!, c, b!], style)
    },
    hit: ({ px: [a, b, m], style }, p) =>
      hitQuads([a!, control(a!, b!, m!), b!], style, p),
    caption: ({ px }) => aboveTop(px),
  },

  doubleCurve: {
    points: 3,
    handles: THREE,
    draw(ctx, { px: [a, b, m], style }, { previewPoints }) {
      const h = mid(a!, b!)
      drawQuads(ctx, sCurve(a!, b!, through(a!, h, m!, previewPoints)), style)
    },
    hit: ({ px: [a, b, m], style }, p) =>
      hitQuads(sCurve(a!, b!, m!), style, p),
    caption: ({ px }) => aboveTop(px),
  },

  sector: {
    points: 3,
    handles: THREE,
    handleAt(r, i) {
      const c = r.px[0]!
      if (i < 2) return r.px[i]!
      const { r: radius, from, sweep } = sector(r.px)
      const a = from + sweep
      return { x: c.x + radius * Math.cos(a), y: c.y + radius * Math.sin(a) }
    },
    draw(ctx, { px, style }) {
      const c = px[0]!
      const { r, from, sweep } = sector(px)
      ctx.beginPath()
      ctx.moveTo(c.x, c.y)
      ctx.arc(c.x, c.y, r, from, from + sweep, sweep < 0)
      ctx.closePath()
      fillPath(ctx, style)
      stroke(ctx, style)
      ctx.stroke()
    },
    hit({ px }, p) {
      const c = px[0]!
      const { r, from, sweep } = sector(px)
      const d = dist(c, p)
      if (d > r + HIT_SLOP) return false
      if (d <= HIT_SLOP) return true
      const at = wrap(angle(c, p) - from)
      const slop = HIT_SLOP / d
      return sweep >= 0
        ? at >= -slop && at <= sweep + slop
        : at <= slop && at >= sweep - slop
    },
    caption: ({ px }) => aboveTop(px.slice(0, 2)),
  },
} satisfies Record<string, ToolSpec>
