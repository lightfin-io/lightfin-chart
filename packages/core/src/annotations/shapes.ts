import type { ToolSpec } from './draw'
import {
  HIT_SLOP,
  aboveTop,
  arrowHead,
  fillPath,
  fillPolygon,
  stroke,
} from './draw'
import type { Px } from './geometry'
import {
  add,
  crisp,
  distToPolyline,
  distToSegment,
  hasEnd,
  inBox,
  inEllipse,
  inPolygon,
  mid,
} from './geometry'
import type { AnnotationPoint } from './types'

// Most vertices a polyline takes, so its preview and hit-testing stay cheap.
const MAX_VERTICES = 100

// An arrow marker's head: at most this long (CSS px), or this share of the arrow.
const ARROW_HEAD = 22
const ARROW_HEAD_SHARE = 0.45

/**
 * A rotated rectangle's corners: side 1–2, then the parallel side as far
 * from it as point 3.
 */
function rotatedCorners([a, b, c]: readonly Px[]): Px[] {
  const dx = b!.x - a!.x
  const dy = b!.y - a!.y
  const len2 = dx * dx + dy * dy
  const k = len2 ? ((c!.x - a!.x) * -dy + (c!.y - a!.y) * dx) / len2 : 0
  const o = { x: -dy * k, y: dx * k }
  return [a!, b!, add(b!, o), add(a!, o)]
}

/** A block arrow from tail `a` to tip `b`, as a polygon. */
function arrowOutline(a: Px, b: Px): Px[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  if (!len) return []
  const ux = (b.x - a.x) / len
  const uy = (b.y - a.y) / len
  const head = Math.min(len * ARROW_HEAD_SHARE, ARROW_HEAD)
  const half = head * 0.7
  const shaft = half * 0.4
  const neck = { x: b.x - ux * head, y: b.y - uy * head }
  const side = (p: Px, k: number) => ({ x: p.x - uy * k, y: p.y + ux * k })
  return [
    side(a, shaft),
    side(neck, shaft),
    side(neck, half),
    b,
    side(neck, -half),
    side(neck, -shaft),
    side(a, -shaft),
  ]
}

/** Whether an outline ends where it starts: closed, its last point a copy of its first. */
export function isClosed(points: readonly AnnotationPoint[]): boolean {
  const a = points[0]
  const b = points[points.length - 1]
  return points.length > 3 && a!.time === b!.time && a!.price === b!.price
}

/** Top-left inside a box between two corners. */
const boxCaption: ToolSpec['caption'] = ({ px: [a, b] }) => ({
  x: Math.min(a!.x, b!.x) + 4,
  y: Math.min(a!.y, b!.y) + 4,
  align: 'left',
  baseline: 'top',
})

const CORNERS = [
  [0, 0],
  [1, 1],
  [0, 1],
  [1, 0],
] as const

export const SHAPE_TOOLS = {
  rectangle: {
    points: 2,
    handles: CORNERS,
    draw(ctx, { px: [a, b], style }, { dpr }) {
      const w = style.lineWidth
      const x0 = crisp(Math.min(a!.x, b!.x), w, dpr)
      const x1 = crisp(Math.max(a!.x, b!.x), w, dpr)
      const y0 = crisp(Math.min(a!.y, b!.y), w, dpr)
      const y1 = crisp(Math.max(a!.y, b!.y), w, dpr)
      fillPolygon(ctx, style, [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ])
      stroke(ctx, style)
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
    },
    hit: ({ px: [a, b] }, p) => inBox(p, a!, b!, HIT_SLOP),
    caption: boxCaption,
  },

  ellipse: {
    points: 2,
    handles: CORNERS,
    draw(ctx, { px: [a, b], style }) {
      const rx = Math.abs(b!.x - a!.x) / 2
      const ry = Math.abs(b!.y - a!.y) / 2
      ctx.beginPath()
      ctx.ellipse(
        (a!.x + b!.x) / 2,
        (a!.y + b!.y) / 2,
        rx,
        ry,
        0,
        0,
        Math.PI * 2,
      )
      fillPath(ctx, style)
      stroke(ctx, style)
      ctx.stroke()
    },
    hit: ({ px: [a, b] }, p) => inEllipse(p, a!, b!, HIT_SLOP),
    caption: ({ px: [a, b] }) => ({
      x: (a!.x + b!.x) / 2,
      y: Math.min(a!.y, b!.y) - 3,
      align: 'center',
      baseline: 'bottom',
    }),
  },

  triangle: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, { px, style }) {
      fillPolygon(ctx, style, px)
      stroke(ctx, style)
      ctx.beginPath()
      px.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      ctx.closePath()
      ctx.stroke()
    },
    hit: ({ px }, p) =>
      inPolygon(p, px) ||
      px.some((a, i) => distToSegment(p, a, px[(i + 1) % 3]!) <= HIT_SLOP),
    caption: ({ px }) => ({
      x: px.reduce((s, p) => s + p.x, 0) / 3,
      y: Math.min(...px.map(p => p.y)) - 3,
      align: 'center',
      baseline: 'bottom',
    }),
  },

  brush: {
    points: 2,
    freehand: true,
    handles: [],
    draw(ctx, { px, style }) {
      ctx.save()
      stroke(ctx, style)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(px[0]!.x, px[0]!.y)
      // Through the midpoints, each sample a control point: smooth, no corners.
      for (let i = 1; i < px.length - 1; i++) {
        const p = px[i]!
        const q = px[i + 1]!
        ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2)
      }
      const last = px[px.length - 1]!
      ctx.lineTo(last.x, last.y)
      ctx.stroke()
      ctx.restore()
    },
    hit: ({ px, style }, p) =>
      distToPolyline(p, px) <= HIT_SLOP + style.lineWidth / 2,
    caption: ({ px }) => aboveTop(px),
  },

  polyline: {
    points: 2,
    vertices: MAX_VERTICES,
    handles: [],
    draw(ctx, { ann, px, style }) {
      const closed = isClosed(ann.points)
      const pts = closed ? px.slice(0, -1) : px
      if (closed) fillPolygon(ctx, style, pts)
      ctx.save()
      stroke(ctx, style)
      ctx.lineJoin = 'round'
      ctx.beginPath()
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      if (closed) ctx.closePath()
      ctx.stroke()
      ctx.restore()
      if (closed) return
      const n = px.length
      if (hasEnd(style.arrow, 'start')) arrowHead(ctx, px[1]!, px[0]!, style)
      if (hasEnd(style.arrow, 'end')) {
        arrowHead(ctx, px[n - 2]!, px[n - 1]!, style)
      }
    },
    hit: ({ ann, px, style }, p) =>
      (isClosed(ann.points) && inPolygon(p, px)) ||
      distToPolyline(p, px) <= HIT_SLOP + style.lineWidth / 2,
    caption: ({ px }) => aboveTop(px),
  },

  rotatedRectangle: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    // On the far side's middle; only point 3's distance from side 1–2 counts.
    handleAt(r, i) {
      if (i < 2) return r.px[i]!
      const [, , c, d] = rotatedCorners(r.px)
      return mid(c!, d!)
    },
    draw(ctx, { px, style }) {
      const corners = rotatedCorners(px)
      fillPolygon(ctx, style, corners)
      stroke(ctx, style)
      ctx.beginPath()
      corners.forEach((p, i) =>
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
      )
      ctx.closePath()
      ctx.stroke()
    },
    hit({ px }, p) {
      const c = rotatedCorners(px)
      return (
        inPolygon(p, c) ||
        c.some((a, i) => distToSegment(p, a, c[(i + 1) % 4]!) <= HIT_SLOP)
      )
    },
    caption: ({ px }) => aboveTop(rotatedCorners(px)),
  },

  arrowMarker: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, { px: [a, b], style }) {
      const outline = arrowOutline(a!, b!)
      if (!outline.length) return
      ctx.fillStyle = style.color
      ctx.beginPath()
      outline.forEach((p, i) =>
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
      )
      ctx.closePath()
      ctx.fill()
    },
    hit: ({ px: [a, b] }, p) =>
      inPolygon(p, arrowOutline(a!, b!)) ||
      distToSegment(p, a!, b!) <= HIT_SLOP,
    // Behind the tail, on the far side from the tip.
    caption({ px: [a, b] }) {
      const len = Math.hypot(b!.x - a!.x, b!.y - a!.y) || 1
      const ux = (b!.x - a!.x) / len
      const uy = (b!.y - a!.y) / len
      return {
        x: a!.x - ux * 6,
        y: a!.y - uy * 6,
        align: ux > 0.4 ? 'right' : ux < -0.4 ? 'left' : 'center',
        baseline: uy > 0.4 ? 'bottom' : uy < -0.4 ? 'top' : 'middle',
      }
    },
  },
} satisfies Record<string, ToolSpec>
