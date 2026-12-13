import type { Resolved, ResolvedStyle, ToolSpec } from './draw'
import { HIT_SLOP, stroke } from './draw'
import type { Px } from './geometry'
import { crisp, distToPolyline, distToSegment } from './geometry'

/**
 * Vertical lines every `step` px (the anchors' bar spacing) from the earlier
 * anchor toward the right. A step under one pixel is drawn a pixel apart, so
 * a zoomed-out chart stays one line per pixel. A zero step is a single line.
 */
function cycle(a: Px, b: Px): { start: number; stride: number } {
  const start = Math.min(a.x, b.x)
  const step = Math.abs(b.x - a.x)
  return { start, stride: step < 1e-6 ? 0 : Math.max(step, 1) }
}

/** Line positions from `start` through `[left, right]`, going right only. */
function lineXs(
  start: number,
  stride: number,
  left: number,
  right: number,
): number[] {
  if (right < left) return []
  if (stride === 0) return start >= left && start <= right ? [start] : []
  const first = Math.max(0, Math.ceil((left - start) / stride - 1e-6))
  const last = Math.floor((right - start) / stride + 1e-6)
  const xs: number[] = []
  for (let n = first; n <= last; n++) xs.push(start + n * stride)
  return xs
}

function nearLine(
  x: number,
  start: number,
  stride: number,
  slop: number,
): boolean {
  if (stride === 0) return Math.abs(x - start) <= slop
  if (x < start - slop) return false
  const n = Math.round((x - start) / stride)
  return n >= 0 && Math.abs(x - (start + n * stride)) <= slop
}

/** Even intervals are filled: 0 between the anchors, then every other one. */
function inFilledBand(x: number, start: number, stride: number): boolean {
  if (stride === 0 || x < start) return false
  return Math.floor((x - start) / stride) % 2 === 0
}

function vLines(
  ctx: CanvasRenderingContext2D,
  xs: readonly number[],
  top: number,
  bottom: number,
  style: ResolvedStyle,
  dpr: number,
): void {
  if (!xs.length) return
  stroke(ctx, style)
  ctx.beginPath()
  for (const x of xs) {
    const cx = crisp(x, style.lineWidth, dpr)
    ctx.moveTo(cx, top)
    ctx.lineTo(cx, bottom)
  }
  ctx.stroke()
}

const twoPoints = {
  points: 2,
  handles: [
    [0, 0],
    [1, 1],
  ],
} as const satisfies Pick<ToolSpec, 'points' | 'handles'>

const between = ({ px: [a, b] }: Resolved) => ({
  x: (a!.x + b!.x) / 2,
  y: Math.min(a!.y, b!.y) - 4,
  align: 'center' as const,
  baseline: 'bottom' as const,
})

/**
 * Half a cycle runs from one anchor to the other, so each sits on an
 * extremum. `y` at `x` (CSS px; x is bar index, so the period is in bars).
 */
function sineY(a: Px, b: Px, x: number): number {
  const dx = b.x - a.x
  if (Math.abs(dx) < 1e-6) return a.y
  const turns = (x - a.x) / dx
  return a.y + ((b.y - a.y) * (1 - Math.cos(Math.PI * turns))) / 2
}

/** One sample per pixel from `from` to `to`, and no further left than the anchors. */
function sineSamples(a: Px, b: Px, from: number, to: number): Px[] {
  const start = Math.min(a.x, b.x)
  const x0 = Math.max(from, start)
  if (!(to > x0) || Math.abs(b.x - a.x) < 1e-6) return []
  const n = Math.max(1, Math.ceil(to - x0))
  const pts: Px[] = []
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((to - x0) * i) / n
    pts.push({ x, y: sineY(a, b, x) })
  }
  return pts
}

export const CYCLE_TOOLS = {
  cyclicLines: {
    ...twoPoints,
    draw(ctx, r, { pane, dpr }) {
      const [a, b] = r.px
      const { start, stride } = cycle(a!, b!)
      const right = pane.left + pane.width
      vLines(
        ctx,
        lineXs(start, stride, pane.left, right),
        pane.top,
        pane.top + pane.height,
        r.style,
        dpr,
      )
    },
    hit(r, p) {
      const [a, b] = r.px
      const { start, stride } = cycle(a!, b!)
      return nearLine(p.x, start, stride, HIT_SLOP + r.style.lineWidth / 2)
    },
    caption: between,
  },

  timeCycles: {
    ...twoPoints,
    draw(ctx, r, { pane, dpr }) {
      const [a, b] = r.px
      const { style } = r
      const { start, stride } = cycle(a!, b!)
      const right = pane.left + pane.width
      const top = pane.top
      const bottom = pane.top + pane.height
      if (style.fill && stride > 0) {
        const first = Math.max(0, Math.floor((pane.left - start) / stride))
        const last = Math.floor((right - start) / stride)
        ctx.save()
        ctx.globalAlpha = style.fillAlpha
        ctx.fillStyle = style.fill
        ctx.beginPath()
        for (let n = first; n <= last; n++) {
          if (n % 2 !== 0) continue
          const x0 = Math.max(pane.left, start + n * stride)
          const x1 = Math.min(right, start + (n + 1) * stride)
          if (x1 > x0) ctx.rect(x0, top, x1 - x0, bottom - top)
        }
        ctx.fill()
        ctx.restore()
      }
      vLines(
        ctx,
        lineXs(start, stride, pane.left, right),
        top,
        bottom,
        style,
        dpr,
      )
    },
    hit(r, p) {
      const [a, b] = r.px
      const { start, stride } = cycle(a!, b!)
      const slop = HIT_SLOP + r.style.lineWidth / 2
      return (
        nearLine(p.x, start, stride, slop) || inFilledBand(p.x, start, stride)
      )
    },
    caption: between,
  },

  sineLine: {
    ...twoPoints,
    draw(ctx, r, { pane }) {
      const [a, b] = r.px
      const right = pane.left + pane.width
      const pts = sineSamples(a!, b!, pane.left, right)
      if (pts.length < 2) return
      ctx.save()
      ctx.beginPath()
      ctx.rect(pane.left, pane.top, pane.width, pane.height)
      ctx.clip()
      stroke(ctx, r.style)
      ctx.beginPath()
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      ctx.stroke()
      ctx.restore()
    },
    hit(r, p) {
      const [a, b] = r.px
      const slop = HIT_SLOP + r.style.lineWidth / 2
      if (Math.abs(b!.x - a!.x) < 1e-6) return distToSegment(p, a!, b!) <= slop
      const start = Math.min(a!.x, b!.x)
      if (p.x < start - slop) return false
      return distToPolyline(p, sineSamples(a!, b!, p.x - 16, p.x + 16)) <= slop
    },
    caption: between,
  },
} satisfies Record<string, ToolSpec>
