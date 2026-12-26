# Testing

*[Slovenščina ↓](#testiranje)*

The tests use the runner built into Node.js 18 or later; there is nothing to install.

```bash
node --test                                            # everything
node --test --test-reporter=spec adif2cab.test.js      # one file, with the name of every test
```

GitHub Actions runs all tests on every pull request and before every deployment and release.

## Test files

| File | Covers |
|---|---|
| `edi2adif.test.js` | reading EDI, band names, duplicates, ADIF and CSV output, editing |
| `edi-crosscheck.test.js` | callsign normalisation, database weights, locator and callsign hints, CW confusion, thresholds |
| `edi-validator.test.js` | every check with a correct and a faulty EDI, Slovenian and English texts |
| `adif-merge.test.js` | reading ADIF, duplicates, lossless round trip, export, repeated merging |
| `adif-stats.test.js` | callsign → DXCC entity, distances, statistics, filters, charts |
| `adif2cab.test.js` | modes, frequencies, exchange per contest, header, QSO lines, order of export |
| `adif-qrz-filter.test.js` | bureau text rules, cache, whole runs against a simulated QRZ.com |
| `vhf-logger/vhf-logger.test.js` | logging, serial numbers, duplicates, points, EDI export and import, ZIP, backup, damaged storage, two tabs, service worker |
| `ui.test.js` | page events in all tools: dropped files, very large logs, cell editing, language change, work without signal |
| `copies.test.js` | functions that exist in several tools behave the same |
| `release.test.js` | one version everywhere, files needed offline, links in the documentation |

The exact list of checks is in the test names; use `--test-reporter=spec` to see it.

## How it works

The tools are HTML files without modules. A test extracts the `<script>` block, runs it with `node:vm` and a small fake DOM, and then calls the functions directly.

- `function` declarations are available on the vm context. `let` and `const` are not: read them with a second `vm.runInContext`.
- Objects created in the vm have another prototype, so `assert.deepStrictEqual` fails on them. Compare single properties, or convert with `JSON.parse(JSON.stringify(x))`.

## Rules

- Every fix gets a test that fails on the old code.
- When you change a function listed in `copies.test.js`, change all its copies.
- Test wrong input too: damaged files, wrong field lengths, HTML in names.

## Not covered by automatic tests

Check these by hand in a browser before a release:

- layout, colours and the width of a phone screen,
- upgrade of the installed logger from the previous version and work in flight mode,
- real queries to QRZ.com,
- acceptance of exported files by contest servers.

---

# Testiranje

Testi uporabljajo izvajalca, vgrajenega v Node.js 18 ali novejši; namestiti ni treba ničesar.

```bash
node --test                                            # vse
node --test --test-reporter=spec adif2cab.test.js      # ena datoteka, z imenom vsakega testa
```

GitHub Actions požene vse teste ob vsakem PR-ju ter pred vsako objavo strani in izdajo.

## Testne datoteke

| Datoteka | Pokriva |
|---|---|
| `edi2adif.test.js` | branje EDI, imena pasov, dvojnike, izpis ADIF in CSV, urejanje |
| `edi-crosscheck.test.js` | poenotenje klicnih znakov, uteži baze, namige za lokator in klicni znak, zamenjave v CW, pragove |
| `edi-validator.test.js` | vsako preverjanje s pravilnim in napačnim EDI, slovenska in angleška besedila |
| `adif-merge.test.js` | branje ADIF, dvojnike, ohranitev vseh polj, izvoz, ponovno združevanje |
| `adif-stats.test.js` | klicni znak → entiteta DXCC, razdalje, statistiko, filtre, grafe |
| `adif2cab.test.js` | načine, frekvence, izmenjavo po tekmovanjih, glavo, vrstice zvez, vrstni red izvoza |
| `adif-qrz-filter.test.js` | pravila za besedilo o biroju, predpomnilnik, celotne zagone s posnemanim QRZ.com |
| `vhf-logger/vhf-logger.test.js` | vpisovanje, zaporedne številke, dvojnike, točke, izvoz in uvoz EDI, ZIP, varnostno kopijo, poškodovano shrambo, dva zavihka, service worker |
| `ui.test.js` | dogodke strani v vseh orodjih: spuščene datoteke, zelo velike dnevnike, urejanje celic, menjavo jezika, delo brez signala |
| `copies.test.js` | enako delovanje funkcij, ki so v več orodjih |
| `release.test.js` | isto različico povsod, datoteke za delo brez povezave, povezave v dokumentaciji |

Natančen seznam preverjanj so imena testov; pokaže jih `--test-reporter=spec`.

## Kako deluje

Orodja so datoteke HTML brez modulov. Test izlušči blok `<script>`, ga požene z `node:vm` in majhno imitacijo DOM ter nato neposredno kliče funkcije.

- Deklaracije `function` so dostopne v kontekstu vm, `let` in `const` pa ne: prebereš ju z drugim klicem `vm.runInContext`.
- Objekti iz vm imajo drug prototip, zato `assert.deepStrictEqual` na njih pade. Primerjaj posamezne lastnosti ali pretvori z `JSON.parse(JSON.stringify(x))`.

## Pravila

- Vsak popravek dobi test, ki na stari kodi pade.
- Če spremeniš funkcijo iz `copies.test.js`, spremeni vse njene kopije.
- Preizkusi tudi napačen vhod: poškodovane datoteke, napačne dolžine polj, HTML v imenih.

## Česar samodejni testi ne pokrivajo

Pred izdajo to ročno preveri v brskalniku:

- postavitev, barve in širino telefonskega zaslona,
- nadgradnjo nameščenega loggerja s prejšnje različice in delo v načinu letala,
- prave poizvedbe na QRZ.com,
- sprejem izvoženih datotek na strežnikih tekmovanj.
