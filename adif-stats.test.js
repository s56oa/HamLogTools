'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');

// ─── sandbox setup ───────────────────────────────────────────────
const html = fs.readFileSync('./adif-stats.html', 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if(!scriptMatch) throw new Error('No <script> block found in adif-stats.html');

function makeMockEl() {
  return {
    textContent:'', innerHTML:'', value:'',
    style:{ display:'' },
    dataset:{ theme:'dark' },
    classList:{ add(){}, remove(){}, toggle(){} },
    addEventListener(){},
    click(){},
  };
}

const ctx = vm.createContext({
  localStorage:{ getItem:()=>null, setItem:()=>{} },
  document:{
    getElementById:()=> makeMockEl(),
    documentElement:{ dataset:{}, lang:'' },
    styleSheets:[],
    addEventListener(){},
  },
  URL:{ createObjectURL:()=>'blob:x', revokeObjectURL:()=>{} },
  Blob: class Blob { constructor(p){ this._parts=p; } },
  setTimeout:()=>{},
  clearTimeout:()=>{},
  console,
});
vm.runInContext(scriptMatch[1], ctx);

const {
  lookupCall,
  normBand, normMode,
  locToLatLon, haversine,
  parseADIF,
  computeStats,
  fmtDate, fmtMonth,
  htmlEsc,
  svgHBar, svgVBar,
  t,
} = ctx;

// Expose let-scoped vm vars for applyFilters tests
vm.runInContext(`
  globalThis._getFiltered = () => _filtered;
  globalThis._setQsos = q => { _qsos = q; };
`, ctx);

const { _qrbColor, _qsoGradColor, _modeColor, _dominantMode } = ctx;

// Helper: calls the real applyFilters in the vm with the given qsos and filter values
function runApplyFilters(qsos, {band='', mode='', from='', to=''} = {}) {
  ctx._setQsos(qsos);
  const origGet = ctx.document.getElementById;
  ctx.document.getElementById = id => {
    const vals = {fBand:band, fMode:mode, fFrom:from, fTo:to};
    return id in vals ? {value: vals[id]} : origGet(id);
  };
  vm.runInContext('applyFilters()', ctx);
  ctx.document.getElementById = origGet;
  return ctx._getFiltered();
}

// ─── ADIF test fixture helper ─────────────────────────────────────
function adif(fields, withEoh=true) {
  const hdr = withEoh ? 'Test log\n<EOH>\n' : '';
  let rec = '';
  for(const [tag, val] of Object.entries(fields))
    rec += `<${tag}:${String(val).length}>${val} `;
  return hdr + rec + '<EOR>';
}

// ─────────────────────────────────────────────────────────────────
describe('lookupCall', () => {
  it('Slovenia S5', () => {
    const r = lookupCall('S59DGO');
    assert.equal(r.country, 'Slovenia');
    assert.equal(r.cont, 'EU');
  });
  it('Germany DL', () => {
    const r = lookupCall('DL1ABC');
    assert.equal(r.country, 'Germany');
    assert.equal(r.cont, 'EU');
  });
  it('USA K-prefix', () => {
    const r = lookupCall('K1TTT');
    assert.equal(r.country, 'United States');
    assert.equal(r.cont, 'NA');
  });
  it('Japan JA', () => {
    const r = lookupCall('JA1ZLO');
    assert.equal(r.country, 'Japan');
    assert.equal(r.cont, 'AS');
  });
  it('Russia EU (digit 3)', () => {
    const r = lookupCall('RA3XYZ');
    assert.equal(r.country, 'Russia');
    assert.equal(r.cont, 'EU');
  });
  it('Russia Asiatic (digit 9)', () => {
    const r = lookupCall('UA9ABC');
    assert.equal(r.cont, 'AS');
  });
  it('Russia Asiatic (digit 0)', () => {
    const r = lookupCall('RZ0ABC');
    assert.equal(r.cont, 'AS');
  });
  it('/P suffix stripped', () => {
    const r = lookupCall('S59DGO/P');
    assert.equal(r.country, 'Slovenia');
  });
  it('OE/prefix notation', () => {
    const r = lookupCall('OE/S59DGO');
    assert.equal(r.country, 'Austria');
  });
  it('unknown call returns Unknown/?', () => {
    const r = lookupCall('Q1ABC');
    assert.equal(r.country, 'Unknown');
    assert.equal(r.cont, '?');
  });
  it('empty string returns Unknown', () => {
    const r = lookupCall('');
    assert.equal(r.country, 'Unknown');
  });
  it('lowercase input normalised', () => {
    const r = lookupCall('s59dgo');
    assert.equal(r.country, 'Slovenia');
  });
  it('Alaska KL — DXCC override', () => {
    const r = lookupCall('KL7ABC');
    assert.equal(r.country, 'Alaska');
    assert.equal(r.cont, 'NA');
  });
  it('Azores CU — DXCC override', () => {
    const r = lookupCall('CU3ABC');
    assert.equal(r.country, 'Azores');
    assert.equal(r.cont, 'EU');
  });
  it('Corsica TK — DXCC override', () => {
    const r = lookupCall('TK1ABC');
    assert.equal(r.country, 'Corsica');
    assert.equal(r.cont, 'EU');
  });
  it('Malta 9H — DXCC override', () => {
    const r = lookupCall('9H1ABC');
    assert.equal(r.country, 'Malta');
    assert.equal(r.cont, 'EU');
  });
  it('Kaliningrad UA2 — DXCC override', () => {
    const r = lookupCall('UA2ABC');
    assert.equal(r.country, 'Kaliningrad');
    assert.equal(r.cont, 'EU');
  });
});

// ─────────────────────────────────────────────────────────────────
describe('normBand', () => {
  it('uppercase → lowercase', () => assert.equal(normBand('2M'), '2m'));
  it('mixed case', ()         => assert.equal(normBand('40M'), '40m'));
  it('trims spaces', ()       => assert.equal(normBand('  20m  '), '20m'));
  it('empty → empty', ()      => assert.equal(normBand(''), ''));
  it('null → empty', ()       => assert.equal(normBand(null), ''));
});

describe('normMode', () => {
  it('mode only', ()           => assert.equal(normMode('SSB',''), 'SSB'));
  it('submode wins', ()        => assert.equal(normMode('DIGI','FT8'), 'FT8'));
  it('FT4 submode', ()         => assert.equal(normMode('DIGI','FT4'), 'FT4'));
  it('both empty → empty', ()  => assert.equal(normMode('',''), ''));
  it('mode uppercased', ()     => assert.equal(normMode('cw',''), 'CW'));
});

// ─────────────────────────────────────────────────────────────────
describe('locToLatLon', () => {
  it('JN65 lat correct', () => {
    const [lat] = locToLatLon('JN65');
    assert.equal(lat, 45.5);
  });
  it('JN65 lon correct', () => {
    const [, lon] = locToLatLon('JN65');
    assert.equal(lon, 13);
  });
  it('null input → null', ()   => assert.equal(locToLatLon(null), null));
  it('too short → null', ()    => assert.equal(locToLatLon('JN'), null));
  it('6-char → centre of the subsquare', () => {
    const [lat, lon] = locToLatLon('JN76ar');
    assert.ok(Math.abs(lat - (46 + 17/24 + 1/48)) < 1e-9);
    assert.ok(Math.abs(lon - (14 + 1/24)) < 1e-9);
  });
  it('case does not matter', () => assert.equal(locToLatLon('jn76AR').join(), locToLatLon('JN76ar').join()));
  it('invalid subsquare → centre of the square', () => assert.equal(locToLatLon('JN76ZZ').join(), locToLatLon('JN76').join()));
  it('not a locator → null', () => { for(const x of ['ZZ99','12AB','JNAB','']) assert.equal(locToLatLon(x), null); });
});

// ─────────────────────────────────────────────────────────────────
describe('haversine', () => {
  it('same locator → 0', () => {
    assert.equal(haversine('JN65', 'JN65'), 0);
  });
  it('different locators > 0', () => {
    assert.ok(haversine('JN65', 'JN75') > 0);
  });
  it('transatlantic > 6000 km', () => {
    const d = haversine('JN65', 'FN20');
    assert.ok(d > 6000, `expected >6000, got ${d}`);
  });
  it('invalid loc1 → 0', () => {
    assert.equal(haversine('XX', 'JN65'), 0);
  });
  it('null → 0', () => {
    assert.equal(haversine(null, 'JN65'), 0);
  });
});

// ─────────────────────────────────────────────────────────────────
describe('parseADIF — basic extraction', () => {
  it('extracts CALL', () => {
    const q = parseADIF(adif({CALL:'S59DGO',BAND:'2m',MODE:'SSB'}), 'test.adi');
    assert.equal(q.length, 1);
    assert.equal(q[0].call, 'S59DGO');
  });
  it('extracts band (lowercased)', () => {
    const q = parseADIF(adif({CALL:'DL1ABC',BAND:'40M',MODE:'CW'}), 'f.adi');
    assert.equal(q[0].band, '40m');
  });
  it('extracts mode uppercased', () => {
    const q = parseADIF(adif({CALL:'G3XYZ',BAND:'20m',MODE:'ssb'}), 'f.adi');
    assert.equal(q[0].mode, 'SSB');
  });
  it('submode overrides mode', () => {
    const q = parseADIF(adif({CALL:'F5XX',BAND:'20m',MODE:'DIGI',SUBMODE:'FT8'}), 'f.adi');
    assert.equal(q[0].mode, 'FT8');
  });
  it('src set to filename', () => {
    const q = parseADIF(adif({CALL:'OK1AB',BAND:'2m',MODE:'SSB'}), 'mylog.adi');
    assert.equal(q[0].src, 'mylog.adi');
  });
  it('skips record without CALL', () => {
    const txt = adif({BAND:'2m',MODE:'SSB'}, true);
    const q = parseADIF(txt, 'f.adi');
    assert.equal(q.length, 0);
  });
  it('multiple records', () => {
    const r1 = adif({CALL:'S59DGO',BAND:'2m',MODE:'SSB'}, false);
    const r2 = adif({CALL:'DL1ABC',BAND:'40m',MODE:'CW'}, false);
    const q = parseADIF('test\n<EOH>\n' + r1 + '\n' + r2, 'f.adi');
    assert.equal(q.length, 2);
  });
  it('no EOH (headerless ADIF)', () => {
    const q = parseADIF(adif({CALL:'PA3ABC',BAND:'20m',MODE:'FT8'}, false), 'f.adi');
    assert.equal(q.length, 1);
    assert.equal(q[0].call, 'PA3ABC');
  });
  it('case-insensitive tags', () => {
    const txt = 'log\n<EOH>\n<call:6>OM3ABC <band:3>20m <mode:3>SSB <eor>';
    const q = parseADIF(txt, 'f.adi');
    assert.equal(q[0].call, 'OM3ABC');
    assert.equal(q[0].band, '20m');
  });
});

describe('parseADIF — date/time/QRB', () => {
  it('date YYYYMMDD stored', () => {
    const q = parseADIF(adif({CALL:'SP5X',BAND:'20m',MODE:'SSB',QSO_DATE:'20240315'}), 'f.adi');
    assert.equal(q[0].date, '20240315');
  });
  it('ISO date (dashes) stripped', () => {
    const q = parseADIF(adif({CALL:'SP5X',BAND:'20m',MODE:'SSB',QSO_DATE:'2024-03-15'}), 'f.adi');
    assert.equal(q[0].date, '20240315');
  });
  it('short date stored as empty', () => {
    const q = parseADIF(adif({CALL:'SP5X',BAND:'20m',MODE:'SSB',QSO_DATE:'2024'}), 'f.adi');
    assert.equal(q[0].date, '');
  });
  it('time HHMMSS truncated to HHMM', () => {
    const q = parseADIF(adif({CALL:'YO8X',BAND:'2m',MODE:'SSB',TIME_ON:'143000'}), 'f.adi');
    assert.equal(q[0].time, '1430');
  });
  it('time HHMM kept', () => {
    const q = parseADIF(adif({CALL:'YO8X',BAND:'2m',MODE:'SSB',TIME_ON:'1430'}), 'f.adi');
    assert.equal(q[0].time, '1430');
  });
  it('DISTANCE field used as qrb', () => {
    const q = parseADIF(adif({CALL:'VE3X',BAND:'20m',MODE:'SSB',DISTANCE:'7542'}), 'f.adi');
    assert.equal(q[0].qrb, 7542);
  });
  it('GRIDSQUARE+MY_GRIDSQUARE → haversine qrb', () => {
    const q = parseADIF(adif({
      CALL:'DL5X',BAND:'2m',MODE:'SSB',
      GRIDSQUARE:'JN75',MY_GRIDSQUARE:'JN65',
    }), 'f.adi');
    assert.ok(q[0].qrb > 0, 'expected qrb > 0 from haversine');
  });
  it('DISTANCE takes priority over grid calc', () => {
    const q = parseADIF(adif({
      CALL:'DL5X',BAND:'2m',MODE:'SSB',
      DISTANCE:'999',GRIDSQUARE:'JN75',MY_GRIDSQUARE:'JN65',
    }), 'f.adi');
    assert.equal(q[0].qrb, 999);
  });
});

describe('parseADIF — country/cont', () => {
  it('Slovenia call → country Slovenia', () => {
    const q = parseADIF(adif({CALL:'S56OA',BAND:'2m',MODE:'SSB'}), 'f.adi');
    assert.equal(q[0].country, 'Slovenia');
    assert.equal(q[0].cont, 'EU');
  });
  it('JA → Japan / AS', () => {
    const q = parseADIF(adif({CALL:'JA1ZLO',BAND:'20m',MODE:'CW'}), 'f.adi');
    assert.equal(q[0].cont, 'AS');
  });
  it('unknown → Unknown/?', () => {
    const q = parseADIF(adif({CALL:'Q1ABC',BAND:'20m',MODE:'SSB'}), 'f.adi');
    assert.equal(q[0].country, 'Unknown');
    assert.equal(q[0].cont, '?');
  });
});

// ─────────────────────────────────────────────────────────────────
describe('computeStats — overview', () => {
  function makeQso(o) {
    return Object.assign(
      {call:'S59DGO',band:'2m',mode:'SSB',date:'20240315',time:'1430',
       qrb:0,country:'Slovenia',cont:'EU',grid:'',myGrid:'',src:'f.adi'}, o);
  }

  it('empty array → total 0', () => {
    const s = computeStats([]);
    assert.equal(s.total, 0);
    assert.equal(s.calls.size, 0);
  });
  it('counts total', () => {
    const s = computeStats([makeQso(), makeQso({call:'DL1ABC',country:'Germany'})]);
    assert.equal(s.total, 2);
  });
  it('unique calls (same call twice = 1)', () => {
    const s = computeStats([makeQso(), makeQso()]);
    assert.equal(s.calls.size, 1);
  });
  it('dates set tracks unique dates', () => {
    const s = computeStats([
      makeQso({date:'20240315'}),
      makeQso({date:'20240316'}),
      makeQso({date:'20240315'}),
    ]);
    assert.equal(s.dates.size, 2);
  });
  it('bestDX tracks maximum qrb', () => {
    const s = computeStats([
      makeQso({call:'DL1ABC',qrb:500}),
      makeQso({call:'JA1ZLO',qrb:9200}),
      makeQso({call:'F5XX',qrb:1200}),
    ]);
    assert.equal(s.bestDX.call, 'JA1ZLO');
    assert.equal(s.bestDX.qrb, 9200);
  });
  it('firstDate / lastDate', () => {
    const s = computeStats([
      makeQso({date:'20240315'}),
      makeQso({date:'20230101'}),
      makeQso({date:'20240630'}),
    ]);
    assert.equal(s.firstDate, '20230101');
    assert.equal(s.lastDate, '20240630');
  });
  it('countries only counts known', () => {
    const s = computeStats([
      makeQso({country:'Slovenia'}),
      makeQso({country:'Unknown'}),
      makeQso({country:'Germany'}),
    ]);
    assert.equal(s.countries.size, 2);
  });
});

describe('computeStats — aggregates', () => {
  function q(call, band, mode, date, time, cont, country, qrb=0) {
    return {call,band,mode,date,time,cont,country,qrb,grid:'',myGrid:'',src:'f.adi'};
  }

  it('byBand counts', () => {
    const s = computeStats([
      q('A','2m','SSB','20240101','1200','EU','Slovenia'),
      q('B','2m','SSB','20240101','1201','EU','Slovenia'),
      q('C','20m','CW', '20240101','1202','EU','Germany'),
    ]);
    assert.equal(s.byBand.get('2m').qso, 2);
    assert.equal(s.byBand.get('20m').qso, 1);
  });
  it('byBand unique calls', () => {
    const s = computeStats([
      q('DL1','2m','SSB','20240101','1200','EU','Germany'),
      q('DL1','2m','CW', '20240101','1201','EU','Germany'),
      q('DL2','2m','SSB','20240101','1202','EU','Germany'),
    ]);
    assert.equal(s.byBand.get('2m').calls.size, 2);
  });
  it('byBand bestDX', () => {
    const s = computeStats([
      q('A','2m','SSB','20240101','1200','EU','Slovenia',500),
      q('B','2m','SSB','20240101','1201','EU','Slovenia',800),
    ]);
    assert.equal(s.byBand.get('2m').bestDX, 800);
  });
  it('byMode counts', () => {
    const s = computeStats([
      q('A','2m','SSB','20240101','1200','EU','Slovenia'),
      q('B','2m','CW', '20240101','1201','EU','Slovenia'),
      q('C','2m','CW', '20240101','1202','EU','Slovenia'),
    ]);
    assert.equal(s.byMode.get('SSB').qso, 1);
    assert.equal(s.byMode.get('CW').qso, 2);
  });
  it('byCont countries set', () => {
    const s = computeStats([
      q('DL1','2m','SSB','20240101','1200','EU','Germany'),
      q('OK1','2m','SSB','20240101','1201','EU','Czech Republic'),
      q('SP1','2m','SSB','20240101','1202','EU','Poland'),
    ]);
    assert.equal(s.byCont.get('EU').countries.size, 3);
  });
  it('byHour increments correct slot', () => {
    const s = computeStats([
      q('A','2m','SSB','20240101','1430','EU','Slovenia'),
      q('B','2m','SSB','20240101','1445','EU','Slovenia'),
      q('C','2m','SSB','20240101','0900','EU','Slovenia'),
    ]);
    assert.equal(s.byHour[14], 2);
    assert.equal(s.byHour[9],  1);
    assert.equal(s.byHour[0],  0);
  });
  it('byMonth groups correctly', () => {
    const s = computeStats([
      q('A','2m','SSB','20240315','1200','EU','Slovenia'),
      q('B','2m','SSB','20240320','1200','EU','Slovenia'),
      q('C','2m','SSB','20240401','1200','EU','Slovenia'),
    ]);
    assert.equal(s.byMonth.get('202403'), 2);
    assert.equal(s.byMonth.get('202404'), 1);
  });
  it('topCalls sorted', () => {
    const s = computeStats([
      q('DL1','2m','SSB','20240101','1200','EU','Germany'),
      q('DL1','2m','SSB','20240101','1201','EU','Germany'),
      q('OK1','2m','SSB','20240101','1202','EU','Czech Republic'),
    ]);
    const sorted = [...s.topCalls.entries()].sort((a,b)=>b[1]-a[1]);
    assert.equal(sorted[0][0], 'DL1');
    assert.equal(sorted[0][1], 2);
  });
  it('unknown cont not counted in byCont', () => {
    const s = computeStats([
      q('ZZ9','2m','SSB','20240101','1200','?','Unknown'),
    ]);
    assert.equal(s.byCont.size, 0);
  });
});

// ─────────────────────────────────────────────────────────────────
describe('applyFilters', () => {
  function q(call, date, band='2m', mode='SSB') {
    return {call, band, mode, date, time:'1200',
            cont:'EU', country:'Slovenia', qrb:0, grid:'', myGrid:'', src:'f.adi'};
  }

  it('QSO without date excluded when from is set', () => {
    const res = runApplyFilters([q('A',''), q('B','20240315')], {from:'20240101'});
    assert.equal(res.length, 1);
    assert.equal(res[0].call, 'B');
  });
  it('QSO without date excluded when to is set', () => {
    const res = runApplyFilters([q('A',''), q('B','20240315')], {to:'20241231'});
    assert.equal(res.length, 1);
    assert.equal(res[0].call, 'B');
  });
  it('QSO in range passes', () => {
    const res = runApplyFilters([q('A','20240315')], {from:'20240101', to:'20241231'});
    assert.equal(res.length, 1);
  });
  it('QSO before from excluded', () => {
    const res = runApplyFilters([q('A','20231201')], {from:'20240101'});
    assert.equal(res.length, 0);
  });
  it('QSO after to excluded', () => {
    const res = runApplyFilters([q('A','20250101')], {to:'20241231'});
    assert.equal(res.length, 0);
  });
  it('no filter passes all', () => {
    const res = runApplyFilters([q('A','20240315'), q('B','')]);
    assert.equal(res.length, 2);
  });
  it('band filter matches exact band', () => {
    const res = runApplyFilters([q('A','20240101','2m'), q('B','20240101','70cm')], {band:'2m'});
    assert.equal(res.length, 1);
    assert.equal(res[0].call, 'A');
  });
  it('band filter empty passes all bands', () => {
    const res = runApplyFilters([q('A','20240101','2m'), q('B','20240101','70cm')]);
    assert.equal(res.length, 2);
  });
  it('mode filter matches exact mode', () => {
    const res = runApplyFilters([q('A','20240101','2m','SSB'), q('B','20240101','2m','CW')], {mode:'CW'});
    assert.equal(res.length, 1);
    assert.equal(res[0].call, 'B');
  });
  it('band and mode filters combined', () => {
    const res = runApplyFilters([
      q('A','20240101','2m','SSB'), q('B','20240101','2m','CW'), q('C','20240101','70cm','CW'),
    ], {band:'2m', mode:'CW'});
    assert.equal(res.length, 1);
    assert.equal(res[0].call, 'B');
  });
});

describe('fmtDate', () => {
  it('YYYYMMDD → DD.MM.YYYY', () => assert.equal(fmtDate('20240315'), '15.03.2024'));
  it('another date',           () => assert.equal(fmtDate('20001231'), '31.12.2000'));
  it('empty → empty',          () => assert.equal(fmtDate(''), ''));
  it('short → returned as-is', () => assert.equal(fmtDate('2024'), '2024'));
});

describe('fmtMonth', () => {
  it('202403 → 03/2024', () => assert.equal(fmtMonth('202403'), '03/2024'));
  it('202412 → 12/2024', () => assert.equal(fmtMonth('202412'), '12/2024'));
  it('empty → empty',    () => assert.equal(fmtMonth(''), ''));
});

// ─────────────────────────────────────────────────────────────────
describe('htmlEsc', () => {
  it('& → &amp;',  () => assert.equal(htmlEsc('&'), '&amp;'));
  it('< → &lt;',   () => assert.equal(htmlEsc('<'), '&lt;'));
  it('> → &gt;',   () => assert.equal(htmlEsc('>'), '&gt;'));
  it('" → &quot;', () => assert.equal(htmlEsc('"'), '&quot;'));
  it('safe text unchanged', () => assert.equal(htmlEsc('hello'), 'hello'));
  it('XSS payload escaped', () => {
    const r = htmlEsc('<script>alert(1)</script>');
    assert.ok(!r.includes('<script>'));
  });
  it('number converted to string', () => assert.equal(htmlEsc(42), '42'));
});

// ─────────────────────────────────────────────────────────────────
describe('svgHBar', () => {
  it('empty items → no <svg>', () => {
    const r = svgHBar([]);
    assert.ok(!r.includes('<svg'), 'should not contain svg for empty data');
  });
  it('single item → contains <svg>', () => {
    const r = svgHBar([{label:'2m', val:10}]);
    assert.ok(r.includes('<svg'));
  });
  it('items produce <rect> bars', () => {
    const r = svgHBar([{label:'2m',val:10},{label:'40m',val:5}]);
    assert.ok(r.includes('<rect'));
  });
  it('labels appear in output', () => {
    const r = svgHBar([{label:'testband',val:7}]);
    assert.ok(r.includes('testband'));
  });
  it('zero val produces no <rect>', () => {
    const r = svgHBar([{label:'6m',val:0},{label:'2m',val:10}]);
    // only non-zero items get bars (bw>0 guard)
    const rects = (r.match(/<rect/g)||[]).length;
    assert.equal(rects, 1);
  });
  it('colorFn applied', () => {
    const r = svgHBar([{label:'EU',val:5,cont:'EU'}], it => '#ff0000');
    assert.ok(r.includes('#ff0000'));
  });
});

describe('svgVBar', () => {
  it('empty items → no <svg>', () => {
    const r = svgVBar([]);
    assert.ok(!r.includes('<svg'));
  });
  it('items → contains <svg>', () => {
    const r = svgVBar([{label:'01',val:5},{label:'02',val:3}]);
    assert.ok(r.includes('<svg'));
  });
  it('all-zero values → no <rect>', () => {
    const items = Array.from({length:4},(_,i)=>({label:String(i),val:0}));
    const r = svgVBar(items);
    assert.ok(!r.includes('<rect'), 'zero values should not produce bars');
  });
  it('24-item hour chart renders', () => {
    const items = Array.from({length:24},(_,i)=>({label:String(i).padStart(2,'0'),val:i*2}));
    const r = svgVBar(items,'var(--accent3)',580);
    assert.ok(r.includes('<svg'));
    assert.ok(r.includes('<rect'));
  });
  it('short bar (val>0, height<14) shows value above bar in muted color', () => {
    // max=100, val=1 → bh = round(1/100*80) = 1 → short bar
    const items = [{label:'<500',val:1},{label:'big',val:100}];
    const r = svgVBar(items,'var(--accent2)',280);
    assert.ok(r.includes('var(--muted)'), 'short bar should use muted fill for above-bar label');
  });
  it('zero-val bar has no value label', () => {
    const items = [{label:'none',val:0},{label:'some',val:5}];
    const r = svgVBar(items);
    // only 1 value label (for val=5), not for val=0
    const textMatches = (r.match(/>0</g)||[]).length + (r.match(/>5</g)||[]).length;
    assert.ok(r.includes('>5<'), 'val=5 should have label');
    assert.ok(!r.includes('>0<'), 'val=0 should not have label');
  });
  it('null color produces fill="null" (documented trap)', () => {
    const r = svgVBar([{label:'a',val:5}], null, 280);
    assert.ok(r.includes('fill="null"'), 'null color should produce literal fill="null"');
  });
});

// ─────────────────────────────────────────────────────────────────
describe('color helpers', () => {
  describe('_qrbColor', () => {
    it('≤100 km → first band color', () => {
      assert.equal(_qrbColor(50),  _qrbColor(100));
    });
    it('boundary: 100 km falls in first band', () => {
      const c100 = _qrbColor(100);
      const c101 = _qrbColor(101);
      assert.notEqual(c100, c101);
    });
    it('returns a string starting with #', () => {
      assert.ok(_qrbColor(300).startsWith('#'));
    });
    it('all 8 bands return distinct colors', () => {
      const colors = [50,150,250,350,450,550,650,800].map(_qrbColor);
      assert.equal(new Set(colors).size, 8);
    });
  });

  describe('_qsoGradColor', () => {
    it('returns a CSS hsl() string', () => {
      assert.ok(_qsoGradColor(5, 10).startsWith('hsl('));
    });
    it('maxQso=1 → ratio=1, full-saturation color', () => {
      const c = _qsoGradColor(1, 1);
      assert.ok(c.includes('80%'), 'saturation at max');
    });
    it('lower count is lighter than higher count', () => {
      const low  = _qsoGradColor(1,  100);
      const high = _qsoGradColor(99, 100);
      // lightness is embedded as "XX%" — parse it
      const L = s => parseInt(s.match(/,(\d+)%\)/)[1]);
      assert.ok(L(low) > L(high), 'low count should be lighter');
    });
  });

  describe('_modeColor', () => {
    it('SSB → blue family', () => assert.equal(_modeColor('SSB'), '#4d9de0'));
    it('CW  → green family', () => assert.equal(_modeColor('CW'),  '#2ecc8a'));
    it('FM  → orange family', () => assert.equal(_modeColor('FM'),  '#f0a500'));
    it('FT8 → purple family', () => assert.equal(_modeColor('FT8'), '#a855f7'));
    it('unknown mode → fallback color', () => {
      const c = _modeColor('UNKNOWN');
      assert.ok(typeof c === 'string' && c.length > 0);
      assert.notEqual(c, _modeColor('SSB'));
    });
    it('lowercase input handled', () => assert.equal(_modeColor('ssb'), _modeColor('SSB')));
    it('empty string returns fallback', () => {
      const c = _modeColor('');
      assert.ok(typeof c === 'string' && c.length > 0);
    });
  });

  describe('_dominantMode', () => {
    it('returns mode with highest count', () => {
      const m = new Map([['SSB',5],['CW',2]]);
      assert.equal(_dominantMode(m), 'SSB');
    });
    it('single mode entry', () => {
      assert.equal(_dominantMode(new Map([['CW',3]])), 'CW');
    });
    it('empty map → empty string', () => {
      assert.equal(_dominantMode(new Map()), '');
    });
    it('null → empty string', () => {
      assert.equal(_dominantMode(null), '');
    });
  });
});

// ─────────────────────────────────────────────────────────────────
describe('I18N', () => {
  it('all keys have SL translation', () => {
    // S is a const — not in context, but t() closure wraps it
    // verify t() returns non-key strings for known keys
    const secOver = t('secOver');
    assert.ok(secOver.length > 0);
    assert.notEqual(secOver, 'secOver');
  });
  it('t() of unknown key returns the key', () => {
    assert.equal(t('__nonexistent__'), '__nonexistent__');
  });
  it('t() returns string for all section keys', () => {
    const keys = ['secOver','secBand','secMode','secCont','secCountry','secTime','secTop'];
    keys.forEach(k => {
      const v = t(k);
      assert.ok(typeof v === 'string' && v.length > 0, `key ${k} returned empty`);
    });
  });
  it('t() returns string for all stat card keys', () => {
    const keys = ['cTotal','cUniq','cCountries','cDays','cBestDX','cDateRange'];
    keys.forEach(k => {
      assert.ok(t(k).length > 0, `key ${k} empty`);
    });
  });
  it('t() returns string for new section keys', () => {
    const keys = ['secDxcc','secHeatmap','secBandHour','secQrb','dxccTotal','dxccCount','dxccProg','qrbRange','qrbNoData'];
    keys.forEach(k => {
      const v = t(k);
      assert.ok(typeof v === 'string' && v.length > 0, `key ${k} returned empty`);
      assert.notEqual(v, k, `key ${k} not translated`);
    });
  });
  it('hmapDow SL has 7 day abbreviations', () => {
    const parts = t('hmapDow').split('|');
    assert.equal(parts.length, 7);
    assert.equal(parts[0], 'Po');
    assert.equal(parts[6], 'Ne');
  });
  it('hmapMon SL has 12 month abbreviations', () => {
    const parts = t('hmapMon').split('|');
    assert.equal(parts.length, 12);
    assert.equal(parts[0], 'Jan');
    assert.equal(parts[11], 'Dec');
  });
  it('hmapMore key exists and is non-empty', () => {
    assert.ok(t('hmapMore').length > 0);
    assert.notEqual(t('hmapMore'), 'hmapMore');
  });
});

// ─────────────────────────────────────────────────────────────────
describe('computeStats — byDay', () => {
  function q(date) {
    return {call:'DL1',band:'20m',mode:'SSB',date,time:'1200',cont:'EU',country:'Germany',qrb:0,grid:'',myGrid:'',src:'f.adi'};
  }
  it('counts QSOs per day', () => {
    const s = computeStats([q('20240315'),q('20240315'),q('20240316')]);
    assert.equal(s.byDay.get('20240315'), 2);
    assert.equal(s.byDay.get('20240316'), 1);
  });
  it('empty date string not counted', () => {
    const s = computeStats([q('')]);
    assert.equal(s.byDay.size, 0);
  });
  it('three distinct days', () => {
    const s = computeStats([q('20240101'),q('20240201'),q('20240301')]);
    assert.equal(s.byDay.size, 3);
  });
});

// ─────────────────────────────────────────────────────────────────
describe('computeStats — byBandHour', () => {
  function q(band, time) {
    return {call:'DL1',band,mode:'SSB',date:'20240101',time,cont:'EU',country:'Germany',qrb:0,grid:'',myGrid:'',src:'f.adi'};
  }
  it('creates 24-element array per band', () => {
    const s = computeStats([q('20m','1430')]);
    assert.equal(s.byBandHour.get('20m').length, 24);
  });
  it('increments correct hour slot', () => {
    const s = computeStats([q('20m','1430'),q('20m','1459'),q('20m','0900')]);
    assert.equal(s.byBandHour.get('20m')[14], 2);
    assert.equal(s.byBandHour.get('20m')[9],  1);
    assert.equal(s.byBandHour.get('20m')[0],  0);
  });
  it('separate arrays per band', () => {
    const s = computeStats([q('20m','1200'),q('40m','1200')]);
    assert.ok(s.byBandHour.has('20m'));
    assert.ok(s.byBandHour.has('40m'));
    assert.equal(s.byBandHour.get('20m')[12], 1);
    assert.equal(s.byBandHour.get('40m')[12], 1);
  });
  it('skips QSOs with missing time — no band entry created', () => {
    const s = computeStats([q('20m','')]);
    assert.equal(s.byBandHour.has('20m'), false);
  });
});

// ─────────────────────────────────────────────────────────────────
describe('computeStats — byDxcc / byBandDxcc', () => {
  function q(call, band, country, cont='EU') {
    return {call,band,mode:'SSB',date:'20240101',time:'1200',cont,country,qrb:0,grid:'',myGrid:'',src:'f.adi'};
  }
  it('byDxcc counts unique DXCC entities', () => {
    const s = computeStats([
      q('DL1','20m','Germany'),
      q('OK1','20m','Czech Republic'),
      q('DL2','20m','Germany'),
    ]);
    assert.equal(s.byDxcc.size, 2);
  });
  it('byDxcc entry has qso count', () => {
    const s = computeStats([q('DL1','20m','Germany'),q('DL2','20m','Germany')]);
    assert.equal(s.byDxcc.get('Germany').qso, 2);
  });
  it('byDxcc entry tracks bands', () => {
    const s = computeStats([q('DL1','20m','Germany'),q('DL1','40m','Germany')]);
    assert.ok(s.byDxcc.get('Germany').bands.has('20m'));
    assert.ok(s.byDxcc.get('Germany').bands.has('40m'));
  });
  it('byBandDxcc: set of countries per band', () => {
    const s = computeStats([
      q('DL1','20m','Germany'),
      q('OK1','20m','Czech Republic'),
      q('F5XX','40m','France'),
    ]);
    assert.equal(s.byBandDxcc.get('20m').size, 2);
    assert.equal(s.byBandDxcc.get('40m').size, 1);
  });
  it('Unknown country excluded from byDxcc', () => {
    const s = computeStats([q('ZZ9','20m','Unknown','?')]);
    assert.equal(s.byDxcc.size, 0);
  });
});

// ─────────────────────────────────────────────────────────────────
describe('computeStats — qrbBuckets', () => {
  function q(qrb) {
    return {call:'DL1',band:'20m',mode:'SSB',date:'20240101',time:'1200',cont:'EU',country:'Germany',qrb,grid:'',myGrid:'',src:'f.adi'};
  }
  it('6 buckets in stats object', () => {
    const s = computeStats([]);
    assert.equal(s.qrbBuckets.length, 6);
  });
  it('<500 → bucket 0', () => {
    const s = computeStats([q(200), q(499)]);
    assert.equal(s.qrbBuckets[0], 2);
  });
  it('500-1000 → bucket 1', () => {
    const s = computeStats([q(500), q(999)]);
    assert.equal(s.qrbBuckets[1], 2);
  });
  it('1000-2000 → bucket 2', () => {
    const s = computeStats([q(1000), q(1999)]);
    assert.equal(s.qrbBuckets[2], 2);
  });
  it('2000-5000 → bucket 3', () => {
    const s = computeStats([q(2000), q(4999)]);
    assert.equal(s.qrbBuckets[3], 2);
  });
  it('5000-10000 → bucket 4', () => {
    const s = computeStats([q(5000), q(9999)]);
    assert.equal(s.qrbBuckets[4], 2);
  });
  it('≥10000 → bucket 5', () => {
    const s = computeStats([q(10000), q(15000)]);
    assert.equal(s.qrbBuckets[5], 2);
  });
  it('qrb=0 not bucketed', () => {
    const s = computeStats([q(0)]);
    assert.equal(s.qrbBuckets.reduce((a,b)=>a+b,0), 0);
  });
});

// ─────────────────────────────────────────────────────────────────
describe('computeStats — byGrid4', () => {
  function q(grid, call='DL1ABC', myGrid='') {
    return {call,band:'2m',mode:'SSB',date:'20240601',time:'1200',cont:'EU',country:'Germany',qrb:100,grid,myGrid,src:'f.adi'};
  }
  it('byGrid4 empty when no grid data', () => {
    const s = computeStats([q('')]);
    assert.equal(s.byGrid4.size, 0);
  });
  it('counts QSOs per 4-char field', () => {
    const s = computeStats([q('JN65vp'),q('JN65ab'),q('JO42aa')]);
    assert.equal(s.byGrid4.get('JN65').qso, 2);
    assert.equal(s.byGrid4.get('JO42').qso, 1);
  });
  it('unique calls per field', () => {
    const s = computeStats([q('JN65vp','DL1'),q('JN65ab','DL1'),q('JN65vp','OE5')]);
    assert.equal(s.byGrid4.get('JN65').calls.size, 2);
  });
  it('6-char squares tracked within 4-char entry', () => {
    // grid is uppercase as produced by buildQso
    const s = computeStats([q('JN65VP'),q('JN65VP'),q('JN65AB')]);
    const g = s.byGrid4.get('JN65');
    assert.equal(g.sq6.get('JN65VP'), 2);
    assert.equal(g.sq6.get('JN65AB'), 1);
    assert.equal(g.sq6.size, 2);
  });
  it('4-char-only grid (no 6-char) counted but sq6 empty', () => {
    const s = computeStats([q('JN65')]);
    assert.equal(s.byGrid4.get('JN65').qso, 1);
    assert.equal(s.byGrid4.get('JN65').sq6.size, 0);
  });
  it('grid shorter than 4 chars not counted', () => {
    const s = computeStats([q('JN')]);
    assert.equal(s.byGrid4.size, 0);
  });
  it('myGrid captured from first QSO with myGrid', () => {
    const s = computeStats([q('JN65VP','DL1',''),q('JO42AA','OE5','JN76HD')]);
    assert.equal(s.myGrid, 'JN76HD');
  });
  it('myGrid empty when no QSO has myGrid', () => {
    const s = computeStats([q('JN65VP','DL1','')]);
    assert.equal(s.myGrid, '');
  });
  it('multiple fields accumulated independently', () => {
    const s = computeStats([q('JN65VP'),q('KO12AB'),q('IO91AA')]);
    assert.equal(s.byGrid4.size, 3);
    assert.equal(s.byGrid4.get('KO12').qso, 1);
  });
  it('modes map initialised on first QSO', () => {
    const s = computeStats([q('JN65VP')]);
    assert.equal(typeof s.byGrid4.get('JN65').modes.get, 'function');
  });
  it('modes counted per field', () => {
    const qsos = [
      {...q('JN65VP'), mode:'SSB'},
      {...q('JN65AB'), mode:'SSB'},
      {...q('JN65VP'), mode:'CW'},
    ];
    const g = computeStats(qsos).byGrid4.get('JN65');
    assert.equal(g.modes.get('SSB'), 2);
    assert.equal(g.modes.get('CW'), 1);
  });
  it('modes independent across 4-char fields', () => {
    const qsos = [
      {...q('JN65VP'), mode:'SSB'},
      {...q('JO42AB'), mode:'CW'},
    ];
    const s = computeStats(qsos);
    assert.equal(s.byGrid4.get('JN65').modes.get('SSB'), 1);
    assert.equal(s.byGrid4.get('JO42').modes.get('CW'), 1);
    assert.ok(!s.byGrid4.get('JO42').modes.has('SSB'));
  });
});

describe('parseADIF — field length in bytes / CRLF inside values', () => {
  const tail = '<BAND:2>2m <MODE:3>SSB <QSO_DATE:8>20260101 <TIME_ON:4>1200 <GRIDSQUARE:6>JN76AB <EOR>';
  const rec  = (len, val, sep) => `x<EOH>\r\n<CALL:5>S50XX${sep}<NAME:${len}>${val}${sep}${tail}`;
  const bytes = s => Buffer.byteLength(s);
  const check = (txt, val) => {
    const q = parseADIF(txt, 'f')[0];
    assert.equal(q.band, '2m'); assert.equal(q.mode, 'SSB'); assert.equal(q.date, '20260101');
    assert.equal(q.grid, 'JN76AB');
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

describe('lookupCall — countries by prefix', () => {
  const check = (calls, country, cont) => it(`${calls} → ${country}`, () => {
    for(const c of calls.split(' ')) { const r = lookupCall(c); assert.equal(r.country, country, c); assert.equal(r.cont, cont, c); }
  });
  check('G3ABC M0ABC 2E0MDJ 2E1ABC GB2ABC GX3ABC M7ABC', 'England', 'EU');
  check('2W0PUT GW3ABC MC0ABC', 'Wales', 'EU');
  check('2M0ABC MM0ABC GM3ABC', 'Scotland', 'EU');
  check('2I0ABC GI3ABC', 'Northern Ireland', 'EU');
  check('LX1ABC', 'Luxembourg', 'EU');
  check('4O3A 4O/S59DGO', 'Montenegro', 'EU');
  check('ER1AB', 'Moldova', 'EU');
  check('T70A', 'San Marino', 'EU');
  check('3A2ABC', 'Monaco', 'EU');
  check('ZB2ABC', 'Gibraltar', 'EU');
  check('HF0SNF 3Z3Z SP1ABC', 'Poland', 'EU');
  check('5P5T OV1ABC', 'Denmark', 'EU');
  check('7S7V 8S0ABC SM5ABC', 'Sweden', 'EU');
  check('OP5Y OR6T OT4A', 'Belgium', 'EU');
  check('CR5M CT1ABC CQ7ABC', 'Portugal', 'EU');
  check('CR3ABC CT3ABC CQ9ABC CT9ABC', 'Madeira', 'AF');
  check('CU3ABC CR8ABC', 'Azores', 'EU');
  check('EA6ABC EB6ABC', 'Balearic Islands', 'EU');
  check('EA8ABC EC8ABC AM8ABC', 'Canary Islands', 'AF');
  check('SV9ABC SW9ABC J49ABC', 'Crete', 'EU');
  check('OH0ABC OG0ABC', 'Aland Islands', 'EU');
  check('UT5ABC U5WF', 'Ukraine', 'EU');
  check('4L1ABC', 'Georgia', 'AS');
  check('JY9ABC', 'Jordan', 'AS');
  check('BM2ABC BU2ABC BX5AA', 'Taiwan', 'AS');
  check('BG1ABC B1Z', 'China', 'AS');
  check('VR2ABC', 'Hong Kong', 'AS');
  check('4A1ABC 6D2X XE1ABC', 'Mexico', 'NA');
  check('YI1ABC', 'Iraq', 'AS');
  check('NP4A WP4X KP4AA', 'Puerto Rico', 'NA');
  check('KH6ABC NH6ABC WH7ABC KH7ABC', 'Hawaii', 'OC');
  check('KH7K', 'Kure Island', 'OC');
  check('AL7ABC NL7ABC WL7ABC', 'Alaska', 'NA');
  check('KG4ABC KG4A KC4ABC W1AW AA1A', 'United States', 'NA');
  check('KG4AB', 'Guantanamo Bay', 'NA');
  check('KC4USV KC4AAA', 'Antarctica', 'AN');
  check('ZW5B PY2ABC', 'Brazil', 'SA');
  check('9M6ABC', 'East Malaysia', 'OC');
  check('9M2ABC', 'Malaysia', 'AS');
  check('3DA0RU', 'Eswatini', 'AF');
  check('3D2ABC', 'Fiji', 'OC');
  check('UA8ABC R9ABC RX0ABC', 'Russia (Asiatic)', 'AS');
  check('R3ABC U1ABC RA6ABC R1ABC', 'Russia', 'EU');
  check('RA2FA R2FAB UA2KAA', 'Kaliningrad', 'EU');
  it('R2A is Moscow, not Kaliningrad', () => assert.equal(lookupCall('R2ABC').country, 'Russia'));
});

describe('PREFIX_DB — completeness', () => {
  // Series that ITU allocates to countries (2-character prefixes, without PJ, SS and VP, which are split between countries)
  const ITU = `AA-AZ BA-BZ CA-CZ DA-DZ EA-EZ FA-FZ GA-GZ HA-HE HG-HV HW-HZ IA-IZ JA-JZ KA-KZ LA-LZ MA-MZ NA-NZ OA-OZ PA-PI PK-PM PP-PZ RA-RZ
    SA-SR ST-SZ TA-TZ UA-UZ VA-VO VR VT-VZ WA-WZ XA-XZ YA-YZ ZA ZK-ZM ZP ZR-ZZ`;
  it('every letter series has a country', () => {
    const miss = [];
    for(const item of ITU.split(/\s+/)) {
      const [a, b = a] = item.split('-');
      for(let c = a.charCodeAt(1); c <= b.charCodeAt(1); c++) {
        const p = a[0] + String.fromCharCode(c);
        if(lookupCall(p + '1AA').country === 'Unknown') miss.push(p);
      }
    }
    assert.equal(miss.join(' '), '');
  });
  it('all callsigns of the crosscheck baseline are known', () => {
    const calls = Object.keys(JSON.parse(fs.readFileSync('./crosscheck-baseline.json', 'utf8')).c);
    assert.ok(calls.length > 1000);
    assert.equal(calls.filter(c => lookupCall(c).country === 'Unknown').join(' '), '');
  });
  it('every entry has a name and a continent', () => {
    const db = vm.runInContext('PREFIX_DB', ctx);
    for(const [p, [country, cont]] of Object.entries(db)) assert.ok(/^[A-Z0-9]{1,4}$/.test(p) && country && /^(EU|AS|AF|NA|SA|OC|AN)$/.test(cont), p);
  });
});

describe('QRB from 6-character locators', () => {
  const near = (a, b, km, tol) => { const d = haversine(a, b); assert.ok(Math.abs(d - km) <= tol, `${a}–${b}: ${d} km, expected ${km}`); };
  it('neighbours in the same square are not 0 km apart', () => near('JN76aa', 'JN76xx', 181, 1));
  it('one subsquare north = 1/24°', () => near('JN76aa', 'JN76ab', 5, 1));
  it('4-char locators still use the centre of the square', () => near('JN65', 'JN66', 111, 1));
  it('mixed lengths', () => assert.ok(haversine('JN76', 'JN76aa') > 60));
  it('parseADIF uses the full locators', () => {
    const q = parseADIF('<EOH><CALL:5>S51AB<GRIDSQUARE:6>JN76xx<MY_GRIDSQUARE:6>JN76aa<EOR>', 'a.adi')[0];
    assert.ok(Math.abs(q.qrb - 181) <= 1, String(q.qrb));
  });
  it('DISTANCE from the log still wins', () =>
    assert.equal(parseADIF('<EOH><CALL:5>S51AB<DISTANCE:2>42<GRIDSQUARE:6>JN76xx<MY_GRIDSQUARE:6>JN76aa<EOR>', 'a.adi')[0].qrb, 42));
});
