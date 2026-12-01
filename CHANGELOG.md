# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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
