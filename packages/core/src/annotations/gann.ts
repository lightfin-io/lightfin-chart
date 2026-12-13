import type { DrawEnv, Resolved, ToolSpec } from './draw'
import { HIT_SLOP, fillText, line, stroke } from './draw'
import type { Levels } from './fib'
import { BOX_LEVELS, drawLevels, hitLevels, levelColor } from './fib'
import type { Px } from './geometry'
import { crisp, distanceToRay, exit, extendLine, inBox, sub } from './geometry'

// Time × price. Lead with 1×1 so it keeps its label where rays converge.
const RATIOS = [
  [1, 1],
  [1, 2],
  [1, 3],
  [1, 4],
  [1, 8],
  [2, 1],
  [3, 1],
  [4, 1],
  [8, 1],
] as const

function rays(origin: Px, anchor: Px) {
  const dx = anchor.x - origin.x
  const dy = anchor.y - origin.y
  const ratios = dx && dy ? RATIOS : [RATIOS[0]]
  return ratios.map(([time, price]) => ({
    label: `${time}×${price}`,
    x: dx * time,
    y: dy * price,
  }))
}

const GANN_FAN: ToolSpec = {
  points: 2,
  handles: [
    [0, 0],
    [1, 1],
  ],
  draw(ctx, { px: [a, b], style }, { pane }) {
    const min = { x: pane.left, y: pane.top }
    const max = { x: pane.left + pane.width, y: pane.top + pane.height }
    const labels: { text: string; x: number; y: number }[] = []
    const labelInset = style.fontSize * 1.25
    stroke(ctx, style)
    ctx.beginPath()
    for (const ray of rays(a!, b!)) {
      const end = exit(a!, ray, min, max)
      if (!end) continue
      ctx.moveTo(a!.x, a!.y)
      ctx.lineTo(end.x, end.y)
      const x = Math.max(
        min.x + labelInset,
        Math.min(max.x - labelInset, end.x),
      )
      const y = Math.max(min.y + style.fontSize + 2, end.y - 3)
      if (
        labels.some(
          p =>
            Math.abs(p.x - x) < labelInset * 2 &&
            Math.abs(p.y - y) < style.fontSize + 2,
        )
      )
        continue
      labels.push({ text: ray.label, x, y })
    }
    ctx.stroke()
    for (const { text, x, y } of labels) {
      fillText(
        ctx,
        style,
        text,
        { x, y, align: 'center', baseline: 'bottom' },
        style.textColor,
      )
    }
  },
  hit: ({ px: [a, b], style }, p) =>
    rays(a!, b!).some(
      ray => distanceToRay(p, a!, ray) <= HIT_SLOP + style.lineWidth / 2,
    ),
  caption: ({ px: [a] }) => ({
    x: a!.x,
    y: a!.y - 4,
    align: 'center',
    baseline: 'bottom',
  }),
}

const box = ([a, b]: Px[]) => ({
  left: Math.min(a!.x, b!.x),
  right: Math.max(a!.x, b!.x),
  top: Math.min(a!.y, b!.y),
  bottom: Math.max(a!.y, b!.y),
})

/** A Gann box's price levels (shaded between) and time levels, measured from the first point. */
function gannBox({ px }: Resolved): [price: Levels, time: Levels] {
  const [a, b] = px
  const d = sub(b!, a!)
  const { left, right, top, bottom } = box(px)
  return [
    {
      levels: BOX_LEVELS,
      at: level => [
        { x: left, y: a!.y + d.y * level },
        { x: right, y: a!.y + d.y * level },
      ],
      label: (level, [s]) => [
        String(level),
        { x: s.x - 4, y: s.y, align: 'right', baseline: 'middle' },
      ],
    },
    {
      levels: BOX_LEVELS,
      at: level => [
        { x: a!.x + d.x * level, y: top },
        { x: a!.x + d.x * level, y: bottom },
      ],
      label: (level, [s]) => [
        String(level),
        { x: s.x, y: s.y - 3, align: 'center', baseline: 'bottom' },
      ],
      bands: false,
    },
  ]
}

const CORNERS = [
  [0, 0],
  [1, 1],
  [0, 1],
  [1, 0],
] as const

/** Top-left inside the box. */
const boxCaption: ToolSpec['caption'] = ({ px }) => {
  const { left, top } = box(px)
  return { x: left + 4, y: top + 4, align: 'left', baseline: 'top' }
}

// A Gann square's grid is CELLS × CELLS; its arcs' radii are in cells,
// as hypotenuses of time × price steps.
const CELLS = 5
const ARCS = [
  [1, 0],
  [1, 1],
  [1.5, 0],
  [2, 0],
  [2, 1],
  [3, 0],
  [3, 1],
  [4, 0],
  [4, 1],
  [5, 0],
  [5, 1],
].map(([t, p]) => Math.hypot(t!, p!))

/**
 * A Gann square from its first point (the origin corner) to its second:
 * the grid, the fan's rays and arcs around the origin, clipped to the
 * square, then its border and its bars, price range, and price per bar.
 */
function drawSquare(
  ctx: CanvasRenderingContext2D,
  r: Resolved,
  { dpr, barWidth, formatPrice }: DrawEnv,
): void {
  const { ann, px, style } = r
  const [a, b] = px
  const d = sub(b!, a!)
  const w = style.lineWidth
  const left = crisp(box(px).left, w, dpr)
  const right = crisp(box(px).right, w, dpr)
  const top = crisp(box(px).top, w, dpr)
  const bottom = crisp(box(px).bottom, w, dpr)
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top, right - left, bottom - top)
  ctx.clip()
  stroke(ctx, { ...style, color: levelColor(r, 0) })
  ctx.beginPath()
  for (let k = 1; k < CELLS; k++) {
    const x = crisp(a!.x + (d.x * k) / CELLS, w, dpr)
    const y = crisp(a!.y + (d.y * k) / CELLS, w, dpr)
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
    ctx.moveTo(left, y)
    ctx.lineTo(right, y)
  }
  ctx.stroke()
  ARCS.forEach((radius, i) => {
    stroke(ctx, { ...style, color: levelColor(r, i + 1) })
    ctx.beginPath()
    ctx.ellipse(
      a!.x,
      a!.y,
      (Math.abs(d.x) * radius) / CELLS,
      (Math.abs(d.y) * radius) / CELLS,
      0,
      0,
      Math.PI * 2,
    )
    ctx.stroke()
  })
  RATIOS.forEach(([time, price], i) => {
    stroke(ctx, { ...style, color: levelColor(r, i + 1) })
    line(
      ctx,
      ...extendLine(a!, { x: a!.x + d.x * time, y: a!.y + d.y * price }, 'end'),
    )
  })
  ctx.restore()
  stroke(ctx, style)
  ctx.strokeRect(left, top, right - left, bottom - top)

  const bars = Math.round(Math.abs(d.x) / barWidth)
  const range = Math.abs(ann.points[1]!.price - ann.points[0]!.price)
  const up = b!.y < a!.y
  fillText(
    ctx,
    style,
    `${bars} bars, ${formatPrice(range)}${bars ? ` (${formatPrice(range / bars)}/bar)` : ''}`,
    {
      x: (left + right) / 2,
      y: up ? top - 4 : bottom + 4,
      align: 'center',
      baseline: up ? 'bottom' : 'top',
    },
    style.textColor,
  )
}

const gannSquare: ToolSpec = {
  points: 2,
  handles: CORNERS,
  draw: drawSquare,
  hit: ({ px: [a, b] }, p) => inBox(p, a!, b!, HIT_SLOP),
  caption: boxCaption,
}

export const GANN_TOOLS = {
  gannFan: GANN_FAN,

  gannBox: {
    points: 2,
    handles: CORNERS,
    draw(ctx, r, env) {
      const [price, time] = gannBox(r)
      drawLevels(ctx, r, env, price)
      drawLevels(ctx, r, env, time)
    },
    hit(r, p) {
      const [price, time] = gannBox(r)
      return hitLevels(r, p, price) || hitLevels(r, p, time)
    },
    caption: boxCaption,
  },

  gannSquare,

  gannSquareFixed: {
    ...gannSquare,
    handles: [
      [0, 0],
      [1, 1],
    ],
    keepRatio: true,
  },
} satisfies Record<string, ToolSpec>
