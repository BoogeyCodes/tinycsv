# tinycsv

[![CI](https://github.com/BoogeyCodes/tinycsv/actions/workflows/ci.yml/badge.svg)](https://github.com/BoogeyCodes/tinycsv/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6)
![Zero dependencies](https://img.shields.io/badge/dependencies-0-success)
![ESM + CJS](https://img.shields.io/badge/module-ESM%20%2B%20CJS-blue)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

A tiny CSV parser and stringifier for TypeScript, with no dependencies. It follows RFC 4180, so quoted
fields, escaped quotes, embedded commas and newlines all work — the cases a naive `split(',')` gets
wrong.

```ts
import { parse, stringify, parseObjects } from 'tinycsv'

parse('name,note\n"Smith, John","line1\nline2"')
// [ ['name', 'note'], ['Smith, John', 'line1\nline2'] ]

parseObjects('id,name\n1,Alice\n2,Bob')
// [ { id: '1', name: 'Alice' }, { id: '2', name: 'Bob' } ]

stringify([['a', 'b'], ['has,comma', 'ok']])
// 'a,b\n"has,comma",ok'
```

## tinycsv Studio

A full in-browser CSV data workbench ships alongside the library, built entirely on
`parse` / `stringify`. Paste or upload CSV/TSV (or load a built-in sample), then
**transform, group, join, chart and export** — organised into five panels:
**Source · Pipeline · Group & Join · Charts · Export**.

![tinycsv Studio — charts of a pipeline result](docs/studio.png)

- **Source** — parse controls map 1:1 to `ParseOptions`: delimiter presets (comma /
  tab / semicolon / pipe) plus a custom field and an **auto-detect**, quote char,
  comment char, trim, skip-empty-lines and a "first row is header" toggle. Column
  insights infer a type (integer / number / boolean / date / text / empty) per
  column with fill rate, distinct count and numeric min/max, and ragged rows are
  flagged against the header / modal width.
- **Pipeline** — build an ordered list of operations that fold over the parsed
  table: `filter` (`= ≠ contains > < ≥ ≤`), `sort` (numeric-aware), `select`
  (keep + reorder), `rename`, `derive` (a tiny `operand OP operand` expression over
  columns and literals, numeric `+ - * /` or string `&`) and `limit`. An invalid
  step stops the run and reports why — it never crashes the table.

  ![tinycsv Studio — pipeline builder and result](docs/studio-pipeline.png)

- **Group & Join** — group by one column and aggregate others with
  count / sum / mean / min / max, and inner- or left-**join** a second pasted CSV on
  a key column.
- **Charts** — per-column mini-charts generated as pure *data* and rendered as
  inline SVG: numeric columns become bucketed histograms, categorical columns show
  their top values.
- **Export** — the post-pipeline table in **CSV, TSV, JSON** (array of objects) and
  **Markdown**, with CSV/TSV going through the library's `stringify` (round-trip
  safe) plus copy / download.
- **Shareable links** encode the whole session — parse options, the pipeline, the
  group/join specs, the active panel and small inputs — into the URL.

Every transform, aggregation, join, chart and export is a **pure, DOM-free function**
in `web/model.ts` (with `web/transform.ts`); the browser layer only renders what the
model returns, so the whole engine is unit-tested exactly like the library.

```bash
npm install
npm run dev          # start the Studio on a local dev server
npm run build:web    # build the static app into dist-web/
```

The app is also packaged as a container (multi-stage Node build served by nginx):

```bash
docker build -t tinycsv-studio .
docker run --rm -p 8080:80 tinycsv-studio   # http://localhost:8080
```

## Why

CSV looks trivial until a field contains a comma, a quote or a newline — then `split(',')` breaks, and
reaching for a big library feels like overkill. tinycsv is the small, correct middle: a proper RFC
4180 state-machine parser and a matching stringifier that quotes only what needs quoting, round-trip
safe, in a couple hundred lines with no dependencies.

## Features

- **Parsing** that handles quoted fields containing the delimiter, newlines and escaped quotes
  (`""`), with `\n`, `\r\n` and bare `\r` line endings.
- **Stringifying** that quotes only the fields that need it (or all, on request), and renders `null`
  and `undefined` as empty.
- **Object mapping**: `parseObjects` keys rows by a header row; `stringifyObjects` writes a header and
  rows, inferring columns or using an explicit order.
- **Options**: custom `delimiter` (so it reads TSV too), `quote`, `trim`, `skipEmptyLines`, `newline`,
  `quoteAll`.
- **Round-trip safe**: `parse(stringify(rows))` returns the original data.

## API

```ts
import { parse, parseObjects, stringify, stringifyObjects } from 'tinycsv'

// string[][]
parse(text, { delimiter: ',', quote: '"', trim: false, skipEmptyLines: true })

// Record<string, string>[]
parseObjects(text, options)

// string
stringify(rows, { delimiter: ',', quote: '"', newline: '\n', quoteAll: false })
stringifyObjects(records, { columns: ['a', 'b'], ...options })
```

## Reading TSV

```ts
parse('a\tb\n1\t2', { delimiter: '\t' })   // [['a','b'], ['1','2']]
```

## Testing

```bash
npm install
npm test            # 113 tests: library + Studio model
npm run build       # ESM + CJS + .d.ts via tsup
```

**113 tests** cover the library (quoted fields with commas and newlines, doubled-quote escapes,
CRLF/CR endings, empty fields and lines, custom delimiters, trimming, trailing fields, object
mapping, selective quoting and a parse/stringify round trip) and the Studio model: delimiter
auto-detect, ragged-row detection, column type inference and stats, every transform op, group-by
aggregation, inner/left joins (including missing keys and one-to-many), derive expressions (valid and
invalid), chart data, every export format round-trip, and URL state encode/decode. CI runs on Linux
and Windows across Node 18/20/22, and typechecks and builds the web app.

## Ideas for later

- Streaming parse for very large files.
- Type coercion hooks (numbers, booleans, dates).
- Multi-key and outer joins in the Studio.

## License

MIT
