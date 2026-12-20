'use strict';
/* CP Runner · © 2026 Imudaypamu · https://github.com/Imudaypamu/cp-runner */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const http = require('http');
const J = require('./lib/judge');
const X = require('./lib/exec');
const { createPanel } = require('./lib/panel');
const { createPremium } = require('./lib/premium');

const SECTION = 'cpRunner';
const VIEW = 'cpRunner.dashboard';
let ctx; let premium; let dash = null; let status; let lensEmitter; let server = null; let serverState = { state: 'off' };
let current = null; // the source file the dashboard shows
const running = new Set();
const results = new Map(); // file → last judge result
const stressResults = new Map(); // file → last stress result
let toolProbe = null; // { lang: { ok, version, exe } }
const cfg = () => vscode.workspace.getConfiguration(SECTION);
const pro = () => premium && premium.isPro();
const fileOf = (doc) => (doc && doc.uri.scheme === 'file' && J.langFromPath(doc.fileName) ? doc.fileName : null);
const rel = (f) => vscode.workspace.asRelativePath(f, false);

// ------------------------------------------------------------------ test store (.cp/<file>.json next to the source)
const storePath = (file) => J.testsPathFor(file, cfg().get('testsFolder', '.cp') || '.cp');
function loadStore(file) {
  try { return J.normalizeStore(JSON.parse(fs.readFileSync(storePath(file), 'utf8'))); } catch (e) { return J.emptyStore(); }
}
function saveStore(file, store) {
  const p = storePath(file); fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(store, null, 2) + '\n');
}
const overrides = () => cfg().get('toolchains', {}) || {};
const modeOf = (store) => store.mode || cfg().get('compareMode', 'tokens');
const limitOf = (store) => store.timeLimitMs || cfg().get('timeLimitMs', 0) || (store.problem && store.problem.timeLimit) || 3000;

// ------------------------------------------------------------------ judging
async function runTests(file, opts = {}) {
  if (!file) { vscode.window.showInformationMessage('CP Runner: open a C++, C, Python, Java, JavaScript, Go, Rust, Kotlin or Ruby file first.'); return null; }
  if (running.has(file)) return null;
  const doc = vscode.workspace.textDocuments.find((d) => d.fileName === file);
  if (doc && doc.isDirty && cfg().get('saveBeforeRun', true)) await doc.save();
  const store = loadStore(file); const lang = J.langFromPath(file);
  const tests = opts.ids ? store.tests.filter((t) => opts.ids.includes(t.id)) : store.tests;
  current = file;
  if (!tests.length) {
    if (!opts.quiet) {
      const pick = await vscode.window.showInformationMessage(`CP Runner: ${path.basename(file)} has no tests yet.`, 'Paste samples', 'Add a test', 'Open CP Runner');
      if (pick === 'Paste samples') await pasteSamples(file); else if (pick === 'Add a test') openDashboard({ addTest: true }); else if (pick) openDashboard();
    }
    return null;
  }
  running.add(file); setStatusRunning(file); if (dash) dash.post('running', { ids: tests.map((t) => t.id), at: Date.now() });
  if (cfg().get('showPanelOnRun', true) && !opts.quiet) openDashboard({ preserveFocus: true });
  try {
    const prep = await X.prepare(file, lang, { overrides: overrides() });
    const prev = results.get(file);
    const rows = {};
    if (opts.ids && prev && prev.compile && prev.compile.ok) Object.assign(rows, prev.rows);
    let compile = { ok: prep.ok, skipped: prep.skipped, stderr: prep.stderr || prep.warnings || '', timeMs: prep.timeMs || 0, missing: !!prep.missing };
    let checker = null;
    if (prep.ok && store.checker && store.checker.file) {
      if (pro()) {
        const cf = path.resolve(path.dirname(file), store.checker.file);
        const cl = J.langFromPath(cf);
        checker = cl && fs.existsSync(cf) ? await X.prepare(cf, cl, { overrides: overrides() }) : { ok: false, stderr: `Checker ${store.checker.file} not found` };
        if (!checker.ok) { compile = { ok: false, stderr: 'Checker: ' + checker.stderr, checker: true }; }
      }
    }
    const mode = modeOf(store); const limit = limitOf(store);
    for (const t of tests) {
      const index = store.tests.indexOf(t);
      if (!compile.ok) { rows[t.id] = { id: t.id, index, verdict: 'CE', message: 'Compilation error', timeMs: 0 }; continue; }
      const r = await X.runTest(prep, t, { cwd: path.dirname(file), timeLimitMs: limit, mode, epsilon: cfg().get('epsilon', 1e-6), checker: checker && checker.ok ? checker : null });
      rows[t.id] = {
        id: t.id, index, verdict: r.verdict, message: r.message, timeMs: Math.round(r.timeMs || 0),
        stdout: cap(r.stdout, 64 * 1024), stderr: cap(r.stderr, 8 * 1024), code: r.code,
        diff: (r.verdict === 'WA' || r.verdict === 'AC') && t.output ? J.diffLines(t.output, r.stdout || '', mode, 300) : null,
        line: r.cmp ? r.cmp.line : null
      };
      if (dash) dash.post('testDone', rows[t.id]);
    }
    const ordered = store.tests.map((t, index) => rows[t.id] ? Object.assign(rows[t.id], { index }) : { id: t.id, index, verdict: 'SK' });
    const summary = J.summarize(ordered);
    const result = { at: Date.now(), compile, rows, summary, mode, limit, lang };
    results.set(file, result);
    if (pro() && !opts.ids) { J.pushHistory(store, J.historyEntry(ordered.filter((r) => r.verdict !== 'SK'), { reason: opts.reason || 'run' })); saveStore(file, store); }
    if (!opts.quiet && !dash && cfg().get('notify', true)) notify(file, result);
    return result;
  } finally {
    running.delete(file); lensEmitter.fire(); updateStatus(); refreshDash();
  }
}
const cap = (s, n) => (s && s.length > n ? s.slice(0, n) + `\n… (${Math.round(s.length / 1024)} KB, shortened)` : s || '');
function notify(file, r) {
  const s = r.summary;
  if (!r.compile.ok) vscode.window.showErrorMessage(`CP Runner: compilation error in ${path.basename(file)}`, 'Show').then((x) => x && openDashboard());
  else if (s.verdict === 'AC') vscode.window.showInformationMessage(`CP Runner: ✓ all ${s.total} tests passed (${s.maxTimeMs} ms max)`);
  else vscode.window.showWarningMessage(`CP Runner: ${J.VERDICTS[s.verdict].label} on test ${(s.failedOn ?? 0) + 1} · ${s.passed}/${s.total} passed`, 'Show diff').then((x) => x && openDashboard());
}

// ------------------------------------------------------------------ tests: add, paste, edit
async function pasteSamples(file) {
  file = file || current || fileOf(vscode.window.activeTextEditor && vscode.window.activeTextEditor.document);
  if (!file) return;
  const text = await vscode.env.clipboard.readText();
  const found = J.parseSamples(text);
  if (!found.length) {
    vscode.window.showWarningMessage('CP Runner: no “Input / Output” samples found in the clipboard. Copy the whole Examples section of the problem, or use Competitive Companion.');
    return;
  }
  const store = loadStore(file);
  found.forEach((t) => store.tests.push({ id: J.newId(), input: t.input, output: t.output, name: '' }));
  saveStore(file, store); current = file;
  vscode.window.showInformationMessage(`CP Runner: added ${found.length} test${found.length === 1 ? '' : 's'} from the clipboard.`);
  lensEmitter.fire(); openDashboard();
}

// ------------------------------------------------------------------ Competitive Companion
function startServer() {
  stopServer();
  if (!cfg().get('companion.enabled', true)) { serverState = { state: 'off' }; return; }
  const port = cfg().get('companion.port', 27121);
  server = http.createServer((req, res) => {
    if (req.method !== 'POST') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('CP Runner is listening for Competitive Companion.'); return; }
    let body = ''; let size = 0;
    req.on('data', (c) => { size += c.length; if (size < 8 * 1024 * 1024) body += c; });
    req.on('end', () => {
      res.writeHead(200); res.end('ok');
      let p; try { p = JSON.parse(body); } catch (e) { return; }
      importProblem(p).catch((e) => vscode.window.showErrorMessage('CP Runner: import failed: ' + e.message));
    });
  });
  server.on('error', (e) => {
    serverState = { state: 'error', port, message: e.code === 'EADDRINUSE' ? `Port ${port} is in use (another tool such as CPH may be listening). Change cpRunner.companion.port and add the same port in Competitive Companion's settings.` : e.message };
    refreshDash();
  });
  server.listen(port, '127.0.0.1', () => { serverState = { state: 'on', port }; refreshDash(); });
}
function stopServer() { if (server) { try { server.close(); } catch (e) { /* closed */ } server = null; } }

async function importProblem(p) {
  const data = J.fromCompanion(p);
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!folder) { vscode.window.showWarningMessage(`CP Runner: received “${data.problem.name}”. Open a folder first so the problem file has somewhere to go.`); return; }
  const lang = cfg().get('defaultLanguage', 'cpp');
  const def = J.LANGS[lang] || J.LANGS.cpp;
  const dir = path.join(folder.uri.fsPath, cfg().get('problemsFolder', '') || '');
  const base = J.fileBase(data.problem.name);
  const file = path.join(dir, base + def.ext[0]);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, templateFor(J.LANGS[lang] ? lang : 'cpp', base, data.problem));
  const store = loadStore(file);
  const custom = store.tests.filter((t) => t.custom);
  store.problem = data.problem; store.tests = data.tests.concat(custom);
  saveStore(file, store); current = file;
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.One });
  lensEmitter.fire(); openDashboard({ preserveFocus: true });
  vscode.window.setStatusBarMessage(`$(cloud-download) CP Runner: imported “${data.problem.name}” with ${data.tests.length} tests`, 6000);
}
function templateFor(lang, base, problem) {
  const t = cfg().get('templates', {}) || {};
  let text = null;
  if (t[lang]) {
    const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    const p = path.isAbsolute(t[lang]) ? t[lang] : folder ? path.join(folder.uri.fsPath, t[lang]) : t[lang];
    try { text = fs.readFileSync(p, 'utf8'); } catch (e) { vscode.window.showWarningMessage(`CP Runner: template ${t[lang]} not found, using the built-in one.`); }
  }
  if (text === null) text = J.stubFor(lang, base);
  return text.replace(/\{base\}/g, base).replace(/\{problem\}/g, problem ? problem.name : base).replace(/\{url\}/g, problem ? problem.url : '').replace(/\{date\}/g, new Date().toISOString().slice(0, 10));
}
async function newProblem() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!folder) { vscode.window.showWarningMessage('CP Runner: open a folder first.'); return; }
  const name = await vscode.window.showInputBox({ title: 'CP Runner: new problem', prompt: 'Problem name, e.g. “B. Two Buttons”', placeHolder: 'A. Watermelon' });
  if (!name) return;
  const pick = await vscode.window.showQuickPick(Object.entries(J.LANGS).map(([id, l]) => ({ label: l.label, description: l.ext[0], id })), { title: 'Language', placeHolder: 'Language for ' + name });
  if (!pick) return;
  const base = J.fileBase(name);
  const file = path.join(folder.uri.fsPath, cfg().get('problemsFolder', '') || '', base + J.LANGS[pick.id].ext[0]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, templateFor(pick.id, base, { name, url: '' }));
  const store = loadStore(file); store.problem = store.problem || { name, group: '', url: '', timeLimit: 0, memoryLimit: 0, interactive: false }; saveStore(file, store);
  current = file;
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file), { preview: false });
  openDashboard({ preserveFocus: true, addTest: true });
}

// ------------------------------------------------------------------ stress testing (Premium)
async function runStress(file, s) {
  const dir = path.dirname(file); const store = loadStore(file);
  const conf = Object.assign({ gen: '', brute: '', iterations: 200 }, store.stress || {}, s || {});
  const gf = path.resolve(dir, conf.gen || ''); const bf = path.resolve(dir, conf.brute || '');
  if (!conf.gen || !conf.brute || !fs.existsSync(gf) || !fs.existsSync(bf)) { vscode.window.showWarningMessage('CP Runner: choose a generator and a brute-force solution next to this file.'); return; }
  store.stress = { gen: path.relative(dir, gf).replace(/\\/g, '/'), brute: path.relative(dir, bf).replace(/\\/g, '/'), iterations: Math.max(1, Math.min(10000, +conf.iterations || 200)) };
  saveStore(file, store);
  const doc = vscode.workspace.textDocuments.find((d) => d.fileName === file); if (doc && doc.isDirty) await doc.save();
  const ov = overrides();
  const prepare = async (f, stage) => { const p = await X.prepare(f, J.langFromPath(f), { overrides: ov }); if (!p.ok) throw Object.assign(new Error(p.stderr), { stage }); return p; };
  let result;
  stressResults.set(file, { status: 'running', done: 0, total: store.stress.iterations }); refreshDash();
  try {
    const [g, b, sp] = [await prepare(gf, 'generator'), await prepare(bf, 'brute force'), await prepare(file, 'solution')];
    const limit = limitOf(store);
    result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'CP Runner: stress testing', cancellable: true }, (progress, token) => J.stress({
      gen: (seed) => X.runProcess(g.argv.concat([String(seed)]), { cwd: dir, timeoutMs: 10000 }),
      brute: (input) => X.runProcess(b.argv, { cwd: dir, input, timeoutMs: Math.max(10000, limit * 5) }),
      sol: (input) => X.runProcess(sp.argv, { cwd: dir, input, timeoutMs: limit })
    }, {
      iterations: store.stress.iterations, mode: modeOf(store), timeBudgetMs: cfg().get('stress.timeBudgetSec', 120) * 1000, seed: 1 + Math.floor(Math.random() * 1e6),
      cancelled: () => token.isCancellationRequested,
      onProgress: (n, found) => {
        progress.report({ message: found ? `found a failing test, looking for a smaller one (${n})` : `${n} / ${store.stress.iterations}`, increment: 100 / store.stress.iterations });
        if (dash && n % 5 === 0) dash.post('stressProgress', { done: n, total: store.stress.iterations, found: !!found });
      }
    }));
  } catch (e) {
    result = { status: 'error', stage: e.stage || 'setup', message: e.message };
  }
  result.at = Date.now(); result.gen = store.stress.gen; result.brute = store.stress.brute;
  if (result.failure) { result.failure.got = cap(result.failure.got, 32 * 1024); result.failure.expected = cap(result.failure.expected, 32 * 1024); result.failure.diff = J.diffLines(result.failure.expected, result.failure.got, modeOf(store), 200); }
  stressResults.set(file, result);
  if (result.status === 'failed') vscode.window.showWarningMessage(`CP Runner: your solution and the brute force disagree on test #${result.failure.iteration} (seed ${result.failure.seed}).`, 'Add as test').then((x) => x && addStressCase(file));
  else if (result.status === 'passed') vscode.window.showInformationMessage(`CP Runner: ${result.ran} random tests, no difference found.`);
  else vscode.window.showErrorMessage(`CP Runner: stress test stopped: ${result.stage}: ${J.firstLine(result.message || '')}`);
  refreshDash();
  return result;
}
function addStressCase(file) {
  const r = stressResults.get(file); if (!r || !r.failure) return;
  const store = loadStore(file);
  store.tests.push({ id: J.newId(), input: r.failure.input, output: r.failure.expected, name: `stress seed ${r.failure.seed}`, custom: true });
  saveStore(file, store); lensEmitter.fire(); refreshDash();
  vscode.window.setStatusBarMessage('CP Runner: failing case added as a test', 4000);
}

// ------------------------------------------------------------------ CodeLens + status bar
class Lens {
  constructor() { this.onDidChangeCodeLenses = lensEmitter.event; }
  provideCodeLenses(doc) {
    const file = fileOf(doc); if (!file || !cfg().get('codeLens', true)) return [];
    const store = loadStore(file); const r = results.get(file); const range = new vscode.Range(0, 0, 0, 0);
    const n = store.tests.length;
    const out = [];
    if (running.has(file)) out.push(new vscode.CodeLens(range, { title: '$(sync~spin) Judging…', command: 'cpRunner.dashboard' }));
    else out.push(new vscode.CodeLens(range, { title: `▶ Run ${n ? n + ' test' + (n === 1 ? '' : 's') : 'tests'}`, tooltip: 'Compile, run every test and compare (Ctrl+Alt+R)', command: 'cpRunner.run', arguments: [doc.uri] }));
    if (r && !running.has(file)) {
      const s = r.summary;
      out.push(new vscode.CodeLens(range, { title: !r.compile.ok ? '✗ Compilation error' : s.verdict === 'AC' ? `✓ ${s.passed}/${s.total} passed · ${s.maxTimeMs} ms` : s.verdict === 'NA' ? `${s.total} ran · no expected output` : `✗ ${J.VERDICTS[s.verdict].label} on test ${(s.failedOn ?? 0) + 1} · ${s.passed}/${s.total}`, command: 'cpRunner.dashboard' }));
    }
    out.push(new vscode.CodeLens(range, { title: '+ Add test', command: 'cpRunner.addTest' }));
    if (!n) out.push(new vscode.CodeLens(range, { title: '📋 Paste samples', tooltip: 'Copy the Examples section of the problem, then click', command: 'cpRunner.pasteSamples' }));
    if (pro() && store.stress && store.stress.gen) out.push(new vscode.CodeLens(range, { title: '⚡ Stress test', command: 'cpRunner.stress' }));
    return out;
  }
}
function setStatusRunning(file) { status.text = `$(sync~spin) Judging ${path.basename(file)}…`; status.backgroundColor = undefined; status.show(); }
function updateStatus() {
  const ed = vscode.window.activeTextEditor; const file = ed && fileOf(ed.document);
  if (!file || !cfg().get('statusBar', true)) { status.hide(); return; }
  if (running.has(file)) { setStatusRunning(file); return; }
  const r = results.get(file);
  if (!r) { const n = loadStore(file).tests.length; status.text = `$(beaker) ${n} test${n === 1 ? '' : 's'}`; status.tooltip = 'CP Runner: run the tests (Ctrl+Alt+R)'; status.command = 'cpRunner.run'; status.backgroundColor = undefined; status.show(); return; }
  const s = r.summary;
  status.text = !r.compile.ok ? '$(error) CE' : s.verdict === 'AC' ? `$(pass) ${s.passed}/${s.total} AC` : s.verdict === 'NA' ? `$(beaker) ${s.total} ran` : `$(error) ${s.verdict} ${s.passed}/${s.total}`;
  status.tooltip = `CP Runner: ${!r.compile.ok ? 'compilation error' : J.VERDICTS[s.verdict].label} · slowest ${s.maxTimeMs} ms · click to open`;
  status.command = 'cpRunner.dashboard';
  status.backgroundColor = r.compile.ok && (s.verdict === 'AC' || s.verdict === 'NA') ? undefined : new vscode.ThemeColor('statusBarItem.errorBackground');
  status.show();
}

// ------------------------------------------------------------------ dashboard
function siblings(file) {
  try { return fs.readdirSync(path.dirname(file)).filter((n) => J.langFromPath(n) && n !== path.basename(file)).sort(); } catch (e) { return []; }
}
function payload() {
  const file = current;
  const langs = Object.entries(J.LANGS).map(([id, l]) => { const t = J.toolchain(id, overrides()); return { id, label: l.label, ext: l.ext.join(' '), compile: t.compile, run: t.run, probe: toolProbe ? toolProbe[id] : null }; });
  const base = { pro: pro(), server: serverState, langs, modes: J.MODES, verdicts: J.VERDICTS, file: null };
  if (!file) return base;
  const store = loadStore(file);
  return Object.assign(base, {
    file: rel(file), abs: file, name: path.basename(file), lang: J.langFromPath(file), langLabel: (J.LANGS[J.langFromPath(file)] || {}).label,
    problem: store.problem, tests: store.tests, mode: modeOf(store), modeSaved: store.mode || '', limit: limitOf(store), limitSaved: store.timeLimitMs || 0,
    result: results.get(file) || null, running: running.has(file),
    checker: store.checker, stress: store.stress, stressResult: stressResults.get(file) || null,
    history: pro() ? store.history : [], historyCount: store.history.length, siblings: siblings(file), testsFile: rel(storePath(file))
  });
}
function refreshDash() { if (dash) dash.post('data', payload()); }
function openDashboard(opts = {}) {
  const ed = vscode.window.activeTextEditor; const f = ed && fileOf(ed.document);
  if (f && !opts.keepCurrent) current = f;
  const { panel, reused, post } = createPanel(ctx, {
    viewType: VIEW, title: 'CP Runner', script: 'app.js', styles: ['app.css'], initial: { addTest: !!opts.addTest },
    column: vscode.ViewColumn.Beside, preserveFocus: !!opts.preserveFocus,
    onMessage: async (msg) => onMessage(msg)
  });
  if (!reused) { dash = { post }; panel.onDidDispose(() => { dash = null; }); }
  else { post('data', payload()); if (opts.addTest) post('addTest', {}); }
  if (opts.tab) post('tab', { tab: opts.tab });
}
async function onMessage(msg) {
  const p = msg.payload || {}; const file = current;
  const edit = (fn) => { if (!file) return; const s = loadStore(file); fn(s); saveStore(file, s); lensEmitter.fire(); updateStatus(); };
  switch (msg.type) {
    case 'ready': dash && dash.post('data', payload()); break;
    case 'run': await runTests(file, { ids: p.ids, quiet: true }); break;
    case 'addTest': edit((s) => s.tests.push({ id: J.newId(), input: J.norm(p.input || ''), output: J.norm(p.output || ''), name: '', custom: true })); refreshDash(); break;
    case 'updateTest': edit((s) => { const t = s.tests.find((x) => x.id === p.id); if (t) { if (p.input !== undefined) t.input = J.norm(p.input); if (p.output !== undefined) t.output = J.norm(p.output); } }); break;
    case 'deleteTest': edit((s) => { s.tests = s.tests.filter((x) => x.id !== p.id); }); { const r = results.get(file); if (r) delete r.rows[p.id]; } refreshDash(); break;
    case 'useOutput': edit((s) => { const t = s.tests.find((x) => x.id === p.id); const r = results.get(file); if (t && r && r.rows[p.id]) t.output = J.norm(r.rows[p.id].stdout).replace(/\n*$/, '\n'); }); refreshDash(); break;
    case 'pasteSamples': await pasteSamples(file); refreshDash(); break;
    case 'setMode': edit((s) => { s.mode = p.mode || undefined; }); refreshDash(); break;
    case 'setLimit': edit((s) => { s.timeLimitMs = Math.max(0, Math.min(60000, +p.ms || 0)) || undefined; }); refreshDash(); break;
    case 'openSource': if (file) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file), { viewColumn: vscode.ViewColumn.One, preview: false }); break;
    case 'openTests': if (file) { const sp = storePath(file); if (!fs.existsSync(sp)) saveStore(file, loadStore(file)); await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(sp), { viewColumn: vscode.ViewColumn.One }); } break;
    case 'openSibling': if (file) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(path.join(path.dirname(file), p.name)), { viewColumn: vscode.ViewColumn.One, preview: false }); break;
    case 'createHelper': await createHelper(file, p.kind); break;
    case 'stress': await runStress(file, p); break;
    case 'addStressCase': addStressCase(file); break;
    case 'setChecker': edit((s) => { s.checker = p.file ? { file: p.file } : null; }); refreshDash(); break;
    case 'clearHistory': edit((s) => { s.history = []; }); refreshDash(); break;
    case 'checkTools': await checkTools(); break;
    case 'settings': await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:imudaypamu.cp-runner'); break;
    case 'newProblem': await newProblem(); break;
    case 'restartServer': startServer(); break;
    default: break;
  }
}
async function createHelper(file, kind) {
  if (!file) return;
  const lang = J.langFromPath(file); const dir = path.dirname(file); const ext = path.extname(file);
  const name = kind === 'gen' ? 'gen' + ext : 'brute' + ext;
  const target = path.join(dir, name);
  if (!fs.existsSync(target)) {
    const GEN = {
      python: 'import random\nimport sys\n\nrandom.seed(int(sys.argv[1]))\nn = random.randint(1, 10)\nprint(n)\nprint(*[random.randint(1, 20) for _ in range(n)])\n',
      cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main(int argc, char** argv) {\n    mt19937 rng(atoi(argv[1]));\n    auto rnd = [&](int lo, int hi) { return uniform_int_distribution<int>(lo, hi)(rng); };\n    int n = rnd(1, 10);\n    printf("%d\\n", n);\n    for (int i = 0; i < n; i++) printf("%d ", rnd(1, 20));\n    printf("\\n");\n}\n'
    };
    const note = (lang === 'python' || lang === 'ruby' ? '# ' : '// ') + (kind === 'gen' ? 'Print one random test. The seed is the first command-line argument.' : 'The slow but obviously correct solution: same input, same output format.') + '\n';
    const text = kind === 'gen' && GEN[lang] ? GEN[lang] : note + templateFor(lang, kind === 'gen' ? 'gen' : 'brute', null);
    fs.writeFileSync(target, text);
  }
  edit2(file, (s) => { s.stress = Object.assign({ iterations: 200 }, s.stress || {}, { [kind === 'gen' ? 'gen' : 'brute']: name }); });
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(target), { viewColumn: vscode.ViewColumn.One, preview: false });
  refreshDash();
}
function edit2(file, fn) { const s = loadStore(file); fn(s); saveStore(file, s); }
async function checkTools() {
  const out = {};
  await Promise.all(Object.keys(J.LANGS).map(async (id) => {
    const t = J.toolchain(id, overrides());
    const first = t.compile || t.run;
    out[id] = await X.probe(first);
  }));
  toolProbe = out; refreshDash();
  return out;
}

// ------------------------------------------------------------------ activate
function activate(context) {
  ctx = context;
  premium = createPremium(context, require('./lib/tiers'));
  lensEmitter = new vscode.EventEmitter();
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  context.subscriptions.push(status, lensEmitter, { dispose: stopServer });
  const activeFile = (uri) => (uri && uri.fsPath && J.langFromPath(uri.fsPath) ? uri.fsPath : fileOf(vscode.window.activeTextEditor && vscode.window.activeTextEditor.document) || current);
  const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('cpRunner.run', (uri) => runTests(activeFile(uri instanceof vscode.Uri ? uri : null), { reason: 'run' }));
  reg('cpRunner.dashboard', () => openDashboard());
  reg('cpRunner.addTest', () => openDashboard({ addTest: true }));
  reg('cpRunner.pasteSamples', () => pasteSamples(activeFile()));
  reg('cpRunner.newProblem', newProblem);
  reg('cpRunner.openTests', () => { current = activeFile() || current; return onMessage({ type: 'openTests' }); });
  reg('cpRunner.checkToolchains', async () => { await checkTools(); openDashboard({ tab: 'tools' }); });
  reg('cpRunner.stress', premium.guard('stress', async () => {
    const f = activeFile(); if (!f) return; current = f;
    const s = loadStore(f).stress;
    if (!s || !s.gen || !s.brute) { openDashboard({ tab: 'stress' }); return; }
    openDashboard({ tab: 'stress', preserveFocus: true });
    await runStress(f);
  }));
  reg('cpRunner.setChecker', premium.guard('checker', async () => {
    const f = activeFile(); if (!f) return; current = f;
    const items = [{ label: '$(close) No checker', description: 'compare with the expected output', file: '' }].concat(siblings(f).map((n) => ({ label: n, file: n })));
    const pick = await vscode.window.showQuickPick(items, { title: 'CP Runner: checker program for ' + path.basename(f), placeHolder: 'Runs as: checker <input> <output> <answer>; exit code 0 = accepted' });
    if (!pick) return;
    edit2(f, (s) => { s.checker = pick.file ? { file: pick.file } : null; }); refreshDash();
  }));
  reg('cpRunner.toggleRunOnSave', premium.guard('watch', async () => {
    const on = !cfg().get('runOnSave', false);
    await cfg().update('runOnSave', on, vscode.ConfigurationTarget.Global);
    vscode.window.setStatusBarMessage(`CP Runner: run on save ${on ? 'on' : 'off'}`, 3000);
  }));
  reg('cpRunner.history', premium.guard('history', () => openDashboard({ tab: 'history' })));
  // used by the smoke test: judge a file without UI and return the summary
  reg('cpRunner.runFile', async (uri) => { const r = await runTests(uri.fsPath, { quiet: true, reason: 'api' }); return r && { summary: r.summary, compile: r.compile, verdicts: Object.values(r.rows).sort((a, b) => a.index - b.index).map((x) => x.verdict) }; });

  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider([{ scheme: 'file', language: 'cpp' }, { scheme: 'file', language: 'c' }, { scheme: 'file', language: 'python' }, { scheme: 'file', language: 'java' }, { scheme: 'file', language: 'javascript' }, { scheme: 'file', language: 'go' }, { scheme: 'file', language: 'rust' }, { scheme: 'file', language: 'kotlin' }, { scheme: 'file', language: 'ruby' }], new Lens()),
    vscode.window.onDidChangeActiveTextEditor((ed) => { const f = ed && fileOf(ed.document); if (f && f !== current) { current = f; refreshDash(); } updateStatus(); }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const f = fileOf(doc);
      if (doc.fileName.endsWith('.json') && doc.fileName.includes(path.sep + (cfg().get('testsFolder', '.cp') || '.cp') + path.sep)) { lensEmitter.fire(); refreshDash(); return; }
      if (!f || !pro() || !cfg().get('runOnSave', false) || running.has(f)) return;
      if (loadStore(f).tests.length) runTests(f, { quiet: true, reason: 'save' });
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SECTION + '.companion')) startServer();
      if (e.affectsConfiguration(SECTION)) { lensEmitter.fire(); updateStatus(); refreshDash(); }
    }),
    premium.onDidChange(() => { lensEmitter.fire(); refreshDash(); })
  );
  startServer();
  updateStatus();
  return { judge: J, exec: X };
}
function deactivate() { stopServer(); }

module.exports = { activate, deactivate };
