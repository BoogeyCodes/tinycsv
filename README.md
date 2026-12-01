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

## tinycsv Workbench

A small interactive web app ships alongside the library so you can *see* the parser
working. Paste or upload CSV/TSV (or load one of the built-in samples), tune every
parse option live, and watch the parsed table, column insights and round-tripped
output update as you type.

![tinycsv Workbench](docs/workbench.png)

- **Parse controls** map 1:1 to `ParseOptions`: delimiter presets (comma / tab /
  semicolon / pipe) plus a custom field and an **auto-detect** that sniffs the most
  likely delimiter, quote char, comment char, trim, skip-empty-lines and a
  "first row is header" toggle.
- **Ragged-row detection** flags rows whose field count differs from the header /
  modal width — the real bug a CSV tool should surface, not hide.
- **Column insights** infer a type (integer / number / boolean / date / text /
  empty) per column and show fill rate, distinct count and numeric min/max.
- **Round-trip export** re-emits the parsed table with full `StringifyOptions`
  (output delimiter, `quoteAll`, LF/CRLF) and a copy / download button, proving
  `parse → stringify` is lossless.
- **Shareable links** encode the options (and small inputs) into the URL.

All of the logic lives in a DOM-free `web/model.ts` that imports the library and is
unit-tested exactly like it; the DOM layer only renders the model.

```bash
npm install
npm run dev          # start the workbench on a local dev server
npm run build:web    # build the static app into dist-web/
```

The app is also packaged as a container (multi-stage Node build served by nginx):

```bash
docker build -t tinycsv-workbench .
docker run --rm -p 8080:80 tinycsv-workbench   # http://localhost:8080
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
npm test            # parse, stringify, round-trip and workbench-model tests
npm run build       # ESM + CJS + .d.ts via tsup
```

Tests cover quoted fields with commas and newlines, doubled-quote escapes, CRLF/CR endings, empty
fields and lines, custom delimiters, trimming, trailing fields, object mapping, selective quoting, and
a parse/stringify round trip — plus the workbench model: delimiter auto-detect, ragged-row detection,
column type inference and stats, round-trip export and URL state encode/decode. CI runs on Linux and
Windows across Node 18/20/22, and typechecks and builds the web app.

## Ideas for later

- Streaming parse for very large files.
- Type coercion hooks (numbers, booleans, dates).
- A header-rename map.

## License

MIT
