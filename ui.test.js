'use strict';
// How the page is wired: dropping files, editing cells, language change, report export.
// The page scripts run against a small fake DOM in which events bubble from an element to the document.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function openPage(file) {
  const html = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const makeEl = tag => {
    const on = {};
    const el = {
      tagName: (tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [], options: [], value: '', checked: false,
      textContent: '', innerHTML: '', className: '', files: [],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener(type, fn) { (on[type] ||= []).push(fn); },
      fire(type, e) { (on[type] || []).forEach(fn => fn(e)); },
      appendChild(c) { el.children.push(c); return c; }, append() {}, add() {}, remove() {}, focus() {}, select() {}, blur() {}, click() {},
      setAttribute() {}, removeAttribute() {}, scrollIntoView() {},
      querySelector: () => el.children[0] || null, querySelectorAll: () => [],
    };
    return el;
  };
  const els = {}, doc = makeEl('document');
  Object.assign(doc, {
    getElementById: id => new RegExp(`id="${id}"`).test(html) || els[id] ? (els[id] ||= makeEl()) : null,
    createElement: makeEl, documentElement: makeEl('html'), body: makeEl('body'), styleSheets: [],
  });
  const reads = [];
  const ctx = vm.createContext({
    document: doc, console, setTimeout() {}, clearTimeout() {}, Option: function () { return makeEl('option'); },
    localStorage: { getItem: () => null, setItem() {} }, location: { protocol: 'http:' }, navigator: {},
    URL: { createObjectURL: b => { ctx.blob = b; return 'blob:x'; }, revokeObjectURL() {} },
    Blob: class { constructor(p) { this.text = p.join(''); } },
    FileReader: class { readAsText(f) { reads.push(f.name); this.onload({ target: { result: f.text } }); } },
  });
  ctx.window = ctx;
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  return {
    els, reads, ctx,
    run: code => vm.runInContext(code, ctx),
    drop(id, file) {
      const e = { preventDefault() { e.prevented = true; }, stopPropagation() { e.stop = true; }, dataTransfer: { files: [file], types: ['Files'] }, target: makeEl() };
      if (id) for (const x of id) { if (!e.stop) doc.getElementById(x).fire('drop', e); }
      if (!e.stop) doc.fire('drop', e);
      return e;
    },
  };
}

const ADI = '<EOH><CALL:5>S51AA<BAND:4>70cm<FREQ:5>432.2<MODE:4>MFSK<SUBMODE:3>FT4<QSO_DATE:8>20260905<TIME_ON:4>1400<GRIDSQUARE:6>JN76aa<MY_GRIDSQUARE:6>JN65ar<DISTANCE:2>99<EOR>';
const EDI = ['[REG1TEST;1]', 'TName=T', 'TDate=20260905;20260906', 'PCall=S59DGO', 'PWWLo=JN76AR', 'PBand=435 MHz', '[Remarks]', '[QSORecords;1]',
  '260905;1400;DL1ABC;1;59;001;59;017;;JN58SD;246;;;;', '[END;x]'].join('\r\n');

describe('a dropped file is loaded exactly once', () => {
  const cases = [['adif-merge.html', '_all', 'a.adi', ADI], ['adif2cab.html', '_all', 'a.adi', ADI], ['adif-stats.html', '_qsos', 'a.adi', ADI], ['edi2adif.html', '_all', 'a.edi', EDI]];
  for (const [file, list, name, text] of cases) {
    it(`${file}: on the drop area`, () => {
      const p = openPage(file); const e = p.drop(['dropArea', 'dropzone'], { name, text });
      assert.equal(p.run(`${list}.length`), 1); assert.equal(p.reads.length, 1); assert.ok(e.prevented);
    });
    it(`${file}: anywhere on the page, also when data is already loaded`, () => {
      const p = openPage(file); p.drop(['dropArea', 'dropzone'], { name, text }); p.drop(null, { name: 'b' + name, text });
      assert.equal(p.run(`${list}.length`), 2);
    });
  }
});

describe('very large logs', () => {
  const many = 200000;
  for (const [file, list] of [['adif-merge.html', '_all'], ['adif2cab.html', '_all'], ['adif-stats.html', '_qsos']]) {
    it(`${file}: ${many} QSOs do not overflow the stack`, () => {
      const p = openPage(file);
      p.run(`parseADIF = () => Array.from({length:${many}}, () => ({call:'S51AA',fields:{}})); finishLoad = () => {};`);
      p.drop(['dropArea', 'dropzone'], { name: 'a.adi', text: '' });
      assert.equal(p.run(`${list}.length`), many);
    });
  }
});

// Types a value into the cell editor and confirms it
function edit(p, field, value) {
  p.run(`_td = document.createElement('td'); startEdit(_td, 0, '${field}'); _td.querySelector().value = ${JSON.stringify(value)}; commitEdit();`);
  return p.run('_all[0]');
}

describe('editing removes data that belongs to the old value', () => {
  const merge = () => { const p = openPage('adif-merge.html'); p.drop(['dropArea'], { name: 'a.adi', text: ADI }); return p; };
  it('adif-merge: new locator → DISTANCE removed', () => {
    const q = edit(merge(), 'grid', 'JN58sd'); assert.equal(q.fields.GRIDSQUARE, 'JN58sd'); assert.equal('DISTANCE' in q.fields, false);
  });
  it('adif-merge: new band → FREQ removed', () => {
    const q = edit(merge(), 'band', '2m'); assert.equal(q.fields.BAND, '2m'); assert.equal('FREQ' in q.fields, false);
  });
  it('adif-merge: new mode → SUBMODE removed', () => {
    const q = edit(merge(), 'mode', 'CW'); assert.equal(q.fields.MODE, 'CW'); assert.equal('SUBMODE' in q.fields, false);
  });
  it('adif-merge: confirming without a change keeps everything', () => {
    const p = merge(); edit(p, 'grid', 'JN76aa'); edit(p, 'band', '70cm'); const q = edit(p, 'mode', 'MFSK');
    assert.equal([q.fields.DISTANCE, q.fields.FREQ, q.fields.SUBMODE].join(), '99,432.2,FT4');
  });
  const edi = () => { const p = openPage('edi2adif.html'); p.drop(['dropArea'], { name: 'a.edi', text: EDI }); return p; };
  it('edi2adif: new locator → distance calculated again', () => { const q = edit(edi(), 'wwl', 'JN65WP'); assert.equal(q.wwl, 'JN65wp'); assert.equal(q.dist, 122); });
  it('edi2adif: own locator changed → distance calculated again', () => assert.equal(edit(edi(), 'myLoc', 'JN76AQ').dist, 249));
  it('edi2adif: locator removed → distance unknown', () => assert.equal(edit(edi(), 'wwl', '').dist, 0));
  it('edi2adif: unchanged locator keeps the distance from the EDI', () => {
    const p = edi(); p.run('_all[0].dist = 240'); assert.equal(edit(p, 'wwl', 'jn58sd').dist, 240);
  });
});

describe('edi-validator: findings follow the language', () => {
  it('switching to English translates findings that are already shown', () => {
    const p = openPage('edi-validator.html');
    p.run('handleFile')({ name: 'a.edi', text: EDI });
    const sl = p.run('_issues.map(i => i.msg).join("|")'); p.run("setLang('en')"); const en = p.run('_issues.map(i => i.msg).join("|")');
    assert.match(sl, /obvezno polje/); assert.match(en, /mandatory field/); assert.doesNotMatch(en, /obvezno/);
  });
});

describe('adif-stats: exported report', () => {
  it('contains no controls that need a script', () => {
    const p = openPage('adif-stats.html'); const removed = [];
    const node = kind => ({ remove() { removed.push(kind); }, removeAttribute(a) { removed.push(a); } });
    p.ctx.document.getElementById('dashboard').cloneNode = () => ({ innerHTML: 'COPY', querySelectorAll: s => s === 'button' ? [node('button')] : s === '[onclick]' ? [node()] : [] });
    p.run('exportHTML()');
    assert.equal(removed.join(), 'button,onclick'); assert.match(p.ctx.blob.text, /COPY/);
  });
});

describe('vhf-logger: table header', () => {
  it('shows no translation keys', () => assert.doesNotMatch(fs.readFileSync(path.join(__dirname, 'vhf-logger/vhf-logger.html'), 'utf8'), /thDel/));
});

describe('vhf-logger: service worker without signal', () => {
  function worker({ online, putFails = false }) {
    const on = {}, cached = 'http://x/vhf-logger/vhf-logger.html';
    const cache = {
      match: async (r, o = {}) => (o.ignoreSearch ? r.url.split('?')[0] : r.url) === cached ? 'CACHED' : undefined,
      put: async () => { if (putFails) throw new Error('QuotaExceededError'); },
    };
    const self = { addEventListener: (t, fn) => { on[t] = fn; }, location: { origin: 'http://x' } };
    vm.runInContext(fs.readFileSync(path.join(__dirname, 'vhf-logger/sw.js'), 'utf8'), vm.createContext({
      self, URL, caches: { open: async () => cache }, Response: class { constructor(b, o) { this.status = o.status; } },
      fetch: async () => { if (!online) throw new TypeError('offline'); return { ok: true, status: 200, clone() {} }; },
    }));
    return (url, mode) => new Promise(res => on.fetch({ request: { method: 'GET', url, mode }, respondWith: res }));
  }
  it('opens the saved page also when the address has a query', async () =>
    assert.equal(await worker({ online: false })('http://x/vhf-logger/vhf-logger.html?utm=1', 'navigate'), 'CACHED'));
  it('a file that is not saved gives 503', async () =>
    assert.equal((await worker({ online: false })('http://x/vhf-logger/other.png', 'no-cors')).status, 503));
  it('full storage does not hide a working connection', async () =>
    assert.equal((await worker({ online: true, putFails: true })('http://x/vhf-logger/other.png', 'no-cors')).status, 200));
});
