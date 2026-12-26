# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## Project Overview

**HamLogTools** — browser-based tools for amateur radio log processing. All HTML tools are single-file, no build step, no framework, no backend. Shared conventions across all HTML tools: `:root` CSS palette, `showToast()` / `dl()`, bilingual SL/EN I18N via `t(key)` / `setLang()`, dark/light theme with `localStorage`.

**Tools:**
- `edi2adif.html` — REG1TEST EDI v1 → ADIF/CSV converter
- `edi-crosscheck.html` — crosscheck EDI log against historical DB + optional OEVSV IARU R1 baseline
- `vhf-logger/vhf-logger.html` — real-time VHF/UHF/SHF contest logger; EDI export, live crosscheck hints
- `adif-merge.html` — merge multiple ADIF files; dedup, filter, inline edit, ADIF+CSV export
- `adif-stats.html` — ADIF log dashboard: band/mode/cont/country/time stats, DXCC per band, activity heatmap, band×hour matrix, QRB histogram, HTML export
- `adif2cab.html` — ADIF → Cabrillo v3 converter; CQ WW SSB/CW/RTTY, IARU HF, IARU VHF, CQ WPX SSB/CW, ARRL DX, Generic contests
- `edi-validator.html` — standalone EDI file validator: spec compliance, ZRS mandatory fields, QRB deviation check
- `adif-qrz-filter.js` — Node.js CLI: filter ADIF to BURO-accepting stations via QRZ.com XML API
- `build-backdrop.js` — Node.js CLI: build high-res `_EU_POLYS` backdrop (NE 10m) and inject into `adif-stats.html`
- `build-baseline.js` — Node.js CLI: build `crosscheck-baseline.json` from OEVSV IARU R1 CSV exports

## Development

No build system. Open any `.html` directly in a browser. HTTP server needed for `fetch()` (baseline load in edi-crosscheck, vhf-logger, adif-stats):

```bash
python3 -m http.server 8080
# then open http://localhost:8080/edi2adif.html
```

All tests: `node --test` from the repo root.

## CI and releases

- `.github/workflows/ci.yml` — tests on every PR and push to `main`; on `main` it then builds with Jekyll (README.md is the home page) and deploys to GitHub Pages. Needs Settings → Pages → Source: GitHub Actions.
- A PR that changes `vhf-logger/` files must also change `CACHE` in `sw.js` (`vhf-logger-vX.Y`, between releases `vhf-logger-vX.Y.N`); CI fails otherwise. A patch release `vX.Y.Z` whose name was already used as a between-releases `CACHE` gets one more number (v1.19.1 → `vhf-logger-v1.19.1.1`).
- `.github/workflows/release.yml` — pushing tag `vX.Y` publishes a GitHub release with the first section of `CHANGELOG.md`.
- New version: `## vX.Y — title` on top of `CHANGELOG.md`, the same version in all tools, `sw.js`, `adif2cab` `CREATED-BY` and `adif-qrz-filter.js` help. `release.test.js` (13 tests) checks that they agree.

---

## Architecture of edi2adif.html

**Key functions:** `parseEDI()` → `{header, band, freq, qsos[]}`; `handleFiles()` dedup via `_bandKey`; `applyFilters()` → `_filtered[]`; `getExportPool()` single export truth (respects row selection + dedup filter); `exportADIF()` / `exportDARC()` / `exportCSV()`.

**QSO shape** (after `handleFiles` enrichment):
```
call, mode, rstS, rstR, stx, srx, exch, wwl, dist, dupe,
date (YYYYMMDD), time (HHMM), dateDisp (DD.MM.YYYY), timeDisp (HH:MM),
src, band, freq, myCall, myLoc, contest, pwr, ant, txeq, rxeq, ops,
_idx, _key (call|date|time), _bandKey (call|date|time|band)
```

**Tests:** `edi2adif.test.js` — 142 tests, 10 groups (`normBand`, `parseEDI`, `adifField`, `csvEsc`, `modeBadge`, i18n, duplicates, CSV export, inline edit).

---

## Architecture of adif-merge.html

**Key functions:** `parseADIF()` sequential `<TAG:len[:type]>` scanner (`<EOH>` boundary, case-insensitive); `recomputeDupes()` clears all flags then re-marks from `_all` insertion order; `commitEdit()` updates both convenience property and `q.fields[TAG]`; `exportADIF()` deletes `q.fields.APP_ADIFMERGE_SRC` before building to prevent re-merge duplication.

**QSO shape:** `call, date (YYYYMMDD), time (HHMM), dateDisp, timeDisp, band, mode, rstS, rstR, grid, src, fields (all ADIF tags uppercase), _idx, _key (call|band|mode|date|time), dupe`

**Key notes:**
- `q.fields` holds ALL original ADIF tags for lossless roundtrip; inline edit must update both the convenience property and `q.fields[TAG]` simultaneously.
- Dedup key uses `|` separator since CALL/BAND/MODE/DATE/TIME cannot contain `|`.
- `recomputeDupes()`: first occurrence in `_all` insertion order wins.

**Tests:** `adif-merge.test.js` — 128 tests, 23 groups (`parseADIF`, `updateKey`, `recomputeDupes`, `adifField`, `htmlEsc`, `csvEsc`, `modeBadge`, `buildFilename`, ADIF export, I18N, re-merge safety, and more).

---

## Architecture of adif-stats.html

**Key functions:** `lookupCall(call)` → `{country, cont}` — pure prefix lookup (`PREFIX_DB`, built by `buildPrefixDb()` from one `country|continent|prefixes` line per country, ranges like `SN-SR`; longest-first 4→3→2→1 chars; `_CALL_ALIASES` folds `NH6`→`KH6`, `EB8`→`EA8`; Russia: digit 8, 9 or 0 → AS); `parseADIF()` — same scanner pattern, sets `qrb` from `DISTANCE` field or haversine(`GRIDSQUARE`, `MY_GRIDSQUARE`; 6-char locators use the subsquare centre); `computeStats(_filtered)` single-pass → `{byBand, byMode, byCont, byCountry, byMonth, byHour, byDay, byBandHour, byDxcc, byBandDxcc, qrbBuckets[6], byGrid4, myGrid}`; `svgHBar()` / `svgVBar()` inline SVG charts; `renderDashboard()` calls 14 section renderers including `renderByGrid()`, `renderGridMap()`, `renderGridTable()`, `renderActivityHeatmap()` and `renderBandHourHeatmap()`.

**QSO shape:** `call, date (YYYYMMDD), time (HHMM), dateDisp, timeDisp, band, mode, rstS, rstR, grid, myGrid, qrb (km), country, cont, src, fields`

**Key notes:**
- `svgVBar(items, null, w)` → `fill="null"` (bars invisible). Always pass explicit color string (e.g. `'var(--accent2)'`).
- SVG text: use `var(--text)` / `var(--muted)` — `var(--fg)` / `var(--fg2)` are undefined.
- QRB buckets: `[0]`<500 km, `[1]`500–1k, `[2]`1k–2k, `[3]`2k–5k, `[4]`5k–10k, `[5]`≥10k. `qrb=0` not bucketed.
- Variable shadowing risk inside heatmap helpers: `const t = ...` shadows global `t()`. Use `ratio` or any other name.
- `byGrid4`: key = 4-char locator (uppercase, e.g. `'JN65'`), value = `{qso, calls:Set, sq6:Map<6ch→count>, modes:Map<mode→count>}`. `q.grid` from `buildQso` is always uppercase.
- `renderGridMap`: equirectangular SVG (W=900, H dynamic = W×lat_span/lon_span). Two viewport modes: `_gridFitMode='fit'` (auto-fit to bbox of worked squares + zoom-dependent padding) or `'europe'` (lon −25°→+50°, lat 28°→72°). Toggle via `toggleGridView()` button; zoom via `zoomGridMap(factor)` (range 0.25–8), state in `_gridZoom`. Color modes via `setGridColorMode(m)`, state in `_gridColorMode` (`'qrb'`|`'qso'`|`'mode'`): QRB uses 8-band `_QRB_BANDS` palette + `_qrbColor()`, QSO count uses log-gradient `_qsoGradColor()`, dominant mode uses `_MODE_COL` dict + `_modeColor()` + `_dominantMode()`. Country backdrop from `_EU_POLYS` (783 Natural Earth 10m polygons generated by `build-backdrop.js`, flat `[lon,lat,...]` arrays); sea=`var(--bg3)`, land=`var(--bg4)`, borders=`var(--border)` 0.4px. Squares: solid fill, `rx="3"`, opacity 0.92; labels (locator + QSO count) shown when square is wide enough. Lines from QTH to each square center (muted, opacity 0.3); QTH marker cross+circle. Toolbar: color mode buttons + zoom +/− + fit/EU toggle + PNG export (`exportGridPng()`). Legend adapts to active color mode. Section id=`sec-gridmap`; targeted re-render via `_rerenderGridMap()` / `outerHTML` replacement.
- `renderGridTable`: sortable table of all worked 4-char fields. Columns: field, QSO, unique calls. Click column header to sort; click row expand button to reveal 6-char sub-squares (sorted by QSO desc). Sort state in `_gridSortCol`/`_gridSortDir`; expand state in `_gridExpanded` (Set). `sortGridTable(col)` re-renders via `id="sec-gridtable"` outerHTML replacement. `toggleGridField(k4)` toggles in-place via `.gsr-{k4}` class on sub-rows.

**Tests:** `adif-stats.test.js` — 240 tests, 31 groups (`lookupCall`, `normBand`, `normMode`, `locToLatLon`, `haversine`, `parseADIF` ×3, `computeStats` ×7, `applyFilters`, `fmtDate`, `fmtMonth`, `htmlEsc`, `svgHBar`, `svgVBar`, `color helpers` ×4, `I18N`).

---

## Architecture of adif2cab.html

**Key functions:** `modeToCAB(mode)` → Cabrillo mode string; `dfltRST(cabMode)` → default RST string; `freqToKHz(q)` → integer kHz from `FREQ` field or `BAND_KHZ` fallback; `extractExchR(fields, contestId)` → received exchange string; `formatCabDate(dateRaw)` → `YYYY-MM-DD`; `buildQSOLine(q, contest, myCall, exchSentDefault)` → formatted `QSO:` record line.

**QSO shape** (after `parseADIF` + enrichment):
```
call, date (YYYYMMDD), time (HHMM), dateDisp, timeDisp, band, mode,
rstS, rstR, cabMode, freqKHz, exchR, exchS, src, fields (all ADIF tags uppercase)
```

**CONTESTS array entries:** `id`, `name`, `exchSentLbl {sl,en}`, `exchRcvdLbl {sl,en}`, `exchRcvdField` (primary ADIF lookup key), `exchW` (exchange column width for padding).

**CAB mode mapping (`modeToCAB`):**
- `SSB`, `USB`, `LSB`, `AM` → `PH`
- `CW` → `CW`
- `FM`, `C4FM`, `DSTAR`, `DMR`, `DIGITALVOICE` → `FM`
- `RTTY` → `RY`
- all others → `DG`

**Default RST (`dfltRST`):** `CW`, `DG`, `RY` → `'599'`; all others → `'59'`.

**Exchange extraction priority chain (`extractExchR`):** `receivedExch()`: `SRX_STRING` → `SRX` if usable for the contest (leading RST dropped), then the fallback tag — CQ WW: zone 1–40, `CQZ`/`CQZONE` · IARU HF: zone 1–90 or society, `ITUZ` · ARRL DX: text with a letter, `STATE` · `SRX` serial + `GRIDSQUARE`, e.g. `007 JN76AR` (IARU VHF; no official R1 template exists) · `SRX_STRING`/`SRX` (WPX + GENERIC) → `''`.

**Key invariants:**
- `exchS=''` on a QSO means use the header-level sent-exchange default; non-empty overrides per-row. Always read it through `sentExch()` — for IARU VHF it adds the QSO's own `STX` serial to the locator.
- Manual exchange edits live in `q.edits[exchRcvdField]` and are re-applied by `applyExchange()`; `finishLoad()` initialises only newly added QSOs.
- `cabFreq()` writes kHz on HF and a band designator (`144`, `432`, `1.2G` …) from 50 MHz up, per Cabrillo v3.
- `exportCAB()` sorts by `timeKey()`; Cabrillo requires chronological QSO lines.
- `buildFilename()` returns `CALL_contestid.cab`.
- Header panel collapsible (open by default); all standard Cabrillo header fields exposed as inputs.
- `BAND_KHZ` table maps band strings to kHz centre frequencies for when ADIF has no `FREQ` field.

**Tests:** `adif2cab.test.js` — 294 tests, 40 groups (`modeToCAB` ×5, `dfltRST`, `freqToKHz` ×2, `parseADIF` ×3, `extractExchR` ×9, `formatCabDate`, `buildQSOLine` ×5, `htmlEsc`, `cabModeBadge`, `modeBadge`, `CONTESTS` structure, `I18N`).

---

## Architecture of edi-crosscheck.html

**Key functions:** `parseEDI()` slim variant (call, mode, wwl, dateDisp, band, src); `addToHistDB(qsos)` weight×1; `applyBaseline()` weight×3; `runCrosscheck(qsos)` returns `_results[]`; `clearHist()` resets EDI contributions, re-injects baseline from cached `_baselineRaw`.

**Weighting model:** `_histDB[call]` has parallel `locators` (weighted, for algorithm) and `locatorsRaw` (raw, for display), plus `total` / `totalRaw`. EDI QSO: +1 both. Baseline entry: +3 weighted, +rawCount raw. `modeConf = weightedCount/total` — invariant under uniform weighting so threshold semantics stay stable.

**Issue types:** `LOC_MISMATCH` (high/med), `LOC_MISSING` (high/med), `CALL_SIMILAR`, `CALL_BY_LOC`, `CALL_UNKNOWN`, `CW_CONFUSION`.

**CW confusion detection:** `_CW_PAIRS` — `Set` of 2-char keys (lexicographically smaller char first) for known CW confusion pairs (single-element difference, mirror/reversal, number↔letter). `cwConfusionOf(a, b)` — returns `dA↔dB` string if same-length strings differ in exactly 1 character that is a known CW pair, else `null`. For CW QSOs (`mode==='CW'`), similar-call candidates are annotated with `cwPair`; if any candidate has a CW pair hit, issue type becomes `CW_CONFUSION` instead of `CALL_SIMILAR`. `CALL_SIMILAR` and `CALL_BY_LOC` chips are annotated with `⚡pair` when applicable.

**Baseline lifecycle:** page load → `loadBaseline()` → `fetch('./crosscheck-baseline.json')` → `applyBaseline()`; CORS failure from `file://` → silent fallback to EDI-only mode.

**Tests:** `edi-crosscheck.test.js` — 110 tests, 13 groups (`baseCall`, `levenshtein`, `parseEDI`, `runCrosscheck` ×4 scenarios, thresholds, callsign-by-locator, `cwConfusionOf`, CW confusion runCrosscheck).

---

## Architecture of build-backdrop.js

Node.js CLI, no external deps. Downloads `world-atlas@2/countries-10m.json` (~220 KB) from jsDelivr CDN, decodes TopoJSON delta-encoded arcs, filters to bbox, applies iterative RDP simplification, quantises to 2 decimal places, injects `_EU_POLYS` constant directly into `adif-stats.html`. Options: `--tolerance T` (default 0.02°), `--bbox LN0,LN1,LT0,LT1` (default -32,67,18,82), `--out FILE`, `--dry-run`. Generated constant: ~335 KB · 783 polygons · 28893 coordinate pairs. Re-run after changing bbox or tolerance.

---

## Architecture of build-baseline.js

Node.js CLI, no external deps. Options: `--in DIR` (default `./iaru_oevsv_csv`), `--out FILE`, `--min-appearances N` (default 3), `--pretty`, `--verbose`.

Output format consumed by `edi-crosscheck.html` and `vhf-logger.html`:
```json
{ "v":"YYYY-MM-DD", "src":"iaru.oevsv.at", "minAppearances":3,
  "n":{"calls":N,"entries":M,"files":F}, "b":["6m","4m","2m",...],
  "c":{"CALL":{"bandIdx":[[loc,count,portable?],...]}}}
```
Mirrors output to `vhf-logger/crosscheck-baseline.json`. Rebuild quarterly or after major IARU R1 contests.

---

## Architecture of vhf-logger/vhf-logger.html

**Key functions:** `isDupe(call, band, excludeId)` — `baseCall()` both sides, `excludeId` prevents false-dupe on edited QSO; `recalcDupes()` full rebuild per-band from `_current.qsos`; `buildEdi()` — REG1TEST v1 spec-compliant, output wrapped in `toAscii()`; `computeLogStats(qsos)` — pure headline aggregation (non-dupe, 4-char WWL — matches `buildEdi` scoring; drives `renderStats`); `computeXFlags(call, wwl)` — crosscheck flags, single source of truth for `logQso` + `saveEditedQso`; `exportSlug(session, band)` — filename slug (band omitted → whole-session ZIP name); `toAscii(s)` — 7-bit ASCII transliteration (spec §Characters); `nextSerial(band)` — max `nrS`+1 via loop (no spread); `validateBackup()` — security + data checks: `_SAFE_ID=/^[a-z0-9]+$/` on `id`/`_id`, 6-char Maidenhead regex on `myLoc`, non-empty `contest`.

**Session shape:** `{ id, contest, myCall, myLoc, operator, club, sect, qthName, padr2, pExch, rCall, rName, rCity, rCoun, rEmail, rPoCo, rPhon, created, modified, activeBand, bands:[{band,freq,power,antenna,txEq,rxEq,antH,antHASL}], qsos:[] }`

**QSO shape:** `{ _id, band, mode, call, wwl, rstS, rstR, nrS, nrR, utcDate, utcTime, qrb, brg, dupe, xFlags }`

**EDI QSO record — 15 semicolon-separated fields (col 0–14):**
```
YYMMDD;HHMM;CALL;MODE_NUM;RST_S;NR_S;RST_R;NR_R;;WWL;QRB;;;;DUPE_FLAG
```
Col 8 = received exchange (empty). Col 10 = QSO-Points (whole km + 1); **0 for dupes** (spec). Col 11 = New-Exchange (N), col 12 = New-WWL (N), col 13 = New-DXCC (N) — spec-defined but left empty (tolerated, as in reference logs). Col 14 = `D` if dupe. C-field multipliers per spec: `CQSOs=n;1`, `CWWLs/CExcs/CDXCs=n;0;1` (bonus 0, multiplier 1); `CToSc=CQSOP` (sum of QSO points, no multipliers). Whole file forced to 7-bit ASCII via `toAscii()` (spec §Characters).

**EDI header field order** (spec 15.3.1): `[REG1TEST;1]` → `TName` → `TDate` → `PCall` → `PWWLo` → `PExch` → `PAdr1` → `PAdr2` → `PSect` → `PBand` → `PClub` → `RName` → `RCall` → `RAdr1` → `RAdr2` → `RPoCo` → `RCity` → `RCoun` → `RPhon` → `RHBBS` → `MOpe1` → `MOpe2` → `STXEq` → `SPowe` → `SRXEq` → `SAnte` → `SAntH` → `CQSOs` → `CQSOP` → `CWWLs` → `CWWLB` → `CExcs` → `CExcB` → `CDXCs` → `CDXCB` → `CToSc` → `CODXC` → `[Remarks]` → `[QSORecords;N]` → `[END;S56OA HamLogTools VHF Logger]`

**EDI export validation** (`_warnEdiMissing`): toast opozorilo (ne blokira izvoza) za prazne PSect, PClub, RName, RHBBS.

**Key invariants:**
- `recalcDupes()` called after every edit, delete, or import.
- `saveSessions()` first pulls what another tab stored (`pullForeign()` → three-way `mergeSessions()` by session `id` and QSO `_id`); `_current` / `_editingQso` may point to new objects afterwards. Each tab keeps its own `activeBand`.
- Unreadable storage is set aside under `vhf-logger-v1-rescue` before anything is written; if that fails, `_saveBlocked` refuses all saves.
- `parseStore()` recalculates points and dupes on load, so logs from older versions are upgraded.
- Changing `myLoc` in setup recalculates `qrb`/`brg` of all QSOs (`recalcQrb(session,true)`).
- `saveEditedQso()` recalculates `xFlags` then calls `recalcDupes()` before persisting.
- `deleteQso()` calls `cancelEdit()` first if the deleted QSO is being edited.
- `_editingExisting=true` while `editSessionSetup()` open; `startSession()` updates `_current` in-place; `cancelSetup()` returns to logger, not home.
- `removeBandRow()` guards against removing a band that has QSOs when `_editingExisting`.
- `_manualTime = {date:'YYYYMMDD', time:'HHMM'} | null` — read by `logQso()`. `_manualOn` = field is shown; on with an invalid entry (`_manualTime===null`) blocks logging. Times go through `parseHHMM()`, the UTC day through `dateForTime()` (never in the future).
- `_preEdit` holds mode/RST from before an edit; `resetForm()` restores them.
- `checkBands()` guards setup: each band once, no band missing that has QSOs.
- `validateBackup()` also coerces QSO field types and restricts band names; anything put in `innerHTML` still goes through `htmlEsc()`, and values reach `onclick` only via `data-*`.
- `sw.js` may touch only caches named `vhf-logger-*` (the origin is shared with other projects). Bump `CACHE` whenever app files change.
- `_exportingSession` — set by `_showExportFor()` so `exportAllZip()` targets the correct session from home screen.

**Tests:** `vhf-logger/vhf-logger.test.js` — 333 tests, 34 groups (`baseCall`, `normBand`, `locToLatLon`, `haversine`, `calcBearing`, `levenshtein`, `isDupe`, `recalcDupes`, `buildEdi`, `lookupCall`, `computeLogStats`, `toAscii`, `exportSlug`, `computeXFlags`, `sessionEdit`, `parseEdiForImport`, `makeZip`, `bandColors`, `manualTime`, `backup`, `I18N`).

---

## Architecture of edi-validator.html

**Key functions:** `validate(text)` → `{issues[], qsoCount}` — main entry point; `locToLatLon(loc)` → `[lat,lon]|null`; `haversine(a,b)` → km.

**Issue shape:** `{severity: 'error'|'warn'|'info', lineIdx: number|null, code: string, msg: string}`

**Phase-based parsing:** pre → header → remarks → qso → end. Blank lines checked per phase (error in header, info in remarks).

**Validation checks:**
- Structure: `[REG1TEST;1]` present, `[Remarks]` present, `[QSORecords;N]` present, `[END;...]` present (info if missing)
- Non-ASCII characters in any line (`wNonAscii`) — warn (spec §15.3.4: only 7-bit ASCII allowed)
- Header: non-spec keywords (`eNonSpecKw`), duplicate keywords (`wDuplicateKw`), keyword order (`iKwOrder`), `TDate` format, `PWWLo` format/length, `PBand` known value
- ZRS mandatory fields: `PSect`, `PClub`, `RName`, `RHBBS`, `SPowe` — warn if empty (`wFieldEmpty`)
- QSO count declared vs actual (`eQsoCountMismatch`)
- Per QSO: field count=15 (`eQsoFieldCount`), date YYMMDD (`eQsoDate`), calendar day validity / leap year (`wQsoDateDay`), date within TDate range (`wQsoDateOutOfRange`; only fires if date is structurally valid), time HHMM (`eQsoTime`), mode 0–9 (`eQsoMode`; 0 = "none of below", valid per spec), RST format per mode (`wQsoRstFormat`; SSB/AM/FM → 2 digits, CW/RTTY → 3 digits), dupe flag empty or `D` (`eQsoDupe`), WWL format (`wQsoWwlFormat`), QRB numeric (`wQsoQrbNum`), QRB deviation >10% vs haversine (`wQrbDeviation`; skipped for dupes, skipped if `PWWLo` is 4-char)
- Line length ≤75 chars (`wLineTooLong`)

**i18n:** `const S = {sl:{...}, en:{...}}` — accessed in tests via second `vm.runInContext('globalThis._S = S;', ctx)`.

**Tests:** `edi-validator.test.js` — 129 tests, 24 groups (`locToLatLon`, `haversine`, `validate — clean EDI`, `validate — structure`, `validate — non-spec keywords`, `validate — header formats`, `validate — ZRS mandatory fields`, `validate — QSO count`, `validate — QSO field count`, `validate — QSO date`, `validate — QSO time`, `validate — QSO mode`, `validate — QSO dupe flag`, `validate — QSO WWL format`, `validate — QRB deviation`, `validate — line length`, `validate — non-ASCII characters`, `validate — duplicate keywords`, `validate — QSO date day`, `validate — QSO date range`, `validate — QSO RST format`, `validate — SAntH format`, `I18N`).

---

## Architecture of adif-qrz-filter.js

Node.js CLI, no external deps. `usesQslBuro()`: 14 exclusion + 3 inclusion regexes on lowercased `qslmgr` text. 7-day JSON cache (`.qrz-cache.json`). Rate limit default 1 200 ms. `lookupAll()` renews an expired session once per call (`SessionError`), retries network errors, and throws when it cannot go on (no output file then); calls it could not check are not cached and give exit code 2. `keepReason()` decides from the cache entry (`found`, `buro`), never from the option used when it was stored. `--include-unknown` keeps QRZ-missing callsigns.

**Tests:** `adif-qrz-filter.test.js` — 67 tests, 7 groups (`parseAdif`, `extractField`, `usesQslBuro` ×3, `cache`, `parseAdif — records`, `keepReason`, `command line`).

---

## Shared UI behaviour

- Exactly one handler loads a dropped file: the one on `document`. The drop area only removes its highlight; a second `handleFiles()` there loads everything twice.
- An inline edit must also remove or recalculate what belonged to the old value (`DISTANCE`, `FREQ`, `SUBMODE`, `dist`).
- Append QSOs with a loop, not `push(...qsos)`: the spread overflows the stack with very large logs.

**Tests:** `ui.test.js` — 25 tests, 7 groups; runs the page scripts against a small fake DOM with bubbling events.

---

## Duplicated functions

Single-file tools carry copies of shared functions; change all of them together. `copies.test.js` (29 tests, 4 groups) compares the copies (code or results) and the list of files that hold them. `BAND_MAP` has the same rules in all four files (edi2adif adds the frequency). `adifValueEnd()` treats `<EOR>` inside a value as text only when a tag of the same record follows; otherwise the length is wrong and the value ends there. A lost field is acceptable, a lost QSO is not.

---

## Adding a New Tool

Follow the single-file pattern. Reuse `:root` CSS palette, `showToast()` / `dl()`, `t(key)` I18N, `htmlEsc()` for all innerHTML.

## Domain Notes

- **EDI format** (REG1TEST v1): `[QSORecords;N]` with semicolon; 15 fields col 0–14, dupe flag at col 14 value `D`. `TDate=YYYYMMDD;YYYYMMDD` (first and last QSO date).
- **ADIF**: `<TAG:length>value`. Records end `<EOR>`. Header ends `<EOH>`. Tags case-insensitive; store uppercase.
- **Mode mapping** EDI→ADIF: `1=SSB, 2=CW, 3=CW, 4=SSB, 5=AM, 6=FM, 7=RTTY, 8=SSTV, 9=ATV`.
- **Maidenhead locator case**: received `wwl` — first 4 uppercase + last 2 lowercase (e.g. `JN65ar`). My locator fully uppercase. ADIF spec is case-insensitive but some tools break on all-uppercase.
- **`baseCall()`**: finds the part that is a full callsign, drops everything after it and keeps a leading prefix (`S59DGO/P` → `S59DGO`, `9A/S59DGO/P` → `9A/S59DGO`). Identical copies in `vhf-logger.html`, `edi-crosscheck.html` and `build-baseline.js` — change all three and rebuild the baseline.
- **IARU R1 QSO points**: distance truncated to whole km + 1, 111.2 km per degree (`qsoGeo()` in vhf-logger; same formula in edi-validator). Millimetre-band factors apply only to the combined group score, never in the EDI.
- **ADIF field length**: programs count bytes or characters, CRLF as 2 or 1; `adifValueEnd()` (copies in adif-merge, adif2cab, adif-stats, adif-qrz-filter) picks the reading after which the next tag follows. Never normalise line endings before parsing.
- **DARC QSL CSV** columns: `Callsign, QSL Via, Date Time, Band, Mode, RST_SENT, QSL received`.
- **vm sandbox pattern** (tests): `node:vm` evaluates the `<script>` block; `function` declarations are ctx properties; `let`/`const` are not. Use a second `vm.runInContext` to inject helper accessors. `assert.deepStrictEqual` fails on vm objects — compare individual properties with `assert.equal`.
