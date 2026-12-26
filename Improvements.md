# Načrt izboljšav

*Pregledano 26. 12. 2026, različica v1.19.1.* Opravljeno je v [CHANGELOG.md](CHANGELOG.md) in v [izdajah](https://github.com/s56oa/HamLogTools/releases).

Velja za vse: vsako orodje ostane ena datoteka brez gradnje, vsaka sprememba dobi teste.

## 1. Najprej

### EDI Crosscheck: preverjanje pred oddajo

- **Zveza s samim seboj:** klicni znak zveze je enak `PCall`.
- **Čas:** ura skoči nazaj za več kot nekaj minut ali zveza pade izven `TDate`. Razčlenjevalnik časa (stolpec 1) zdaj ne bere.
- **Dvojniki:** ponovljena zveza brez oznake `D` in oznaka `D` brez prejšnje zveze.

Glave, RST in razdalj tu ne podvajamo, ker jih preverja EDI Validator.

### EDI Crosscheck: manj lažnih opozoril o lokatorju

- **Lokator po pasovih:** najprej primerjava z istim pasom, čez vse pasove le ob premalo podatkih.
- **`/P` in `/M`:** milejše opozorilo; `/MM` se ne preverja.

Spremeni obstoječe rezultate, zato je treba izid primerjati na pravih dnevnikih.

### VHF Logger

- **Iskanje** po klicnem znaku in lokatorju v tabeli; zdaj je na voljo samo filter po pasu.
- **Sprememba pasu zveze** brez brisanja. Oddana zaporedna številka mora ostati, ker jo je druga postaja že zapisala; orodje opozori, če je na novem pasu zasedena.

## 2. Pozneje

| Orodje | Predlog |
|---|---|
| Vsa | Preizkus v pravem brskalniku (Playwright) samo v CI: nadgradnja loggerja in delo brez signala |
| Vsa | Pisave v projektu namesto z Googla |
| VHF Logger | Združitev dveh dnevnikov istega tekmovanja z različnih naprav |
| VHF Logger | Neposreden izvoz Cabrillo; zdaj gre prek EDI → ADIF → Cabrillo |
| VHF Logger | Zveze po urah v statistiki |
| EDI Crosscheck | Predpona in območje lokatorja (npr. `DL` z lokatorjem v Sloveniji) |
| EDI Crosscheck | Milejše štetje pogostih zamenjav `0`↔`O`, `1`↔`I`, `5`↔`S` |
| EDI Crosscheck | Neverjetna razdalja za pas |
| ADIF → Cabrillo | Zapomni si klicni znak, ime, klub in kategorijo |
| ADIF → Cabrillo | Predogled izhoda in izvoz samo enega pasu |
| ADIF → Cabrillo | Preverjanje kratic zveznih držav in provinc pri ARRL DX |
| EDI → ADIF | Povzetek naloženih datotek: tekmovanje, postaja, pas, število zvez |
| EDI → ADIF, ADIF Merge, ADIF → Cabrillo, EDI Crosscheck | Zapomni si izbrani jezik |
| `build-baseline.js` | `--diff`: kaj se je spremenilo glede na obstoječo bazo |
| `build-baseline.js` | Manjša teža starejših tekmovanj |
| `adif-qrz-filter.js` | Nastavljiva veljavnost predpomnilnika; HamQTH kot drugi vir |

## 3. Zaenkrat ne

- **Karta lokatorjev v drugih orodjih:** karta je že v ADIF Stats.
- **Izvoz za SOTA in POTA, tiskanje dnevnika, opombe pri zvezah:** veliko kode za malo koristi.
- **Skupna knjižnica kode:** podvojene funkcije varuje `copies.test.js`.
