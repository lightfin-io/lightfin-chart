import type { DrawEnv, Resolved, ToolSpec } from './draw'
import { arrowHead, fillLabel, fillText, line, stroke, withAlpha } from './draw'
import { inBox } from './geometry'

// A position placed with one click: this wide, its stop this far from the
// entry and its target twice as far (CSS px).
const POSITION_WIDTH = 120
const POSITION_RISK = 40
const ZONE_ALPHA = 0.22

const pct = (from: number, to: number) => {
  const v = ((to - from) / from) * 100
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
}

export function priceChange(
  {
    ann: {
      points: [a, b],
    },
  }: Resolved,
  { formatPrice }: DrawEnv,
): string {
  const change = b!.price - a!.price
  const delta = `${change >= 0 ? '+' : '−'}${formatPrice(Math.abs(change))}`
  return a!.price === 0 ? delta : `${delta} (${pct(a!.price, b!.price)})`
}

export function timeChange(
  {
    ann: {
      points: [a, b],
    },
    px: [start, end],
  }: Resolved,
  { barWidth }: DrawEnv,
): string {
  const bars = Math.round((end!.x - start!.x) / barWidth)
  return `${bars} bar${Math.abs(bars) === 1 ? '' : 's'}, ${formatDuration(b!.time - a!.time)}`
}

/** "3d 4h", "2h 15m", "45m", "30s": the two largest units. */
export function formatDuration(seconds: number): string {
  const s = Math.round(Math.abs(seconds))
  const parts = [
    [Math.floor(s / 86_400), 'd'],
    [Math.floor((s % 86_400) / 3600), 'h'],
    [Math.floor((s % 3600) / 60), 'm'],
    [s % 60, 's'],
  ] as const
  const first = parts.findIndex(([n]) => n > 0)
  if (first === -1) return '0s'
  return parts
    .slice(first, first + 2)
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n}${unit}`)
    .join(' ')
}

/** Entry (left edge), target (right edge), stop: the box's x span and the three ys. */
function positionBox({ px: [e, t, s] }: Resolved) {
  return {
    left: Math.min(e!.x, t!.x),
    right: Math.max(e!.x, t!.x),
    entry: e!.y,
    target: t!.y,
    stop: s!.y,
  }
}

function position(side: 1 | -1): ToolSpec {
  return {
    points: 3,
    place: (at, { barWidth }) => {
      const w = Math.max(POSITION_WIDTH, barWidth * 10)
      return [
        at,
        { x: at.x + w, y: at.y - side * POSITION_RISK * 2 },
        { x: at.x, y: at.y + side * POSITION_RISK },
      ]
    },
    // Entry on the left edge; target and stop on the right, where the
    // width is set too.
    handles: [
      [0, 0],
      [1, 1],
      [1, 2],
    ],
    draw(ctx, r, env: DrawEnv) {
      const { theme, formatPrice } = env
      const { style } = r
      const { left, right, entry, target, stop } = positionBox(r)
      const [pe, pt, ps] = r.ann.points.map(p => p.price) as [
        number,
        number,
        number,
      ]
      const w = right - left
      ctx.save()
      ctx.globalAlpha = ZONE_ALPHA
      ctx.fillStyle = theme.upColor
      ctx.fillRect(left, Math.min(entry, target), w, Math.abs(target - entry))
      ctx.fillStyle = theme.downColor
      ctx.fillRect(left, Math.min(entry, stop), w, Math.abs(stop - entry))
      ctx.restore()
      stroke(ctx, style)
      line(ctx, { x: left, y: entry }, { x: right, y: entry })

      const cx = (left + right) / 2
      const pad = 4
      const label = (text: string, y: number, color: string, away: boolean) =>
        fillLabel(
          ctx,
          r,
          text,
          {
            x: cx,
            y: away ? y - pad - 1 : y + pad + 1,
            align: 'center',
            baseline: away ? 'bottom' : 'top',
          },
          { color, pad },
          '#ffffff',
        )
      const risk = Math.abs(pe - ps)
      const ratio = risk === 0 ? '—' : (Math.abs(pt - pe) / risk).toFixed(2)
      // Each label just outside its zone's far edge.
      label(
        `Stop ${formatPrice(ps)} (${pct(pe, ps)})`,
        stop,
        theme.downColor,
        stop < entry,
      )
      label(
        `Target ${formatPrice(pt)} (${pct(pe, pt)})`,
        target,
        theme.upColor,
        target < entry,
      )
      fillText(
        ctx,
        style,
        `Risk/reward ${ratio}`,
        {
          x: cx,
          y: entry + (target < entry ? 3 : -3),
          align: 'center',
          baseline: target < entry ? 'top' : 'bottom',
        },
        style.color,
      )
    },
    hit(r, p) {
      const { left, right, entry, target, stop } = positionBox(r)
      const top = Math.min(entry, target, stop)
      const bottom = Math.max(entry, target, stop)
      return inBox(p, { x: left, y: top }, { x: right, y: bottom }, 2)
    },
  }
}

type RangeAxis = 'both' | 'price' | 'time'

function range(axis: RangeAxis): ToolSpec {
  const showPrice = axis !== 'time'
  const showTime = axis !== 'price'
  const box = ({ px: [a, b] }: Resolved) => {
    const cx = (a!.x + b!.x) / 2
    const cy = (a!.y + b!.y) / 2
    // Keep an area to grab even when single-axis anchors line up.
    const halfWidth = Math.max(Math.abs(b!.x - a!.x) / 2, showTime ? 0 : 12)
    const halfHeight = Math.max(Math.abs(b!.y - a!.y) / 2, showPrice ? 0 : 12)
    return {
      cx,
      cy,
      left: cx - halfWidth,
      top: cy - halfHeight,
      right: cx + halfWidth,
      bottom: cy + halfHeight,
    }
  }
  return {
    points: 2,
    handles: [
      [0, 0],
      [1, 1],
    ],
    draw(ctx, r, env) {
      const [a, b] = r.px
      const { color, fill, fillAlpha } = r.style
      const style = {
        ...r.style,
        lineStyle: axis === 'both' ? ('solid' as const) : r.style.lineStyle,
      }
      const { cx, cy, left, top, right, bottom } = box(r)
      ctx.save()
      ctx.globalAlpha = fillAlpha
      ctx.fillStyle = fill ?? color
      ctx.fillRect(left, top, right - left, bottom - top)
      ctx.restore()

      stroke(ctx, style)
      if (showPrice) {
        const from = { x: cx, y: a!.y }
        const to = { x: cx, y: b!.y }
        line(ctx, from, to)
        if (Math.abs(to.y - from.y) > 12) arrowHead(ctx, from, to, style)
      }
      if (showTime) {
        const from = { x: a!.x, y: cy }
        const to = { x: b!.x, y: cy }
        line(ctx, from, to)
        if (Math.abs(to.x - from.x) > 12) arrowHead(ctx, from, to, style)
      }

      const stats = []
      if (showPrice) stats.push(priceChange(r, env))
      if (showTime) stats.push(timeChange(r, env))
      if (r.ann.text) stats.push(r.ann.text)
      const text = stats.join('\n')
      const { pane } = env
      const labelSpace = text.split('\n').length * style.fontSize * 1.3 + 16
      const above =
        top - labelSpace >= pane.top &&
        ((showPrice && b!.y <= a!.y) ||
          bottom + labelSpace > pane.top + pane.height)
      fillLabel(
        ctx,
        r,
        text,
        {
          x: cx,
          y: above ? top - 10 : bottom + 10,
          align: 'center',
          baseline: above ? 'bottom' : 'top',
        },
        { color: withAlpha(color, 0.9), pad: 6 },
      )
    },
    hit(r, p) {
      const { left, top, right, bottom } = box(r)
      return inBox(p, { x: left, y: top }, { x: right, y: bottom }, 2)
    },
  }
}

export const MEASURE_TOOLS = {
  longPosition: position(1),
  shortPosition: position(-1),
  measure: range('both'),
  priceRange: range('price'),
  dateRange: range('time'),
} satisfies Record<string, ToolSpec>
