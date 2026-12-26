'use strict';
/**
 * adif-qrz-filter.test.js
 *
 * Unit tests for the ADIF QRZ BURO filter tool.
 * Run: node --test --test-reporter=spec adif-qrz-filter.test.js
 */

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs   = require('fs');
const path = require('path');

// Load the module under test by requiring it like a library.
// The file exports nothing, so we evaluate it in a controlled way.
// We extract the pure functions by running the script in a vm and
// grabbing the declarations we need.
const vm   = require('node:vm');
const src  = fs.readFileSync(path.join(__dirname, 'adif-qrz-filter.js'), 'utf-8');

// Strip the shebang and the final main() invocation so the script
// does not execute when evaluated.
const cleanSrc = src
  .replace(/^#!.*\n/, '')
  .replace(/\nmain\(\)\.catch\([\s\S]*$/, '');

const ctx = vm.createContext({
  console: { log: () => {}, error: () => {} },
  require, fs, path, process: { argv: [], exit: () => {}, env: {} },
  Buffer, Date, JSON, Math, String, Number, RegExp, Set, Map, Array, Object,
  parseInt, isNaN, encodeURIComponent, decodeURIComponent,
});

vm.runInContext(cleanSrc, ctx);

const { parseAdif, extractField, usesQslBuro, loadCache, saveCache } = ctx;

// ─────────────────────────────────────────────────────────────────────────────
//  ADIF parsing
// ─────────────────────────────────────────────────────────────────────────────

describe('parseAdif', () => {

  it('extracts header and records', () => {
    const adif = `HamLogTools Test\n<ADIF_VER:5>3.1.0\n<EOH>\n<CALL:6>S59ABC <QSO_DATE:8>20260510 <TIME_ON:4>1000 <BAND:2>2m <MODE:3>SSB <EOR>\n<CALL:6>S56DEF <QSO_DATE:8>20260510 <TIME_ON:4>1005 <BAND:2>2m <MODE:3>SSB <EOR>`;
    const { header, records } = parseAdif(adif);
    assert.ok(header.includes('<EOH>'));
    assert.equal(records.length, 2);
    assert.equal(records[0].call, 'S59ABC');
    assert.equal(records[1].call, 'S56DEF');
  });

  it('extracts QSL_VIA when present', () => {
    const adif = `<EOH>\n<CALL:6>S59ABC <QSL_VIA:6>OK1XYZ <QSO_DATE:8>20260510 <TIME_ON:4>1000 <EOR>`;
    const { records } = parseAdif(adif);
    assert.equal(records.length, 1);
    assert.equal(records[0].call, 'S59ABC');
    assert.equal(records[0].qslVia, 'OK1XYZ');
  });

  it('qslVia is empty string when absent', () => {
    const adif = `<EOH>\n<CALL:6>S59ABC <QSO_DATE:8>20260510 <TIME_ON:4>1000 <EOR>`;
    const { records } = parseAdif(adif);
    assert.equal(records[0].qslVia, '');
  });

  it('preserves raw record text', () => {
    const adif = `<EOH>\n<CALL:6>S59ABC <QSO_DATE:8>20260510 <EOR>`;
    const { records } = parseAdif(adif);
    assert.ok(records[0].raw.includes('<CALL:6>S59ABC'));
    assert.ok(records[0].raw.includes('<EOR>'));
  });

  it('handles CRLF line endings', () => {
    const adif = `<EOH>\r\n<CALL:6>S59ABC <QSO_DATE:8>20260510 <EOR>\r\n`;
    const { records } = parseAdif(adif);
    assert.equal(records.length, 1);
    assert.equal(records[0].call, 'S59ABC');
  });

  it('skips records with no CALL field', () => {
    const adif = `<EOH>\n<QSO_DATE:8>20260510 <TIME_ON:4>1000 <EOR>`;
    const { records } = parseAdif(adif);
    assert.equal(records.length, 0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Field extraction
// ─────────────────────────────────────────────────────────────────────────────

describe('extractField', () => {
  const chunk = '<CALL:6>S59ABC <QSL_VIA:6>OK1XYZ <QSO_DATE:8>20260510';

  it('extracts CALL', () => {
    assert.equal(extractField(chunk, 'CALL'), 'S59ABC');
  });

  it('extracts QSL_VIA', () => {
    assert.equal(extractField(chunk, 'QSL_VIA'), 'OK1XYZ');
  });

  it('returns empty string for missing field', () => {
    assert.equal(extractField(chunk, 'BAND'), '');
  });

  it('is case-insensitive', () => {
    assert.equal(extractField(chunk, 'call'), 'S59ABC');
    assert.equal(extractField(chunk, 'qsl_via'), 'OK1XYZ');
  });

  it('trims whitespace', () => {
    const c = '<CALL:7> S59ABC ';
    assert.equal(extractField(c, 'CALL'), 'S59ABC');
  });

  it('uppercases result', () => {
    const c = '<CALL:6>s59abc';
    assert.equal(extractField(c, 'CALL'), 'S59ABC');
  });

  it('handles ADIF type specifier (e.g. <CALL:6:S>)', () => {
    const c = '<CALL:6:S>S59ABC <QSO_DATE:8>20260510';
    assert.equal(extractField(c, 'CALL'), 'S59ABC');
  });

  it('handles numeric type specifier (e.g. <FREQ:8:N>)', () => {
    const c = '<FREQ:8:N>144.300';
    assert.equal(extractField(c, 'FREQ'), '144.300');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Fuzzy BURO logic
// ─────────────────────────────────────────────────────────────────────────────

describe('usesQslBuro', () => {

  describe('positive cases (BURO)', () => {
    it('explicit BURO mention', () => {
      assert.ok(usesQslBuro('QSL ok via BURO, LOTW or snail mail'));
    });
    it('lowercase bureau', () => {
      assert.ok(usesQslBuro('via bureau only'));
    });
    it('eQSL + BURO combo', () => {
      assert.ok(usesQslBuro('eQSL + BURO'));
    });
    it('DARC QSL Bureau', () => {
      assert.ok(usesQslBuro('QSL via DARC QSL Bureau'));
    });
    it('buero — German spelling', () => {
      assert.ok(usesQslBuro('Buero'));
    });
    it('büro — German/Austrian', () => {
      assert.ok(usesQslBuro('via Büro'));
    });
    it('buerau — common English typo', () => {
      assert.ok(usesQslBuro('VIA BUERAU, eQSL'));
    });
    it('boureau — French-influenced spelling', () => {
      assert.ok(usesQslBuro('via boureau'));
    });
    it('burea — partial typo', () => {
      assert.ok(usesQslBuro('VIA BUREA OR DIRECT'));
    });
    it('buiro — typo of buro', () => {
      assert.ok(usesQslBuro('QSL BUIRO, DIRECT'));
    });
    it('bureau alongside direct — bureau wins', () => {
      assert.ok(usesQslBuro('Via Direct or Bureau'));
    });
    it('bureau after QSL DIRECT — bureau wins', () => {
      assert.ok(usesQslBuro('QSL DIRECT. LOTW. BUREAU (on request)'));
    });
  });

  describe('negative cases (NO BURO)', () => {
    it('QSL via manager — check manager separately, not BURO confirmation', () => {
      assert.ok(!usesQslBuro('QSL via OK1ABC'));
    });
    it('NO BURO — direct only', () => {
      assert.ok(!usesQslBuro('NO BURO — direct only'));
    });
    it('LOTW only, no bureau', () => {
      assert.ok(!usesQslBuro('LOTW only, no bureau'));
    });
    it('BURO not accepted', () => {
      assert.ok(!usesQslBuro('BURO not accepted'));
    });
    it('direct only', () => {
      assert.ok(!usesQslBuro('direct only'));
    });
    it('only direct', () => {
      assert.ok(!usesQslBuro('only direct'));
    });
    it('no QSL', () => {
      assert.ok(!usesQslBuro('no QSL'));
    });
    it('eQSL only', () => {
      assert.ok(!usesQslBuro('eQSL only'));
    });
    it('LOTW only', () => {
      assert.ok(!usesQslBuro('LOTW only'));
    });
    it('only via LoTW', () => {
      assert.ok(!usesQslBuro('only via LoTW'));
    });
    it('no paper', () => {
      assert.ok(!usesQslBuro('no paper'));
    });
    it('QSL direct', () => {
      assert.ok(!usesQslBuro('QSL direct'));
    });
    it('via direct', () => {
      assert.ok(!usesQslBuro('via direct'));
    });
    it('eqsl only', () => {
      assert.ok(!usesQslBuro('eqsl only'));
    });
    it('not via buro', () => {
      assert.ok(!usesQslBuro('not via buro'));
    });
    it('bureau not', () => {
      assert.ok(!usesQslBuro('bureau not'));
    });
  });

  describe('edge cases', () => {
    it('null / undefined → false', () => {
      assert.ok(!usesQslBuro(null));
      assert.ok(!usesQslBuro(undefined));
    });
    it('empty string → false', () => {
      assert.ok(!usesQslBuro(''));
    });
    it('only direct mail preferred → false', () => {
      assert.ok(!usesQslBuro('Direct mail preferred'));
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Cache helpers
// ─────────────────────────────────────────────────────────────────────────────

describe('cache', () => {
  const tmpFile = path.join(__dirname, '.test-cache.json');

  before(() => {
    try { fs.unlinkSync(tmpFile); } catch {}
  });

  it('save and load round-trip', () => {
    const cache = {
      S59ABC: { ts: Date.now(), found: true, buro: true, qslmgr: 'via BURO' },
      S56DEF: { ts: Date.now(), found: true, buro: false, qslmgr: 'direct only' },
    };
    saveCache(tmpFile, cache);
    const loaded = loadCache(tmpFile);
    assert.equal(loaded.S59ABC.found, true);
    assert.equal(loaded.S59ABC.buro, true);
    assert.equal(loaded.S56DEF.found, true);
    assert.equal(loaded.S56DEF.buro, false);
    assert.equal(loaded.S59ABC.qslmgr, 'via BURO');
  });

  it('purges entries older than 7 days', () => {
    const oldTs = Date.now() - 8 * 24 * 60 * 60 * 1000;
    const freshTs = Date.now();
    const cache = {
      OLD: { ts: oldTs, found: true, buro: true, qslmgr: 'old' },
      NEW: { ts: freshTs, found: true, buro: false, qslmgr: 'new' },
    };
    saveCache(tmpFile, cache);
    const loaded = loadCache(tmpFile);
    assert.ok(!loaded.OLD, 'old entry should be purged');
    assert.ok(loaded.NEW, 'new entry should remain');
    assert.equal(loaded.NEW.found, true);
    // cleanup
    try { fs.unlinkSync(tmpFile); } catch {}
  });

  it('returns empty object for missing file', () => {
    const loaded = loadCache('.nonexistent-cache.json');
    assert.equal(Object.keys(loaded).length, 0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Field lengths and line endings
// ─────────────────────────────────────────────────────────────────────────────

describe('parseAdif — records stay as they are', () => {
  const addr = 'Main St 1\r\nLjubljana';   // 20 bytes with CRLF
  it('CRLF inside a value is kept, so the declared length stays right', () => {
    const { records } = parseAdif(`x<EOH>\r\n<CALL:6>S59ABC<ADDRESS:20>${addr}<BAND:2>2m<EOR>\r\n`);
    assert.equal(records[0].raw, `<CALL:6>S59ABC<ADDRESS:20>${addr}<BAND:2>2m<EOR>`);
    assert.equal(extractField(records[0].raw, 'ADDRESS'), addr.toUpperCase());
    assert.equal(extractField(records[0].raw, 'BAND'), '2M');
  });
  it('length that counts bytes of non-ASCII text', () => {
    const { records } = parseAdif('<EOH><NAME:5>Črt <CALL:6>S59ABC<EOR>');
    assert.equal(records[0].call, 'S59ABC');
  });
  it('<EOR> and <CALL> inside a comment do not split the record', () => {
    const { records } = parseAdif('<EOH><COMMENT:20>see <EOR> <CALL:2>XX.<CALL:6>S59ABC<EOR><CALL:6>S56DEF<EOR>');
    assert.equal(records.map(r => r.call).join(), 'S59ABC,S56DEF');
  });
  it('QSL_VIA does not leak into the next record', () => {
    const { records } = parseAdif('<EOH><CALL:6>S59ABC<QSL_VIA:6>OK1XYZ<EOR><CALL:6>S56DEF<EOR>');
    assert.equal(records[1].qslVia, '');
  });
  it('adifValueEnd is the same as in adif-stats.html', () => {
    const cut = f => /function adifValueEnd[\s\S]*?\n}/.exec(fs.readFileSync(path.join(__dirname, f), 'utf-8'))[0];
    assert.equal(cut('adif-qrz-filter.js'), cut('adif-stats.html'));
  });
});

describe('keepReason', () => {
  const buro = { found: true, buro: true }, no = { found: true, buro: false }, nf = { found: false, buro: false };
  const K = (cache, unknown, qslVia = '') => ctx.keepReason({ call: 'A', qslVia }, cache, unknown);
  it('own bureau / no bureau', () => { assert.equal(K({ A: buro }, false), 'call'); assert.equal(K({ A: no }, true), ''); });
  it('manager accepts bureau', () => assert.equal(K({ A: no, M: buro }, false, 'M'), 'manager'));
  it('not found: only with --include-unknown', () => { assert.equal(K({ A: nf }, false), ''); assert.equal(K({ A: nf }, true), 'unknown'); });
  it('not checked: only with --include-unknown', () => { assert.equal(K({}, false), ''); assert.equal(K({}, true), 'unknown'); });
  it('unknown manager does not keep a station without bureau', () => assert.equal(K({ A: no, M: nf }, true, 'M'), ''));
});

// ─────────────────────────────────────────────────────────────────────────────
//  Whole runs against a fake QRZ.com (no network)
// ─────────────────────────────────────────────────────────────────────────────

describe('command line', () => {
  const os = require('os');
  const { EventEmitter } = require('events');
  const ok = mgr => `<QRZDatabase><Callsign><call>X</call><qslmgr>${mgr}</qslmgr></Callsign></QRZDatabase>`;
  const LOG = 'x<EOH>\r\n' + ['S51AA', 'S52BB', 'S53CC', 'S54DD'].map(c => `<CALL:5>${c}<EOR>`).join('\r\n') + '\r\n';

  // answer(call, key) → XML, or throws for a network error; login(n) → XML of the n-th login
  async function run({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qrz-')), log = LOG, args = ['--key=old'], answer, login }) {
    const input = path.join(dir, 'in.adi'), output = path.join(dir, 'in-buro.adi');
    fs.writeFileSync(input, log);
    const asked = [], lines = []; let logins = 0, code = null;
    const https = { get(url, cb) {
      const req = new EventEmitter(); req.setTimeout = () => {}; req.destroy = () => {};
      setImmediate(() => {
        let xml;
        try {
          const p = new URL(url).search;
          if (p.includes('username=')) xml = login(++logins);
          else { const [, key, call] = /s=(.*);callsign=(.*)$/.exec(p); asked.push(call); xml = answer(call, key); }
        } catch (err) { req.emit('error', err); return; }
        const res = new EventEmitter(); res.statusCode = 200; res.setEncoding = () => {};
        cb(res); res.emit('data', xml); res.emit('end');
      });
      return req;
    } };
    const proc = { argv: ['node', 'x', input, '--delay=1', `--cache=${path.join(dir, 'c.json')}`, ...args], exit(c) { code = c; throw new Error('exit'); }, exitCode: 0 };
    const print = m => { lines.push(String(m)); };
    const c = vm.createContext({ require: m => m === 'https' ? https : require(m), process: proc, console: { log: print, error: print }, setTimeout, Buffer, encodeURIComponent });
    vm.runInContext(cleanSrc, c);
    let error = null;
    try { await c.main(); } catch (e) { error = e; }
    return { dir, asked, logins, error, code: code ?? proc.exitCode, text: lines.join('\n'),
      out: fs.existsSync(output) ? fs.readFileSync(output) : null, calls: fs.existsSync(output) ? parseAdif(fs.readFileSync(output, 'utf-8')).records.map(r => r.call).join() : null };
  }
  const only = (...yes) => call => ok(yes.includes(call) ? 'via bureau' : 'direct only');

  it('keeps bureau stations and the line endings', async () => {
    const r = await run({ answer: only('S51AA', 'S53CC') });
    assert.equal(r.calls, 'S51AA,S53CC');
    assert.equal(r.out.toString(), 'x<EOH>\r\n<CALL:5>S51AA<EOR>\r\n<CALL:5>S53CC<EOR>\r\n');
    assert.equal(r.code, 0);
  });
  it('expired session: logs in again and loses nothing', async () => {
    let n = 0;
    const r = await run({ args: ['--username=u', '--password=p'], login: i => `<Key>k${i}</Key>`,
      answer: (call, key) => key === 'k1' && ++n > 1 ? '<Error>Session Timeout</Error>' : ok('bureau') });
    assert.equal(r.logins, 2);
    assert.equal(r.calls, 'S51AA,S52BB,S53CC,S54DD');
  });
  it('expired session with --key only: stops, writes no output, next run continues', async () => {
    let n = 0;
    const r = await run({ answer: () => ++n > 2 ? '<Error>Invalid session key</Error>' : ok('bureau') });
    assert.match(r.error.message, /--key/);
    assert.equal(r.out, null);
    const again = await run({ dir: r.dir, answer: () => ok('bureau') });
    assert.equal(again.asked.join(), 'S53CC,S54DD');
    assert.equal(again.calls, 'S51AA,S52BB,S53CC,S54DD');
  });
  it('session still invalid after a new login → stops', async () => {
    const r = await run({ args: ['--username=u', '--password=p'], login: () => '<Key>k</Key>', answer: () => '<Error>Session Timeout</Error>' });
    assert.ok(r.error); assert.equal(r.logins, 2); assert.equal(r.out, null);
  });
  it('short network error is retried', async () => {
    let n = 0;
    const r = await run({ answer: c => { if (c === 'S52BB' && ++n < 3) throw new Error('ECONNRESET'); return ok('bureau'); } });
    assert.equal(r.calls, 'S51AA,S52BB,S53CC,S54DD'); assert.equal(r.code, 0);
  });
  it('one callsign that cannot be checked: reported, code 2, not cached', async () => {
    const r = await run({ answer: c => { if (c === 'S52BB') throw new Error('ECONNRESET'); return ok('bureau'); } });
    assert.equal(r.calls, 'S51AA,S53CC,S54DD'); assert.equal(r.code, 2); assert.match(r.text, /could not be checked: S52BB/);
    const again = await run({ dir: r.dir, answer: () => ok('bureau') });
    assert.equal(again.asked.join(), 'S52BB'); assert.equal(again.calls, 'S51AA,S52BB,S53CC,S54DD');
  });
  it('QRZ.com unavailable → stops without output', async () => {
    const r = await run({ answer: () => { throw new Error('ENOTFOUND'); } });
    assert.ok(r.error); assert.equal(r.out, null); assert.equal(r.asked.length, 9);
  });
  it('--include-unknown gives the same result from the cache', async () => {
    const answer = c => c === 'S52BB' ? '<Error>Not found: S52BB</Error>' : ok('direct only');
    const a = await run({ args: ['--key=k', '--include-unknown'], answer });
    const b = await run({ dir: a.dir, args: ['--key=k', '--include-unknown'], answer });
    const c = await run({ dir: a.dir, answer });
    assert.equal(a.calls, 'S52BB'); assert.equal(b.asked.length, 0); assert.equal(b.calls, 'S52BB'); assert.equal(c.calls, '');
  });
  it('Latin-1 log is written back byte for byte', async () => {
    const log = Buffer.from('x<EOH>\n<NAME:6>Müller<CALL:5>S51AA<EOR>\n', 'latin1');
    const r = await run({ log, answer: () => ok('bureau') });
    assert.ok(r.out.equals(log));
  });
});
