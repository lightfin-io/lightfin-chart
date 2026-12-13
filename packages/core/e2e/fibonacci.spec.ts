import { expect, test } from '@playwright/test'

import { layout, openDemo } from './helpers'

const tools = [
  {
    title: 'Fib channel',
    type: 'fibChannel',
    anchors: [
      [0.2, 0.6],
      [0.45, 0.45],
      [0.3, 0.65],
    ],
    level: '1.618',
  },
  {
    title: 'Fib time zone',
    type: 'fibTimeZone',
    anchors: [
      [0.1, 0.6],
      [0.14, 0.5],
    ],
    level: '13',
  },
  {
    title: 'Fib speed resistance fan',
    type: 'fibSpeedFan',
    anchors: [
      [0.2, 0.7],
      [0.45, 0.35],
    ],
    level: '0.75',
  },
  {
    title: 'Trend-based fib time',
    type: 'trendFibTime',
    anchors: [
      [0.1, 0.7],
      [0.25, 0.4],
      [0.35, 0.55],
    ],
    level: '2.618',
  },
  {
    title: 'Fib circles',
    type: 'fibCircles',
    anchors: [
      [0.4, 0.5],
      [0.48, 0.4],
    ],
    level: '2.618',
  },
  {
    title: 'Fib spiral',
    type: 'fibSpiral',
    anchors: [
      [0.4, 0.5],
      [0.46, 0.45],
    ],
  },
  {
    title: 'Fib speed resistance arcs',
    type: 'fibSpeedArcs',
    anchors: [
      [0.3, 0.75],
      [0.45, 0.35],
    ],
    level: '0.618',
  },
  {
    title: 'Fib wedge',
    type: 'fibWedge',
    anchors: [
      [0.2, 0.7],
      [0.5, 0.6],
      [0.45, 0.3],
    ],
    level: '0.786',
  },
  {
    title: 'Pitchfan',
    type: 'pitchfan',
    anchors: [
      [0.15, 0.6],
      [0.35, 0.35],
      [0.45, 0.65],
    ],
    level: '0.75',
  },
] as const

for (const tool of tools) {
  const { title, type, anchors } = tool
  const level = 'level' in tool ? tool.level : undefined
  test(`${title} is placed anchor by anchor, selectable, and editable`, async ({
    page,
  }) => {
    await openDemo(page)
    const { origin, main } = await layout(page)
    const at = ([x, y]: readonly [number, number]) =>
      [
        origin.x + main.left + main.width * x,
        origin.y + main.top + main.height * y,
      ] as const
    const drawings = () => page.evaluate(() => window.drawings.toJSON())

    await page.getByRole('button', { name: 'More Fibonacci and Gann' }).click()
    await page.getByRole('menuitem', { name: title, exact: true }).click()
    for (const point of anchors.slice(0, -1))
      await page.mouse.click(...at(point))
    expect(await drawings()).toEqual([])
    const last = anchors.at(-1)!
    await page.mouse.click(...at(last))
    const [original] = await drawings()
    expect(original).toMatchObject({ type })
    expect(original!.points).toHaveLength(anchors.length)

    await page.evaluate(() => window.drawings.select(null))
    await page.mouse.click(...at(anchors[0]))
    expect(await page.evaluate(() => window.drawings.selected)).toBe(
      original!.id,
    )

    if (level) {
      await page.getByRole('button', { name: 'Drawing settings' }).click()
      const dialog = page.getByRole('dialog', { name: 'Drawing settings' })
      await dialog.getByRole('checkbox', { name: level, exact: true }).uncheck()
      await dialog.getByRole('button', { name: 'Apply' }).click()
      const [hidden] = await drawings()
      expect(hidden!.hiddenLevels).toEqual([Number(level)])
    }

    await page.mouse.move(...at(last))
    await page.mouse.down()
    await page.mouse.move(...at([last[0], last[1] + 0.07]), { steps: 4 })
    await page.mouse.up()
    const [edited] = await drawings()
    expect(edited!.points.slice(0, -1)).toEqual(original!.points.slice(0, -1))
    expect(edited!.points.at(-1)!.price).toBeLessThan(
      original!.points.at(-1)!.price,
    )
  })
}
