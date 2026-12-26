'use strict';
/**
 * adif2cab.test.js
 *
 * Unit tests for ADIF → Cabrillo converter.
 * Run: node --test --test-reporter=spec adif2cab.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs   = require('fs');
const path = require('path');
const vm   = require('node:vm');

// ─── Extract JS from <script>…</script> ──────────────────────────────────────
const src = fs.readFileSync(path.join(__dirname, 'adif2cab.html'), 'utf-8');
const jsMatch = src.match(/<script>([\s\S]*?)<\/script>/);
if(!jsMatch) throw new Error('No <script> block found in adif2cab.html');
const jsSrc = jsMatch[1];

// ─── DOM mock ────────────────────────────────────────────────────────────────
const mockEl = new Proxy({}, {
  get(t, k) {
    if(k === 'style')     return { display:'', color:'' };
    if(k === 'classList') return { add:()=>{}, remove:()=>{}, contains:()=>false, toggle:()=>{} };
    if(k === 'dataset')   return {};
    if(typeof k === 'symbol') return undefined;
    const scalars = ['textContent','innerHTML','disabled','className','checked','selectedIndex'];
    if(scalars.includes(k)) return '';
    if(k === 'value') return '';
    if(k === 'querySelectorAll' || k === 'querySelector') return ()=>[];
    if(k === 'addEventListener') return ()=>{};
    if(k === 'options') return { length:1 };
    if(k === 'remove') return ()=>{};
    if(k === 'add')    return ()=>{};
    return () => mockEl;
  },
  set() { return true; },
});

const ctx = vm.createContext({
  console: { log:()=>{}, error:()=>{}, warn:()=>{} },
  require, fs, path,
  process: { argv:[], exit:()=>{}, env:{} },
  Buffer, Date, JSON, Math, String, Number, RegExp, Set, Map, Array, Object, Error,
  parseInt, parseFloat, isNaN, isFinite,
  clearTimeout, setTimeout:()=>0,
  URL: { createObjectURL:()=>'', revokeObjectURL:()=>{} },
  Blob: class Blob{ constructor(parts, opts){ this._parts=parts; this.type=(opts||{}).type||''; } },
  localStorage: { getItem:()=>null, setItem:()=>{} },
  document: {
    getElementById:   ()=> mockEl,
    documentElement:  { dataset:{}, getAttribute:()=>'', setAttribute:()=>{} },
    querySelectorAll: ()=> [],
    querySelector:    ()=> mockEl,
    createElement:    ()=> mockEl,
    addEventListener: ()=>{},
  },
});

vm.runInContext(jsSrc, ctx);

// ─── Inject test helpers (const/let not exposed as ctx props) ─────────────────
vm.runInContext(`
  function _getContests()      { return CONTESTS; }
  function _getLangKeys(lang)  { return Object.keys(S[lang]||{}); }
  function _getI18n(lang, key) { return (S[lang]||{})[key]; }
`, ctx);

const {
  modeToCAB, dfltRST, freqToKHz,
  parseADIF, extractExchR, formatCabDate, buildQSOLine,
  htmlEsc, cabModeBadge, modeBadge,
  _getContests, _getLangKeys, _getI18n,
} = ctx;

// ─── Test data helpers ────────────────────────────────────────────────────────
function adif(fields, withEoh = true){
  const hdr = withEoh ? 'test log\n<EOH>\n' : '';
  let rec = '';
  for(const [tag, val] of Object.entries(fields))
    rec += `<${tag}:${String(val).length}>${val} `;
  return hdr + rec + '<EOR>';
}

function makeQso(overrides = {}){
  return {
    freqKHz: 14200,
    cabMode: 'PH',
    date:    '20241026',
    time:    '1200',
    exchS:   '',
    rstS:    '59',
    call:    'G3ABC',
    rstR:    '57',
    exchR:   '14',
    ...overrides,
  };
}

const CQ_WW_CONTEST = { id:'CQ-WW-SSB', exchW:4 };
const IARU_CONTEST  = { id:'IARU-HF',   exchW:6 };

// ═════════════════════════════════════════════════════════════════════════════
//  modeToCAB — Cabrillo v3 spec: PH / CW / FM / RY / DG
// ═════════════════════════════════════════════════════════════════════════════

describe('modeToCAB — phone modes → PH', () => {
  it('"SSB"  → "PH"', () => assert.equal(modeToCAB('SSB'),  'PH'));
  it('"USB"  → "PH"', () => assert.equal(modeToCAB('USB'),  'PH'));
  it('"LSB"  → "PH"', () => assert.equal(modeToCAB('LSB'),  'PH'));
  it('"AM"   → "PH"', () => assert.equal(modeToCAB('AM'),   'PH'));
  it('lowercase "ssb" → "PH"', () => assert.equal(modeToCAB('ssb'), 'PH'));
});

describe('modeToCAB — CW → CW', () => {
  it('"CW"  → "CW"', () => assert.equal(modeToCAB('CW'),  'CW'));
  it('"cw"  → "CW"', () => assert.equal(modeToCAB('cw'),  'CW'));
});

describe('modeToCAB — FM-based voice → FM (Cabrillo v3 spec)', () => {
  it('"FM"          → "FM"', () => assert.equal(modeToCAB('FM'),          'FM'));
  it('"C4FM"        → "FM"', () => assert.equal(modeToCAB('C4FM'),        'FM'));
  it('"DSTAR"       → "FM"', () => assert.equal(modeToCAB('DSTAR'),       'FM'));
  it('"DMR"         → "FM"', () => assert.equal(modeToCAB('DMR'),         'FM'));
  it('"DIGITALVOICE"→ "FM"', () => assert.equal(modeToCAB('DIGITALVOICE'),'FM'));
});

describe('modeToCAB — RTTY → RY (Cabrillo v3 spec)', () => {
  it('"RTTY" → "RY"', () => assert.equal(modeToCAB('RTTY'), 'RY'));
  it('"rtty" → "RY"', () => assert.equal(modeToCAB('rtty'), 'RY'));
});

describe('modeToCAB — digital modes → DG', () => {
  it('"FT8"   → "DG"', () => assert.equal(modeToCAB('FT8'),   'DG'));
  it('"FT4"   → "DG"', () => assert.equal(modeToCAB('FT4'),   'DG'));
  it('"PSK31" → "DG"', () => assert.equal(modeToCAB('PSK31'), 'DG'));
  it('"JT65"  → "DG"', () => assert.equal(modeToCAB('JT65'),  'DG'));
  it('"JS8"   → "DG"', () => assert.equal(modeToCAB('JS8'),   'DG'));
  it('"WSPR"  → "DG"', () => assert.equal(modeToCAB('WSPR'),  'DG'));
  it('""     → "DG"',  () => assert.equal(modeToCAB(''),      'DG'));
  it('null   → "DG"',  () => assert.equal(modeToCAB(null),    'DG'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  dfltRST — default RST per CAB mode
// ═════════════════════════════════════════════════════════════════════════════

describe('dfltRST', () => {
  it('PH → "59"',  () => assert.equal(dfltRST('PH'), '59'));
  it('FM → "59"',  () => assert.equal(dfltRST('FM'), '59'));
  it('CW → "599"', () => assert.equal(dfltRST('CW'), '599'));
  it('DG → "599"', () => assert.equal(dfltRST('DG'), '599'));
  it('RY → "599" (RTTY uses 3-digit RST)', () => assert.equal(dfltRST('RY'), '599'));
  it('unknown → "59" (phone default)',       () => assert.equal(dfltRST('XX'), '59'));
  it('"" → "59"',  () => assert.equal(dfltRST(''),   '59'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  freqToKHz — FREQ field (MHz) → kHz; BAND_KHZ fallback
// ═════════════════════════════════════════════════════════════════════════════

describe('freqToKHz — FREQ field conversion', () => {
  it('14.210 MHz → 14210 kHz', () =>
    assert.equal(freqToKHz({ fields:{ FREQ:'14.210' }, band:'20m' }), 14210));

  it('144.300 MHz → 144300 kHz', () =>
    assert.equal(freqToKHz({ fields:{ FREQ:'144.300' }, band:'2m' }), 144300));

  it('432.200 MHz → 432200 kHz', () =>
    assert.equal(freqToKHz({ fields:{ FREQ:'432.200' }, band:'70cm' }), 432200));

  it('rounds half-kHz correctly', () =>
    assert.equal(freqToKHz({ fields:{ FREQ:'14.0005' }, band:'20m' }), 14001));

  it('FREQ "0" (not > 0) falls back to BAND_KHZ', () =>
    assert.equal(freqToKHz({ fields:{ FREQ:'0' }, band:'20m' }), 14200));

  it('FREQ "" falls back to BAND_KHZ', () =>
    assert.equal(freqToKHz({ fields:{ FREQ:'' }, band:'2m' }), 144300));
});

describe('freqToKHz — BAND_KHZ fallback', () => {
  it('band "20m" → 14200',   () => assert.equal(freqToKHz({ fields:{}, band:'20m'  }), 14200));
  it('band "2m"  → 144300',  () => assert.equal(freqToKHz({ fields:{}, band:'2m'   }), 144300));
  it('band "40m" → 7100',    () => assert.equal(freqToKHz({ fields:{}, band:'40m'  }), 7100));
  it('band "70cm"→ 432200',  () => assert.equal(freqToKHz({ fields:{}, band:'70cm' }), 432200));
  it('band "23cm"→ 1296100', () => assert.equal(freqToKHz({ fields:{}, band:'23cm' }), 1296100));
  it('unknown band → 0',     () => assert.equal(freqToKHz({ fields:{}, band:'999m' }), 0));
  it('no fields → 0',        () => assert.equal(freqToKHz({ band:'20m' }),              14200));
  it('no fields, no band → 0', () => assert.equal(freqToKHz({ band:'' }), 0));
  it('band "6m"  → 50200',  () => assert.equal(freqToKHz({ fields:{}, band:'6m'   }), 50200));
  it('band "4m"  → 70200',  () => assert.equal(freqToKHz({ fields:{}, band:'4m'   }), 70200));
});

// ═════════════════════════════════════════════════════════════════════════════
//  parseADIF — basic extraction
// ═════════════════════════════════════════════════════════════════════════════

describe('parseADIF — basic extraction', () => {
  it('parses minimal QSO', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB' }), 'f.adi')[0];
    assert.equal(q.call, 'G3ABC');
    assert.equal(q.date, '20241026');
    assert.equal(q.time, '1200');
    assert.equal(q.band, '20m');
    assert.equal(q.mode, 'SSB');
  });

  it('normalizes CALL to uppercase', () => {
    const q = parseADIF(adif({ CALL:'g3abc', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB' }), 'f.adi')[0];
    assert.equal(q.call, 'G3ABC');
  });

  it('normalizes BAND to lowercase', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20M', MODE:'SSB' }), 'f.adi')[0];
    assert.equal(q.band, '20m');
  });

  it('normalizes MODE to uppercase', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'ft8' }), 'f.adi')[0];
    assert.equal(q.mode, 'FT8');
  });

  it('extracts RST_SENT and RST_RCVD', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB', RST_SENT:'59', RST_RCVD:'57' }), 'f.adi')[0];
    assert.equal(q.rstS, '59');
    assert.equal(q.rstR, '57');
  });

  it('sets src to filename', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB' }), 'mylog.adi')[0];
    assert.equal(q.src, 'mylog.adi');
  });

  it('skips records without CALL', () => {
    const txt = 'log\n<EOH>\n<QSO_DATE:8>20241026 <TIME_ON:4>1200 <EOR>\n' +
                '<CALL:5>G3ABC <QSO_DATE:8>20241026 <TIME_ON:4>1300 <BAND:3>20m <MODE:3>SSB <EOR>';
    assert.equal(parseADIF(txt, 'f.adi').length, 1);
  });

  it('preserves arbitrary fields in fields dict', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB', CQZONE:'14', TX_PWR:'100' }), 'f.adi')[0];
    assert.equal(q.fields.CQZONE, '14');
    assert.equal(q.fields.TX_PWR, '100');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  parseADIF — date / time normalization
// ═════════════════════════════════════════════════════════════════════════════

describe('parseADIF — date/time normalization', () => {
  it('YYYYMMDD stored as-is', () => {
    assert.equal(parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB' }), 'f')[0].date, '20241026');
  });

  it('ISO date YYYY-MM-DD stripped of dashes', () => {
    const txt = 'log\n<EOH>\n<CALL:5>G3ABC <QSO_DATE:10>2024-10-26 <TIME_ON:4>1200 <BAND:3>20m <MODE:3>SSB <EOR>';
    assert.equal(parseADIF(txt,'f')[0].date, '20241026');
  });

  it('date display formatted as DD.MM.YYYY', () => {
    assert.equal(parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB' }), 'f')[0].dateDisp, '26.10.2024');
  });

  it('HHMMSS time truncated to HHMM', () => {
    assert.equal(parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'120030', BAND:'20m', MODE:'SSB' }), 'f')[0].time, '1200');
  });

  it('time display formatted as HH:MM', () => {
    assert.equal(parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1234', BAND:'20m', MODE:'SSB' }), 'f')[0].timeDisp, '12:34');
  });

  it('missing QSO_DATE → date empty string', () => {
    assert.equal(parseADIF(adif({ CALL:'G3ABC', TIME_ON:'1200', BAND:'20m', MODE:'SSB' }), 'f')[0].date, '');
  });

  it('missing TIME_ON → time empty string', () => {
    assert.equal(parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', BAND:'20m', MODE:'SSB' }), 'f')[0].time, '');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  parseADIF — multi-record / edge cases
// ═════════════════════════════════════════════════════════════════════════════

describe('parseADIF — multi-record / edge cases', () => {
  it('parses two QSOs', () => {
    const txt = 'log\n<EOH>\n' +
      '<CALL:5>G3ABC <QSO_DATE:8>20241026 <TIME_ON:4>1200 <BAND:3>20m <MODE:3>SSB <EOR>\n' +
      '<CALL:5>OE3XY <QSO_DATE:8>20241026 <TIME_ON:4>1300 <BAND:2>2m <MODE:2>CW <EOR>';
    const qsos = parseADIF(txt, 'f.adi');
    assert.equal(qsos.length, 2);
    assert.equal(qsos[0].call, 'G3ABC');
    assert.equal(qsos[1].call, 'OE3XY');
  });

  it('works without <EOH> (headerless)', () => {
    const txt = '<CALL:5>G3ABC <QSO_DATE:8>20241026 <TIME_ON:4>1200 <BAND:3>20m <MODE:3>SSB <EOR>';
    assert.equal(parseADIF(txt, 'f.adi').length, 1);
  });

  it('case-insensitive tags', () => {
    const txt = 'log\n<EOH>\n<call:5>G3ABC <qso_date:8>20241026 <time_on:4>1200 <band:3>20m <mode:3>SSB <eor>';
    assert.equal(parseADIF(txt, 'f.adi')[0].call, 'G3ABC');
  });

  it('CRLF line endings handled', () => {
    const txt = 'log\r\n<EOH>\r\n<CALL:5>G3ABC <QSO_DATE:8>20241026 <TIME_ON:4>1200 <BAND:3>20m <MODE:3>SSB <EOR>';
    assert.equal(parseADIF(txt, 'f.adi').length, 1);
  });

  it('type specifier <TAG:len:type> handled', () => {
    const txt = 'log\n<EOH>\n<CALL:5:S>G3ABC <QSO_DATE:8:D>20241026 <TIME_ON:4:T>1200 <BAND:3>20m <MODE:3>SSB <EOR>';
    assert.equal(parseADIF(txt, 'f.adi')[0].call, 'G3ABC');
  });

  it('STATION_CALLSIGN preserved in fields for auto-populate', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB', STATION_CALLSIGN:'S56OA' }), 'f.adi')[0];
    assert.equal(q.fields.STATION_CALLSIGN, 'S56OA');
  });

  it('empty file → no QSOs', () => {
    assert.equal(parseADIF('', 'empty.adi').length, 0);
  });

  it('fields dict has uppercase keys', () => {
    const q = parseADIF(adif({ call:'G3ABC', qso_date:'20241026', time_on:'1200', band:'20m', mode:'SSB' }), 'f.adi')[0];
    assert.ok('CALL' in q.fields);
    assert.ok('QSO_DATE' in q.fields);
    assert.ok('TIME_ON'  in q.fields);
  });

  it('STX field preserved in fields (WPX sent serial)', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB', STX:'042' }), 'f.adi')[0];
    assert.equal(q.fields.STX, '042');
  });

  it('SRX field preserved in fields (WPX received serial)', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB', SRX:'137' }), 'f.adi')[0];
    assert.equal(q.fields.SRX, '137');
  });

  it('SRX_STRING field preserved in fields', () => {
    const q = parseADIF(adif({ CALL:'G3ABC', QSO_DATE:'20241026', TIME_ON:'1200', BAND:'20m', MODE:'SSB', SRX_STRING:'OE5' }), 'f.adi')[0];
    assert.equal(q.fields.SRX_STRING, 'OE5');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — CQ WW (CQZONE field)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — CQ-WW-SSB', () => {
  it('CQZONE present → returns CQZONE', () =>
    assert.equal(extractExchR({ CQZONE:'14' }, 'CQ-WW-SSB'), '14'));

  it('CQZONE with whitespace → trimmed', () =>
    assert.equal(extractExchR({ CQZONE:' 14 ' }, 'CQ-WW-SSB'), '14'));

  it('no CQZONE → falls back to SRX_STRING', () =>
    assert.equal(extractExchR({ SRX_STRING:'14' }, 'CQ-WW-SSB'), '14'));

  it('no CQZONE or SRX_STRING → falls back to SRX', () =>
    assert.equal(extractExchR({ SRX:'14' }, 'CQ-WW-SSB'), '14'));

  it('SRX_STRING that is not a zone (99) → CQZONE', () =>
    assert.equal(extractExchR({ CQZONE:'14', SRX_STRING:'99' }, 'CQ-WW-SSB'), '14'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'CQ-WW-SSB'), ''));
});

describe('extractExchR — CQ-WW-CW', () => {
  it('CQZONE present → returns CQZONE', () =>
    assert.equal(extractExchR({ CQZONE:'5' }, 'CQ-WW-CW'), '5'));

  it('SRX_STRING fallback', () =>
    assert.equal(extractExchR({ SRX_STRING:'5' }, 'CQ-WW-CW'), '5'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'CQ-WW-CW'), ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — IARU HF (ITUZ field)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — IARU-HF', () => {
  it('ITUZ present → returns ITUZ', () =>
    assert.equal(extractExchR({ ITUZ:'28' }, 'IARU-HF'), '28'));

  it('ITUZ with whitespace → trimmed', () =>
    assert.equal(extractExchR({ ITUZ:' 28 ' }, 'IARU-HF'), '28'));

  it('HQ abbreviation via SRX_STRING fallback', () =>
    assert.equal(extractExchR({ SRX_STRING:'DARC' }, 'IARU-HF'), 'DARC'));

  it('HQ station: received society wins over ITUZ', () =>
    assert.equal(extractExchR({ ITUZ:'28', SRX_STRING:'DARC' }, 'IARU-HF'), 'DARC'));

  it('SRX fallback', () =>
    assert.equal(extractExchR({ SRX:'28' }, 'IARU-HF'), '28'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'IARU-HF'), ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — ARRL DX (STATE field)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — ARRL-DX', () => {
  it('STATE present → returns STATE', () =>
    assert.equal(extractExchR({ STATE:'CT' }, 'ARRL-DX'), 'CT'));

  it('STATE with whitespace → trimmed', () =>
    assert.equal(extractExchR({ STATE:' CT ' }, 'ARRL-DX'), 'CT'));

  it('received state wins over STATE', () =>
    assert.equal(extractExchR({ STATE:'CT', SRX_STRING:'MA' }, 'ARRL-DX'), 'MA'));

  it('SRX_STRING fallback', () =>
    assert.equal(extractExchR({ SRX_STRING:'CT' }, 'ARRL-DX'), 'CT'));

  it('SRX fallback', () =>
    assert.equal(extractExchR({ SRX:'599' }, 'ARRL-DX'), '599'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'ARRL-DX'), ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — GENERIC (SRX_STRING / SRX)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — GENERIC', () => {
  it('SRX_STRING → returned', () =>
    assert.equal(extractExchR({ SRX_STRING:'001' }, 'GENERIC'), '001'));

  it('SRX fallback when SRX_STRING absent', () =>
    assert.equal(extractExchR({ SRX:'001' }, 'GENERIC'), '001'));

  it('SRX_STRING takes priority over SRX', () =>
    assert.equal(extractExchR({ SRX_STRING:'A', SRX:'B' }, 'GENERIC'), 'A'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'GENERIC'), ''));

  it('unknown contestId behaves as GENERIC', () =>
    assert.equal(extractExchR({ SRX_STRING:'XYZ' }, 'MY-CONTEST'), 'XYZ'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — CQ-WW-RTTY (CQZONE field, same as SSB/CW)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — CQ-WW-RTTY', () => {
  it('CQZONE field → returned', () =>
    assert.equal(extractExchR({ CQZONE:'14' }, 'CQ-WW-RTTY'), '14'));

  it('SRX_STRING fallback when CQZONE absent', () =>
    assert.equal(extractExchR({ SRX_STRING:'14' }, 'CQ-WW-RTTY'), '14'));

  it('SRX fallback when CQZONE and SRX_STRING absent', () =>
    assert.equal(extractExchR({ SRX:'14' }, 'CQ-WW-RTTY'), '14'));

  it('SRX_STRING that is not a zone (99) → CQZONE', () =>
    assert.equal(extractExchR({ CQZONE:'14', SRX_STRING:'99' }, 'CQ-WW-RTTY'), '14'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'CQ-WW-RTTY'), ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — IARU-VHF (GRIDSQUARE field)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — IARU-VHF', () => {
  it('GRIDSQUARE field → returned uppercase', () =>
    assert.equal(extractExchR({ GRIDSQUARE:'JN65ar' }, 'IARU-VHF'), 'JN65AR'));

  it('already uppercase stays uppercase', () =>
    assert.equal(extractExchR({ GRIDSQUARE:'JN76AR' }, 'IARU-VHF'), 'JN76AR'));

  it('trims whitespace and uppercases', () =>
    assert.equal(extractExchR({ GRIDSQUARE:' JN76 ' }, 'IARU-VHF'), 'JN76'));

  it('SRX_STRING fallback uppercased', () =>
    assert.equal(extractExchR({ SRX_STRING:'jn65ar' }, 'IARU-VHF'), 'JN65AR'));

  it('SRX fallback uppercased', () =>
    assert.equal(extractExchR({ SRX:'jn65' }, 'IARU-VHF'), 'JN65'));

  it('GRIDSQUARE takes priority over SRX_STRING', () =>
    assert.equal(extractExchR({ GRIDSQUARE:'JN65ar', SRX_STRING:'JN76' }, 'IARU-VHF'), 'JN65AR'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'IARU-VHF'), ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  extractExchR — CQ-WPX-SSB / CQ-WPX-CW (serial number)
// ═════════════════════════════════════════════════════════════════════════════

describe('extractExchR — CQ-WPX-SSB', () => {
  it('SRX_STRING → returned', () =>
    assert.equal(extractExchR({ SRX_STRING:'001' }, 'CQ-WPX-SSB'), '001'));

  it('SRX fallback when SRX_STRING absent', () =>
    assert.equal(extractExchR({ SRX:'001' }, 'CQ-WPX-SSB'), '001'));

  it('SRX_STRING takes priority over SRX', () =>
    assert.equal(extractExchR({ SRX_STRING:'A', SRX:'B' }, 'CQ-WPX-SSB'), 'A'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'CQ-WPX-SSB'), ''));
});

describe('extractExchR — CQ-WPX-CW', () => {
  it('SRX_STRING → returned', () =>
    assert.equal(extractExchR({ SRX_STRING:'042' }, 'CQ-WPX-CW'), '042'));

  it('SRX fallback when SRX_STRING absent', () =>
    assert.equal(extractExchR({ SRX:'042' }, 'CQ-WPX-CW'), '042'));

  it('all empty → empty string', () =>
    assert.equal(extractExchR({}, 'CQ-WPX-CW'), ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  formatCabDate — YYYYMMDD → YYYY-MM-DD
// ═════════════════════════════════════════════════════════════════════════════

describe('formatCabDate', () => {
  it('20241026 → "2024-10-26"', () => assert.equal(formatCabDate('20241026'), '2024-10-26'));
  it('20000101 → "2000-01-01"', () => assert.equal(formatCabDate('20000101'), '2000-01-01'));
  it('19991231 → "1999-12-31"', () => assert.equal(formatCabDate('19991231'), '1999-12-31'));
  it('empty string → "0000-00-00"', () => assert.equal(formatCabDate(''), '0000-00-00'));
  it('undefined → "0000-00-00"', () => assert.equal(formatCabDate(undefined), '0000-00-00'));
  it('null → "0000-00-00"', () => assert.equal(formatCabDate(null), '0000-00-00'));
  it('non-8-digit string returned as-is', () => assert.equal(formatCabDate('bad'), 'bad'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  buildQSOLine — Cabrillo v3 QSO line format
// ═════════════════════════════════════════════════════════════════════════════

describe('buildQSOLine — structure', () => {
  it('starts with "QSO: "', () => {
    const line = buildQSOLine(makeQso(), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.startsWith('QSO: '), `got: ${line}`);
  });

  it('ends with " 0" (transmitter ID)', () => {
    const line = buildQSOLine(makeQso(), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.endsWith(' 0'), `got: ${line}`);
  });

  it('contains CAB mode', () => {
    const line = buildQSOLine(makeQso({ cabMode:'CW' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes(' CW '), `got: ${line}`);
  });

  it('contains date in YYYY-MM-DD format', () => {
    const line = buildQSOLine(makeQso({ date:'20241026' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('2024-10-26'), `got: ${line}`);
  });

  it('contains time HHMM', () => {
    const line = buildQSOLine(makeQso({ time:'1234' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('1234'), `got: ${line}`);
  });

  it('contains my callsign', () => {
    const line = buildQSOLine(makeQso(), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('S56OA'), `got: ${line}`);
  });

  it('contains their callsign', () => {
    const line = buildQSOLine(makeQso({ call:'DK1A' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('DK1A'), `got: ${line}`);
  });

  it('HF freq 7100 padded to 5 chars', () => {
    const line = buildQSOLine(makeQso({ freqKHz:7100 }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes(' 7100 '), `got: ${line}`);
  });

  it('zero freq → "    0" (5 chars)', () => {
    const line = buildQSOLine(makeQso({ freqKHz:0 }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.startsWith('QSO:     0 '), `got: ${line}`);
  });

  it('144300 kHz → band designator 144', () => {
    const line = buildQSOLine(makeQso({ freqKHz:144300 }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.startsWith('QSO:   144 PH '), `got: ${line}`);
  });

  it('432200 kHz → 432', () => {
    const line = buildQSOLine(makeQso({ freqKHz:432200 }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.startsWith('QSO:   432 PH '), `got: ${line}`);
  });

  it('1296100 kHz → 1.2G', () => {
    const line = buildQSOLine(makeQso({ freqKHz:1296100 }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.startsWith('QSO:  1.2G PH '), `got: ${line}`);
  });
});

describe('buildQSOLine — exchange handling', () => {
  it('per-row exchS used when set', () => {
    const line = buildQSOLine(makeQso({ exchS:'99' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('99'), `got: ${line}`);
    assert.ok(!line.includes(' 15 '), `default leaks in: ${line}`);
  });

  it('default exchS used when per-row exchS is empty', () => {
    const line = buildQSOLine(makeQso({ exchS:'' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('15'), `got: ${line}`);
  });

  it('exchR included in line', () => {
    const line = buildQSOLine(makeQso({ exchR:'28' }), IARU_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('28'), `got: ${line}`);
  });

  it('empty exchR → empty padded field (no crash)', () => {
    const line = buildQSOLine(makeQso({ exchR:'' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.endsWith(' 0'), `got: ${line}`);
  });

  it('exchange padded to contest.exchW (4) for CQ WW', () => {
    const line = buildQSOLine(makeQso({ exchS:'', exchR:'5' }), CQ_WW_CONTEST, 'S56OA', '15');
    // exchR '5' padEnd(4) = '5   '
    assert.ok(line.includes('5   '), `exchR not padded to 4: ${line}`);
  });

  it('exchange padded to contest.exchW (6) for IARU', () => {
    const line = buildQSOLine(makeQso({ exchS:'', exchR:'28' }), IARU_CONTEST, 'S56OA', '15');
    // exchR '28' padEnd(6) = '28    '
    assert.ok(line.includes('28    '), `exchR not padded to 6: ${line}`);
  });
});

describe('buildQSOLine — IARU-VHF locator exchange', () => {
  const IARU_VHF_CONTEST = { id:'IARU-VHF', exchW:6 };

  it('6-char locator fits exchW:6 exactly', () => {
    const line = buildQSOLine(makeQso({ exchR:'JN65AR' }), IARU_VHF_CONTEST, 'S56OA', 'JN76PB');
    assert.ok(line.includes('JN65AR'), `got: ${line}`);
  });

  it('4-char locator padded to 6', () => {
    const line = buildQSOLine(makeQso({ exchR:'JN65' }), IARU_VHF_CONTEST, 'S56OA', 'JN76PB');
    assert.ok(line.includes('JN65  '), `got: ${line}`);
  });

  it('sent locator (exchS) included in line', () => {
    const line = buildQSOLine(makeQso({ exchS:'JN76PB', exchR:'JN65AR' }), IARU_VHF_CONTEST, 'S56OA', '');
    assert.ok(line.includes('JN76PB'), `got: ${line}`);
  });

  it('empty exchR → padded empty field, no crash', () => {
    const line = buildQSOLine(makeQso({ exchR:'' }), IARU_VHF_CONTEST, 'S56OA', 'JN76PB');
    assert.ok(line.endsWith(' 0'), `got: ${line}`);
  });
});

describe('buildQSOLine — CQ WPX per-QSO serial', () => {
  const WPX_CONTEST = { id:'CQ-WPX-SSB', exchW:6 };

  it('per-QSO exchS serial used when set', () => {
    const line = buildQSOLine(makeQso({ exchS:'001', exchR:'042' }), WPX_CONTEST, 'S56OA', '');
    assert.ok(line.includes('001'), `got: ${line}`);
    assert.ok(line.includes('042'), `got: ${line}`);
  });

  it('serial pads to exchW:6', () => {
    const line = buildQSOLine(makeQso({ exchS:'7', exchR:'42' }), WPX_CONTEST, 'S56OA', '');
    assert.ok(line.includes('7     '), `exchS not padded to 6: ${line}`);
  });

  it('falls back to header default when exchS empty', () => {
    const line = buildQSOLine(makeQso({ exchS:'' }), WPX_CONTEST, 'S56OA', '001');
    assert.ok(line.includes('001'), `got: ${line}`);
  });
});

describe('buildQSOLine — RST defaults', () => {
  it('empty rstS → dfltRST(cabMode) applied', () => {
    const line = buildQSOLine(makeQso({ rstS:'', cabMode:'PH' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('59'), `got: ${line}`);
  });

  it('empty rstS for CW → 599 applied', () => {
    const line = buildQSOLine(makeQso({ rstS:'', cabMode:'CW' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('599'), `got: ${line}`);
  });

  it('explicit rstS overrides default', () => {
    const line = buildQSOLine(makeQso({ rstS:'58', cabMode:'PH' }), CQ_WW_CONTEST, 'S56OA', '15');
    assert.ok(line.includes('58'), `got: ${line}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  htmlEsc — XSS safety
// ═════════════════════════════════════════════════════════════════════════════

describe('htmlEsc', () => {
  it('ampersand escaped',        () => assert.equal(htmlEsc('A&B'),    'A&amp;B'));
  it('< escaped',                () => assert.equal(htmlEsc('<b>'),    '&lt;b&gt;'));
  it('> escaped',                () => assert.equal(htmlEsc('x>y'),    'x&gt;y'));
  it('" escaped',                () => assert.equal(htmlEsc('"hi"'),   '&quot;hi&quot;'));
  it('plain string unchanged',   () => assert.equal(htmlEsc('G3ABC'),  'G3ABC'));
  it('null → empty string',      () => assert.equal(htmlEsc(null),     ''));
  it('undefined → empty string', () => assert.equal(htmlEsc(undefined),''));
  it('number coerced',           () => assert.equal(htmlEsc(42),       '42'));
  it('XSS payload neutralized',  () => {
    const out = htmlEsc('<script>alert(1)</script>');
    assert.ok(!out.includes('<script>'));
    assert.ok(out.includes('&lt;script&gt;'));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  cabModeBadge — CSS class for Cabrillo mode
// ═════════════════════════════════════════════════════════════════════════════

describe('cabModeBadge', () => {
  it('"PH" → "badge-ssb"',  () => assert.equal(cabModeBadge('PH'),  'badge-ssb'));
  it('"CW" → "badge-cw"',   () => assert.equal(cabModeBadge('CW'),  'badge-cw'));
  it('"FM" → "badge-digi"', () => assert.equal(cabModeBadge('FM'),  'badge-digi'));
  it('"DG" → "badge-digi"', () => assert.equal(cabModeBadge('DG'),  'badge-digi'));
  it('"RY" → "badge-digi"', () => assert.equal(cabModeBadge('RY'),  'badge-digi'));
  it('"" → "badge-digi"',   () => assert.equal(cabModeBadge(''),    'badge-digi'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  modeBadge — CSS class for ADIF mode display
// ═════════════════════════════════════════════════════════════════════════════

describe('modeBadge', () => {
  it('SSB → badge-ssb', () => assert.equal(modeBadge('SSB'), 'badge-ssb'));
  it('USB → badge-ssb', () => assert.equal(modeBadge('USB'), 'badge-ssb'));
  it('LSB → badge-ssb', () => assert.equal(modeBadge('LSB'), 'badge-ssb'));
  it('AM  → badge-ssb', () => assert.equal(modeBadge('AM'),  'badge-ssb'));
  it('CW  → badge-cw',  () => assert.equal(modeBadge('CW'),  'badge-cw'));
  it('FM  → badge-fm',  () => assert.equal(modeBadge('FM'),  'badge-fm'));
  it('FT8 → badge-digi',() => assert.equal(modeBadge('FT8'), 'badge-digi'));
  it('RTTY→ badge-digi',() => assert.equal(modeBadge('RTTY'),'badge-digi'));
  it('"" → badge-digi', () => assert.equal(modeBadge(''),    'badge-digi'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  CONTESTS array — structure validation
// ═════════════════════════════════════════════════════════════════════════════

describe('CONTESTS — structure', () => {
  it('has exactly 9 entries', () => {
    assert.equal(_getContests().length, 9);
  });

  it('each entry has required fields', () => {
    for(const c of _getContests()){
      assert.ok(c.id,             `missing id in ${c.name}`);
      assert.ok(c.name,           `missing name in ${c.id}`);
      assert.ok(c.exchSentLbl,    `missing exchSentLbl in ${c.id}`);
      assert.ok(c.exchRcvdLbl,    `missing exchRcvdLbl in ${c.id}`);
      assert.ok(c.exchRcvdField,  `missing exchRcvdField in ${c.id}`);
      assert.ok(c.exchW > 0,      `exchW not positive in ${c.id}`);
    }
  });

  it('CQ-WW-SSB uses CQZONE field', () => {
    const c = _getContests().find(x => x.id==='CQ-WW-SSB');
    assert.equal(c.exchRcvdField, 'CQZONE');
  });

  it('CQ-WW-CW uses CQZONE field', () => {
    const c = _getContests().find(x => x.id==='CQ-WW-CW');
    assert.equal(c.exchRcvdField, 'CQZONE');
  });

  it('IARU-HF uses ITUZ field', () => {
    const c = _getContests().find(x => x.id==='IARU-HF');
    assert.equal(c.exchRcvdField, 'ITUZ');
  });

  it('ARRL-DX uses STATE field', () => {
    const c = _getContests().find(x => x.id==='ARRL-DX');
    assert.equal(c.exchRcvdField, 'STATE');
  });

  it('GENERIC uses SRX_STRING field', () => {
    const c = _getContests().find(x => x.id==='GENERIC');
    assert.equal(c.exchRcvdField, 'SRX_STRING');
  });

  it('CQ-WW-RTTY uses CQZONE field', () => {
    const c = _getContests().find(x => x.id==='CQ-WW-RTTY');
    assert.equal(c.exchRcvdField, 'CQZONE');
  });

  it('IARU-VHF uses GRIDSQUARE field', () => {
    const c = _getContests().find(x => x.id==='IARU-VHF');
    assert.equal(c.exchRcvdField, 'GRIDSQUARE');
  });

  it('CQ-WPX-SSB uses SRX_STRING field', () => {
    const c = _getContests().find(x => x.id==='CQ-WPX-SSB');
    assert.equal(c.exchRcvdField, 'SRX_STRING');
  });

  it('CQ-WPX-CW uses SRX_STRING field', () => {
    const c = _getContests().find(x => x.id==='CQ-WPX-CW');
    assert.equal(c.exchRcvdField, 'SRX_STRING');
  });

  it('each entry has sl and en labels', () => {
    for(const c of _getContests()){
      assert.ok(c.exchSentLbl.sl, `missing sl in exchSentLbl of ${c.id}`);
      assert.ok(c.exchSentLbl.en, `missing en in exchSentLbl of ${c.id}`);
      assert.ok(c.exchRcvdLbl.sl, `missing sl in exchRcvdLbl of ${c.id}`);
      assert.ok(c.exchRcvdLbl.en, `missing en in exchRcvdLbl of ${c.id}`);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  I18N — key completeness (SL ↔ EN parity)
// ═════════════════════════════════════════════════════════════════════════════

describe('I18N', () => {
  it('all SL keys present in EN', () => {
    const slKeys = _getLangKeys('sl');
    const enKeys = new Set(_getLangKeys('en'));
    const missing = slKeys.filter(k => !enKeys.has(k));
    assert.deepEqual(missing, [], `EN missing keys: ${missing.join(', ')}`);
  });

  it('all EN keys present in SL', () => {
    const enKeys = _getLangKeys('en');
    const slKeys = new Set(_getLangKeys('sl'));
    const missing = enKeys.filter(k => !slKeys.has(k));
    assert.deepEqual(missing, [], `SL missing keys: ${missing.join(', ')}`);
  });

  it('required UI keys exist in both languages', () => {
    const required = [
      'dropTitle','dropSub','dropBtn','dropNote',
      'statFiles','statBands','statDates','statMiss',
      'panelHdr','panelHint','hfContestLbl','hfCustomName',
      'btnAdd','btnReset','filterMiss','exportLbl',
      'btnCab','onlySel',
      'thNum','thDate','thTime','thCall','thBand','thMode',
      'thCabMode','thFreq','thRstS','thExchS','thRstR','thExchR','thSrc',
      'toastCab','toastNoQso','errNoCall','errAdif',
      'warnMissExch','editHint','errCall',
    ];
    for(const k of required){
      assert.ok(_getI18n('sl', k), `SL missing key: ${k}`);
      assert.ok(_getI18n('en', k), `EN missing key: ${k}`);
    }
  });

  it('SL and EN dropTitle values differ', () => {
    assert.notEqual(_getI18n('sl','dropTitle'), _getI18n('en','dropTitle'));
  });
});

describe('parseADIF — field length in bytes / CRLF inside values', () => {
  const tail = '<BAND:2>2m <MODE:3>SSB <QSO_DATE:8>20260101 <TIME_ON:4>1200 <GRIDSQUARE:6>JN76AB <EOR>';
  const rec  = (len, val, sep) => `x<EOH>\r\n<CALL:5>S50XX${sep}<NAME:${len}>${val}${sep}${tail}`;
  const bytes = s => Buffer.byteLength(s);
  const check = (txt, val) => {
    const q = parseADIF(txt, 'f')[0];
    assert.equal(q.band, '2m'); assert.equal(q.mode, 'SSB'); assert.equal(q.date, '20260101');
    assert.equal(q.fields.NAME, val);
  };
  for(const sep of ['', ' ', '\r\n']) {
    const s = JSON.stringify(sep);
    it(`UTF-8 value, byte length, separator ${s}`, () => check(rec(bytes('Žiga Čuk'), 'Žiga Čuk', sep), 'Žiga Čuk'));
    it(`UTF-8 value, character length, separator ${s}`, () => check(rec(8, 'Žiga Čuk', sep), 'Žiga Čuk'));
    it(`multi-line value, CRLF = 2, separator ${s}`, () => check(rec(9, 'Ena\r\nDva1', sep), 'Ena\r\nDva1'));
    it(`multi-line value, CRLF = 1, separator ${s}`, () => check(rec(8, 'Ena\r\nDva1', sep), 'Ena\r\nDva1'));
  }
  it('emoji, byte length', () => check(rec(bytes('Ana 📡'), 'Ana 📡', ''), 'Ana 📡'));
  it('Latin-1 file read as UTF-8 (U+FFFD)', () => check(rec(6, 'M\uFFFDller', ''), 'M\uFFFDller'));
  it('length beyond the end of data does not hang', () => assert.equal(parseADIF('<CALL:5>S50XX<NAME:999999>Žiga<EOR>', 'f').length <= 1, true));
});

// ═════════════════════════════════════════════════════════════════════════════
//  Cabrillo v3 frequency, IARU VHF exchange, whole path load → edit → export
// ═════════════════════════════════════════════════════════════════════════════

describe('cabFreq — kHz on HF, band designator from 50 MHz up', () => {
  for(const [mhz, want] of [['1.825','1825'],['14.21','14210'],['29.6','29600'],['50.15','50'],['70.2','70'],['144.3','144'],['145.5','144'],
    ['222.1','222'],['432.2','432'],['435','432'],['902.1','902'],['1296.2','1.2G'],['2320.1','2.3G'],['3400.1','3.4G'],['5760.1','5.7G'],
    ['10368.1','10G'],['24048.1','24G'],['47088.1','47G'],['76032.1','75G'],['122250.1','122G'],['134928.1','134G'],['241000.1','241G']])
    it(`${mhz} MHz → ${want}`, () => assert.equal(ctx.cabFreq({ freqKHz: freqToKHz({ fields:{ FREQ:mhz } }) }), want));
  for(const [band, want] of [['6m','50'],['2m','144'],['70cm','432'],['23cm','1.2G'],['13cm','2.3G'],['9cm','3.4G'],['6cm','5.7G'],['3cm','10G'],
    ['1.25cm','24G'],['6mm','47G'],['4mm','75G'],['2.5mm','122G'],['2mm','134G'],['1mm','241G'],['20m','14200']])
    it(`no FREQ, band ${band} → ${want}`, () => assert.equal(ctx.cabFreq({ band, freqKHz: freqToKHz({ fields:{}, band }) }), want));
  it('FREQ outside every band falls back to BAND', () => assert.equal(ctx.cabFreq({ band:'2m', freqKHz:116300 }), '144'));
});

describe('IARU-VHF — serial number and locator', () => {
  const R = f => extractExchR(f, 'IARU-VHF');
  const VHF = _getContests().find(c => c.id === 'IARU-VHF');
  const S = (fields, dflt = '') => ctx.sentExch({ exchS:'', fields }, VHF, dflt);
  it('SRX + GRIDSQUARE', () => assert.equal(R({ SRX:'7', GRIDSQUARE:'JN76ar' }), '007 JN76AR'));
  it('four-digit serial is kept', () => assert.equal(R({ SRX:'1234', GRIDSQUARE:'JN76AR' }), '1234 JN76AR'));
  it('both in SRX_STRING', () => assert.equal(R({ SRX_STRING:'012 jn76ar' }), '012 JN76AR'));
  it('8-character locator is cut to 6', () => assert.equal(R({ SRX:'1', GRIDSQUARE:'JN76AR55' }), '001 JN76AR'));
  it('serial 0 means not received', () => assert.equal(R({ SRX:'0', GRIDSQUARE:'JN76AR' }), 'JN76AR'));
  it('sent: STX + MY_GRIDSQUARE', () => assert.equal(S({ STX:'3', MY_GRIDSQUARE:'JN65ar' }), '003 JN65AR'));
  it('sent: locator from the header wins', () => assert.equal(S({ STX:'3', MY_GRIDSQUARE:'JN65AR' }, 'jn76pb'), '003 JN76PB'));
  it('complete only with both parts', () => {
    assert.equal(ctx.exchOk('007 JN76AR', 'IARU-VHF'), true);
    assert.equal(ctx.exchOk('JN76AR', 'IARU-VHF'), false);
    assert.equal(ctx.exchOk('007', 'IARU-VHF'), false);
    assert.equal(ctx.exchOk('14', 'CQ-WW-SSB'), true);
  });
  it('QSO line: RST, serial, locator on both sides', () => {
    const f = { STX:'3', MY_GRIDSQUARE:'JN65AR', SRX:'7', GRIDSQUARE:'JN76AR' };
    const line = buildQSOLine(makeQso({ freqKHz:144300, fields:f, exchR:R(f) }), VHF, 'S56OA', '');
    assert.match(line, /^QSO:   144 PH 2024-10-26 1200 S56OA +59  003 JN65AR +G3ABC +57  007 JN76AR +0$/);
  });
});

function openApp(contest = 'CQ-WW-SSB') {
  const els = {}, out = {};
  const mk = () => ({ style:{}, dataset:{}, value:'', textContent:'', innerHTML:'', checked:false, options:[1], add(){}, remove(){}, click(){},
    addEventListener(){}, classList:{ add(){}, remove(){}, toggle(){}, contains:()=>false } });
  const c = vm.createContext({ console, setTimeout:()=>0, clearTimeout(){}, Option: class{},
    URL:{ createObjectURL:()=>'', revokeObjectURL(){} }, Blob: class{ constructor(p){ out.text = p.join(''); } },
    localStorage:{ getItem:()=>null, setItem(){} },
    document:{ getElementById:id=>els[id]??=mk(), documentElement:{ dataset:{} }, querySelectorAll:()=>[], querySelector:()=>null, createElement:mk, addEventListener(){} } });
  vm.runInContext(jsSrc, c);
  const run = s => vm.runInContext(s, c);
  const el = id => (run(`document.getElementById('${id}')`), els[id]);
  el('hfContest').value = contest; el('hfCall').value = 'S56OA';
  const app = { run, el,
    load(txt, name = 'a.adi'){ c._txt = txt; run(`_sources.push({name:'${name}',color:'x'});_all.push(...parseADIF(_txt,'${name}'));finishLoad()`); },
    contest(id){ el('hfContest').value = id; run('onContestChange()'); },
    edit(call, field, v, commit = true){
      c._td = { ...mk(), _i:null, appendChild(x){ this._i = x; }, querySelector(){ return this._i; } };
      run(`(()=>{ const q=_all.find(q=>q.call==='${call}'); const mk=document.createElement; document.createElement=()=>({focus(){},select(){},addEventListener(){}}); startEdit(_td,q._idx,'${field}'); document.createElement=mk; })()`);
      if(v !== undefined) c._td._i.value = v;
      if(commit) run('commitEdit()');
    },
    q: call => run(`_all.find(q=>q.call==='${call}')`),
    text(){ run('exportCAB()'); return out.text; },
    lines(){ run('exportCAB()'); return out.text.split('\n').filter(l => l.startsWith('QSO:')); } };
  return app;
}
const rec = (call, time, extra = {}) => adif({ CALL:call, BAND:'20m', MODE:'SSB', QSO_DATE:'20241026', TIME_ON:time, ...extra }, false);

describe('manual exchanges are not lost', () => {
  const start = c => { const A = openApp(c); A.load(rec('DL1ABC','1200',{ CQZONE:'14' }) + rec('OE5XYZ','1201',{ CQZONE:'15' })); return A; };
  it('after adding another file', () => {
    const A = start(); A.edit('DL1ABC','exchR','33'); A.edit('DL1ABC','exchS','16'); A.edit('OE5XYZ','call','OE5XYY');
    A.load(rec('9A1AA','1202',{ CQZONE:'15' }), 'b.adi');
    assert.equal(A.q('DL1ABC').exchR, '33'); assert.equal(A.q('DL1ABC').exchS, '16');
    assert.equal(A.q('9A1AA').exchR, '15'); assert.ok(A.q('OE5XYY'));
  });
  it('deselected QSO stays deselected after a call edit and another file', () => {
    const A = start(); A.run(`_desel.add(_all[1]._key)`); A.edit('OE5XYZ','call','OE5XYY'); A.load(rec('9A1AA','1202'), 'b.adi');
    assert.deepEqual(A.lines().map(l => l.match(/S56OA +59 +(\S+)/)[1]), ['DL1ABC','9A1AA']);
  });
  it('after switching between contests with the same exchange', () => {
    const A = start(); A.edit('DL1ABC','exchR','33'); A.contest('CQ-WW-CW'); assert.equal(A.q('DL1ABC').exchR, '33');
  });
  it('a zone does not leak into another exchange and returns afterwards', () => {
    const A = start(); A.edit('DL1ABC','exchR','33'); A.contest('ARRL-DX');
    assert.equal(A.q('DL1ABC').exchR, ''); A.contest('CQ-WW-SSB'); assert.equal(A.q('DL1ABC').exchR, '33');
  });
  it('a deliberately cleared exchange stays cleared', () => {
    const A = start(); A.edit('DL1ABC','exchR',''); A.load(rec('9A1AA','1202'), 'b.adi'); assert.equal(A.q('DL1ABC').exchR, '');
  });
  it('a cell still open when another file arrives is saved', () => {
    const A = start(); A.edit('DL1ABC','exchR','33',false); A.load(rec('9A1AA','1202'), 'b.adi'); assert.equal(A.q('DL1ABC').exchR, '33');
  });
  it('opening a cell without a change does not freeze the header default', () => {
    const A = start(); A.el('hfExchSent').value = '15'; A.edit('DL1ABC','exchS'); assert.equal(A.q('DL1ABC').exchS, '');
  });
});

describe('export order', () => {
  const calls = A => A.lines().map(l => l.match(/S56OA +59 +(\S+)/)[1]);
  it('newest-first log and a second file are exported chronologically', () => {
    const A = openApp(); A.load(rec('C3','1300') + rec('A1','0905')); A.load(rec('B2','1000') + rec('D4','0001',{ QSO_DATE:'20241027' }), 'b.adi');
    assert.deepEqual(calls(A), ['A1','B2','C3','D4']);
  });
  it('table sorting does not change it', () => {
    const A = openApp(); A.load(rec('A1','1300') + rec('B2','0905')); A.run('setSort(3)'); A.el('onlySelected').checked = true;
    assert.deepEqual(calls(A), ['B2','A1']);
  });
  it('seconds decide within a minute, equal times keep the log order', () => {
    const A = openApp(); A.load(rec('B2','120040') + rec('A1','120010') + rec('Z9','1300') + rec('C3','1300'));
    assert.deepEqual(calls(A), ['A1','B2','Z9','C3']);
  });
  it('table sorted by date also follows time', () => {
    const A = openApp(); A.load(rec('B2','1300') + rec('A1','0905'));
    assert.equal(A.run('_filtered.map(q=>q.call).join()'), 'A1,B2');
  });
});

describe('IARU-VHF export from an ADIF log', () => {
  const vhf = (x = {}) => ({ BAND:'70cm', FREQ:'432.2', STX:'1', SRX:'12', GRIDSQUARE:'JN58AA', MY_GRIDSQUARE:'JN65AR', ...x });
  it('complete line', () => {
    const A = openApp('IARU-VHF'); A.load(rec('DL1ABC','1200',vhf()));
    assert.equal(A.lines()[0].replace(/ +/g,' '), 'QSO: 432 PH 2024-10-26 1200 S56OA 59 001 JN65AR DL1ABC 59 012 JN58AA 0');
    assert.match(A.el('toast').textContent, /izvožen/);
  });
  for(const [what, x] of [['received serial',{ SRX:'' }],['sent serial',{ STX:'' }],['locator',{ GRIDSQUARE:'' }]])
    it(`missing ${what} → warning`, () => {
      const A = openApp('IARU-VHF'); A.load(rec('DL1ABC','1200',vhf(x))); A.lines();
      assert.match(A.el('toast').textContent, /nepopolna izmenjava pri 1 QSO/);
    });
  it('correction is stored in upper case', () => {
    const A = openApp('IARU-VHF'); A.load(rec('DL1ABC','1200',vhf({ SRX:'' }))); A.edit('DL1ABC','exchR','012 jn58ab');
    assert.equal(A.q('DL1ABC').exchR, '012 JN58AB');
  });
});

describe('CQ WW zone — received exchange before data from a country file', () => {
  for(const id of ['CQ-WW-SSB','CQ-WW-CW','CQ-WW-RTTY']){
    it(`${id}: SRX_STRING wins over CQZ and CQZONE`, () => assert.equal(extractExchR({ SRX_STRING:'33', CQZ:'14', CQZONE:'14' }, id), '33'));
    it(`${id}: SRX wins over CQZ`, () => assert.equal(extractExchR({ SRX:'5', CQZ:'4' }, id), '5'));
  }
  const Z = f => extractExchR(f, 'CQ-WW-RTTY');
  it('only CQZ (standard ADIF field) → used', () => assert.equal(Z({ CQZ:'15' }), '15'));
  it('RTTY zone + state is kept whole', () => assert.equal(Z({ SRX_STRING:'05 MA', CQZ:'4' }), '05 MA'));
  it('leading RST is dropped', () => { assert.equal(Z({ SRX_STRING:'599 14' }), '14'); assert.equal(Z({ SRX_STRING:'59 14' }), '14'); });
  it('zone 14 followed by a number is not taken for an RST', () => assert.equal(Z({ SRX_STRING:'14 25' }), '14 25'));
  it('serial number in SRX is not a zone → CQZ', () => { assert.equal(Z({ SRX:'123', CQZ:'15' }), '15'); assert.equal(Z({ SRX:'41', CQZ:'15' }), '15'); });
  it('limits 1 and 40', () => { assert.equal(Z({ SRX:'1', CQZ:'15' }), '1'); assert.equal(Z({ SRX:'40', CQZ:'15' }), '40'); assert.equal(Z({ SRX:'0', CQZ:'15' }), '15'); });
  it('nothing usable → the received text stays visible', () => assert.equal(Z({ SRX_STRING:'ABC' }), 'ABC'));
});

describe('Cabrillo header — values allowed by the v3 specification', () => {
  const opts = id => [...src.match(new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</select>`))[1].matchAll(/value="([^"]*)"/g)].map(m => m[1]);
  it('CATEGORY-BAND offers every single band', () =>
    assert.deepEqual(opts('hfCatBand'), ['ALL','160M','80M','40M','20M','15M','10M','6M','4M','2M','222','432','902','1.2G','2.3G','3.4G',
      '5.7G','10G','24G','47G','75G','122G','134G','241G','Light']));
  it('CATEGORY-MODE offers exactly the allowed values', () => {
    assert.deepEqual(opts('hfCatMode').sort(), ['CW','DIGI','FM','MIXED','RTTY','SSB']);
  });
  it('chosen values reach the file', () => {
    const A = openApp(); A.load(rec('DL1ABC','1200')); A.el('hfCatBand').value = '10G'; A.el('hfCatMode').value = 'DIGI';
    const txt = A.text(); assert.match(txt, /^CATEGORY-BAND: 10G$/m); assert.match(txt, /^CATEGORY-MODE: DIGI$/m);
  });
});

describe('IARU HF and ARRL DX — received exchange before callbook data', () => {
  const H = f => extractExchR(f, 'IARU-HF'), A = f => extractExchR(f, 'ARRL-DX');
  it('IARU HF: received zone wins over ITUZ', () => { assert.equal(H({ SRX:'29', ITUZ:'28' }), '29'); assert.equal(H({ SRX_STRING:'8', ITUZ:'6' }), '8'); });
  it('IARU HF: HQ, officials and regions', () => { for(const x of ['DARC','AC','R1','ZRS']) assert.equal(H({ SRX_STRING:x, ITUZ:'28' }), x); });
  it('IARU HF: leading RST is dropped', () => { assert.equal(H({ SRX_STRING:'599 28' }), '28'); assert.equal(H({ SRX_STRING:'5NN DARC' }), 'DARC'); });
  it('IARU HF: zone 59 alone is a zone', () => assert.equal(H({ SRX_STRING:'59', ITUZ:'28' }), '59'));
  it('IARU HF: limits 1 and 90, a serial falls through to ITUZ', () => {
    assert.equal(H({ SRX:'90', ITUZ:'28' }), '90');
    for(const x of ['0','91','123']) assert.equal(H({ SRX:x, ITUZ:'28' }), '28');
  });
  it('ARRL DX: RST before the state is dropped', () => assert.equal(A({ SRX_STRING:'599 MA', STATE:'CT' }), 'MA'));
  it('ARRL DX: serial in SRX does not replace STATE', () => assert.equal(A({ SRX:'123', STATE:'CT' }), 'CT'));
  it('ARRL DX: W/VE side receives power', () => { assert.equal(A({ SRX_STRING:'100' }), '100'); assert.equal(A({ SRX_STRING:'KW' }), 'KW'); });
  it('SRX_STRING without a usable value, SRX with it', () => assert.equal(H({ SRX_STRING:'123', SRX:'28', ITUZ:'6' }), '28'));
});
