import { describe, expect, it } from 'vitest'
import {
  buildColumnStats,
  buildWorkbench,
  decodeState,
  detectDelimiter,
  encodeState,
  inferType,
  mergeState,
  newlineFor,
  roundTrip,
  type WorkbenchState,
} from '../web/model.js'

const parseOpts = {
  delimiter: ',',
  quote: '"',
  trim: false,
  skipEmptyLines: true,
} as const

describe('detectDelimiter', () => {
  it('detects commas', () => {
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',')
  })

  it('detects tabs', () => {
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t')
  })

  it('detects semicolons', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';')
  })

  it('detects pipes', () => {
    expect(detectDelimiter('a|b|c\n1|2|3')).toBe('|')
  })

  it('ignores delimiters inside quoted fields', () => {
    // Each line has one real comma; the commas inside quotes must not count.
    expect(detectDelimiter('name,note\n"a,b,c",ok\n"d,e,f",no')).toBe(',')
  })

  it('falls back to comma for delimiterless text', () => {
    expect(detectDelimiter('just one column\nanother line')).toBe(',')
  })

  it('returns comma for empty input', () => {
    expect(detectDelimiter('')).toBe(',')
  })
})

describe('inferType', () => {
  it('reports empty when there are no values', () => {
    expect(inferType(['', '', ''])).toBe('empty')
  })

  it('detects integers', () => {
    expect(inferType(['1', '2', '-3', '+4'])).toBe('integer')
  })

  it('detects numbers', () => {
    expect(inferType(['1.5', '2', '3.14', '-0.5'])).toBe('number')
  })

  it('detects booleans', () => {
    expect(inferType(['true', 'FALSE', 'Yes', 'no'])).toBe('boolean')
  })

  it('detects dates', () => {
    expect(inferType(['2026-11-08', '2026-12-01'])).toBe('date')
  })

  it('falls back to text', () => {
    expect(inferType(['alice', '42', 'bob'])).toBe('text')
  })

  it('ignores empty cells when deciding type', () => {
    expect(inferType(['1', '', '2', ''])).toBe('integer')
  })
})

describe('buildColumnStats', () => {
  it('computes fill rate, distinct and numeric min/max', () => {
    const stats = buildColumnStats(
      ['id', 'name'],
      [
        ['1', 'Alice'],
        ['2', ''],
        ['3', 'Alice'],
      ],
    )
    expect(stats[0]).toMatchObject({ type: 'integer', fillRate: 1, min: 1, max: 3 })
    expect(stats[1]!.type).toBe('text')
    expect(stats[1]!.fillRate).toBeCloseTo(2 / 3)
    expect(stats[1]!.distinct).toBe(1)
    expect(stats[1]!.min).toBeNull()
  })
})

describe('buildWorkbench', () => {
  it('uses the first row as headers when asked', () => {
    const view = buildWorkbench('id,name\n1,Alice\n2,Bob', parseOpts, true)
    expect(view.headers).toEqual(['id', 'name'])
    expect(view.rows).toHaveLength(2)
    expect(view.columnCount).toBe(2)
    expect(view.raggedRowIndexes).toEqual([])
  })

  it('synthesises headers when there is no header row', () => {
    const view = buildWorkbench('1,Alice\n2,Bob', parseOpts, false)
    expect(view.headers).toEqual(['Column 1', 'Column 2'])
    expect(view.rows).toHaveLength(2)
  })

  it('flags ragged rows against the header width', () => {
    const view = buildWorkbench('a,b,c\n1,2,3\n4,5\n6,7,8,9', parseOpts, true)
    expect(view.columnCount).toBe(3)
    expect(view.raggedRowIndexes).toEqual([1, 2])
  })

  it('uses the modal width to flag ragged rows without a header', () => {
    const view = buildWorkbench('1,2,3\n4,5,6\n7,8', parseOpts, false)
    expect(view.modalWidth).toBe(3)
    expect(view.raggedRowIndexes).toEqual([2])
  })

  it('handles empty input', () => {
    const view = buildWorkbench('', parseOpts, true)
    expect(view.headers).toEqual([])
    expect(view.rows).toEqual([])
    expect(view.columnStats).toEqual([])
  })
})

describe('roundTrip', () => {
  it('re-emits a parsed table that parses back to the same rows', () => {
    const csv = 'name,note\n"Smith, John","line1\nline2"\nAlice,ok'
    const view = buildWorkbench(csv, parseOpts, true)
    const out = roundTrip(view, { delimiter: ',', quote: '"', newline: '\n' })
    expect(buildWorkbench(out, parseOpts, true).rawRows).toEqual(view.rawRows)
  })

  it('honours the output delimiter and CRLF newline', () => {
    const view = buildWorkbench('a,b\n1,2', parseOpts, true)
    const out = roundTrip(view, { delimiter: ';', newline: newlineFor('crlf') })
    expect(out).toBe('a;b\r\n1;2')
  })
})

describe('shareable state', () => {
  const state: WorkbenchState = {
    csv: 'a,b\n1,2',
    delimiter: '\t',
    quote: '"',
    trim: true,
    skipEmptyLines: false,
    comment: '#',
    firstRowIsHeader: true,
    outDelimiter: ';',
    outNewline: 'crlf',
    quoteAll: true,
    pipeline: [],
    groupSpec: null,
    joinSpec: null,
    csv2: '',
    tab: 'source',
  }

  it('round-trips through encode and decode', () => {
    const decoded = decodeState(encodeState(state))
    expect(mergeState(state, decoded)).toEqual(state)
  })

  it('drops oversized csv but keeps the options', () => {
    const big = { ...state, csv: 'x'.repeat(5000) }
    const encoded = encodeState(big, 2000)
    expect(encoded.includes('csv=')).toBe(false)
    const decoded = decodeState(encoded)
    expect(decoded.csv).toBeUndefined()
    expect(decoded.delimiter).toBe('\t')
    expect(decoded.outNewline).toBe('crlf')
  })

  it('ignores malformed queries without throwing', () => {
    expect(decodeState('')).toEqual({})
    expect(decodeState('?h=1&garbage&nl=bogus')).toMatchObject({ firstRowIsHeader: true })
    expect(decodeState('?nl=bogus').outNewline).toBeUndefined()
  })

  it('merges partial state over defaults', () => {
    const merged = mergeState(state, { delimiter: ',', firstRowIsHeader: false })
    expect(merged.delimiter).toBe(',')
    expect(merged.firstRowIsHeader).toBe(false)
    expect(merged.quote).toBe('"')
  })
})
