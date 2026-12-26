# Spremembe

Prvi razdelek je besedilo naslednje oziroma zadnje izdaje. Starejše različice: [Releases](https://github.com/s56oa/HamLogTools/releases).

## v1.19.1 — Popravki branja ADIF in imen pasov

Manjša izdaja brez novih funkcij. Priporočena vsem, ki združujejo ali pretvarjajo dnevnike ADIF.

### Orodja za ADIF

- **`<EOR>` v opombi** v `adif-merge` in `adif2cab` ne odreže več zveze; prej so se izgubila vsa polja za opombo.
- **Napačno zapisana dolžina polja** v `adif-stats` in `adif-qrz-filter` ne pogoltne več naslednje zveze.

### Imena pasov v EDI

- `vhf-logger`, `edi2adif`, `edi-crosscheck` in `build-baseline.js` prepoznajo ista imena. `122250 MHz` ni več 6 m, logger razume tudi `24.048 GHz`, povsod delujejo `2.4 GHz`, `5.6 GHz` in `241 GHz`.

## v1.19 — Zanesljivejši Cabrillo, statistika in filter QRZ

Vsa orodja HTML so bila pred izdajo preizkušena v brskalniku, tudi na ozkem zaslonu; orodja za ADIF še z dnevnikom z 20.000 zvezami.

### Pomembno ob nadgradnji

- **Statistika istega dnevnika bo malo drugačna:** Kreta, Baleari in podobne entitete DXCC se štejejo posebej, razdalje so natančnejše.

### vhf-logger

- **Brez signala** se shranjeni logger odpre tudi prek povezave z dodanim parametrom (`?…`).
- Zadnji stolpec tabele nima več napisa »THDEL«.

### edi2adif

- **Po popravku lokatorja se razdalja izračuna znova.** Prej je v ADIF in CSV ostala stara.

### adif-merge

- **Popravek pasu, načina ali lokatorja** odstrani tudi stari `FREQ`, `SUBMODE` ali `DISTANCE`, ki bi bil v izvozu v nasprotju s popravkom.

### edi-validator

- **Menjava jezika** prevede tudi že izpisane ugotovitve.

### Več orodij

- **Datoteka, spuščena na začetni zaslon,** se v `edi2adif`, `adif-merge` in `adif2cab` naloži samo enkrat. Prej se je naložila dvakrat, zato so bile vse zveze podvojene, pri `adif2cab` tudi v izvozu.
- **Zelo veliki dnevniki** (nad približno 100.000 zvez) ne ustavijo več nalaganja.
- **Na telefonu** glava orodij ne sega več čez rob zaslona.

### adif2cab

- **Ročno popravljene izmenjave** ostanejo ob dodajanju datotek in menjavi tekmovanja.
- **Zveze so v izvozu urejene po času**, kot zahteva Cabrillo.
- **Frekvence od 50 MHz naprej** so zapisane z oznako pasu (`144`, `432`, `1.2G`, `10G`), ne v kHz.
- **IARU VHF:** izmenjava vsebuje zaporedno številko in lokator; če kateri manjka, orodje opozori.
- **CQ WW:** dejansko sprejeta cona ima prednost pred cono, ki jo je program vpisal iz baze držav; podprto je tudi standardno polje `CQZ`.
- **Glava:** dodani pasovi od 5,7 GHz naprej, digitalni način je po specifikaciji `DIGI`, dodan je `FM`.
- **IARU HF in ARRL DX:** dejansko sprejeta izmenjava ima prednost pred podatki iz baze, zato postaje HQ dobijo kratico društva (npr. `DARC`) namesto cone.

### adif-stats

- **Spuščanje datotek deluje**, tudi ko je statistika že prikazana. Prej se spuščena datoteka ni naložila.
- **Izvoženo poročilo HTML** nima več gumbov, ki v njem niso delovali.
- **Države:** prepoznane so vse predpone, prej so med neznanimi pristali tudi `2E0`, `LX`, `4O`, `ER`, `T7` in posebni znaki `HF`, `5P`, `7S`. Popravljeni so napačni vpisi (`4A` je Mehika, `KH7` Havaji, `BM`–`BQ` in `BU` Tajvan).
- **Ločene države DXCC:** Kreta, Dodekanez, Baleari, Ålandski otoki, Madeira in druge se zdaj štejejo posebej.
- **Razdalja** se računa iz vseh šestih znakov lokatorja. Prej je bila lahko napačna za več kot 100 km, v istem kvadratu pa vedno 0.

### adif-qrz-filter

- **Potekla seja QRZ** ne zavrže več preostalih zvez: orodje se znova prijavi ali se ustavi brez izhodne datoteke, naslednji zagon pa nadaljuje.
- **`--include-unknown`** deluje enako tudi pri znakih iz predpomnilnika; neznan QSL manager ne ohrani več postaje, ki biroja ne sprejema.
- **Večvrstična polja** in dnevniki v kodiranju Latin-1 ostanejo nespremenjeni.

## v1.18 — Pravilno točkovanje in varnejši logger

Priporočena nadgradnja za vse, ki uporabljajo `vhf-logger` ali `edi2adif`.

### Pomembno ob nadgradnji

- **Shranjeni dnevniki v loggerju se ob odprtju preračunajo** (točke in duplikati), zato se skupni seštevek malo spremeni. Pred prvim odprtjem naredi »⬇ Backup«. Že oddanih EDI datotek to ne spremeni.
- **`edi2adif` podvojene zveze (oznaka `D`) zdaj izpusti iz izvoza.** Prej so zaradi napake šle v ADIF.
- Moč pod 1 W, ki je bila že shranjena kot 100 W, popravi ročno v »⚙ Uredi«.

### vhf-logger

- **Točkovanje IARU R1:** celi kilometri + 1, 111,2 km na stopinjo (VHF Handbook V10.03).
- **Duplikati:** postaje s predpono, ki vsebuje števko (`9A/S51DI`, `9A/S57KM`), niso več ena postaja z 0 točkami.
- **Več odprtih zavihkov** se združi; prej je en zavihek prepisal zveze drugega.
- **Poškodovana shramba** se ohrani in ponudi za prenos, namesto da bi se izbrisala.
- **Lokator:** sprememba lastnega preračuna vse razdalje in azimute; izbrisan lokator zveze ne obdrži starih točk.
- **Čas:** `9:05` velja, neveljaven čas se zavrne, po polnoči se večerni čas pripiše prejšnjemu dnevu.
- **Uvoz lastnega 70 cm EDI** (`435 MHz`) deluje.
- **Moč pod 1 W** se ohrani.
- **Način in RST** se po urejanju zveze vrneta na prejšnji vrednosti.
- **Pasovi:** istega ni mogoče dodati dvakrat, pasu z zvezami ne zamenjati ali odstraniti.
- **Obnova varnostne kopije** preveri vsebino datoteke, vstavljen HTML se ne izvede.
- **Service worker** ne posega več v predpomnilnike drugih strani na isti domeni.

### Druga orodja

- **edi2adif:** zastavica duplikata se bere iz pravega stolpca (14); `430`–`439 MHz` je 70 cm.
- **edi-crosscheck:** pravilna obravnava predpon s števko in `435 MHz`.
- **edi-validator:** razdaljo preverja po pravilih IARU R1, s toleranco 1 km.
- **adif-merge, adif2cab, adif-stats:** polja z `č`, `š`, `ž` ali več vrsticami ne pokvarijo več naslednjega polja.
- **Baseline** na novo zgrajen (3239 postaj), brez lažnih vnosov `9A`, `IA5`, `IM0` in `IS0`.

### Razvoj

- Testi se zaženejo ob vsakem PR-ju; stran se objavi le, če uspejo; izdaja nastane iz oznake `v*`.

---

**English summary:** correct IARU R1 scoring (whole km + 1) and dupe detection for prefixes such as `9A/…`; two open logger tabs no longer overwrite each other; damaged storage is kept for download; safer time, band, power and locator entry in the logger; `edi2adif` reads the dupe flag from the right column and now leaves dupes out of the export; ADIF fields with accented letters or line breaks are read correctly. Stored logs are recalculated when opened, so make a backup first.
