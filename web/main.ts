import type { ParseOptions, StringifyOptions } from '../src/index.js'
import {
  applyPipeline,
  buildCharts,
  buildWorkbench,
  decodeState,
  detectDelimiter,
  encodeState,
  exportTable,
  groupBy,
  joinTables,
  mergeState,
  newlineFor,
  roundTrip,
  tableFromCsv,
  viewToTable,
  STUDIO_TABS,
  type AggFn,
  type ColumnChart,
  type ColumnStat,
  type ExportFormat,
  type FilterOperator,
  type NewlineKind,
  type PipelineOp,
  type StudioTab,
  type Table,
  type WorkbenchState,
  type WorkbenchView,
} from './model.js'
import { JOIN_SAMPLES, SAMPLES } from './samples.js'

const DEFAULT_STATE: WorkbenchState = {
  csv: '',
  delimiter: ',',
  quote: '"',
  trim: false,
  skipEmptyLines: true,
  comment: '',
  firstRowIsHeader: true,
  outDelimiter: ',',
  outNewline: 'lf',
  quoteAll: false,
  pipeline: [],
  groupSpec: null,
  joinSpec: null,
  csv2: '',
  tab: 'source',
}

const DELIMS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'Comma', value: ',' },
  { label: 'Tab', value: '\t' },
  { label: 'Semicolon', value: ';' },
  { label: 'Pipe', value: '|' },
]

const NEWLINES: ReadonlyArray<{ label: string; value: NewlineKind }> = [
  { label: 'LF (\\n)', value: 'lf' },
  { label: 'CRLF (\\r\\n)', value: 'crlf' },
]

const TAB_LABELS: Record<StudioTab, string> = {
  source: 'Source',
  pipeline: 'Pipeline',
  groupjoin: 'Group & Join',
  charts: 'Charts',
  export: 'Export',
}

const FILTER_OPERATORS: readonly FilterOperator[] = ['=', '≠', 'contains', '>', '<', '≥', '≤']
const AGG_FNS: readonly AggFn[] = ['count', 'sum', 'mean', 'min', 'max']
const FORMATS: ReadonlyArray<{ label: string; value: ExportFormat; ext: string; mime: string }> = [
  { label: 'CSV', value: 'csv', ext: 'csv', mime: 'text/csv' },
  { label: 'TSV', value: 'tsv', ext: 'tsv', mime: 'text/tab-separated-values' },
  { label: 'JSON', value: 'json', ext: 'json', mime: 'application/json' },
  { label: 'Markdown', value: 'markdown', ext: 'md', mime: 'text/markdown' },
]

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing element #${id}`)
  return el
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

function option(value: string, label = value): HTMLOptionElement {
  const o = make('option')
  o.value = value
  o.textContent = label
  return o
}

function select(values: readonly string[], current: string): HTMLSelectElement {
  const sel = make('select', 'text-in')
  for (const v of values) sel.appendChild(option(v))
  if (values.includes(current)) sel.value = current
  return sel
}

const els = {
  tabbar: $('tabbar'),
  csv: $('csv') as HTMLTextAreaElement,
  csv2: $('csv2') as HTMLTextAreaElement,
  out: $('out') as HTMLTextAreaElement,
  quote: $('quote') as HTMLInputElement,
  comment: $('comment') as HTMLInputElement,
  delimCustom: $('delim-custom') as HTMLInputElement,
  header: $('header') as HTMLInputElement,
  trim: $('trim') as HTMLInputElement,
  skipEmpty: $('skip-empty') as HTMLInputElement,
  quoteAll: $('quote-all') as HTMLInputElement,
  file: $('file') as HTMLInputElement,
  download: $('download') as HTMLAnchorElement,
  samples: $('samples'),
  samples2: $('samples2'),
  delimPresets: $('delim-presets'),
  outDelimPresets: $('out-delim-presets'),
  newlinePresets: $('newline-presets'),
  formatPresets: $('format-presets'),
  formatNote: $('format-note'),
  delimNote: $('delim-note'),
  summary: $('summary'),
  sourceTable: $('source-table'),
  stats: $('stats'),
  inputSize: $('input-size'),
  opBuilder: $('op-builder'),
  opList: $('op-list'),
  pipelineSummary: $('pipeline-summary'),
  pipelineError: $('pipeline-error'),
  pipelineTable: $('pipeline-table'),
  groupBuilder: $('group-builder'),
  groupSummary: $('group-summary'),
  groupTable: $('group-table'),
  joinBuilder: $('join-builder'),
  joinSummary: $('join-summary'),
  joinTable: $('join-table'),
  chartsBanner: $('charts-banner'),
  chartsGrid: $('charts-grid'),
  exportSummary: $('export-summary'),
  toast: $('toast'),
}

let state: WorkbenchState = { ...DEFAULT_STATE }
let exportFormat: ExportFormat = 'csv'
let addOpKind: PipelineOp['kind'] = 'filter'

// --- derived model ---------------------------------------------------------

function parseOptions(): ParseOptions {
  return {
    delimiter: state.delimiter || ',',
    quote: state.quote || '"',
    trim: state.trim,
    skipEmptyLines: state.skipEmptyLines,
    comment: state.comment || undefined,
  }
}

function stringifyOptions(): StringifyOptions {
  return {
    delimiter: state.outDelimiter || ',',
    quote: state.quote || '"',
    newline: newlineFor(state.outNewline),
    quoteAll: state.quoteAll,
  }
}

interface Derived {
  baseView: WorkbenchView
  baseTable: Table
  resultTable: Table
  pipelineError: string | null
  appliedCount: number
}

function derive(): Derived {
  const baseView = buildWorkbench(state.csv, parseOptions(), state.firstRowIsHeader)
  const baseTable = viewToTable(baseView)
  const result = applyPipeline(baseTable, state.pipeline)
  return {
    baseView,
    baseTable,
    resultTable: result.table,
    pipelineError: result.error,
    appliedCount: result.appliedCount,
  }
}

// --- segmented-control builders --------------------------------------------

function buildSegButtons(
  container: HTMLElement,
  items: ReadonlyArray<{ label: string; value: string }>,
  get: () => string,
  set: (value: string) => void,
): () => void {
  const buttons = items.map((item) => {
    const btn = make('button')
    btn.type = 'button'
    btn.textContent = item.label
    btn.addEventListener('click', () => {
      set(item.value)
      render()
    })
    container.appendChild(btn)
    return { btn, value: item.value }
  })
  return () => {
    const current = get()
    for (const { btn, value } of buttons) btn.classList.toggle('active', value === current)
  }
}

const refreshDelims = buildSegButtons(
  els.delimPresets,
  DELIMS,
  () => state.delimiter,
  (value) => {
    state.delimiter = value
    els.delimCustom.value = ''
  },
)
const refreshOutDelims = buildSegButtons(
  els.outDelimPresets,
  DELIMS,
  () => state.outDelimiter,
  (value) => {
    state.outDelimiter = value
  },
)
const refreshNewlines = buildSegButtons(
  els.newlinePresets,
  NEWLINES,
  () => state.outNewline,
  (value) => {
    state.outNewline = value as NewlineKind
  },
)
const refreshFormats = buildSegButtons(
  els.formatPresets,
  FORMATS,
  () => exportFormat,
  (value) => {
    exportFormat = value as ExportFormat
  },
)

function buildTabs(): () => void {
  const buttons = STUDIO_TABS.map((tab) => {
    const btn = make('button', 'tab')
    btn.type = 'button'
    btn.textContent = TAB_LABELS[tab]
    btn.addEventListener('click', () => {
      state.tab = tab
      render()
    })
    els.tabbar.appendChild(btn)
    return { btn, tab }
  })
  return () => {
    for (const { btn, tab } of buttons) btn.classList.toggle('active', tab === state.tab)
    for (const tab of STUDIO_TABS) {
      $(`panel-${tab}`).hidden = tab !== state.tab
    }
  }
}
const refreshTabs = buildTabs()

function buildSamples(container: HTMLElement, list: typeof SAMPLES, apply: (s: (typeof SAMPLES)[number]) => void): void {
  for (const sample of list) {
    const btn = make('button', 'btn ghost sample-btn', sample.label)
    btn.type = 'button'
    btn.title = sample.description
    btn.addEventListener('click', () => {
      apply(sample)
      render()
    })
    container.appendChild(btn)
  }
}

// --- rendering --------------------------------------------------------------

function render(): void {
  refreshTabs()
  refreshDelims()
  refreshOutDelims()
  refreshNewlines()
  refreshFormats()
  highlightActiveSample()

  const bytes = new Blob([state.csv]).size
  els.inputSize.textContent = state.csv ? `${formatBytes(bytes)} • ${countLines(state.csv)} lines` : ''

  const d = derive()
  renderSummary(d.baseView)
  renderTable(els.sourceTable, d.baseView.headers, d.baseView.rows, d.baseView.raggedRowIndexes)
  renderStats(d.baseView.columnStats, d.baseView.rows.length)

  renderPipeline(d)
  renderGroupJoin(d)
  renderCharts(d)
  renderExport(d)

  saveToUrl()
}

function renderSummary(view: WorkbenchView): void {
  els.summary.innerHTML = ''
  if (view.rawRows.length === 0) return
  const chips: Array<{ text: string; warn?: boolean }> = [
    { text: `${view.rows.length} rows` },
    { text: `${view.columnCount} cols` },
  ]
  chips.push(
    view.raggedRowIndexes.length > 0
      ? { text: `${view.raggedRowIndexes.length} ragged`, warn: true }
      : { text: 'uniform width' },
  )
  for (const chip of chips) {
    const span = make('span', chip.warn ? 'chip warn' : 'chip', chip.text)
    els.summary.appendChild(span)
  }
}

const MAX_ROWS = 400

function renderTable(
  host: HTMLElement,
  headers: readonly string[],
  rows: readonly string[][],
  ragged: readonly number[] = [],
): void {
  host.innerHTML = ''
  if (headers.length === 0 && rows.length === 0) {
    host.appendChild(make('div', 'empty-state', 'Nothing to show yet.'))
    return
  }
  const raggedSet = new Set(ragged)
  const table = make('table')
  const thead = make('thead')
  const headRow = make('tr')
  headRow.appendChild(th('#', 'rownum'))
  for (const name of headers) headRow.appendChild(th(name))
  thead.appendChild(headRow)
  table.appendChild(thead)

  const tbody = make('tbody')
  rows.slice(0, MAX_ROWS).forEach((row, index) => {
    const tr = make('tr')
    if (raggedSet.has(index)) tr.className = 'ragged'
    const num = make('td', 'rownum', String(index + 1))
    tr.appendChild(num)
    for (let c = 0; c < headers.length; c++) {
      const td = make('td')
      if (c < row.length) td.textContent = row[c]!
      else td.className = 'missing'
      tr.appendChild(td)
    }
    for (let c = headers.length; c < row.length; c++) {
      const td = make('td', 'missing', row[c]!)
      tr.appendChild(td)
    }
    tbody.appendChild(tr)
  })
  table.appendChild(tbody)
  host.appendChild(table)

  if (rows.length > MAX_ROWS) {
    host.appendChild(
      make('div', 'empty-state', `… showing first ${MAX_ROWS} of ${rows.length} rows.`),
    )
  }
}

function renderStats(stats: ColumnStat[], rowCount: number): void {
  els.stats.innerHTML = ''
  for (const stat of stats) {
    const card = make('div', 'stat-card')
    const name = make('div', 'name', stat.name)
    name.title = stat.name
    card.appendChild(name)
    card.appendChild(make('span', `type-badge type-${stat.type}`, stat.type))
    const meter = make('div', 'meter')
    const fill = make('span')
    fill.style.width = `${Math.round(stat.fillRate * 100)}%`
    meter.appendChild(fill)
    card.appendChild(meter)
    card.appendChild(statLine('fill', `${Math.round(stat.fillRate * 100)}% of ${rowCount}`))
    card.appendChild(statLine('distinct', String(stat.distinct)))
    if (stat.min !== null && stat.max !== null) {
      card.appendChild(statLine('range', `${fmtNum(stat.min)} … ${fmtNum(stat.max)}`))
    }
    els.stats.appendChild(card)
  }
}

function statLine(label: string, value: string): HTMLElement {
  const line = make('div', 'stat-line')
  line.append(make('span', undefined, label), make('span', undefined, value))
  return line
}

function th(text: string, className?: string): HTMLTableCellElement {
  const cell = make('th', className)
  cell.textContent = text
  return cell
}

// --- pipeline panel ---------------------------------------------------------

function describeOp(op: PipelineOp): string {
  switch (op.kind) {
    case 'filter':
      return `filter  ${op.column} ${op.operator} ${JSON.stringify(op.value)}`
    case 'sort':
      return `sort  ${op.column} ${op.direction}`
    case 'select':
      return `select  ${op.columns.join(', ')}`
    case 'rename':
      return `rename  ${op.column} → ${op.to}`
    case 'derive':
      return `derive  ${op.name} = ${op.expression}`
    case 'limit':
      return `limit  ${op.count}`
  }
}

function renderOpBuilder(headers: readonly string[]): void {
  els.opBuilder.innerHTML = ''
  const kinds: PipelineOp['kind'][] = ['filter', 'sort', 'select', 'rename', 'derive', 'limit']
  const kindSel = select(kinds, addOpKind)
  kindSel.addEventListener('change', () => {
    addOpKind = kindSel.value as PipelineOp['kind']
    renderOpBuilder(headers)
  })

  const fields = make('div', 'builder-fields')
  const inputs: Record<string, HTMLSelectElement | HTMLInputElement> = {}
  const cols = headers.length ? headers : ['']

  if (addOpKind === 'filter') {
    inputs.column = select(cols, cols[0]!)
    inputs.operator = select(FILTER_OPERATORS as readonly string[], '=')
    inputs.value = make('input', 'text-in')
    ;(inputs.value as HTMLInputElement).placeholder = 'value'
    fields.append(inputs.column, inputs.operator, inputs.value)
  } else if (addOpKind === 'sort') {
    inputs.column = select(cols, cols[0]!)
    inputs.direction = select(['asc', 'desc'], 'asc')
    fields.append(inputs.column, inputs.direction)
  } else if (addOpKind === 'select') {
    inputs.columns = make('input', 'text-in grow')
    ;(inputs.columns as HTMLInputElement).value = headers.join(', ')
    ;(inputs.columns as HTMLInputElement).placeholder = 'col1, col2, …'
    fields.append(inputs.columns)
  } else if (addOpKind === 'rename') {
    inputs.column = select(cols, cols[0]!)
    inputs.to = make('input', 'text-in')
    ;(inputs.to as HTMLInputElement).placeholder = 'new name'
    fields.append(inputs.column, inputs.to)
  } else if (addOpKind === 'derive') {
    inputs.name = make('input', 'text-in')
    ;(inputs.name as HTMLInputElement).placeholder = 'new column'
    inputs.expression = make('input', 'text-in grow')
    ;(inputs.expression as HTMLInputElement).placeholder = 'e.g. price * units'
    fields.append(inputs.name, inputs.expression)
  } else {
    inputs.count = make('input', 'text-in short')
    const count = inputs.count as HTMLInputElement
    count.type = 'number'
    count.min = '0'
    count.value = '10'
    fields.append(inputs.count)
  }

  const add = make('button', 'btn', 'Add step')
  add.type = 'button'
  add.addEventListener('click', () => {
    const op = buildOpFromInputs(inputs)
    if (op) {
      state.pipeline = [...state.pipeline, op]
      render()
    }
  })

  const row = make('div', 'builder-row')
  row.append(kindSel, fields, add)
  els.opBuilder.appendChild(row)
}

function buildOpFromInputs(
  inputs: Record<string, HTMLSelectElement | HTMLInputElement>,
): PipelineOp | null {
  const val = (k: string) => inputs[k]?.value ?? ''
  switch (addOpKind) {
    case 'filter':
      return { kind: 'filter', column: val('column'), operator: val('operator') as FilterOperator, value: val('value') }
    case 'sort':
      return { kind: 'sort', column: val('column'), direction: val('direction') as 'asc' | 'desc' }
    case 'select': {
      const columns = val('columns')
        .split(',')
        .map((c) => c.trim())
        .filter((c) => c !== '')
      return columns.length ? { kind: 'select', columns } : null
    }
    case 'rename':
      return { kind: 'rename', column: val('column'), to: val('to') }
    case 'derive':
      return { kind: 'derive', name: val('name'), expression: val('expression') }
    case 'limit':
      return { kind: 'limit', count: Number(val('count')) }
  }
}

function renderOpList(): void {
  els.opList.innerHTML = ''
  if (state.pipeline.length === 0) {
    els.opList.appendChild(make('div', 'empty-state', 'No steps yet — add one above.'))
    return
  }
  state.pipeline.forEach((op, i) => {
    const item = make('div', 'op-item')
    item.appendChild(make('span', 'op-num', String(i + 1)))
    item.appendChild(make('code', 'op-desc', describeOp(op)))
    const actions = make('div', 'op-actions')
    actions.appendChild(iconBtn('↑', 'Move up', () => moveOp(i, -1), i === 0))
    actions.appendChild(iconBtn('↓', 'Move down', () => moveOp(i, 1), i === state.pipeline.length - 1))
    actions.appendChild(iconBtn('✕', 'Remove', () => removeOp(i)))
    item.appendChild(actions)
    els.opList.appendChild(item)
  })
}

function iconBtn(glyph: string, title: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const btn = make('button', 'icon-btn', glyph)
  btn.type = 'button'
  btn.title = title
  btn.disabled = disabled
  btn.addEventListener('click', onClick)
  return btn
}

function moveOp(index: number, delta: number): void {
  const next = index + delta
  if (next < 0 || next >= state.pipeline.length) return
  const ops = state.pipeline.slice()
  const [removed] = ops.splice(index, 1)
  ops.splice(next, 0, removed!)
  state.pipeline = ops
  render()
}

function removeOp(index: number): void {
  state.pipeline = state.pipeline.filter((_, i) => i !== index)
  render()
}

function renderPipeline(d: Derived): void {
  renderOpBuilder(d.resultTable.headers)
  renderOpList()

  els.pipelineSummary.innerHTML = ''
  els.pipelineSummary.appendChild(
    make('span', 'chip', `${d.appliedCount}/${state.pipeline.length} steps`),
  )
  els.pipelineSummary.appendChild(
    make('span', 'chip', `${d.baseTable.rows.length} → ${d.resultTable.rows.length} rows`),
  )

  if (d.pipelineError) {
    els.pipelineError.hidden = false
    els.pipelineError.textContent = `Step ${d.appliedCount + 1} failed: ${d.pipelineError}`
  } else {
    els.pipelineError.hidden = true
  }
  renderTable(els.pipelineTable, d.resultTable.headers, d.resultTable.rows)
}

// --- group & join panel -----------------------------------------------------

function renderGroupJoin(d: Derived): void {
  renderGroupBuilder(d)
  renderJoin(d)
}

function renderGroupBuilder(d: Derived): void {
  const headers = d.resultTable.headers
  els.groupBuilder.innerHTML = ''

  const groupRow = make('div', 'builder-row')
  groupRow.appendChild(make('span', 'control-label inline', 'Group by'))
  const noneCols = ['— none —', ...headers]
  const groupSel = select(noneCols, state.groupSpec?.column ?? '— none —')
  groupSel.addEventListener('change', () => {
    if (groupSel.value === '— none —') {
      state.groupSpec = null
    } else {
      const aggs = state.groupSpec?.aggregations ?? [{ column: headers[0] ?? '', fn: 'count' as AggFn }]
      state.groupSpec = { column: groupSel.value, aggregations: aggs }
    }
    render()
  })
  groupRow.appendChild(groupSel)
  els.groupBuilder.appendChild(groupRow)

  if (!state.groupSpec) {
    els.groupSummary.innerHTML = ''
    els.groupTable.innerHTML = ''
    els.groupTable.appendChild(make('div', 'empty-state', 'Pick a column to group by.'))
    return
  }

  const spec = state.groupSpec
  spec.aggregations.forEach((agg, i) => {
    const row = make('div', 'builder-row')
    const fnSel = select(AGG_FNS as readonly string[], agg.fn)
    fnSel.addEventListener('change', () => {
      agg.fn = fnSel.value as AggFn
      render()
    })
    const colSel = select(headers.length ? headers : [''], agg.column)
    colSel.addEventListener('change', () => {
      agg.column = colSel.value
      render()
    })
    row.append(fnSel, make('span', 'muted inline', 'of'), colSel)
    row.appendChild(iconBtn('✕', 'Remove aggregation', () => {
      spec.aggregations = spec.aggregations.filter((_, j) => j !== i)
      if (spec.aggregations.length === 0) state.groupSpec = null
      render()
    }))
    els.groupBuilder.appendChild(row)
  })

  const addAgg = make('button', 'btn ghost', '+ aggregation')
  addAgg.type = 'button'
  addAgg.addEventListener('click', () => {
    spec.aggregations = [...spec.aggregations, { column: headers[0] ?? '', fn: 'sum' }]
    render()
  })
  els.groupBuilder.appendChild(addAgg)

  els.groupSummary.innerHTML = ''
  try {
    const grouped = groupBy(d.resultTable, spec)
    els.groupSummary.appendChild(make('span', 'chip', `${grouped.rows.length} groups`))
    renderTable(els.groupTable, grouped.headers, grouped.rows)
  } catch (e) {
    els.groupTable.innerHTML = ''
    els.groupTable.appendChild(make('div', 'error-banner', (e as Error).message))
  }
}

function secondTable(): Table | null {
  if (state.csv2.trim() === '') return null
  const delimiter = detectDelimiter(state.csv2)
  return tableFromCsv(state.csv2, { delimiter, quote: '"', skipEmptyLines: true }, true)
}

function renderJoin(d: Derived): void {
  els.joinBuilder.innerHTML = ''
  const right = secondTable()

  if (!right || right.headers.length === 0) {
    els.joinSummary.innerHTML = ''
    els.joinTable.innerHTML = ''
    els.joinTable.appendChild(make('div', 'empty-state', 'Paste or load a second dataset to join.'))
    return
  }

  const leftHeaders = d.resultTable.headers
  const current = state.joinSpec ?? {
    leftKey: leftHeaders[0] ?? '',
    rightKey: right.headers[0] ?? '',
    type: 'inner' as const,
  }

  const row = make('div', 'builder-row wrap')
  const typeSel = select(['inner', 'left'], current.type)
  typeSel.addEventListener('change', () => {
    state.joinSpec = { ...current, type: typeSel.value as 'inner' | 'left' }
    render()
  })
  const leftSel = select(leftHeaders.length ? leftHeaders : [''], current.leftKey)
  leftSel.addEventListener('change', () => {
    state.joinSpec = { ...current, leftKey: leftSel.value }
    render()
  })
  const rightSel = select(right.headers, current.rightKey)
  rightSel.addEventListener('change', () => {
    state.joinSpec = { ...current, rightKey: rightSel.value }
    render()
  })
  row.append(
    typeSel,
    make('span', 'muted inline', 'join on left'),
    leftSel,
    make('span', 'muted inline', '='),
    rightSel,
  )
  els.joinBuilder.appendChild(row)

  // Keep spec populated so it rides along in the share link.
  state.joinSpec = {
    leftKey: leftSel.value,
    rightKey: rightSel.value,
    type: typeSel.value as 'inner' | 'left',
  }

  els.joinSummary.innerHTML = ''
  try {
    const joined = joinTables(d.resultTable, right, state.joinSpec)
    els.joinSummary.appendChild(make('span', 'chip', `${joined.rows.length} rows`))
    els.joinSummary.appendChild(make('span', 'chip', `${joined.headers.length} cols`))
    renderTable(els.joinTable, joined.headers, joined.rows)
  } catch (e) {
    els.joinTable.innerHTML = ''
    els.joinTable.appendChild(make('div', 'error-banner', (e as Error).message))
  }
}

// --- charts panel -----------------------------------------------------------

function renderCharts(d: Derived): void {
  els.chartsBanner.innerHTML = ''
  els.chartsBanner.appendChild(
    make('span', 'chip', `${d.appliedCount} transform${d.appliedCount === 1 ? '' : 's'} applied`),
  )
  els.chartsBanner.appendChild(
    make('span', 'chip', `${d.baseTable.rows.length} → ${d.resultTable.rows.length} rows`),
  )
  els.chartsBanner.appendChild(make('span', 'chip', `${d.resultTable.headers.length} cols`))

  els.chartsGrid.innerHTML = ''
  if (d.resultTable.headers.length === 0) {
    els.chartsGrid.appendChild(make('div', 'empty-state', 'No columns to chart.'))
    return
  }
  const charts = buildCharts(d.resultTable)
  for (const chart of charts) {
    const card = make('div', 'chart-card')
    const head = make('div', 'chart-head')
    head.appendChild(make('span', 'chart-title', chart.column))
    head.appendChild(make('span', 'chart-kind', chart.kind === 'histogram' ? 'numeric' : 'categorical'))
    card.appendChild(head)
    card.insertAdjacentHTML('beforeend', chartSvg(chart))
    card.appendChild(chartFoot(chart))
    els.chartsGrid.appendChild(card)
  }
}

function chartFoot(chart: ColumnChart): HTMLElement {
  const foot = make('div', 'chart-foot')
  if (chart.kind === 'histogram') {
    foot.textContent = `${chart.total} values • ${chart.buckets.length} buckets`
  } else {
    const extra = chart.otherCount > 0 ? ` • +${chart.otherCount} other` : ''
    foot.textContent = `${chart.distinct} distinct${extra}`
  }
  return foot
}

function svgEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function truncate(text: string, max = 14): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function chartSvg(chart: ColumnChart): string {
  if (chart.kind === 'histogram') return histogramSvg(chart)
  return categorySvg(chart)
}

function histogramSvg(chart: Extract<ColumnChart, { kind: 'histogram' }>): string {
  const W = 268
  const H = 96
  const pad = 2
  const n = Math.max(1, chart.buckets.length)
  const slot = (W - pad * 2) / n
  const barW = Math.max(2, slot * 0.78)
  const max = Math.max(1, chart.maxCount)
  const bars = chart.buckets
    .map((b, i) => {
      const bh = (b.count / max) * (H - 18)
      const x = pad + i * slot + (slot - barW) / 2
      const y = H - 14 - bh
      const title = `${svgEscape(b.label)}: ${b.count}`
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" class="bar"><title>${title}</title></rect>`
    })
    .join('')
  const first = chart.buckets[0]
  const last = chart.buckets[chart.buckets.length - 1]
  const loLabel = first ? svgEscape(truncate(first.label, 10)) : ''
  const hiLabel = last ? svgEscape(truncate(last.label, 10)) : ''
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="histogram">
    <line x1="${pad}" y1="${H - 14}" x2="${W - pad}" y2="${H - 14}" class="axis" />
    ${bars}
    <text x="${pad}" y="${H - 2}" class="tick">${loLabel}</text>
    <text x="${W - pad}" y="${H - 2}" class="tick end">${hiLabel}</text>
  </svg>`
}

function categorySvg(chart: Extract<ColumnChart, { kind: 'categories' }>): string {
  const W = 268
  const rowH = 20
  const labelW = 86
  const barMax = W - labelW - 34
  const max = Math.max(1, chart.maxCount)
  const H = Math.max(rowH, chart.items.length * rowH) + 4
  const rows = chart.items
    .map((item, i) => {
      const y = i * rowH + 4
      const bw = Math.max(1, (item.count / max) * barMax)
      const label = svgEscape(truncate(item.value || '∅'))
      return `<text x="0" y="${y + 11}" class="cat-label">${label}</text>
      <rect x="${labelW}" y="${y + 2}" width="${bw.toFixed(1)}" height="${rowH - 7}" rx="2" class="bar"><title>${svgEscape(item.value)}: ${item.count}</title></rect>
      <text x="${labelW + bw + 4}" y="${y + 11}" class="cat-count">${item.count}</text>`
    })
    .join('')
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="category counts">${rows}</svg>`
}

// --- export panel -----------------------------------------------------------

function renderExport(d: Derived): void {
  const fmt = FORMATS.find((f) => f.value === exportFormat)!
  const output = d.resultTable.headers.length
    ? exportTable(d.resultTable, exportFormat, stringifyOptions())
    : ''
  els.out.value = output

  const note: Record<ExportFormat, string> = {
    csv: 'Comma-separated, via the library stringifier — round-trip safe.',
    tsv: 'Tab-separated, via the library stringifier — round-trip safe.',
    json: 'Array of header-keyed objects.',
    markdown: 'GitHub-flavoured table for docs and issues.',
  }
  els.formatNote.textContent = note[exportFormat]

  const url = URL.createObjectURL(new Blob([output], { type: fmt.mime }))
  els.download.href = url
  els.download.download = `tinycsv.${fmt.ext}`
  els.download.textContent = `Download .${fmt.ext}`

  els.exportSummary.innerHTML = ''
  els.exportSummary.appendChild(make('span', 'chip', `${d.resultTable.rows.length} rows`))
  els.exportSummary.appendChild(make('span', 'chip', `${formatBytes(new Blob([output]).size)}`))

  // Round-trip output still available even if we are on another tab.
  void roundTrip
}

// --- state sync -------------------------------------------------------------

function syncControlsFromState(): void {
  els.csv.value = state.csv
  els.csv2.value = state.csv2
  els.quote.value = state.quote
  els.comment.value = state.comment
  els.header.checked = state.firstRowIsHeader
  els.trim.checked = state.trim
  els.skipEmpty.checked = state.skipEmptyLines
  els.quoteAll.checked = state.quoteAll
  els.delimCustom.value = DELIMS.some((dd) => dd.value === state.delimiter) ? '' : state.delimiter
}

function highlightActiveSample(): void {
  const buttons = els.samples.querySelectorAll('.sample-btn')
  const match = SAMPLES.find((s) => s.text === state.csv)
  buttons.forEach((btn, i) => {
    btn.classList.toggle('active', match !== undefined && SAMPLES[i] === match)
  })
}

function saveToUrl(): void {
  const query = encodeState(state)
  history.replaceState(null, '', `${location.pathname}${query ? '?' + query : ''}`)
}

function loadFromUrl(): void {
  if (!location.search || location.search === '?') return
  state = mergeState(DEFAULT_STATE, decodeState(location.search))
}

// --- events -----------------------------------------------------------------

function wireEvents(): void {
  els.csv.addEventListener('input', () => {
    state.csv = els.csv.value
    render()
  })
  els.csv2.addEventListener('input', () => {
    state.csv2 = els.csv2.value
    render()
  })
  els.quote.addEventListener('input', () => {
    state.quote = els.quote.value
    render()
  })
  els.comment.addEventListener('input', () => {
    state.comment = els.comment.value
    render()
  })
  els.delimCustom.addEventListener('input', () => {
    if (els.delimCustom.value) state.delimiter = els.delimCustom.value
    render()
  })
  els.header.addEventListener('change', () => {
    state.firstRowIsHeader = els.header.checked
    render()
  })
  els.trim.addEventListener('change', () => {
    state.trim = els.trim.checked
    render()
  })
  els.skipEmpty.addEventListener('change', () => {
    state.skipEmptyLines = els.skipEmpty.checked
    render()
  })
  els.quoteAll.addEventListener('change', () => {
    state.quoteAll = els.quoteAll.checked
    render()
  })

  $('autodetect').addEventListener('click', () => {
    const guess = detectDelimiter(state.csv)
    state.delimiter = guess
    els.delimCustom.value = DELIMS.some((dd) => dd.value === guess) ? '' : guess
    const label = DELIMS.find((dd) => dd.value === guess)?.label ?? JSON.stringify(guess)
    els.delimNote.textContent = `Detected: ${label}`
    render()
  })

  els.file.addEventListener('change', async () => {
    const file = els.file.files?.[0]
    if (!file) return
    state.csv = await file.text()
    const guess = detectDelimiter(state.csv)
    state.delimiter = guess
    els.delimCustom.value = DELIMS.some((dd) => dd.value === guess) ? '' : guess
    syncControlsFromState()
    toast(`Loaded ${file.name}`)
    render()
  })

  $('clear').addEventListener('click', () => {
    state.csv = ''
    state.pipeline = []
    state.groupSpec = null
    els.delimNote.textContent = ''
    syncControlsFromState()
    render()
  })

  $('copy').addEventListener('click', async () => {
    await copy(els.out.value)
    toast('Output copied')
  })
  $('share').addEventListener('click', async () => {
    saveToUrl()
    await copy(location.href)
    toast('Share link copied')
  })
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    els.out.select()
    document.execCommand('copy')
  }
}

let toastTimer: number | undefined
function toast(message: string): void {
  els.toast.textContent = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    els.toast.textContent = ''
  }, 2200)
}

// --- helpers ----------------------------------------------------------------

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function countLines(text: string): number {
  if (text === '') return 0
  return text.split(/\r\n|\r|\n/).length
}

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000)
}

// --- boot -------------------------------------------------------------------

buildSamples(els.samples, SAMPLES, (sample) => {
  state.csv = sample.text
  state.delimiter = sample.delimiter
  state.comment = sample.comment
  state.firstRowIsHeader = sample.firstRowIsHeader
  state.outDelimiter = sample.delimiter
  els.delimCustom.value = ''
  syncControlsFromState()
})
buildSamples(els.samples2, JOIN_SAMPLES, (sample) => {
  state.csv2 = sample.text
  els.csv2.value = sample.text
})

loadFromUrl()
if (state.csv === '') {
  const first = SAMPLES[0]!
  state.csv = first.text
  state.delimiter = first.delimiter
  state.comment = first.comment
  state.firstRowIsHeader = first.firstRowIsHeader
  state.outDelimiter = first.delimiter
}
syncControlsFromState()
wireEvents()
render()
