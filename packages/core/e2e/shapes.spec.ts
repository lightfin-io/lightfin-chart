import { expect, test } from '@playwright/test'

import { layout, openDemo } from './helpers'

const tools = [
  {
    title: 'Arrow marker',
    type: 'arrowMarker',
    anchors: [
      [0.2, 0.6],
      [0.35, 0.35],
    ],
  },
  {
    title: 'Rotated rectangle',
    type: 'rotatedRectangle',
    anchors: [
      [0.2, 0.6],
      [0.35, 0.4],
      [0.32, 0.65],
    ],
  },
  {
    title: 'Circle',
    type: 'circle',
    anchors: [
      [0.3, 0.5],
      [0.36, 0.38],
    ],
  },
  {
    title: 'Arc',
    type: 'arc',
    anchors: [
      [0.2, 0.6],
      [0.4, 0.6],
      [0.3, 0.4],
    ],
  },
  {
    title: 'Curve',
    type: 'curve',
    anchors: [
      [0.2, 0.6],
      [0.4, 0.55],
      [0.28, 0.35],
    ],
  },
  {
    title: 'Double curve',
    type: 'doubleCurve',
    anchors: [
      [0.2, 0.6],
      [0.4, 0.4],
      [0.25, 0.4],
    ],
  },
  {
    title: 'Sector',
    type: 'sector',
    anchors: [
      [0.25, 0.6],
      [0.4, 0.6],
      [0.3, 0.35],
    ],
  },
] as const

test('a path is clicked out vertex by vertex and finished with a double-click', async ({
  page,
}) => {
  await openDemo(page)
  const { origin, main } = await layout(page)
  const at = (x: number, y: number) =>
    [
      origin.x + main.left + main.width * x,
      origin.y + main.top + main.height * y,
    ] as const
  const drawings = () => page.evaluate(() => window.drawings.toJSON())

  await page.getByRole('button', { name: 'More shapes' }).click()
  await page.getByRole('menuitem', { name: 'Path', exact: true }).click()
  await page.mouse.click(...at(0.2, 0.6))
  await page.mouse.click(...at(0.3, 0.4))
  await page.mouse.click(...at(0.4, 0.55))
  expect(await drawings()).toEqual([])
  await page.mouse.dblclick(...at(0.5, 0.35))
  const [path] = await drawings()
  expect(path).toMatchObject({ type: 'polyline', style: { arrow: 'end' } })
  expect(path!.points).toHaveLength(4)
  expect(await page.evaluate(() => window.drawings.tool)).toBeNull()
})

test('a polyline closes on its first vertex, or finishes open on Enter', async ({
  page,
}) => {
  await openDemo(page)
  const { origin, main } = await layout(page)
  const at = (x: number, y: number) =>
    [
      origin.x + main.left + main.width * x,
      origin.y + main.top + main.height * y,
    ] as const
  const drawings = () => page.evaluate(() => window.drawings.toJSON())
  const arm = async () => {
    await page.getByRole('button', { name: 'More shapes' }).click()
    await page.getByRole('menuitem', { name: 'Polyline', exact: true }).click()
  }

  await arm()
  await page.mouse.click(...at(0.2, 0.6))
  await page.mouse.click(...at(0.3, 0.4))
  await page.mouse.click(...at(0.4, 0.6))
  await page.mouse.click(...at(0.2, 0.6))
  const [closed] = await drawings()
  expect(closed!.type).toBe('polyline')
  expect(closed!.points).toHaveLength(4)
  expect(closed!.points[3]).toEqual(closed!.points[0])

  await arm()
  await page.mouse.click(...at(0.55, 0.6))
  await page.mouse.click(...at(0.65, 0.4))
  await page.keyboard.press('Enter')
  const [, open] = await drawings()
  expect(open!.points).toHaveLength(2)
  expect(open!.style).toEqual({})
})

for (const { title, type, anchors } of tools) {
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

    await page.getByRole('button', { name: 'More shapes' }).click()
    await page.getByRole('menuitem', { name: title, exact: true }).click()
    for (const anchor of anchors.slice(0, -1)) {
      await page.mouse.click(...at(anchor))
      expect(await drawings()).toEqual([])
    }
    await page.mouse.click(...at(anchors[anchors.length - 1]!))
    const [original] = await drawings()
    expect(original).toMatchObject({ type })
    expect(original!.points).toHaveLength(anchors.length)

    await page.evaluate(() => window.drawings.select(null))
    await page.mouse.click(...at(anchors[0]))
    expect(await page.evaluate(() => window.drawings.selected)).toBe(
      original!.id,
    )

    const handle = await page.evaluate(
      ({ time, price }) => ({
        x: window.chart.timeToCoordinate(time)!,
        y: window.chart.priceToCoordinate(price),
      }),
      original!.points[1]!,
    )
    const x = origin.x + handle.x
    const y = origin.y + handle.y
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + main.width * 0.04, y + main.height * 0.08, {
      steps: 4,
    })
    await page.mouse.up()
    const [edited] = await drawings()
    expect(edited!.points[0]).toEqual(original!.points[0])
    expect(edited!.points[1]!.price).toBeLessThan(original!.points[1]!.price)
  })
}
