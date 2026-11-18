import type { ParseOptions, StringifyOptions } from '../src/index.js'
import {
  buildWorkbench,
  decodeState,
  detectDelimiter,
  encodeState,
  mergeState,
  newlineFor,
  roundTrip,
  type ColumnStat,
  type NewlineKind,
  type WorkbenchState,
  type WorkbenchView,
} from './model.js'
import { SAMPLES } from './samples.js'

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

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing element #${id}`)
  return el
}

const els = {
  csv: $('csv') as HTMLTextAreaElement,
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
  delimPresets: $('delim-presets'),
  outDelimPresets: $('out-delim-presets'),
  newlinePresets: $('newline-presets'),
  delimNote: $('delim-note'),
  summary: $('summary'),
  tableWrap: $('table-wrap'),
  stats: $('stats'),
  inputSize: $('input-size'),
  toast: $('toast'),
}

let state: WorkbenchState = { ...DEFAULT_STATE }

// --- controls construction -------------------------------------------------

function buildSegButtons(
  container: HTMLElement,
  items: ReadonlyArray<{ label: string; value: string }>,
  get: () => string,
  set: (value: string) => void,
): () => void {
  const buttons = items.map((item) => {
    const btn = document.createElement('button')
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
    for (const { btn, value } of buttons) {
      btn.classList.toggle('active', value === current)
    }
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

function buildSamples(): void {
  for (const sample of SAMPLES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'btn ghost sample-btn'
    btn.textContent = sample.label
    btn.title = sample.description
    btn.addEventListener('click', () => {
      state.csv = sample.text
      state.delimiter = sample.delimiter
      state.comment = sample.comment
      state.firstRowIsHeader = sample.firstRowIsHeader
      state.outDelimiter = sample.delimiter
      els.delimCustom.value = ''
      syncControlsFromState()
      render()
    })
    els.samples.appendChild(btn)
  }
}

// --- rendering --------------------------------------------------------------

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

function render(): void {
  refreshDelims()
  refreshOutDelims()
  refreshNewlines()
  highlightActiveSample()

  const bytes = new Blob([state.csv]).size
  els.inputSize.textContent = state.csv ? `${formatBytes(bytes)} • ${countLines(state.csv)} lines` : ''

  const view = buildWorkbench(state.csv, parseOptions(), state.firstRowIsHeader)
  renderSummary(view)
  renderTable(view)
  renderStats(view.columnStats, view.rows.length)

  const output = view.rawRows.length ? roundTrip(view, stringifyOptions()) : ''
  els.out.value = output
  const url = URL.createObjectURL(new Blob([output], { type: 'text/csv' }))
  els.download.href = url

  saveToUrl()
}

function renderSummary(view: WorkbenchView): void {
  els.summary.innerHTML = ''
  if (view.rawRows.length === 0) return
  const chips: Array<{ text: string; warn?: boolean }> = [
    { text: `${view.rows.length} rows` },
    { text: `${view.columnCount} cols` },
  ]
  if (view.raggedRowIndexes.length > 0) {
    chips.push({ text: `${view.raggedRowIndexes.length} ragged`, warn: true })
  } else {
    chips.push({ text: 'uniform width' })
  }
  for (const chip of chips) {
    const span = document.createElement('span')
    span.className = chip.warn ? 'chip warn' : 'chip'
    span.textContent = chip.text
    els.summary.appendChild(span)
  }
}

function renderTable(view: WorkbenchView): void {
  els.tableWrap.innerHTML = ''
  if (view.rawRows.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'empty-state'
    empty.textContent = 'Nothing parsed yet — paste some CSV or load a sample.'
    els.tableWrap.appendChild(empty)
    return
  }

  const ragged = new Set(view.raggedRowIndexes)
  const table = document.createElement('table')

  const thead = document.createElement('thead')
  const headRow = document.createElement('tr')
  headRow.appendChild(th('#', 'rownum'))
  for (const name of view.headers) headRow.appendChild(th(name))
  thead.appendChild(headRow)
  table.appendChild(thead)

  const tbody = document.createElement('tbody')
  const MAX_ROWS = 500
  view.rows.slice(0, MAX_ROWS).forEach((row, index) => {
    const tr = document.createElement('tr')
    if (ragged.has(index)) tr.className = 'ragged'

    const num = document.createElement('td')
    num.className = 'rownum'
    num.textContent = String(index + 1)
    if (ragged.has(index)) {
      const flag = document.createElement('span')
      flag.className = 'ragged-flag'
      flag.textContent = `(${row.length}≠${view.columnCount})`
      num.appendChild(flag)
    }
    tr.appendChild(num)

    for (let c = 0; c < view.columnCount; c++) {
      const td = document.createElement('td')
      if (c < row.length) {
        td.textContent = row[c]!
      } else {
        td.className = 'missing'
        td.textContent = ''
      }
      tr.appendChild(td)
    }
    // Surface any overflow fields beyond the header width.
    for (let c = view.columnCount; c < row.length; c++) {
      const td = document.createElement('td')
      td.className = 'missing'
      td.textContent = row[c]!
      tr.appendChild(td)
    }
    tbody.appendChild(tr)
  })
  table.appendChild(tbody)
  els.tableWrap.appendChild(table)

  if (view.rows.length > MAX_ROWS) {
    const more = document.createElement('div')
    more.className = 'empty-state'
    more.textContent = `… showing first ${MAX_ROWS} of ${view.rows.length} rows.`
    els.tableWrap.appendChild(more)
  }
}

function renderStats(stats: ColumnStat[], rowCount: number): void {
  els.stats.innerHTML = ''
  if (stats.length === 0) return
  for (const stat of stats) {
    const card = document.createElement('div')
    card.className = 'stat-card'

    const name = document.createElement('div')
    name.className = 'name'
    name.textContent = stat.name
    name.title = stat.name
    card.appendChild(name)

    const badge = document.createElement('span')
    badge.className = `type-badge type-${stat.type}`
    badge.textContent = stat.type
    card.appendChild(badge)

    const meter = document.createElement('div')
    meter.className = 'meter'
    const fill = document.createElement('span')
    fill.style.width = `${Math.round(stat.fillRate * 100)}%`
    meter.appendChild(fill)
    card.appendChild(meter)

    card.appendChild(
      statLine('fill', `${Math.round(stat.fillRate * 100)}% of ${rowCount}`),
    )
    card.appendChild(statLine('distinct', String(stat.distinct)))
    if (stat.min !== null && stat.max !== null) {
      card.appendChild(statLine('range', `${fmtNum(stat.min)} … ${fmtNum(stat.max)}`))
    }
    els.stats.appendChild(card)
  }
}

function statLine(label: string, value: string): HTMLElement {
  const line = document.createElement('div')
  line.className = 'stat-line'
  const l = document.createElement('span')
  l.textContent = label
  const v = document.createElement('span')
  v.textContent = value
  line.append(l, v)
  return line
}

function th(text: string, className?: string): HTMLTableCellElement {
  const cell = document.createElement('th')
  cell.textContent = text
  if (className) cell.className = className
  return cell
}

// --- state sync -------------------------------------------------------------

function syncControlsFromState(): void {
  els.csv.value = state.csv
  els.quote.value = state.quote
  els.comment.value = state.comment
  els.header.checked = state.firstRowIsHeader
  els.trim.checked = state.trim
  els.skipEmpty.checked = state.skipEmptyLines
  els.quoteAll.checked = state.quoteAll
  if (!DELIMS.some((d) => d.value === state.delimiter)) {
    els.delimCustom.value = state.delimiter
  }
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
  const url = `${location.pathname}${query ? '?' + query : ''}`
  history.replaceState(null, '', url)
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
    if (!DELIMS.some((d) => d.value === guess)) els.delimCustom.value = guess
    else els.delimCustom.value = ''
    const label = DELIMS.find((d) => d.value === guess)?.label ?? JSON.stringify(guess)
    els.delimNote.textContent = `Detected: ${label}`
    render()
  })

  els.file.addEventListener('change', async () => {
    const file = els.file.files?.[0]
    if (!file) return
    state.csv = await file.text()
    const guess = detectDelimiter(state.csv)
    state.delimiter = guess
    els.delimCustom.value = DELIMS.some((d) => d.value === guess) ? '' : guess
    syncControlsFromState()
    toast(`Loaded ${file.name}`)
    render()
  })

  $('clear').addEventListener('click', () => {
    state.csv = ''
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

buildSamples()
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
