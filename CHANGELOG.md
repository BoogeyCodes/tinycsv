# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.3.0]

### Added
- **tinycsv Studio**: the web app grows from a single-view workbench into a full
  in-browser CSV data workbench, organised into Source / Pipeline / Group & Join /
  Charts / Export panels.
  - **Transform pipeline**: an ordered, foldable list of pure operations —
    `filter` (`= ≠ contains > < ≥ ≤`), numeric-aware `sort`, `select` (keep +
    reorder), `rename`, `derive` (a small `operand OP operand` expression grammar
    over columns and literals, numeric `+ - * /` and string `&`) and `limit`.
    An invalid step stops the run and surfaces a clear error instead of crashing.
  - **Group-by aggregation** with count / sum / mean / min / max.
  - **Join** a second pasted CSV (inner or left) on a key column.
  - **Per-column charts** produced as pure data (histograms for numeric columns,
    top-N value counts for categorical) and rendered as inline SVG.
  - **Multi-format export** of the post-pipeline table: CSV, TSV, JSON and Markdown.
  - **Shareable URL state** now round-trips the whole session: parse options, the
    pipeline, group/join specs, the active panel and small inputs.
- All Studio logic lives in DOM-free, unit-tested modules (`web/model.ts` +
  `web/transform.ts`); the test suite grows to **113 tests** across the library and
  the Studio model.

## [0.2.0]

### Added
- `parse` `comment` option: lines beginning with the given character (outside quotes)
  are skipped, e.g. `parse(text, { comment: '#' })`.
- **tinycsv Workbench**: an interactive Vite web app (`web/`) for exploring the parser —
  paste/upload CSV/TSV, live parse controls, ragged-row detection, per-column type
  inference and stats, round-trip export and shareable URL state. All logic lives in a
  DOM-free, unit-tested `web/model.ts`.
- Dockerfile (multi-stage Node build served by nginx) and `nginx.conf` for the app.
- CI now typechecks and builds the web app alongside the library.

## [0.1.0]

### Added
- RFC 4180 CSV `parse` / `stringify` with quotes, escapes, CRLF and custom delimiter.
- `parseObjects` / `stringifyObjects` for header-keyed records; round-trip safe.
