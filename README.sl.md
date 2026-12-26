# S56OA HamLogTools

[![CI](https://github.com/s56oa/HamLogTools/actions/workflows/ci.yml/badge.svg)](https://github.com/s56oa/HamLogTools/actions/workflows/ci.yml) · [Zadnja izdaja](https://github.com/s56oa/HamLogTools/releases/latest) · [Spremembe](CHANGELOG.md) · **[English](README.md)**

Brezplačna orodja za radioamaterske dnevnike: vodenje tekmovanj, preverjanje, pretvorbe in statistika.

- **Brez namestitve.** Orodja za brskalnik so na spodnjih povezavah. Vsako je ena datoteka HTML, zato jo lahko tudi shraniš in odpreš z diska.
- **Dnevniki ostanejo pri tebi.** Datoteke se obdelajo v brskalniku in se nikamor ne pošiljajo. Z Googla se naložijo samo pisave. Izjema je filter QRZ za ukazno vrstico, ki pošlje klicne znake na QRZ.com.
- **Slovenščina in angleščina**, temna in svetla tema.

## Katero orodje potrebujem?

| Rad bi… | Orodje |
|---|---|
| vodil dnevnik v VKV-tekmovanju | **[VHF Logger](https://s56oa.github.io/HamLogTools/vhf-logger/vhf-logger.html)** |
| preveril, ali je datoteka EDI formalno pravilna | **[EDI Validator](https://s56oa.github.io/HamLogTools/edi-validator.html)** |
| našel napačne lokatorje in klicne znake v dnevniku EDI | **[EDI Crosscheck](https://s56oa.github.io/HamLogTools/edi-crosscheck.html)** |
| pretvoril EDI v ADIF ali CSV ali pripravil datoteko DARC QSL | **[EDI → ADIF](https://s56oa.github.io/HamLogTools/edi2adif.html)** |
| združil dnevnike ADIF in odstranil dvojnike | **[ADIF Merge](https://s56oa.github.io/HamLogTools/adif-merge.html)** |
| videl statistiko in karto oddelanih polj | **[ADIF Stats](https://s56oa.github.io/HamLogTools/adif-stats.html)** |
| pretvoril ADIF v Cabrillo za KV- ali VKV-tekmovanje | **[ADIF → Cabrillo](https://s56oa.github.io/HamLogTools/adif2cab.html)** |
| obdržal samo zveze s postajami, ki sprejemajo kartice prek biroja | [`adif-qrz-filter.js`](#filter-qrz-za-biro-adif-qrz-filterjs) (Node.js) |

**Običajno VKV-tekmovanje:** dnevnik v *VHF Loggerju* → izvoz EDI → preverjanje z *EDI Validatorjem* in *EDI Crosscheckom* → oddaja → *EDI → ADIF* za glavni dnevnik.

---

## VHF Logger

Dnevnik za tekmovanja od 6 m do 1 mm. **[Odpri](https://s56oa.github.io/HamLogTools/vhf-logger/vhf-logger.html)**

- **Vpisovanje:** zaporedne številke in dvojniki po pasovih, razdalja in azimut, predlogi klicnih znakov z znanim lokatorjem, opozorilo ob manjkajočem lokatorju ali številki. Enter in Tab premikata po poljih, Esc prekliče.
- **Popravki:** klikni zvezo, da jo urediš. ✎ ob uri nastavi čas za naknadne vpise, ⚙ Uredi spremeni podatke postaje in pasov.
- **Izvoz:** EDI (REG1TEST v1) po pasovih ali vsi pasovi v enem ZIP. Točke so celi kilometri + 1 pri 111,2 km na stopinjo; dvojniki štejejo 0. EDI je mogoče tudi uvoziti.
- **Brez signala:** po prvem obisku deluje brez povezave. Na telefonu ali tablici uporabi *Dodaj na začetni zaslon*.

> **Dnevniki so shranjeni samo v tem brskalniku.** Če pobrišeš podatke brskalnika, izginejo tudi dnevniki. Pred tekmovanjem in po njem uporabi **⬇ Backup**; **⬆ Obnovi** datoteko naloži na drugi napravi in tam zamenja obstoječe dnevnike.

## EDI Validator

Preveri eno datoteko EDI po specifikaciji REG1TEST v1 in zahtevah ZRS. **[Odpri](https://s56oa.github.io/HamLogTools/edi-validator.html)**

- **Zgradba in glava:** razdelki, neznane, ponovljene ali napačno razvrščene ključne besede, oblika datuma, lokatorja in pasu, polja, ki jih zahteva ZRS (sekcija, klub, odgovorni operater, oprema, prijavljeni rezultat …).
- **Zapisi zvez:** število zapisov, 15 polj, datum znotraj tekmovanja, čas, način, RST, lokator, oznaka dvojnika in razdalja, ki od lokatorjev odstopa za več kot 10 %.
- **Besedilo:** samo 7-bitni ASCII, vrstice do 75 znakov.

Ugotovitve so napake (v nasprotju s specifikacijo), opozorila in priporočila. Preneseš jih lahko kot besedilno poročilo.

## EDI Crosscheck

Primerja nov dnevnik EDI z bazo znanih postaj in predlaga popravke. **[Odpri](https://s56oa.github.io/HamLogTools/edi-crosscheck.html)**

1. Baza več kot 3000 postaj iz tekmovanj IARU regije 1 ([OEVSV](https://iaru.oevsv.at/v_upld/prg_list.php)) se naloži sama.
2. Po želji dodaj svoje starejše dnevnike EDI.
3. Spusti nov dnevnik in preglej označene zveze.

| Oznaka | Pomen |
|---|---|
| `LOC?` rdeča | Postaja redno uporablja drug lokator, iz tega pa v bazi še ni bila |
| `LOC?` oranžna | Drug lokator z manjšo zanesljivostjo ali pa lokator manjka |
| `CALL?` | Neznan klicni znak, podoben je znan |
| `CW?` | Enako, razlika pa je značilna za CW (npr. `H`↔`S`) |
| `LOC-CALL?` | Neznan klicni znak, podoben je znan iz istega lokatorja |
| `?` | Neznan klicni znak, nič podobnega |

Drsnika določata, koliko pojavitev in kolikšna zanesljivost sta potrebni; **⟳** ponovi preverjanje. **⬇ Izvoz problemov** shrani poročilo HTML. Oznaka je namig, ne dokaz: postaje `/P` pogosto menjajo lokator.

## EDI → ADIF

Pretvori enega ali več dnevnikov EDI. **[Odpri](https://s56oa.github.io/HamLogTools/edi2adif.html)**

- Tabela z iskanjem, razvrščanjem, filtri in urejanjem; ob novem lokatorju se izračuna tudi razdalja.
- Dvojniki so označeni in se ne izvozijo: tisti z oznako `D` v EDI in zveze, ki se ponovijo v več datotekah.
- Izvoz v **ADIF**, **CSV** in **DARC QSL CSV** za storitev biroja DARC.

## ADIF Merge

Združi dnevnike ADIF iz več programov. **[Odpri](https://s56oa.github.io/HamLogTools/adif-merge.html)**

- Zveze z istim klicnim znakom, pasom, načinom, datumom in časom so dvojniki; obdrži se prva.
- Ohranijo se vsa polja ADIF, tudi tista, ki jih orodje ne prikaže. Izvorna datoteka se zapiše v `APP_ADIFMERGE_SRC`.
- Iskanje, filtri, urejanje in izbira vrstic; izvoz v **ADIF** ali **CSV**, ki se neposredno odpre v Excelu.

## ADIF Stats

Pregled enega ali več dnevnikov ADIF. **[Odpri](https://s56oa.github.io/HamLogTools/adif-stats.html)**

- Zveze po pasovih, načinih, celinah, entitetah DXCC, mesecih in urah; DXCC po pasovih, koledar aktivnosti, matrika pas × ura, razdalje.
- **Karta oddelanih polj**, obarvana po razdalji, številu zvez ali načinu, s povečavo in izvozom PNG; tabela polj s podpolji.
- Filtri po pasu, načinu in datumu; celotno poročilo je mogoče shraniti kot HTML.

Entitete so prepoznane po predponi klicnega znaka, zato se lahko posebni znaki uvrstijo napačno.

## ADIF → Cabrillo

Pripravi datoteko Cabrillo 3.0. **[Odpri](https://s56oa.github.io/HamLogTools/adif2cab.html)**

| Tekmovanje | Sprejeta izmenjava |
|---|---|
| CQ WW SSB / CW / RTTY | cona CQ |
| IARU HF | cona ITU ali društvo postaje HQ |
| ARRL DX | zvezna država ali provinca |
| CQ WPX SSB / CW | zaporedna številka |
| IARU VHF | zaporedna številka in lokator |
| Generic | besedilo, kot je bilo sprejeto |

Dejansko sprejeta izmenjava (`SRX_STRING`, `SRX`) ima prednost pred podatki, ki jih je program za dnevnik dopolnil iz baze. Zveze so razvrščene po času; na manjkajočo izmenjavo orodje opozori, popraviš jo v tabeli. Pred oddajo preveri glavo in pravila tekmovanja.

---

## Orodja za ukazno vrstico

Potrebujejo [Node.js](https://nodejs.org) 18 ali novejši, drugih paketov ne.

### Filter QRZ za biro (`adif-qrz-filter.js`)

Obdrži zveze s postajami, ki po podatkih na QRZ.com sprejemajo kartice QSL prek biroja. Preveri tudi managerja iz `QSL_VIA`. Potrebuješ račun QRZ.com z dostopom do XML API.

```bash
node adif-qrz-filter.js contest.adi --username=S59ABC --password=geslo
node adif-qrz-filter.js contest.adi --key=KLJUC_SEJE --output=buro.adi
```

| Možnost | Privzeto | Pomen |
|---|---|---|
| `--username`, `--password` | — | prijava v QRZ.com |
| `--key` | — | obstoječ ključ seje namesto prijave |
| `--output` | `<vhod>-buro.adi` | izhodna datoteka |
| `--delay` | `1200` | premor med poizvedbami v ms |
| `--cache` | `.qrz-cache.json` | datoteka z odgovori, veljavnimi 7 dni |
| `--include-unknown` | izklopljeno | obdrži tudi znake, ki jih QRZ ne pozna ali jih ni bilo mogoče preveriti |

Če zagona ni mogoče dokončati, se izhod ne zapiše, naslednji zagon pa nadaljuje iz predpomnilnika. Izhodna koda: 0 končano, 1 napaka, 2 nekaterih znakov ni bilo mogoče preveriti. Geslo, vpisano v ukaz, ostane v zgodovini ukazne vrstice; z `--key` se temu izogneš.

### Baza postaj (`build-baseline.js`)

Zgradi `crosscheck-baseline.json` za *EDI Crosscheck* in *VHF Logger*. Obnovi jo vsake 3 do 6 mesecev:

1. Iz [baze OEVSV](https://iaru.oevsv.at/v_upld/prg_list.php) izvozi tekmovanja v CSV v mapo `iaru_oevsv_csv/`.
2. Poženi `node build-baseline.js`. Zapiše obe kopiji datoteke.

| Možnost | Privzeto | Pomen |
|---|---|---|
| `--in DIR` | `./iaru_oevsv_csv` | mapa z datotekami CSV |
| `--out FILE` | `./crosscheck-baseline.json` | izhodna datoteka |
| `--min-appearances N` | `3` | izpusti postaje z manj nastopi |
| `--pretty`, `--verbose` | izklopljeno | berljiv JSON, statistika po datotekah |

### Podlaga karte (`build-backdrop.js`)

Osveži obrise držav v `adif-stats.html` iz podatkov Natural Earth. Potrebno samo ob spremembi območja ali podrobnosti karte; možnosti so opisane na začetku datoteke.

---

## Lokalna uporaba

Večino orodij lahko odpreš neposredno z diska. Baza postaj se naloži samo prek HTTP, ker brskalniki strani z diska ne dovolijo brati drugih datotek:

```bash
git clone https://github.com/s56oa/HamLogTools.git
cd HamLogTools
python3 -m http.server 8080
```

Nato odpri <http://localhost:8080/edi-crosscheck.html>.

## Razvoj

Brez gradnje in odvisnosti. Vse teste poženeš z `node --test`.

- [TESTING.md](TESTING.md) — zgradba testov
- [CLAUDE.md](CLAUDE.md) — arhitektura in pravila za spreminjanje kode
- [Improvements.md](Improvements.md) — načrti
- [Specifikacija EDI](documentation/VHF_Handbook_V10_03_final_EDI.pdf) — iz priročnika IARU VHF Handbook

Si našel napako? [Odpri prijavo](https://github.com/s56oa/HamLogTools/issues/new/choose), po možnosti s kratkim vzorcem dnevnika.

## Licenca

[MIT](https://github.com/s56oa/HamLogTools/blob/main/LICENSE)
