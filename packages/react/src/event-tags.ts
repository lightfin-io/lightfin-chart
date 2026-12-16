import { addEventTags } from '@lightfin/core/event-tags'
import type { EventTags, EventTagsOptions } from '@lightfin/core/event-tags'
import { useRef } from 'react'

import { useChartEffect } from './hooks'

export interface UseEventTagsOptions extends Pick<
  EventTagsOptions,
  'getEvents' | 'onSelect' | 'onDismiss' | 'shape'
> {
  /** The host's detail card. Use a callback ref to pass its DOM element. */
  card?: HTMLElement | null
}

/**
 * Attach tags to the nearest chart. The chart calls `getEvents` for the
 * visible bars. A new `getEvents` function asks for the current range again
 * (wrap it in `useCallback` with the calendar as a dependency).
 */
export function useEventTags({
  getEvents,
  card,
  onSelect,
  onDismiss,
  shape,
}: UseEventTagsOptions): void {
  const handleRef = useRef<EventTags | null>(null)
  const callbacks = useRef({ getEvents, onSelect, onDismiss })
  callbacks.current = { getEvents, onSelect, onDismiss }
  const hasDismissHandler = onDismiss !== undefined
  // Attaching already requests the current range. Skip the reload effect
  // that runs in that same commit so the first paint doesn't ask twice.
  const skipReload = useRef(true)

  useChartEffect(
    chart => {
      skipReload.current = true
      const handle = addEventTags(chart, {
        getEvents: request => callbacks.current.getEvents(request),
        card: card ?? undefined,
        onSelect: (event, position) =>
          callbacks.current.onSelect?.(event, position),
        onDismiss: hasDismissHandler
          ? () => callbacks.current.onDismiss?.()
          : undefined,
        shape,
      })
      handleRef.current = handle
      return () => {
        handleRef.current = null
        handle.remove()
      }
    },
    [card, hasDismissHandler, shape],
  )

  useChartEffect(() => {
    if (skipReload.current) {
      skipReload.current = false
      return
    }
    handleRef.current?.reload()
  }, [getEvents, card, hasDismissHandler])
}
