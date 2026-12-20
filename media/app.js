/* CP Runner dashboard · © 2026 Imudaypamu · https://github.com/Imudaypamu/cp-runner */
(function () {
  const { h, clear, post, on, badge, hero, btn, kpis, card, empty, table, tabs, segmented, toast } = UI;
  const app = document.getElementById('app');
  const INIT = window.__INITIAL__ || {};
  let d = null; let tabsApi = null; let wantTab = ''; let adding = !!INIT.addTest; let pending = new Set(); let stressLive = null;

  on('data', (x) => { d = x; if (!d.running) pending = new Set(); if (d.stressResult && d.stressResult.status !== 'running') stressLive = null; render(); });
  on('running', (x) => { if (d && d.result && x.at && d.result.at >= x.at && !d.running) return; pending = new Set(x.ids); if (d) render(); });
  on('testDone', (row) => {
    pending.delete(row.id);
    if (!d) return;
    d.result = d.result || { compile: { ok: true }, rows: {}, summary: null };
    d.result.rows[row.id] = row;
    render();
  });
  on('stressProgress', (x) => { stressLive = x; const el = document.querySelector('.stress-live'); if (el) el.replaceWith(stressProgress()); });
  on('tab', (x) => { if (tabsApi) tabsApi.select(x.tab); else wantTab = x.tab; });
  on('addTest', () => { adding = true; if (tabsApi) tabsApi.select('tests'); render(); });
  post('ready');

  const V = (v) => (d.verdicts[v] || { label: v, status: 'info' });
  const vbadge = (v) => badge(V(v).status, v === 'SK' ? '–' : v);
  const ms = (n) => (n >= 1000 ? (n / 1000).toFixed(2) + ' s' : Math.round(n) + ' ms');
  const locked = (feature, icon, title, text) => card(null, empty(icon, title, text, btn('✦ See Premium', () => post('upgrade', { feature }), { kind: 'primary' })));

  function render() {
    if (!d) return;
    const keepScroll = window.scrollY;
    clear(app);
    const p = d.problem || {};
    app.appendChild(hero({
      icon: '▶', title: d.file ? (p.name || d.name) : 'CP Runner',
      subtitle: d.file ? (p.group ? `${p.group} · ${d.file}` : d.file) : 'Run sample tests, see the diff, stress test: for competitive programming',
      meta: d.file ? [d.langLabel, `${d.tests.length} test${d.tests.length === 1 ? '' : 's'}`, `limit ${ms(d.limit)}`, d.checker ? 'custom checker' : (d.modes[d.mode] || '').split(':')[0]] : [],
      actions: d.file ? [
        btn(d.running ? 'Judging…' : '▶ Run all', () => { pending = new Set(d.tests.map((t) => t.id)); render(); post('run'); }, { kind: 'primary', disabled: d.running || !d.tests.length, title: 'Ctrl+Alt+R in the editor' }),
        btn('📋 Paste samples', () => post('pasteSamples'), { title: 'Copy the Examples section of the problem, then click' }),
        btn('+ Add test', () => { adding = true; if (tabsApi) tabsApi.select('tests'); render(); setTimeout(() => { const t = document.querySelector('.new-test textarea'); if (t) t.focus(); }, 30); })
      ] : [btn('New problem', () => post('newProblem'), { kind: 'primary' })]
    }));
    if (!d.file) {
      app.appendChild(card(null, empty('▶', 'Open a solution file', 'Open a C++, C, Python, Java, JavaScript, Go, Rust, Kotlin or Ruby file, or send a problem from Competitive Companion. Its sample tests appear here, with a verdict for each.')));
      const g = h('div', { class: 'grid' }); g.appendChild(companionCard(6)); g.appendChild(howCard(6)); app.appendChild(g);
      return;
    }
    app.appendChild(kpiRow());
    const host = h('div'); app.appendChild(host);
    tabsApi = tabs(host, [
      { id: 'tests', label: 'Tests', count: d.tests.length, render: testsTab },
      { id: 'stress', label: 'Stress test ✦', render: stressTab },
      { id: 'history', label: 'History ✦', count: d.pro ? d.history.length : undefined, render: historyTab },
      { id: 'setup', label: 'Setup', render: setupTab }
    ], { key: 'main', active: wantTab || undefined });
    wantTab = '';
    window.scrollTo(0, keepScroll);
  }

  function kpiRow() {
    const r = d.result; const s = r && r.summary; const rows = r ? Object.values(r.rows) : [];
    const done = rows.filter((x) => x.verdict && x.verdict !== 'SK');
    const passed = done.filter((x) => x.verdict === 'AC').length;
    const slow = done.length ? Math.max(...done.map((x) => x.timeMs || 0)) : 0;
    const first = done.filter((x) => x.verdict !== 'AC' && x.verdict !== 'NA').sort((a, b) => a.index - b.index)[0];
    const verdict = d.running ? null : !r ? null : !r.compile.ok ? 'CE' : first ? first.verdict : done.length ? (done.every((x) => x.verdict === 'NA') ? 'NA' : 'AC') : null;
    return kpis([
      { label: 'Verdict', value: d.running ? 'Judging…' : verdict ? V(verdict).label : 'Not run', foot: verdict && first ? `first on test ${first.index + 1}` : verdict === 'AC' ? 'every test passed' : r ? '' : 'press ▶ Run all', status: verdict ? V(verdict).status : '' },
      { label: 'Passed', value: r ? `${passed} / ${d.tests.length}` : `– / ${d.tests.length}`, foot: r && s ? `${s.total} judged in the last run` : 'tests in this problem', status: r ? (passed === d.tests.length && d.tests.length ? 'good' : passed ? 'warning' : 'critical') : '' },
      { label: 'Slowest test', value: r && done.length ? ms(slow) : '–', foot: `limit ${ms(d.limit)}${r && slow > d.limit * 0.7 && slow <= d.limit ? ' · close to the limit' : ''}`, status: r && done.length ? (slow > d.limit ? 'critical' : slow > d.limit * 0.7 ? 'warning' : 'good') : '' },
      { label: 'Compiler', value: !r ? '–' : !r.compile.ok ? 'Error' : r.compile.skipped ? (d.langs.find((l) => l.id === d.lang).compile ? 'Cached' : 'Interpreted') : ms(r.compile.timeMs), foot: !r ? d.langLabel : !r.compile.ok ? (r.compile.missing ? 'compiler not found' : 'see the message below') : !d.langs.find((l) => l.id === d.lang).compile ? 'no build step' : r.compile.skipped ? 'source unchanged' : 'built this run', status: r ? (r.compile.ok ? 'good' : 'critical') : '' },
      { label: 'Competitive Companion', value: d.server.state === 'on' ? 'Listening' : d.server.state === 'error' ? 'Port busy' : 'Off', foot: d.server.port ? `port ${d.server.port}` : 'turn on in Settings', status: d.server.state === 'on' ? 'good' : d.server.state === 'error' ? 'warning' : '' }
    ]);
  }

  // ---------------------------------------------------------------- Tests
  function testsTab(el) {
    const tools = h('div', { class: 'cp-toolbar' },
      h('span', { class: 'muted' }, 'Compare'),
      segmented(Object.keys(d.modes).map((m) => ({ value: m, label: { tokens: 'Tokens', lines: 'Lines', exact: 'Exact', float: 'Numbers ±1e-6', nocase: 'Ignore case' }[m] })), d.mode, (mode) => post('setMode', { mode })),
      h('span', { class: 'muted', style: { marginLeft: '12px' } }, 'Time limit'),
      h('input', { class: 'input', type: 'number', min: '100', step: '100', value: String(d.limitSaved || d.limit), style: { width: '90px' }, title: 'Milliseconds. Empty = the problem’s limit (from Competitive Companion) or 3000 ms', onchange: (e) => post('setLimit', { ms: +e.target.value }) }),
      h('span', { class: 'muted' }, 'ms'),
      h('span', { class: 'spacer' }),
      checkerChip(),
      btn('{ } Tests file', () => post('openTests'), { sm: true, title: d.testsFile })
    );
    el.appendChild(tools);
    const r = d.result;
    if (r && !r.compile.ok) {
      el.appendChild(card(r.compile.checker ? 'Checker did not compile' : r.compile.missing ? 'Compiler not found' : 'Compilation error', h('pre', { class: 'cp-pre err' }, r.compile.stderr || 'The compiler failed without a message.'), {
        class: 'cp-ce', tools: r.compile.missing ? [btn('Open Setup', () => tabsApi.select('setup'), { sm: true })] : null
      }));
    } else if (r && r.compile.ok && r.compile.stderr && !r.compile.skipped) {
      el.appendChild(h('details', { class: 'cp-warn' }, h('summary', null, 'Compiler warnings'), h('pre', { class: 'cp-pre' }, r.compile.stderr)));
    }
    if (adding) el.appendChild(newTestCard());
    if (!d.tests.length && !adding) {
      el.appendChild(card(null, empty('🧪', 'No tests yet', 'Send the problem from Competitive Companion, paste the statement’s Examples section, or type a test.', h('div', { class: 'row' }, btn('📋 Paste samples', () => post('pasteSamples'), { kind: 'primary' }), btn('+ Add test', () => { adding = true; render(); })))));
      return;
    }
    d.tests.forEach((t, i) => el.appendChild(testCard(t, i)));
  }
  function checkerChip() {
    if (!d.pro) return btn('✦ Custom checker', () => post('upgrade', { feature: 'checker' }), { sm: true, title: 'Problems with many correct answers' });
    const sel = h('select', { class: 'input', title: 'testlib-style checker: checker <input> <output> <answer>; exit 0 = accepted', onchange: (e) => post('setChecker', { file: e.target.value }) },
      h('option', { value: '' }, 'No checker'), d.siblings.map((n) => h('option', { value: n, selected: d.checker && d.checker.file === n }, 'Checker: ' + n)));
    return sel;
  }
  function testCard(t, i) {
    const row = d.result && d.result.rows[t.id];
    const isPending = pending.has(t.id);
    const v = isPending ? null : row && row.verdict;
    const head = h('div', { class: 'tc-head' },
      h('strong', null, `Test ${i + 1}`), t.name ? h('span', { class: 'muted' }, t.name) : null,
      isPending ? h('span', { class: 'badge info' }, h('span', { class: 'spinner sm' }), ' running') : v ? vbadge(v) : null,
      v ? h('span', { class: 'muted' }, V(v).label) : null,
      row && !isPending && v !== 'CE' && v !== 'SK' ? h('span', { class: 'tc-time' + (row.timeMs > d.limit * 0.7 ? ' slow' : '') }, ms(row.timeMs)) : null,
      h('span', { class: 'spacer' }),
      row && (v === 'NA' || v === 'WA') && row.stdout ? btn('Use output as expected', () => post('useOutput', { id: t.id }), { sm: true, title: 'Copy this output into the expected box' }) : null,
      btn('▶ Run', () => { pending.add(t.id); render(); post('run', { ids: [t.id] }); }, { sm: true, disabled: d.running }),
      btn('✕', () => post('deleteTest', { id: t.id }), { sm: true, title: 'Delete this test' }));
    const area = (key, label) => h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, label, h('button', { class: 'linkbtn', onclick: () => UI.copy(t[key]) }, 'copy')),
      h('textarea', { class: 'input', rows: String(Math.min(14, Math.max(3, (t[key] || '').split('\n').length))), spellcheck: 'false', oninput: (e) => { t[key] = e.target.value; }, onchange: (e) => post('updateTest', { id: t.id, [key]: e.target.value }) }, t[key] || ''));
    const out = h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, 'Your output', row && row.stdout ? h('button', { class: 'linkbtn', onclick: () => UI.copy(row.stdout) }, 'copy') : null), outputView(row, isPending));
    const c = h('section', { class: 'card tc ' + (v ? 'v-' + v : '') },
      head,
      row && row.message && !isPending && v !== 'AC' ? h('div', { class: 'tc-msg ' + (v ? V(v).status : '') }, row.message) : null,
      h('div', { class: 'tc-body' }, area('input', 'Input'), area('output', 'Expected output'), out),
      row && row.stderr && !isPending ? h('details', { class: 'tc-err', open: v === 'RE' }, h('summary', null, v === 'RE' ? 'Error output' : 'stderr (debug prints)'), h('pre', { class: 'cp-pre' + (v === 'RE' ? ' err' : '') }, row.stderr)) : null);
    return c;
  }
  function outputView(row, isPending) {
    if (isPending) return h('div', { class: 'cp-pre muted' }, h('span', { class: 'spinner sm' }), ' running…');
    if (!row || row.verdict === 'SK') return h('div', { class: 'cp-pre muted' }, 'Not run yet');
    if (row.verdict === 'CE') return h('div', { class: 'cp-pre muted' }, 'Did not compile');
    if (row.verdict === 'TLE') return h('pre', { class: 'cp-pre' }, (row.stdout || '') + (row.stdout ? '\n' : '') + `⏱ stopped after ${ms(d.limit)}`);
    if (row.diff && row.diff.rows.length) {
      const box = h('div', { class: 'cp-diff' });
      row.diff.rows.forEach((x) => {
        const line = h('div', { class: 'dl' + (x.same ? '' : ' bad') + (x.got === null ? ' missing' : '') }, h('span', { class: 'ln' }, String(x.n)), h('span', { class: 'tx' }, x.got === null ? '(missing line)' : x.got || ' '));
        if (!x.same && x.exp !== null) line.title = 'Expected: ' + x.exp;
        box.appendChild(line);
        if (!x.same && x.exp !== null && x.got !== null) box.appendChild(h('div', { class: 'dl want' }, h('span', { class: 'ln' }, ''), h('span', { class: 'tx' }, 'expected: ' + x.exp)));
      });
      if (row.diff.truncated) box.appendChild(h('div', { class: 'dl muted' }, '…'));
      return box;
    }
    return h('pre', { class: 'cp-pre' }, row.stdout || '(no output)');
  }
  function newTestCard() {
    const inp = h('textarea', { class: 'input', rows: '5', spellcheck: 'false', placeholder: 'Input' });
    const exp = h('textarea', { class: 'input', rows: '5', spellcheck: 'false', placeholder: 'Expected output (optional)' });
    return h('section', { class: 'card tc new-test' },
      h('div', { class: 'tc-head' }, h('strong', null, 'New test'), h('span', { class: 'spacer' }),
        btn('Cancel', () => { adding = false; render(); }, { sm: true }),
        btn('Save test', () => { adding = false; post('addTest', { input: inp.value, output: exp.value }); }, { sm: true, kind: 'primary' })),
      h('div', { class: 'tc-body two' }, h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, 'Input'), inp), h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, 'Expected output'), exp)));
  }

  // ---------------------------------------------------------------- Stress (Premium)
  function stressTab(el) {
    if (!d.pro) { el.appendChild(locked('stress', '⚡', 'Stress testing is part of Premium', 'Write a random test generator and a slow, obviously-correct solution. CP Runner runs all three hundreds of times until your solution and the brute force disagree, keeps the smallest failing input and adds it as a test in one click.')); return; }
    const s = d.stress || {}; const opt = (sel) => [h('option', { value: '' }, '— choose a file —')].concat(d.siblings.map((n) => h('option', { value: n, selected: sel === n }, n)));
    const gen = h('select', { class: 'input' }, opt(s.gen)); const brute = h('select', { class: 'input' }, opt(s.brute));
    const it = h('input', { class: 'input', type: 'number', min: '1', max: '10000', value: String(s.iterations || 200), style: { width: '100px' } });
    const g = h('div', { class: 'grid' });
    g.appendChild(card('Set up', h('div', { class: 'stack' },
      h('div', { class: 'form-row' }, h('label', null, 'Generator'), gen, btn('New', () => post('createHelper', { kind: 'gen' }), { sm: true, title: 'Create gen' + extOf() + ' next to this file' })),
      h('div', { class: 'form-row' }, h('label', null, 'Brute force'), brute, btn('New', () => post('createHelper', { kind: 'brute' }), { sm: true, title: 'Create brute' + extOf() + ' next to this file' })),
      h('div', { class: 'form-row' }, h('label', null, 'Your solution'), h('span', { class: 'mono' }, d.name)),
      h('div', { class: 'form-row' }, h('label', null, 'Random tests'), it),
      h('div', { class: 'row mt-8' }, btn('⚡ Start stress test', () => post('stress', { gen: gen.value, brute: brute.value, iterations: +it.value }), { kind: 'primary', disabled: d.stressResult && d.stressResult.status === 'running' })),
      h('div', { class: 'muted small' }, 'The generator gets a seed as its first argument and prints one test. The brute force reads the same input as your solution. Any language works for each, and they can differ.')
    ), { span: 4 }));
    g.appendChild(card('Result', stressResult(), { span: 8 }));
    el.appendChild(g);
  }
  const extOf = () => (d.name.match(/\.[^.]+$/) || [''])[0];
  function stressProgress() {
    const x = stressLive || { done: 0, total: (d.stress && d.stress.iterations) || 1 };
    const pct = Math.min(100, Math.round((x.done / x.total) * 100));
    return h('div', { class: 'stress-live' }, h('div', { class: 'row' }, h('span', { class: 'spinner sm' }), h('strong', null, x.found ? 'Found a failing test, looking for a smaller one…' : `Running ${x.done} / ${x.total}`)), h('div', { class: 'bar' }, h('i', { style: { width: pct + '%' } })));
  }
  function stressResult() {
    const r = d.stressResult;
    if (!r) return empty('⚡', 'No stress test yet', 'Pick a generator and a brute force, then start.');
    if (r.status === 'running') return stressProgress();
    if (r.status === 'error') return h('div', { class: 'stack' }, h('div', { class: 'tc-msg critical' }, `Stopped at the ${r.stage}`), h('pre', { class: 'cp-pre err' }, r.message || ''), r.input ? h('pre', { class: 'cp-pre' }, r.input) : null);
    if (r.status === 'passed') return h('div', { class: 'stack' }, h('div', { class: 'stress-ok' }, badge('good', 'PASSED'), h('strong', null, ` ${r.ran} random tests, no difference`)),
      h('div', { class: 'muted' }, `Slowest run of your solution ${ms(r.maxSolMs)}, brute force ${ms(r.maxBruteMs)} · ${ms(r.elapsedMs)} in total. Make the generator’s tests bigger or more varied to dig deeper.`));
    const f = r.failure;
    const box = h('div', { class: 'cp-diff' });
    f.diff.rows.forEach((x) => box.appendChild(h('div', { class: 'dl' + (x.same ? '' : ' bad') }, h('span', { class: 'ln' }, String(x.n)), h('span', { class: 'tx' }, x.got === null ? '(missing line)' : x.got || ' '))));
    return h('div', { class: 'stack' },
      h('div', { class: 'row' }, vbadge(f.verdict), h('strong', null, `Disagreement on random test #${f.iteration}`), h('span', { class: 'muted' }, `seed ${f.seed} · smallest of ${r.ran} tried`), h('span', { class: 'spacer' }), btn('+ Add as test', () => post('addStressCase'), { kind: 'primary', sm: true })),
      h('div', { class: 'tc-msg critical' }, f.message),
      h('div', { class: 'tc-body' },
        h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, 'Input'), h('pre', { class: 'cp-pre' }, f.input)),
        h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, 'Brute force says'), h('pre', { class: 'cp-pre' }, f.expected)),
        h('div', { class: 'tc-col' }, h('div', { class: 'tc-label' }, 'Your solution says'), box)));
  }

  // ---------------------------------------------------------------- History (Premium)
  function historyTab(el) {
    if (!d.pro) { el.appendChild(locked('history', '🕑', 'Run history is part of Premium', `Every run is kept: a verdict timeline per test, the slowest test over time, and the moment a test first broke.${d.historyCount ? ` ${d.historyCount} runs are already recorded for this problem.` : ''}`)); return; }
    const H = d.history;
    if (!H.length) { el.appendChild(card(null, empty('🕑', 'No runs yet', 'Run the tests: every run appears here.'))); return; }
    const last = H.slice(-40);
    const g = h('div', { class: 'grid' });
    g.appendChild(card('Passed per run', Charts.columns({ categories: last.map((x, i) => '#' + (H.length - last.length + i + 1)), series: [{ name: 'Passed', values: last.map((x) => x.passed), color: 'var(--good)' }, { name: 'Failed', values: last.map((x) => x.total - x.passed), color: 'var(--critical)' }] }, { height: 200, fmt: (v) => String(Math.round(v)) }), { span: 6, hint: `last ${last.length} runs` }));
    g.appendChild(card('Slowest test per run', Charts.columns({ categories: last.map((x, i) => '#' + (H.length - last.length + i + 1)), series: [{ name: 'Slowest', values: last.map((x) => x.maxTimeMs), color: 'var(--s1)' }] }, { height: 200, fmt: (v) => ms(v) }), { span: 6, hint: `limit ${ms(d.limit)}` }));
    // verdict strip: one row per test position, one cell per run
    const maxTests = Math.max(...last.map((x) => x.verdicts.length));
    const strip = h('div', { class: 'vstrip', style: { gridTemplateColumns: `64px repeat(${last.length}, minmax(10px, 1fr))` } });
    for (let t = 0; t < maxTests; t++) {
      strip.appendChild(h('div', { class: 'vs-label' }, `Test ${t + 1}`));
      last.forEach((x, i) => { const v = x.verdicts[t]; strip.appendChild(h('div', { class: 'vs-cell ' + (v ? 'v-' + v : 'none'), title: v ? `Run #${H.length - last.length + i + 1}: ${V(v).label}${x.times[t] !== undefined ? ' · ' + ms(x.times[t]) : ''}` : 'not in this run' }, '')); });
    }
    g.appendChild(card('Verdict timeline', h('div', null, strip, legendRow()), { span: 12, hint: 'oldest → newest' }));
    g.appendChild(card('Runs', table(H.map((x, i) => Object.assign({ n: i + 1 }, x)).reverse(), [
      { key: 'n', label: '#', num: true },
      { key: 'at', label: 'When', render: (r) => new Date(r.at).toLocaleString(), sortValue: (r) => r.at },
      { key: 'verdict', label: 'Verdict', render: (r) => vbadge(r.verdict) },
      { key: 'passed', label: 'Passed', num: true, render: (r) => `${r.passed} / ${r.total}` },
      { key: 'maxTimeMs', label: 'Slowest', num: true, render: (r) => ms(r.maxTimeMs) },
      { key: 'reason', label: 'Started by', render: (r) => ({ save: 'save', run: 'run', api: 'run' }[r.reason] || r.reason || 'run') }
    ], { maxHeight: 360 }), { span: 12, tools: [btn('Clear history', () => post('clearHistory'), { sm: true })] }));
    el.appendChild(g);
  }
  function legendRow() {
    return h('div', { class: 'row mt-8 small' }, ['AC', 'WA', 'TLE', 'RE', 'CE', 'NA'].map((v) => h('span', { class: 'vs-key' }, h('i', { class: 'vs-cell v-' + v }), V(v).label)));
  }

  // ---------------------------------------------------------------- Setup
  function setupTab(el) {
    const g = h('div', { class: 'grid' });
    g.appendChild(companionCard(6));
    g.appendChild(howCard(6));
    g.appendChild(card('Toolchains', table(d.langs, [
      { key: 'label', label: 'Language', render: (r) => h('strong', null, r.label) },
      { key: 'ext', label: 'Files', render: (r) => h('span', { class: 'mono' }, r.ext) },
      { key: 'compile', label: 'Compile', render: (r) => h('code', { class: 'cmd' }, r.compile || '—') },
      { key: 'run', label: 'Run', render: (r) => h('code', { class: 'cmd' }, r.run) },
      { key: 'probe', label: 'Installed', render: (r) => (!r.probe ? h('span', { class: 'muted' }, 'not checked') : r.probe.ok ? badge('good', r.probe.version || 'found') : badge('critical', 'not found')) }
    ]), { span: 12, hint: '{file} {exe} {out} {base} are filled in for you', tools: [btn('Check installed compilers', () => post('checkTools'), { sm: true }), btn('Edit commands', () => post('settings'), { sm: true })] }));
    el.appendChild(g);
  }
  function companionCard(span) {
    const s = d.server;
    return card('Competitive Companion', h('div', { class: 'stack' },
      h('div', { class: 'row' }, s.state === 'on' ? badge('good', 'LISTENING') : s.state === 'error' ? badge('warning', 'PORT BUSY') : badge('info', 'OFF'), h('span', null, s.port ? `on port ${s.port}` : 'turned off in Settings')),
      s.state === 'error' ? h('div', { class: 'tc-msg warning' }, s.message) : null,
      h('ol', { class: 'steps-ol' },
        h('li', null, 'Install the free ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); post('openUrl', { url: 'https://github.com/jmerle/competitive-companion' }); } }, 'Competitive Companion'), ' extension in Chrome, Edge or Firefox.'),
        h('li', null, 'Open a problem on Codeforces, AtCoder, CodeChef, CSES, LeetCode or 100+ other judges.'),
        h('li', null, 'Click the green ＋ button. The problem file and its sample tests appear here.')),
      h('div', { class: 'row' }, btn('Restart listener', () => post('restartServer'), { sm: true }), btn('Settings', () => post('settings'), { sm: true }))
    ), { span });
  }
  function howCard(span) {
    return card('Verdicts', h('div', { class: 'stack' }, ['AC', 'WA', 'TLE', 'RE', 'CE', 'NA'].map((v) => h('div', { class: 'row' }, vbadge(v), h('strong', null, V(v).label), h('span', { class: 'muted' }, {
      AC: 'output matches the expected answer', WA: 'output differs: the first difference is highlighted', TLE: 'still running when the time limit ran out',
      RE: 'crashed or exited with a non-zero code', CE: 'the compiler rejected the code', NA: 'the test has no expected output: compare by eye'
    }[v])))), { span });
  }
})();
