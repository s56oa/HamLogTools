'use strict';
// Every tool is a single file, so some functions exist in several of them.
// These tests fail when somebody changes one copy and forgets the others.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FILES = [
  ...fs.readdirSync(__dirname).filter(f => f.endsWith('.html') || (f.endsWith('.js') && !f.endsWith('.test.js'))),
  ...fs.readdirSync(path.join(__dirname, 'vhf-logger')).filter(f => f.endsWith('.html')).map(f => 'vhf-logger/' + f),
];

// Stands for any element: every property and call gives the same dummy back.
const dummy = new Proxy(() => {}, {
  get: (_, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : k === 'length' ? 0 : dummy,
  set: () => true, apply: () => dummy,
});

const pages = {};
for (const file of FILES) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const code = file.endsWith('.js')
    ? src.replace(/^#!.*/, '').replace(/\nmain\(\)[\s\S]*$/, '') // do not run the program
    : [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  if (!/^(async )?function /m.test(code)) continue; // redirect page
  const ctx = vm.createContext({
    require, Buffer, URL, console: { log() {}, error() {}, warn() {} }, process: { argv: [], env: {}, exit() {} }, __dirname,
    document: dummy, localStorage: { getItem: () => null, setItem() {} }, location: { protocol: 'file:' }, navigator: {},
    window: dummy, addEventListener() {}, setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}, Option: class {},
    fetch: () => new Promise(() => {}),
  });
  vm.runInContext(code, ctx, { filename: file });
  pages[file] = expr => vm.runInContext(expr, ctx);
}

const [EDI2ADIF, CROSS, MERGE, STATS, CAB, VALID, LOGGER, QRZ, BASE] = ['edi2adif.html', 'edi-crosscheck.html', 'adif-merge.html',
  'adif-stats.html', 'adif2cab.html', 'edi-validator.html', 'vhf-logger/vhf-logger.html', 'adif-qrz-filter.js', 'build-baseline.js'];

const owners = name => Object.keys(pages).filter(f => pages[f](`typeof ${name}`) !== 'undefined');
const plain = v => JSON.parse(JSON.stringify(v)); // objects of a vm context never equal ours

// Calls get(page) for every file and compares the results with the first one.
function same(files, get, what) {
  const first = plain(get(pages[files[0]]));
  for (const f of files.slice(1)) assert.deepEqual(plain(get(pages[f])), first, `${what}: ${f} differs from ${files[0]}`);
}

// Spacing, comments and quote style do not matter
const normalized = v => String(v).replace(/(^|\s)\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '').replace(/;}/g, '}').replace(/"/g, "'");

describe('identical copies', () => {
  const COPIES = {
    baseCall: [CROSS, LOGGER, BASE], _FULL_CALL: [CROSS, LOGGER, BASE], BASELINE_WEIGHT: [CROSS, LOGGER],
    adifValueEnd: [CAB, MERGE, STATS, QRZ], adifField: [EDI2ADIF, MERGE], adifTimestamp: [EDI2ADIF, MERGE],
  };
  for (const [name, files] of Object.entries(COPIES)) {
    it(name, () => {
      // A new copy must be added here, a removed one deleted
      assert.deepEqual(owners(name).sort(), [...files].sort(), `files that contain ${name}`);
      same(files, page => normalized(page(name)), name);
    });
  }
});

describe('copies written differently give the same result', () => {
  it('htmlEsc — all tools', () => {
    const files = owners('htmlEsc'); assert.equal(files.length, 7);
    for (const s of ['<img src=x onerror="a()">', "a & b 'c'", '&lt;', '', 0, 12]) same(files, p => p('htmlEsc')(s), JSON.stringify(s));
  });

  it('csvEsc', () => {
    const files = owners('csvEsc'); assert.deepEqual(files.sort(), [MERGE, EDI2ADIF].sort());
    for (const s of ['a', 'a,b', 'a"b', 'a\r\nb', '', null, 5]) same(files, p => p('csvEsc')(s), JSON.stringify(s));
  });

  it('levenshtein', () => {
    const files = owners('levenshtein'); assert.deepEqual(files.sort(), [CROSS, LOGGER].sort());
    const calls = ['S59DGO', 'S59DG0', 'S59DOG', 'S59D', 'S5', 'DL1ABC', 'DL1ABCD', '9A1AB', ''];
    for (const a of calls) for (const b of calls) for (const max of [1, 2, 6]) same(files, p => p('levenshtein')(a, b, max), `${a}/${b}/${max}`);
  });

  it('normBand — band names of EDI files', () => {
    const values = ['50 MHz', '70 MHz', '144 MHz', '145 MHz', '432 MHz', '435 MHz', '1,3 GHz', '1.3 GHz', '1296 MHz', '2,3 GHz', '2320 MHz', '3,4 GHz', '3400 MHz',
      '5,7 GHz', '5760 MHz', '10 GHz', '10368 MHz', '24 GHz', '24048 MHz', '47 GHz', '76 GHz', '122 GHz', '134 GHz', '248 GHz',
      '6m', '4m', '2m', '70cm', '23cm', '13cm', '9cm', '6cm', '3cm', '6mm', '4mm', ''];
    for (const v of values) same([EDI2ADIF, CROSS, LOGGER, BASE], p => { const r = p('normBand')(v); return typeof r === 'string' ? r : r.band; }, v);
  });

  it('normBand — less common names', () => {
    const bands = { '6m': ['50,2 MHz', '6 m'], '2m': ['144.300 MHz', '144300'], '70cm': ['433 MHz', '432'], '23cm': ['1.2 GHz', '1296.2'], '13cm': ['2.4 GHz', '2400 MHz'],
      '9cm': ['3.5 GHz'], '6cm': ['5.6 GHz', '5650 MHz'], '3cm': ['10.368 GHz', '10 GHz SSB'], '1.25cm': ['24.048 GHz', '24,0 GHz', '1.25cm', '1.2cm'],
      '6mm': ['47088 MHz'], '4mm': ['76.032 GHz', '4mm'], '2.5mm': ['122250 MHz', '122.25 GHz', '2.5mm'], '2mm': ['134928 MHz', '2mm'],
      '1mm': ['241 GHz', '245 GHz', '248 GHz', '1mm'], submm: ['300 GHz'], '999 MHz': ['999 MHz'], '147000': ['147000'], '11.2 GHz': ['11.2 GHz'] };
    for (const [band, names] of Object.entries(bands)) for (const v of names) for (const f of [EDI2ADIF, CROSS, LOGGER, BASE]) {
      const r = pages[f]('normBand')(v); assert.equal(typeof r === 'string' ? r : r.band, band, `${f}: ${v}`);
    }
  });

  it('BAND_MAP — same rules in all four files', () =>
    same([CROSS, EDI2ADIF, LOGGER, BASE], p => [...p('BAND_MAP')].map(([re, band]) => [String(re), band]), 'BAND_MAP'));

  it('applyBaseline — same weights in the crosscheck and in the logger', () => {
    const json = { c: { S59DGO: { 0: [['JN76AR', 4], ['JN65WP', 2, 1]], 2: [['jn76ar', 1]] }, DL1ABC: { 1: [['JN58SD', 7]] } } };
    same([CROSS, LOGGER], p => {
      p('applyBaseline')(json);
      return [...p('_histDB')].map(([call, e]) => [call, e.total, e.totalRaw, [...e.locators], [...e.locatorsRaw]]);
    }, 'baseline');
  });
});

describe('locators and distances', () => {
  const LOCS = ['JN76AR', 'JN65WP', 'JN58SD', 'JN76AQ', 'IO91WM', 'KP20LE', 'AA00AA', 'RR99XX', 'jn75dx'];
  const pairs = LOCS.flatMap(a => LOCS.map(b => [a, b]));

  it('locToLatLon — centre of the 6-character square', () => {
    assert.deepEqual(owners('locToLatLon').sort(), [STATS, VALID, LOGGER].sort());
    for (const loc of LOCS) same([STATS, VALID, LOGGER], p => {
      const r = p('locToLatLon')(loc); return (Array.isArray(plain(r)) ? [...r] : [r.lat, r.lon]).map(x => x.toFixed(6));
    }, loc);
  });

  it('EDI distance — logger, edi2adif and validator', () => {
    for (const [a, b] of pairs) {
      const qrb = pages[LOGGER]('qsoGeo')(a, b).qrb;
      assert.equal(pages[EDI2ADIF]('locDistance')(a, b), qrb, `edi2adif ${a}-${b}`);
      const v = pages[VALID]; const km = v('haversine')(v('locToLatLon')(a), v('locToLatLon')(b));
      assert.equal(Math.floor(km) + 1, qrb, `edi-validator ${a}-${b}`);
    }
  });

  // Statistics show real kilometres (Earth radius 6371 km, rounded), not contest points
  it('adif-stats differs from the EDI distance by rounding only', () => {
    for (const [a, b] of pairs) {
      const qrb = pages[LOGGER]('qsoGeo')(a, b).qrb, km = pages[STATS]('haversine')(a, b);
      assert.ok(Math.abs(km - qrb) <= 1 + qrb * 0.0001, `${a}-${b}: ${km} / ${qrb}`);
    }
  });
});

describe('the same file is read the same way', () => {
  it('ADIF — merge, stats, Cabrillo and QRZ filter', () => {
    const adi = 'Header <x>\r\n<ADIF_VER:5>3.1.4<EOH>\r\n'
      + '<call:6>s59dgo<BAND:4>70CM<MODE:3>SSB<QSO_DATE:8>20260905<TIME_ON:6>140059<RST_SENT:2>59<RST_RCVD:2>57<GRIDSQUARE:6>JN76ar<eor>\r\n'
      + '<CALL:6:S>DL1ABC<BAND:2>2m<MODE:2>CW<QSO_DATE:8>20260905<TIME_ON:4>1401<COMMENT:12>a <b> cd\r\nef<NAME:5>Žiga<EOR>\r\n'
      + '<BAND:2>2m<EOR>\r\n'
      + '<CALL:8>9A/S51AA<BAND:3>20m<MODE:3>FT8<QSO_DATE:8>20260906<TIME_ON:4>0001<EOR>';
    const read = p => [...p('parseADIF')(adi, 'a.adi')];
    same([MERGE, STATS, CAB], p => read(p).map(q => ['call', 'date', 'time', 'band', 'mode'].map(k => q[k])), 'main fields');
    same([MERGE, CAB], p => read(p).map(q => [q.rstS, q.rstR, q.fields.GRIDSQUARE, q.fields.COMMENT, q.fields.NAME]), 'other fields'); // adif-stats does not keep them
    assert.equal(read(pages[MERGE])[1].fields.NAME, 'Žiga');
    assert.equal(read(pages[MERGE]).length, 3);
    assert.deepEqual([...pages[QRZ]('parseAdif')(adi).records].map(r => r.call), read(pages[MERGE]).map(q => q.call));
  });

  // [description, text of the first record's last field, expected value]; a second record must always follow intact
  const EOR_CASES = [
    ['<EOR> in a comment is text', '<COMMENT:9>a <EOR> b', 'a <EOR> b'],
    ['<eor> at the end of a comment', '<COMMENT:7>a <eor>', 'a <eor>'],
    ['<EOR> in a comment with UTF-8', '<COMMENT:10>š <EOR> b', 'š <EOR> b'],
    ['length 1 too long', '<COMMENT:4>abc', 'abc'],
    ['length 4 too long', '<COMMENT:7>abc', 'abc'],
    ['length 1 too long, UTF-8', '<COMMENT:5>abš', 'abš'],
    ['length reaches into the next record', '<COMMENT:20>abc', 'abc'],
    ['length beyond the end of the file', '<COMMENT:9999>abc', 'abc'],
  ];
  for (const [what, field, value] of EOR_CASES) {
    it(`ADIF — ${what}`, () => {
      const adi = `<EOH><CALL:6>DL1ABC${field}<EOR>\r\n<CALL:5>S51AA<BAND:2>2m<EOR>`;
      for (const f of [STATS, MERGE, CAB]) assert.equal([...pages[f]('parseADIF')(adi, 'a')].map(q => q.call).join(), 'DL1ABC,S51AA', f);
      assert.equal([...pages[QRZ]('parseAdif')(adi).records].map(q => q.call).join(), 'DL1ABC,S51AA', QRZ);
      for (const f of [MERGE, CAB]) assert.equal(pages[f]('parseADIF')(adi, 'a')[0].fields.COMMENT, value, f);
    });
  }

  it('ADIF — no wrong length loses a record', () => {
    for (const sep of ['', '\n', '\r\n', '\r\n\r\n', ' ']) for (const text of ['abc', 'abš']) for (let extra = 1; extra <= 120; extra++) {
      const adi = `<EOH><CALL:6>DL1ABC<BAND:2>2m<COMMENT:${Buffer.byteLength(text) + extra}>${text}<EOR>${sep}<CALL:5>S51AA<BAND:2>2m<EOR>${sep}<QSO_DATE:8>20260905<CALL:5>S52CC<BAND:4>70cm<EOR>${sep}`;
      const what = `${JSON.stringify(sep)} ${text}+${extra}`;
      for (const f of [STATS, MERGE, CAB]) assert.equal([...pages[f]('parseADIF')(adi, 'a')].map(q => q.call + q.band).join(), 'DL1ABC2m,S51AA2m,S52CC70cm', `${f} ${what}`);
      assert.equal([...pages[QRZ]('parseAdif')(adi).records].map(q => q.call).join(), 'DL1ABC,S51AA,S52CC', `${QRZ} ${what}`);
    }
  });

  it('ADIF — fields after <EOR> in a comment are kept', () => {
    const adi = '<EOH><CALL:6>DL1ABC<COMMENT:9>a <EOR> b<BAND:2>2m<NAME:3>Jan<EOR>';
    for (const f of [MERGE, CAB]) { const q = pages[f]('parseADIF')(adi, 'a')[0]; assert.equal([q.band, q.fields.NAME].join(), '2m,Jan', f); }
  });

  it('EDI — converter and crosscheck', () => {
    const edi = ['[REG1TEST;1]', 'PCall=S59DGO', 'PWWLo=JN76AR', 'PBand=435 MHz', '[Remarks]', '[QSORecords;4]',
      '260905;1400;DL1ABC;1;59;001;59;017;;JN58SD;246;;;;', '260905;1401;OE5XYZ/P;2;599;002;599;003;;jn78dg;250;;;;',
      '990905;1402;F5ABC;6;59;003;59;004;;;0;;;;', '260905;1403;DL1ABC;1;59;004;59;018;;JN58SD;0;;;;D', '[END;x]'].join('\r\n');
    same([EDI2ADIF, CROSS], p => [...p('parseEDI')(edi, 'a.edi').qsos].map(q => ['call', 'mode', 'wwl', 'dateDisp'].map(k => q[k])), 'fields');
    assert.equal(pages[CROSS]('parseEDI')(edi, 'a.edi').qsos.length, 4);
  });

  it('crosscheck-baseline.json is the same file for both tools', () => {
    const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
    assert.ok(read('crosscheck-baseline.json') === read('vhf-logger/crosscheck-baseline.json'), 'run build-baseline.js again');
  });
});
