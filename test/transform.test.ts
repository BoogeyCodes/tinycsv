import { describe, expect, it } from 'vitest'
import { parse } from '../src/index.js'
import {
  applyDerive,
  applyFilter,
  applyLimit,
  applyOp,
  applyPipeline,
  applyRename,
  applySelect,
  applySort,
  buildChart,
  buildCharts,
  decodePipeline,
  decodeState,
  encodePipeline,
  encodeState,
  exportTable,
  formatNumber,
  groupBy,
  isNumeric,
  joinTables,
  mergeState,
  tableFromCsv,
  tableToObjects,
  type PipelineOp,
  type Table,
  type WorkbenchState,
} from '../web/model.js'

const sales: Table = {
  headers: ['region', 'category', 'units', 'price'],
  rows: [
    ['North', 'Widgets', '4', '19.99'],
    ['South', 'Gadgets', '2', '49.5'],
    ['North', 'Widgets', '10', '19.99'],
    ['East', 'Brackets', '25', '4.25'],
    ['West', 'Gadgets', '1', '49.5'],
    ['North', 'Brackets', '40', '4.25'],
  ],
}

// --- numeric helpers -------------------------------------------------------

describe('numeric helpers', () => {
  it('recognises numbers and rejects non-numbers', () => {
    expect(isNumeric('42')).toBe(true)
    expect(isNumeric('-3.14')).toBe(true)
    expect(isNumeric(' 7 ')).toBe(true)
    expect(isNumeric('')).toBe(false)
    expect(isNumeric('12px')).toBe(false)
    expect(isNumeric('N/A')).toBe(false)
  })

  it('formats numbers without floating-point cruft', () => {
    expect(formatNumber(3)).toBe('3')
    expect(formatNumber(0.1 + 0.2)).toBe('0.3')
    expect(formatNumber(Infinity)).toBe('')
    expect(formatNumber(NaN)).toBe('')
  })
})

// --- filter ----------------------------------------------------------------

describe('filter', () => {
  it('keeps rows equal to a value', () => {
    const out = applyFilter(sales, { kind: 'filter', column: 'region', operator: '=', value: 'North' })
    expect(out.rows).toHaveLength(3)
    expect(out.rows.every((r) => r[0] === 'North')).toBe(true)
  })

  it('supports not-equal', () => {
    const out = applyFilter(sales, { kind: 'filter', column: 'region', operator: '≠', value: 'North' })
    expect(out.rows).toHaveLength(3)
  })

  it('supports contains', () => {
    const out = applyFilter(sales, { kind: 'filter', column: 'category', operator: 'contains', value: 'Gad' })
    expect(out.rows.map((r) => r[1])).toEqual(['Gadgets', 'Gadgets'])
  })

  it('compares numerically for > and ≤', () => {
    const gt = applyFilter(sales, { kind: 'filter', column: 'units', operator: '>', value: '10' })
    expect(gt.rows.map((r) => r[2])).toEqual(['25', '40'])
    const le = applyFilter(sales, { kind: 'filter', column: 'units', operator: '≤', value: '4' })
    expect(le.rows.map((r) => r[2])).toEqual(['4', '2', '1'])
  })

  it('excludes rows whose cell is not numeric for numeric operators', () => {
    const t: Table = { headers: ['n'], rows: [['5'], ['x'], ['9']] }
    const out = applyFilter(t, { kind: 'filter', column: 'n', operator: '>', value: '6' })
    expect(out.rows).toEqual([['9']])
  })

  it('throws on an unknown column', () => {
    expect(() => applyFilter(sales, { kind: 'filter', column: 'nope', operator: '=', value: 'x' })).toThrow(/unknown column/)
  })
})

// --- sort ------------------------------------------------------------------

describe('sort', () => {
  it('sorts numerically ascending', () => {
    const out = applySort(sales, { kind: 'sort', column: 'units', direction: 'asc' })
    expect(out.rows.map((r) => r[2])).toEqual(['1', '2', '4', '10', '25', '40'])
  })

  it('sorts numerically descending', () => {
    const out = applySort(sales, { kind: 'sort', column: 'price', direction: 'desc' })
    expect(out.rows.map((r) => r[3])).toEqual(['49.5', '49.5', '19.99', '19.99', '4.25', '4.25'])
  })

  it('sorts text lexicographically', () => {
    const out = applySort(sales, { kind: 'sort', column: 'region', direction: 'asc' })
    expect(out.rows.map((r) => r[0])).toEqual(['East', 'North', 'North', 'North', 'South', 'West'])
  })

  it('pushes empty cells to the end and is stable', () => {
    const t: Table = { headers: ['k', 'v'], rows: [['b', '1'], ['', '2'], ['a', '3'], ['', '4']] }
    const out = applySort(t, { kind: 'sort', column: 'k', direction: 'asc' })
    expect(out.rows.map((r) => r[1])).toEqual(['3', '1', '2', '4'])
  })
})

// --- select ----------------------------------------------------------------

describe('select', () => {
  it('keeps and reorders columns', () => {
    const out = applySelect(sales, { kind: 'select', columns: ['price', 'region'] })
    expect(out.headers).toEqual(['price', 'region'])
    expect(out.rows[0]).toEqual(['19.99', 'North'])
  })

  it('drops columns by omission', () => {
    const out = applySelect(sales, { kind: 'select', columns: ['region'] })
    expect(out.headers).toEqual(['region'])
    expect(out.rows[0]).toHaveLength(1)
  })

  it('throws on an unknown column', () => {
    expect(() => applySelect(sales, { kind: 'select', columns: ['ghost'] })).toThrow(/unknown column/)
  })

  it('throws when nothing is selected', () => {
    expect(() => applySelect(sales, { kind: 'select', columns: [] })).toThrow(/at least one/)
  })
})

// --- rename ----------------------------------------------------------------

describe('rename', () => {
  it('renames a column and leaves data intact', () => {
    const out = applyRename(sales, { kind: 'rename', column: 'units', to: 'qty' })
    expect(out.headers).toEqual(['region', 'category', 'qty', 'price'])
    expect(out.rows).toEqual(sales.rows)
  })

  it('throws on an empty target', () => {
    expect(() => applyRename(sales, { kind: 'rename', column: 'units', to: '  ' })).toThrow(/must not be empty/)
  })

  it('throws on an unknown column', () => {
    expect(() => applyRename(sales, { kind: 'rename', column: 'x', to: 'y' })).toThrow(/unknown column/)
  })
})

// --- derive ----------------------------------------------------------------

describe('derive', () => {
  it('computes a numeric product of two columns', () => {
    const out = applyDerive(sales, { kind: 'derive', name: 'total', expression: 'units * price' })
    expect(out.headers.at(-1)).toBe('total')
    expect(out.rows[0]!.at(-1)).toBe('79.96')
    expect(out.rows[3]!.at(-1)).toBe('106.25')
  })

  it('supports a numeric literal operand', () => {
    const out = applyDerive(sales, { kind: 'derive', name: 'half', expression: 'units / 2' })
    expect(out.rows[0]!.at(-1)).toBe('2')
    expect(out.rows[1]!.at(-1)).toBe('1')
  })

  it('yields an empty cell on division by zero', () => {
    const t: Table = { headers: ['a', 'b'], rows: [['10', '0'], ['10', '5']] }
    const out = applyDerive(t, { kind: 'derive', name: 'r', expression: 'a / b' })
    expect(out.rows.map((r) => r.at(-1))).toEqual(['', '2'])
  })

  it('concatenates strings with &', () => {
    const out = applyDerive(sales, { kind: 'derive', name: 'key', expression: 'region & category' })
    expect(out.rows[0]!.at(-1)).toBe('NorthWidgets')
  })

  it('concatenates with a quoted string literal', () => {
    const out = applyDerive(sales, { kind: 'derive', name: 'tag', expression: 'region & "!"' })
    expect(out.rows[0]!.at(-1)).toBe('North!')
  })

  it('rejects a malformed expression', () => {
    expect(() => applyDerive(sales, { kind: 'derive', name: 'x', expression: 'units +' })).toThrow(/operand OP operand/)
  })

  it('rejects an unknown operator', () => {
    expect(() => applyDerive(sales, { kind: 'derive', name: 'x', expression: 'units % price' })).toThrow(/unknown derive operator/)
  })

  it('rejects a non-column, non-number operand in a numeric op', () => {
    expect(() => applyDerive(sales, { kind: 'derive', name: 'x', expression: 'units * banana' })).toThrow(/neither a column nor a number/)
  })

  it('rejects an empty column name', () => {
    expect(() => applyDerive(sales, { kind: 'derive', name: '', expression: 'units + price' })).toThrow(/must not be empty/)
  })
})

// --- limit -----------------------------------------------------------------

describe('limit', () => {
  it('keeps the first N rows', () => {
    const out = applyLimit(sales, { kind: 'limit', count: 2 })
    expect(out.rows).toHaveLength(2)
  })

  it('throws on a negative count', () => {
    expect(() => applyLimit(sales, { kind: 'limit', count: -1 })).toThrow(/non-negative/)
  })
})

// --- pipeline --------------------------------------------------------------

describe('applyPipeline', () => {
  it('folds several operations in order', () => {
    const ops: PipelineOp[] = [
      { kind: 'filter', column: 'region', operator: '=', value: 'North' },
      { kind: 'derive', name: 'total', expression: 'units * price' },
      { kind: 'sort', column: 'total', direction: 'desc' },
      { kind: 'limit', count: 2 },
    ]
    const res = applyPipeline(sales, ops)
    expect(res.error).toBeNull()
    expect(res.appliedCount).toBe(4)
    expect(res.table.rows).toHaveLength(2)
    expect(res.table.rows[0]!.at(-1)).toBe('199.9')
  })

  it('stops at the first failing op and reports it', () => {
    const ops: PipelineOp[] = [
      { kind: 'filter', column: 'region', operator: '=', value: 'North' },
      { kind: 'sort', column: 'ghost', direction: 'asc' },
    ]
    const res = applyPipeline(sales, ops)
    expect(res.failedIndex).toBe(1)
    expect(res.appliedCount).toBe(1)
    expect(res.error).toMatch(/unknown column/)
    expect(res.table.rows).toHaveLength(3) // the filter still applied
  })

  it('passes the table through unchanged for an empty pipeline', () => {
    const res = applyPipeline(sales, [])
    expect(res.table).toEqual(sales)
    expect(res.table).not.toBe(sales) // but it is a copy
  })

  it('throws for an unknown op kind via applyOp', () => {
    expect(() => applyOp(sales, { kind: 'bogus' } as unknown as PipelineOp)).toThrow(/unknown operation/)
  })
})

// --- group-by --------------------------------------------------------------

describe('groupBy', () => {
  it('counts rows per group in first-seen order', () => {
    const out = groupBy(sales, { column: 'region', aggregations: [{ column: '', fn: 'count' }] })
    expect(out.headers).toEqual(['region', 'count(*)'])
    expect(out.rows).toEqual([
      ['North', '3'],
      ['South', '1'],
      ['East', '1'],
      ['West', '1'],
    ])
  })

  it('sums and averages numeric columns', () => {
    const out = groupBy(sales, {
      column: 'category',
      aggregations: [
        { column: 'units', fn: 'sum' },
        { column: 'units', fn: 'mean' },
      ],
    })
    expect(out.headers).toEqual(['category', 'sum(units)', 'mean(units)'])
    const widgets = out.rows.find((r) => r[0] === 'Widgets')!
    expect(widgets[1]).toBe('14')
    expect(widgets[2]).toBe('7')
  })

  it('computes min and max', () => {
    const out = groupBy(sales, {
      column: 'region',
      aggregations: [
        { column: 'units', fn: 'min' },
        { column: 'units', fn: 'max' },
      ],
    })
    const north = out.rows.find((r) => r[0] === 'North')!
    expect(north[1]).toBe('4')
    expect(north[2]).toBe('40')
  })

  it('yields an empty cell when a group has no numeric values', () => {
    const t: Table = { headers: ['g', 'v'], rows: [['a', 'x'], ['a', 'y']] }
    const out = groupBy(t, { column: 'g', aggregations: [{ column: 'v', fn: 'sum' }] })
    expect(out.rows).toEqual([['a', '']])
  })

  it('throws when the aggregation column is unknown', () => {
    expect(() => groupBy(sales, { column: 'region', aggregations: [{ column: 'ghost', fn: 'sum' }] })).toThrow(/unknown column/)
  })
})

// --- join ------------------------------------------------------------------

const regions: Table = {
  headers: ['region', 'lead', 'target'],
  rows: [
    ['North', 'Ayesha', '500'],
    ['South', 'Bilal', '350'],
    ['East', 'Chen', '400'],
  ],
}

describe('joinTables', () => {
  it('inner-joins and drops the right key column', () => {
    const out = joinTables(sales, regions, { leftKey: 'region', rightKey: 'region', type: 'inner' })
    expect(out.headers).toEqual(['region', 'category', 'units', 'price', 'lead', 'target'])
    expect(out.rows.every((r) => r.length === 6)).toBe(true)
  })

  it('drops unmatched left rows on an inner join', () => {
    const out = joinTables(sales, regions, { leftKey: 'region', rightKey: 'region', type: 'inner' })
    // West has no match in regions, so it is dropped.
    expect(out.rows.some((r) => r[0] === 'West')).toBe(false)
    expect(out.rows).toHaveLength(5)
  })

  it('keeps unmatched left rows with empty right cells on a left join', () => {
    const out = joinTables(sales, regions, { leftKey: 'region', rightKey: 'region', type: 'left' })
    expect(out.rows).toHaveLength(6)
    const west = out.rows.find((r) => r[0] === 'West')!
    expect(west[4]).toBe('')
    expect(west[5]).toBe('')
  })

  it('produces one output row per matching right row (one-to-many)', () => {
    const dupes: Table = {
      headers: ['region', 'note'],
      rows: [['North', 'a'], ['North', 'b']],
    }
    const left: Table = { headers: ['region', 'x'], rows: [['North', '1']] }
    const out = joinTables(left, dupes, { leftKey: 'region', rightKey: 'region', type: 'inner' })
    expect(out.rows).toHaveLength(2)
    expect(out.rows.map((r) => r.at(-1))).toEqual(['a', 'b'])
  })

  it('tags colliding right headers', () => {
    const left: Table = { headers: ['id', 'name'], rows: [['1', 'a']] }
    const right: Table = { headers: ['id', 'name'], rows: [['1', 'b']] }
    const out = joinTables(left, right, { leftKey: 'id', rightKey: 'id', type: 'inner' })
    expect(out.headers).toEqual(['id', 'name', 'name (right)'])
    expect(out.rows[0]).toEqual(['1', 'a', 'b'])
  })

  it('throws when the key column is missing', () => {
    expect(() => joinTables(sales, regions, { leftKey: 'ghost', rightKey: 'region', type: 'inner' })).toThrow(/unknown column/)
  })
})

// --- charts ----------------------------------------------------------------

describe('buildChart', () => {
  it('buckets a numeric column into a histogram whose counts sum to the total', () => {
    const chart = buildChart(sales, 'units', { bins: 4 })
    expect(chart.kind).toBe('histogram')
    if (chart.kind !== 'histogram') return
    expect(chart.total).toBe(6)
    expect(chart.buckets.reduce((s, b) => s + b.count, 0)).toBe(6)
    expect(chart.maxCount).toBe(Math.max(...chart.buckets.map((b) => b.count)))
  })

  it('collapses a constant numeric column into a single bucket', () => {
    const t: Table = { headers: ['n'], rows: [['5'], ['5'], ['5']] }
    const chart = buildChart(t, 'n')
    if (chart.kind !== 'histogram') throw new Error('expected histogram')
    expect(chart.buckets).toHaveLength(1)
    expect(chart.buckets[0]!.count).toBe(3)
  })

  it('counts top categories for a text column', () => {
    const chart = buildChart(sales, 'region', { topN: 2 })
    expect(chart.kind).toBe('categories')
    if (chart.kind !== 'categories') return
    expect(chart.items[0]).toEqual({ value: 'North', count: 3 })
    expect(chart.items).toHaveLength(2)
    expect(chart.otherCount).toBe(2) // South + West had 1 each, East too → but only top2 kept
    expect(chart.distinct).toBe(4)
  })

  it('treats an all-empty column as categorical with no items', () => {
    const t: Table = { headers: ['e'], rows: [[''], ['']] }
    const chart = buildChart(t, 'e')
    expect(chart.kind).toBe('categories')
    if (chart.kind !== 'categories') return
    expect(chart.items).toHaveLength(0)
    expect(chart.distinct).toBe(0)
  })

  it('builds a chart for every column', () => {
    const charts = buildCharts(sales)
    expect(charts.map((c) => c.column)).toEqual(['region', 'category', 'units', 'price'])
  })
})

// --- export ----------------------------------------------------------------

describe('exportTable', () => {
  const tiny: Table = { headers: ['a', 'b'], rows: [['1', 'x,y'], ['2', 'he said "hi"']] }

  it('exports CSV that parses back to the original table', () => {
    const csv = exportTable(tiny, 'csv')
    expect(parse(csv)).toEqual([tiny.headers, ...tiny.rows])
  })

  it('exports TSV that parses back with a tab delimiter', () => {
    const tsv = exportTable(tiny, 'tsv')
    expect(parse(tsv, { delimiter: '\t' })).toEqual([tiny.headers, ...tiny.rows])
  })

  it('exports JSON as an array of header-keyed objects', () => {
    const json = exportTable(tiny, 'json')
    expect(JSON.parse(json)).toEqual([
      { a: '1', b: 'x,y' },
      { a: '2', b: 'he said "hi"' },
    ])
  })

  it('exports a Markdown table with a separator row', () => {
    const md = exportTable({ headers: ['a', 'b'], rows: [['1', '2']] }, 'markdown')
    expect(md).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |')
  })

  it('escapes pipes and newlines in Markdown', () => {
    const md = exportTable({ headers: ['x'], rows: [['a|b'], ['c\nd']] }, 'markdown')
    expect(md).toContain('a\\|b')
    expect(md).toContain('c d')
  })

  it('round-trips objects through tableToObjects', () => {
    expect(tableToObjects(tiny)).toEqual([
      { a: '1', b: 'x,y' },
      { a: '2', b: 'he said "hi"' },
    ])
  })

  it('honours quoteAll for CSV output', () => {
    const csv = exportTable({ headers: ['a'], rows: [['1']] }, 'csv', { quoteAll: true })
    expect(csv).toBe('"a"\n"1"')
  })
})

// --- table construction ----------------------------------------------------

describe('tableFromCsv', () => {
  it('takes the first row as headers', () => {
    const t = tableFromCsv('a,b\n1,2\n3,4', { delimiter: ',' }, true)
    expect(t.headers).toEqual(['a', 'b'])
    expect(t.rows).toEqual([['1', '2'], ['3', '4']])
  })

  it('synthesises headers when there is none', () => {
    const t = tableFromCsv('1,2\n3,4', { delimiter: ',' }, false)
    expect(t.headers).toEqual(['Column 1', 'Column 2'])
    expect(t.rows).toHaveLength(2)
  })

  it('returns an empty table for empty input', () => {
    expect(tableFromCsv('', { delimiter: ',' }, true)).toEqual({ headers: [], rows: [] })
  })
})

// --- pipeline serialisation -------------------------------------------------

describe('pipeline serialisation', () => {
  const ops: PipelineOp[] = [
    { kind: 'filter', column: 'region', operator: '=', value: 'North' },
    { kind: 'limit', count: 5 },
  ]

  it('round-trips a pipeline through encode and decode', () => {
    expect(decodePipeline(encodePipeline(ops))).toEqual(ops)
  })

  it('drops malformed entries without throwing', () => {
    expect(decodePipeline('not json')).toEqual([])
    expect(decodePipeline('[{"kind":"bogus"},{"kind":"limit","count":1}]')).toEqual([
      { kind: 'limit', count: 1 },
    ])
  })
})

// --- extended shareable state -----------------------------------------------

describe('extended shareable state', () => {
  const base: WorkbenchState = {
    csv: 'region,units\nNorth,4',
    delimiter: ',',
    quote: '"',
    trim: false,
    skipEmptyLines: true,
    comment: '',
    firstRowIsHeader: true,
    outDelimiter: ',',
    outNewline: 'lf',
    quoteAll: false,
    pipeline: [{ kind: 'filter', column: 'region', operator: '=', value: 'North' }],
    groupSpec: { column: 'region', aggregations: [{ column: 'units', fn: 'sum' }] },
    joinSpec: { leftKey: 'region', rightKey: 'region', type: 'left' },
    csv2: 'region,lead\nNorth,Ayesha',
    tab: 'charts',
  }

  it('round-trips the pipeline, group, join, second dataset and tab', () => {
    const decoded = decodeState(encodeState(base))
    const merged = mergeState(base, decoded)
    expect(merged.pipeline).toEqual(base.pipeline)
    expect(merged.groupSpec).toEqual(base.groupSpec)
    expect(merged.joinSpec).toEqual(base.joinSpec)
    expect(merged.csv2).toBe(base.csv2)
    expect(merged.tab).toBe('charts')
  })

  it('omits an empty pipeline and null specs from the link', () => {
    const plain: WorkbenchState = { ...base, pipeline: [], groupSpec: null, joinSpec: null, csv2: '', tab: 'source' }
    const encoded = encodeState(plain)
    expect(encoded).not.toContain('p=')
    expect(encoded).not.toContain('g=')
    expect(encoded).not.toContain('j=')
    expect(encoded).not.toContain('csv2=')
  })

  it('ignores malformed pipeline/group/join query parts', () => {
    const decoded = decodeState('p=%7Bbad&g=nope&j=nope&tab=bogus')
    expect(decoded.pipeline).toEqual([])
    expect(decoded.groupSpec).toBeNull()
    expect(decoded.joinSpec).toBeNull()
    expect(decoded.tab).toBeUndefined()
  })
})
