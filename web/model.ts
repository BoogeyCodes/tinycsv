import {
  parse,
  stringify,
  type ParseOptions,
  type StringifyOptions,
} from '../src/index.js'
import {
  decodePipeline,
  encodePipeline,
  type GroupSpec,
  type JoinSpec,
  type PipelineOp,
  type Table,
} from './transform.js'

// Re-export the Studio engine so the whole model surface lives behind
// `web/model.ts` and is unit-tested as one unit.
export * from './transform.js'

/** Inferred, coarse-grained value type for a column. */
export type ColumnType =
  | 'integer'
  | 'number'
  | 'boolean'
  | 'date'
  | 'text'
  | 'empty'

/** Summary statistics for a single column of the parsed table. */
export interface ColumnStat {
  name: string
  index: number
  /** Fraction of data rows with a non-empty value, 0..1. */
  fillRate: number
  type: ColumnType
  /** Number of distinct non-empty values. */
  distinct: number
  /** For numeric columns only; null otherwise. */
  min: number | null
  max: number | null
}

/** The pure, DOM-free view of a parsed workbench, ready to render. */
export interface WorkbenchView {
  headers: string[]
  /** Data rows only (the header row is removed when firstRowIsHeader is on). */
  rows: string[][]
  /** Every row as parsed, header included. Used for round-tripping. */
  rawRows: string[][]
  /** The reference column count that ragged rows are measured against. */
  modalWidth: number
  columnCount: number
  rowCount: number
  /** Indexes into `rows` whose field count differs from modalWidth. */
  raggedRowIndexes: number[]
  columnStats: ColumnStat[]
}

/** How the output newline is represented in shareable state. */
export type NewlineKind = 'lf' | 'crlf'

/** The Studio panels the UI can show. */
export type StudioTab = 'source' | 'pipeline' | 'groupjoin' | 'charts' | 'export'

export const STUDIO_TABS: readonly StudioTab[] = [
  'source',
  'pipeline',
  'groupjoin',
  'charts',
  'export',
]

/** The complete, serialisable state of the Studio session. */
export interface WorkbenchState {
  csv: string
  delimiter: string
  quote: string
  trim: boolean
  skipEmptyLines: boolean
  comment: string
  firstRowIsHeader: boolean
  outDelimiter: string
  outNewline: NewlineKind
  quoteAll: boolean
  /** The ordered transform pipeline applied to the parsed table. */
  pipeline: PipelineOp[]
  /** Active group-by specification, or null when not grouping. */
  groupSpec: GroupSpec | null
  /** Active join specification, or null when not joining. */
  joinSpec: JoinSpec | null
  /** A second dataset to join against (inlined into the link when small). */
  csv2: string
  /** The panel the UI is showing. */
  tab: StudioTab
}

/** The delimiter candidates the auto-detector considers, best-first on ties. */
export const DELIMITER_CANDIDATES: readonly string[] = [',', '\t', ';', '|']

/**
 * Guess the most likely field delimiter for a block of CSV/TSV text.
 *
 * For each candidate it counts occurrences outside quoted sections on each of the
 * first sampled lines, then prefers the candidate that appears a consistent,
 * non-zero number of times on every line (most columns wins ties). When nothing
 * is consistent it falls back to the highest total count, and finally to a comma.
 */
export function detectDelimiter(
  text: string,
  candidates: readonly string[] = DELIMITER_CANDIDATES,
): string {
  const lines = sampleLines(text, 10)
  if (lines.length === 0) return candidates[0] ?? ','

  let bestConsistent: { delimiter: string; count: number } | null = null
  let bestTotal: { delimiter: string; count: number } | null = null

  for (const candidate of candidates) {
    const counts = lines.map((line) => countOutsideQuotes(line, candidate))
    const total = counts.reduce((sum, n) => sum + n, 0)
    if (total > 0 && (bestTotal === null || total > bestTotal.count)) {
      bestTotal = { delimiter: candidate, count: total }
    }

    const first = counts[0] ?? 0
    const consistent = first > 0 && counts.every((n) => n === first)
    if (consistent && (bestConsistent === null || first > bestConsistent.count)) {
      bestConsistent = { delimiter: candidate, count: first }
    }
  }

  if (bestConsistent) return bestConsistent.delimiter
  if (bestTotal) return bestTotal.delimiter
  return candidates[0] ?? ','
}

/**
 * Infer a coarse type for a set of column values. Empty strings are ignored for
 * the type decision; a column with no values at all is reported as `empty`.
 */
export function inferType(values: readonly string[]): ColumnType {
  const nonEmpty = values.filter((v) => v !== '')
  if (nonEmpty.length === 0) return 'empty'

  if (nonEmpty.every(isBooleanish)) return 'boolean'
  if (nonEmpty.every(isInteger)) return 'integer'
  if (nonEmpty.every(isNumber)) return 'number'
  if (nonEmpty.every(isDateish)) return 'date'
  return 'text'
}

/** Build the per-column statistics for an already-split table. */
export function buildColumnStats(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): ColumnStat[] {
  return headers.map((name, index) => {
    const values = rows.map((row) => row[index] ?? '')
    const nonEmpty = values.filter((v) => v !== '')
    const type = inferType(values)

    let min: number | null = null
    let max: number | null = null
    if (type === 'integer' || type === 'number') {
      for (const value of nonEmpty) {
        const n = Number(value)
        if (Number.isNaN(n)) continue
        min = min === null ? n : Math.min(min, n)
        max = max === null ? n : Math.max(max, n)
      }
    }

    return {
      name,
      index,
      fillRate: values.length === 0 ? 0 : nonEmpty.length / values.length,
      type,
      distinct: new Set(nonEmpty).size,
      min,
      max,
    }
  })
}

/**
 * The heart of the workbench: turn raw text plus options into a fully-described,
 * renderable view. Pure and DOM-free, so it is unit-tested like the library.
 */
export function buildWorkbench(
  csvText: string,
  options: ParseOptions,
  firstRowIsHeader: boolean,
): WorkbenchView {
  const rawRows = parse(csvText, options)

  let headers: string[]
  let rows: string[][]
  if (firstRowIsHeader && rawRows.length > 0) {
    headers = rawRows[0]!.slice()
    rows = rawRows.slice(1)
  } else {
    const width = modalRowWidth(rawRows)
    headers = Array.from({ length: width }, (_, i) => `Column ${i + 1}`)
    rows = rawRows.slice()
  }

  const columnCount = headers.length
  const raggedRowIndexes: number[] = []
  rows.forEach((row, index) => {
    if (row.length !== columnCount) raggedRowIndexes.push(index)
  })

  return {
    headers,
    rows,
    rawRows,
    modalWidth: columnCount,
    columnCount,
    rowCount: rows.length,
    raggedRowIndexes,
    columnStats: buildColumnStats(headers, rows),
  }
}

/**
 * Re-emit a parsed view as CSV text, proving the parse/stringify round trip.
 * The full table (header included when present) is serialised with the given
 * output options.
 */
export function roundTrip(
  view: WorkbenchView,
  options: StringifyOptions,
): string {
  return stringify(view.rawRows, options)
}

const STATE_KEYS: readonly (keyof WorkbenchState)[] = [
  'csv',
  'delimiter',
  'quote',
  'trim',
  'skipEmptyLines',
  'comment',
  'firstRowIsHeader',
  'outDelimiter',
  'outNewline',
  'quoteAll',
  'pipeline',
  'groupSpec',
  'joinSpec',
  'csv2',
  'tab',
]

/**
 * Encode workbench state into a URL query string (without the leading `?`).
 * The CSV text is only included when it is small enough to keep links sane;
 * larger pastes are dropped from the link but every option is preserved.
 */
export function encodeState(
  state: WorkbenchState,
  maxCsvBytes = 2000,
): string {
  const parts: string[] = []
  const push = (key: string, value: string) =>
    parts.push(`${key}=${encodeURIComponent(value)}`)

  if (byteLength(state.csv) <= maxCsvBytes && state.csv !== '') {
    push('csv', state.csv)
  }
  push('d', state.delimiter)
  push('q', state.quote)
  push('t', state.trim ? '1' : '0')
  push('s', state.skipEmptyLines ? '1' : '0')
  push('c', state.comment)
  push('h', state.firstRowIsHeader ? '1' : '0')
  push('od', state.outDelimiter)
  push('nl', state.outNewline)
  push('qa', state.quoteAll ? '1' : '0')
  if (state.pipeline.length > 0) push('p', encodePipeline(state.pipeline))
  if (state.groupSpec) push('g', JSON.stringify(state.groupSpec))
  if (state.joinSpec) push('j', JSON.stringify(state.joinSpec))
  if (state.csv2 !== '' && byteLength(state.csv2) <= maxCsvBytes) {
    push('csv2', state.csv2)
  }
  push('tab', state.tab)
  return parts.join('&')
}

/**
 * Decode a URL query string back into partial workbench state. Unknown or
 * malformed keys are ignored, so a hand-edited link never throws.
 */
export function decodeState(query: string): Partial<WorkbenchState> {
  const raw = query.startsWith('?') ? query.slice(1) : query
  const map = new Map<string, string>()
  for (const pair of raw.split('&')) {
    if (pair === '') continue
    const eq = pair.indexOf('=')
    const key = eq === -1 ? pair : pair.slice(0, eq)
    const value = eq === -1 ? '' : pair.slice(eq + 1)
    try {
      map.set(key, decodeURIComponent(value))
    } catch {
      map.set(key, value)
    }
  }

  const out: Partial<WorkbenchState> = {}
  if (map.has('csv')) out.csv = map.get('csv')!
  if (map.has('d')) out.delimiter = map.get('d')!
  if (map.has('q')) out.quote = map.get('q')!
  if (map.has('t')) out.trim = map.get('t') === '1'
  if (map.has('s')) out.skipEmptyLines = map.get('s') === '1'
  if (map.has('c')) out.comment = map.get('c')!
  if (map.has('h')) out.firstRowIsHeader = map.get('h') === '1'
  if (map.has('od')) out.outDelimiter = map.get('od')!
  if (map.has('nl')) {
    const nl = map.get('nl')
    if (nl === 'lf' || nl === 'crlf') out.outNewline = nl
  }
  if (map.has('qa')) out.quoteAll = map.get('qa') === '1'
  if (map.has('p')) out.pipeline = decodePipeline(map.get('p')!)
  if (map.has('g')) out.groupSpec = parseGroupSpec(map.get('g')!)
  if (map.has('j')) out.joinSpec = parseJoinSpec(map.get('j')!)
  if (map.has('csv2')) out.csv2 = map.get('csv2')!
  if (map.has('tab')) {
    const tab = map.get('tab')
    if (STUDIO_TABS.includes(tab as StudioTab)) out.tab = tab as StudioTab
  }
  return out
}

/** Parse a group-by spec from JSON, returning null when it is malformed. */
function parseGroupSpec(text: string): GroupSpec | null {
  try {
    const value = JSON.parse(text) as GroupSpec
    if (
      value &&
      typeof value.column === 'string' &&
      Array.isArray(value.aggregations)
    ) {
      return value
    }
  } catch {
    /* ignore malformed links */
  }
  return null
}

/** Parse a join spec from JSON, returning null when it is malformed. */
function parseJoinSpec(text: string): JoinSpec | null {
  try {
    const value = JSON.parse(text) as JoinSpec
    if (
      value &&
      typeof value.leftKey === 'string' &&
      typeof value.rightKey === 'string' &&
      (value.type === 'inner' || value.type === 'left')
    ) {
      return value
    }
  } catch {
    /* ignore malformed links */
  }
  return null
}

/** Merge decoded partial state over defaults into a complete state. */
export function mergeState(
  defaults: WorkbenchState,
  partial: Partial<WorkbenchState>,
): WorkbenchState {
  const merged = { ...defaults }
  for (const key of STATE_KEYS) {
    const value = partial[key]
    if (value !== undefined) {
      // Each key keeps its own type; the cast reunites the narrowed unions.
      ;(merged as Record<string, unknown>)[key] = value
    }
  }
  return merged
}

/** Turn the chosen newline kind into the literal string the library expects. */
export function newlineFor(kind: NewlineKind): string {
  return kind === 'crlf' ? '\r\n' : '\n'
}

/** Project a parsed view into the plain {@link Table} the Studio engine folds over. */
export function viewToTable(view: WorkbenchView): Table {
  return { headers: view.headers.slice(), rows: view.rows.map((r) => r.slice()) }
}

// --- internals -------------------------------------------------------------

function sampleLines(text: string, limit: number): string[] {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '')
  return lines.slice(0, limit)
}

function countOutsideQuotes(line: string, delimiter: string): number {
  let count = 0
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && ch === delimiter) count++
  }
  return count
}

function modalRowWidth(rows: readonly (readonly string[])[]): number {
  if (rows.length === 0) return 0
  const tally = new Map<number, number>()
  for (const row of rows) {
    tally.set(row.length, (tally.get(row.length) ?? 0) + 1)
  }
  let bestWidth = 0
  let bestCount = -1
  for (const [width, count] of tally) {
    if (count > bestCount || (count === bestCount && width > bestWidth)) {
      bestWidth = width
      bestCount = count
    }
  }
  return bestWidth
}

function isInteger(value: string): boolean {
  return /^[+-]?\d+$/.test(value)
}

function isNumber(value: string): boolean {
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(value)
}

function isBooleanish(value: string): boolean {
  return /^(true|false|yes|no)$/i.test(value)
}

function isDateish(value: string): boolean {
  // ISO-ish (2026-11-08, 2026/11/08) or day/month style (08-11-2026, 11/08/2026).
  if (!/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(value)) {
    return false
  }
  return !Number.isNaN(Date.parse(value))
}

function byteLength(text: string): number {
  // Approximate UTF-8 byte length without pulling in a DOM/Node encoder.
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}
