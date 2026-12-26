'use strict';
// Release consistency: one version everywhere, service worker able to install, documentation links.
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

describe('documentation', () => {
  const docs = ['README.md', 'README.sl.md', 'TESTING.md', 'Improvements.md', 'CHANGELOG.md', 'CLAUDE.md'];
  // Anchors as GitHub makes them
  const anchors = f => [...read(f).matchAll(/^#+ (.+)$/gm)].map(m => m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'));
  for (const f of docs) it(`${f}: relative links and anchors exist`, () => {
    for (const [, link] of read(f).replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(link)) continue;
      const [file, anchor] = link.split('#');
      assert.ok(!file || fs.existsSync(path.join(__dirname, file)), `missing file: ${link}`);
      if (anchor) assert.ok(anchors(file || f).includes(anchor), `missing anchor: ${link}`);
    }
  });
  // Pages serves a file without an extension as a download, not as a page
  for (const f of docs) it(`${f}: relative links lead to files the browser can show`, () => {
    const files = [...read(f).replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)].map(m => m[1])
      .filter(l => !/^(https?:|#)/.test(l)).map(l => l.split('#')[0]);
    assert.deepEqual(files.filter(l => !path.extname(l)), []);
  });
  it('the bug report form offers every tool', () => {
    const offered = [...read('.github/ISSUE_TEMPLATE/bug.yml').matchAll(/^ +- .*?([\w-]+\.(?:html|js))\)?$/gm)].map(m => m[1]);
    assert.deepEqual(offered.sort(), [...TOOLS.map(f => path.basename(f)), 'adif-qrz-filter.js'].sort());
  });
  it('the Slovenian page is marked as Slovenian and has its own title', () => {
    const block = read('_config.yml').split(/^ *- scope:/m).find(b => /path: README\.sl\.md$/m.test(b));
    assert.ok(block, 'no defaults for README.sl.md in _config.yml');
    assert.match(block, /^ +lang: sl$/m);
    assert.match(block, /^ +title: \S/m);
    // The theme on GitHub Pages ignores page.lang, our own layout must not
    assert.match(read('_layouts/default.html'), /<html lang="\{\{ page\.lang \| default: /);
  });
  for (const f of ['README.md', 'README.sl.md']) it(`${f} links to every tool, and only to existing ones`, () => {
    const linked = [...read(f).matchAll(/https:\/\/s56oa\.github\.io\/HamLogTools\/([\w./-]+)/g)].map(m => m[1]);
    assert.deepEqual([...new Set(linked)].sort(), [...TOOLS].sort());
  });
});
