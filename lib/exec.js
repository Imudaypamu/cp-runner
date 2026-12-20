'use strict';
/* CP Runner process layer · © 2026 Imudaypamu · https://github.com/Imudaypamu/cp-runner
   Compiles once per source change and runs programs with a time limit, stdin and an output cap. */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const J = require('./judge');

const WIN = process.platform === 'win32';
const BUILD_ROOT = path.join(os.tmpdir(), 'cp-runner-build');

function outDirFor(file) {
  const dir = path.join(BUILD_ROOT, crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 16));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function killTree(child) {
  try {
    if (WIN) cp.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch (e) { /* already gone */ }
}

/**
 * Run argv with input on stdin. Resolves (never rejects) to
 * { code, signal, stdout, stderr, timeMs, timedOut, truncated, error, limitMs }.
 */
function runProcess(argv, opts = {}) {
  const limitMs = opts.timeoutMs || 0; const cap = opts.maxOutput || 8 * 1024 * 1024;
  return new Promise((resolve) => {
    let child; let shellRetry = false;
    const start = (useShell) => {
      try {
        child = useShell
          ? cp.spawn(argv.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' '), [], { cwd: opts.cwd, shell: true, windowsHide: true, env: opts.env || process.env })
          : cp.spawn(argv[0], argv.slice(1), { cwd: opts.cwd, windowsHide: true, env: opts.env || process.env });
      } catch (e) { resolve({ code: -1, stdout: '', stderr: '', timeMs: 0, error: e.message, limitMs }); return; }
      const out = []; const err = []; let outLen = 0; let errLen = 0; let truncated = false; let timedOut = false; let done = false;
      const t0 = process.hrtime.bigint();
      const timer = limitMs ? setTimeout(() => { timedOut = true; killTree(child); }, limitMs) : null;
      child.stdout.on('data', (b) => { if (outLen < cap) { out.push(b); outLen += b.length; } else if (!truncated) { truncated = true; killTree(child); } });
      child.stderr.on('data', (b) => { if (errLen < 256 * 1024) { err.push(b); errLen += b.length; } });
      child.stdin.on('error', () => { /* program exited before reading all input */ });
      child.on('error', (e) => {
        if (done) return; done = true; if (timer) clearTimeout(timer);
        if (e.code === 'ENOENT' && WIN && !useShell && !shellRetry) { shellRetry = true; start(true); return; }
        resolve({ code: -1, stdout: '', stderr: '', timeMs: 0, error: e.code === 'ENOENT' ? `“${argv[0]}” was not found. Install it or set its command in Settings → CP Runner → Toolchains.` : e.message, limitMs });
      });
      child.on('close', (code, signal) => {
        if (done) return; done = true; if (timer) clearTimeout(timer);
        const timeMs = Number(process.hrtime.bigint() - t0) / 1e6;
        let stdout = Buffer.concat(out).toString('utf8'); if (truncated) stdout = stdout.slice(0, cap) + '\n… output cut at ' + Math.round(cap / 1048576) + ' MB';
        const stderr = Buffer.concat(err).toString('utf8');
        // cmd.exe reports a missing command as exit code 9009 / 1 with a message on stderr.
        if (useShell && (code === 9009 || /is not recognized as an internal or external command/i.test(stderr))) {
          resolve({ code: -1, stdout: '', stderr, timeMs, error: `“${argv[0]}” was not found. Install it or set its command in Settings → CP Runner → Toolchains.`, limitMs }); return;
        }
        resolve({ code: code === null ? -1 : code, signal: signal || null, stdout, stderr, timeMs, timedOut, truncated, limitMs });
      });
      if (opts.input !== undefined && opts.input !== null) child.stdin.end(String(opts.input));
      else child.stdin.end();
    };
    start(false);
  });
}

/**
 * Compile (if the language needs it and the source changed) and return how to run the program.
 * → { ok, skipped, stderr, timeMs, argv, out, tool } ; ok=false means a compilation error.
 */
async function prepare(file, lang, opts = {}) {
  const tool = J.toolchain(lang, opts.overrides);
  if (!tool) return { ok: false, stderr: `No toolchain for “${lang}”.`, argv: null };
  const out = outDirFor(file); const v = J.vars(file, out);
  const runArgv = J.splitArgs(J.expand(tool.run, v));
  if (!tool.compile) return { ok: true, skipped: true, argv: runArgv, out, tool, timeMs: 0 };
  const src = fs.readFileSync(file);
  const key = crypto.createHash('sha1').update(src).update('\0' + tool.compile).digest('hex');
  const stamp = path.join(out, path.basename(file) + '.stamp');
  try { if (!opts.force && fs.readFileSync(stamp, 'utf8') === key) return { ok: true, skipped: true, argv: runArgv, out, tool, timeMs: 0 }; } catch (e) { /* first build */ }
  const r = await runProcess(J.splitArgs(J.expand(tool.compile, v)), { cwd: path.dirname(file), timeoutMs: opts.compileTimeoutMs || 60000 });
  if (r.error) return { ok: false, stderr: r.error, argv: runArgv, out, tool, timeMs: r.timeMs, missing: true };
  if (r.timedOut) return { ok: false, stderr: 'Compilation took longer than ' + Math.round((opts.compileTimeoutMs || 60000) / 1000) + ' s.', argv: runArgv, out, tool, timeMs: r.timeMs };
  if (r.code !== 0) return { ok: false, stderr: (r.stderr + '\n' + r.stdout).trim(), argv: runArgv, out, tool, timeMs: r.timeMs };
  try { fs.writeFileSync(stamp, key); } catch (e) { /* cache only */ }
  return { ok: true, skipped: false, argv: runArgv, out, tool, timeMs: r.timeMs, warnings: r.stderr.trim() };
}

/** Run one test against a prepared program. */
async function runTest(prep, test, opts = {}) {
  const r = await runProcess(prep.argv.concat(opts.args || []), { cwd: opts.cwd, input: test.input, timeoutMs: opts.timeLimitMs || 3000, maxOutput: opts.maxOutput });
  if (opts.checker) {
    if (r.error || r.timedOut || r.code !== 0 || r.signal) return Object.assign(r, J.verdictOf(r, test.output, opts.mode));
    const c = await runChecker(opts.checker, test, r.stdout, opts);
    return Object.assign(r, c);
  }
  return Object.assign(r, J.verdictOf(r, test.output, opts.mode, { epsilon: opts.epsilon }));
}

/** testlib order: checker <input> <contestant output> <jury answer>; exit 0 = accepted. */
async function runChecker(checkerPrep, test, got, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-runner-chk-'));
  try {
    const fi = path.join(dir, 'input.txt'); const fo = path.join(dir, 'output.txt'); const fa = path.join(dir, 'answer.txt');
    fs.writeFileSync(fi, test.input || ''); fs.writeFileSync(fo, got || ''); fs.writeFileSync(fa, test.output || '');
    const r = await runProcess(checkerPrep.argv.concat([fi, fo, fa]), { cwd: opts.cwd, timeoutMs: 10000 });
    const text = J.firstLine(r.stderr) || J.firstLine(r.stdout);
    if (r.error) return { verdict: 'RE', message: 'Checker: ' + r.error };
    if (r.timedOut) return { verdict: 'RE', message: 'Checker timed out' };
    return r.code === 0 ? { verdict: 'AC', message: text ? 'Checker: ' + text : 'Checker accepted' } : { verdict: 'WA', message: 'Checker: ' + (text || 'rejected (exit code ' + r.code + ')') };
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* temp */ } }
}

/** Is a toolchain installed? Runs “<tool> --version”. */
async function probe(cmd) {
  const exe = J.splitArgs(cmd)[0]; if (!exe || /\{/.test(exe)) return { ok: true, version: 'built program' };
  const flag = /^java(c)?$/i.test(exe) ? '-version' : '--version';
  const r = await runProcess([exe, flag], { timeoutMs: 15000 });
  if (r.error) return { ok: false, exe, version: '' };
  const first = ((r.stdout || '') + '\n' + (r.stderr || '')).split('\n').map((s) => s.trim()).filter(Boolean)[0] || '';
  return { ok: r.code === 0, exe, version: first.slice(0, 90) };
}

module.exports = { runProcess, prepare, runTest, runChecker, probe, outDirFor, BUILD_ROOT };
