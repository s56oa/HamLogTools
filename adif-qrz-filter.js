#!/usr/bin/env node
'use strict';
/**
 * adif-qrz-filter.js
 *
 * Node.js CLI tool for filtering an ADIF log to keep only QSOs with stations
 * that accept QSL cards via the QSL Bureau (BURO).
 *
 * Usage:
 *   node adif-qrz-filter.js input.adi --username=XXX --password=YYY
 *   node adif-qrz-filter.js input.adi --key=QRZ_SESSION_KEY
 *   node adif-qrz-filter.js input.adi --key=XXX --output=buro.adi --delay=800
 *
 * The tool queries QRZ.com XML API for each unique callsign, caches results
 * locally (7 days), and produces a new ADIF file containing only BURO-positive
 * QSOs. A terminal summary shows how many QSOs were kept/discarded.
 */

const fs   = require('fs');
const path = require('path');
const https = require('https');
const { isUtf8 } = require('buffer');

/* ─────────────────────────────────────────────────────────────────────────── */
//  CLI argument parser
/* ─────────────────────────────────────────────────────────────────────────── */
function parseArgs(argv) {
  const args = { positional: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = eq > -1 ? a.slice(2, eq) : a.slice(2);
      const val = eq > -1 ? a.slice(eq + 1) : true;
      args[key] = val;
    } else if (a.startsWith('-')) {
      args[a.slice(1)] = argv[++i];
    } else {
      args.positional.push(a);
    }
  }
  return args;
}

function printHelp() {
  console.log(`
ADIF QRZ BURO Filter  —  v1.19.1 (HamLogTools)

Usage:
  node adif-qrz-filter.js <input.adi> [options]

Options:
  --username=USER     QRZ.com username (requires --password)
  --password=PASS     QRZ.com password
  --key=SESSION       Existing QRZ session key (skip login)
  --output=FILE       Output ADIF filename (default: input-buro.adi)
  --delay=MS          Delay between QRZ API calls in ms (default: 1200)
  --cache=FILE        Cache JSON path (default: .qrz-cache.json)
  --include-unknown   Keep callsigns not found in QRZ database (or not checked)
  --help              Show this help

Exit code: 0 = done, 1 = error (no output file), 2 = some callsigns could not be checked

Examples:
  node adif-qrz-filter.js vhf-contest.adi --username=S59ABC --password=secret
  node adif-qrz-filter.js vhf-contest.adi --key=a1b2c3d4 --delay=800
`);
}

/* ─────────────────────────────────────────────────────────────────────────── */
//  ADIF parser — extract header and records
/* ─────────────────────────────────────────────────────────────────────────── */
// End offset of an ADIF value that starts at `p` with declared length `n`.
// Programs disagree on what the length counts: UTF-8 bytes or characters, CRLF as 2 or 1.
// Pick the interpretation after which the next tag (or the end) really follows.
function adifValueEnd(s, p, n){
  const plain = p + n;
  // <EOR> may be part of the text. It is not when the length is wrong and the value
  // would run into the next record: then stop there, so that no record is lost.
  const checked = end => {
    const eor = s.slice(p, end + 4).search(/<EOR>/i);
    if(eor < 0) return end;
    const rest = s.slice(p + eor + 5, end), after = s.slice(end);
    const isText = /^\s*</.test(after) && !/<\w+:\d/.test(rest)
      && (rest.trim() || !/<CALL:/i.test(after.slice(0, after.search(/<EOR>/i) + 1)));
    return isText ? end : p + eor;
  };
  if(/^[\x20-\x7e]*$/.test(s.slice(p, plain))) return checked(Math.min(plain, s.length));
  const walk = (bytes, crlf1) => {
    let i = p, c = 0;
    while(c < n && i < s.length){
      if(crlf1 && s[i] === '\r' && s[i+1] === '\n'){ i += 2; c++; continue; }
      const cp = s.codePointAt(i), w = cp > 0xFFFF ? 2 : 1;
      c += !bytes ? w : cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      i += w;
    }
    return {i, exact: c === n};
  };
  for(const [bytes, crlf1] of [[true,false],[false,false],[true,true],[false,true]]){
    const {i, exact} = walk(bytes, crlf1);
    if(!exact) continue;
    let k = i;
    while(k < s.length && /\s/.test(s[k])) k++;
    if(k === s.length || s[k] === '<') return checked(i);
  }
  return checked(walk(true, false).i); // never reads further than the other interpretations
}

// Walks the ADIF tags in order, so that text inside a value is never taken for a tag.
function* adifTags(s) {
  const re = /<([^<>:]+)(?::(\d+)(?::[^<>]*)?)?>/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const start = re.lastIndex;
    const end = m[2] ? adifValueEnd(s, start, parseInt(m[2], 10)) : start;
    re.lastIndex = end;
    yield { name: m[1].trim().toUpperCase(), value: s.slice(start, end), end };
  }
}

function parseAdif(text) {
  // Line endings stay as they are: field lengths count them.
  const eohMatch = text.match(/<EOH>/i);
  const headerEnd = eohMatch ? eohMatch.index + eohMatch[0].length : 0;
  const header = text.slice(0, headerEnd);
  const body   = text.slice(headerEnd);

  const records = [];
  let from = 0, call = '', qslVia = '';
  for (const { name, value, end } of adifTags(body)) {
    if (name === 'CALL') call = value.trim().toUpperCase();
    else if (name === 'QSL_VIA') qslVia = value.trim().toUpperCase();
    else if (name === 'EOR') {
      if (call) records.push({ call, qslVia, raw: body.slice(from, end).trim() });
      from = end; call = qslVia = '';
    }
  }
  return { header, records };
}

function extractField(chunk, tag) {
  for (const { name, value } of adifTags(chunk)) {
    if (name === tag.toUpperCase()) return value.trim().toUpperCase();
  }
  return '';
}

/* ─────────────────────────────────────────────────────────────────────────── */
//  QRZ.com XML API client
/* ─────────────────────────────────────────────────────────────────────────── */
function httpsGet(url, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve(data));
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.on('error', reject);
  });
}

function xmlTag(xml, tag) {
  const re = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i');
  const m = xml.match(re);
  return m ? m[1] : '';
}

async function qrzLogin(username, password) {
  const url = `https://xmldata.qrz.com/xml/current/?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const xml = await httpsGet(url);
  const key = xmlTag(xml, 'Key');
  if (!key) {
    throw new Error(xmlTag(xml, 'Error') || 'QRZ login failed');
  }
  return key;
}

// The session key is no longer valid: every further query would fail in the same way.
class SessionError extends Error {}

async function qrzLookup(sessionKey, callsign) {
  const url = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(sessionKey)};callsign=${encodeURIComponent(callsign)}`;
  const xml = await httpsGet(url);
  const error = xmlTag(xml, 'Error');
  if (error) {
    if (/not found|no dx/i.test(error)) {
      return { found: false, call: callsign };
    }
    if (/session|not logged in/i.test(error)) throw new SessionError(error);
    throw new Error(error);
  }
  if (!/<Callsign>/i.test(xml)) throw new Error('Unexpected answer from QRZ.com');
  return {
    found: true,
    call: callsign,
    qslmgr: xmlTag(xml, 'qslmgr'),
    fname: xmlTag(xml, 'fname'),
    name:  xmlTag(xml, 'name'),
    country: xmlTag(xml, 'country'),
    grid: xmlTag(xml, 'grid'),
  };
}

/* ─────────────────────────────────────────────────────────────────────────── */
//  Fuzzy logic: does the QSL manager text indicate BURO usage?
/* ─────────────────────────────────────────────────────────────────────────── */
function usesQslBuro(qslmgrText) {
  if (!qslmgrText) return false;
  const t = qslmgrText.toLowerCase();

  // Hard negations — explicit denial of bureau; checked first and override any bureau keyword
  const hardNegations = [
    /\bno\s+buro\b/,
    /\bno\s+bureau\b/,
    /\bnot?\s+(via\s+)?buro\b/,
    /\bnot?\s+(via\s+)?bureau\b/,
    /\bburo\s+not?\b/,
    /\bbureau\s+not?\b/,
    /\bno\s+qsl\b/,
    /\be[-\s]?qsl\s+only\b/,
    /\b(eqsl|e-qsl)\s+only\b/,
    /\blotw\s+only\b/,
    /\bonly\s+via\s+lotw\b/,
    /\bno\s+paper\b/,
    /\bdirect\s+only\b/,
    /\bonly\s+direct\b/,
  ];
  for (const re of hardNegations) {
    if (re.test(t)) return false;
  }

  // Bureau keyword — includes common European variants and misspellings
  // Note: /\bvia\s+direct\b/ and /\bqsl\s+(via\s+)?direct\b/ were removed as exclusions:
  // without a bureau keyword they already fall through to false; with a bureau keyword
  // (e.g. "Via Direct or Bureau") the bureau mention should take precedence.
  const inclusions = [
    /\bburo\b/,
    /\bbureau\b/,
    /\bb[uü]e?ro\b/,  // buero, büro (German/Austrian)
    /\bbuerau\b/,      // common typo of bureau
    /\bboureau\b/,     // French-influenced spelling
    /\bburea\b/,       // partial typo (burea)
    /\bbuiro\b/,       // typo of buro
  ];
  for (const re of inclusions) {
    if (re.test(t)) return true;
  }

  return false;
}

/* ─────────────────────────────────────────────────────────────────────────── */
//  Cache helpers
/* ─────────────────────────────────────────────────────────────────────────── */
function loadCache(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    // Purge entries older than 7 days
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const fresh = {};
    for (const [call, entry] of Object.entries(data)) {
      if (entry.ts > cutoff) fresh[call] = entry;
    }
    return fresh;
  } catch {
    return {};
  }
}

function saveCache(file, cache) {
  fs.writeFileSync(file, JSON.stringify(cache, null, 2));
}

/* ─────────────────────────────────────────────────────────────────────────── */
//  Lookups
/* ─────────────────────────────────────────────────────────────────────────── */
const MAX_TRIES = 3;          // per callsign, for network and server errors
const MAX_FAILED_IN_ROW = 3;  // then QRZ.com is taken as unavailable

// Queries the calls that are not cached yet and stores the answers in `cache`.
// Returns the calls that could not be checked; they are not cached, so the next run asks again.
// Throws when going on makes no sense (session cannot be renewed, QRZ.com unavailable).
async function lookupAll({ calls, cache, lookup, login, delayMs, sleep, log }) {
  const failed = [];
  let cachedHits = 0, failedInRow = 0;

  for (const [i, call] of calls.entries()) {
    const line = text => log(`[${i + 1}/${calls.length}] ${call.padEnd(12)} — ${text}`);
    if (cache[call]) {
      cachedHits++;
      line(`cached (${statusOf(cache[call])})`);
      continue;
    }

    let info = null, renewed = false;
    for (let attempt = 1; !info; attempt++) {
      try {
        info = await lookup(call);
      } catch (err) {
        if (err instanceof SessionError) {
          if (!login || renewed) {
            throw new Error(`QRZ session is not valid (${err.message}). ` + (login
              ? 'Logging in again did not help.'
              : 'Run again with a new --key, or with --username and --password.'));
          }
          line('session expired, logging in again');
          await login();
          renewed = true;
          continue;
        }
        if (attempt >= MAX_TRIES) {
          line(`NOT CHECKED: ${err.message}`);
          failed.push(call);
          if (++failedInRow >= MAX_FAILED_IN_ROW) {
            throw new Error(`QRZ.com does not answer properly (${err.message}).`);
          }
          break;
        }
        await sleep(delayMs * 2 ** attempt);
      }
    }

    if (info) {
      failedInRow = 0;
      cache[call] = {
        ts: Date.now(),
        found: info.found,
        buro: info.found && usesQslBuro(info.qslmgr),
        qslmgr: info.qslmgr || '',
      };
      line(`${statusOf(cache[call])}  ${(info.qslmgr || '').replace(/\s+/g, ' ').slice(0, 40)}`);
    }
    // Rate limit pause (skip after last item)
    if (i < calls.length - 1) await sleep(delayMs);
  }
  return { failed, cachedHits };
}

function statusOf(entry) {
  return !entry.found ? 'NOT-FOUND' : entry.buro ? 'BURO' : 'NO-BURO';
}

// Why a record is kept: 'call', 'manager', 'unknown' (only with --include-unknown) or '' = discard.
// Decided from the cache on every run, so the option also works for cached callsigns.
function keepReason(record, cache, includeUnknown) {
  const own = cache[record.call];
  const mgr = record.qslVia ? cache[record.qslVia] : null;
  if (own && own.found && own.buro) return 'call';
  if (mgr && mgr.found && mgr.buro) return 'manager';
  if (includeUnknown && !(own && own.found)) return 'unknown';
  return '';
}

/* ─────────────────────────────────────────────────────────────────────────── */
//  Main
/* ─────────────────────────────────────────────────────────────────────────── */
async function main() {
  const args = parseArgs(process.argv);

  if (args.help) {
    printHelp();
    process.exit(0);
  }

  const inputFile = args.positional[0];
  if (!inputFile) {
    console.error('Error: input ADIF file required.');
    printHelp();
    process.exit(1);
  }

  if (!fs.existsSync(inputFile)) {
    console.error(`Error: file not found: ${inputFile}`);
    process.exit(1);
  }

  // Resolve output path
  const defaultOut = inputFile.replace(/\.adi[f]?$/i, '') + '-buro.adi';
  const outputFile = args.output || defaultOut;
  const delayMs    = parseInt(args.delay, 10) || 1200;
  const cacheFile  = args.cache || '.qrz-cache.json';
  const includeUnknown = args['include-unknown'] === true;

  // QRZ session key
  let sessionKey = args.key;
  const login = args.username && args.password
    ? async () => { sessionKey = await qrzLogin(args.username, args.password); }
    : null;
  if (!sessionKey) {
    if (!login) {
      console.error('Error: provide --key or both --username and --password for QRZ.com');
      printHelp();
      process.exit(1);
    }
    console.log('Logging into QRZ.com…');
    await login();
    console.log('Session established.\n');
  }

  // Parse ADIF
  console.log(`Parsing ${path.basename(inputFile)}…`);
  // Older programs write Latin-1; reading it as UTF-8 would damage the text and the field lengths.
  const srcBytes = fs.readFileSync(inputFile);
  const encoding = isUtf8(srcBytes) ? 'utf8' : 'latin1';
  const srcText = srcBytes.toString(encoding);
  const { header, records } = parseAdif(srcText);
  const totalQsos = records.length;
  const uniqueCalls = [...new Set(records.map(r => r.call))];
  const managerCalls = [...new Set(records.map(r => r.qslVia).filter(Boolean))];
  const allCallsToQuery = [...new Set([...uniqueCalls, ...managerCalls])];
  console.log(`  Total QSOs : ${totalQsos}`);
  console.log(`  Unique calls: ${uniqueCalls.length}`);
  if (managerCalls.length) {
    console.log(`  QSL managers: ${managerCalls.length}`);
  }
  console.log(`  Total to query: ${allCallsToQuery.length}\n`);

  if (totalQsos === 0) {
    console.log('No records found. Exiting.');
    process.exit(0);
  }

  // Load cache
  const cache = loadCache(cacheFile);

  // Query QRZ (primary calls + any QSL manager calls)
  const total = allCallsToQuery.length;
  let failed, cachedHits;
  try {
    ({ failed, cachedHits } = await lookupAll({
      calls: allCallsToQuery,
      cache,
      lookup: call => qrzLookup(sessionKey, call),
      login,
      delayMs,
      sleep: ms => new Promise(r => setTimeout(r, ms)),
      log: console.log,
    }));
  } catch (err) {
    throw new Error(`${err.message}\nNo output file was written. Callsigns checked so far are cached; the next run continues from there.`);
  } finally {
    // Save cache, also after an error
    try {
      saveCache(cacheFile, cache);
      console.log(`\nCache saved to ${cacheFile}\n`);
    } catch (err) {
      console.error(`Warning: could not save cache to ${cacheFile}: ${err.message}\n`);
    }
  }

  // Filter records: keep if the station itself OR its QSL manager accepts BURO
  const kept = [];
  const discarded = [];
  const reasons = { call: 0, manager: 0, unknown: 0 };

  for (const r of records) {
    const reason = keepReason(r, cache, includeUnknown);
    if (reason) {
      kept.push(r);
      reasons[reason]++;
    } else {
      discarded.push(r);
    }
  }

  // Build output ADIF with the line endings of the input
  const eol = srcText.includes('\r\n') ? '\r\n' : '\n';
  const outText = [header, ...kept.map(r => r.raw)].filter(Boolean).join(eol) + eol;
  fs.writeFileSync(outputFile, outText, encoding);

  // Summary
  const nonBuroCount = discarded.length;
  const notFound = uniqueCalls.filter(c => cache[c] && !cache[c].found).length;

  console.log('═══════════════════════════════════════');
  console.log('  SUMMARY');
  console.log('═══════════════════════════════════════');
  console.log(`  Total QSOs          : ${totalQsos}`);
  console.log(`  Unique calls queried: ${total}`);
  console.log(`  Cache hits          : ${cachedHits}`);
  console.log(`  QSOs kept           : ${kept.length}`);
  console.log(`    Direct BURO       : ${reasons.call}`);
  if (reasons.manager > 0) {
    console.log(`    Via QSL manager   : ${reasons.manager}`);
  }
  if (reasons.unknown > 0) {
    console.log(`    Unknown (kept)    : ${reasons.unknown}`);
  }
  console.log(`  Non-BURO discarded  : ${nonBuroCount}`);
  if (notFound > 0) {
    console.log(`  Not found in QRZ    : ${notFound} (${includeUnknown ? 'kept' : 'discarded'})`);
  }
  console.log(`\n  Output written to   : ${outputFile}`);
  console.log('═══════════════════════════════════════\n');

  if (failed.length) {
    console.error(`Warning: ${failed.length} callsign(s) could not be checked: ${failed.join(', ')}`);
    console.error(`Their QSOs ${includeUnknown ? 'were kept' : 'are missing from the output unless their QSL manager accepts BURO'}. Run the same command again to check only these.`);
    process.exitCode = 2;
  }
}

main().catch(err => {
  console.error(`\nFatal error: ${err.message}`);
  process.exit(1);
});
