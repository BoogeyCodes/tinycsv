import { parse, stringify, type ParseOptions, type StringifyOptions } from '../src/index.js'

/**
 * The data model the Studio operates on: a header row plus data rows. Every
 * transform, aggregation, join, chart and export is a pure function over this
 * shape, so the whole engine is DOM-free and unit-tested like the library.
 */
export interface Table {
  headers: string[]
  rows: string[][]
}

/** A transform, aggregation or join that could not be applied to the table. */
export class TransformError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TransformError'
  }
}

// --- numeric helpers -------------------------------------------------------

const NUMERIC_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/** True when a cell holds a finite number (ignoring surrounding whitespace). */
export function isNumeric(value: string): boolean {
  const trimmed = value.trim()
  return trimmed !== '' && NUMERIC_RE.test(trimmed)
}

/** Parse a numeric cell; callers guard with {@link isNumeric} first. */
export function toNum(value: string): number {
  return Number(value.trim())
}

/**
 * Render a computed number back to a cell string without floating-point cruft
 * (so 0.1 + 0.2 reads as 0.3). Non-finite results become an empty cell.
 */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return ''
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toPrecision(12)))
}

function columnIndex(table: Table, name: string): number {
  const i = table.headers.indexOf(name)
  if (i === -1) throw new TransformError(`unknown column "${name}"`)
  return i
}

function cloneTable(table: Table): Table {
  return { headers: table.headers.slice(), rows: table.rows.map((r) => r.slice()) }
}

function stripQuotes(token: string): string {
  if (token.length >= 2) {
    const first = token[0]
    const last = token[token.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return token.slice(1, -1)
    }
  }
  return token
}

// --- transform operations --------------------------------------------------

export type FilterOperator = '=' | '≠' | 'contains' | '>' | '<' | '≥' | '≤'

const FILTER_OPERATORS: readonly FilterOperator[] = [
  '=',
  '≠',
  'contains',
  '>',
  '<',
  '≥',
  '≤',
]

export interface FilterOp {
  kind: 'filter'
  column: string
  operator: FilterOperator
  value: string
}

export interface SortOp {
  kind: 'sort'
  column: string
  direction: 'asc' | 'desc'
}

export interface SelectOp {
  kind: 'select'
  /** Columns to keep, in the order they should appear. */
  columns: string[]
}

export interface RenameOp {
  kind: 'rename'
  column: string
  to: string
}

export interface DeriveOp {
  kind: 'derive'
  name: string
  /** `operand OP operand`, OP ∈ + - * / (numeric) or & (string concat). */
  expression: string
}

export interface LimitOp {
  kind: 'limit'
  count: number
}

export type PipelineOp = FilterOp | SortOp | SelectOp | RenameOp | DeriveOp | LimitOp

/** Keep rows whose chosen column satisfies the operator against a value. */
export function applyFilter(table: Table, op: FilterOp): Table {
  const idx = columnIndex(table, op.column)
  if (!FILTER_OPERATORS.includes(op.operator)) {
    throw new TransformError(`unknown filter operator "${op.operator}"`)
  }
  const matches = (cell: string): boolean => {
    switch (op.operator) {
      case '=':
        return cell === op.value
      case '≠':
        return cell !== op.value
      case 'contains':
        return cell.includes(op.value)
      case '>':
      case '<':
      case '≥':
      case '≤': {
        if (!isNumeric(cell) || !isNumeric(op.value)) return false
        const a = toNum(cell)
        const b = toNum(op.value)
        if (op.operator === '>') return a > b
        if (op.operator === '<') return a < b
        if (op.operator === '≥') return a >= b
        return a <= b
      }
    }
  }
  return {
    headers: table.headers.slice(),
    rows: table.rows.filter((r) => matches(r[idx] ?? '')),
  }
}

/** Sort rows by a column; numeric when the column is all-numbers, else text. */
export function applySort(table: Table, op: SortOp): Table {
  const idx = columnIndex(table, op.column)
  if (op.direction !== 'asc' && op.direction !== 'desc') {
    throw new TransformError(`sort direction must be "asc" or "desc"`)
  }
  const vals = table.rows.map((r) => r[idx] ?? '')
  const numeric = vals.some((v) => v !== '') && vals.every((v) => v === '' || isNumeric(v))
  const dir = op.direction === 'asc' ? 1 : -1
  const decorated = table.rows.map((row, i) => ({ row, i, v: row[idx] ?? '' }))
  decorated.sort((a, b) => {
    const ae = a.v === ''
    const be = b.v === ''
    if (ae && be) return a.i - b.i
    if (ae) return 1 // empty cells always sink to the bottom
    if (be) return -1
    let cmp: number
    if (numeric) cmp = toNum(a.v) - toNum(b.v)
    else cmp = a.v < b.v ? -1 : a.v > b.v ? 1 : 0
    if (cmp !== 0) return cmp * dir
    return a.i - b.i // stable tiebreak
  })
  return { headers: table.headers.slice(), rows: decorated.map((d) => d.row.slice()) }
}

/** Keep and reorder columns; dropping is simply not listing a column. */
export function applySelect(table: Table, op: SelectOp): Table {
  if (op.columns.length === 0) {
    throw new TransformError('select must keep at least one column')
  }
  const idxs = op.columns.map((c) => columnIndex(table, c))
  return {
    headers: op.columns.slice(),
    rows: table.rows.map((r) => idxs.map((i) => r[i] ?? '')),
  }
}

/** Rename a single column, leaving data untouched. */
export function applyRename(table: Table, op: RenameOp): Table {
  const idx = columnIndex(table, op.column)
  if (op.to.trim() === '') throw new TransformError('rename target must not be empty')
  const headers = table.headers.slice()
  headers[idx] = op.to
  return { headers, rows: table.rows.map((r) => r.slice()) }
}

interface DeriveParts {
  left: string
  op: string
  right: string
}

const DERIVE_OPERATORS = ['+', '-', '*', '/', '&'] as const

function parseDerive(expression: string): DeriveParts {
  const tokens = expression.trim().split(/\s+/)
  if (tokens.length !== 3) {
    throw new TransformError(
      `derive expression must be "operand OP operand": got "${expression}"`,
    )
  }
  const op = tokens[1]!
  if (!DERIVE_OPERATORS.includes(op as (typeof DERIVE_OPERATORS)[number])) {
    throw new TransformError(`unknown derive operator "${op}"`)
  }
  return { left: tokens[0]!, op, right: tokens[2]! }
}

/** Append a new column computed from a tiny two-operand expression. */
export function applyDerive(table: Table, op: DeriveOp): Table {
  if (op.name.trim() === '') throw new TransformError('derive column name must not be empty')
  const { left, op: operator, right } = parseDerive(op.expression)
  const li = table.headers.indexOf(left)
  const ri = table.headers.indexOf(right)

  let compute: (row: string[]) => string
  if (operator === '&') {
    const leftVal = (r: string[]) => (li >= 0 ? r[li] ?? '' : stripQuotes(left))
    const rightVal = (r: string[]) => (ri >= 0 ? r[ri] ?? '' : stripQuotes(right))
    compute = (r) => leftVal(r) + rightVal(r)
  } else {
    if (li < 0 && !isNumeric(left)) {
      throw new TransformError(`derive operand "${left}" is neither a column nor a number`)
    }
    if (ri < 0 && !isNumeric(right)) {
      throw new TransformError(`derive operand "${right}" is neither a column nor a number`)
    }
    const leftNum = (r: string[]) => {
      if (li < 0) return toNum(left)
      const cell = r[li] ?? ''
      return isNumeric(cell) ? toNum(cell) : NaN
    }
    const rightNum = (r: string[]) => {
      if (ri < 0) return toNum(right)
      const cell = r[ri] ?? ''
      return isNumeric(cell) ? toNum(cell) : NaN
    }
    compute = (r) => {
      const a = leftNum(r)
      const b = rightNum(r)
      let n: number
      switch (operator) {
        case '+':
          n = a + b
          break
        case '-':
          n = a - b
          break
        case '*':
          n = a * b
          break
        default: // '/'
          n = b === 0 ? NaN : a / b
      }
      return formatNumber(n)
    }
  }

  return {
    headers: [...table.headers, op.name],
    rows: table.rows.map((r) => [...r, compute(r)]),
  }
}

/** Keep only the first N rows. */
export function applyLimit(table: Table, op: LimitOp): Table {
  if (!Number.isInteger(op.count) || op.count < 0) {
    throw new TransformError(`limit must be a non-negative integer, got ${op.count}`)
  }
  return { headers: table.headers.slice(), rows: table.rows.slice(0, op.count) }
}

/** Apply a single operation, dispatching on its `kind`. */
export function applyOp(table: Table, op: PipelineOp): Table {
  switch (op.kind) {
    case 'filter':
      return applyFilter(table, op)
    case 'sort':
      return applySort(table, op)
    case 'select':
      return applySelect(table, op)
    case 'rename':
      return applyRename(table, op)
    case 'derive':
      return applyDerive(table, op)
    case 'limit':
      return applyLimit(table, op)
    default: {
      const bad = op as { kind?: unknown }
      throw new TransformError(`unknown operation "${String(bad.kind)}"`)
    }
  }
}

export interface PipelineResult {
  /** The table after as many ops as could be applied cleanly. */
  table: Table
  /** The first error message encountered, or null when the whole run applied. */
  error: string | null
  /** How many ops applied successfully before stopping. */
  appliedCount: number
  /** Index of the op that failed, or null. */
  failedIndex: number | null
}

/**
 * Fold a pipeline over a table. A failing op stops the fold and surfaces its
 * message along with the partial result — it never throws out of this call.
 */
export function applyPipeline(table: Table, ops: readonly PipelineOp[]): PipelineResult {
  let current = cloneTable(table)
  for (let i = 0; i < ops.length; i++) {
    try {
      current = applyOp(current, ops[i]!)
    } catch (e) {
      return {
        table: current,
        error: e instanceof Error ? e.message : String(e),
        appliedCount: i,
        failedIndex: i,
      }
    }
  }
  return { table: current, error: null, appliedCount: ops.length, failedIndex: null }
}

// --- group-by aggregation --------------------------------------------------

export type AggFn = 'count' | 'sum' | 'mean' | 'min' | 'max'

export interface Aggregation {
  column: string
  fn: AggFn
}

export interface GroupSpec {
  column: string
  aggregations: Aggregation[]
}

/** Group rows by one column and aggregate chosen columns into a new table. */
export function groupBy(table: Table, spec: GroupSpec): Table {
  const gi = columnIndex(table, spec.column)
  const aggIdx = spec.aggregations.map((a) =>
    a.fn === 'count' ? -1 : columnIndex(table, a.column),
  )

  const groups = new Map<string, string[][]>()
  const order: string[] = []
  for (const row of table.rows) {
    const key = row[gi] ?? ''
    let bucket = groups.get(key)
    if (!bucket) {
      bucket = []
      groups.set(key, bucket)
      order.push(key)
    }
    bucket.push(row)
  }

  const headers = [
    spec.column,
    ...spec.aggregations.map((a) => `${a.fn}(${a.fn === 'count' ? '*' : a.column})`),
  ]

  const rows = order.map((key) => {
    const bucket = groups.get(key)!
    const cells = spec.aggregations.map((a, ai) => {
      if (a.fn === 'count') return String(bucket.length)
      const idx = aggIdx[ai]!
      const nums = bucket
        .map((r) => r[idx] ?? '')
        .filter(isNumeric)
        .map(toNum)
      if (nums.length === 0) return ''
      let result: number
      switch (a.fn) {
        case 'sum':
          result = nums.reduce((s, n) => s + n, 0)
          break
        case 'mean':
          result = nums.reduce((s, n) => s + n, 0) / nums.length
          break
        case 'min':
          result = Math.min(...nums)
          break
        default: // 'max'
          result = Math.max(...nums)
      }
      return formatNumber(result)
    })
    return [key, ...cells]
  })

  return { headers, rows }
}

// --- join ------------------------------------------------------------------

export type JoinType = 'inner' | 'left'

export interface JoinSpec {
  leftKey: string
  rightKey: string
  type: JoinType
}

/**
 * Join a second table onto the first on a key column. An inner join keeps only
 * matched rows (one output row per matching right row); a left join keeps every
 * left row, padding right columns with empty cells when there is no match. The
 * right key column is dropped, and colliding right headers get a "(right)" tag.
 */
export function joinTables(left: Table, right: Table, spec: JoinSpec): Table {
  const li = columnIndex(left, spec.leftKey)
  const ri = columnIndex(right, spec.rightKey)
  if (spec.type !== 'inner' && spec.type !== 'left') {
    throw new TransformError(`join type must be "inner" or "left"`)
  }

  const rightCols = right.headers
    .map((h, i) => ({ h, i }))
    .filter((x) => x.i !== ri)
  const rightHeaders = rightCols.map((x) =>
    left.headers.includes(x.h) ? `${x.h} (right)` : x.h,
  )
  const headers = [...left.headers, ...rightHeaders]

  const index = new Map<string, string[][]>()
  for (const row of right.rows) {
    const key = row[ri] ?? ''
    let bucket = index.get(key)
    if (!bucket) {
      bucket = []
      index.set(key, bucket)
    }
    bucket.push(row)
  }

  const rows: string[][] = []
  const emptyRight = rightCols.map(() => '')
  for (const lr of left.rows) {
    const key = lr[li] ?? ''
    const matches = index.get(key)
    if (matches && matches.length > 0) {
      for (const rr of matches) {
        rows.push([...lr, ...rightCols.map((x) => rr[x.i] ?? '')])
      }
    } else if (spec.type === 'left') {
      rows.push([...lr, ...emptyRight])
    }
  }

  return { headers, rows }
}

// --- charts ----------------------------------------------------------------

export interface HistogramBucket {
  label: string
  min: number
  max: number
  count: number
}

export interface HistogramChart {
  kind: 'histogram'
  column: string
  buckets: HistogramBucket[]
  maxCount: number
  total: number
}

export interface CategoryItem {
  value: string
  count: number
}

export interface CategoryChart {
  kind: 'categories'
  column: string
  items: CategoryItem[]
  maxCount: number
  otherCount: number
  distinct: number
}

export type ColumnChart = HistogramChart | CategoryChart

export interface ChartOptions {
  bins?: number
  topN?: number
}

/**
 * Build chart DATA (never DOM) for one column: numeric columns become a bucketed
 * histogram, everything else becomes top-N value counts.
 */
export function buildChart(
  table: Table,
  column: string,
  options: ChartOptions = {},
): ColumnChart {
  const idx = columnIndex(table, column)
  const values = table.rows.map((r) => r[idx] ?? '')
  const nonEmpty = values.filter((v) => v !== '')
  const numeric = nonEmpty.length > 0 && nonEmpty.every(isNumeric)

  if (numeric) {
    const nums = nonEmpty.map(toNum)
    const min = Math.min(...nums)
    const max = Math.max(...nums)
    const binCount = Math.max(1, Math.min(options.bins ?? 8, nums.length))
    const buckets: HistogramBucket[] = []

    if (min === max) {
      buckets.push({ label: formatNumber(min), min, max, count: nums.length })
    } else {
      const width = (max - min) / binCount
      for (let b = 0; b < binCount; b++) {
        const lo = min + b * width
        const hi = b === binCount - 1 ? max : min + (b + 1) * width
        buckets.push({ label: `${formatNumber(lo)}–${formatNumber(hi)}`, min: lo, max: hi, count: 0 })
      }
      for (const n of nums) {
        let b = Math.floor((n - min) / width)
        if (b >= binCount) b = binCount - 1
        if (b < 0) b = 0
        buckets[b]!.count++
      }
    }

    return {
      kind: 'histogram',
      column,
      buckets,
      maxCount: buckets.reduce((m, b) => Math.max(m, b.count), 0),
      total: nums.length,
    }
  }

  const counts = new Map<string, number>()
  for (const v of nonEmpty) counts.set(v, (counts.get(v) ?? 0) + 1)
  const sorted = [...counts.entries()].sort((a, b) =>
    b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
  )
  const topN = options.topN ?? 8
  const top = sorted.slice(0, topN)
  const otherCount = sorted.slice(topN).reduce((s, [, n]) => s + n, 0)

  return {
    kind: 'categories',
    column,
    items: top.map(([value, count]) => ({ value, count })),
    maxCount: top.reduce((m, [, n]) => Math.max(m, n), 0),
    otherCount,
    distinct: counts.size,
  }
}

/** Build a chart for every column of the table. */
export function buildCharts(table: Table, options: ChartOptions = {}): ColumnChart[] {
  return table.headers.map((h) => buildChart(table, h, options))
}

// --- export ----------------------------------------------------------------

export type ExportFormat = 'csv' | 'tsv' | 'json' | 'markdown'

/** Convert a table to an array of header-keyed objects. */
export function tableToObjects(table: Table): Record<string, string>[] {
  return table.rows.map((row) => {
    const obj: Record<string, string> = {}
    table.headers.forEach((h, i) => {
      obj[h] = row[i] ?? ''
    })
    return obj
  })
}

function toMarkdown(table: Table): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  const head = `| ${table.headers.map(esc).join(' | ')} |`
  const sep = `| ${table.headers.map(() => '---').join(' | ')} |`
  const body = table.rows
    .map((r) => `| ${table.headers.map((_, i) => esc(r[i] ?? '')).join(' | ')} |`)
    .join('\n')
  return body ? `${head}\n${sep}\n${body}` : `${head}\n${sep}`
}

/**
 * Export the current table in one of four formats. CSV and TSV go through the
 * library's `stringify` (round-trip safe); JSON is an array of objects; Markdown
 * is a GitHub-style table for display.
 */
export function exportTable(
  table: Table,
  format: ExportFormat,
  options: StringifyOptions = {},
): string {
  const all = [table.headers, ...table.rows]
  switch (format) {
    case 'csv':
      return stringify(all, { ...options, delimiter: ',' })
    case 'tsv':
      return stringify(all, { ...options, delimiter: '\t' })
    case 'json':
      return JSON.stringify(tableToObjects(table), null, 2)
    case 'markdown':
      return toMarkdown(table)
    default: {
      const bad: never = format
      throw new TransformError(`unknown export format "${String(bad)}"`)
    }
  }
}

// --- table construction ----------------------------------------------------

/** Parse raw text into a {@link Table}, optionally taking the first row as headers. */
export function tableFromCsv(
  text: string,
  options: ParseOptions,
  firstRowIsHeader: boolean,
): Table {
  const rows = parse(text, options)
  if (rows.length === 0) return { headers: [], rows: [] }
  if (firstRowIsHeader) {
    return { headers: rows[0]!.slice(), rows: rows.slice(1) }
  }
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0)
  return {
    headers: Array.from({ length: width }, (_, i) => `Column ${i + 1}`),
    rows: rows.slice(),
  }
}

// --- pipeline serialisation (for shareable URLs) ---------------------------

function isValidOp(value: unknown): value is PipelineOp {
  if (typeof value !== 'object' || value === null) return false
  const op = value as { kind?: unknown }
  switch (op.kind) {
    case 'filter':
    case 'sort':
    case 'select':
    case 'rename':
    case 'derive':
    case 'limit':
      return true
    default:
      return false
  }
}

/** Serialise a pipeline to a compact JSON string for the URL. */
export function encodePipeline(ops: readonly PipelineOp[]): string {
  return JSON.stringify(ops)
}

/** Parse a pipeline back from JSON, dropping anything malformed (never throws). */
export function decodePipeline(text: string): PipelineOp[] {
  try {
    const parsed: unknown = JSON.parse(text)
    return Array.isArray(parsed) ? parsed.filter(isValidOp) : []
  } catch {
    return []
  }
}
