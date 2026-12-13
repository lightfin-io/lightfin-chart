import type { PlotRect } from '../chart/chart'
import type { DrawEnv, LabelAnchor, Resolved, ToolSpec } from './draw'
import { HIT_SLOP, fillText, line, stroke } from './draw'
import {
  ARC_LEVELS,
  CIRCLE_LEVELS,
  PITCHFAN_LEVELS,
  isHidden,
  levelColor,
  trend,
} from './fib'
import { distanceToRay } from './gann'
import type { Px } from './geometry'
import { add, distToSegment, extendLine, mid, scale, sub } from './geometry'

const TAU = Math.PI * 2
const dist = (a: Px, b: Px) => Math.hypot(b.x - a.x, b.y - a.y)
const angle = (a: Px, b: Px) => Math.atan2(b.y - a.y, b.x - a.x)
const mod = (x: number, m: number) => ((x % m) + m) % m

/**
 * Concentric arcs around `center` at levels of `radius`, each swept from
 * `from` by `sweep` (canvas radians: clockwise on screen).
 */
interface Arcs {
  center: Px
  radius: number
  levels: readonly number[]
  from: number
  sweep: number
  label(radius: number): LabelAnchor
}

/** The nearest and farthest distances from `c` to a point of the pane. */
function reach(c: Px, pane: PlotRect): [near: number, far: number] {
  const right = pane.left + pane.width
  const bottom = pane.top + pane.height
  return [
    Math.hypot(
      Math.max(pane.left - c.x, 0, c.x - right),
      Math.max(pane.top - c.y, 0, c.y - bottom),
    ),
    Math.hypot(
      Math.max(c.x - pane.left, right - c.x),
      Math.max(c.y - pane.top, bottom - c.y),
    ),
  ]
}

function arc(
  ctx: CanvasRenderingContext2D,
  { center: c, from, sweep }: Arcs,
  radius: number,
  reverse = false,
): void {
  const to = from + sweep
  if (reverse) ctx.arc(c.x, c.y, radius, to, from, sweep > 0)
  else ctx.arc(c.x, c.y, radius, from, to, sweep < 0)
}

/** Shaded bands between the arcs, then each arc that crosses the pane, labelled. */
function drawArcs(
  ctx: CanvasRenderingContext2D,
  r: Resolved,
  { pane }: DrawEnv,
  arcs: Arcs,
): void {
  const radii = arcs.levels.map(level =>
    isHidden(r, level) ? undefined : arcs.radius * level,
  )
  const [near, far] = reach(arcs.center, pane)
  ctx.save()
  ctx.globalAlpha = 0.08
  let inner: number | undefined
  radii.forEach((outer, i) => {
    if (outer === undefined) return
    if (inner !== undefined && outer >= near && inner <= far) {
      ctx.fillStyle = levelColor(r, i)
      ctx.beginPath()
      arc(ctx, arcs, outer)
      arc(ctx, arcs, inner, true)
      ctx.fill()
    }
    inner = outer
  })
  ctx.restore()
  radii.forEach((radius, i) => {
    if (radius === undefined || radius < near || radius > far) return
    const color = levelColor(r, i)
    stroke(ctx, { ...r.style, color })
    ctx.beginPath()
    arc(ctx, arcs, radius)
    ctx.stroke()
    fillText(ctx, r.style, String(arcs.levels[i]), arcs.label(radius), color)
  })
}

function hitArcs(r: Resolved, p: Px, arcs: Arcs): boolean {
  const { center: c, from, sweep } = arcs
  const d = dist(c, p)
  const t = mod(sweep > 0 ? angle(c, p) - from : from - angle(c, p), TAU)
  return (
    (Math.abs(sweep) >= TAU || t <= Math.abs(sweep)) &&
    arcs.levels.some(
      level =>
        !isHidden(r, level) &&
        Math.abs(d - arcs.radius * level) <= HIT_SLOP + r.style.lineWidth / 2,
    )
  )
}

const above = (x: number, y: number): LabelAnchor => ({
  x,
  y: y - 2,
  align: 'center',
  baseline: 'bottom',
})

/** Circles around the first point; the 1 circle runs through the second. */
const circles = ({ px: [a, b] }: Resolved): Arcs => ({
  center: a!,
  radius: dist(a!, b!),
  levels: CIRCLE_LEVELS,
  from: 0,
  sweep: TAU,
  label: radius => above(a!.x, a!.y - radius),
})

/**
 * Half circles around the first point, on the second point's side of it
 * (above or below), each crossing the line between them at its level.
 */
function speedArcs({ px: [a, b] }: Resolved): Arcs {
  const up = b!.y <= a!.y
  return {
    center: a!,
    radius: dist(a!, b!),
    levels: ARC_LEVELS,
    from: up ? Math.PI : 0,
    sweep: Math.PI,
    label: radius =>
      up
        ? above(a!.x, a!.y - radius)
        : { x: a!.x, y: a!.y + radius + 2, align: 'center', baseline: 'top' },
  }
}

/** Arcs between the rays from the first point through the others; the 1 arc runs through the second. */
function wedge({ px: [a, b, c] }: Resolved): Arcs {
  const from = angle(a!, b!)
  const radius = dist(a!, b!)
  const u = radius ? scale(sub(b!, a!), 1 / radius) : { x: 1, y: 0 }
  return {
    center: a!,
    radius,
    levels: ARC_LEVELS,
    from,
    sweep: mod(angle(a!, c!) - from + Math.PI, TAU) - Math.PI,
    label: radius => ({
      x: a!.x + u.x * radius,
      y: a!.y + u.y * radius - 2,
      align: u.x >= 0 ? 'left' : 'right',
      baseline: 'bottom',
    }),
  }
}

/** The wedge's sides, from its tip out to the 1 arc. */
function wedgeSides({ px: [a, b, c] }: Resolved): [Px, Px] {
  const radius = dist(a!, b!)
  const d = dist(a!, c!)
  return [b!, d ? add(a!, scale(sub(c!, a!), radius / d)) : a!]
}

/**
 * A pitchfan's rays: from the first point through the middle of the other
 * two, and through each level of the way from there to either one.
 */
function pitchfan({ px: [a, b, c] }: Resolved) {
  const m = mid(b!, c!)
  const sides = [b!, c!].map(end =>
    PITCHFAN_LEVELS.map(level => add(m, scale(sub(end, m), level))),
  )
  return { origin: a!, m, sides }
}

// A golden spiral grows by φ every quarter turn.
const GROWTH = Math.log((1 + Math.sqrt(5)) / 2) / (Math.PI / 2)
const COS_PITCH = 1 / Math.hypot(1, GROWTH)
// Sampling: about this many CSS px per segment, and no more segments than this.
const SPIRAL_STEP = 3
const SPIRAL_SAMPLES = 5000

/**
 * A golden spiral around the first point through the second, winding
 * counterclockwise as it grows: at `t` radians past the second point its
 * radius has grown by e^(GROWTH·t).
 */
function spiral({ px: [a, b] }: Resolved) {
  const radius = dist(a!, b!)
  const start = angle(a!, b!)
  return {
    radius,
    at(t: number): Px {
      const r = radius * Math.exp(GROWTH * t)
      return {
        x: a!.x + r * Math.cos(start - t),
        y: a!.y + r * Math.sin(start - t),
      }
    },
    /** How far `p` is, along its radius, from the nearest turn. */
    nearest(p: Px): number {
      const rp = dist(a!, p)
      const t0 = mod(start - angle(a!, p), TAU)
      const turns = (Math.log(rp / radius) / GROWTH - t0) / TAU
      return Math.min(
        ...[Math.floor(turns), Math.ceil(turns)].map(n =>
          Math.abs(rp - radius * Math.exp(GROWTH * (t0 + n * TAU))),
        ),
      )
    },
  }
}

export const FIB_CURVE_TOOLS = {
  fibCircles: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, env) {
      trend(ctx, r, r.px)
      drawArcs(ctx, r, env, circles(r))
    },
    hit: (r, p) =>
      distToSegment(p, r.px[0]!, r.px[1]!) <= HIT_SLOP ||
      hitArcs(r, p, circles(r)),
    caption: ({ px: [, b] }) => above(b!.x, b!.y - 2),
  },

  fibSpeedArcs: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, env) {
      trend(ctx, r, r.px)
      drawArcs(ctx, r, env, speedArcs(r))
    },
    hit: (r, p) =>
      distToSegment(p, r.px[0]!, r.px[1]!) <= HIT_SLOP ||
      hitArcs(r, p, speedArcs(r)),
    caption: ({ px: [, b] }) => above(b!.x, b!.y - 2),
  },

  fibWedge: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r, env) {
      const [a] = r.px
      drawArcs(ctx, r, env, wedge(r))
      stroke(ctx, r.style)
      for (const side of wedgeSides(r)) line(ctx, a!, side)
    },
    hit: (r, p) =>
      wedgeSides(r).some(
        side => distToSegment(p, r.px[0]!, side) <= HIT_SLOP,
      ) || hitArcs(r, p, wedge(r)),
    caption: ({ px: [a] }) => above(a!.x, a!.y - 2),
  },

  pitchfan: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r, { previewPoints }) {
      if (previewPoints === 2) {
        trend(ctx, r, r.px.slice(0, 2))
        return
      }
      const { origin: a, m, sides } = pitchfan(r)
      const far = (p: Px) => extendLine(a, p, 'end')[1]
      ctx.save()
      ctx.globalAlpha = 0.08
      for (const side of sides) {
        let previous = far(m)
        side.forEach((p, i) => {
          if (isHidden(r, PITCHFAN_LEVELS[i]!)) return
          const next = far(p)
          ctx.fillStyle = levelColor(r, i)
          ctx.beginPath()
          for (const q of [a, previous, next]) ctx.lineTo(q.x, q.y)
          ctx.fill()
          previous = next
        })
      }
      ctx.restore()
      for (const side of sides) {
        side.forEach((p, i) => {
          const level = PITCHFAN_LEVELS[i]!
          if (isHidden(r, level)) return
          const color = levelColor(r, i)
          stroke(ctx, { ...r.style, color })
          line(ctx, a, far(p))
          fillText(
            ctx,
            r.style,
            String(level),
            { x: p.x + 4, y: p.y, align: 'left', baseline: 'middle' },
            color,
          )
        })
      }
      stroke(ctx, r.style)
      line(ctx, a, far(m))
      line(ctx, r.px[1]!, r.px[2]!)
    },
    hit(r, p) {
      const { origin: a, m, sides } = pitchfan(r)
      const slop = HIT_SLOP + r.style.lineWidth / 2
      return (
        distToSegment(p, r.px[1]!, r.px[2]!) <= slop ||
        distanceToRay(p, a, sub(m, a)) <= slop ||
        sides.some(side =>
          side.some(
            (q, i) =>
              !isHidden(r, PITCHFAN_LEVELS[i]!) &&
              distanceToRay(p, a, sub(q, a)) <= slop,
          ),
        )
      )
    },
    caption: ({ px: [a], style }) => ({
      x: a!.x,
      y: a!.y + style.lineWidth + 4,
      align: 'center',
      baseline: 'top',
    }),
  },

  fibSpiral: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, { pane }) {
      const [a] = r.px
      trend(ctx, r, r.px)
      const s = spiral(r)
      if (!s.radius) return
      // Only the turns that can reach the pane, sampled by pixel length.
      const [near, far] = reach(a!, pane)
      const tMax = Math.log(Math.max(far, s.radius) / s.radius) / GROWTH
      let t = Math.log(Math.max(near, 0.5) / s.radius) / GROWTH
      stroke(ctx, r.style)
      ctx.beginPath()
      for (let n = 0; n < SPIRAL_SAMPLES; n++) {
        const p = s.at(t)
        ctx.lineTo(p.x, p.y)
        if (t >= tMax) break
        const radius = s.radius * Math.exp(GROWTH * t)
        t = Math.min(tMax, t + Math.min(0.25, SPIRAL_STEP / radius))
      }
      ctx.stroke()
    },
    hit(r, p) {
      const [a, b] = r.px
      const slop = HIT_SLOP + r.style.lineWidth / 2
      if (distToSegment(p, a!, b!) <= slop) return true
      const s = spiral(r)
      return !!s.radius && s.nearest(p) * COS_PITCH <= slop
    },
    caption: ({ px: [, b] }) => above(b!.x, b!.y - 2),
  },
} satisfies Record<string, ToolSpec>
