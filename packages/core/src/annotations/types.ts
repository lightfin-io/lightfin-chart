import type { UTCTimestamp } from '../data/types'

/**
 * The drawing tools. Points are placed in order; the count each
 * takes is in brackets.
 *
 * Lines:
 *   - `trendline` [2] — a segment; `style.extend` makes it a ray or a full
 *     line, `style.arrow` adds arrowheads, and `style.showStats` makes it an Info line.
 *   - `trendAngle` [2] — a line with its on-screen slope in degrees.
 *   - `hline` [1] / `vline` [1] — a horizontal line at a price / vertical
 *     line at a time.
 *   - `hray` [1] — a horizontal line from its point to the right.
 *   - `crossline` [1] — a horizontal and a vertical line through one point.
 *
 * Channels:
 *   - `channel` [3] — a parallel channel: a line through the first two
 *     points and its parallel through the third.
 *   - `flatTopBottom` [3] — a line through the first two points and a
 *     horizontal line over the same bars at the third point's price.
 *   - `disjointChannel` [4] — two independent borders, through the first two
 *     points and the last two. Placing one takes three clicks: the fourth
 *     point copies the first border from the third.
 *   - `pitchfork` [3] — Andrews' pitchfork: a median line from the first
 *     point through the middle of the other two, with parallels through them.
 *     `style.pitchfork` picks a Schiff, modified Schiff, or inside variant.
 *   - `regression` [2] — a linear regression of the closes between two
 *     times, with ±2 standard deviation bands (the points' prices are unused).
 *
 * Fibonacci:
 *   - `fib` [2] — retracement levels from the first point to the second.
 *   - `fibExtension` [3] — trend-based extension: the first two points' move
 *     projected from the third.
 *   - `fibChannel` [3] — parallels to the first two points' line, at
 *     Fibonacci multiples of the third point's offset from it (0 on the line,
 *     1 through the third point).
 *   - `fibTimeZone` [2] — vertical lines at Fibonacci counts (1, 2, 3, 5, 8,
 *     …) of the bars between the points.
 *   - `trendFibTime` [3] — vertical lines from the third point, at ratios of
 *     the first two points' duration.
 *   - `fibSpeedFan` [2] — a speed resistance fan: a grid over the box between
 *     the points, and rays from the first point through its price and time levels.
 *   - `fibCircles` [2] — circles around the first point; the 1 circle runs
 *     through the second.
 *   - `fibSpiral` [2] — a golden spiral around the first point through the second.
 *   - `fibSpeedArcs` [2] — speed resistance arcs: half circles around the
 *     first point on the second's side, crossing the line between them at
 *     each level.
 *   - `fibWedge` [3] — arcs between the rays from the first point through
 *     the second and third; the 1 arc runs through the second.
 *   - `pitchfan` [3] — rays from the first point through the middle of the
 *     other two, and through levels of the way from there to each of them.
 *
 *   Circles, arcs, and spirals are round on screen, whatever the price scale.
 *
 * Gann, cycles, and patterns:
 *   - `gannFan` [2] — rays from the first point, with the second defining the 1×1 slope.
 *   - `gannBox` [2] — price and time levels across the box between the points,
 *     measured from the first.
 *   - `gannSquare` [2] — a grid, fan, and arcs from the first point across the
 *     box to the second.
 *   - `gannSquareFixed` [2] — a `gannSquare` that keeps its price per bar:
 *     square on screen when placed, and resized along its diagonal.
 *   - `cyclicLines` [2] — vertical lines spaced by the bars between the
 *     anchors, from the earlier one rightward.
 *   - `timeCycles` [2] — the same spacing, with every other interval filled.
 *   - `sineLine` [2] — a sine wave with an extremum on each anchor (half a
 *     period apart), drawn from the earlier one rightward.
 *   - `elliottImpulse` [6] — the start and five wave endpoints, labelled 1–5.
 *   - `elliottCorrection` [4] — the start and three wave endpoints, labelled A–C.
 *   - `elliottTriangle` [6] — the start and five wave endpoints, labelled A–E.
 *   - `elliottDoubleCombo` [4] / `elliottTripleCombo` [6] — the start and
 *     each wave endpoint, labelled W–X–Y / W–X–Y–X–Z.
 *   - `headAndShoulders` [5] — left shoulder, first reaction, head, second
 *     reaction, and right shoulder. The reactions define the neckline.
 *   - `xabcd` [5] / `cypher` [5] — harmonic patterns through X, A, B, C, and
 *     D, filled X–A–B and B–C–D, with the legs' ratios: AB/XA, BC/AB, CD/BC,
 *     and AD/XA for XABCD; AB/XA, XC/XA, and CD/XC for the cypher.
 *   - `abcd` [4] — A, B, C, and D, with BC/AB and CD/BC.
 *   - `trianglePattern` [4] — A, B, C, and D, filled between the A–C and
 *     B–D trend lines.
 *   - `threeDrives` [6] — the start, then drive 1, retracement A, drive 2,
 *     retracement B, and drive 3, with each later drive over the
 *     retracement before it.
 *
 * Shapes:
 *   - `rectangle` [2] / `ellipse` [2] — filled, between opposite corners.
 *   - `triangle` [3] — filled, between three corners.
 *   - `brush` [2 or more] — a freehand stroke.
 *   - `polyline` [2 to 100] — a line through its points in order, placed a
 *     click per vertex. Ending on a copy of the first point closes and fills
 *     it; `style.arrow` adds arrowheads to an open one (a Path).
 *   - `rotatedRectangle` [3] — filled: one side from the first point to the
 *     second, the opposite side as far from it as the third.
 *   - `arrowMarker` [2] — a solid block arrow from its tail (first point) to
 *     its tip (second).
 *   - `circle` [2] — filled, around the first point, through the second.
 *   - `arc` [3] — a circular arc from the first point to the second through
 *     the third, its segment filled.
 *   - `curve` [3] — a curve from the first point to the second, through the
 *     third halfway along. `style.arrow` adds arrowheads.
 *   - `doubleCurve` [3] — an S-curve from the first point to the second; its
 *     first half passes through the third. `style.arrow` adds arrowheads.
 *   - `sector` [3] — a filled pie slice around the first point, from the
 *     second (which sets the radius) to the third's direction, the shorter
 *     way round.
 *
 *   Circles, arcs, and sectors are round on screen, whatever the price scale.
 *
 * Labels:
 *   - `text` [1] — a free-standing label (multi-line).
 *   - `callout` [2] — a label in a box at the second point, with a leader
 *     line to the first.
 *   - `priceLabel` [1] — a bubble showing its point's price.
 *   - `marker` [1] — an arrow, dot, or flag at one bar, e.g. a signal.
 *
 * Measurement:
 *   - `longPosition` / `shortPosition` [3] — a trade's entry (first point,
 *     also the box's left edge), target (second point, also its right edge),
 *     and stop (third point's price), with risk/reward.
 *   - `measure` [2] — the price change, bars, and time between two points.
 *   - `priceRange` [2] / `dateRange` [2] — the price change or the bars and
 *     elapsed time, respectively, measured between two points.
 */
export type AnnotationType =
  | 'trendline'
  | 'trendAngle'
  | 'hline'
  | 'vline'
  | 'hray'
  | 'crossline'
  | 'channel'
  | 'flatTopBottom'
  | 'disjointChannel'
  | 'pitchfork'
  | 'regression'
  | 'fib'
  | 'fibExtension'
  | 'fibChannel'
  | 'fibTimeZone'
  | 'trendFibTime'
  | 'fibSpeedFan'
  | 'fibCircles'
  | 'fibSpiral'
  | 'fibSpeedArcs'
  | 'fibWedge'
  | 'pitchfan'
  | 'gannFan'
  | 'gannBox'
  | 'gannSquareFixed'
  | 'gannSquare'
  | 'cyclicLines'
  | 'timeCycles'
  | 'sineLine'
  | 'elliottImpulse'
  | 'elliottCorrection'
  | 'elliottTriangle'
  | 'elliottDoubleCombo'
  | 'elliottTripleCombo'
  | 'headAndShoulders'
  | 'xabcd'
  | 'cypher'
  | 'abcd'
  | 'trianglePattern'
  | 'threeDrives'
  | 'rectangle'
  | 'ellipse'
  | 'triangle'
  | 'brush'
  | 'polyline'
  | 'rotatedRectangle'
  | 'arrowMarker'
  | 'circle'
  | 'arc'
  | 'curve'
  | 'doubleCurve'
  | 'sector'
  | 'text'
  | 'callout'
  | 'priceLabel'
  | 'marker'
  | 'longPosition'
  | 'shortPosition'
  | 'measure'
  | 'priceRange'
  | 'dateRange'

/**
 * A marker's shape. `arrowUp` sits below its point pointing up at it,
 * `arrowDown` above pointing down, `circle` on it, `flag` on a pole above it.
 */
export type MarkerShape = 'arrowUp' | 'arrowDown' | 'circle' | 'flag'

/**
 * An anchor in data space, so drawings stay put across pan/zoom, history
 * backfill, and interval switches.
 */
export interface AnnotationPoint {
  time: UTCTimestamp
  price: number
}

export type LineStyle = 'solid' | 'dashed' | 'dotted'

/** Which ends of a line: `start` is at its first point, `end` at its second. */
export type LineEnds = 'none' | 'start' | 'end' | 'both'

/**
 * Where a pitchfork's median line starts, from pivot A and reactions B and C:
 * `original` at A, `schiff` at A's time halfway to B's price, `modifiedSchiff`
 * halfway between A and B. Those three run through the middle of B and C;
 * `inside` starts halfway between A and B and runs through C.
 */
export type PitchforkStyle = 'original' | 'schiff' | 'modifiedSchiff' | 'inside'

export interface AnnotationStyle {
  /**
   * Line color (text: the text color; callout and price label: the box).
   * Default: the theme's line color (text: axis text color; arrows: the
   * theme's up/down color).
   */
  color?: string
  /** Default 2 for lines, 1 for shapes, channels, Fibonacci levels, and Gann rays. */
  lineWidth?: number
  lineStyle?: LineStyle
  /** Shape fill or text background. Default: the line color, translucent (text: none). */
  fillColor?: string
  /** Text size in px. Default 14 for `text` and `callout`, the theme's font size otherwise. */
  fontSize?: number
  /** CSS font family. Default: the theme's. */
  fontFamily?: string
  bold?: boolean
  italic?: boolean
  /** Caption/label color. Default: the line color (callout and price label: white). */
  textColor?: string
  /** Trend line, trend angle, channels, and Fib channel: run past these ends to the pane's edge. Default none. */
  extend?: LineEnds
  /** Trend line, trend angle, polyline, curve, and double curve: arrowheads on these ends. Default none. */
  arrow?: LineEnds
  /** Trend line: show the price change, bar count, and elapsed time. Default false. */
  showStats?: boolean
  /** Pitchfork: where its median line starts. Default original. */
  pitchfork?: PitchforkStyle
}

/**
 * One drawing, as plain JSON for the host to persist. See
 * {@link AnnotationType} for how many points each type takes.
 */
export interface Annotation {
  id: string
  type: AnnotationType
  points: AnnotationPoint[]
  style: AnnotationStyle
  /** A `text` or `callout` annotation's label; on any other type, a caption beside it. */
  text?: string
  /** A `marker`'s shape. Default `circle`. */
  shape?: MarkerShape
  /** Locked drawings can be selected but not moved or reshaped by pointer. */
  locked?: boolean
  /** Hide this drawing from the chart and keep it in saved drawings. Default false. */
  hidden?: boolean
  /**
   * Level ratios to hide on a drawing with levels (see
   * `Annotations.fibLevels()`). Omit to show every level.
   */
  hiddenLevels?: readonly number[]
  /**
   * Who placed the drawing, e.g. `'ai'`, so the host can replace or clear one
   * source's drawings without touching the rest. The user's have none.
   */
  group?: string
}

/** What `add()`/`load()` accept: an annotation whose id and style are optional. */
export type AnnotationInput = Omit<Annotation, 'id' | 'style'> & {
  id?: string
  style?: AnnotationStyle
}

/**
 * Style and shape a tool starts its drawings with, e.g. a trend line
 * extended past its end (a ray) or an up-arrow marker. See `setTool()`.
 */
export interface ToolPreset {
  style?: AnnotationStyle
  shape?: MarkerShape
}
