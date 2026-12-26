'use strict';
// Release consistency: one version everywhere, service worker able to install.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8');
const pick = (f, re) => (read(f).match(re) || [])[1];
const VERSION = pick('CHANGELOG.md', /^## (v\d+\.\d+(?:\.\d+)?) — \S/m);
const TOOLS = ['edi2adif.html', 'edi-crosscheck.html', 'adif-merge.html', 'adif-stats.html', 'adif2cab.html',
  'edi-validator.html', 'vhf-logger/vhf-logger.html'];

describe('release version', () => {
  it('CHANGELOG.md starts with a "## vX.Y — title" section', () => assert.ok(VERSION));
  for (const f of TOOLS)
    it(`${f} shows it`, () => assert.equal(pick(f, /class="version">([^<]+)</), VERSION));
  it('adif2cab CREATED-BY', () => assert.equal(pick('adif2cab.html', /CREATED-BY: ADIF-Cabrillo Converter (v[\d.]+)/), VERSION));
  it('adif-qrz-filter help', () => assert.equal(pick('adif-qrz-filter.js', /BURO Filter\s+—\s+(v[\d.]+)/), VERSION));
  it('every HTML tool is on the list', () => {
    const html = fs.readdirSync(__dirname).filter(f => f.endsWith('.html') && /class="version"/.test(read(f)));
    assert.deepEqual(html.filter(f => !TOOLS.includes(f)), []);
  });
});

describe('logger service worker', () => {
  const sw = read('vhf-logger/sw.js');
  it('CACHE is the version, optionally with .N for changes between releases', () => {
    const c = sw.match(/^const CACHE = '([^']+)';/m)[1];
    assert.match(c, new RegExp(`^vhf-logger-${VERSION.replace(/\./g, '\\.')}(\\.\\d+)?$`));
  });
  it('every precached file exists (one missing file blocks the installation)', () => {
    const files = [...sw.match(/const PRECACHE = \[([^\]]+)\]/)[1].matchAll(/'\.\/([^']+)'/g)].map(m => m[1]);
    assert.ok(files.length > 0);
    assert.deepEqual(files.filter(f => !fs.existsSync(path.join(__dirname, 'vhf-logger', f))), []);
  });
});
