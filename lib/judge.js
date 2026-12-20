'use strict';
/* CP Runner judge engine · © 2026 Imudaypamu · https://github.com/Imudaypamu/cp-runner
   Pure functions: languages, command templates, output comparison, diffs, sample parsing,
   Competitive Companion import, verdicts and the stress-test loop. No VS Code, no processes. */
const path = require('path');

const WIN = process.platform === 'win32';

/** Default toolchains. {file} {dir} {base} {out} {exe} are filled in by expand(). */
const LANGS = {
  cpp: { label: 'C++', ext: ['.cpp', '.cc', '.cxx'], compile: 'g++ -std=c++17 -O2 -Wall -o "{exe}" "{file}"', run: '"{exe}"' },
  c: { label: 'C', ext: ['.c'], compile: 'gcc -std=c11 -O2 -Wall -o "{exe}" "{file}" -lm', run: '"{exe}"' },
  python: { label: 'Python', ext: ['.py'], compile: '', run: WIN ? 'python "{file}"' : 'python3 "{file}"' },
  java: { label: 'Java', ext: ['.java'], compile: 'javac -encoding UTF-8 -d "{out}" "{file}"', run: 'java -Xss256m -cp "{out}" {base}' },
  javascript: { label: 'JavaScript', ext: ['.js', '.mjs'], compile: '', run: 'node "{file}"' },
  go: { label: 'Go', ext: ['.go'], compile: 'go build -o "{exe}" "{file}"', run: '"{exe}"' },
  rust: { label: 'Rust', ext: ['.rs'], compile: 'rustc -O --edition 2021 -o "{exe}" "{file}"', run: '"{exe}"' },
  kotlin: { label: 'Kotlin', ext: ['.kt'], compile: 'kotlinc "{file}" -include-runtime -d "{out}/{base}.jar"', run: 'java -Xss256m -jar "{out}/{base}.jar"' },
  ruby: { label: 'Ruby', ext: ['.rb'], compile: '', run: 'ruby "{file}"' }
};

const EXT_LANG = {};
for (const [id, l] of Object.entries(LANGS)) for (const e of l.ext) EXT_LANG[e] = id;
const langFromPath = (file) => EXT_LANG[path.extname(String(file)).toLowerCase()] || null;

/** Starter code for a new problem file. */
const STUBS = {
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n    return 0;\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n\n    return 0;\n}\n',
  python: 'import sys\ninput = sys.stdin.readline\n\n\ndef main():\n    pass\n\n\nmain()\n',
  java: 'import java.io.*;\nimport java.util.*;\n\npublic class {base} {\n    public static void main(String[] args) throws IOException {\n        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));\n\n    }\n}\n',
  javascript: "const data = require('fs').readFileSync(0, 'utf8').split(/\\s+/).filter(Boolean);\nlet p = 0;\nconst next = () => data[p++];\n\n",
  go: 'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\tin := bufio.NewReader(os.Stdin)\n\tout := bufio.NewWriter(os.Stdout)\n\tdefer out.Flush()\n\t_ = in\n\tfmt.Fprintln(out)\n}\n',
  rust: 'use std::io::{self, Read, Write};\n\nfn main() {\n    let mut s = String::new();\n    io::stdin().read_to_string(&mut s).unwrap();\n    let mut it = s.split_ascii_whitespace();\n    let out = io::stdout();\n    let mut out = out.lock();\n    let _ = (&mut it, &mut out);\n    writeln!(out).unwrap();\n}\n',
  kotlin: 'fun main() {\n    val br = System.`in`.bufferedReader()\n\n}\n',
  ruby: 'n = gets.to_i\n'
};

/** Fill a command template. */
function expand(tpl, v) {
  return String(tpl || '').replace(/\{(file|dir|base|out|exe|name)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));
}
/** Split a command line into argv, honouring double quotes ("C:\My Files\a.exe" stays one argument). */
function splitArgs(line) {
  const out = []; let cur = ''; let q = false; let any = false;
  for (const ch of String(line)) {
    if (ch === '"') { q = !q; any = true; continue; }
    if (!q && /\s/.test(ch)) { if (any || cur) out.push(cur); cur = ''; any = false; continue; }
    cur += ch; any = true;
  }
  if (any || cur) out.push(cur);
  return out;
}
/** Variables for one source file. outDir is a private build folder for this file. */
function vars(file, outDir) {
  const base = path.basename(file, path.extname(file));
  return { file, dir: path.dirname(file), base, name: path.basename(file), out: outDir, exe: path.join(outDir, base + (WIN ? '.exe' : '')) };
}
/** Resolve the toolchain for a language, with user overrides ({ cpp: { compile, run } }). */
function toolchain(lang, overrides) {
  const d = LANGS[lang]; if (!d) return null;
  const o = (overrides && overrides[lang]) || {};
  return { id: lang, label: d.label, compile: o.compile !== undefined ? o.compile : d.compile, run: o.run || d.run };
}

// ---------------------------------------------------------------- comparison
const MODES = {
  tokens: 'Tokens: ignore all extra spaces and blank lines (most judges)',
  lines: 'Lines: same lines, ignoring trailing spaces',
  exact: 'Exact: byte for byte (only the final newline is ignored)',
  float: 'Numbers: tokens, with numbers equal within an error of 1e-6',
  nocase: 'Tokens, ignoring upper and lower case (YES = yes)'
};
const norm = (s) => String(s === undefined || s === null ? '' : s).replace(/\r\n?/g, '\n');
const tokensOf = (s) => norm(s).split(/\s+/).filter(Boolean);
const NUMRE = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Where is token i? Returns 0-based line and the line's text. */
function locateToken(text, idx) {
  const lines = norm(text).split('\n'); let seen = 0;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].split(/\s+/).filter(Boolean);
    if (seen + t.length > idx) return { line: i, col: idx - seen };
    seen += t.length;
  }
  return { line: Math.max(0, lines.length - 1), col: 0 };
}
const short = (s, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/**
 * Compare a program's output with the expected answer.
 * Returns { ok, message, line (0-based, in the output), expected, got }.
 */
function compare(expected, got, mode = 'tokens', opts = {}) {
  const eps = opts.epsilon || 1e-6;
  if (mode === 'exact' || mode === 'lines') {
    const strip = (s) => { let l = norm(s).split('\n'); if (mode === 'lines') l = l.map((x) => x.replace(/[ \t]+$/, '')); while (l.length && l[l.length - 1] === '') l.pop(); return l; };
    const a = strip(expected); const b = strip(got);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) {
        if (b[i] === undefined) return { ok: false, line: i, expected: a[i], got: '', message: `Output ends early: line ${i + 1} is missing (expected “${short(a[i])}”)` };
        if (a[i] === undefined) return { ok: false, line: i, expected: '', got: b[i], message: `Extra output from line ${i + 1}: “${short(b[i])}”` };
        return { ok: false, line: i, expected: a[i], got: b[i], message: `Line ${i + 1} differs: expected “${short(a[i])}”, got “${short(b[i])}”` };
      }
    }
    return { ok: true, message: 'Accepted' };
  }
  const a = tokensOf(expected); const b = tokensOf(got);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i]; const y = b[i];
    if (y === undefined) return { ok: false, line: locateToken(got, Math.max(0, b.length - 1)).line + (b.length ? 1 : 0), expected: x, got: '', message: `Output ends early: ${a.length} values expected, ${b.length} printed (next expected “${short(x)}”)` };
    if (x === undefined) return { ok: false, line: locateToken(got, i).line, expected: '', got: y, message: `Extra output: value ${i + 1} “${short(y)}” was not expected` };
    let same = x === y;
    if (!same && mode === 'nocase') same = x.toLowerCase() === y.toLowerCase();
    if (!same && mode === 'float' && NUMRE.test(x) && NUMRE.test(y)) {
      const p = parseFloat(x); const q = parseFloat(y);
      same = Math.abs(p - q) <= eps || Math.abs(p - q) <= eps * Math.max(Math.abs(p), Math.abs(q));
    }
    if (!same) {
      const where = locateToken(got, i);
      return { ok: false, line: where.line, expected: x, got: y, message: `Value ${i + 1} (line ${where.line + 1}) differs: expected “${short(x)}”, got “${short(y)}”` };
    }
  }
  return { ok: true, message: 'Accepted' };
}

/** Line-by-line view of expected vs got for the dashboard. */
function diffLines(expected, got, mode = 'tokens', max = 400) {
  const strip = (s) => { const l = norm(s).split('\n'); while (l.length && l[l.length - 1].trim() === '') l.pop(); return l; };
  const a = strip(expected); const b = strip(got);
  const eq = (x, y) => {
    if (x === undefined || y === undefined) return false;
    if (mode === 'exact') return x === y;
    if (mode === 'lines') return x.replace(/[ \t]+$/, '') === y.replace(/[ \t]+$/, '');
    return compare(x, y, mode).ok;
  };
  const rows = []; const n = Math.max(a.length, b.length);
  for (let i = 0; i < Math.min(n, max); i++) rows.push({ n: i + 1, exp: a[i] === undefined ? null : a[i], got: b[i] === undefined ? null : b[i], same: eq(a[i], b[i]) });
  return { rows, truncated: n > max, expLines: a.length, gotLines: b.length };
}

// ---------------------------------------------------------------- verdicts
const VERDICTS = {
  AC: { label: 'Accepted', status: 'good' },
  WA: { label: 'Wrong answer', status: 'critical' },
  TLE: { label: 'Time limit exceeded', status: 'serious' },
  RE: { label: 'Runtime error', status: 'critical' },
  CE: { label: 'Compilation error', status: 'critical' },
  NA: { label: 'No expected output', status: 'info' },
  SK: { label: 'Skipped', status: 'info' }
};

/** Classify one run. r = { timedOut, code, signal, error, stdout, stderr }. */
function verdictOf(r, expected, mode, opts) {
  if (r.error) return { verdict: 'RE', message: r.error };
  if (r.timedOut) return { verdict: 'TLE', message: `Still running after ${r.limitMs} ms` };
  if (r.code !== 0 || r.signal) return { verdict: 'RE', message: `Exited with ${r.signal ? 'signal ' + r.signal : 'code ' + r.code}${firstLine(r.stderr) ? ': ' + firstLine(r.stderr) : ''}` };
  if (expected === undefined || expected === null || String(expected).trim() === '') return { verdict: 'NA', message: 'No expected output: check the output by eye' };
  const c = compare(expected, r.stdout, mode, opts);
  return { verdict: c.ok ? 'AC' : 'WA', message: c.message, cmp: c };
}
const firstLine = (s) => { const l = norm(s).split('\n').map((x) => x.trim()).filter(Boolean); return l.length ? short(l[l.length - 1], 160) : ''; };

/** Overall result of a run of several tests. */
function summarize(results) {
  const list = results.filter((r) => r && r.verdict !== 'SK');
  const passed = list.filter((r) => r.verdict === 'AC').length;
  const firstBad = list.find((r) => r.verdict !== 'AC' && r.verdict !== 'NA');
  const times = list.map((r) => r.timeMs || 0);
  return {
    total: list.length, passed,
    verdict: list.some((r) => r.verdict === 'CE') ? 'CE' : firstBad ? firstBad.verdict : list.length && list.every((r) => r.verdict === 'NA') ? 'NA' : list.length ? 'AC' : 'NA',
    failedOn: firstBad ? firstBad.index : null,
    maxTimeMs: times.length ? Math.max(...times) : 0,
    totalTimeMs: times.reduce((a, b) => a + b, 0)
  };
}

// ---------------------------------------------------------------- tests & samples
let seq = 0;
const newId = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);
const clean = (s) => norm(s).replace(/^\n+/, '').replace(/[ \t]+$/gm, '').replace(/\n*$/, '\n');

/** Problem statement text → [{input, output}]. Understands “Input / Output”, “Sample Input 1”, “Example 2”, and LeetCode “Input: … Output: …”. */
function parseSamples(text) {
  const lines = norm(text).split('\n');
  const HEAD = /^\s*(?:sample\s*|example\s*)?(?:test\s*)?(input|output|stdin|stdout|explanation)\b\s*(?:#?\s*\d+)?\s*(:)?\s*(.*)$/i;
  const blocks = []; let cur = null;
  for (const raw of lines) {
    const m = raw.match(HEAD);
    if (m && (m[3] === '' || m[2] === ':')) {
      const kind = /^(input|stdin)$/i.test(m[1]) ? 'in' : /^(output|stdout)$/i.test(m[1]) ? 'out' : 'skip';
      cur = { kind, lines: m[3] ? [m[3]] : [] }; blocks.push(cur); continue;
    }
    if (/^\s*(?:sample|example)\s*(?:test\s*)?(?:case\s*)?#?\s*\d*\s*:?\s*$/i.test(raw) || /^\s*(note|constraints?|copy)\s*:?\s*$/i.test(raw)) { cur = null; continue; }
    if (cur) cur.lines.push(raw);
  }
  const out = []; let pending = null;
  for (const b of blocks) {
    const body = b.lines.join('\n').replace(/^\n+|\s+$/g, '');
    if (b.kind === 'in') pending = body;
    else if (b.kind === 'out' && pending !== null) { out.push({ input: clean(pending), output: clean(body) }); pending = null; }
  }
  if (pending !== null && pending.trim()) out.push({ input: clean(pending), output: '' });
  return out;
}

/** Competitive Companion payload → problem + tests. */
function fromCompanion(p) {
  return {
    problem: { name: String(p.name || 'Problem'), group: String(p.group || ''), url: String(p.url || ''), timeLimit: +p.timeLimit || 0, memoryLimit: +p.memoryLimit || 0, interactive: !!p.interactive },
    tests: (p.tests || []).map((t) => ({ id: newId(), input: clean(t.input), output: clean(t.output) }))
  };
}
/** A file name for a problem title: “A. Watermelon” → “A_Watermelon”. Always a valid Java / Kotlin class name. */
function fileBase(name) {
  let s = String(name || 'Problem').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  if (!s) s = 'Problem';
  if (/^\d/.test(s)) s = 'P' + s;
  return s;
}
function stubFor(lang, base) { return (STUBS[lang] || '').replace(/\{base\}/g, base); }

/** Where the tests of a source file live. */
function testsPathFor(file, folder = '.cp') { return path.join(path.dirname(file), folder, path.basename(file) + '.json'); }
function emptyStore() { return { version: 1, problem: null, tests: [], checker: null, stress: null, history: [] }; }
function normalizeStore(x) {
  const s = Object.assign(emptyStore(), x && typeof x === 'object' ? x : {});
  s.tests = (Array.isArray(s.tests) ? s.tests : []).map((t) => ({ id: t.id || newId(), input: norm(t.input), output: norm(t.output), name: t.name || '' }));
  s.history = Array.isArray(s.history) ? s.history : [];
  return s;
}

// ---------------------------------------------------------------- stress testing
/**
 * Generator → brute force → solution, until they disagree.
 * io: { gen(seed) → run, brute(input) → run, sol(input) → run } where run = { stdout, stderr, code, timedOut, timeMs, error }.
 * After the first failure it keeps looking for `shrink` more iterations and keeps the shortest failing input.
 */
async function stress(io, opts = {}) {
  const iterations = opts.iterations || 200; const budget = opts.timeBudgetMs || 60000; const mode = opts.mode || 'tokens';
  const shrink = opts.shrink === undefined ? 40 : opts.shrink; const seed0 = opts.seed || 1;
  const t0 = Date.now(); let found = null; let i = 0; let afterFound = 0; let maxSol = 0; let maxBrute = 0;
  for (i = 0; i < iterations + shrink; i++) {
    if (found && afterFound++ >= shrink) break;
    if (!found && i >= iterations) break;
    if (Date.now() - t0 > budget) break;
    if (opts.cancelled && opts.cancelled()) break;
    const seed = seed0 + i;
    const g = await io.gen(seed);
    if (g.error || g.timedOut || g.code !== 0) return { status: 'error', stage: 'generator', iteration: i + 1, seed, message: g.error || (g.timedOut ? 'generator timed out' : 'generator exited with code ' + g.code + ': ' + firstLine(g.stderr)), elapsedMs: Date.now() - t0 };
    const input = norm(g.stdout);
    const b = await io.brute(input);
    if (b.error || b.timedOut || b.code !== 0) return { status: 'error', stage: 'brute force', iteration: i + 1, seed, input, message: b.error || (b.timedOut ? 'brute force timed out' : 'brute force exited with code ' + b.code + ': ' + firstLine(b.stderr)), elapsedMs: Date.now() - t0 };
    const s = await io.sol(input);
    maxSol = Math.max(maxSol, s.timeMs || 0); maxBrute = Math.max(maxBrute, b.timeMs || 0);
    const v = verdictOf(s, b.stdout, mode);
    if (opts.onProgress) opts.onProgress(i + 1, found);
    if (v.verdict !== 'AC') {
      if (!found || input.length < found.input.length) found = { iteration: i + 1, seed, input, expected: norm(b.stdout), got: norm(s.stdout), stderr: s.stderr, verdict: v.verdict, message: v.message };
    }
  }
  return { status: found ? 'failed' : 'passed', iterations: found ? found.iteration : i, ran: i, failure: found, elapsedMs: Date.now() - t0, maxSolMs: maxSol, maxBruteMs: maxBrute };
}

// ---------------------------------------------------------------- history
function historyEntry(results, extra = {}) {
  const s = summarize(results);
  return Object.assign({ at: Date.now(), passed: s.passed, total: s.total, verdict: s.verdict, maxTimeMs: Math.round(s.maxTimeMs), verdicts: results.map((r) => r.verdict), times: results.map((r) => Math.round(r.timeMs || 0)) }, extra);
}
function pushHistory(store, entry, cap = 100) { store.history = (store.history || []).concat(entry).slice(-cap); return store; }

module.exports = {
  LANGS, EXT_LANG, STUBS, MODES, VERDICTS, langFromPath, expand, splitArgs, vars, toolchain,
  compare, diffLines, verdictOf, summarize, parseSamples, fromCompanion, fileBase, stubFor,
  testsPathFor, emptyStore, normalizeStore, newId, stress, historyEntry, pushHistory, norm, firstLine
};
