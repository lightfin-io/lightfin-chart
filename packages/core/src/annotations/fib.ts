import type { DrawEnv, LabelAnchor, Resolved, ToolSpec } from './draw'
import { HIT_SLOP, fillText, line, stroke } from './draw'
import type { Px } from './geometry'
import {
  FAR,
  add,
  crisp,
  distToPolyline,
  distToSegment,
  distanceToRay,
  exit,
  extendLine,
  mid,
  scale,
  sub,
} from './geometry'
import { channelLines } from './lines'
import type { AnnotationType } from './types'

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const
export const FIB_EXTENSION_LEVELS = [
  0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618,
] as const
const CHANNEL_LEVELS = [
  0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236,
] as const
const TIME_ZONE_LEVELS = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89] as const
const TIME_LEVELS = [
  0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3, 3.618, 4.236,
] as const
// A box's divisions: the speed resistance fan's and the Gann box's.
export const BOX_LEVELS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1] as const
export const ARC_LEVELS = [0.236, 0.382, 0.5, 0.618, 0.786, 1] as const
export const CIRCLE_LEVELS = [...ARC_LEVELS, 1.618, 2.618, 3.618, 4.236]
export const PITCHFAN_LEVELS = [0.25, 0.382, 0.5, 0.618, 0.75, 1] as const

/** The ratios each drawing with levels supports, which `hiddenLevels` picks from. */
export const LEVELS: Partial<Record<AnnotationType, readonly number[]>> = {
  fib: FIB_LEVELS,
  fibExtension: FIB_EXTENSION_LEVELS,
  fibChannel: CHANNEL_LEVELS,
  fibTimeZone: TIME_ZONE_LEVELS,
  trendFibTime: TIME_LEVELS,
  fibSpeedFan: BOX_LEVELS,
  gannBox: BOX_LEVELS,
  fibCircles: CIRCLE_LEVELS,
  fibSpeedArcs: ARC_LEVELS,
  fibWedge: ARC_LEVELS,
  pitchfan: PITCHFAN_LEVELS,
}

export function fibLevels(type: unknown): readonly number[] | undefined {
  if (typeof type === 'string' && Object.hasOwn(LEVELS, type))
    return LEVELS[type as AnnotationType]
}

const FIB_COLORS = [
  '#787b86',
  '#f23645',
  '#ff9800',
  '#4caf50',
  '#089981',
  '#00bcd4',
  '#787b86',
  '#2962ff',
  '#e91e63',
  '#9c27b0',
  '#673ab7',
]

/** Level `i`'s color: the drawing's own, else the palette's. */
export const levelColor = ({ ann }: Resolved, i: number): string =>
  ann.style.color ?? FIB_COLORS[i % FIB_COLORS.length]!

export const isHidden = ({ ann }: Resolved, level: number): boolean =>
  !!ann.hiddenLevels?.includes(level)

type Segment = readonly [Px, Px]

export interface Levels {
  levels: readonly number[]
  /** A level's line, in CSS px. */
  at(level: number): Segment
  /** A level's label and where it goes. */
  label(level: number, at: Segment, env: DrawEnv): [string, LabelAnchor]
  /** Shade between neighboring levels. Default true. */
  bands?: boolean
}

/** A horizontal or vertical segment snapped to device pixels; others as they are. */
function snap([a, b]: Segment, lineWidth: number, dpr: number): Segment {
  if (a.y === b.y) {
    const y = crisp(a.y, lineWidth, dpr)
    return [
      { x: a.x, y },
      { x: b.x, y },
    ]
  }
  if (a.x === b.x) {
    const x = crisp(a.x, lineWidth, dpr)
    return [
      { x, y: a.y },
      { x, y: b.y },
    ]
  }
  return [a, b]
}

/** Shaded bands between levels, then each level's line and label. */
export function drawLevels(
  ctx: CanvasRenderingContext2D,
  r: Resolved,
  env: DrawEnv,
  { levels, at, label, bands = true }: Levels,
): void {
  const { style } = r
  const lines = levels.map(level =>
    isHidden(r, level) ? undefined : snap(at(level), style.lineWidth, env.dpr),
  )
  if (bands) {
    ctx.save()
    ctx.globalAlpha = 0.08
    let previous: Segment | undefined
    lines.forEach((l, i) => {
      if (!l) return
      if (previous) {
        ctx.fillStyle = levelColor(r, i)
        ctx.beginPath()
        for (const p of [previous[0], previous[1], l[1], l[0]])
          ctx.lineTo(p.x, p.y)
        ctx.fill()
      }
      previous = l
    })
    ctx.restore()
  }
  lines.forEach((l, i) => {
    if (!l) return
    const color = levelColor(r, i)
    stroke(ctx, { ...style, color })
    line(ctx, l[0], l[1])
    const [text, anchor] = label(levels[i]!, l, env)
    fillText(ctx, style, text, anchor, color)
  })
}

export function hitLevels(r: Resolved, p: Px, { levels, at }: Levels): boolean {
  return levels.some(
    level => !isHidden(r, level) && distToSegment(p, ...at(level)) <= HIT_SLOP,
  )
}

/** The dashed line through a drawing's anchors, in its first level's color. */
export function trend(
  ctx: CanvasRenderingContext2D,
  r: Resolved,
  pts: Px[],
): void {
  stroke(ctx, { ...r.style, lineStyle: 'dashed', color: levelColor(r, 0) })
  ctx.beginPath()
  for (const p of pts) ctx.lineTo(p.x, p.y)
  ctx.stroke()
}

const ABOVE_LEFT = (x: number, y: number): LabelAnchor => ({
  x: x + 4,
  y: y - 2,
  align: 'left',
  baseline: 'bottom',
})

/** Horizontal levels between `left` and `right`, labelled with their prices. */
function priceLevels(
  levels: readonly number[],
  y: (level: number) => number,
  price: (level: number) => number,
  left: number,
  right: number,
): Levels {
  return {
    levels,
    at: level => [
      { x: left, y: y(level) },
      { x: right, y: y(level) },
    ],
    label: (level, [s], { formatPrice }) => [
      `${level} (${formatPrice(price(level))})`,
      ABOVE_LEFT(s.x, s.y),
    ],
  }
}

/** Vertical levels across the pane, labelled at its bottom. */
function timeLevels(
  levels: readonly number[],
  x: (level: number) => number,
): Levels {
  return {
    levels,
    bands: false,
    at: level => [
      { x: x(level), y: -FAR },
      { x: x(level), y: FAR },
    ],
    label: (level, [s], { pane }) => [
      String(level),
      {
        x: s.x + 3,
        y: pane.top + pane.height - 4,
        align: 'left',
        baseline: 'bottom',
      },
    ],
  }
}

/**
 * Retracement levels: 0 at the second point, 1 at the first (prices and y
 * are linearly related, so this holds in pixels too).
 */
function retracement({ ann, px: [a, b] }: Resolved): Levels {
  const p0 = ann.points[0]!.price
  const p1 = ann.points[1]!.price
  return priceLevels(
    FIB_LEVELS,
    level => b!.y + (a!.y - b!.y) * level,
    level => p1 + (p0 - p1) * level,
    Math.min(a!.x, b!.x),
    Math.max(a!.x, b!.x),
  )
}

/** Extension levels: the first-to-second move, scaled and laid off from the third point. */
function extension({ ann, px: [a, b, c] }: Resolved): Levels {
  const [p0, p1, p2] = ann.points.map(p => p.price)
  return priceLevels(
    FIB_EXTENSION_LEVELS,
    level => c!.y + (b!.y - a!.y) * level,
    level => p2! + (p1! - p0!) * level,
    c!.x,
    c!.x + Math.max(Math.abs(b!.x - a!.x), 60),
  )
}

/** Parallels to the first two points' line, at multiples of the third point's offset. */
function channel(r: Resolved): Levels {
  const {
    base: [a, b],
    parallel: [c],
  } = channelLines(r)
  const offset = sub(c, a)
  const left = a.x <= b.x ? a : b
  return {
    levels: CHANNEL_LEVELS,
    at: level => {
      const o = scale(offset, level)
      return extendLine(add(a, o), add(b, o), r.style.extend)
    },
    label: level => {
      const { x, y } = add(left, scale(offset, level))
      return [
        String(level),
        { x: x - 4, y, align: 'right', baseline: 'middle' },
      ]
    },
  }
}

const timeZone = ({ px: [a, b] }: Resolved): Levels =>
  timeLevels(TIME_ZONE_LEVELS, level => a!.x + (b!.x - a!.x) * level)

/** The first-to-second move's duration, scaled and laid off from the third point. */
const trendTime = ({ px: [a, b, c] }: Resolved): Levels =>
  timeLevels(TIME_LEVELS, level => c!.x + (b!.x - a!.x) * level)

/**
 * A speed resistance fan's grid over the box between its points: price
 * levels (labelled past the second point's side) and time levels (past its
 * price), and the rays from the first point through each.
 */
function speedFan({ px: [a, b] }: Resolved) {
  const d = sub(b!, a!)
  const side = { x: Math.sign(d.x) || 1, y: Math.sign(d.y) || 1 }
  const price: Levels = {
    levels: BOX_LEVELS,
    at: level => [
      { x: a!.x, y: a!.y + d.y * level },
      { x: b!.x, y: a!.y + d.y * level },
    ],
    label: (level, [, e]) => [
      String(level),
      {
        x: e.x + 4 * side.x,
        y: e.y,
        align: side.x > 0 ? 'left' : 'right',
        baseline: 'middle',
      },
    ],
    bands: false,
  }
  const time: Levels = {
    levels: BOX_LEVELS,
    at: level => [
      { x: a!.x + d.x * level, y: a!.y },
      { x: a!.x + d.x * level, y: b!.y },
    ],
    label: (level, [, e]) => [
      String(level),
      {
        x: e.x,
        y: e.y + 4 * side.y,
        align: 'center',
        baseline: side.y > 0 ? 'top' : 'bottom',
      },
    ],
    bands: false,
  }
  const rays = BOX_LEVELS.flatMap((level, i) => [
    { level, i, dir: { x: d.x, y: d.y * level } },
    { level, i, dir: { x: d.x * level, y: d.y } },
  ])
  return { price, time, rays }
}

const above = ({ x, y }: Px): LabelAnchor => ({
  x,
  y: y - 4,
  align: 'center',
  baseline: 'bottom',
})

export const FIB_TOOLS = {
  fib: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, env) {
      trend(ctx, r, r.px)
      drawLevels(ctx, r, env, retracement(r))
    },
    hit: (r, p) =>
      distToPolyline(p, r.px) <= HIT_SLOP || hitLevels(r, p, retracement(r)),
    caption: ({ px: [a, b] }) => ({
      x: Math.max(a!.x, b!.x) - 4,
      y: Math.min(a!.y, b!.y) - 3,
      align: 'right',
      baseline: 'bottom',
    }),
  },

  fibExtension: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r, env) {
      trend(ctx, r, r.px)
      drawLevels(ctx, r, env, extension(r))
    },
    hit: (r, p) =>
      distToPolyline(p, r.px) <= HIT_SLOP || hitLevels(r, p, extension(r)),
    caption: r => {
      const { at, levels } = extension(r)
      const [, e] = at(0)
      const ys = levels.filter(l => !isHidden(r, l)).map(l => at(l)[0].y)
      return {
        x: e.x - 4,
        y: (ys.length ? Math.min(...ys) : e.y) - 3,
        align: 'right',
        baseline: 'bottom',
      }
    },
  },

  fibChannel: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r, env) {
      if (env.previewPoints === 2) trend(ctx, r, r.px.slice(0, 2))
      else drawLevels(ctx, r, env, channel(r))
    },
    hit: (r, p) => hitLevels(r, p, channel(r)),
    caption: ({ px: [a, b] }) => above(mid(a!, b!)),
  },

  fibTimeZone: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, env) {
      trend(ctx, r, r.px)
      drawLevels(ctx, r, env, timeZone(r))
    },
    hit: (r, p) =>
      distToPolyline(p, r.px) <= HIT_SLOP || hitLevels(r, p, timeZone(r)),
    caption: ({ px: [a, b] }) => above(mid(a!, b!)),
  },

  trendFibTime: {
    points: 3,
    handles: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    draw(ctx, r, env) {
      trend(ctx, r, r.px)
      drawLevels(ctx, r, env, trendTime(r))
    },
    hit: (r, p) =>
      distToPolyline(p, r.px) <= HIT_SLOP || hitLevels(r, p, trendTime(r)),
    caption: ({ px: [a, b] }) => above(mid(a!, b!)),
  },

  fibSpeedFan: {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, env) {
      const { pane } = env
      const [a] = r.px
      const { price, time, rays } = speedFan(r)
      drawLevels(ctx, r, env, price)
      drawLevels(ctx, r, env, time)
      const min = { x: pane.left, y: pane.top }
      const max = { x: pane.left + pane.width, y: pane.top + pane.height }
      for (const { level, i, dir } of rays) {
        const end = !isHidden(r, level) && exit(a!, dir, min, max)
        if (!end) continue
        stroke(ctx, { ...r.style, color: levelColor(r, i) })
        line(ctx, a!, end)
      }
    },
    hit(r, p) {
      const [a] = r.px
      const { price, time, rays } = speedFan(r)
      return (
        hitLevels(r, p, price) ||
        hitLevels(r, p, time) ||
        rays.some(
          ({ level, dir }) =>
            !isHidden(r, level) && distanceToRay(p, a!, dir) <= HIT_SLOP,
        )
      )
    },
    caption: ({ px: [a] }) => above(a!),
  },
} satisfies Record<string, ToolSpec>
