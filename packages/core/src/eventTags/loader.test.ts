import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ChartEvent } from './index'
import type { EventsRequest } from './loader'
import { EventLoader } from './loader'

function deferred() {
  const calls: {
    request: EventsRequest
    resolve: (events: ChartEvent[]) => void
    reject: (error: Error) => void
  }[] = []
  const getEvents = (request: EventsRequest) =>
    new Promise<ChartEvent[]>((resolve, reject) => {
      calls.push({ request, resolve, reject })
    })
  return { getEvents, calls }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

afterEach(() => {
  vi.useRealTimers()
})

describe('EventLoader', () => {
  it('asks for the visible bars plus one view of time on each side', async () => {
    const { getEvents, calls } = deferred()
    const seen: ChartEvent[][] = []
    const loader = new EventLoader(getEvents, events => seen.push(events))

    loader.setVisible({ from: 1000, to: 2000 })
    await flush()

    expect(calls).toHaveLength(1)
    expect(calls[0]!.request.from).toBe(0)
    expect(calls[0]!.request.to).toBe(3000)
    expect(calls[0]!.request.signal.aborted).toBe(false)

    calls[0]!.resolve([
      { time: 2500, symbol: 'E' },
      { time: 500, symbol: 'D' },
      { time: 9000, symbol: 'X' },
    ])
    await flush()

    // 9000 is outside the request, so it never becomes a tag.
    expect(seen).toEqual([
      [
        { time: 500, symbol: 'D' },
        { time: 2500, symbol: 'E' },
      ],
    ])
    loader.dispose()
  })

  it('does not ask again while the view stays inside the loaded window', async () => {
    const { getEvents, calls } = deferred()
    const loader = new EventLoader(getEvents, () => {})
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    calls[0]!.resolve([])
    await flush()

    loader.setVisible({ from: 1200, to: 2200 })
    await flush()
    expect(calls).toHaveLength(1)
    loader.dispose()
  })

  it('asks again when the view leaves the loaded window', async () => {
    const { getEvents, calls } = deferred()
    const loader = new EventLoader(getEvents, () => {})
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    calls[0]!.resolve([])
    await flush()

    loader.setVisible({ from: 2500, to: 3500 })
    await flush()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.request).toMatchObject({ from: 1500, to: 4500 })
    loader.dispose()
  })

  it('keeps an in-flight request while the view stays inside it', async () => {
    const { getEvents, calls } = deferred()
    const loader = new EventLoader(getEvents, () => {})
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    loader.setVisible({ from: 1200, to: 2200 })
    await flush()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.request.signal.aborted).toBe(false)
    loader.dispose()
  })

  it('aborts an in-flight request once the view leaves its window', async () => {
    const { getEvents, calls } = deferred()
    const seen: ChartEvent[][] = []
    const loader = new EventLoader(getEvents, events => seen.push(events))
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    loader.setVisible({ from: 5000, to: 6000 })
    await flush()

    expect(calls).toHaveLength(2)
    expect(calls[0]!.request.signal.aborted).toBe(true)
    expect(calls[1]!.request).toMatchObject({ from: 4000, to: 7000 })

    calls[0]!.resolve([{ time: 1500, symbol: 'E' }])
    await flush()
    expect(seen).toEqual([])

    calls[1]!.resolve([{ time: 5500, symbol: 'D' }])
    await flush()
    expect(seen).toEqual([[{ time: 5500, symbol: 'D' }]])
    loader.dispose()
  })

  it('does not ask when nothing is on screen', async () => {
    const { getEvents, calls } = deferred()
    const loader = new EventLoader(getEvents, () => {})
    loader.setVisible(null)
    await flush()
    expect(calls).toHaveLength(0)
    loader.dispose()
  })

  it('reload aborts the in-flight request and asks for the same view again', async () => {
    const { getEvents, calls } = deferred()
    const seen: ChartEvent[][] = []
    const loader = new EventLoader(getEvents, events => seen.push(events))
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    const signal = calls[0]!.request.signal

    loader.reload()
    expect(signal.aborted).toBe(true)
    await flush()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.request).toMatchObject({ from: 0, to: 3000 })

    calls[0]!.resolve([{ time: 1500, symbol: 'E' }])
    await flush()
    expect(seen).toEqual([])

    calls[1]!.resolve([{ time: 1600, symbol: 'D' }])
    await flush()
    expect(seen).toEqual([[{ time: 1600, symbol: 'D' }]])
    loader.dispose()
  })

  it('keeps the current tags until a reload resolves', async () => {
    const { getEvents, calls } = deferred()
    const seen: ChartEvent[][] = []
    const loader = new EventLoader(getEvents, events => seen.push(events))
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    calls[0]!.resolve([{ time: 1500, symbol: 'E' }])
    await flush()

    loader.reload()
    await flush()
    expect(seen).toEqual([[{ time: 1500, symbol: 'E' }]])
    loader.dispose()
  })

  it('ignores a result that arrives after dispose', async () => {
    const { getEvents, calls } = deferred()
    const seen: ChartEvent[][] = []
    const loader = new EventLoader(getEvents, events => seen.push(events))
    loader.setVisible({ from: 1000, to: 2000 })
    await flush()
    loader.dispose()
    expect(calls[0]!.request.signal.aborted).toBe(true)
    calls[0]!.resolve([{ time: 1500, symbol: 'E' }])
    await flush()
    expect(seen).toEqual([])
  })

  it('backs off after a failure, then asks for the range now on screen', async () => {
    vi.useFakeTimers()
    const { getEvents, calls } = deferred()
    const loader = new EventLoader(getEvents, () => {})
    loader.setVisible({ from: 1000, to: 2000 })
    await vi.advanceTimersByTimeAsync(0)
    calls[0]!.reject(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)

    loader.setVisible({ from: 5000, to: 6000 })
    await vi.advanceTimersByTimeAsync(999)
    expect(calls).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(2)
    expect(calls[1]!.request).toMatchObject({ from: 4000, to: 7000 })
    loader.dispose()
  })
})
