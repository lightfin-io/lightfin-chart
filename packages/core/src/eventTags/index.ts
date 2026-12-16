/**
 * @lightfin/core/event-tags — small tags along the bottom of the price pane
 * for scheduled events: earnings (E), dividends (D), or anything
 * the host wants to flag against a time. Built on the core primitive hook,
 * sibling to `/price-lines`.
 *
 * Like the order-intent hook, the library owns only the marker: a
 * click fires `onSelect` with the event and its on-screen position, and the
 * host renders whatever detail popover or modal it likes — TradingView opens
 * an earnings card centered above the tag.
 *
 * The chart asks `getEvents` for the bars on screen (plus the same span of
 * time on each side, so a short pan stays inside the last answer) and asks
 * again when the view leaves that window.
 *
 * ```ts
 * import { addEventTags } from '@lightfin/core/event-tags'
 * const tags = addEventTags(chart, {
 *   getEvents: ({ from, to, signal }) => fetchEvents(from, to, signal),
 *   onSelect: (e, pos) => openMyCard(e, pos.clientPoint),
 * })
 * tags.reload() // ask again, e.g. after a calendar refresh
 * ```
 */
import type { Chart } from '../chart/chart'
import type { PrimitiveHandle, PrimitiveView } from '../chart/primitive'
import type { UTCTimestamp } from '../data/types'
import { EventLoader } from './loader'
import type { EventsRequest } from './loader'

export type { EventsRequest }

/**
 * Badge outline. `house` is a peaked flag, `circle` is round, and
 * `rectangle` has rounded corners.
 */
export type EventTagShape = 'house' | 'circle' | 'rectangle'

/** A scheduled event anchored to a time, shown as a tag at the bottom of the pane. */
export interface ChartEvent {
  /** When the event happens, in Unix seconds UTC (matched to the nearest bar). */
  time: UTCTimestamp
  /**
   * Bold text in the accent color, or white while the tag is selected.
   * Defaults to a bullet.
   */
  symbol?: string
  /**
   * Accent for the stroke, the symbol, and the hover guide. Defaults to the
   * theme's `lineColor`. The badge fill is the theme's `eventTagBg`. A
   * selected tag inverts: accent fill, `eventTagBg` stroke, white symbol.
   */
  symbolColor?: string
  /**
   * `house`, `circle`, or `rectangle`. Defaults to {@link EventTagsOptions.shape},
   * then `house`.
   */
  shape?: EventTagShape
  /** Heading for the host's popover (not drawn by the library). */
  title?: string
  /** Body text for the host's popover (not drawn by the library). */
  body?: string
  /** Any host payload, handed back untouched on select. */
  data?: unknown
}

/** Where a selected tag sits, so the host can place its popover. */
export interface EventTagPosition {
  /** Tag anchor (top-center) in CSS px relative to the chart element. */
  point: { x: number; y: number }
  /** The same anchor in client (viewport) px, e.g. for a `position: fixed` popover. */
  clientPoint: { x: number; y: number }
}

export interface EventTagsOptions {
  /**
   * Fetch events for a time range covering the bars on screen. Called when
   * that range isn't already loaded. May be sync or async. Events outside
   * `[from, to]` are ignored. Return `[]` when the range has none.
   */
  getEvents(
    request: EventsRequest,
  ): Promise<readonly ChartEvent[]> | readonly ChartEvent[]
  /** A tag was clicked or tapped; render the host's detail popover here. */
  onSelect?: (event: ChartEvent, pos: EventTagPosition) => void
  /**
   * The host's detail card. While it is showing (`hidden` is false), an
   * event guide stays visible. An outside press or Escape hides the card.
   */
  card?: HTMLElement
  /** Called along with hiding {@link EventTagsOptions.card}. */
  onDismiss?: () => void
  /** Shape used when an event omits {@link ChartEvent.shape}. Defaults to `house`. */
  shape?: EventTagShape
}

export interface EventTags {
  /**
   * Drop the loaded range and ask again, e.g. after a calendar refresh.
   * The tags stay up until the new result arrives.
   */
  reload(): void
  remove(): void
}

// Tag box: a house, circle, or rounded rectangle sitting just above the time
// axis. Rows stack upward when neighbouring tags would overlap.
const PAD_X = 5
const ROOF_H = 6
// Rectangular part of the house. Taller than the circle and rectangle so the
// letter sits in the body, clear of the bottom edge.
const BODY_H = 20
const HOUSE_H = BODY_H + ROOF_H
const BOX_H = 24
const STROKE = 1.5
// Dark fill left outside the accent stroke, so the silhouette's edge is the
// badge background rather than the accent.
const RIM = 1
const CORNER = 4
const BOTTOM_GAP = 6
const ROW_GAP = 3
// Min horizontal gap (CSS px) between two tags before the later one stacks up.
const MIN_GAP = 2
// How far (CSS px) the pointer may move between press and release and still
// count as a click rather than a drag.
const CLICK_SLOP = 4

interface TagRect {
  event: ChartEvent
  index: number
  symbol: string
  color: string
  shape: EventTagShape
  cx: number
  left: number
  top: number
  width: number
  height: number
}

/** A laid-out tag before its row is given a vertical position. */
interface TagDraft extends Omit<TagRect, 'top'> {
  row: number
}

/**
 * Attach event tags to the main pane. The chart calls `getEvents` for the
 * visible bars and again when that window no longer covers the view.
 * `reload()` asks again; `remove()` detaches the tags.
 */
export function addEventTags(
  chart: Chart,
  options: EventTagsOptions,
): EventTags {
  const { theme } = chart.getOptions()
  const font = `bold ${theme.fontSize + 2}px ${theme.fontFamily}`
  const { card, onDismiss: dismiss } = options
  let events: ChartEvent[] = []
  let selectedIndex = -1
  // Set on pointerDown over a tag; cleared on release. Tracks whether the
  // pointer wandered far enough to be a drag rather than a click.
  let press: { index: number; x: number; y: number; moved: boolean } | null =
    null

  // Current on-screen rectangles, recomputed on demand (cheap — few events)
  // so draw and hit-testing always agree with the live viewport.
  const layout = (main = chart.paneLayout().main): TagRect[] => {
    const measure = measureCtx(font)
    const rowRight: number[] = []
    const rowHeight: number[] = []
    const drafts: TagDraft[] = []
    for (const [index, event] of events.entries()) {
      const cx = chart.timeToCoordinate(event.time)
      if (cx == null) continue
      const symbol = event.symbol || '•'
      const shape = resolveShape(event.shape, options.shape)
      const { width, height } = tagSize(
        shape,
        measure.measureText(symbol).width,
      )
      const left = cx - width / 2
      if (left + width < main.left || left > main.left + main.width) continue
      let row = 0
      while (rowRight[row] != null && rowRight[row]! > left - MIN_GAP) row++
      rowRight[row] = left + width
      rowHeight[row] = Math.max(rowHeight[row] ?? 0, height)
      const color = event.symbolColor || theme.lineColor
      drafts.push({
        event,
        index,
        symbol,
        color,
        shape,
        cx,
        left,
        width,
        height,
        row,
      })
    }
    const rowOffset: number[] = []
    let stacked = 0
    for (let row = 0; row < rowHeight.length; row++) {
      rowOffset[row] = stacked
      stacked += rowHeight[row]! + ROW_GAP
    }
    const floor = main.top + main.height - BOTTOM_GAP
    return drafts.map(d => ({
      ...d,
      // Share a baseline with the rest of the row; a taller badge grows upward.
      top: floor - rowOffset[d.row]! - d.height,
    }))
  }

  const hitTag = (
    point: { x: number; y: number },
    pane = chart.paneLayout().main,
  ): TagRect | undefined => {
    if (
      point.x < pane.left ||
      point.x > pane.left + pane.width ||
      point.y < pane.top ||
      point.y > pane.top + pane.height
    )
      return
    const rects = layout(pane)
    // Topmost (last drawn) first.
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i]!
      if (
        point.x >= r.left &&
        point.x <= r.left + r.width &&
        point.y >= r.top &&
        point.y <= r.top + r.height
      ) {
        return r
      }
    }
  }

  const handle: PrimitiveHandle = chart.attachPrimitive({
    draw: (ctx, view) =>
      drawTags(
        ctx,
        view,
        layout(view.pane),
        font,
        theme.eventTagBg,
        selectedIndex,
      ),
    drawOverlay: (ctx, view) => {
      if (card?.hidden !== false || selectedIndex < 0) return
      const tag = layout(view.pane).find(r => r.index === selectedIndex)
      if (tag && guideFits(tag, view.pane)) drawGuide(ctx, view, tag)
    },
    drawCrosshairTimeLine: (ctx, view, point) => {
      const { pane } = view
      const tag = hitTag(point, pane)
      if (!tag || !guideFits(tag, pane)) return false
      if (tag.index !== selectedIndex || card?.hidden !== false) {
        drawGuide(ctx, view, tag)
      }
      return true
    },
    pointerDown: e => {
      const tag = hitTag(e.point)
      if (!tag) return false
      e.source.preventDefault()
      press = { index: tag.index, x: e.point.x, y: e.point.y, moved: false }
      return true
    },
    pointerMove: (e, dragging) => {
      if (
        press &&
        dragging &&
        (Math.abs(e.point.x - press.x) > CLICK_SLOP ||
          Math.abs(e.point.y - press.y) > CLICK_SLOP)
      ) {
        press.moved = true
      }
    },
    pointerUp: e => {
      const p = press
      press = null
      if (!p || p.moved || e.source.type === 'pointercancel') return
      const tag = hitTag(e.point)
      if (tag?.index !== p.index) return
      if (card) {
        selectedIndex = tag.index
        handle.redraw()
      }
      options.onSelect?.(tag.event, position(chart, tag))
    },
    cursor: e => (hitTag(e.point) ? 'pointer' : null),
  })

  // React and other hosts can open or close the card after the pointer event.
  const cardObserver =
    card &&
    new MutationObserver(() => {
      if (card.hidden) selectedIndex = -1
      handle.redraw()
    })
  if (cardObserver && card)
    cardObserver.observe(card, { attributeFilter: ['hidden'] })

  // Capture phase, so this runs before the chart takes pointer capture on the press.
  const cardOpen = () => (card ? !card.hidden : dismiss != null)
  const closeCard = () => {
    if (card) card.hidden = true
    dismiss?.()
  }
  const onPointerDown = (event: PointerEvent) => {
    if (!cardOpen()) return
    const target = event.target
    if (target instanceof Node && card?.contains(target)) return
    closeCard()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !cardOpen()) return
    event.preventDefault()
    event.stopPropagation()
    closeCard()
  }
  if (card || dismiss) {
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
  }

  const loader = new EventLoader<ChartEvent>(options.getEvents, next => {
    const selected = events[selectedIndex]
    events = next
    selectedIndex = selected ? next.findIndex(e => sameEvent(e, selected)) : -1
    press = null
    // The open card was for an event this answer no longer contains.
    if (selected && selectedIndex < 0 && card && !card.hidden) {
      card.hidden = true
      dismiss?.()
    }
    handle.redraw()
  })
  const offRange = chart.on('visibleRangeChange', range =>
    loader.setVisible(range),
  )
  loader.setVisible(chart.visibleTimeRange())

  return {
    reload: () => loader.reload(),
    remove() {
      offRange()
      loader.dispose()
      cardObserver?.disconnect()
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
      handle.detach()
    },
  }
}

function sameEvent(a: ChartEvent, b: ChartEvent): boolean {
  return (
    a.time === b.time &&
    a.symbol === b.symbol &&
    a.title === b.title &&
    a.body === b.body
  )
}

/** The tag's top-center anchor, in both chart-relative and client coordinates. */
function position(chart: Chart, { cx, top }: TagRect): EventTagPosition {
  const box = chart.element.getBoundingClientRect()
  return {
    point: { x: cx, y: top },
    clientPoint: { x: box.left + cx, y: box.top + top },
  }
}

function drawTags(
  ctx: CanvasRenderingContext2D,
  { pane, dpr }: PrimitiveView,
  rects: TagRect[],
  font: string,
  bg: string,
  selectedIndex: number,
): void {
  ctx.save()
  // Keep tags inside the main pane.
  ctx.beginPath()
  ctx.rect(pane.left, pane.top, pane.width, pane.height)
  ctx.clip()
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = STROKE
  ctx.setLineDash([])
  for (const r of rects) {
    const selected = r.index === selectedIndex
    // Resting: a 1px dark rim, then the accent stroke. Selected: the dark
    // stroke is the border itself, so the rim is not stacked on top of it.
    const strokeInset = selected ? STROKE / 2 : RIM + STROKE / 2
    const fillInset = selected ? STROKE : RIM + STROKE
    tagPath(ctx, r, dpr)
    ctx.fillStyle = bg
    ctx.fill()
    tagPath(ctx, r, dpr, fillInset)
    ctx.fillStyle = selected ? r.color : bg
    ctx.fill()
    tagPath(ctx, r, dpr, strokeInset)
    ctx.strokeStyle = selected ? bg : r.color
    ctx.stroke()
    ctx.fillStyle = selected ? '#fff' : r.color
    ctx.fillText(r.symbol, r.cx, textY(r))
  }
  ctx.restore()
}

function guideFits(tag: TagRect, pane: PrimitiveView['pane']): boolean {
  return (
    tag.cx >= pane.left &&
    tag.cx <= pane.left + pane.width &&
    tag.top > pane.top
  )
}

function drawGuide(
  ctx: CanvasRenderingContext2D,
  { pane, dpr }: PrimitiveView,
  r: TagRect,
): void {
  ctx.save()
  const x = (Math.round(r.cx * dpr) + 0.5) / dpr
  ctx.beginPath()
  ctx.moveTo(x, r.top)
  ctx.lineTo(x, pane.top)
  ctx.strokeStyle = r.color
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.stroke()
  ctx.restore()
}

/** Center of the glyph: the house body, or the middle of a circle or rectangle. */
function textY(r: TagRect): number {
  const mid = r.shape === 'house' ? (ROOF_H + r.height) / 2 : r.height / 2 + 1
  return r.top + mid
}

function tagPath(
  ctx: CanvasRenderingContext2D,
  r: TagRect,
  dpr: number,
  inset = 0,
): void {
  const width = r.width - inset * 2
  const height = r.height - inset * 2
  if (width <= 0 || height <= 0) {
    ctx.beginPath()
    return
  }
  const left = r.left + inset
  const top = r.top + inset
  if (r.shape === 'circle') {
    const snap = (v: number) => Math.round(v * dpr) / dpr
    ctx.beginPath()
    ctx.arc(
      snap(r.cx),
      snap(r.top + r.height / 2),
      snap(width / 2),
      0,
      Math.PI * 2,
    )
    return
  }
  if (r.shape === 'rectangle') {
    roundRectPath(ctx, left, top, width, height, CORNER - inset, dpr)
    return
  }
  housePath(ctx, left, top, width, height, dpr)
}

function resolveShape(
  eventShape: EventTagShape | undefined,
  fallback: EventTagShape | undefined,
): EventTagShape {
  if (
    eventShape === 'house' ||
    eventShape === 'circle' ||
    eventShape === 'rectangle'
  )
    return eventShape
  if (fallback === 'circle' || fallback === 'rectangle') return fallback
  return 'house'
}

/**
 * A circle grows to stay round. A house or rounded rectangle stays one row
 * tall and widens for the label.
 */
function tagSize(
  shape: EventTagShape,
  textWidth: number,
): { width: number; height: number } {
  const width = Math.max(BOX_H, textWidth + PAD_X * 2)
  if (shape === 'circle') return { width, height: width }
  if (shape === 'house') return { width, height: HOUSE_H }
  return { width, height: BOX_H }
}

/** A device-pixel-snapped rounded rectangle. */
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  dpr: number,
): void {
  const snap = (v: number) => Math.round(v * dpr) / dpr
  const left = snap(x)
  const top = snap(y)
  const width = snap(x + w) - left
  const height = snap(y + h) - top
  ctx.beginPath()
  ctx.roundRect(
    left,
    top,
    width,
    height,
    Math.min(Math.max(0, radius), width / 2, height / 2),
  )
}

/** A device-pixel-snapped house with a peaked roof and a flat base. */
function housePath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  dpr: number,
): void {
  const snap = (v: number) => Math.round(v * dpr) / dpr
  const left = snap(x)
  const right = snap(x + w)
  const eaves = snap(y + ROOF_H)
  const bottom = snap(y + h)
  ctx.beginPath()
  ctx.moveTo(snap(x + w / 2), snap(y))
  ctx.lineTo(right, eaves)
  ctx.lineTo(right, bottom)
  ctx.lineTo(left, bottom)
  ctx.lineTo(left, eaves)
  ctx.closePath()
}

/** A detached canvas 2D context for text measurement only. */
let shared: CanvasRenderingContext2D | null = null
function measureCtx(font: string): CanvasRenderingContext2D {
  shared ??= document.createElement('canvas').getContext('2d')!
  shared.font = font
  return shared
}
