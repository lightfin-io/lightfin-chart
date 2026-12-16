import type { UTCTimestamp } from '../data/types'

const RETRY_MIN_MS = 1000
const RETRY_MAX_MS = 30_000

/** Inclusive time window, Unix seconds UTC. */
interface TimeRange {
  from: UTCTimestamp
  to: UTCTimestamp
}

type GetEvents<T> = (
  request: EventsRequest,
) => Promise<readonly T[]> | readonly T[]

/**
 * What {@link EventLoader} asks the host for. `from`/`to` cover the bars on
 * screen plus the same span of time on each side, so a short pan stays inside
 * the last answer.
 */
export interface EventsRequest extends TimeRange {
  /**
   * Aborted when this window no longer covers the bars on screen, `reload()`
   * ran, or the tags were removed. Pass it to `fetch`; a result that arrives
   * anyway is dropped.
   */
  signal: AbortSignal
}

/**
 * Loads event tags for the visible bars. One request at a time. A view that
 * leaves the in-flight window aborts it and asks for the new one; a short pan
 * stays inside and keeps the request. A failure backs off before the next
 * try. `reload()` drops the loaded window and asks again.
 */
export class EventLoader<T extends { time: UTCTimestamp }> {
  private visible: TimeRange | null = null
  private loaded: TimeRange | null = null
  private inflight: TimeRange | null = null
  private abort: AbortController | null = null
  private pending = false
  private failures = 0
  private retryAt = 0
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  private readonly getEvents: GetEvents<T>
  private readonly onEvents: (events: T[]) => void

  constructor(getEvents: GetEvents<T>, onEvents: (events: T[]) => void) {
    this.getEvents = getEvents
    this.onEvents = onEvents
  }

  /** The bars on screen changed. `null` when none are. */
  setVisible(range: TimeRange | null): void {
    this.visible = range
    if (
      this.pending &&
      this.inflight &&
      (!range || !covers(this.inflight, range))
    ) {
      this.cancel()
    }
    this.pump()
  }

  /** Forget the loaded window and ask for the current view again. */
  reload(): void {
    this.loaded = null
    this.failures = 0
    this.retryAt = 0
    this.clearRetry()
    this.cancel()
    this.pump()
  }

  dispose(): void {
    this.disposed = true
    this.clearRetry()
    this.cancel()
  }

  private pump(): void {
    if (this.disposed || this.pending) return
    const visible = this.visible
    if (!visible) return
    if (this.loaded && covers(this.loaded, visible)) return
    if (Date.now() < this.retryAt) {
      this.armRetry()
      return
    }

    const range = expand(visible)
    const abort = new AbortController()
    this.abort = abort
    this.inflight = range
    this.pending = true
    void Promise.resolve()
      .then(() => {
        if (abort.signal.aborted || this.disposed) return []
        return this.getEvents({ ...range, signal: abort.signal })
      })
      .then(
        result => {
          if (abort.signal.aborted || this.disposed) return
          this.finish(abort)
          this.failures = 0
          this.loaded = range
          this.onEvents(within(result, range))
          this.pump()
        },
        () => {
          if (abort.signal.aborted || this.disposed) return
          this.finish(abort)
          this.failures++
          this.retryAt =
            Date.now() +
            Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** (this.failures - 1))
          this.armRetry()
        },
      )
  }

  private finish(abort: AbortController): void {
    if (this.abort !== abort) return
    this.abort = null
    this.inflight = null
    this.pending = false
  }

  private cancel(): void {
    this.abort?.abort()
    this.abort = null
    this.inflight = null
    this.pending = false
  }

  private armRetry(): void {
    if (this.retryTimer !== undefined) return
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = undefined
        this.pump()
      },
      Math.max(0, this.retryAt - Date.now()),
    )
  }

  private clearRetry(): void {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
  }
}

/** One view of time on each side of the bars on screen. */
function expand(range: TimeRange): TimeRange {
  const span = range.to - range.from
  return { from: range.from - span, to: range.to + span }
}

function covers(loaded: TimeRange, visible: TimeRange): boolean {
  return loaded.from <= visible.from && loaded.to >= visible.to
}

/** Events inside `range`, oldest first. Times outside it are dropped. */
function within<T extends { time: UTCTimestamp }>(
  events: readonly T[],
  range: TimeRange,
): T[] {
  return events
    .filter(event => event.time >= range.from && event.time <= range.to)
    .sort((a, b) => a.time - b.time)
}
