// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

import type { Chart } from '../chart/chart'
import { DEFAULT_THEME } from '../chart/options'
import type { ChartPointerEvent, ChartPrimitive } from '../chart/primitive'
import type { Bar } from '../data/types'
import { Series } from '../series/series'
import { Annotations } from './annotations'
import { distToSegment, fitCloses } from './geometry'
import type { AnnotationsOptions } from './index'
import { formatDuration } from './measure'
import {
  TOOLS,
  drawAnnotation,
  handlePositions,
  hitAnnotation,
  resolveStyle,
} from './tools'
import type { Annotation, AnnotationInput } from './types'
import { validateAnnotation } from './validate'

/**
 * A stand-in for the chart's coordinate API: 1-minute bars 10px apart
 * (x = time / 6) and 10px per price unit (y = 1000 - price * 10).
 */
function setup(
  bars: Bar[] = [],
  options: AnnotationsOptions = { persistence: false },
) {
  const element = document.createElement('div')
  document.body.append(element)
  let primitive: ChartPrimitive | null = null
  const series = new Series()
  series.setData(bars)
  const chart = {
    element,
    instrument: () => null,
    getSeries: () => series,
    attachPrimitive(p: ChartPrimitive) {
      primitive = p
      return { redraw: () => {}, detach: () => (primitive = null) }
    },
    timeToCoordinate: (t: number) => t / 6,
    coordinateToTime: (x: number) => Math.round(x / 10) * 60,
    priceToCoordinate: (p: number) => 1000 - p * 10,
    coordinateToPrice: (y: number) => (1000 - y) / 10,
    timeScale: () => ({ barWidth: 10 }),
    paneLayout: () => ({
      main: { left: 0, top: 0, width: 2000, height: 1000 },
      panes: [],
    }),
    getOptions: () => ({ theme: DEFAULT_THEME, priceAxisWidth: 64 }),
    formatPrice: (p: number) => p.toFixed(2),
  }
  const drawings = new Annotations(chart as unknown as Chart, options)
  const changes = vi.fn()
  drawings.on('change', changes)
  const p = () => primitive!
  return {
    element,
    drawings,
    changes,
    down: (x: number, y: number, source?: Partial<PointerEvent>) =>
      p().pointerDown!(pointer(x, y, source)),
    move: (x: number, y: number, dragging = true) =>
      p().pointerMove!(pointer(x, y), dragging),
    up: (x: number, y: number) => p().pointerUp!(pointer(x, y)),
    cursor: (x: number, y: number) => p().cursor!(pointer(x, y)),
    draw: (ctx: CanvasRenderingContext2D, overlayCtx = ctx) => {
      const view = { pane: chart.paneLayout().main, dpr: 1 }
      p().draw!(ctx, view)
      p().drawOverlay!(overlayCtx, view)
    },
    detached: () => primitive === null,
  }
}

function pointer(
  x: number,
  y: number,
  source?: Partial<PointerEvent>,
): ChartPointerEvent {
  return {
    point: { x, y },
    time: Math.round(x / 10) * 60,
    price: (1000 - y) / 10,
    inMainPane: y <= 1000,
    source: { preventDefault() {}, ...source } as PointerEvent,
  }
}

// 6px per character. Record label text and skip other canvas operations.
function canvas() {
  const fillText = vi.fn()
  const ctx = new Proxy(
    { fillText, measureText: (s: string) => ({ width: s.length * 6 }) },
    {
      get: (target, key) =>
        key in target ? target[key as keyof typeof target] : () => {},
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D
  return { ctx, fillText }
}

const trendline = (
  points: [number, number, number, number],
): Omit<Annotation, 'id' | 'style'> => ({
  type: 'trendline',
  points: [
    { time: points[0], price: points[1] },
    { time: points[2], price: points[3] },
  ],
})

describe('drawing persistence', () => {
  const drawing: AnnotationInput = {
    id: 'level',
    type: 'hline',
    points: [{ time: 60, price: 10 }],
  }

  it('restores drawings by default and supports opting out', () => {
    const first = setup([], {}).drawings
    first.add(drawing)
    const saved = first.toJSON()
    first.dispose()

    const restored = setup([], {}).drawings
    try {
      expect(restored.toJSON()).toEqual(saved)
      const inMemory = setup().drawings
      expect(inMemory.toJSON()).toEqual([])
      inMemory.add({ ...drawing, id: 'in-memory' })
      inMemory.dispose()
      const remounted = setup([], {}).drawings
      expect(remounted.toJSON()).toEqual(saved)
      remounted.dispose()
    } finally {
      restored.clear()
      restored.dispose()
    }
  })

  it('reports invalid stored drawings and saves the next edit', async () => {
    const key = 'test:drawings'
    const stored = JSON.stringify([drawing, { type: 'hline', points: [] }])
    localStorage.setItem(key, stored)
    const onPersistenceError = vi.fn()
    const { drawings } = setup([], {
      persistenceKey: key,
      onPersistenceError,
    })
    try {
      await drawings.ready
      expect(drawings.toJSON()).toEqual([])
      expect(localStorage.getItem(key)).toBe(stored)
      expect(onPersistenceError).toHaveBeenCalledWith(expect.any(Error), 'load')

      drawings.add(drawing)
      expect(JSON.parse(localStorage.getItem(key)!)).toEqual(drawings.toJSON())
    } finally {
      drawings.dispose()
      localStorage.removeItem(key)
    }
  })

  it('keeps edits made during a load and saves the latest list after a failed write', async () => {
    let finishLoad!: (saved: AnnotationInput[]) => void
    const read = new Promise<AnnotationInput[]>(resolve => {
      finishLoad = resolve
    })
    let failWrite!: (error: Error) => void
    const write = new Promise<void>((_, reject) => {
      failWrite = reject
    })
    const save =
      vi.fn<(snapshot: readonly Annotation[]) => void | Promise<void>>()
    save.mockReturnValueOnce(write)
    const onPersistenceError = vi.fn()
    const { drawings } = setup([], {
      persistence: { load: () => read, save },
      onPersistenceError,
    })
    drawings.add(drawing)
    expect(save).not.toHaveBeenCalled()
    finishLoad([{ ...drawing, id: 'old' }])
    await drawings.ready
    expect(save).toHaveBeenCalledWith(drawings.toJSON())
    expect(drawings.get('old')).toBeNull()

    drawings.clear()
    drawings.undo()
    expect(save).toHaveBeenCalledTimes(1)
    const error = new Error('Store unavailable')
    failWrite(error)
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    expect(onPersistenceError).toHaveBeenCalledWith(error, 'save')
    expect(save).toHaveBeenLastCalledWith(drawings.toJSON())
    drawings.dispose()
  })
})

describe('Annotations', () => {
  it('paints the ruler on the overlay only and clears it on release', () => {
    const t = setup()
    const series = canvas()
    const overlay = canvas()
    expect(t.down(100, 500, { shiftKey: true, button: 0 })).toBe(true)
    t.move(200, 400)
    t.draw(series.ctx, overlay.ctx)
    expect(series.fillText).not.toHaveBeenCalled()
    expect(overlay.fillText).toHaveBeenCalledWith(
      '+10.00 (+20.00%)',
      expect.any(Number),
      expect.any(Number),
    )
    expect(overlay.fillText).toHaveBeenCalledWith(
      '10 bars, 10m',
      expect.any(Number),
      expect.any(Number),
    )
    overlay.fillText.mockClear()
    t.up(200, 400)
    t.draw(series.ctx, overlay.ctx)
    expect(overlay.fillText).not.toHaveBeenCalled()
    expect(t.drawings.toJSON()).toEqual([])
    expect(t.drawings.canUndo).toBe(false)
    expect(t.changes).not.toHaveBeenCalled()
  })

  it('draws a two-point tool by dragging, then returns to the cursor', () => {
    const t = setup()
    t.drawings.setTool('trendline')
    expect(t.cursor(0, 0)).toBe('crosshair')
    expect(t.down(100, 500)).toBe(true)
    t.move(200, 400)
    t.up(200, 400)

    const [line] = t.drawings.list()
    expect(line!.type).toBe('trendline')
    expect(line!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1200, price: 60 },
    ])
    expect(t.drawings.tool).toBeNull()
    expect(t.drawings.selected).toBe(line!.id)
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('places the second point with a second click when the first press did not move', () => {
    const t = setup()
    t.drawings.setTool('rectangle')
    t.down(100, 500)
    t.up(100, 500)
    expect(t.drawings.list()).toHaveLength(0)
    t.move(300, 300, false) // hover preview
    t.down(300, 300)
    t.up(300, 300)
    expect(t.drawings.list()[0]!.points[1]).toEqual({ time: 1800, price: 70 })
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('places one-point tools on a single press', () => {
    const t = setup()
    t.drawings.setTool('hline')
    t.down(100, 450)
    expect(t.drawings.list()[0]).toMatchObject({
      type: 'hline',
      points: [{ time: 600, price: 55 }],
    })
  })

  it('Escape cancels a drawing in progress', () => {
    const t = setup()
    t.drawings.setTool('fib')
    t.down(100, 500)
    t.up(100, 500)
    t.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(t.drawings.tool).toBeNull()
    t.down(300, 300)
    expect(t.drawings.list()).toHaveLength(0)
  })

  it('drags a drawing by whole bars, free in price, emitting one change', () => {
    const t = setup()
    t.drawings.add(trendline([600, 50, 1200, 60]))
    t.changes.mockClear()
    // The line runs (100,500) → (200,400); grab its midpoint.
    expect(t.down(150, 450)).toBe(true)
    t.move(173, 440)
    t.move(174, 440)
    t.up(174, 440)
    expect(t.drawings.list()[0]!.points).toEqual([
      { time: 600 + 120, price: 51 },
      { time: 1200 + 120, price: 61 },
    ])
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it("drags only one point by the selected drawing's handle", () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.select(id)
    t.down(201, 401) // the second point's handle
    t.move(300, 300)
    t.up(300, 300)
    expect(t.drawings.get(id)!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1800, price: 70 },
    ])
  })

  it('deselects on a press over empty space and lets it pan', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.select(id)
    expect(t.cursor(150, 450)).toBe('pointer')
    expect(t.down(900, 100)).toBe(false)
    expect(t.drawings.selected).toBeNull()

    // A press in an indicator sub-pane deselects too.
    t.drawings.select(id)
    expect(t.down(150, 1100)).toBe(false)
    expect(t.drawings.selected).toBeNull()
  })

  it('Delete removes the selected drawing', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.select(id)
    t.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }))
    expect(t.drawings.list()).toHaveLength(0)
    expect(t.drawings.selected).toBeNull()
  })

  it('edits a new text label in place, dropping it when left empty', () => {
    const t = setup()
    t.drawings.setTool('text')
    t.down(100, 500)
    const input = t.element.querySelector('textarea')!
    input.value = 'Breakout'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(t.drawings.list()[0]).toMatchObject({
      type: 'text',
      text: 'Breakout',
    })
    expect(t.element.querySelector('textarea')).toBeNull()

    t.drawings.setTool('text')
    t.down(300, 300)
    t.element
      .querySelector('textarea')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(t.drawings.list()).toHaveLength(1)
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('round-trips through JSON and validates point counts', () => {
    const t = setup()
    t.drawings.add({
      ...trendline([600, 50, 1200, 60]),
      style: { color: 'red' },
    })
    t.drawings.add({ type: 'vline', points: [{ time: 60, price: 1 }] })
    const json = JSON.parse(JSON.stringify(t.drawings.toJSON()))

    const u = setup()
    u.drawings.load(json)
    expect(u.drawings.list()).toEqual(json)
    expect(u.changes).not.toHaveBeenCalled()
    expect(() =>
      u.drawings.add({ type: 'fib', points: [{ time: 0, price: 1 }] }),
    ).toThrow(/2 point/)
  })

  it("replaces one group's drawings in a single change, leaving the rest", () => {
    const t = setup()
    const mine = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.replace('ai', [
      { type: 'hline', points: [{ time: 60, price: 40 }], text: 'Support' },
    ])
    const old = t.drawings.list('ai')[0]!.id
    t.drawings.select(old)
    t.changes.mockClear()

    const ids = t.drawings.replace('ai', [
      { id: 'r1', type: 'hline', points: [{ time: 60, price: 70 }] },
      {
        type: 'marker',
        shape: 'arrowUp',
        points: [{ time: 120, price: 45 }],
      },
    ])
    expect(t.changes).toHaveBeenCalledTimes(1)
    expect(ids[0]).toBe('r1')
    expect(t.drawings.list('ai').map(a => a.id)).toEqual(ids)
    expect(t.drawings.list('ai').every(a => a.group === 'ai')).toBe(true)
    expect(t.drawings.get(mine)).not.toBeNull()
    expect(t.drawings.selected).toBeNull()

    t.drawings.clear('ai')
    expect(t.drawings.list().map(a => a.id)).toEqual([mine])
  })

  it('rejects a malformed batch whole, naming each problem by position', () => {
    const t = setup()
    t.drawings.replace('ai', [
      { type: 'vline', points: [{ time: 60, price: 1 }] },
    ])
    const before = t.drawings.list()
    expect(() =>
      t.drawings.replace('ai', [
        { type: 'hline', points: [{ time: 60, price: 1 }] },
        { type: 'hline', points: [{ time: 60, price: NaN }] },
        { type: 'hexagon' as 'marker', points: [] },
      ]),
    ).toThrow(
      /\[1\] points\[0\]\.price must be a finite number; \[2\] type must be one of/,
    )
    expect(t.drawings.list()).toEqual(before)
  })

  it('keeps ids unique', () => {
    const t = setup()
    t.drawings.add({ ...trendline([0, 1, 60, 2]), id: 'a' })
    expect(() =>
      t.drawings.add({ ...trendline([0, 1, 60, 2]), id: 'a' }),
    ).toThrow(/id "a" is already in use/)
    expect(() =>
      t.drawings.load([
        { ...trendline([0, 1, 60, 2]), id: 'b' },
        { ...trendline([0, 1, 60, 2]), id: 'b' },
      ]),
    ).toThrow(/\[1\] id "b"/)
    // Replacing a group may reuse its own ids, not another's.
    t.drawings.replace('ai', [{ ...trendline([0, 1, 60, 2]), id: 'c' }])
    t.drawings.replace('ai', [{ ...trendline([0, 1, 60, 2]), id: 'c' }])
    expect(() =>
      t.drawings.replace('ai', [{ ...trendline([0, 1, 60, 2]), id: 'a' }]),
    ).toThrow(/already in use/)
  })

  it('validates updates, which cannot retarget a drawing', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.update(id, { text: 'Uptrend', style: { color: 'lime' } })
    expect(t.drawings.get(id)).toMatchObject({
      text: 'Uptrend',
      style: { color: 'lime' },
    })
    expect(() => t.drawings.update(id, { style: { lineWidth: -1 } })).toThrow(
      /style\.lineWidth/,
    )
    t.drawings.update(id, { type: 'hline', group: 'x' } as never)
    expect(t.drawings.get(id)).toMatchObject({ type: 'trendline' })
    expect(t.drawings.get(id)!.group).toBeUndefined()
  })

  it('returns copies, so callers cannot mutate drawings behind its back', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.get(id)!.points[0]!.price = 999
    expect(t.drawings.get(id)!.points[0]!.price).toBe(50)
  })

  it('detaches from the chart on dispose', () => {
    const t = setup()
    t.drawings.dispose()
    expect(t.detached()).toBe(true)
    expect(t.element.hasAttribute('tabindex')).toBe(false)
  })
})

const key = (el: HTMLElement, init: KeyboardEventInit) =>
  el.dispatchEvent(new KeyboardEvent('keydown', init))

describe('Annotations: placing tools', () => {
  it('places a three-point tool by a drag, then a click', () => {
    const t = setup()
    t.drawings.setTool('channel')
    t.down(100, 500)
    t.move(200, 400)
    t.up(200, 400)
    expect(t.drawings.list()).toHaveLength(0)
    t.move(150, 300, false)
    t.down(150, 300)
    t.up(150, 300)
    expect(t.drawings.list()[0]).toMatchObject({
      type: 'channel',
      points: [
        { time: 600, price: 50 },
        { time: 1200, price: 60 },
        { time: 900, price: 70 },
      ],
    })
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('places a three-point tool by three clicks', () => {
    const t = setup()
    t.drawings.setTool('triangle')
    for (const [x, y] of [
      [100, 500],
      [200, 400],
      [300, 500],
    ] as const) {
      t.down(x, y)
      t.up(x, y)
    }
    expect(t.drawings.list()[0]!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1200, price: 60 },
      { time: 1800, price: 50 },
    ])
  })

  it('places a disjoint channel in three clicks, copying the first border from the third', () => {
    const t = setup()
    t.drawings.setTool('disjointChannel')
    t.down(100, 500)
    t.move(200, 400)
    t.up(200, 400)
    t.move(150, 300, false)
    t.down(150, 300)
    t.up(150, 300)
    expect(t.drawings.list()[0]!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1200, price: 60 },
      { time: 900, price: 70 },
      { time: 1500, price: 80 },
    ])
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('places a position with one click, target twice as far as the stop', () => {
    const t = setup()
    t.drawings.setTool('longPosition')
    t.down(100, 500)
    t.up(100, 500)
    expect(t.drawings.list()[0]!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1320, price: 58 },
      { time: 600, price: 46 },
    ])
    t.drawings.setTool('shortPosition')
    t.down(100, 500)
    expect(t.drawings.list()[1]!.points.map(p => p.price)).toEqual([50, 42, 54])
  })

  it('places a fixed Gann square square on screen and keeps its price per bar', () => {
    const t = setup()
    t.drawings.setTool('gannSquareFixed')
    t.down(100, 500)
    t.move(200, 450)
    t.up(200, 450)
    // 10 bars right and above: 10 bars × 1 price unit per 10px.
    const [square] = t.drawings.list()
    expect(square!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1200, price: 60 },
    ])

    t.drawings.update(square!.id, {
      points: [
        { time: 600, price: 50 },
        { time: 1200, price: 80 },
      ],
    })
    t.drawings.select(square!.id)
    t.down(200, 200)
    t.move(300, 210)
    t.up(300, 210)
    // 3 per bar, now over 20 bars.
    expect(t.drawings.get(square!.id)!.points[1]).toEqual({
      time: 1800,
      price: 110,
    })
    t.down(100, 500)
    t.move(100, 900)
    t.up(100, 900)
    // Dragged straight down, the first corner stays 20 bars × 3 below the second.
    expect(t.drawings.get(square!.id)!.points[0]).toEqual({
      time: 600,
      price: 50,
    })
  })

  it('records a brush stroke along a drag, and draws nothing on a click', () => {
    const t = setup()
    t.drawings.setTool('brush')
    t.down(100, 500)
    t.move(101, 500) // under the sampling step
    t.move(110, 500)
    t.move(120, 505)
    t.up(120, 505)
    const [stroke] = t.drawings.list()
    expect(stroke!.type).toBe('brush')
    expect(stroke!.points).toHaveLength(3)

    t.drawings.setTool('brush')
    t.down(300, 300)
    t.up(300, 300)
    expect(t.drawings.list()).toHaveLength(1)
    expect(t.drawings.tool).toBe('brush')
  })

  it('places a polyline a click per vertex until its last vertex is clicked again', () => {
    const t = setup()
    t.drawings.setTool('polyline')
    for (const [x, y] of [
      [100, 500],
      [200, 400],
      [300, 450],
    ] as const) {
      t.down(x, y)
      t.up(x, y)
      t.move(x + 50, y, false)
    }
    expect(t.drawings.list()).toHaveLength(0)
    // The second press of a double-click lands on the vertex just placed.
    t.down(302, 451)
    expect(t.drawings.list()[0]!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1200, price: 60 },
      { time: 1800, price: 55 },
    ])
    expect(t.drawings.tool).toBeNull()
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('closes a polyline on its first vertex, and keeps it closed while that vertex is dragged', () => {
    const t = setup()
    t.drawings.setTool('polyline')
    for (const [x, y] of [
      [100, 500],
      [200, 400],
      [300, 500],
      [100, 500],
    ] as const) {
      t.down(x, y)
      t.up(x, y)
    }
    const [shape] = t.drawings.list()
    expect(shape!.points).toHaveLength(4)
    expect(shape!.points[3]).toEqual(shape!.points[0])
    // Inside the closed outline grabs it.
    t.drawings.select(null)
    expect(t.cursor(200, 470)).toBe('pointer')

    t.drawings.select(shape!.id)
    t.down(100, 500)
    t.move(100, 600)
    t.up(100, 600)
    const moved = t.drawings.get(shape!.id)!.points
    expect(moved[0]).toEqual({ time: 600, price: 40 })
    expect(moved[3]).toEqual(moved[0])
  })

  it('finishes a polyline on Enter, drops one with a single vertex, and starts one with a drag', () => {
    const t = setup()
    t.drawings.setTool('polyline')
    t.down(100, 500)
    t.move(200, 400)
    t.up(200, 400)
    t.move(300, 450, false)
    key(t.element, { key: 'Enter' })
    expect(t.drawings.list()[0]!.points).toEqual([
      { time: 600, price: 50 },
      { time: 1200, price: 60 },
    ])

    t.drawings.setTool('polyline')
    t.down(100, 500)
    t.up(100, 500)
    key(t.element, { key: 'Enter' })
    expect(t.drawings.list()).toHaveLength(1)
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('finishes a polyline at its most vertices', () => {
    const t = setup()
    const most = TOOLS.polyline.vertices!
    t.drawings.setTool('polyline')
    for (let i = 0; i < most; i++) {
      t.down(100 + i * 20, 500)
      t.up(100 + i * 20, 500)
    }
    expect(t.drawings.list()[0]!.points).toHaveLength(most)
  })

  it('starts drawings from the tool preset', () => {
    const t = setup()
    const ray = { style: { extend: 'end' as const } }
    t.drawings.setTool('trendline', ray)
    expect(t.drawings.toolPreset).toBe(ray)
    t.down(100, 500)
    t.up(200, 400)
    const [line] = t.drawings.list()
    expect(line!.style).toEqual({ extend: 'end' })
    t.drawings.select(null)
    // Past the second point, along the ray.
    expect(t.cursor(300, 300)).toBe('pointer')

    t.drawings.setTool('marker', { shape: 'flag' })
    t.down(400, 400)
    expect(t.drawings.list()[1]).toMatchObject({ shape: 'flag', style: {} })
  })

  it('keeps a sticky tool armed and leaves the new drawings unselected', () => {
    const t = setup()
    t.drawings.setStickyTool(true)
    t.drawings.setTool('hline')
    t.down(100, 400)
    t.down(100, 450)
    expect(t.drawings.list()).toHaveLength(2)
    expect(t.drawings.tool).toBe('hline')
    expect(t.drawings.selected).toBeNull()
    key(t.element, { key: 'Escape' })
    expect(t.drawings.tool).toBeNull()
  })

  it('opens a callout for its text once placed, dropping it when left empty', () => {
    const t = setup()
    t.drawings.setTool('callout')
    t.down(100, 500)
    t.up(200, 400)
    const input = t.element.querySelector('textarea')!
    input.value = 'Breakout\nconfirmed'
    key(input, { key: 'Enter' })
    expect(t.drawings.list()[0]).toMatchObject({
      type: 'callout',
      text: 'Breakout\nconfirmed',
    })
    expect(t.changes).toHaveBeenCalledTimes(1)

    t.drawings.setTool('callout')
    t.down(300, 300)
    t.up(300, 300)
    t.down(400, 300)
    key(t.element.querySelector('textarea')!, { key: 'Escape' })
    expect(t.drawings.list()).toHaveLength(1)
    expect(t.changes).toHaveBeenCalledTimes(1)
  })
})

describe('Annotations: editing', () => {
  it('undoes and redoes changes, by API and keyboard', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.update(id, { style: { color: 'red' } })
    t.drawings.remove(id)
    expect(t.drawings.canUndo).toBe(true)

    expect(t.drawings.undo()).toBe(true)
    expect(t.drawings.get(id)!.style).toEqual({ color: 'red' })
    key(t.element, { key: 'z', ctrlKey: true })
    expect(t.drawings.get(id)!.style).toEqual({})
    key(t.element, { key: 'Z', metaKey: true, shiftKey: true })
    expect(t.drawings.get(id)!.style).toEqual({ color: 'red' })
    expect(t.drawings.redo()).toBe(true)
    expect(t.drawings.list()).toHaveLength(0)
    expect(t.drawings.redo()).toBe(false)

    t.drawings.undo()
    t.drawings.undo()
    t.drawings.undo()
    expect(t.drawings.list()).toHaveLength(0)
    expect(t.drawings.canUndo).toBe(false)
    expect(t.drawings.canRedo).toBe(true)

    // A new change drops the redo steps; loading starts over.
    t.drawings.add(trendline([0, 1, 60, 2]))
    expect(t.drawings.canRedo).toBe(false)
    t.drawings.load([])
    expect(t.drawings.canUndo).toBe(false)
  })

  it('clones a drawing beside the original, selected and on top', () => {
    const t = setup()
    const id = t.drawings.add({
      ...trendline([600, 50, 1200, 60]),
      group: 'ai',
      locked: true,
      text: 'Trend',
    })
    const twin = t.drawings.clone(id)!
    expect(t.drawings.selected).toBe(twin)
    const copy = t.drawings.list().at(-1)!
    expect(copy).toMatchObject({ id: twin, text: 'Trend', type: 'trendline' })
    expect(copy.group).toBeUndefined()
    expect(copy.locked).toBeUndefined()
    // 16px: two bars right (10px each, rounded), 1.6 lower in price.
    expect(copy.points[0]!.time).toBe(720)
    expect(copy.points[0]!.price).toBeCloseTo(48.4)
  })

  it('reorders drawings front and back', () => {
    const t = setup()
    const a = t.drawings.add(trendline([0, 1, 60, 2]))
    const b = t.drawings.add(trendline([0, 1, 60, 2]))
    t.drawings.sendToBack(b)
    expect(t.drawings.list().map(x => x.id)).toEqual([b, a])
    t.drawings.bringToFront(b)
    expect(t.drawings.list().map(x => x.id)).toEqual([a, b])
  })

  it('selects a locked drawing without moving it', () => {
    const t = setup()
    const id = t.drawings.add({
      ...trendline([600, 50, 1200, 60]),
      locked: true,
    })
    t.changes.mockClear()
    expect(t.down(150, 450)).toBe(true)
    t.move(250, 350)
    t.up(250, 350)
    expect(t.drawings.selected).toBe(id)
    expect(t.drawings.get(id)!.points[0]).toEqual({ time: 600, price: 50 })

    t.drawings.update(id, { locked: false })
    t.drawings.setLocked(true)
    t.down(150, 450)
    t.move(250, 350)
    t.up(250, 350)
    expect(t.drawings.get(id)!.points[0]).toEqual({ time: 600, price: 50 })
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('hides every drawing, and shows them again when a tool is armed', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.select(id)
    t.drawings.setVisible(false)
    expect(t.drawings.selected).toBeNull()
    expect(t.down(150, 450)).toBe(false)
    t.drawings.setTool('hline')
    expect(t.drawings.visible).toBe(true)
  })

  it('hides only the chosen drawing, including its price badge and hit area', () => {
    const t = setup()
    const { drawings } = t
    const id = drawings.add({
      type: 'hline',
      points: [{ time: 600, price: 50 }],
    })
    const other = drawings.add({
      type: 'hline',
      points: [{ time: 600, price: 60 }],
    })
    drawings.select(id)
    t.changes.mockClear()
    drawings.update(id, { hidden: true })
    expect(drawings.selected).toBeNull()
    expect(t.changes).toHaveBeenCalledTimes(1)
    drawings.select(id)
    drawings.editText(id)
    expect(drawings.selected).toBeNull()
    expect(t.element.querySelector('textarea')).toBeNull()

    drawings.setVisible(false)
    drawings.setVisible(true)
    const canvas = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      setLineDash: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
    }
    t.draw(canvas as unknown as CanvasRenderingContext2D)
    expect(canvas.stroke).toHaveBeenCalledTimes(1)
    expect(canvas.fillText).toHaveBeenCalledExactlyOnceWith('60.00', 2006, 400)
    expect(t.cursor(150, 500)).toBeNull()
    expect(t.down(150, 500)).toBe(false)
    expect(t.down(150, 400)).toBe(true)
    expect(drawings.selected).toBe(other)
  })

  it('restores individual visibility from JSON and through undo and redo', () => {
    const t = setup()
    const { drawings } = t
    const id = drawings.add({ ...trendline([600, 50, 1200, 60]), hidden: true })
    drawings.load(JSON.parse(JSON.stringify(drawings.toJSON())))
    expect(drawings.get(id)?.hidden).toBe(true)

    drawings.update(id, { hidden: false })
    expect(drawings.get(id)?.hidden).toBeUndefined()
    expect(t.down(150, 450)).toBe(true)
    expect(drawings.selected).toBe(id)
    expect(drawings.undo()).toBe(true)
    expect(drawings.selected).toBeNull()
    expect(drawings.get(id)?.hidden).toBe(true)
    expect(drawings.redo()).toBe(true)
    expect(t.cursor(150, 450)).toBe('pointer')
  })

  it('validates and preserves hidden Fibonacci ratios across copies and saves', () => {
    const { drawings } = setup()
    const id = drawings.add({ ...trendline([600, 10, 1200, 50]), type: 'fib' })
    const hiddenLevels = [0.5]
    drawings.update(id, { hiddenLevels })
    hiddenLevels.push(0.618)
    expect(() =>
      drawings.update(id, { hiddenLevels: [1.618, 0.5, 0.5] }),
    ).toThrow(/hiddenLevels\[0\].*hiddenLevels\[2\]/)
    expect(drawings.get(id)?.hiddenLevels).toEqual([0.5])
    const clone = drawings.clone(id)!
    expect(drawings.get(clone)?.hiddenLevels).toEqual([0.5])

    const saved = drawings.toJSON()
    expect(saved[0]?.hiddenLevels).not.toBe(drawings.get(id)?.hiddenLevels)
    drawings.load(JSON.parse(JSON.stringify(saved)))
    expect(drawings.get(id)?.hiddenLevels).toEqual([0.5])
    drawings.update(id, { hiddenLevels: [] })
    expect(drawings.get(id)?.hiddenLevels).toBeUndefined()
    expect(drawings.undo()).toBe(true)
    expect(drawings.get(id)?.hiddenLevels).toEqual([0.5])
  })

  it('clears the selection when a group replaces it with a hidden drawing', () => {
    const t = setup()
    const { drawings } = t
    const line = { ...trendline([600, 50, 1200, 60]), id: 'line' }
    drawings.replace('ai', [line])
    t.down(150, 450)
    t.move(160, 440)
    t.changes.mockClear()
    drawings.replace('ai', [{ ...line, hidden: true }])
    expect(drawings.selected).toBeNull()
    t.up(160, 440)
    expect(t.changes).toHaveBeenCalledTimes(1)
  })

  it('rejects an invalid visibility patch while a caption edit is open', () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.editText(id)
    const input = t.element.querySelector('textarea')!
    input.value = 'In progress'
    t.changes.mockClear()

    expect(() => t.drawings.update(id, JSON.parse('{"hidden":"yes"}'))).toThrow(
      'hidden must be a boolean',
    )
    expect(t.changes).not.toHaveBeenCalled()
    expect(t.element.querySelector('textarea')).toBe(input)

    t.drawings.update(id, { hidden: true })
    expect(t.element.querySelector('textarea')).toBeNull()
    expect(t.drawings.get(id)).toMatchObject({
      hidden: true,
      text: 'In progress',
    })
  })

  it('reverts a style field to its default when patched with undefined', () => {
    const t = setup()
    const id = t.drawings.add({
      ...trendline([600, 50, 1200, 60]),
      style: { color: 'red', lineWidth: 3 },
      text: 'x',
    })
    t.drawings.update(id, { style: { color: undefined }, text: undefined })
    const ann = t.drawings.get(id)!
    expect(ann.style).toEqual({ lineWidth: 3 })
    expect('text' in ann).toBe(false)
  })

  it("edits any drawing's caption in place", () => {
    const t = setup()
    const id = t.drawings.add(trendline([600, 50, 1200, 60]))
    t.drawings.editText(id)
    const input = t.element.querySelector('textarea')!
    input.value = 'Uptrend'
    key(input, { key: 'Enter' })
    expect(t.drawings.get(id)!.text).toBe('Uptrend')

    t.drawings.editText(id)
    t.element.querySelector('textarea')!.value = ''
    key(t.element.querySelector('textarea')!, { key: 'Enter' })
    expect(t.drawings.get(id)).not.toBeNull()
    expect(t.drawings.get(id)!.text).toBeUndefined()
  })

  it('reports the style a drawing paints with, defaults filled in', () => {
    const t = setup()
    const box = t.drawings.add({
      type: 'rectangle',
      points: [
        { time: 0, price: 1 },
        { time: 60, price: 2 },
      ],
    })
    expect(t.drawings.effectiveStyle(box)).toMatchObject({
      color: DEFAULT_THEME.lineColor,
      lineWidth: 1,
      fillColor: `${DEFAULT_THEME.lineColor}26`,
      bold: false,
    })
    const label = t.drawings.add({
      type: 'text',
      points: [{ time: 0, price: 1 }],
      text: 'x',
    })
    expect(t.drawings.effectiveStyle(label)!.fillColor).toBeUndefined()
    expect(t.drawings.effectiveStyle('nope')).toBeNull()
  })

  it('fits a regression to the closes in its range and grabs it on the line', () => {
    // Closes rise 1 per bar from 50 at t=600: the fit is exact.
    const bars = Array.from({ length: 20 }, (_, i) => ({
      time: 600 + i * 60,
      open: 50 + i,
      high: 50 + i,
      low: 50 + i,
      close: 50 + i,
    }))
    const t = setup(bars)
    // The points' prices don't matter, only their times.
    t.drawings.add({
      type: 'regression',
      points: [
        { time: 600, price: 0 },
        { time: 1200, price: 0 },
      ],
    })
    // The fit runs (100,500) → (200,400).
    expect(t.cursor(150, 450)).toBe('pointer')
    expect(t.cursor(150, 300)).toBeNull()
  })
})

describe('validateAnnotation', () => {
  it('checks the newer fields and point counts', () => {
    expect(
      validateAnnotation({
        type: 'brush',
        points: [{ time: 60, price: 1 }],
        locked: 'yes',
        style: { extend: 'left', bold: 1, fontFamily: '', textColor: 3 },
      }),
    ).toEqual([
      'a brush annotation takes at least 2 points, got 1',
      'locked must be a boolean',
      'style.textColor must be a CSS color string',
      'style.fontFamily must be a non-empty CSS font family',
      'style.bold must be a boolean',
      'style.extend must be one of "none", "start", "end", "both"',
    ])
    expect(
      validateAnnotation({
        type: 'longPosition',
        points: [
          { time: 60, price: 1 },
          { time: 120, price: 2 },
        ],
      }),
    ).toEqual(['a longPosition annotation takes 3 point(s), got 2'])
    expect(
      validateAnnotation({
        type: 'disjointChannel',
        points: [1, 2, 3].map(i => ({ time: i * 60, price: i })),
        style: { pitchfork: 'andrews' },
      }),
    ).toEqual([
      'a disjointChannel annotation takes 4 point(s), got 3',
      'style.pitchfork must be one of "original", "schiff", "modifiedSchiff", "inside"',
    ])
    const polyline = (n: number) => ({
      type: 'polyline',
      points: Array.from({ length: n }, (_, i) => ({ time: i * 60, price: i })),
    })
    expect(validateAnnotation(polyline(1))).toEqual([
      'a polyline annotation takes at least 2 points, got 1',
    ])
    expect(validateAnnotation(polyline(100))).toEqual([])
    expect(validateAnnotation(polyline(101))).toEqual([
      'a polyline annotation takes at most 100 points, got 101',
    ])
  })

  it('accepts a well-formed annotation', () => {
    expect(
      validateAnnotation({
        id: 'x',
        type: 'marker',
        shape: 'arrowDown',
        points: [{ time: 1_700_000_000, price: 101.5 }],
        text: 'Top',
        group: 'ai',
        style: { color: '#f00', lineStyle: 'dashed', fontSize: 12 },
      }),
    ).toEqual([])
  })

  it('names each problem so a model can fix its input', () => {
    expect(validateAnnotation(null)).toEqual([
      'an annotation must be an object',
    ])
    expect(
      validateAnnotation({
        type: 'trendline',
        points: [{ time: 1_700_000_000_000, price: '5' }],
        label: 'x',
        shape: 'star',
        style: { lineStyle: 'wavy', width: 2 },
      }),
    ).toEqual([
      'unknown field "label"',
      'a trendline annotation takes 2 point(s), got 1',
      'points[0].time looks like milliseconds; use Unix seconds',
      'points[0].price must be a finite number',
      'shape must be one of "arrowUp", "arrowDown", "circle", "flag"',
      'unknown field "style.width"',
      'style.lineStyle must be one of "solid", "dashed", "dotted"',
    ])
  })

  it('does not mistake inherited object keys for a type', () => {
    expect(validateAnnotation({ type: 'constructor', points: [] })[0]).toMatch(
      /^type must be one of/,
    )
  })
})

describe('tool hit-testing', () => {
  const resolved = (
    type: Annotation['type'],
    px: { x: number; y: number }[],
  ) => {
    const ann: Annotation = {
      id: 'x',
      type,
      points: px.map(() => ({ time: 0, price: 0 })),
      style: {},
    }
    return { ann, px, style: resolveStyle(ann, DEFAULT_THEME) }
  }

  it('renders only the chosen range stats and keeps aligned ranges grabbable', () => {
    const { ctx, fillText } = canvas()
    const env = {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    }
    const price = resolved('priceRange', [
      { x: 100, y: 170 },
      { x: 100, y: 100 },
    ])
    price.ann.points = [
      { time: 60, price: 0 },
      { time: 60, price: 7 },
    ]
    drawAnnotation(ctx, price, env)
    expect(fillText.mock.calls.map(([text]) => text)).toEqual(['+7'])
    expect(hitAnnotation(price, { x: 110, y: 150 })).toBe(true)
    fillText.mockClear()

    const date = resolved('dateRange', [
      { x: 100, y: 100 },
      { x: 120, y: 100 },
    ])
    date.ann.points = [
      { time: 60, price: 7 },
      { time: 86_460, price: 7 },
    ]
    drawAnnotation(ctx, date, env)
    expect(fillText.mock.calls.map(([text]) => text)).toEqual(['2 bars, 1d'])
    expect(hitAnnotation(date, { x: 110, y: 110 })).toBe(true)
  })

  it('measures distance to a segment, clamped to its ends', () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(
      3,
    )
    expect(
      distToSegment({ x: 14, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }),
    ).toBe(5)
  })

  it('grabs a rectangle anywhere inside it', () => {
    const r = resolved('rectangle', [
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ])
    expect(TOOLS.rectangle.hit(r, { x: 50, y: 25 })).toBe(true)
    expect(TOOLS.rectangle.hit(r, { x: 150, y: 25 })).toBe(false)
  })

  it('grabs a marker by its shape: an up arrow below its point, a down arrow above', () => {
    const at = [{ x: 100, y: 100 }]
    const up = resolved('marker', at)
    up.ann.shape = 'arrowUp'
    expect(TOOLS.marker.hit(up, { x: 100, y: 112 })).toBe(true)
    expect(TOOLS.marker.hit(up, { x: 100, y: 88 })).toBe(false)
    const down = resolved('marker', at)
    down.ann.shape = 'arrowDown'
    expect(TOOLS.marker.hit(down, { x: 100, y: 88 })).toBe(true)
    expect(TOOLS.marker.hit(down, { x: 100, y: 112 })).toBe(false)
  })

  it('colors arrows with the theme up/down colors unless styled', () => {
    const ann = (shape: Annotation['shape'], color?: string): Annotation => ({
      id: 'x',
      type: 'marker',
      points: [{ time: 0, price: 0 }],
      style: color ? { color } : {},
      shape,
    })
    expect(resolveStyle(ann('arrowUp'), DEFAULT_THEME).color).toBe(
      DEFAULT_THEME.upColor,
    )
    expect(resolveStyle(ann('arrowDown'), DEFAULT_THEME).color).toBe(
      DEFAULT_THEME.downColor,
    )
    expect(resolveStyle(ann('arrowDown', 'gold'), DEFAULT_THEME).color).toBe(
      'gold',
    )
  })

  it('grabs a drawing by its caption, where it was last painted', () => {
    const { ctx } = canvas()
    const env = {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    }
    const r = resolved('hline', [{ x: 50, y: 100 }])
    r.ann.text = 'Support'
    drawAnnotation(ctx, r, env)
    // Right-aligned at the pane's right edge, just above the line.
    expect(hitAnnotation(r, { x: 480, y: 90 })).toBe(true)
    expect(hitAnnotation(r, { x: 300, y: 80 })).toBe(false)

    r.ann.text = ''
    drawAnnotation(ctx, r, env)
    expect(hitAnnotation(r, { x: 480, y: 90 })).toBe(false)
  })

  it('grabs fib levels within their span, not between them', () => {
    // From (0,100) up to (100,0): the 0.5 level sits at y = 50.
    const r = resolved('fib', [
      { x: 0, y: 100 },
      { x: 100, y: 0 },
    ])
    expect(TOOLS.fib.hit(r, { x: 80, y: 52 })).toBe(true)
    // Midway between the 0.236 (y 23.6) and 0.382 (y 38.2) levels.
    expect(TOOLS.fib.hit(r, { x: 80, y: 31 })).toBe(false)
    expect(TOOLS.fib.hit(r, { x: 140, y: 50 })).toBe(false)
  })

  it('omits hidden Fibonacci levels from labels and hit-testing', () => {
    const r = resolved('fibExtension', [
      { x: 0, y: 100 },
      { x: 100, y: 0 },
      { x: 100, y: 300 },
    ])
    const point = { x: 180, y: 138.2 }
    expect(TOOLS.fibExtension.hit(r, point)).toBe(true)
    r.ann.hiddenLevels = [1.618]
    expect(TOOLS.fibExtension.hit(r, point)).toBe(false)

    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      setLineDash: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
    }
    TOOLS.fibExtension.draw(ctx as unknown as CanvasRenderingContext2D, r, {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    })
    expect(ctx.fillText.mock.calls.map(([text]) => text)).toContain('2 (0)')
    expect(ctx.fillText.mock.calls.map(([text]) => text)).not.toContain(
      '1.618 (0)',
    )
    expect(ctx.stroke).toHaveBeenCalledTimes(11) // ten levels and the anchor path
    expect(ctx.fill).toHaveBeenCalledTimes(9)
  })

  it('lays fib channel levels off the base line, extended per the style', () => {
    // Base (0,100) → (100,100); the 1 level 40px higher, through (50,60).
    const r = resolved('fibChannel', [
      { x: 0, y: 100 },
      { x: 100, y: 100 },
      { x: 50, y: 60 },
    ])
    // The 1.618 level sits at y = 35.28; between it and 1 is empty.
    expect(TOOLS.fibChannel.hit(r, { x: 50, y: 36 })).toBe(true)
    expect(TOOLS.fibChannel.hit(r, { x: 50, y: 48 })).toBe(false)
    expect(TOOLS.fibChannel.hit(r, { x: 400, y: 60 })).toBe(false)
    r.style.extend = 'end'
    expect(TOOLS.fibChannel.hit(r, { x: 400, y: 60 })).toBe(true)
    r.ann.hiddenLevels = [1.618]
    expect(TOOLS.fibChannel.hit(r, { x: 50, y: 36 })).toBe(false)
  })

  it('places fib time zones at Fibonacci counts of the anchors’ spacing', () => {
    const { ctx, fillText } = canvas()
    // Ten px apart, so 13 sits at x = 230 and 21 at x = 310.
    const r = resolved('fibTimeZone', [
      { x: 100, y: 50 },
      { x: 110, y: 50 },
    ])
    expect(TOOLS.fibTimeZone.hit(r, { x: 230, y: 250 })).toBe(true)
    expect(TOOLS.fibTimeZone.hit(r, { x: 270, y: 250 })).toBe(false)
    r.ann.hiddenLevels = [13]
    expect(TOOLS.fibTimeZone.hit(r, { x: 230, y: 250 })).toBe(false)
    TOOLS.fibTimeZone.draw(ctx, r, {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    })
    const texts = fillText.mock.calls.map(([text]) => text)
    expect(texts).toContain('21')
    expect(texts).not.toContain('13')
  })

  it('lays trend-based fib time off the third point by the first move’s duration', () => {
    const r = resolved('trendFibTime', [
      { x: 0, y: 100 },
      { x: 100, y: 50 },
      { x: 200, y: 80 },
    ])
    expect(TOOLS.trendFibTime.hit(r, { x: 361.8, y: 10 })).toBe(true)
    expect(TOOLS.trendFibTime.hit(r, { x: 330, y: 10 })).toBe(false)
  })

  it('fans speed resistance rays from the first point through the box’s levels', () => {
    // From (0,200) to (100,100): the 0.5 price ray runs through (200,100).
    const r = resolved('fibSpeedFan', [
      { x: 0, y: 200 },
      { x: 100, y: 100 },
    ])
    expect(TOOLS.fibSpeedFan.hit(r, { x: 200, y: 100 })).toBe(true)
    expect(TOOLS.fibSpeedFan.hit(r, { x: 200, y: 112 })).toBe(false)
    r.ann.hiddenLevels = [0.5]
    expect(TOOLS.fibSpeedFan.hit(r, { x: 200, y: 100 })).toBe(false)
  })

  it('rings fib circles around the first point, the 1 circle through the second', () => {
    const r = resolved('fibCircles', [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ])
    expect(TOOLS.fibCircles.hit(r, { x: 100, y: 261.8 })).toBe(true)
    expect(TOOLS.fibCircles.hit(r, { x: 100, y: 310 })).toBe(false)
    r.ann.hiddenLevels = [1.618]
    expect(TOOLS.fibCircles.hit(r, { x: 100, y: 261.8 })).toBe(false)
  })

  it('draws speed resistance arcs only on the second point’s side', () => {
    // Up from (100,200) to (100,100): the 0.5 arc has a 50px radius.
    const r = resolved('fibSpeedArcs', [
      { x: 100, y: 200 },
      { x: 100, y: 100 },
    ])
    expect(TOOLS.fibSpeedArcs.hit(r, { x: 64.64, y: 164.64 })).toBe(true)
    expect(TOOLS.fibSpeedArcs.hit(r, { x: 64.64, y: 235.36 })).toBe(false)
  })

  it('sweeps fib wedge arcs between its sides only', () => {
    // Tip (0,200); sides right through (200,200) and up through (0,0).
    const r = resolved('fibWedge', [
      { x: 0, y: 200 },
      { x: 200, y: 200 },
      { x: 0, y: 0 },
    ])
    expect(TOOLS.fibWedge.hit(r, { x: 70.71, y: 129.29 })).toBe(true)
    expect(TOOLS.fibWedge.hit(r, { x: 70.71, y: 270.71 })).toBe(false)
    expect(TOOLS.fibWedge.hit(r, { x: 0, y: 50 })).toBe(true)
    expect(TOOLS.fibWedge.hit(r, { x: 0, y: -50 })).toBe(false)
  })

  it('fans pitchfan rays through levels of the way to either reaction', () => {
    // Median from (0,100) through (100,100); the 0.5 ray through (100,75).
    const r = resolved('pitchfan', [
      { x: 0, y: 100 },
      { x: 100, y: 50 },
      { x: 100, y: 150 },
    ])
    expect(TOOLS.pitchfan.hit(r, { x: 300, y: 100 })).toBe(true)
    expect(TOOLS.pitchfan.hit(r, { x: 300, y: 25 })).toBe(true)
    expect(TOOLS.pitchfan.hit(r, { x: 300, y: 34 })).toBe(false)
    r.ann.hiddenLevels = [0.5]
    expect(TOOLS.pitchfan.hit(r, { x: 300, y: 25 })).toBe(false)
  })

  it('grids a Gann box with price and time levels from its first point', () => {
    // Levels at y = 300 - 200·level and x = 100 + 200·level.
    const r = resolved('gannBox', [
      { x: 100, y: 300 },
      { x: 300, y: 100 },
    ])
    expect(TOOLS.gannBox.hit(r, { x: 120, y: 200 })).toBe(true)
    expect(TOOLS.gannBox.hit(r, { x: 150, y: 270 })).toBe(true)
    expect(TOOLS.gannBox.hit(r, { x: 120, y: 212 })).toBe(false)
    r.ann.hiddenLevels = [0.25, 0.5]
    expect(TOOLS.gannBox.hit(r, { x: 120, y: 200 })).toBe(false)
    expect(TOOLS.gannBox.hit(r, { x: 150, y: 270 })).toBe(false)
  })

  it('labels a Gann square with its bars, price range, and price per bar', () => {
    const { ctx, fillText } = canvas()
    const env = {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    }
    const r = resolved('gannSquare', [
      { x: 100, y: 250 },
      { x: 300, y: 50 },
    ])
    r.ann.points = [
      { time: 0, price: 10 },
      { time: 1200, price: 50 },
    ]
    drawAnnotation(ctx, r, env)
    expect(fillText.mock.calls.map(([text]) => text)).toEqual([
      '20 bars, 40 (2/bar)',
    ])
    expect(TOOLS.gannSquare.hit(r, { x: 200, y: 150 })).toBe(true)
    expect(TOOLS.gannSquare.hit(r, { x: 320, y: 150 })).toBe(false)
    expect(handlePositions(r)).toHaveLength(4)
    expect(
      handlePositions({ ...r, ann: { ...r.ann, type: 'gannSquareFixed' } }),
    ).toHaveLength(2)
  })

  it('winds a golden spiral through its second point, growing by φ a quarter turn', () => {
    const r = resolved('fibSpiral', [
      { x: 200, y: 200 },
      { x: 300, y: 200 },
    ])
    // A quarter turn out (up, radius 161.8) and in (down, radius 61.8).
    expect(TOOLS.fibSpiral.hit(r, { x: 200, y: 38.2 })).toBe(true)
    expect(TOOLS.fibSpiral.hit(r, { x: 200, y: 261.8 })).toBe(true)
    expect(TOOLS.fibSpiral.hit(r, { x: 200, y: 60 })).toBe(false)
  })

  it('draws the curved Fibonacci tools within a bounded number of segments', () => {
    const lineTo = vi.fn()
    const { ctx } = canvas()
    const env = {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    }
    for (const type of [
      'fibCircles',
      'fibSpeedArcs',
      'fibWedge',
      'pitchfan',
    ] as const) {
      const r = resolved(
        type,
        [
          { x: 100, y: 200 },
          { x: 200, y: 100 },
          { x: 250, y: 250 },
        ].slice(0, TOOLS[type].points),
      )
      expect(() => TOOLS[type].draw(ctx, r, env)).not.toThrow()
    }
    // A spiral centered far off screen only samples the turns that reach the pane.
    const spiral = resolved('fibSpiral', [
      { x: -1e5, y: 150 },
      { x: -1e5 + 10, y: 150 },
    ])
    TOOLS.fibSpiral.draw(
      new Proxy(ctx, {
        get: (target, key) =>
          key === 'lineTo' ? lineTo : target[key as keyof typeof target],
      }),
      spiral,
      env,
    )
    expect(lineTo.mock.calls.length).toBeGreaterThan(10)
    expect(lineTo.mock.calls.length).toBeLessThanOrEqual(5002)
  })

  it('grabs a channel on either line or between them', () => {
    // Base (0,100) → (100,50); its parallel 40px lower, through (50,115).
    const r = resolved('channel', [
      { x: 0, y: 100 },
      { x: 100, y: 50 },
      { x: 50, y: 115 },
    ])
    expect(TOOLS.channel.hit(r, { x: 50, y: 75 })).toBe(true)
    expect(TOOLS.channel.hit(r, { x: 100, y: 90 })).toBe(true)
    expect(TOOLS.channel.hit(r, { x: 50, y: 95 })).toBe(true)
    expect(TOOLS.channel.hit(r, { x: 50, y: 130 })).toBe(false)
    expect(TOOLS.channel.hit(r, { x: 150, y: 40 })).toBe(false)
  })

  it('puts flat top/bottom handles at the flat price under the sloped border', () => {
    const r = resolved('flatTopBottom', [
      { x: 0, y: 50 },
      { x: 100, y: 0 },
      { x: 40, y: 120 },
    ])
    expect(handlePositions(r)).toEqual([
      { x: 0, y: 50 },
      { x: 100, y: 0 },
      { x: 0, y: 120 },
      { x: 100, y: 120 },
    ])
    expect(TOOLS.flatTopBottom.hit(r, { x: 50, y: 80 })).toBe(true)
    expect(TOOLS.flatTopBottom.hit(r, { x: 150, y: 120 })).toBe(false)
  })

  it('starts each pitchfork variant where its style says', () => {
    // Pivot A (0,100), reactions B (100,0) and C (100,100): their middle is (100,50).
    const fork = (pitchfork?: Annotation['style']['pitchfork']) => {
      const r = resolved('pitchfork', [
        { x: 0, y: 100 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ])
      r.ann.style = { pitchfork }
      return (x: number, y: number) => TOOLS.pitchfork.hit(r, { x, y })
    }
    const original = fork()
    expect(original(200, 0)).toBe(true)
    expect([original(30, 50), original(70, 50), original(150, 150)]).toEqual([
      false,
      false,
      false,
    ])
    // From (0,50), level to the middle.
    expect(fork('schiff')(30, 50)).toBe(true)
    // From (50,50), level to the middle.
    const modified = fork('modifiedSchiff')
    expect([modified(30, 50), modified(70, 50)]).toEqual([false, true])
    // From (50,50) through C, with the handle moved down to C.
    const inside = fork('inside')
    expect([inside(150, 150), inside(150, 100)]).toEqual([true, true])
  })

  it('labels harmonic leg ratios once their points are placed, and grabs the fills', () => {
    const { ctx, fillText } = canvas()
    const env = {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    }
    const prices = [100, 200, 138.2, 180, 120]
    const r = resolved(
      'xabcd',
      prices.map((price, i) => ({ x: i * 50, y: 300 - price })),
    )
    r.ann.points = prices.map((price, i) => ({ time: i * 60, price }))
    const texts = () => fillText.mock.calls.map(([text]) => text)

    drawAnnotation(ctx, r, { ...env, previewPoints: 3 })
    expect(texts()).toEqual(['0.618', 'X', 'A', 'B'])
    fillText.mockClear()
    drawAnnotation(ctx, r, env)
    expect(texts()).toEqual([
      '0.618',
      '0.676',
      '1.435',
      '0.800',
      'X',
      'A',
      'B',
      'C',
      'D',
    ])

    // Inside X–A–B, away from its lines.
    expect(hitAnnotation(r, { x: 50, y: 150 })).toBe(true)
    expect(hitAnnotation(r, { x: 25, y: 250 })).toBe(false)
  })

  it('repeats cycle lines to the right of the earlier anchor and shades every other time cycle', () => {
    const pane = { left: 0, top: 0, width: 500, height: 300 }
    const lines = resolved('cyclicLines', [
      { x: 100, y: 40 },
      { x: 140, y: 80 },
    ])
    const hit = (x: number) => TOOLS.cyclicLines.hit(lines, { x, y: 10 })
    expect([hit(100), hit(180), hit(160), hit(60)]).toEqual([
      true,
      true,
      false,
      false,
    ])

    const cycles = resolved('timeCycles', [
      { x: 100, y: 40 },
      { x: 140, y: 80 },
    ])
    const band = (x: number) => TOOLS.timeCycles.hit(cycles, { x, y: 10 })
    expect([band(120), band(160), band(190), band(50)]).toEqual([
      true,
      false,
      true,
      false,
    ])

    const dense = resolved('cyclicLines', [
      { x: 10, y: 40 },
      { x: 10.2, y: 80 },
    ])
    let segments = 0
    const ctx = {
      beginPath() {},
      moveTo() {},
      lineTo() {
        segments++
      },
      stroke() {},
      setLineDash() {},
      save() {},
      restore() {},
    } as unknown as CanvasRenderingContext2D
    TOOLS.cyclicLines.draw(ctx, dense, {
      pane,
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      formatPrice: String,
    })
    expect(segments).toBeGreaterThan(0)
    expect(segments).toBeLessThanOrEqual(pane.width + 1)
  })

  it('puts sine extrema on the anchors and samples at most once per pixel', () => {
    const wave = resolved('sineLine', [
      { x: 0, y: 100 },
      { x: 40, y: 40 },
    ])
    const on = (x: number, y: number) => TOOLS.sineLine.hit(wave, { x, y })
    expect(on(0, 100)).toBe(true)
    expect(on(40, 40)).toBe(true)
    expect(on(80, 100)).toBe(true)
    expect(on(20, 70)).toBe(true)
    expect(on(20, 10)).toBe(false)
    expect(on(-30, 100)).toBe(false)

    let samples = 0
    const ctx = {
      beginPath() {},
      moveTo() {},
      lineTo() {
        samples++
      },
      rect() {},
      clip() {},
      stroke() {},
      setLineDash() {},
      save() {},
      restore() {},
    } as unknown as CanvasRenderingContext2D
    TOOLS.sineLine.draw(ctx, wave, {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 8,
      formatPrice: String,
    })
    expect(samples).toBeLessThanOrEqual(500)
    expect(samples).toBeGreaterThan(100)
  })

  it('grabs a horizontal ray only from its point rightwards', () => {
    const r = resolved('hray', [{ x: 100, y: 50 }])
    expect(TOOLS.hray.hit(r, { x: 400, y: 52 })).toBe(true)
    expect(TOOLS.hray.hit(r, { x: 50, y: 50 })).toBe(false)
  })

  it('grabs an ellipse inside its outline, not in the box corners', () => {
    const r = resolved('ellipse', [
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ])
    expect(TOOLS.ellipse.hit(r, { x: 50, y: 25 })).toBe(true)
    expect(TOOLS.ellipse.hit(r, { x: 2, y: 2 })).toBe(false)
  })

  it('gives a polyline a handle per vertex, one fewer when closed', () => {
    const open = resolved('polyline', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ])
    expect(handlePositions(open)).toHaveLength(3)
    expect(TOOLS.polyline.hit(open, { x: 50, y: 50 })).toBe(false)

    const closed = resolved('polyline', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 0 },
    ])
    closed.ann.points = [
      { time: 0, price: 1 },
      { time: 60, price: 1 },
      { time: 60, price: 0 },
      { time: 0, price: 1 },
    ]
    expect(handlePositions(closed)).toHaveLength(3)
    expect(TOOLS.polyline.hit(closed, { x: 70, y: 40 })).toBe(true)
  })

  it('builds a rotated rectangle from a side and the far side’s distance', () => {
    // Side 1–2 runs diagonally; point 3 sits off the far side's line, past its end.
    const r = resolved('rotatedRectangle', [
      { x: 0, y: 100 },
      { x: 100, y: 0 },
      { x: 150, y: 150 },
    ])
    // The far side is 100√2 away: offset (100, 100) from side 1–2.
    expect(handlePositions(r)[2]).toEqual({ x: 150, y: 150 })
    expect(TOOLS.rotatedRectangle.hit(r, { x: 100, y: 100 })).toBe(true)
    expect(TOOLS.rotatedRectangle.hit(r, { x: 190, y: 100 })).toBe(true)
    expect(TOOLS.rotatedRectangle.hit(r, { x: 20, y: 20 })).toBe(false)
    expect(TOOLS.rotatedRectangle.hit(r, { x: 200, y: 200 })).toBe(false)
  })

  it('grabs an arrow marker by its body and head, not beside the tail', () => {
    const r = resolved('arrowMarker', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
    ])
    expect(TOOLS.arrowMarker.hit(r, { x: 50, y: 103 })).toBe(true)
    // The head is wider than the shaft.
    expect(TOOLS.arrowMarker.hit(r, { x: 190, y: 106 })).toBe(true)
    expect(TOOLS.arrowMarker.hit(r, { x: 50, y: 112 })).toBe(false)
    expect(TOOLS.arrowMarker.hit(r, { x: 210, y: 100 })).toBe(false)
  })

  it('grabs a circle inside its radius', () => {
    const r = resolved('circle', [
      { x: 100, y: 100 },
      { x: 130, y: 140 },
    ])
    expect(TOOLS.circle.hit(r, { x: 100, y: 52 })).toBe(true)
    expect(TOOLS.circle.hit(r, { x: 140, y: 140 })).toBe(false)
  })

  it('bends an arc through its third point and fills only that side of the chord', () => {
    const up = resolved('arc', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
      { x: 100, y: 0 },
    ])
    expect(TOOLS.arc.hit(up, { x: 100, y: 50 })).toBe(true)
    expect(TOOLS.arc.hit(up, { x: 100, y: 3 })).toBe(true)
    expect(TOOLS.arc.hit(up, { x: 100, y: 150 })).toBe(false)

    // A major arc: the third point is past the circle's center.
    const major = resolved('arc', [
      { x: 0, y: 100 },
      { x: 100, y: 100 },
      { x: 50, y: 200 },
    ])
    expect(TOOLS.arc.hit(major, { x: 50, y: 150 })).toBe(true)
    expect(TOOLS.arc.hit(major, { x: 50, y: 80 })).toBe(false)

    const flat = resolved('arc', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
      { x: 100, y: 100 },
    ])
    expect(TOOLS.arc.hit(flat, { x: 150, y: 102 })).toBe(true)
  })

  it('passes a curve through its third point halfway along', () => {
    const r = resolved('curve', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
      { x: 100, y: 20 },
    ])
    expect(TOOLS.curve.hit(r, { x: 100, y: 20 })).toBe(true)
    expect(TOOLS.curve.hit(r, { x: 0, y: 100 })).toBe(true)
    // The straight chord isn't part of it.
    expect(TOOLS.curve.hit(r, { x: 100, y: 100 })).toBe(false)
  })

  it('mirrors a double curve’s first half into its second', () => {
    const r = resolved('doubleCurve', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
      { x: 50, y: 60 },
    ])
    expect(TOOLS.doubleCurve.hit(r, { x: 50, y: 60 })).toBe(true)
    expect(TOOLS.doubleCurve.hit(r, { x: 150, y: 140 })).toBe(true)
    expect(TOOLS.doubleCurve.hit(r, { x: 100, y: 100 })).toBe(true)
    expect(TOOLS.doubleCurve.hit(r, { x: 150, y: 60 })).toBe(false)
  })

  it('sweeps a sector the shorter way from its second point to its third', () => {
    const r = resolved('sector', [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 100, y: 0 },
    ])
    // The arc's end sits on the radius set by point 2, in point 3's direction.
    expect(handlePositions(r)[2]!.x).toBeCloseTo(100)
    expect(handlePositions(r)[2]!.y).toBeCloseTo(0)
    expect(TOOLS.sector.hit(r, { x: 150, y: 50 })).toBe(true)
    expect(TOOLS.sector.hit(r, { x: 150, y: 150 })).toBe(false)
    expect(TOOLS.sector.hit(r, { x: 50, y: 50 })).toBe(false)
    expect(TOOLS.sector.hit(r, { x: 190, y: 10 })).toBe(false)
  })

  it('draws a curve straight while its second point is being placed', () => {
    const r = resolved('curve', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 100 },
    ])
    const quadraticCurveTo = vi.fn()
    const ctx = new Proxy(
      { quadraticCurveTo },
      {
        get: (target, key) =>
          key in target ? target[key as keyof typeof target] : () => {},
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D
    TOOLS.curve.draw(ctx, r, {
      pane: { left: 0, top: 0, width: 500, height: 300 },
      dpr: 1,
      theme: DEFAULT_THEME,
      barWidth: 10,
      previewPoints: 2,
      formatPrice: String,
    })
    expect(quadraticCurveTo).toHaveBeenCalledWith(100, 100, 200, 100)
  })

  it("puts a position's stop handle on its right edge at the stop", () => {
    const r = resolved('longPosition', [
      { x: 0, y: 100 },
      { x: 120, y: 20 },
      { x: 0, y: 140 },
    ])
    expect(handlePositions(r)).toEqual([
      { x: 0, y: 100 },
      { x: 120, y: 20 },
      { x: 120, y: 140 },
    ])
    expect(TOOLS.longPosition.hit(r, { x: 60, y: 130 })).toBe(true)
    expect(TOOLS.longPosition.hit(r, { x: 60, y: 160 })).toBe(false)
  })

  it('fits closes by least squares', () => {
    const fit = fitCloses([
      { time: 0, close: 1 },
      { time: 60, close: 3 },
      { time: 120, close: 2 },
    ])!
    expect(fit.from).toBe(0)
    expect(fit.to).toBe(120)
    expect(fit.start).toBeCloseTo(1.5)
    expect(fit.end).toBeCloseTo(2.5)
    // Residuals −0.5, 1, −0.5.
    expect(fit.deviation).toBeCloseTo(Math.SQRT1_2)
    expect(fitCloses([{ time: 0, close: 1 }])).toBeNull()
  })

  it('formats durations in their two largest units', () => {
    expect(formatDuration(45)).toBe('45s')
    expect(formatDuration(2 * 3600 + 15 * 60 + 9)).toBe('2h 15m')
    expect(formatDuration(3 * 86_400 + 60)).toBe('3d')
    expect(formatDuration(-90)).toBe('1m 30s')
    expect(formatDuration(0)).toBe('0s')
  })
})
