import { describe, expect, it } from 'vitest'

import { resolveOptions } from '../chart/options'
import { placeTimeAxisLabels, timeAxisLabels } from './timeTicks'

const HOUR = 3600
const JAN1 = Date.UTC(2024, 0, 1) / 1000

/** `count` evenly-spaced bars from JAN1, `stepSec` apart. */
function bars(
  count: number,
  stepSec: number,
): { index: number; time: number }[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i,
    time: JAN1 + i * stepSec,
  }))
}

describe('timeAxisLabels', () => {
  it('returns nothing for no bars', () => {
    expect(timeAxisLabels([], 10, 90)).toEqual([])
  })

  it('labels each hour and shows the date at the day boundary', () => {
    // barWidth 90, target 90 → one label per hour bucket.
    const labels = timeAxisLabels(bars(6, HOUR), 90, 90)
    expect(labels.map(l => l.text)).toEqual([
      'Jan 1', // midnight → date, not 00:00
      '01:00',
      '02:00',
      '03:00',
      '04:00',
      '05:00',
    ])
  })

  it('switches to the date label when the day rolls over', () => {
    const labels = timeAxisLabels(bars(26, HOUR), 90, 90)
    const dayRoll = labels.find(l => l.index === 24)
    expect(dayRoll?.text).toBe('Jan 2')
  })

  it('coarsens to a daily step when bars are narrow, labeling boundaries only', () => {
    // Narrow bars → the step jumps to 1 day: one label per calendar day.
    const labels = timeAxisLabels(bars(48, HOUR), 4, 90)
    expect(labels.map(l => l.index)).toEqual([0, 24])
    expect(labels[1]!.text).toBe('2') // day-of-month at the Jan 2 boundary
  })

  it('never labels more often than once per bar', () => {
    // Very wide bars: minute-spaced data, one label per bar at most.
    const labels = timeAxisLabels(bars(5, 60), 200, 90)
    expect(labels.length).toBeLessThanOrEqual(5)
    expect(new Set(labels.map(l => l.index)).size).toBe(labels.length)
  })

  it('skips gaps — labels align to wall-clock buckets, not bar count', () => {
    // Hourly bars with a 2-day gap after the 3rd bar (weekend-style skip).
    const withGap = [
      { index: 0, time: JAN1 },
      { index: 1, time: JAN1 + HOUR },
      { index: 2, time: JAN1 + 2 * HOUR },
      { index: 3, time: JAN1 + 2 * 86400 }, // jumps to Jan 3 00:00
      { index: 4, time: JAN1 + 2 * 86400 + HOUR },
    ]
    const labels = timeAxisLabels(withGap, 90, 90)
    // The post-gap bar lands on a new day → shows its date.
    expect(labels.find(l => l.index === 3)?.text).toBe('Jan 3')
  })

  it('steps quarterly between the month and year rungs', () => {
    // 2px daily bars, 90px target → ~45 days apart → the 3M rung.
    const labels = timeAxisLabels(bars(400, 86400), 2, 90)
    expect(labels.map(l => l.text)).toEqual([
      '2024',
      'Apr',
      'Jul',
      'Oct',
      '2025',
    ])
  })

  it('labels intraday bars on the wall clock of a timezone', () => {
    // JAN1 00:00 UTC is Dec 31 19:00 in New York (UTC-5).
    const labels = timeAxisLabels(bars(6, HOUR), 90, 90, 'America/New_York')
    expect(labels.map(l => l.text)).toEqual([
      'Dec 31', // first label always carries the date
      '20:00',
      '21:00',
      '22:00',
      '23:00',
      'Jan 1', // local midnight, at 05:00 UTC
    ])
    expect(labels[5]!.time).toBe(JAN1 + 5 * HOUR)
  })

  it('ignores the timezone for daily bars (they name calendar days)', () => {
    const utc = timeAxisLabels(bars(10, 86400), 90, 90)
    const ny = timeAxisLabels(bars(10, 86400), 90, 90, 'America/New_York')
    expect(ny).toEqual(utc)
  })

  it('formats intraday labels in the locale and the instrument timezone', () => {
    const { dateFormatters } = resolveOptions({ locale: 'en-US' })
    const labels = timeAxisLabels(
      bars(6, HOUR),
      90,
      90,
      'America/New_York',
      dateFormatters,
    )

    expect(labels.map(l => l.text)).toEqual([
      'Dec 31',
      '8:00 PM',
      '9:00 PM',
      '10:00 PM',
      '11:00 PM',
      'Jan 1',
    ])
  })

  it('localizes standalone days and years on the daily axis', () => {
    const { dateFormatters } = resolveOptions({ locale: 'ar-EG-u-nu-arab' })
    const labels = timeAxisLabels(
      bars(2, 86400),
      90,
      90,
      'America/New_York',
      dateFormatters,
    )

    expect(labels.map(l => l.text)).toEqual(['٢٠٢٤', '٢'])
  })
})

describe('placeTimeAxisLabels', () => {
  const span = { left: 4, right: 400 }

  it('leaves labels that already fit centered on their ticks', () => {
    const placed = placeTimeAxisLabels(
      [
        { x: 80, text: '2', width: 8 },
        { x: 200, text: '3', width: 8 },
      ],
      span.left,
      span.right,
    )
    expect(placed).toEqual([
      { x: 80, text: '2' },
      { x: 200, text: '3' },
    ])
  })

  it('slides a label hanging off the left edge fully inside', () => {
    // "2024" centered on a bar at the left edge: the leading digit clips.
    const placed = placeTimeAxisLabels(
      [
        { x: 3, text: '2024', width: 28 },
        { x: 140, text: '2', width: 8 },
        { x: 270, text: '3', width: 8 },
      ],
      span.left,
      span.right,
    )
    expect(placed.map(l => l.text)).toEqual(['2024', '2', '3'])
    const year = placed[0]!
    expect(year.x - 14).toBe(span.left)
    expect(year.x + 14).toBeLessThanOrEqual(span.right)
  })

  it('slides a label hanging off the right edge fully inside', () => {
    const placed = placeTimeAxisLabels(
      [
        { x: 80, text: '2', width: 8 },
        { x: 396, text: '2025', width: 32 },
      ],
      span.left,
      span.right,
    )
    expect(placed.map(l => l.text)).toEqual(['2', '2025'])
    const year = placed[1]!
    expect(year.x + 16).toBe(span.right)
    expect(year.x - 16).toBeGreaterThanOrEqual(span.left)
  })

  it('drops an interior label that the shifted edge label would cover', () => {
    const placed = placeTimeAxisLabels(
      [
        { x: 6, text: '2024', width: 40 },
        { x: 24, text: '2', width: 12 },
        { x: 390, text: 'Dec', width: 28 },
        { x: 398, text: '2025', width: 36 },
      ],
      span.left,
      span.right,
      8,
    )
    expect(placed.map(l => l.text)).toEqual(['2024', '2025'])
    for (const label of placed) {
      const width = label.text === '2024' ? 40 : 36
      expect(label.x - width / 2).toBeGreaterThanOrEqual(span.left)
      expect(label.x + width / 2).toBeLessThanOrEqual(span.right)
    }
  })

  it('omits a label that never touches the span', () => {
    expect(
      placeTimeAxisLabels(
        [
          { x: -40, text: 'off', width: 10 },
          { x: 100, text: 'on', width: 10 },
        ],
        span.left,
        span.right,
      ),
    ).toEqual([{ x: 100, text: 'on' }])
  })

  it('omits a label wider than the span', () => {
    expect(
      placeTimeAxisLabels([{ x: 20, text: '2024', width: 80 }], 0, 40),
    ).toEqual([])
  })
})
