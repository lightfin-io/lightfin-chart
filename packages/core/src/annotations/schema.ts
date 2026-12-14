/**
 * @lightfin/core/annotations/schema — JSON Schema for annotations, for
 * handing to an AI model as a tool definition.
 *
 * Plain data in its own subpath, so the drawing code never carries it:
 *
 * ```ts
 * import { annotateChartTool } from '@lightfin/core/annotations/schema'
 *
 * // Anthropic: { name, description, input_schema: annotateChartTool.inputSchema }
 * // OpenAI:    { type: 'function', function: { name, description, parameters } }
 * // MCP:       annotateChartTool as-is
 *
 * // When the model calls it:
 * try {
 *   drawings.replace('ai', input.annotations)
 * } catch (e) {
 *   // Return (e as Error).message as the tool result so the model can retry.
 * }
 * ```
 */

const point = {
  type: 'object',
  properties: {
    time: {
      type: 'integer',
      description:
        'Unix time in seconds (not milliseconds). Use the time of a bar from the chart data you were given.',
    },
    price: {
      type: 'number',
      description: 'A price on the chart’s price scale.',
    },
  },
  required: ['time', 'price'],
  additionalProperties: false,
} as const

/** JSON Schema for one annotation, as `drawings.add()` / `replace()` accept it. */
export const annotationSchema = {
  type: 'object',
  description: 'One drawing on the price chart.',
  properties: {
    type: {
      type: 'string',
      enum: [
        'trendline',
        'trendAngle',
        'hline',
        'vline',
        'hray',
        'crossline',
        'channel',
        'flatTopBottom',
        'disjointChannel',
        'pitchfork',
        'regression',
        'fib',
        'fibExtension',
        'fibChannel',
        'fibTimeZone',
        'trendFibTime',
        'fibSpeedFan',
        'fibCircles',
        'fibSpiral',
        'fibSpeedArcs',
        'fibWedge',
        'pitchfan',
        'gannFan',
        'gannBox',
        'gannSquareFixed',
        'gannSquare',
        'cyclicLines',
        'timeCycles',
        'sineLine',
        'elliottImpulse',
        'elliottCorrection',
        'elliottTriangle',
        'elliottDoubleCombo',
        'elliottTripleCombo',
        'headAndShoulders',
        'xabcd',
        'cypher',
        'abcd',
        'trianglePattern',
        'threeDrives',
        'rectangle',
        'ellipse',
        'triangle',
        'brush',
        'polyline',
        'rotatedRectangle',
        'arrowMarker',
        'circle',
        'arc',
        'curve',
        'doubleCurve',
        'sector',
        'text',
        'callout',
        'priceLabel',
        'marker',
        'longPosition',
        'shortPosition',
        'measure',
        'priceRange',
        'dateRange',
      ],
      description:
        'Point counts in brackets. ' +
        'trendline [2]: a segment; style.extend makes it a ray and style.showStats adds change, bars, and elapsed time. ' +
        'trendAngle [2]: a segment with its displayed angle in degrees. ' +
        'hline [1]: a horizontal line at a price (support, resistance). hray [1]: one running right from its point. ' +
        'vline [1]: a vertical line at a time (events). crossline [1]: both. ' +
        'channel [3]: a line through points 1–2 and its parallel through point 3. ' +
        'flatTopBottom [3]: a line through points 1–2 and a level at point 3’s price over the same bars. ' +
        'disjointChannel [4]: borders 1–2 and 3–4, not necessarily parallel. ' +
        'pitchfork [3]: Andrews’ pitchfork from a pivot (1) and two reactions (2, 3); style.pitchfork picks a variant. ' +
        'regression [2]: a fitted trend of the closes between two times, with ±2σ bands. ' +
        'fib [2]: retracement levels from swing start (1) to swing end (2). ' +
        'fibExtension [3]: extension levels of move 1→2 projected from point 3. ' +
        'fibChannel [3]: parallels to line 1–2 at Fibonacci multiples of point 3’s offset. ' +
        'fibTimeZone [2]: vertical lines at Fibonacci counts of the bars from 1 to 2. ' +
        'trendFibTime [3]: vertical lines from point 3 at ratios of the duration 1→2. ' +
        'fibSpeedFan [2]: speed resistance fan from the move’s start (1) to its end (2). ' +
        'fibCircles [2]: circles around 1, the 1 circle through 2. fibSpiral [2]: a golden spiral around 1 through 2. ' +
        'fibSpeedArcs [2]: half circles around 1 crossing line 1–2 at each level. ' +
        'fibWedge [3]: arcs between rays from the tip (1) through 2 and 3. ' +
        'pitchfan [3]: rays from a pivot (1) through levels between two reactions (2, 3). ' +
        'gannFan [2]: rays from the pivot (1), with the 1×1 ray through point 2. ' +
        'gannBox [2]: price and time levels across the box from 1 to 2. ' +
        'gannSquare [2]: grid, fan, and arcs from corner 1 to corner 2. gannSquareFixed [2]: the same, kept at its price per bar. ' +
        'cyclicLines [2]: vertical lines spaced by the bars from 1 to 2, from the earlier anchor rightward. ' +
        'timeCycles [2]: the same, with every other interval shaded. ' +
        'sineLine [2]: a sine wave, half a period from anchor 1 to 2, drawn rightward from the earlier anchor. ' +
        'elliottImpulse [6]: start and five wave endpoints, labelled 1–5. ' +
        'elliottCorrection [4]: start and three wave endpoints, labelled A–C. ' +
        'elliottTriangle [6]: start and A–E. elliottDoubleCombo [4]: start and W, X, Y. elliottTripleCombo [6]: start and W, X, Y, X, Z. ' +
        'headAndShoulders [5]: left shoulder, first reaction, head, second reaction, right shoulder; works inverted too. ' +
        'xabcd, cypher [5]: harmonic swings X, A, B, C, D with leg ratios. abcd [4]: swings A–D with leg ratios. ' +
        'trianglePattern [4]: alternating swings A–D between converging trend lines. ' +
        'threeDrives [6]: start, drive 1, retracement A, drive 2, retracement B, drive 3. ' +
        'rectangle, ellipse [2]: shaded zones between opposite corners. triangle [3]. brush [2+]: a freehand stroke. ' +
        'polyline [2–100]: a line through the points in order; repeat the first point last to close and shade it, or set style.arrow for a path. ' +
        'rotatedRectangle [3]: side 1–2, the opposite side as far away as point 3. arrowMarker [2]: a block arrow from tail (1) to tip (2). ' +
        'circle [2]: around 1 through 2. arc [3]: from 1 to 2 through 3. curve [3]: from 1 to 2, through 3 halfway. ' +
        'doubleCurve [3]: an S from 1 to 2, its first half through 3. sector [3]: a pie slice around 1, from 2 toward 3. ' +
        'text [1]: a label. callout [2]: a labelled box (2) pointing at a bar (1). priceLabel [1]: a bubble with the price. ' +
        'marker [1]: an arrow, dot, or flag at a bar (signals). ' +
        'longPosition, shortPosition [3]: entry (1, the box’s left edge), target (2, its right edge), stop (3’s price). ' +
        'measure [2]: price change, bars, and elapsed time. ' +
        'priceRange [2]: price change only. dateRange [2]: bars and elapsed time only.',
    },
    points: {
      type: 'array',
      items: point,
      minItems: 1,
      maxItems: 100,
      description: 'As many as the type takes (see type).',
    },
    text: {
      type: 'string',
      description:
        'A short caption beside the drawing (the label itself for text and callout). Keep it to a few words.',
    },
    shape: {
      type: 'string',
      enum: ['arrowUp', 'arrowDown', 'circle', 'flag'],
      description:
        'Markers only. arrowUp draws below its point pointing up (bullish; put the point at the bar’s low). ' +
        'arrowDown draws above pointing down (bearish; put it at the high). circle sits on the point, flag stands on it. Default circle.',
    },
    locked: {
      type: 'boolean',
      description: 'Keep the user from moving it by accident.',
    },
    hidden: {
      type: 'boolean',
      description: 'Hide the drawing while keeping it in the saved drawings.',
    },
    hiddenLevels: {
      type: 'array',
      items: {
        type: 'number',
        enum: [
          0, 0.236, 0.25, 0.382, 0.5, 0.618, 0.75, 0.786, 1, 1.272, 1.382,
          1.618, 2, 2.382, 2.618, 3, 3.618, 4.236, 5, 8, 13, 21, 34, 55, 89,
        ],
      },
      uniqueItems: true,
      description:
        'Level ratios to hide on Fibonacci drawings and Gann boxes. Each type supports its own subset: fib 0–1, fibExtension 0–2.618, ' +
        'fibChannel and trendFibTime 0–4.236, fibTimeZone the counts 0–89, fibSpeedFan and gannBox 0, 0.25, 0.382, 0.5, 0.618, 0.75, 1, ' +
        'fibCircles 0.236–4.236, fibSpeedArcs and fibWedge 0.236–1, pitchfan 0.25–1.',
    },
    id: {
      type: 'string',
      description:
        'Optional id, unique on the chart, to refer back to this drawing later.',
    },
    style: {
      type: 'object',
      description: 'Optional; omit to use the chart theme’s colors.',
      properties: {
        color: {
          type: 'string',
          description:
            'CSS color of the line, text, or marker, e.g. "#26a69a" or "red".',
        },
        lineWidth: { type: 'number', description: 'Line width in px.' },
        lineStyle: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
        fillColor: {
          type: 'string',
          description:
            'Shape fill or text background, usually translucent, e.g. "rgba(38,166,154,0.15)".',
        },
        fontSize: { type: 'number', description: 'Text size in px.' },
        fontFamily: { type: 'string' },
        bold: { type: 'boolean' },
        italic: { type: 'boolean' },
        textColor: {
          type: 'string',
          description: 'Caption color, if not the line color.',
        },
        extend: {
          type: 'string',
          enum: ['none', 'start', 'end', 'both'],
          description:
            'trendline/trendAngle/channels/fibChannel: run past the 1st point (start), the 2nd (end), or both.',
        },
        arrow: {
          type: 'string',
          enum: ['none', 'start', 'end', 'both'],
          description:
            'trendline/trendAngle/polyline/curve/doubleCurve: arrowheads on those ends.',
        },
        showStats: {
          type: 'boolean',
          description: 'trendline: show the measurement label.',
        },
        pitchfork: {
          type: 'string',
          enum: ['original', 'schiff', 'modifiedSchiff', 'inside'],
          description:
            'pitchfork: the median’s origin. schiff: point 1’s time, halfway to 2’s price. modifiedSchiff: midway between 1 and 2. inside: from there through 3.',
        },
      },
      additionalProperties: false,
    },
  },
  required: ['type', 'points'],
  additionalProperties: false,
} as const

/**
 * A ready-made tool definition (MCP's `{ name, description, inputSchema }`
 * shape) whose input is `{ annotations }`, for `drawings.replace(group,
 * input.annotations)`: each call replaces the model's previous drawings.
 */
export const annotateChartTool = {
  name: 'annotate_chart',
  description:
    'Draw a few annotations with short captions on the user’s price chart. ' +
    'Use bar times (Unix seconds) and prices from the chart data. ' +
    'Each call replaces your previous drawings. An empty list clears them. The user’s drawings are kept.',
  inputSchema: {
    type: 'object',
    properties: {
      annotations: { type: 'array', items: annotationSchema },
    },
    required: ['annotations'],
    additionalProperties: false,
  },
} as const
