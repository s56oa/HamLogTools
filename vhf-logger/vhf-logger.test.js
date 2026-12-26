'use strict';
/**
 * vhf-logger.test.js
 *
 * Unit tests for VHF Logger.
 * Run: node --test --test-reporter=spec vhf-logger.test.js
 */

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs   = require('fs');
const path = require('path');
const vm   = require('node:vm');

// ─── Extract JS from <script>…</script> ──────────────────────────────────────
const src = fs.readFileSync(path.join(__dirname, 'vhf-logger.html'), 'utf-8');
const jsMatch = src.match(/<script>([\s\S]*?)<\/script>/);
if(!jsMatch) throw new Error('No <script> block found in vhf-logger.html');
const jsSrc = jsMatch[1];

// ─── DOM mock ────────────────────────────────────────────────────────────────
const mockEl = new Proxy({}, {
  get(t, k) {
    if(k === 'style')    return { display: '' };
    if(k === 'classList') return { add:()=>{}, remove:()=>{}, contains:()=>false, toggle:()=>{} };
    if(typeof k === 'symbol') return undefined;
    const scalars = ['textContent','innerHTML','disabled','className','placeholder','value'];
    if(scalars.includes(k)) return '';
    if(k === 'querySelectorAll' || k === 'querySelector') return ()=>[];
    if(k === 'addEventListener') return ()=>{};
    return () => mockEl;
  },
  set() { return true; },
});

const ctx = vm.createContext({
  console: { log:()=>{}, error:()=>{}, warn:()=>{} },
  require, fs, path,
  process: { argv:[], exit:()=>{}, env:{} },
  Buffer, Date, JSON, Math, String, Number, RegExp, Set, Map, Array, Object,
  parseInt, parseFloat, isNaN, isFinite,
  TextEncoder, TextDecoder, Uint8Array, DataView, ArrayBuffer,
  clearTimeout, setTimeout: ()=>0,
  fetch: async ()=>({ ok:false }),
  URL: { createObjectURL:()=>'', revokeObjectURL:()=>{} },
  Blob: class Blob{ constructor(parts){ this._parts=parts; } },
  localStorage: { getItem:()=>null, setItem:()=>{} },
  confirm: ()=>true,
  document: {
    getElementById:     ()=> mockEl,
    documentElement:    { getAttribute:()=>'', setAttribute:()=>{} },
    querySelectorAll:   ()=> [],
    querySelector:      ()=> mockEl,
    createElement:      ()=> mockEl,
    addEventListener:   ()=>{},
  },
});

vm.runInContext(jsSrc, ctx);

// ─── Inject test helpers ──────────────────────────────────────────────────────
vm.runInContext(`
  function _setCurrentForTest(s){ _current = s; }
  function _getCurrentForTest(){ return _current; }
  function _getEditingExistingForTest(){ return _editingExisting; }
  function _getI18nValueForTest(lang, key){ return (S[lang]||{})[key]; }
  function _getManualTimeForTest(){ return _manualTime; }
  function _setManualTimeForTest(v){ _manualTime = v; }
  function _getBandColorsForTest(){ return BAND_COLORS; }
  globalThis._S = S;
`, ctx);

const {
  baseCall, levenshtein, normBand,
  locToLatLon, haversine, calcBearing,
  buildEdi, applyBaseline, lookupCall,
  isDupe, recalcDupes, cmpQsoNrS,
  parseEdiForImport, makeZip, validateBackup,
  computeLogStats, exportSlug, computeXFlags, toAscii,
  _setCurrentForTest, _getCurrentForTest,
  _getEditingExistingForTest, _getI18nValueForTest,
  _getManualTimeForTest, _setManualTimeForTest,
  _getBandColorsForTest,
} = ctx;
const S = ctx._S;

// ═════════════════════════════════════════════════════════════════════════════
//  baseCall
// ═════════════════════════════════════════════════════════════════════════════

describe('baseCall', () => {
  it('plain call unchanged',            () => assert.equal(baseCall('S56OA'),     'S56OA'));
  it('strips /P',                       () => assert.equal(baseCall('S56OA/P'),   'S56OA'));
  it('strips /M',                       () => assert.equal(baseCall('S56OA/M'),   'S56OA'));
  it('strips /MM',                      () => assert.equal(baseCall('S56OA/MM'),  'S56OA'));
  it('strips /AM',                      () => assert.equal(baseCall('DK3AB/AM'),  'DK3AB'));
  it('strips /QRP',                     () => assert.equal(baseCall('S59DGO/QRP'),'S59DGO'));
  it('strips /1',                       () => assert.equal(baseCall('S59DGO/1'),  'S59DGO'));
  it('keeps DXCC prefix (OE/S56OA)',    () => assert.equal(baseCall('OE/S56OA'), 'OE/S56OA'));
  it('keeps DXCC prefix (F/ON4AAA)',    () => assert.equal(baseCall('F/ON4AAA'), 'F/ON4AAA'));
  it('uppercases result',               () => assert.equal(baseCall('s56oa/p'),   'S56OA'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  normBand
// ═════════════════════════════════════════════════════════════════════════════

describe('normBand', () => {
  it('144 MHz → 2m',       () => assert.equal(normBand('144 MHz'),  '2m'));
  it('432 MHz → 70cm',     () => assert.equal(normBand('432 MHz'),  '70cm'));
  it('1296 MHz → 23cm',    () => assert.equal(normBand('1296 MHz'), '23cm'));
  it('1,3 GHz → 23cm',     () => assert.equal(normBand('1,3 GHz'), '23cm'));
  it('50 MHz → 6m',        () => assert.equal(normBand('50 MHz'),   '6m'));
  it('70 MHz → 4m',        () => assert.equal(normBand('70 MHz'),   '4m'));
  it('2320 MHz → 13cm',    () => assert.equal(normBand('2320 MHz'), '13cm'));
  it('2,3 GHz → 13cm',     () => assert.equal(normBand('2,3 GHz'), '13cm'));
  it('3,4 GHz → 9cm',      () => assert.equal(normBand('3,4 GHz'), '9cm'));
  it('5,7 GHz → 6cm',      () => assert.equal(normBand('5,7 GHz'), '6cm'));
  it('10368 MHz → 3cm',    () => assert.equal(normBand('10368 MHz'),'3cm'));
  it('10 GHz → 3cm',       () => assert.equal(normBand('10 GHz'),  '3cm'));
  it('24 GHz → 1.25cm',    () => assert.equal(normBand('24 GHz'),  '1.25cm'));
  it('47 GHz → 6mm',       () => assert.equal(normBand('47 GHz'),  '6mm'));
  it('47000 (legacy) → 6mm',() => assert.equal(normBand('47000'),  '6mm'));
  it('147000 not matched as 6mm (anchored)', () => assert.notEqual(normBand('147000'), '6mm'));
  it('76 GHz → 4mm',       () => assert.equal(normBand('76 GHz'),  '4mm'));
  it('122 GHz → 2.5mm',    () => assert.equal(normBand('122 GHz'), '2.5mm'));
  it('134 GHz → 2mm',      () => assert.equal(normBand('134 GHz'), '2mm'));
  it('248 GHz → 1mm',      () => assert.equal(normBand('248 GHz'), '1mm'));
  it('bare "2m" → 2m',     () => assert.equal(normBand('2m'),      '2m'));
  it('unknown passthrough', () => assert.equal(normBand('999 MHz'),'999 MHz'));
  it('empty → empty',      () => assert.equal(normBand(''),        ''));
});

// ═════════════════════════════════════════════════════════════════════════════
//  locToLatLon
// ═════════════════════════════════════════════════════════════════════════════

describe('locToLatLon', () => {
  it('JN65VP → valid lat/lon', () => {
    const p = locToLatLon('JN65VP');
    assert.ok(p !== null, 'expected non-null');
    assert.ok(p.lat > 45 && p.lat < 47, `lat ${p.lat} not in expected range`);
    assert.ok(p.lon > 13 && p.lon < 15, `lon ${p.lon} not in expected range`);
  });
  it('case-insensitive', () => {
    const a = locToLatLon('JN65vp');
    const b = locToLatLon('JN65VP');
    assert.ok(a !== null);
    assert.ok(Math.abs(a.lat - b.lat) < 0.001);
    assert.ok(Math.abs(a.lon - b.lon) < 0.001);
  });
  it('null on too-short locator',  () => assert.equal(locToLatLon('JN65'), null));
  it('null on invalid characters', () => assert.equal(locToLatLon('XX99XX'), null));
  it('null on empty string',       () => assert.equal(locToLatLon(''), null));
  it('null on null input',         () => assert.equal(locToLatLon(null), null));
  it('IO91wm → western Europe',    () => {
    const p = locToLatLon('IO91wm');
    assert.ok(p !== null);
    assert.ok(p.lat > 50 && p.lat < 53);
    assert.ok(p.lon > -2 && p.lon < 1);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  haversine
// ═════════════════════════════════════════════════════════════════════════════

describe('haversine', () => {
  // JN65VP (S56OA area, Slovenia) to JN58UD (Vienna area) ≈ 320 km
  it('JN65VP→JN58UD ≈ 320 km (±30)', () => {
    const a = locToLatLon('JN65VP');
    const b = locToLatLon('JN58UD');
    const d = haversine(a.lat, a.lon, b.lat, b.lon);
    assert.ok(d > 290 && d < 350, `distance ${d} km not in expected range`);
  });
  it('same point → 0 km', () => {
    assert.equal(haversine(46, 14, 46, 14), 0);
  });
  it('one degree of latitude = 111.2 km (IARU R1)', () => {
    assert.ok(Math.abs(haversine(45, 14, 46, 14) - 111.2) < 1e-9);
  });
  it('symmetric', () => {
    const a = locToLatLon('JN65VP');
    const b = locToLatLon('IO91wm');
    assert.equal(haversine(a.lat,a.lon,b.lat,b.lon), haversine(b.lat,b.lon,a.lat,a.lon));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  calcBearing
// ═════════════════════════════════════════════════════════════════════════════

describe('calcBearing', () => {
  it('returns value 0–359', () => {
    const a = locToLatLon('JN65VP');
    const b = locToLatLon('IO91wm');
    const brg = calcBearing(a.lat, a.lon, b.lat, b.lon);
    assert.ok(brg >= 0 && brg <= 359, `bearing ${brg} out of range`);
  });
  it('west of origin → roughly 270°', () => {
    const brg = calcBearing(46, 14, 46, 0); // same latitude, west
    assert.ok(brg > 250 && brg < 290, `expected ~270°, got ${brg}°`);
  });
  it('east of origin → roughly 90°', () => {
    const brg = calcBearing(46, 14, 46, 28); // same latitude, east
    assert.ok(brg > 70 && brg < 110, `expected ~90°, got ${brg}°`);
  });
  it('due north → roughly 0°', () => {
    const brg = calcBearing(46, 14, 56, 14); // due north
    assert.ok(brg < 5 || brg > 355, `expected ~0°, got ${brg}°`);
  });
  it('returns integer', () => {
    const a = locToLatLon('JN65VP');
    const b = locToLatLon('JN87OX');
    const brg = calcBearing(a.lat, a.lon, b.lat, b.lon);
    assert.equal(brg, Math.round(brg));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  levenshtein
// ═════════════════════════════════════════════════════════════════════════════

describe('levenshtein', () => {
  it('identical → 0',              () => assert.equal(levenshtein('S59DGO','S59DGO',2), 0));
  it('single substitution → 1',   () => assert.equal(levenshtein('S59DGO','S59DG0',2), 1));
  it('single insertion → 1',      () => assert.equal(levenshtein('S59DG','S59DGO',2),  1));
  it('single deletion → 1',       () => assert.equal(levenshtein('S59DGOX','S59DGO',2),1));
  it('two substitutions → 2',     () => assert.equal(levenshtein('S59DGO','S49DG1',2), 2));
  it('>maxDist → returns >maxDist',() => assert.ok(levenshtein('S59DGO','S56XYZ',2) > 2));
  it('length diff > maxDist',     () => assert.ok(levenshtein('AB','ABCDEF',2) > 2));
});

// ═════════════════════════════════════════════════════════════════════════════
//  isDupe (BUG-02: baseCall normalization + UX-STATE-03: excludeId)
// ═════════════════════════════════════════════════════════════════════════════

describe('isDupe', () => {
  const band = '2m';

  before(() => {
    _setCurrentForTest({
      activeBand: band,
      myLoc: 'JN65VP',
      qsos: [
        { _id:'q1', band:'2m',  call:'S56OA',   dupe:false },
        { _id:'q2', band:'2m',  call:'S59DGO/P', dupe:false },
        { _id:'q3', band:'70cm',call:'S56OA',   dupe:false },
      ],
    });
  });

  it('detects exact call dupe on same band', () =>
    assert.equal(isDupe('S56OA', '2m'), true));

  it('no dupe on different band', () =>
    assert.equal(isDupe('S56OA', '6m'), false));

  it('detects /P portable as dupe of base call (BUG-02)', () =>
    assert.equal(isDupe('S59DGO', '2m'), true));

  it('detects base call as dupe of /P entry (BUG-02)', () =>
    assert.equal(isDupe('S59DGO/P', '2m'), true));

  it('different band — S56OA is only on 70cm separately, not dupe on 6m', () =>
    assert.equal(isDupe('S56OA', '6m'), false));

  it('excludeId skips the QSO being edited (UX-STATE-03)', () =>
    assert.equal(isDupe('S56OA', '2m', 'q1'), false));

  it('excludeId only skips the matching id', () =>
    assert.equal(isDupe('S56OA', '70cm', 'q1'), true)); // q3 is still there
});

// ═════════════════════════════════════════════════════════════════════════════
//  recalcDupes (BUG-03)
// ═════════════════════════════════════════════════════════════════════════════

describe('recalcDupes', () => {
  it('marks second occurrence of same base call as dupe', () => {
    _setCurrentForTest({
      activeBand: '2m', myLoc: 'JN65VP',
      qsos: [
        { _id:'a', band:'2m', call:'S56OA',   dupe:false },
        { _id:'b', band:'2m', call:'S56OA',   dupe:false },
        { _id:'c', band:'2m', call:'S59DGO',  dupe:false },
      ],
    });
    recalcDupes();
    const q = _getCurrentForTest().qsos;
    assert.equal(q[0].dupe, false, 'first occurrence clean');
    assert.equal(q[1].dupe, true,  'second occurrence dupe');
    assert.equal(q[2].dupe, false, 'different call clean');
  });

  it('/P portable treated as same as base call (BUG-02)', () => {
    _setCurrentForTest({
      activeBand: '2m', myLoc: 'JN65VP',
      qsos: [
        { _id:'a', band:'2m', call:'S59DGO',  dupe:false },
        { _id:'b', band:'2m', call:'S59DGO/P', dupe:false },
      ],
    });
    recalcDupes();
    const q = _getCurrentForTest().qsos;
    assert.equal(q[0].dupe, false);
    assert.equal(q[1].dupe, true);
  });

  it('dupes are per-band — same call on different bands is clean', () => {
    _setCurrentForTest({
      activeBand: '2m', myLoc: 'JN65VP',
      qsos: [
        { _id:'a', band:'2m',   call:'S56OA', dupe:false },
        { _id:'b', band:'70cm', call:'S56OA', dupe:true  }, // previously marked
      ],
    });
    recalcDupes();
    const q = _getCurrentForTest().qsos;
    assert.equal(q[0].dupe, false);
    assert.equal(q[1].dupe, false, 'different band resets dupe flag');
  });

  it('already-clean list stays clean', () => {
    _setCurrentForTest({
      activeBand: '2m', myLoc: 'JN65VP',
      qsos: [
        { _id:'a', band:'2m', call:'S56OA',  dupe:false },
        { _id:'b', band:'2m', call:'S59DGO', dupe:false },
      ],
    });
    recalcDupes();
    const q = _getCurrentForTest().qsos;
    assert.equal(q[0].dupe, false);
    assert.equal(q[1].dupe, false);
  });

  it('lower nrS is original after sort-by-nrS (importEdi contract)', () => {
    _setCurrentForTest({
      activeBand: '2m', myLoc: 'JN65VP',
      qsos: [
        { _id:'b', band:'2m', nrS:5, call:'S59DGO', dupe:false },
        { _id:'a', band:'2m', nrS:1, call:'S59DGO', dupe:false },
      ],
    });
    _getCurrentForTest().qsos.sort(cmpQsoNrS);
    recalcDupes();
    const q = _getCurrentForTest().qsos;
    assert.equal(q[0].nrS, 1,     'nrS=1 must be first after sort');
    assert.equal(q[0].dupe, false, 'nrS=1 is original');
    assert.equal(q[1].nrS, 5,     'nrS=5 must be second after sort');
    assert.equal(q[1].dupe, true,  'nrS=5 is dupe');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  buildEdi
// ═════════════════════════════════════════════════════════════════════════════

describe('buildEdi', () => {
  const session = {
    id: 'test1',
    myCall: 'S56OA',
    myLoc: 'JN65VP',
    contest: 'IARU R1 VHF Contest',
    operator: 'S56OA',
    club: 'S59DGO',
    sect: 'MO', qthName: 'Krvavec', rCall: 'S56OA', rName: 'Test User', rCity: 'Ljubljana', rCoun: 'SI', rEmail: '',
    bands: [{ band:'2m', freq:'144.300', power:100, antenna:'9el Yagi', txEq:'SSPA 300W', rxEq:'LNA', antH:'5', antHASL:'1200' }],
    qsos: [
      { _id:'q1', band:'2m', mode:'SSB', call:'S59DGO', wwl:'JN65vp',
        rstS:'59', rstR:'59', nrS:1, nrR:1, utcDate:'20260510', utcTime:'1030', qrb:50, brg:45, dupe:false, xFlags:[] },
      { _id:'q2', band:'2m', mode:'CW',  call:'OE5VRL/P', wwl:'JN78dg',
        rstS:'599', rstR:'599', nrS:2, nrR:7, utcDate:'20260510', utcTime:'1045', qrb:180, brg:340, dupe:false, xFlags:[] },
      { _id:'q3', band:'2m', mode:'SSB', call:'S59DGO', wwl:'JN65vp',
        rstS:'59', rstR:'59', nrS:3, nrR:2, utcDate:'20260510', utcTime:'1100', qrb:50, brg:45, dupe:true,  xFlags:[] },
    ],
  };

  it('returns null for band with no QSOs', () =>
    assert.equal(buildEdi(session, '70cm'), null));

  it('contains REG1TEST;1 header', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('[REG1TEST;1]'), 'missing [REG1TEST;1]');
  });

  it('contains QSORecords section with correct count', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('[QSORecords;3]'), 'missing [QSORecords;3]');
  });

  it('encodes SSB as mode 1', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('S59DGO;1;59;'), 'SSB→1 encoding failed');
  });

  it('encodes CW as mode 2', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('OE5VRL/P;2;599;'), 'CW→2 encoding failed');
  });

  it('locator is uppercased in output', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes(';JN65VP;'), 'locator not uppercased');
  });

  it('serial numbers are zero-padded to 3 digits', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes(';001;'), 'nrS 001 not found');
    assert.ok(out.includes(';007;'), 'nrR 007 not found');
  });

  it('uses YYMMDD date format in QSO record', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('260510;'), 'YYMMDD date not found');
  });

  it('contains my call and locator', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PCall=S56OA'));
    assert.ok(out.includes('PWWLo=JN65VP'));
  });

  it('QSOs sorted by nrS (storage order irrelevant)', () => {
    const sessionRev = {
      ...session,
      qsos: [...session.qsos].reverse(),
    };
    const out = buildEdi(sessionRev, '2m');
    const i1 = out.indexOf('S59DGO');
    const i2 = out.indexOf('OE5VRL');
    assert.ok(i1 < i2, 'QSOs not sorted by nrS');
  });

  it('QSOs sorted by nrS even when time is out of order (import scenario)', () => {
    const s = { ...session, qsos: [
      { _id:'q1', band:'2m', mode:'SSB', call:'S59DGO', wwl:'JN65vp',
        rstS:'59', rstR:'59', nrS:1, nrR:1, utcDate:'20260510', utcTime:'1030', qrb:50, brg:45, dupe:false, xFlags:[] },
      { _id:'q2', band:'2m', mode:'CW',  call:'OE5VRL', wwl:'JN78dk',
        rstS:'599', rstR:'599', nrS:2, nrR:7, utcDate:'20260510', utcTime:'1045', qrb:180, brg:340, dupe:false, xFlags:[] },
      { _id:'q3', band:'2m', mode:'SSB', call:'DL3XYZ', wwl:'JO42ab',
        rstS:'59', rstR:'59', nrS:3, nrR:4, utcDate:'20260510', utcTime:'1020', qrb:300, brg:0, dupe:false, xFlags:[] },
    ]};
    const out = buildEdi(s, '2m');
    // Search within QSO records section only (calls may also appear in CODXC= header)
    const qsoSection = out.slice(out.indexOf('[QSORecords'));
    const iS59 = qsoSection.indexOf('S59DGO');
    const iOE5 = qsoSection.indexOf('OE5VRL');
    const iDL3 = qsoSection.indexOf('DL3XYZ');
    assert.ok(iS59 < iOE5, 'nrS=1 (S59DGO) must precede nrS=2 (OE5VRL)');
    assert.ok(iOE5 < iDL3, 'nrS=2 (OE5VRL) must precede nrS=3 (DL3XYZ) despite earlier timestamp');
  });

  it('TDate uses min/max date across all QSOs regardless of nrS order', () => {
    const s = { ...session, qsos: [
      { _id:'q1', band:'2m', mode:'SSB', call:'S59DGO', wwl:'JN65vp',
        rstS:'59', rstR:'59', nrS:1, nrR:1, utcDate:'20260510', utcTime:'1030', qrb:50, brg:45, dupe:false, xFlags:[] },
      { _id:'q2', band:'2m', mode:'SSB', call:'OE5VRL', wwl:'JN78dk',
        rstS:'59', rstR:'59', nrS:2, nrR:2, utcDate:'20260512', utcTime:'0900', qrb:180, brg:340, dupe:false, xFlags:[] },
      { _id:'q3', band:'2m', mode:'SSB', call:'DL3XYZ', wwl:'JO42ab',
        rstS:'59', rstR:'59', nrS:3, nrR:3, utcDate:'20260511', utcTime:'1400', qrb:300, brg:0, dupe:false, xFlags:[] },
    ]};
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('TDate=20260510;20260512'), `TDate should span 10–12; got: ${out.match(/TDate=.*/)?.[0]}`);
  });

  it('uses CRLF line endings', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('\r\n'), 'missing CRLF');
  });

  it('power and antenna in header (SPowe/SAnte)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('SPowe=100'), `SPowe not found; got: ${out.match(/SPowe=.*/)?.[0]}`);
    assert.ok(out.includes('SAnte=9el Yagi'), `SAnte not found; got: ${out.match(/SAnte=.*/)?.[0]}`);
  });

  it('TDate uses YYYYMMDD;YYYYMMDD (start;end) format', () => {
    const out = buildEdi(session, '2m');
    // All QSOs are on 20260510 so start and end are the same date
    assert.ok(out.includes('TDate=20260510;20260510'), `TDate start;end not found; got: ${out.match(/TDate=.*/)?.[0]}`);
  });

  it('TDate end date is last QSO date when spanning multiple days', () => {
    const s2 = { ...session, qsos: [
      ...session.qsos,
      { _id:'q4', band:'2m', mode:'SSB', call:'HA6XY', wwl:'JN97nh',
        rstS:'59', rstR:'59', nrS:4, nrR:5, utcDate:'20260511', utcTime:'0800', qrb:400, brg:120, dupe:false, xFlags:[] },
    ]};
    const out = buildEdi(s2, '2m');
    assert.ok(out.includes('TDate=20260510;20260511'), `TDate end date not updated; got: ${out.match(/TDate=.*/)?.[0]}`);
  });

  it('TTime is not present (non-standard field removed)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(!out.includes('TTime='), 'TTime must not appear in output');
  });

  it('PWWLr is not present (non-standard field removed)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(!out.includes('PWWLr='), 'PWWLr must not appear in output');
  });

  it('PSect populated from session.sect', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PSect=MO'), `PSect not found; got: ${out.match(/PSect=.*/)?.[0]}`);
  });

  it('STXEq and SRXEq (rxEq) populated from band config', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('STXEq=SSPA 300W'), `STXEq not found`);
    assert.ok(out.includes('SRXEq=LNA'), `SRXEq not found`);
    assert.ok(!out.includes('OPEqu'), `OPEqu must not appear (use SRXEq)`);
  });

  it('CQSOs counts non-dupe QSOs with band multiplier 1 (spec)', () => {
    const out = buildEdi(session, '2m');
    // q1 S59DGO, q2 OE5VRL/P valid; q3 dupe → 2 valid QSOs; band multiplier = 1 per spec
    assert.ok(out.includes('CQSOs=2;1'), `CQSOs should be 2;1; got: ${out.match(/CQSOs=.*/)?.[0]}`);
  });

  it('CWWLs counts unique 4-char grid squares with format count;0;1 (mult 1)', () => {
    const out = buildEdi(session, '2m');
    // q1: JN65vp → JN65, q2: JN78dg → JN78, q3 is dupe → excluded → 2 squares; multiplier 1 per spec
    assert.ok(out.includes('CWWLs=2;0;1'), `CWWLs should be 2;0;1; got: ${out.match(/CWWLs=.*/)?.[0]}`);
  });

  it('CWWLB is 0', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('CWWLB=0\r\n'), `CWWLB should be 0; got: ${out.match(/CWWLB=.*/)?.[0]}`);
  });

  it('CDXCs format is count;0;1 (multiplier 1 per spec)', () => {
    const out = buildEdi(session, '2m');
    // S59→S5, OE5→OE = 2 DXCCs; bonus 0; multiplier 1
    assert.ok(out.includes('CDXCs=2;0;1'), `CDXCs should be 2;0;1; got: ${out.match(/CDXCs=.*/)?.[0]}`);
  });

  it('CDXCB is 0', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('CDXCB=0\r\n'), `CDXCB should be 0; got: ${out.match(/CDXCB=.*/)?.[0]}`);
  });

  it('CExcs format is count;0;1 (multiplier 1 per spec)', () => {
    const out = buildEdi(session, '2m');
    // q1 nrR=1, q2 nrR=7 → 2 exchanges received; bonus 0; multiplier 1
    assert.ok(out.includes('CExcs=2;0;1'), `CExcs should be 2;0;1; got: ${out.match(/CExcs=.*/)?.[0]}`);
  });

  it('CExcB is 0', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('CExcB=0\r\n'), `CExcB should be 0; got: ${out.match(/CExcB=.*/)?.[0]}`);
  });

  it('CQSOP is sum of QRB for non-dupe QSOs', () => {
    const out = buildEdi(session, '2m');
    // q1: 50km, q2: 180km, q3 dupe excluded → 230
    assert.ok(out.includes('CQSOP=230'), `CQSOP should be 230; got: ${out.match(/CQSOP=.*/)?.[0]}`);
  });

  it('CODXC identifies the furthest non-dupe QSO', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('CODXC=OE5VRL/P;JN78DG;180'), `CODXC not correct; got: ${out.match(/CODXC=.*/)?.[0]}`);
  });

  it('CToSc equals CQSOP (sum of QRB, IARU R1 std, no multipliers)', () => {
    const out = buildEdi(session, '2m');
    // q1: S59DGO JN65vp 50km, q2: OE5VRL/P JN78dg 180km (valid); q3 dupe
    // IARU R1 VHF: 1 pt/km, no multipliers → CToSc = CQSOP = 230
    const m = out.match(/CToSc=(\d+)/);
    assert.ok(m, 'CToSc not found');
    assert.equal(parseInt(m[1]), 230, `CToSc should equal CQSOP=230, got ${m[1]}`);
  });

  it('PClub populated from session.club (LOW-EDI)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PClub=S59DGO'), `PClub not found; got: ${out.match(/PClub=.*/)?.[0]}`);
  });

  it('PClub empty when session.club not set (LOW-EDI)', () => {
    const s = { ...session, club: '' };
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('PClub=\r\n'), 'PClub should be empty');
  });

  it('dupe flag D at col 14 for duplicate QSO', () => {
    const out = buildEdi(session, '2m');
    // The dupe QSO (q3) should end with ;;;;D (4 empty cols after QRB, D at col 14)
    const lines = out.split('\r\n').filter(l => l.startsWith('260510'));
    const dupeLine = lines[2]; // third QSO chronologically = q3 (dupe)
    const fields = dupeLine.split(';');
    assert.equal(fields.length, 15, `dupe line should have 15 fields, got ${fields.length}: ${dupeLine}`);
    assert.equal(fields[14], 'D', `dupe flag should be at col 14, got: ${fields[14]}`);
    assert.equal(fields[10], '0', `dupe QSO-Points (col 10) must be 0 per spec, got: ${fields[10]}`);
  });

  it('non-dupe QSO has empty col 14 and real QSO-Points (col 10)', () => {
    const out = buildEdi(session, '2m');
    const lines = out.split('\r\n').filter(l => l.startsWith('260510'));
    const cleanLine = lines[0]; // q1 — not a dupe, qrb 50
    const fields = cleanLine.split(';');
    assert.equal(fields.length, 15, `clean line should have 15 fields, got ${fields.length}: ${cleanLine}`);
    assert.equal(fields[14], '', `col 14 should be empty for non-dupe, got: ${fields[14]}`);
    assert.equal(fields[10], '50', `non-dupe QSO-Points (col 10) should be the distance, got: ${fields[10]}`);
  });

  it('QSO record has exactly 15 fields (col 0–14)', () => {
    const out = buildEdi(session, '2m');
    const qsoLine = out.split('\r\n').find(l => l.startsWith('260510'));
    const fields = qsoLine.split(';');
    assert.equal(fields.length, 15, `expected 15 fields, got ${fields.length}: ${qsoLine}`);
  });

  it('SAntH uses antH;antHASL format (ground;sea-level)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('SAntH=5;1200'), `SAntH should be 5;1200; got: ${out.match(/SAntH=.*/)?.[0]}`);
  });

  it('SAntH=; when neither antH nor antHASL set', () => {
    const s = { ...session, bands: [{ band:'2m', freq:'144.300', power:100, antenna:'Yagi' }] };
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('SAntH=;\r\n'), `SAntH should be ; when neither height set; got: ${out.match(/SAntH=.*/)?.[0]}`);
  });

  it('PBand uses 145 MHz for 2m band', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PBand=145 MHz'), `PBand should be 145 MHz; got: ${out.match(/PBand=.*/)?.[0]}`);
  });

  // PBand per-band mapping (spec table)
  const mkBandSession = (band, freq) => ({
    ...session,
    bands: [{ band, freq, power:100, antenna:'Yagi' }],
    qsos: [{ _id:'x1', band, mode:'SSB', call:'S59DGO', wwl:'JN65vp',
      rstS:'59', rstR:'59', nrS:1, nrR:1, utcDate:'20260510', utcTime:'1030',
      qrb:50, brg:45, dupe:false, xFlags:[] }],
  });
  const pbandCases = [
    ['6m',    '50.150',    '50 MHz' ],
    ['4m',    '70.200',    '70 MHz' ],
    ['70cm',  '432.200',   '435 MHz'],
    ['23cm',  '1296.200',  '1,3 GHz'],
    ['13cm',  '2320.100',  '2,3 GHz'],
    ['9cm',   '3400.100',  '3,4 GHz'],
    ['6cm',   '5760.100',  '5,7 GHz'],
    ['3cm',   '10368.100', '10 GHz' ],
    ['1.25cm','24048.100', '24 GHz' ],
    ['6mm',   '47000.100', '47 GHz' ],
    ['4mm',   '76032.100', '76 GHz' ],
    ['2.5mm', '122250.100','122 GHz'],
    ['2mm',   '134928.100','134 GHz'],
    ['1mm',   '248000.100','248 GHz'],
  ];
  for (const [band, freq, expected] of pbandCases) {
    it(`PBand=${expected} for ${band} band`, () => {
      const out = buildEdi(mkBandSession(band, freq), band);
      assert.ok(out && out.includes(`PBand=${expected}`),
        `PBand should be ${expected} for ${band}; got: ${out?.match(/PBand=.*/)?.[0]}`);
    });
  }

  // Header keyword correctness (spec 15.3.1 compliance)
  it('TName contains contest name (not operator)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('TName=IARU R1 VHF Contest'), `TName should hold contest name; got: ${out.match(/TName=.*/)?.[0]}`);
  });

  it('RName contains responsible operator name (not contest)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('RName=Test User'), `RName should hold operator name; got: ${out.match(/RName=.*/)?.[0]}`);
  });

  it('no TCall keyword (non-spec)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(!out.includes('TCall='), 'TCall must not appear — non-spec keyword');
  });

  it('no TLocator keyword (non-spec)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(!out.includes('TLocator='), 'TLocator must not appear — non-spec keyword');
  });

  it('no RAZ= line (non-spec)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(!out.includes('RAZ='), 'RAZ must not appear — non-spec keyword');
  });

  it('no RClub= line (non-spec)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(!out.includes('RClub='), 'RClub must not appear — non-spec keyword');
  });

  it('PExch line present (empty when not set)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PExch=\r\n'), `PExch should be present; got: ${out.match(/PExch=.*/)?.[0]}`);
  });

  it('PExch populated when session.pExch is set', () => {
    const s = { ...session, pExch: 'JN65VP' };
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('PExch=JN65VP\r\n'), `PExch=JN65VP not found; got: ${out.match(/PExch=.*/)?.[0]}`);
  });

  it('PAdr1 from session.qthName', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PAdr1=Krvavec\r\n'), `PAdr1 not found; got: ${out.match(/PAdr1=.*/)?.[0]}`);
  });

  it('PAdr2 line present (empty when not set)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('PAdr2=\r\n'), `PAdr2 should be present; got: ${out.match(/PAdr2=.*/)?.[0]}`);
  });

  it('RCall from session.rCall', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('RCall=S56OA\r\n'), `RCall not found; got: ${out.match(/RCall=.*/)?.[0]}`);
  });

  it('RHBBS from session.rEmail', () => {
    const s = { ...session, rEmail: 'test@s56oa.si' };
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('RHBBS=test@s56oa.si\r\n'), `RHBBS not found; got: ${out.match(/RHBBS=.*/)?.[0]}`);
  });

  it('RPoCo line present (empty when not set)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('RPoCo=\r\n'), `RPoCo should be present; got: ${out.match(/RPoCo=.*/)?.[0]}`);
  });

  it('RPoCo populated when session.rPoCo is set', () => {
    const s = { ...session, rPoCo: '1000' };
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('RPoCo=1000\r\n'), `RPoCo=1000 not found; got: ${out.match(/RPoCo=.*/)?.[0]}`);
  });

  it('RPhon line present (empty when not set)', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('RPhon=\r\n'), `RPhon should be present; got: ${out.match(/RPhon=.*/)?.[0]}`);
  });

  it('RPhon populated when session.rPhon is set', () => {
    const s = { ...session, rPhon: '+386 1 234 5678' };
    const out = buildEdi(s, '2m');
    assert.ok(out.includes('RPhon=+386 1 234 5678\r\n'), `RPhon not found; got: ${out.match(/RPhon=.*/)?.[0]}`);
  });

  it('correct field order: TName before TDate before PCall', () => {
    const out = buildEdi(session, '2m');
    const iTName = out.indexOf('TName=');
    const iTDate = out.indexOf('TDate=');
    const iPCall = out.indexOf('PCall=');
    assert.ok(iTName < iTDate, 'TName must precede TDate');
    assert.ok(iTDate < iPCall, 'TDate must precede PCall');
  });

  it('correct field order: STXEq before SPowe before SRXEq', () => {
    const out = buildEdi(session, '2m');
    const iSTXEq = out.indexOf('STXEq=');
    const iSPowe = out.indexOf('SPowe=');
    const iSRXEq = out.indexOf('SRXEq=');
    assert.ok(iSTXEq < iSPowe, 'STXEq must precede SPowe');
    assert.ok(iSPowe < iSRXEq, 'SPowe must precede SRXEq');
  });

  it('no blank lines between CODXC and [Remarks]', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('CODXC=OE5VRL/P;JN78DG;180\r\n[Remarks]\r\n'), 'blank line found before [Remarks]');
  });

  it('no blank line between [Remarks] and [QSORecords;N]', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('[Remarks]\r\n[QSORecords;'), 'blank line found between [Remarks] and [QSORecords;N]');
  });

  it('[END;S56OA HamLogTools VHF Logger] at end of file', () => {
    const out = buildEdi(session, '2m');
    assert.ok(out.includes('[END;S56OA HamLogTools VHF Logger]\r\n'), '[END;...] not found');
    assert.ok(out.endsWith('[END;S56OA HamLogTools VHF Logger]\r\n'), '[END;...] must be last line');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  lookupCall via applyBaseline
// ═════════════════════════════════════════════════════════════════════════════

describe('lookupCall', () => {
  // Build a minimal baseline JSON and inject it
  const baseline = {
    v: '2025-01-01',
    src: 'test',
    b: ['2m', '70cm'],
    c: {
      'S59DGO': { '0': [['JN65VP', 10, false]] },
      'OE5VRL': { '0': [['JN78DG', 8, false], ['JN78EG', 2, false]] },
    },
  };

  before(() => applyBaseline(baseline));

  it('finds known call', () => {
    const lk = lookupCall('S59DGO');
    assert.equal(lk.found, true);
    assert.equal(lk.total, 10);
    assert.equal(lk.modeLoc, 'JN65VP');
  });

  it('finds /P variant via baseCall normalization', () => {
    const lk = lookupCall('S59DGO/P');
    assert.equal(lk.found, true);
    assert.equal(lk.modeLoc, 'JN65VP');
  });

  it('returns mode locator (most common) for multi-loc call', () => {
    const lk = lookupCall('OE5VRL');
    assert.equal(lk.found, true);
    assert.equal(lk.modeLoc, 'JN78DG'); // 8 > 2
  });

  it('returns found=false and similar list for unknown call', () => {
    const lk = lookupCall('S59DGA'); // Levenshtein 1 from S59DGO
    assert.equal(lk.found, false);
    assert.ok(Array.isArray(lk.similar));
    const s = lk.similar.find(x => x.call === 'S59DGO');
    assert.ok(s, 'S59DGO not in similar list');
    assert.equal(s.dist, 1);
  });

  it('similar list sorted by dist then count', () => {
    const lk = lookupCall('ZZ9ZZZ'); // unknown, no similar
    assert.equal(lk.found, false);
    assert.equal(lk.similar.length, 0);
  });

  it('case-insensitive lookup', () => {
    const lk = lookupCall('s59dgo');
    assert.equal(lk.found, true);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  computeLogStats — headline aggregation (non-dupe, 4-char WWL; matches buildEdi)
// ═════════════════════════════════════════════════════════════════════════════

describe('computeLogStats', () => {
  it('empty log → all zeros', () => {
    const s = computeLogStats([]);
    assert.equal(s.totalQso, 0);
    assert.equal(s.totalKm, 0);
    assert.equal(s.squares, 0);
    assert.equal(s.maxKm, 0);
  });

  it('totalQso counts all incl dupes; km/squares/ODX exclude dupes', () => {
    const qsos = [
      { call:'A', band:'2m', wwl:'JN65vp', qrb:100, dupe:false },
      { call:'B', band:'2m', wwl:'JN78dg', qrb:200, dupe:false },
      { call:'A', band:'2m', wwl:'JN65vp', qrb:100, dupe:true  }, // dupe
    ];
    const s = computeLogStats(qsos);
    assert.equal(s.totalQso, 3,  'totalQso counts dupes');
    assert.equal(s.totalKm, 300, 'km excludes dupe');
    assert.equal(s.squares, 2,   'squares excludes dupe');
    assert.equal(s.maxKm, 200,   'ODX excludes dupe');
  });

  it('squares counts unique 4-char prefix across 6-char locators', () => {
    const qsos = [
      { call:'A', wwl:'JN65vp', qrb:10, dupe:false },
      { call:'B', wwl:'JN65ar', qrb:20, dupe:false }, // same JN65 square
      { call:'C', wwl:'JN78dg', qrb:30, dupe:false },
    ];
    assert.equal(computeLogStats(qsos).squares, 2);
  });

  it('4-char locator counts as a square (>=4, matches buildEdi CWWLs)', () => {
    assert.equal(computeLogStats([{ call:'A', wwl:'JN65', qrb:10, dupe:false }]).squares, 1);
  });

  it('locators shorter than 4 chars are ignored', () => {
    assert.equal(computeLogStats([{ call:'A', wwl:'JN', qrb:10, dupe:false }]).squares, 0);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  toAscii — 7-bit ASCII enforcement for EDI (spec §Characters)
// ═════════════════════════════════════════════════════════════════════════════

describe('toAscii', () => {
  it('transliterates Slovenian diacritics (č š ž)', () =>
    assert.equal(toAscii('Črnomelj Škofja Žiri'), 'Crnomelj Skofja Ziri'));
  it('handles đ ø ß æ', () =>
    assert.equal(toAscii('đ Ø ß æ'), 'd O ss ae'));
  it('strips accents from common European letters', () =>
    assert.equal(toAscii('áàäé ñ ç ü'), 'aaae n c u'));
  it('preserves CR/LF and plain ASCII', () =>
    assert.equal(toAscii('AB\r\nCD'), 'AB\r\nCD'));
  it('drops remaining non-ASCII (e.g. emoji, cyrillic)', () =>
    assert.equal(toAscii('OK✓ Мир'), 'OK '));
  it('null/undefined passthrough', () => {
    assert.equal(toAscii(null), null);
    assert.equal(toAscii(undefined), undefined);
  });

  it('buildEdi output is pure 7-bit ASCII even with non-ASCII header', () => {
    const s = {
      id:'t', myCall:'S56OA', myLoc:'JN65VP',
      contest:'ZRS Julijsko Črnomelj', operator:'S56OA', club:'S59DGO',
      sect:'A', qthName:'Žiri', rCall:'S56OA', rName:'Ognjen Antonić', rCity:'Ljubljana',
      rCoun:'SLOVENIJA', rEmail:'', padr2:'', pExch:'', rPoCo:'', rPhon:'',
      bands:[{ band:'2m', freq:'144.300', power:100, antenna:'Yagi' }],
      qsos:[{ _id:'q1', band:'2m', mode:'SSB', call:'S59DGO', wwl:'JN65vp',
        rstS:'59', rstR:'59', nrS:1, nrR:1, utcDate:'20260510', utcTime:'1030',
        qrb:50, brg:45, dupe:false, xFlags:[] }],
    };
    const out = buildEdi(s, '2m');
    assert.ok(!/[^\x20-\x7E\r\n]/.test(out), 'EDI output contains non-ASCII characters');
    assert.ok(out.includes('TName=ZRS Julijsko Crnomelj'), `contest not transliterated; got: ${out.match(/TName=.*/)?.[0]}`);
    assert.ok(out.includes('RName=Ognjen Antonic'), `RName not transliterated; got: ${out.match(/RName=.*/)?.[0]}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  exportSlug — filename slug builder
// ═════════════════════════════════════════════════════════════════════════════

describe('exportSlug', () => {
  const sess = { myCall:'S56OA', contest:'IARU R1 VHF' };
  it('with band → call_band_contest, non-word chars → _', () =>
    assert.equal(exportSlug(sess, '2m'), 'S56OA_2m_IARU_R1_VHF'));
  it('without band → call_contest', () =>
    assert.equal(exportSlug(sess), 'S56OA_IARU_R1_VHF'));
  it('sanitises dot in band (2.5mm → 2_5mm)', () =>
    assert.equal(exportSlug({ myCall:'S56OA', contest:'X' }, '2.5mm'), 'S56OA_2_5mm_X'));
});

// ═════════════════════════════════════════════════════════════════════════════
//  computeXFlags — crosscheck flags (single source of truth for logQso + edit)
// ═════════════════════════════════════════════════════════════════════════════

describe('computeXFlags', () => {
  before(() => applyBaseline({
    v:'t', b:['2m'],
    c:{ 'S59DGO': { '0': [['JN65VP', 10, false]] } },
  }));

  it('no flags when locator is not 6 chars', () =>
    assert.equal(computeXFlags('S59DGO', 'JN65').length, 0));

  it('no flag when locator matches baseline (case-insensitive)', () =>
    assert.equal(computeXFlags('S59DGO', 'JN65vp').length, 0));

  it('LOC_MISMATCH when 6-char locator differs from baseline', () => {
    const f = computeXFlags('S59DGO', 'JO65aa');
    assert.equal(f.length, 1);
    assert.equal(f[0].type, 'LOC_MISMATCH');
    assert.equal(f[0].histLoc, 'JN65VP');
  });

  it('CALL_SIMILAR for unknown call near a baseline call', () => {
    const f = computeXFlags('S59DGA', 'JO00aa'); // Levenshtein 1 from S59DGO
    assert.equal(f.length, 1);
    assert.equal(f[0].type, 'CALL_SIMILAR');
    assert.ok(f[0].similar.some(s => s.call === 'S59DGO'));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  sessionEdit — state and i18n for session-editing feature
// ═════════════════════════════════════════════════════════════════════════════

describe('sessionEdit', () => {
  it('_editingExisting initialises to false', () =>
    assert.equal(_getEditingExistingForTest(), false));

  // ── SL i18n ──
  it('sl.btnEditSetup is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('sl','btnEditSetup')==='string'&&_getI18nValueForTest('sl','btnEditSetup').length>0));
  it('sl.setupEdit is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('sl','setupEdit')==='string'&&_getI18nValueForTest('sl','setupEdit').length>0));
  it('sl.btnSaveSetup is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('sl','btnSaveSetup')==='string'&&_getI18nValueForTest('sl','btnSaveSetup').length>0));
  it('sl.errBandHasQsos is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('sl','errBandHasQsos')==='string'&&_getI18nValueForTest('sl','errBandHasQsos').length>0));

  // ── EN i18n ──
  it('en.btnEditSetup is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('en','btnEditSetup')==='string'&&_getI18nValueForTest('en','btnEditSetup').length>0));
  it('en.setupEdit is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('en','setupEdit')==='string'&&_getI18nValueForTest('en','setupEdit').length>0));
  it('en.btnSaveSetup is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('en','btnSaveSetup')==='string'&&_getI18nValueForTest('en','btnSaveSetup').length>0));
  it('en.errBandHasQsos is a non-empty string', () =>
    assert.ok(typeof _getI18nValueForTest('en','errBandHasQsos')==='string'&&_getI18nValueForTest('en','errBandHasQsos').length>0));

  it('sl.setupEdit ≠ en.setupEdit (distinct translations)', () =>
    assert.notEqual(_getI18nValueForTest('sl','setupEdit'), _getI18nValueForTest('en','setupEdit')));
});

// ═════════════════════════════════════════════════════════════════════════════
//  parseEdiForImport
// ═════════════════════════════════════════════════════════════════════════════

describe('parseEdiForImport', () => {
  // 15 fields per QSO record (col 0–14); dupe flag at col 14 per spec
  const ediText = [
    '[REG1TEST;1]',
    'TDate=20260510;20260510',
    'PBand=145 MHz',
    'PCall=S56OA',
    '[QSORecords;3]',
    '260510;1030;S59DGO;1;59;001;59;001;;JN65vp;50;;;;',
    '260510;1045;OE5VRL/P;2;599;002;599;007;;JN78dg;180;;;;',
    '260510;1100;S59DGO;1;59;003;59;002;;JN65vp;50;;;;D',
    '',
  ].join('\r\n');

  it('parses correct number of QSOs', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos.length, 3);
  });

  it('converts YYMMDD to YYYYMMDD', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[0].utcDate, '20260510');
  });

  it('converts mode number 1 → SSB', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[0].mode, 'SSB');
  });

  it('converts mode number 2 → CW', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[1].mode, 'CW');
  });

  it('detects dupe flag D in col 14', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[0].dupe, false);
    assert.equal(qsos[2].dupe, true);
  });

  it('uppercases callsign', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[0].call, 'S59DGO');
  });

  it('normalises locator case (4 upper + 2 lower)', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[0].wwl, 'JN65vp');
    assert.equal(qsos[1].wwl, 'JN78dg');
  });

  it('reads header fields', () => {
    const {header} = parseEdiForImport(ediText);
    assert.equal(header['PBand'], '145 MHz');
    assert.equal(header['PCall'], 'S56OA');
  });

  it('reads SAntH header field', () => {
    const edi = '[REG1TEST;1]\r\nPBand=145 MHz\r\nSAntH=5;1796\r\n[QSORecords;1]\r\n' +
                '260510;1030;S59DGO;1;59;001;59;001;;JN65vp;50;;;;\r\n';
    const {header} = parseEdiForImport(edi);
    assert.equal(header['SAntH'], '5;1796');
  });

  it('parses UTC time correctly', () => {
    const {qsos} = parseEdiForImport(ediText);
    assert.equal(qsos[0].utcTime, '1030');
    assert.equal(qsos[1].utcTime, '1045');
  });

  it('handles YY >= 80 as 19xx', () => {
    const old = '[REG1TEST;1]\r\n[QSORecords;1]\r\n850615;1200;DL1XYZ;1;59;001;59;001;;JO31ab;100;;;;\r\n';
    const {qsos} = parseEdiForImport(old);
    assert.equal(qsos[0].utcDate, '19850615');
  });

  it('tolerates old 14-field format (dupe at col 13) without crash', () => {
    const old14 = '[REG1TEST;1]\r\n[QSORecords 3]\r\n260510;1030;S59DGO;1;59;001;59;001;;JN65vp;50;;;D\r\n';
    const {qsos} = parseEdiForImport(old14);
    // col 13 value 'D' is read into col 14 position (undefined) → dupe=false; no crash
    assert.equal(qsos.length, 1);
    assert.equal(qsos[0].dupe, false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  makeZip
// ═════════════════════════════════════════════════════════════════════════════

describe('makeZip', () => {
  it('returns a Uint8Array', () => {
    const z = makeZip([{name:'test.edi', data:'hello'}]);
    assert.ok(z instanceof Uint8Array);
  });

  it('starts with ZIP local file header magic PK\\x03\\x04', () => {
    const z = makeZip([{name:'a.edi', data:'data'}]);
    assert.equal(z[0], 0x50); // P
    assert.equal(z[1], 0x4B); // K
    assert.equal(z[2], 0x03);
    assert.equal(z[3], 0x04);
  });

  it('ends with end-of-central-directory magic PK\\x05\\x06', () => {
    const z = makeZip([{name:'a.edi', data:'data'}]);
    // EOCD is 22 bytes from end
    const eocdOff = z.length - 22;
    assert.equal(z[eocdOff],   0x50);
    assert.equal(z[eocdOff+1], 0x4B);
    assert.equal(z[eocdOff+2], 0x05);
    assert.equal(z[eocdOff+3], 0x06);
  });

  it('encodes file count in EOCD (2 files)', () => {
    const z = makeZip([{name:'a.edi', data:'aaa'}, {name:'b.edi', data:'bbb'}]);
    const eocdOff = z.length - 22;
    const count = z[eocdOff+8] | (z[eocdOff+9] << 8); // total entries (little-endian)
    assert.equal(count, 2);
  });

  it('empty file list produces minimal valid ZIP', () => {
    const z = makeZip([]);
    assert.ok(z.length >= 22);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  bandColors — BAND_COLORS map
// ═════════════════════════════════════════════════════════════════════════════

describe('bandColors', () => {
  it('BAND_COLORS has entry for 2m', () => {
    const bc = _getBandColorsForTest();
    assert.ok(typeof bc['2m'] === 'string' && bc['2m'].startsWith('#'));
  });

  it('BAND_COLORS has entry for 70cm', () => {
    const bc = _getBandColorsForTest();
    assert.ok(typeof bc['70cm'] === 'string' && bc['70cm'].startsWith('#'));
  });

  it('2m and 70cm have distinct colors', () => {
    const bc = _getBandColorsForTest();
    assert.notEqual(bc['2m'], bc['70cm']);
  });

  it('all entries are 7-char hex strings (#rrggbb)', () => {
    const bc = _getBandColorsForTest();
    for (const [band, col] of Object.entries(bc)) {
      assert.ok(/^#[0-9a-fA-F]{6}$/.test(col), `${band}: invalid color ${col}`);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  manualTime — state + i18n
// ═════════════════════════════════════════════════════════════════════════════

describe('manualTime', () => {
  it('_manualTime initialises to null', () => {
    assert.equal(_getManualTimeForTest(), null);
  });

  it('can be set via helper and read back', () => {
    _setManualTimeForTest({date:'20260510', time:'1234'});
    const v = _getManualTimeForTest();
    assert.equal(v.date, '20260510');
    assert.equal(v.time, '1234');
    _setManualTimeForTest(null);
  });

  it('sl.toastImported contains ${n} placeholder', () => {
    const s = _getI18nValueForTest('sl','toastImported');
    assert.ok(s.includes('${n}'), `missing \${n} in: ${s}`);
  });

  it('sl.errImportBand contains ${band} placeholder', () => {
    const s = _getI18nValueForTest('sl','errImportBand');
    assert.ok(s.includes('${band}'), `missing \${band} in: ${s}`);
  });

  it('sl.btnExportAll is a non-empty string', () => {
    const s = _getI18nValueForTest('sl','btnExportAll');
    assert.ok(typeof s === 'string' && s.length > 0);
  });

  it('en.btnExportAll is a non-empty string', () => {
    const s = _getI18nValueForTest('en','btnExportAll');
    assert.ok(typeof s === 'string' && s.length > 0);
  });

  it('sl.btnImport ≠ en.btnImport (same string, but let us verify both exist)', () => {
    const sl = _getI18nValueForTest('sl','btnImport');
    const en = _getI18nValueForTest('en','btnImport');
    assert.ok(typeof sl === 'string' && sl.length > 0);
    assert.ok(typeof en === 'string' && en.length > 0);
  });

  it('sl.warnImportBand contains ${band} placeholder', () => {
    const s = _getI18nValueForTest('sl','warnImportBand');
    assert.ok(s.includes('${band}'), `missing \${band} in: ${s}`);
  });

  it('en.warnImportBand contains ${band} placeholder', () => {
    const s = _getI18nValueForTest('en','warnImportBand');
    assert.ok(s.includes('${band}'), `missing \${band} in: ${s}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  backup — validateBackup + i18n
// ═════════════════════════════════════════════════════════════════════════════

describe('backup', () => {
  const minSession = {
    id: 'test001', myCall: 'S56OA', myLoc: 'JN65WP',
    contest: 'TEST', bands: [], qsos: [],
  };
  const minBackup = {
    app: 'vhf-logger', v: 1,
    date: '2026-05-15T12:00:00.000Z',
    sessions: [minSession],
  };

  // ── validateBackup structure ──
  it('returns sessions array for valid backup', () => {
    const s = validateBackup({ ...minBackup });
    assert.ok(Array.isArray(s) && s.length === 1);
  });

  it('accepts empty sessions array', () => {
    const s = validateBackup({ ...minBackup, sessions: [] });
    assert.ok(Array.isArray(s) && s.length === 0);
  });

  it('returns null for wrong app name', () =>
    assert.equal(validateBackup({ ...minBackup, app: 'other' }), null));

  it('returns null when app field is missing', () => {
    const { app: _, ...obj } = minBackup;
    assert.equal(validateBackup(obj), null);
  });

  it('returns null when sessions is not an array', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: {} }), null));

  it('returns null for null input', () =>
    assert.equal(validateBackup(null), null));

  it('returns null for array input (not wrapped)', () =>
    assert.equal(validateBackup([minSession]), null));

  it('returns null when session missing id', () => {
    const { id: _, ...s } = minSession;
    assert.equal(validateBackup({ ...minBackup, sessions: [s] }), null);
  });

  it('returns null when session has empty id', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, id: '' }] }), null));

  it('returns null when session missing myCall', () => {
    const { myCall: _, ...s } = minSession;
    assert.equal(validateBackup({ ...minBackup, sessions: [s] }), null);
  });

  it('returns null when session missing myLoc', () => {
    const { myLoc: _, ...s } = minSession;
    assert.equal(validateBackup({ ...minBackup, sessions: [s] }), null);
  });

  it('returns null when session has invalid myLoc format', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, myLoc: 'XX99' }] }), null));

  it('returns null when session missing contest', () => {
    const { contest: _, ...s } = minSession;
    assert.equal(validateBackup({ ...minBackup, sessions: [s] }), null);
  });

  it('returns null when session has empty contest', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, contest: '' }] }), null));

  it('returns null when session missing bands', () => {
    const { bands: _, ...s } = minSession;
    assert.equal(validateBackup({ ...minBackup, sessions: [s] }), null);
  });

  it('returns null when session missing qsos', () => {
    const { qsos: _, ...s } = minSession;
    assert.equal(validateBackup({ ...minBackup, sessions: [s] }), null);
  });

  it('returns null when QSO missing _id', () => {
    const q = { band: '2m', call: 'S59DGO' };
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, qsos: [q] }] }), null);
  });

  it('returns null when QSO missing band', () => {
    const q = { _id: 'q1', call: 'S59DGO' };
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, qsos: [q] }] }), null);
  });

  it('returns null when QSO missing call', () => {
    const q = { _id: 'q1', band: '2m' };
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, qsos: [q] }] }), null);
  });

  it('accepts session with valid QSOs', () => {
    const q = { _id: 'q1', band: '2m', call: 'S59DGO', mode: 'SSB', wwl: 'JN65vp',
                rstS: '59', rstR: '59', nrS: 1, nrR: 1,
                utcDate: '20260510', utcTime: '1030', qrb: 100, brg: 45, dupe: false, xFlags: [] };
    const sessions = validateBackup({ ...minBackup, sessions: [{ ...minSession, qsos: [q] }] });
    assert.ok(Array.isArray(sessions) && sessions[0].qsos.length === 1);
  });

  // ── ID content validation (XSS prevention) ──
  it('returns null for session id containing single quote', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, id: "');alert(1);//" }] }), null));

  it('returns null for session id containing hyphen (non-alphanumeric)', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, id: 'test-001' }] }), null));

  it('returns null for session id containing uppercase letters', () =>
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, id: 'Test001' }] }), null));

  it('returns null for QSO _id containing injection chars', () => {
    const q = { _id: "');deleteAll();//", band: '2m', call: 'S59DGO' };
    assert.equal(validateBackup({ ...minBackup, sessions: [{ ...minSession, qsos: [q] }] }), null);
  });

  it('accepts session id with only lowercase alphanumeric chars', () =>
    assert.ok(Array.isArray(validateBackup({ ...minBackup, sessions: [{ ...minSession, id: 'abc123xyz' }] }))));

  // ── i18n ──
  it('sl.btnBackup is non-empty', () =>
    assert.ok(typeof _getI18nValueForTest('sl','btnBackup')==='string' && _getI18nValueForTest('sl','btnBackup').length>0));

  it('en.btnBackup is non-empty', () =>
    assert.ok(typeof _getI18nValueForTest('en','btnBackup')==='string' && _getI18nValueForTest('en','btnBackup').length>0));

  it('sl.btnRestore ≠ en.btnRestore (distinct translations)', () =>
    assert.notEqual(_getI18nValueForTest('sl','btnRestore'), _getI18nValueForTest('en','btnRestore')));

  it('sl.confirmRestore contains ${n} placeholder', () => {
    const s = _getI18nValueForTest('sl','confirmRestore');
    assert.ok(s.includes('${n}'), `missing \${n} in: ${s}`);
  });

  it('en.confirmRestore contains ${n} placeholder', () => {
    const s = _getI18nValueForTest('en','confirmRestore');
    assert.ok(s.includes('${n}'), `missing \${n} in: ${s}`);
  });

  it('sl.toastRestoreDone contains ${n} placeholder', () => {
    const s = _getI18nValueForTest('sl','toastRestoreDone');
    assert.ok(s.includes('${n}'), `missing \${n} in: ${s}`);
  });

  it('en.toastRestoreDone contains ${n} placeholder', () => {
    const s = _getI18nValueForTest('en','toastRestoreDone');
    assert.ok(s.includes('${n}'), `missing \${n} in: ${s}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  I18N — key symmetry
// ═════════════════════════════════════════════════════════════════════════════

describe('I18N', () => {
  it('all sl keys also present in en', () => {
    for (const k of Object.keys(S.sl))
      assert.ok(k in S.en, `en missing key: ${k}`);
  });
  it('all en keys also present in sl', () => {
    for (const k of Object.keys(S.en))
      assert.ok(k in S.sl, `sl missing key: ${k}`);
  });
  it('sl and en have same number of keys', () => {
    assert.equal(Object.keys(S.sl).length, Object.keys(S.en).length);
  });
});

describe('baseCall — prefix containing a digit', () => {
  for(const [call, want] of [
    ['9A/S51DI','9A/S51DI'], ['9A/S51BW/P','9A/S51BW'], ['S5/HA7MB','S5/HA7MB'], ['E7/9A7RR','E7/9A7RR'],
    ['HB0/DL1ABC','HB0/DL1ABC'], ['IS0/DL1ABC/M','IS0/DL1ABC'], ['4O/S56OA','4O/S56OA'],
    ['OE/S56OA/P','OE/S56OA'], ['S56OA/9A','S56OA'], ['W1AW/KH6','W1AW'], ['9A1AA/P','9A1AA'],
    ['2E0ABC/P','2E0ABC'], ['3DA0XX/P','3DA0XX'], ['TM100A/P','TM100A'], ['S50/P','S50'],
  ]) it(`${call} → ${want}`, () => assert.equal(baseCall(call), want));
});

describe('normBand — accepts every PBand the logger itself exports', () => {
  it('BAND_OPTS edi → band', () => {
    const bad = vm.runInContext(`BAND_OPTS.filter(o=>normBand(o.edi)!==o.band).map(o=>o.edi).join()`, ctx);
    assert.equal(bad, '');
  });
  for(const b of ['430 MHz','433 MHz','435 MHz'])
    it(`${b} → 70cm`, () => assert.equal(normBand(b), '70cm'));
});

describe('qsoGeo — IARU R1 points', () => {
  const exact = (x, y) => { const a=locToLatLon(x), b=locToLatLon(y); return haversine(a.lat,a.lon,b.lat,b.lon); };
  it('truncates and adds 1', () => {
    for(const w of ['JN75AA','JN74AA','IO91WM','JN58TD','JN65AS'])
      assert.equal(ctx.qsoGeo('JN65AR', w).qrb, Math.floor(exact('JN65AR', w)) + 1);
  });
  it('same locator → 1 point', () => assert.equal(ctx.qsoGeo('JN65AR','JN65ar').qrb, 1));
  it('null without full locators', () => {
    assert.equal(ctx.qsoGeo('JN65AR','JN75'), null);
    assert.equal(ctx.qsoGeo('JN65AR',''), null);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  Storage, several tabs, own locator change — each "tab" is a separate vm context
//  sharing one localStorage.
// ═════════════════════════════════════════════════════════════════════════════

function makeStore(init = {}) {
  const d = {...init};
  return { d, full:false,
    getItem(k){ return k in d ? d[k] : null; },
    setItem(k, v){ if(this.full) throw new Error('QuotaExceededError'); d[k] = String(v); },
    removeItem(k){ delete d[k]; } };
}
function openTab(store) {
  const els = {};
  const mk = () => ({ style:{}, dataset:{}, value:'', textContent:'', innerHTML:'', className:'', focus(){}, appendChild(){},
    addEventListener(){}, querySelector:()=>null, querySelectorAll:()=>[], scrollIntoView(){},
    classList:{ add(){}, remove(){}, toggle(){}, contains:()=>false } });
  const c = vm.createContext({ console, TextEncoder, Uint8Array, Uint32Array, localStorage:store, confirm:()=>true,
    setTimeout:()=>0, clearTimeout(){}, setInterval:()=>0, clearInterval(){}, fetch:async()=>({ok:false}),
    document:{ getElementById:id=>els[id]??=mk(), documentElement:{getAttribute:()=>'',setAttribute(){}},
      querySelector:()=>null, querySelectorAll:()=>[], createElement:mk, addEventListener(){} } });
  vm.runInContext(jsSrc, c);
  const run = s => vm.runInContext(s, c);
  return { run, els,
    log(call, wwl='JN76AA'){
      els.inCall ??= mk(); els.inWwl ??= mk(); els.inNrR ??= mk(); els.inMode ??= mk(); els.inRstS ??= mk(); els.inRstR ??= mk();
      els.inCall.value=call; els.inWwl.value=wwl; els.inNrR.value='1'; els.inMode.value='SSB'; run('logQso()');
    },
    calls: () => run(`_current.qsos.map(q=>q.nrS+':'+q.call).join()`),
    event: () => run(`onForeignStore({key:STORE,newValue:localStorage.getItem(STORE)})`) };
}
const KEY = 'vhf-logger-v1', RESCUE = 'vhf-logger-v1-rescue';
const sess = (id='a', qsos=[]) => ({ id, contest:'T', myCall:'S56OA', myLoc:'JN65AR', created:1, modified:1, activeBand:'2m',
  bands:[{band:'2m',freq:'144.3',power:100},{band:'70cm',freq:'432.2',power:50}], qsos });
const qso = (id, call, wwl, extra={}) => ({ _id:id, band:'2m', mode:'SSB', call, wwl, rstS:'59', rstR:'59', nrS:1, nrR:1,
  utcDate:'20260905', utcTime:'1400', qrb:100, brg:10, dupe:false, xFlags:[], ...extra });
const stored = store => JSON.parse(store.d[KEY]);

describe('two tabs on one storage', () => {
  const two = () => {
    const store = makeStore({ [KEY]: JSON.stringify([sess()]) });
    const A = openTab(store), B = openTab(store);
    A.run(`resumeSession('a')`); B.run(`resumeSession('a')`);
    return { store, A, B };
  };
  it('stale tab pressing Pause does not erase newer QSOs', () => {
    const { store, A, B } = two();
    A.log('DL1ABC'); A.log('OE5XYZ'); B.run('pauseSession()');
    assert.equal(stored(store)[0].qsos.length, 2);
  });
  it('both tabs log → all QSOs kept, serials continue without a storage event', () => {
    const { store, A, B } = two();
    A.log('DL1ABC'); B.log('OE5XYZ'); A.log('9A1AA');
    assert.deepEqual(stored(store)[0].qsos.map(q => `${q.nrS}:${q.call}`), ['1:DL1ABC','2:OE5XYZ','3:9A1AA']);
  });
  it('delete in one tab survives a save in the other', () => {
    const { store, A, B } = two();
    A.log('DL1ABC'); A.log('OE5XYZ'); B.event();
    A.run(`deleteQso(_current.qsos[0]._id)`); B.log('9A1AA');
    assert.deepEqual(stored(store)[0].qsos.map(q => q.call), ['OE5XYZ','9A1AA']);
  });
  it('edits of different QSOs in both tabs are kept', () => {
    const { store, A, B } = two();
    A.log('DL1ABC'); A.log('OE5XYZ'); B.event();
    A.run(`_current.qsos[0].call='DL1ABD';syncCurrent()`); B.run(`_current.qsos[1].call='OE5XYY';syncCurrent()`);
    assert.deepEqual(stored(store)[0].qsos.map(q => q.call), ['DL1ABD','OE5XYY']);
  });
  it('dupes are recalculated after a merge', () => {
    const { store, A, B } = two();
    A.run(`_current.qsos.push(${JSON.stringify(qso('x1','DL1ABC','JN58AA'))});syncCurrent()`);
    B.run(`_current.qsos.push(${JSON.stringify(qso('x2','DL1ABC/P','JN58AA'))});syncCurrent()`);
    assert.deepEqual(stored(store)[0].qsos.map(q => q.dupe), [false, true]);
  });
  it('storage event refreshes the log but keeps this tab\'s band', () => {
    const { A, B } = two();
    A.run(`switchBand('70cm')`); A.log('DL1ABC'); B.event();
    assert.equal(B.calls(), '1:DL1ABC');
    assert.equal(B.run('_current.activeBand'), '2m');
  });
  it('a new log in one tab and in the other are both kept', () => {
    const { store, A, B } = two();
    A.run(`_sessions.push(${JSON.stringify(sess('b'))});saveSessions()`);
    B.run(`_sessions.push(${JSON.stringify(sess('c'))});saveSessions()`);
    assert.deepEqual(stored(store).map(s => s.id).sort(), ['a','b','c']);
  });
  it('log deleted in one tab stays deleted, the other returns home', () => {
    const { store, A, B } = two();
    A.run(`showHome();deleteSession('a')`); B.event();
    assert.equal(stored(store).length, 0);
    assert.equal(B.run('_current'), null);
  });
  it('cleared storage does not erase the open log', () => {
    const { store, A } = two();
    A.log('DL1ABC'); store.removeItem(KEY); A.log('OE5XYZ');
    assert.equal(stored(store)[0].qsos.length, 2);
  });
});

describe('damaged storage', () => {
  it('unreadable JSON is set aside before anything is written', () => {
    const raw = '[{"id":"a","myCall":"S56';
    const store = makeStore({ [KEY]: raw });
    const T = openTab(store);
    T.run('saveSessions()');
    assert.equal(store.d[RESCUE], raw);
    assert.equal(T.els.rescueBox.style.display, '');
  });
  it('one bad session: the good one loads, the original record is kept', () => {
    const raw = JSON.stringify([sess(), { id:'b' }]);
    const store = makeStore({ [KEY]: raw });
    const T = openTab(store);
    assert.equal(T.run('_sessions.length'), 1);
    assert.equal(store.d[RESCUE], raw);
  });
  it('no room to set it aside → saving is refused, original untouched', () => {
    const store = makeStore({ [KEY]: '[broken' });
    store.full = true;
    const T = openTab(store);
    store.full = false;
    T.run(`_sessions.push(${JSON.stringify(sess())});saveSessions()`);
    assert.equal(store.d[KEY], '[broken');
    T.run('dismissRescue()'); // user confirms → saving works again
    assert.equal(stored(store).length, 1);
  });
  it('healthy storage shows no notice', () => {
    const store = makeStore({ [KEY]: JSON.stringify([sess()]) });
    const T = openTab(store);
    assert.equal(T.els.rescueBox.style.display, 'none');
    assert.equal(RESCUE in store.d, false);
  });
});

describe('own locator change and old logs', () => {
  it('changing own locator recalculates km and azimuth', () => {
    const s = sess('a', [qso('q1','DL1ABC','JN58aa'), qso('q2','OE5XYZ','JN78')]);
    const store = makeStore({ [KEY]: JSON.stringify([s]) });
    const T = openTab(store);
    T.run(`resumeSession('a');_editingExisting=true;
      collectSetup=()=>({..._current,myLoc:'JN76XX'});startSession()`);
    const [a, b] = stored(store)[0].qsos;
    assert.equal(a.qrb, ctx.qsoGeo('JN76XX','JN58AA').qrb);
    assert.equal(a.brg, ctx.qsoGeo('JN76XX','JN58AA').brg);
    assert.equal(b.qrb, 0, 'no full locator → old distance must not survive');
  });
  it('unchanged locator keeps an imported distance of a 4-char locator', () => {
    const store = makeStore({ [KEY]: JSON.stringify([sess('a', [qso('q2','OE5XYZ','JN78')])]) });
    const T = openTab(store);
    T.run(`resumeSession('a');_editingExisting=true;collectSetup=()=>({..._current,club:'X'});startSession()`);
    assert.equal(stored(store)[0].qsos[0].qrb, 100);
  });
  it('log saved by an older version gets correct dupes and points on load', () => {
    const s = sess('a', [qso('q1','9A/S51DI','JN75aa'), qso('q2','9A/S57KM','JN74aa',{dupe:true})]);
    const T = openTab(makeStore({ [KEY]: JSON.stringify([s]) }));
    assert.equal(T.run(`_sessions[0].qsos.map(q=>q.dupe).join()`), 'false,false');
    assert.equal(T.run(`_sessions[0].qsos[0].qrb`), ctx.qsoGeo('JN65AR','JN75AA').qrb);
  });
  it('own EDI export imports back on every band', () => {
    const T = openTab(makeStore());
    T.run(`function _cfg(b){ return {id:'a',contest:'T',myCall:'S56OA',myLoc:'JN65AR',activeBand:b,bands:[{band:b}],qsos:[]}; }`);
    const bad = T.run(`BAND_OPTS.filter(o=>{
      const q={_id:'q',band:o.band,mode:'SSB',call:'DL1ABC',wwl:'JN58aa',rstS:'59',rstR:'59',nrS:1,nrR:1,utcDate:'20260905',utcTime:'1400',qrb:1,dupe:false};
      const src={..._cfg(o.band),qsos:[q]};
      _current=_cfg(o.band); _sessions=[_current];
      importEdi(buildEdi(src,o.band));
      return _current.qsos.length!==1;
    }).map(o=>o.band).join()`);
    assert.equal(bad, '');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  Input safety: power, cleared locator, times, edit leftovers, bands, backup, SW
// ═════════════════════════════════════════════════════════════════════════════

const openLog = (qsos = [], extra = {}) => {
  const store = makeStore({ [KEY]: JSON.stringify([{ ...sess('a', qsos), ...extra }]) });
  const T = openTab(store);
  T.run(`resumeSession('a')`);
  T.set = (id, v) => { T.run(`document.getElementById('${id}')`); T.els[id].value = v; };
  T.edit = (id, fields = {}) => {
    T.run(`editQso('${id}')`);
    for (const [k, v] of Object.entries(fields)) T.set(k, v);
    T.run('logQso()');
  };
  T.qsos = () => stored(store)[0].qsos;
  return T;
};

describe('transmit power', () => {
  for (const [v, want] of [['0.5', 0.5], ['0,5', 0.5], ['25', 25], ['1500', 1500], ['', 100], ['0', 100], ['-5', 100], ['abc', 100]])
    it(`"${v}" → ${want} W`, () => assert.equal(ctx.parsePower(v), want));
  it('fraction reaches SPowe in the EDI', () => {
    const s = sess('a', [qso('q1', 'DL1ABC', 'JN58aa')]);
    s.bands[0].power = 0.5;
    assert.match(ctx.buildEdi(s, '2m'), /\r\nSPowe=0\.5\r\n/);
  });
});

describe('editing the locator of a QSO', () => {
  it('cleared locator removes points and azimuth', () => {
    const T = openLog([qso('q1', 'DL1ABC', 'JN58aa')]);
    T.edit('q1', { inWwl: '' });
    assert.equal(T.qsos()[0].qrb, 0);
    assert.equal(T.qsos()[0].brg, null);
  });
  it('changed to a 4-char locator → old points do not survive', () => {
    const T = openLog([qso('q1', 'DL1ABC', 'JN58aa')]);
    T.edit('q1', { inWwl: 'JN78' });
    assert.equal(T.qsos()[0].qrb, 0);
  });
  it('unchanged 4-char locator keeps the imported distance', () => {
    const T = openLog([qso('q1', 'DL1ABC', 'JN58')]);
    T.edit('q1', { inNrR: '7' });
    assert.equal(T.qsos()[0].qrb, 100);
    assert.equal(T.qsos()[0].nrR, 7);
  });
});

describe('time entry', () => {
  for (const [v, want] of [['9:05', '0905'], ['09:05', '0905'], ['9.05', '0905'], ['905', '0905'], ['0905', '0905'], ['23:59', '2359'],
    ['0:00', '0000'], ['25:99', ''], ['24:00', ''], ['12:60', ''], ['9:5', ''], ['12', ''], ['', ''], ['ab:cd', '']])
    it(`"${v}" → "${want}"`, () => assert.equal(ctx.parseHHMM(v), want));

  const at = (iso, hhmm) => ctx.dateForTime(hhmm, new Date(iso));
  it('after midnight an evening time belongs to yesterday', () => assert.equal(at('2026-09-06T00:05:00Z', '2358'), '20260905'));
  it('earlier today stays today', () => assert.equal(at('2026-09-05T20:00:00Z', '0600'), '20260905'));
  it('current minute stays today', () => assert.equal(at('2026-09-05T20:00:30Z', '2000'), '20260905'));
  it('clock slightly behind just before midnight → next day', () => assert.equal(at('2026-09-05T23:58:00Z', '0001'), '20260906'));
  it('crosses month and year', () => assert.equal(at('2027-01-01T00:10:00Z', '2350'), '20261231'));

  it('invalid manual time blocks logging instead of using the current time', () => {
    const T = openLog();
    T.run('toggleTimeOvr()'); T.set('inManualTime', '25:99'); T.run('onManualTimeInput()');
    T.log('DL1ABC');
    assert.equal(T.run('_current.qsos.length'), 0);
    T.set('inManualTime', '9:05'); T.run('onManualTimeInput()'); T.log('DL1ABC');
    assert.equal(T.qsos()[0].utcTime, '0905');
  });
  it('override with an invalid entry can still be switched off', () => {
    const T = openLog();
    T.run('toggleTimeOvr()'); T.set('inManualTime', '9'); T.run('onManualTimeInput();toggleTimeOvr()');
    T.log('DL1ABC');
    assert.equal(T.qsos().length, 1);
  });
  it('edit: 9:05 is saved as 0905', () => {
    const T = openLog([qso('q1', 'DL1ABC', 'JN58aa')]);
    T.edit('q1', { editUtcTime: '9:05' });
    assert.equal(T.qsos()[0].utcTime, '0905');
  });
  for (const [f, v] of [['editUtcTime', '25:99'], ['editUtcTime', '9:5'], ['editUtcDate', '20260231'], ['editUtcDate', '2026']])
    it(`edit: ${f}=${v} is refused and the QSO stays as it was`, () => {
      const T = openLog([qso('q1', 'DL1ABC', 'JN58aa')]);
      T.edit('q1', { inCall: 'DL1XYZ', [f]: v });
      assert.equal(T.qsos()[0].call, 'DL1ABC');
      assert.equal(T.run('_editingQso._id'), 'q1');
    });
});

describe('mode and RST after an edit', () => {
  const start = () => {
    const T = openLog([qso('q1', 'DL1ABC', 'JN58aa', { mode: 'CW', rstS: '579', rstR: '559' }), qso('q2', 'OE5XYZ', 'JN78aa', { mode: 'FM' })]);
    T.set('inMode', 'SSB'); T.set('inRstS', '59'); T.set('inRstR', '59');
    return T;
  };
  const form = T => [T.els.inMode.value, T.els.inRstS.value, T.els.inRstR.value].join();
  it('restored after saving', () => { const T = start(); T.edit('q1'); assert.equal(form(T), 'SSB,59,59'); assert.equal(T.qsos()[0].rstS, '579'); });
  it('restored after cancelling', () => { const T = start(); T.run(`editQso('q1');cancelEdit()`); assert.equal(form(T), 'SSB,59,59'); });
  it('restored after going from one edit straight to another', () => {
    const T = start(); T.run(`editQso('q1');editQso('q2');cancelEdit()`); assert.equal(form(T), 'SSB,59,59');
  });
  it('without an edit the chosen mode stays for the next QSO', () => {
    const T = start(); T.set('inMode', 'CW'); T.run('resetForm()'); assert.equal(T.els.inMode.value, 'CW');
  });
});

describe('bands in setup', () => {
  const check = (bands, editing = true) => {
    const T = openLog([qso('q1', 'DL1ABC', 'JN58aa')]);
    T.run(`_editingExisting=${editing}`);
    return T.run(`JSON.stringify(checkBands(${JSON.stringify(bands.map(band => ({ band })))}))`);
  };
  it('same band twice → refused', () => assert.match(check(['2m', '70cm', '2m']), /errDupBand.*2m/));
  it('band with QSOs replaced by another → refused', () => assert.match(check(['70cm']), /errBandMissing.*2m/));
  it('all bands with QSOs present → accepted', () => assert.equal(check(['23cm', '2m']), 'null'));
  it('new log is not compared with the open one', () => assert.equal(check(['70cm'], false), 'null'));
});

describe('backup with hand-made content', () => {
  const X = '<img src=x onerror=alert(1)>';
  const bk = (q = {}, s = {}) => ({ app: 'vhf-logger', v: 1, sessions: [{ ...sess('a', [{ ...qso('q1', 'DL1ABC', 'JN58aa'), ...q }]), ...s }] });
  it('serials and azimuth become numbers', () => {
    const q = validateBackup(bk({ nrS: X, nrR: '7' + X, brg: X, qrb: X }))[0].qsos[0];
    assert.equal(q.nrS, 0); assert.equal(q.nrR, 7); assert.equal(q.brg, null); assert.equal(q.qrb, 0);
  });
  it('band that could break out of an attribute is refused', () => {
    assert.equal(validateBackup(bk({ band: "2m');alert(1)//" })), null);
    assert.equal(validateBackup(bk({}, { bands: [{ band: "2m');alert(1)//" }] })), null);
  });
  it('every band of the logger is accepted', () => {
    const bands = vm.runInContext('BAND_OPTS.map(o=>o.band).join()', ctx).split(',').map(band => ({ band }));
    assert.ok(validateBackup(bk({}, { bands })));
  });
  it('missing time does not break the table', () => {
    const q = validateBackup(bk({ utcDate: undefined, utcTime: undefined }))[0].qsos[0];
    assert.equal(q.utcDate, ''); assert.equal(q.utcTime, '');
  });
  it('content already in storage is escaped when shown', () => {
    const T = openLog([qso('q1', X, X, { nrS: X, nrR: X, brg: X, mode: X, rstS: X, rstR: X, utcDate: X, utcTime: X })],
      { bands: [{ band: '2m', freq: X, power: X, antH: X, antHASL: X, antenna: X }], contest: X });
    T.run('renderTable();renderBandTabs();showHome()');
    for (const [id, el] of Object.entries(T.els)) assert.ok(!el.innerHTML.includes('<img'), id);
    assert.ok(T.els.tBody.innerHTML.includes('&lt;img'));
  });
});

describe('service worker', () => {
  const boot = () => {
    const mk = () => ({ d: new Map(), async match(r) { return this.d.get(r.url); }, async put(r, v) { this.d.set(r.url, v); }, async addAll() {}, async add() {} });
    const all = new Map(), on = {};
    const caches = { all, keys: async () => [...all.keys()], delete: async k => all.delete(k),
      open: async k => { if (!all.has(k)) all.set(k, mk()); return all.get(k); },
      match: async r => { for (const c of all.values()) { const m = await c.match(r); if (m) return m; } } };
    const c = vm.createContext({ caches, URL, Response, fetch: async () => ({ ok: true, clone: () => 'net', from: 'net' }),
      self: { addEventListener: (n, f) => { on[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, location: { origin: 'https://x.test' } } });
    vm.runInContext(fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf-8'), c);
    const fire = async (n, e = {}) => { let p; on[n]({ ...e, waitUntil: x => { p = x; }, respondWith: x => { p = x; } }); return p; };
    return { caches, fire, name: vm.runInContext('CACHE', c) };
  };
  it('activate removes only old logger caches', async () => {
    const { caches, fire, name } = boot();
    for (const k of ['vhf-logger-v1.6', 'other-project-v2', name]) await caches.open(k);
    await fire('activate');
    assert.deepEqual([...caches.all.keys()].sort(), ['other-project-v2', name].sort());
  });
  it('does not serve files from another project\'s cache', async () => {
    const { caches, fire } = boot();
    const request = { method: 'GET', url: 'https://x.test/a.js' };
    await (await caches.open('other-project-v2')).put(request, 'foreign');
    assert.equal((await fire('fetch', { request })).from, 'net');
    assert.equal(await fire('fetch', { request }), 'net', 'second time from own cache');
  });
});
