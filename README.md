# S56OA HamLogTools

[![CI](https://github.com/s56oa/HamLogTools/actions/workflows/ci.yml/badge.svg)](https://github.com/s56oa/HamLogTools/actions/workflows/ci.yml) · [Latest release](https://github.com/s56oa/HamLogTools/releases/latest) · [Changelog](CHANGELOG.md) · **[Slovenščina](README.sl.md)**

Free tools for amateur radio logs: contest logging, checking, converting and statistics.

- **Nothing to install.** The browser tools run at the links below. Each one is a single HTML file, so you can also save it and open it from disk.
- **Your logs stay with you.** Files are processed in the browser and are not uploaded anywhere. Only the fonts come from Google Fonts. The one exception is the command-line QRZ filter, which sends callsigns to QRZ.com.
- **Slovenian and English**, dark and light theme.

## Which tool do I need?

| I want to… | Tool |
|---|---|
| log a VHF/UHF/SHF contest | **[VHF Logger](https://s56oa.github.io/HamLogTools/vhf-logger/vhf-logger.html)** |
| check that an EDI file is formally correct | **[EDI Validator](https://s56oa.github.io/HamLogTools/edi-validator.html)** |
| find wrong locators and mistyped callsigns in an EDI log | **[EDI Crosscheck](https://s56oa.github.io/HamLogTools/edi-crosscheck.html)** |
| convert EDI to ADIF or CSV, or prepare a DARC QSL file | **[EDI → ADIF](https://s56oa.github.io/HamLogTools/edi2adif.html)** |
| merge ADIF logs and remove duplicates | **[ADIF Merge](https://s56oa.github.io/HamLogTools/adif-merge.html)** |
| see statistics and a map of worked squares | **[ADIF Stats](https://s56oa.github.io/HamLogTools/adif-stats.html)** |
| convert ADIF to Cabrillo for an HF or VHF contest | **[ADIF → Cabrillo](https://s56oa.github.io/HamLogTools/adif2cab.html)** |
| keep only QSOs with stations that accept bureau QSL cards | [`adif-qrz-filter.js`](#qrz-bureau-filter-adif-qrz-filterjs) (Node.js) |

**Typical VHF contest:** log in *VHF Logger* → export EDI → check it with *EDI Validator* and *EDI Crosscheck* → submit → *EDI → ADIF* for your main log.

---

## VHF Logger

Real-time logger for contests from 6 m to 1 mm. **[Open](https://s56oa.github.io/HamLogTools/vhf-logger/vhf-logger.html)**

- **Logging:** serial numbers and duplicate check per band, distance and bearing, callsign suggestions with a known locator, warnings for a missing locator or number. Enter and Tab move through the fields, Esc cancels.
- **Corrections:** click a QSO to edit it. ✎ next to the clock sets the time for late entries, ⚙ Edit changes the station and band data.
- **Export:** EDI (REG1TEST v1) per band or all bands in one ZIP. Points are whole kilometres + 1 at 111.2 km per degree; duplicates count 0. EDI files can also be imported.
- **Offline:** after the first visit it works without signal. Use *Add to Home Screen* on a phone or tablet.

> **Logs are stored only in this browser.** Clearing the browser data deletes them. Use **⬇ Backup** before and after a contest; **⬆ Restore** loads the file on another device and replaces the logs there.

## EDI Validator

Checks one EDI file against the REG1TEST v1 specification and the requirements of ZRS. **[Open](https://s56oa.github.io/HamLogTools/edi-validator.html)**

- **Structure and header:** sections, unknown, repeated or misplaced keywords, date, locator and band format, fields that ZRS requires (section, club, responsible operator, equipment, claimed score …).
- **QSO records:** number of records, 15 fields, date within the contest, time, mode, RST, locator, duplicate flag, and distance that differs by more than 10 % from the locators.
- **Text:** 7-bit ASCII only, lines up to 75 characters.

Findings are errors (against the specification), warnings and recommendations. You can download them as a text report.

## EDI Crosscheck

Compares a new EDI log with a database of known stations and suggests corrections. **[Open](https://s56oa.github.io/HamLogTools/edi-crosscheck.html)**

1. The database of more than 3,000 stations from IARU Region 1 contests ([OEVSV](https://iaru.oevsv.at/v_upld/prg_list.php)) loads by itself.
2. Optionally add your own older EDI logs.
3. Drop the new log and go through the marked QSOs.

| Mark | Meaning |
|---|---|
| `LOC?` red | The station regularly uses another locator and was never heard from this one |
| `LOC?` amber | Different locator with less certainty, or the locator is missing |
| `CALL?` | Unknown callsign, a similar one is known |
| `CW?` | As above, and the difference is typical for CW (e.g. `H`↔`S`) |
| `LOC-CALL?` | Unknown callsign, a similar one is known from the same locator |
| `?` | Unknown callsign, nothing similar |

Two sliders set how many appearances and how much certainty are needed; press **⟳** to check again. **⬇ Export issues** saves an HTML report. A mark is a hint, not proof: `/P` stations often change locator.

## EDI → ADIF

Converts one or more EDI logs. **[Open](https://s56oa.github.io/HamLogTools/edi2adif.html)**

- Table with search, sorting, filters and editing; a new locator also recalculates the distance.
- Duplicates are marked and left out of the export: those marked in the EDI (`D`) and QSOs repeated in several files.
- Exports **ADIF**, **CSV** and **DARC QSL CSV** for the DARC bureau service.

## ADIF Merge

Merges ADIF logs from several programs. **[Open](https://s56oa.github.io/HamLogTools/adif-merge.html)**

- QSOs with the same callsign, band, mode, date and time are duplicates; the first one is kept.
- All ADIF fields are preserved, including those the tool does not show. The source file is added as `APP_ADIFMERGE_SRC`.
- Search, filters, editing and row selection; export to **ADIF** or **CSV** that opens directly in Excel.

## ADIF Stats

Dashboard for one or more ADIF logs. **[Open](https://s56oa.github.io/HamLogTools/adif-stats.html)**

- QSOs by band, mode, continent, DXCC entity, month and hour; DXCC per band, activity calendar, band × hour matrix, distances.
- **Map of worked squares**, coloured by distance, number of QSOs or mode, with zoom and PNG export; table of squares with subsquares.
- Filters by band, mode and date; the whole report can be saved as HTML.

Entities are recognised by callsign prefix, so special callsigns can be assigned to the wrong one.

## ADIF → Cabrillo

Prepares a Cabrillo 3.0 file. **[Open](https://s56oa.github.io/HamLogTools/adif2cab.html)**

| Contest | Received exchange |
|---|---|
| CQ WW SSB / CW / RTTY | CQ zone |
| IARU HF | ITU zone or HQ society |
| ARRL DX | state or province |
| CQ WPX SSB / CW | serial number |
| IARU VHF | serial number and locator |
| Generic | text as received |

The exchange that was really received (`SRX_STRING`, `SRX`) has priority over data that a logging program filled in from a database. QSOs are sorted by time, missing exchanges are reported and can be corrected in the table. Check the header and the rules of the contest before you submit.

---

## Command-line tools

They need [Node.js](https://nodejs.org) 18 or later and no other packages.

### QRZ bureau filter (`adif-qrz-filter.js`)

Keeps QSOs with stations that accept QSL cards via the bureau, according to their QRZ.com page. It also checks the manager from `QSL_VIA`. You need a QRZ.com account with access to the XML API.

```bash
node adif-qrz-filter.js contest.adi --username=S59ABC --password=secret
node adif-qrz-filter.js contest.adi --key=SESSION_KEY --output=buro.adi
```

| Option | Default | Meaning |
|---|---|---|
| `--username`, `--password` | — | QRZ.com sign-in |
| `--key` | — | existing session key instead of sign-in |
| `--output` | `<input>-buro.adi` | output file |
| `--delay` | `1200` | pause between queries in ms |
| `--cache` | `.qrz-cache.json` | file with answers, valid for 7 days |
| `--include-unknown` | off | also keep callsigns that QRZ does not know or that could not be checked |

If the run cannot be completed, no output is written and the next run continues from the cache. Exit code: 0 done, 1 error, 2 some callsigns could not be checked. A password typed in a command stays in the shell history; `--key` avoids that.

### Station database (`build-baseline.js`)

Builds `crosscheck-baseline.json` for *EDI Crosscheck* and *VHF Logger*. Rebuild it every 3 to 6 months:

1. Export contests to CSV from the [OEVSV database](https://iaru.oevsv.at/v_upld/prg_list.php) into `iaru_oevsv_csv/`.
2. Run `node build-baseline.js`. It writes both copies of the file.

| Option | Default | Meaning |
|---|---|---|
| `--in DIR` | `./iaru_oevsv_csv` | folder with CSV files |
| `--out FILE` | `./crosscheck-baseline.json` | output file |
| `--min-appearances N` | `3` | leave out stations with fewer entries |
| `--pretty`, `--verbose` | off | readable JSON, statistics per file |

### Map background (`build-backdrop.js`)

Refreshes the country outlines in `adif-stats.html` from Natural Earth data. Needed only when changing the map area or its detail; the options are described at the top of the file.

---

## Running locally

Most tools can be opened directly from disk. The station database loads only over HTTP, because browsers do not allow a page opened from disk to read other files:

```bash
git clone https://github.com/s56oa/HamLogTools.git
cd HamLogTools
python3 -m http.server 8080
```

Then open <http://localhost:8080/edi-crosscheck.html>.

## Development

No build step and no dependencies. Run all tests with `node --test`.

- [TESTING.md](TESTING.md) — how the tests are organised
- [CLAUDE.md](CLAUDE.md) — architecture and rules for changing the code
- [Improvements.md](Improvements.md) — plans (in Slovenian)
- [EDI specification](documentation/VHF_Handbook_V10_03_final_EDI.pdf) — from the IARU VHF Handbook

Found a mistake? [Open an issue](https://github.com/s56oa/HamLogTools/issues/new/choose), if possible with a short sample of the log.

## Licence

[MIT](https://github.com/s56oa/HamLogTools/blob/main/LICENSE)
