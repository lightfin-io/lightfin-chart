import { CURVE_TOOLS } from './curves'
import { CYCLE_TOOLS } from './cycles'
import type { DrawEnv, Resolved, ToolSpec } from './draw'
import { clearLabelBox, fillLabel, labelBox } from './draw'
import { FIB_TOOLS } from './fib'
import { FIB_CURVE_TOOLS } from './fibCurves'
import { GANN_TOOLS } from './gann'
import type { Px } from './geometry'
import { inBox } from './geometry'
import { LABEL_TOOLS } from './labels'
import { LINE_TOOLS } from './lines'
import { MEASURE_TOOLS } from './measure'
import { PATTERN_TOOLS } from './patterns'
import { SHAPE_TOOLS, isClosed } from './shapes'
import type { Annotation, AnnotationType } from './types'

export type { DrawEnv, Resolved, ResolvedStyle, ToolSpec } from './draw'
export { HIT_SLOP, effectiveStyle, labelBox, resolveStyle } from './draw'
export { FIB_EXTENSION_LEVELS, FIB_LEVELS } from './fib'
export { isClosed } from './shapes'

export const TOOLS: Record<AnnotationType, ToolSpec> = {
  ...LINE_TOOLS,
  ...FIB_TOOLS,
  ...FIB_CURVE_TOOLS,
  ...GANN_TOOLS,
  ...CYCLE_TOOLS,
  ...PATTERN_TOOLS,
  ...SHAPE_TOOLS,
  ...CURVE_TOOLS,
  ...LABEL_TOOLS,
  ...MEASURE_TOOLS,
}

/** Paint a drawing and its caption. */
export function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  r: Resolved,
  env: DrawEnv,
): void {
  const spec = TOOLS[r.ann.type]
  clearLabelBox(r.ann)
  spec.draw(ctx, r, env)
  if (r.ann.text) {
    const anchor = spec.caption?.(r, env)
    if (anchor) fillLabel(ctx, r, r.ann.text, anchor)
  }
}

/** Whether `p` grabs a drawing: its shape, or its label as last painted. */
export function hitAnnotation(r: Resolved, p: Px): boolean {
  if (TOOLS[r.ann.type].hit(r, p)) return true
  const box = labelBox(r.ann)
  return !!box && inBox(p, box.a, box.b, 2)
}

/** A drawing's drag handles: its tool's, or one per vertex. */
export function handlesOf(
  ann: Annotation,
): readonly (readonly [number, number])[] {
  const spec = TOOLS[ann.type]
  if (!spec.vertices) return spec.handles
  const n = ann.points.length - (isClosed(ann.points) ? 1 : 0)
  return Array.from({ length: n }, (_, i) => [i, i] as const)
}

/** Where each of a drawing's handles is drawn. */
export function handlePositions(r: Resolved): Px[] {
  const spec = TOOLS[r.ann.type]
  return handlesOf(r.ann).map(
    ([a, b], i) => spec.handleAt?.(r, i) ?? { x: r.px[a]!.x, y: r.px[b]!.y },
  )
}
