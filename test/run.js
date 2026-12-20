'use strict';
/* CP Runner tests · © 2026 Imudaypamu */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, run, assert } = require('./harness');
const J = require('../lib/judge');
const X = require('../lib/exec');
const tiers = require('../lib/tiers');

const SAMPLES = path.join(__dirname, '..', 'samples');
const PY = process.platform === 'win32' ? 'python' : 'python3';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-runner-test-'));
const write = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };

// ---------------------------------------------------------------- pure engine
test('command templates expand and split with quoted paths', () => {
  const v = J.vars('C:/My Files/a b.cpp', 'C:/tmp/out dir');
  assert.strictEqual(v.base, 'a b');
  const argv = J.splitArgs(J.expand(J.LANGS.cpp.compile, v));
  assert.deepStrictEqual(argv.slice(0, 4), ['g++', '-std=c++17', '-O2', '-Wall']);
  assert.ok(argv.includes('C:/My Files/a b.cpp'));
  assert.ok(argv.some((a) => a.startsWith(path.join('C:/tmp/out dir', 'a b'))));
  assert.deepStrictEqual(J.splitArgs('java -cp "" Main'), ['java', '-cp', '', 'Main']);
  assert.strictEqual(J.toolchain('cpp', { cpp: { compile: 'clang++ -O2 -o "{exe}" "{file}"' } }).compile.split(' ')[0], 'clang++');
  assert.strictEqual(J.toolchain('python', { python: { run: 'pypy3 "{file}"' } }).run, 'pypy3 "{file}"');
});

test('languages come from file extensions', () => {
  assert.strictEqual(J.langFromPath('a/B.CPP'), 'cpp');
  assert.strictEqual(J.langFromPath('x.cc'), 'cpp');
  assert.strictEqual(J.langFromPath('Main.java'), 'java');
  assert.strictEqual(J.langFromPath('sol.rs'), 'rust');
  assert.strictEqual(J.langFromPath('notes.md'), null);
  assert.strictEqual(Object.keys(J.LANGS).length, 9);
});

test('token comparison ignores spacing and blank lines', () => {
  assert.ok(J.compare('1 2\n3\n', '1   2 3').ok);
  assert.ok(J.compare('YES\n', 'YES\r\n\r\n').ok);
  const c = J.compare('3\n30\n', '3\n31\n');
  assert.strictEqual(c.ok, false); assert.strictEqual(c.line, 1); assert.strictEqual(c.expected, '30'); assert.strictEqual(c.got, '31');
  assert.match(J.compare('1 2 3', '1 2').message, /ends early: 3 values expected, 2 printed/);
  assert.match(J.compare('1', '1 2').message, /Extra output/);
});

test('line, exact, case-insensitive and float modes', () => {
  assert.ok(J.compare('a b\nc\n', 'a b  \nc', 'lines').ok);
  assert.strictEqual(J.compare('a b\n', 'a  b\n', 'lines').ok, false);
  assert.ok(J.compare('x\n', 'x', 'exact').ok);
  assert.strictEqual(J.compare('x \n', 'x\n', 'exact').ok, false);
  assert.ok(J.compare('Yes', 'YES', 'nocase').ok);
  assert.strictEqual(J.compare('Yes', 'YES', 'tokens').ok, false);
  assert.ok(J.compare('0.3333333', '0.33333331', 'float').ok);
  assert.ok(J.compare('1e9', '1000000000.0000001', 'float').ok);
  assert.strictEqual(J.compare('0.5', '0.51', 'float').ok, false);
  assert.strictEqual(J.compare('abc', 'abd', 'float').ok, false);
});

test('diff rows line up expected and output', () => {
  const d = J.diffLines('1\n2\n3\n', '1\n5\n');
  assert.strictEqual(d.rows.length, 3);
  assert.deepStrictEqual(d.rows.map((r) => r.same), [true, false, false]);
  assert.strictEqual(d.rows[2].got, null);
  assert.ok(J.diffLines('a  b', 'a b').rows[0].same);
});

test('verdicts: AC, WA, TLE, RE and no expected output', () => {
  assert.strictEqual(J.verdictOf({ code: 0, stdout: '3' }, '3').verdict, 'AC');
  assert.strictEqual(J.verdictOf({ code: 0, stdout: '4' }, '3').verdict, 'WA');
  assert.strictEqual(J.verdictOf({ code: null, timedOut: true, limitMs: 1000 }, '3').verdict, 'TLE');
  const re = J.verdictOf({ code: 1, stdout: '', stderr: 'Traceback...\nZeroDivisionError: division by zero\n' }, '3');
  assert.strictEqual(re.verdict, 'RE'); assert.match(re.message, /ZeroDivisionError/);
  assert.strictEqual(J.verdictOf({ code: 0, stdout: '3' }, '').verdict, 'NA');
  const s = J.summarize([{ verdict: 'AC', timeMs: 5, index: 0 }, { verdict: 'WA', timeMs: 9, index: 1 }, { verdict: 'TLE', timeMs: 1000, index: 2 }]);
  assert.deepStrictEqual([s.passed, s.total, s.verdict, s.failedOn, s.maxTimeMs], [1, 3, 'WA', 1, 1000]);
  assert.strictEqual(J.summarize([{ verdict: 'AC' }, { verdict: 'AC' }]).verdict, 'AC');
});

test('sample parsing: Codeforces, numbered samples and LeetCode', () => {
  const cf = J.parseSamples('Examples\nInput\n3\n1 2 3\nOutput\n6\nInput\n1\n5\nOutput\n5\nNote\nIn the first test...');
  assert.deepStrictEqual(cf, [{ input: '3\n1 2 3\n', output: '6\n' }, { input: '1\n5\n', output: '5\n' }]);
  const num = J.parseSamples('Sample Input 1\n4\n\nSample Output 1\nYES\n\nSample Input 2:\n0\nSample Output 2:\nNO\n');
  assert.deepStrictEqual(num.map((x) => x.output), ['YES\n', 'NO\n']);
  const lc = J.parseSamples('Example 1:\nInput: nums = [2,7,11,15], target = 9\nOutput: [0,1]\nExplanation: Because nums[0] + nums[1] == 9.\n');
  assert.deepStrictEqual(lc, [{ input: 'nums = [2,7,11,15], target = 9\n', output: '[0,1]\n' }]);
  assert.deepStrictEqual(J.parseSamples('Output the answer modulo 10^9+7.\nNo samples here'), []);
});

test('Competitive Companion import and file names', () => {
  const p = J.fromCompanion({ name: 'A. Watermelon', group: 'Codeforces - Beta Round #4', url: 'https://codeforces.com/problemset/problem/4/A', timeLimit: 1000, memoryLimit: 64, tests: [{ input: '8\r\n', output: 'YES\r\n' }] });
  assert.strictEqual(p.problem.timeLimit, 1000);
  assert.deepStrictEqual(p.tests.map((t) => [t.input, t.output]), [['8\n', 'YES\n']]);
  assert.ok(p.tests[0].id);
  assert.strictEqual(J.fileBase('A. Watermelon'), 'A_Watermelon');
  assert.strictEqual(J.fileBase('1234F - Déjà vu!'), 'P1234F_Deja_vu');
  assert.strictEqual(J.fileBase('***'), 'Problem');
  assert.match(J.stubFor('java', 'A_Watermelon'), /public class A_Watermelon/);
  assert.ok(J.testsPathFor('/w/a.cpp').endsWith(path.join('.cp', 'a.cpp.json')));
  const s = J.normalizeStore({ tests: [{ input: 'a\r\n', output: 'b' }] });
  assert.ok(s.tests[0].id); assert.strictEqual(s.tests[0].input, 'a\n'); assert.deepStrictEqual(s.history, []);
});

test('stress loop finds the smallest failing input (simulated programs)', async () => {
  // solution wrong whenever the input contains a 7; generator emits growing inputs, some with 7
  const gen = async (seed) => ({ code: 0, stdout: Array.from({ length: 1 + (seed % 9) }, (_, i) => (seed * 3 + i) % 10).join(' ') + '\n' });
  const brute = async (inp) => ({ code: 0, stdout: String(inp.split(' ').length) });
  const sol = async (inp) => ({ code: 0, stdout: String(inp.split(' ').length + (inp.includes('7') ? 1 : 0)), timeMs: 1 });
  const r = await J.stress({ gen, brute, sol }, { iterations: 100, shrink: 30 });
  assert.strictEqual(r.status, 'failed');
  assert.ok(r.failure.input.includes('7'));
  assert.ok(r.failure.input.trim().split(' ').length <= 3, 'shrunk: ' + r.failure.input);
  const ok = await J.stress({ gen, brute, sol: brute }, { iterations: 50 });
  assert.strictEqual(ok.status, 'passed'); assert.strictEqual(ok.iterations, 50);
  const bad = await J.stress({ gen: async () => ({ code: 1, stderr: 'boom' }), brute, sol }, {});
  assert.strictEqual(bad.status, 'error'); assert.strictEqual(bad.stage, 'generator');
});

test('history keeps the newest runs', () => {
  const store = J.emptyStore();
  for (let i = 0; i < 105; i++) J.pushHistory(store, J.historyEntry([{ verdict: i % 2 ? 'AC' : 'WA', timeMs: i }]));
  assert.strictEqual(store.history.length, 100);
  assert.strictEqual(store.history[99].maxTimeMs, 104);
});

test('plan: four Premium features, basic list, message gates', () => {
  assert.deepStrictEqual(tiers.premium.map((p) => p.id), ['stress', 'checker', 'history', 'watch']);
  assert.ok(tiers.basic.length >= 5);
  for (const f of Object.values(tiers.messages)) assert.ok(tiers.premium.some((p) => p.id === f));
});

// ---------------------------------------------------------------- real processes (Python is the one runtime every machine here has)
test('runs a real program: AC, WA, RE and TLE', async () => {
  const f = write('echo_sum.py', 'import sys\nprint(sum(map(int, sys.stdin.read().split())))\n');
  const prep = await X.prepare(f, 'python', { overrides: { python: { run: PY + ' "{file}"' } } });
  assert.ok(prep.ok && prep.skipped);
  const ac = await X.runTest(prep, { input: '1 2 3\n', output: '6\n' }, { timeLimitMs: 5000 });
  assert.strictEqual(ac.verdict, 'AC', JSON.stringify(ac)); assert.ok(ac.timeMs > 0);
  const wa = await X.runTest(prep, { input: '1 2\n', output: '4\n' }, { timeLimitMs: 5000 });
  assert.strictEqual(wa.verdict, 'WA');
  const g = write('crash.py', 'import sys\nx = 1 // 0\n');
  const re = await X.runTest(await X.prepare(g, 'python', { overrides: { python: { run: PY + ' "{file}"' } } }), { input: '', output: '1' }, { timeLimitMs: 5000 });
  assert.strictEqual(re.verdict, 'RE'); assert.match(re.message, /ZeroDivisionError/);
  const loop = write('spin.py', 'while True:\n    pass\n');
  const t0 = Date.now();
  const tle = await X.runTest(await X.prepare(loop, 'python', { overrides: { python: { run: PY + ' "{file}"' } } }), { input: '', output: '1' }, { timeLimitMs: 700 });
  assert.strictEqual(tle.verdict, 'TLE');
  assert.ok(Date.now() - t0 < 5000, 'killed promptly');
});

test('large input goes through stdin and big output is captured', async () => {
  const f = write('count.py', 'import sys\nd = sys.stdin.read().split()\nprint(len(d))\nprint("x" * 300000)\n');
  const prep = await X.prepare(f, 'python', { overrides: { python: { run: PY + ' "{file}"' } } });
  const input = Array.from({ length: 200000 }, (_, i) => i).join(' ');
  const r = await X.runProcess(prep.argv, { input, timeoutMs: 20000 });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout.split('\n')[0].trim(), '200000');
  assert.ok(r.stdout.length > 300000);
});

test('a missing compiler is a compilation error that says what to install', async () => {
  const f = write('x.cpp', 'int main(){}');
  const r = await X.prepare(f, 'cpp', { overrides: { cpp: { compile: 'no-such-compiler-xyz -o "{exe}" "{file}"' } } });
  assert.strictEqual(r.ok, false); assert.ok(r.missing);
  assert.match(r.stderr, /no-such-compiler-xyz.*not found/);
});

test('compiled languages: build once, reuse until the source changes', async () => {
  // A Python "compiler" that copies the source to {exe}.py lets us test the cache without g++.
  const compiler = write('fakecc.py', 'import sys, shutil\nshutil.copy(sys.argv[1], sys.argv[2] + ".py")\nprint("built", file=sys.stderr)\n');
  const ov = { cpp: { compile: `${PY} "${compiler}" "{file}" "{exe}"`, run: `${PY} "{exe}.py"` } };
  const f = write('prog.cpp', 'print(int(input()) * 2)\n');
  const a = await X.prepare(f, 'cpp', { overrides: ov });
  assert.ok(a.ok && !a.skipped, JSON.stringify(a));
  const b = await X.prepare(f, 'cpp', { overrides: ov });
  assert.ok(b.ok && b.skipped, 'cached');
  assert.strictEqual((await X.runTest(b, { input: '21\n', output: '42\n' }, { timeLimitMs: 5000 })).verdict, 'AC');
  fs.writeFileSync(f, 'print(int(input()) * 3)\n');
  const c = await X.prepare(f, 'cpp', { overrides: ov });
  assert.ok(c.ok && !c.skipped, 'rebuilt');
  const broken = await X.prepare(f, 'cpp', { overrides: { cpp: { compile: `${PY} -c "import sys; sys.stderr.write('prog.cpp:3: error: expected ;'); sys.exit(1)"`, run: 'x' } } });
  assert.strictEqual(broken.ok, false); assert.match(broken.stderr, /expected ;/);
});

test('custom checker (testlib order) accepts any valid answer', async () => {
  const chk = await X.prepare(path.join(SAMPLES, 'checker.py'), 'python', { overrides: { python: { run: PY + ' "{file}"' } } });
  const sol = write('any_pair.py', 'n = int(input())\nprint(1, n - 1)\n');
  const prep = await X.prepare(sol, 'python', { overrides: { python: { run: PY + ' "{file}"' } } });
  const r = await X.runTest(prep, { input: '10\n', output: '5 5\n' }, { timeLimitMs: 5000, checker: chk });
  assert.strictEqual(r.verdict, 'AC', r.message);
  const bad = write('bad_pair.py', 'print(2, 2)\n');
  const r2 = await X.runTest(await X.prepare(bad, 'python', { overrides: { python: { run: PY + ' "{file}"' } } }), { input: '10\n', output: '5 5\n' }, { timeLimitMs: 5000, checker: chk });
  assert.strictEqual(r2.verdict, 'WA'); assert.match(r2.message, /2 \+ 2 != 10/);
});

test('the samples behave as described: tour passes, max_pair fails, stress finds the bug', async () => {
  const ov = { python: { run: PY + ' "{file}"' } };
  const judgeFile = async (name) => {
    const file = path.join(SAMPLES, name); const store = J.normalizeStore(JSON.parse(fs.readFileSync(J.testsPathFor(file), 'utf8')));
    const prep = await X.prepare(file, 'python', { overrides: ov });
    const res = []; for (const t of store.tests) res.push(await X.runTest(prep, t, { timeLimitMs: 5000 }));
    return J.summarize(res.map((r, index) => Object.assign(r, { index })));
  };
  const a = await judgeFile('a_plus_b.py'); assert.deepStrictEqual([a.passed, a.total, a.verdict], [2, 2, 'AC']);
  const m = await judgeFile('max_pair.py'); assert.deepStrictEqual([m.passed, m.verdict, m.failedOn], [1, 'WA', 1]);
  const dir = path.join(SAMPLES, 'stress');
  const p = async (n) => X.prepare(path.join(dir, n), 'python', { overrides: ov });
  const [gen, brute, sol] = [await p('gen.py'), await p('brute.py'), await p('sol.py')];
  const r = await J.stress({
    gen: (seed) => X.runProcess(gen.argv.concat([String(seed)]), { timeoutMs: 5000 }),
    brute: (input) => X.runProcess(brute.argv, { input, timeoutMs: 5000 }),
    sol: (input) => X.runProcess(sol.argv, { input, timeoutMs: 5000 })
  }, { iterations: 120, shrink: 15 });
  assert.strictEqual(r.status, 'failed', JSON.stringify(r).slice(0, 300));
  assert.strictEqual(r.failure.verdict, 'WA');
});

run().then(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* temp */ } });
