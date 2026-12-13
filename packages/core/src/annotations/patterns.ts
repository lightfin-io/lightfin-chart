import type { ToolSpec } from './draw'
import { HIT_SLOP, fillPolygon, fillText, line, stroke } from './draw'
import { distToPolyline, distToSegment, inPolygon, mid } from './geometry'
import type { AnnotationPoint } from './types'

/** Leg `[a, b]`'s price move over leg `[c, d]`'s, by point index. */
type Ratio = readonly [a: number, b: number, c: number, d: number]

interface Shape {
  /** Dashed lines between two points, each optionally labelled with a {@link Ratio}. */
  guides?: readonly (readonly [from: number, to: number, ratio?: Ratio])[]
  /** Filled polygons, by point index. */
  fills?: readonly (readonly number[])[]
}

function ratio(points: readonly AnnotationPoint[], [a, b, c, d]: Ratio) {
  const leg = (i: number, j: number) =>
    Math.abs(points[j]!.price - points[i]!.price)
  const den = leg(c, d)
  return den ? (leg(a, b) / den).toFixed(3) : ''
}

/**
 * A zigzag through every point, each labelled, with guides and fills that
 * appear once their points are placed.
 */
function pattern(
  labels: readonly string[],
  { guides = [], fills = [] }: Shape = {},
): ToolSpec {
  return {
    points: labels.length,
    handles: labels.map((_, i) => [i, i] as const),
    draw(ctx, { ann, px, style }, { previewPoints }) {
      const points =
        previewPoints === undefined ? px : px.slice(0, previewPoints)
      const n = points.length
      for (const fill of fills) {
        if (fill.every(i => i < n))
          fillPolygon(
            ctx,
            style,
            fill.map(i => points[i]!),
          )
      }
      stroke(ctx, style)
      ctx.beginPath()
      ctx.moveTo(points[0]!.x, points[0]!.y)
      for (let i = 1; i < n; i++) {
        const { x, y } = points[i]!
        ctx.lineTo(x, y)
      }
      ctx.stroke()

      stroke(ctx, { ...style, lineStyle: 'dashed' })
      for (const [from, to, legs] of guides) {
        if (to >= n) continue
        const a = points[from]!
        const b = points[to]!
        line(ctx, a, b)
        const text = legs && ratio(ann.points, legs)
        if (text) {
          const m = mid(a, b)
          fillText(
            ctx,
            style,
            text,
            { x: m.x, y: m.y - 3, align: 'center', baseline: 'bottom' },
            style.textColor,
          )
        }
      }

      points.forEach((p, i) => {
        const label = labels[i]
        if (!label) return
        const before = points[i - 1] ?? points[i + 1] ?? p
        const after = points[i + 1] ?? before
        const above = p.y <= (before.y + after.y) / 2
        fillText(
          ctx,
          style,
          label,
          {
            x: p.x,
            y: p.y + (above ? -6 : 6),
            align: 'center',
            baseline: above ? 'bottom' : 'top',
          },
          style.textColor,
        )
      })
    },
    hit({ px, style }, p) {
      const slop = HIT_SLOP + style.lineWidth / 2
      return (
        distToPolyline(p, px) <= slop ||
        guides.some(([a, b]) => distToSegment(p, px[a]!, px[b]!) <= slop) ||
        fills.some(fill =>
          inPolygon(
            p,
            fill.map(i => px[i]!),
          ),
        )
      )
    },
    caption: ({ px, style }) => {
      const top = px.reduce((a, p) => (p.y < a.y ? p : a))
      return {
        x: top.x,
        y: top.y - style.fontSize - 9,
        align: 'center',
        baseline: 'bottom',
      }
    },
  }
}

// X, A, B, C, D: the triangles X–A–B and B–C–D.
const HARMONIC_FILLS = [
  [0, 1, 2],
  [2, 3, 4],
]

export const PATTERN_TOOLS = {
  elliottImpulse: pattern(['', '1', '2', '3', '4', '5']),
  elliottCorrection: pattern(['', 'A', 'B', 'C']),
  elliottTriangle: pattern(['', 'A', 'B', 'C', 'D', 'E']),
  elliottDoubleCombo: pattern(['', 'W', 'X', 'Y']),
  elliottTripleCombo: pattern(['', 'W', 'X', 'Y', 'X', 'Z']),
  headAndShoulders: pattern(['LS', '', 'H', '', 'RS'], { guides: [[1, 3]] }),
  xabcd: pattern(['X', 'A', 'B', 'C', 'D'], {
    fills: HARMONIC_FILLS,
    // AB/XA, BC/AB, CD/BC, and AD/XA.
    guides: [
      [0, 2, [1, 2, 0, 1]],
      [1, 3, [2, 3, 1, 2]],
      [2, 4, [3, 4, 2, 3]],
      [0, 4, [1, 4, 0, 1]],
    ],
  }),
  cypher: pattern(['X', 'A', 'B', 'C', 'D'], {
    fills: HARMONIC_FILLS,
    // AB/XA, XC/XA, and CD/XC.
    guides: [
      [0, 2, [1, 2, 0, 1]],
      [0, 3, [0, 3, 0, 1]],
      [0, 4, [3, 4, 0, 3]],
    ],
  }),
  abcd: pattern(['A', 'B', 'C', 'D'], {
    // BC/AB and CD/BC.
    guides: [
      [0, 2, [1, 2, 0, 1]],
      [1, 3, [2, 3, 1, 2]],
    ],
  }),
  trianglePattern: pattern(['A', 'B', 'C', 'D'], {
    fills: [[0, 1, 3, 2]],
    guides: [
      [0, 2],
      [1, 3],
    ],
  }),
  threeDrives: pattern(['', '1', 'A', '2', 'B', '3'], {
    // Each later drive over the retracement before it.
    guides: [
      [1, 3, [2, 3, 1, 2]],
      [3, 5, [4, 5, 3, 4]],
    ],
  }),
}
