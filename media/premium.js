/* Basic / Premium UI for dashboards: a small plan chip on every dashboard, and the full plans page. */
(function () {
  'use strict';
  // acquireVsCodeApi() may only be called once per webview: share one instance with the dashboard script.
  const api = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : { postMessage() {}, getState() {}, setState() {} };
  window.acquireVsCodeApi = () => api;
  const post = (type, payload) => api.postMessage({ type, payload: payload || {} });

  const css = `
  .pv-chip{position:fixed;right:14px;bottom:14px;z-index:50;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font:600 11.5px/1 var(--font);
    color:var(--ink);background:color-mix(in srgb,var(--surface) 86%,transparent);border:1px solid var(--border);box-shadow:var(--shadow-lg);cursor:pointer;backdrop-filter:blur(8px)}
  .pv-chip b{background:linear-gradient(120deg,#7c5cff,#e0559b 60%,#ffb347);-webkit-background-clip:text;background-clip:text;color:transparent}
  .pv-chip:hover{border-color:var(--accent)} .pv-chip.pulse{animation:pvp .9s ease 2}
  @keyframes pvp{50%{transform:scale(1.08);box-shadow:0 0 0 6px var(--accent-soft)}}
  .pv-lock{display:flex;flex-direction:column;align-items:center;gap:6px;padding:26px;text-align:center}
  .pv-lock-ic{font-size:26px;background:linear-gradient(120deg,#7c5cff,#e0559b);-webkit-background-clip:text;background-clip:text;color:transparent}
  .pv-lock .pv-btn{margin-top:8px}
  .pv{max-width:980px;margin:0 auto;padding:28px 24px 40px;font-family:var(--font);color:var(--ink)}
  .pv-hero{border-radius:16px;padding:26px 28px;color:#fff;background:radial-gradient(120% 140% at 0% 0%,#7c5cff 0,transparent 55%),radial-gradient(120% 140% at 100% 0%,#e0559b 0,transparent 55%),linear-gradient(120deg,#2b2366,#5b2a86);box-shadow:var(--shadow-lg)}
  .pv-hero h1{margin:0 0 6px;font-size:22px} .pv-hero p{margin:0;opacity:.85}
  .pv-plans{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:18px} @media(max-width:720px){.pv-plans{grid-template-columns:1fr}}
  .pv-card{border:1px solid var(--border);border-radius:14px;background:var(--surface);padding:18px 20px;box-shadow:var(--shadow)}
  .pv-card.pro{border-color:transparent;background:linear-gradient(var(--surface),var(--surface)) padding-box,linear-gradient(120deg,#7c5cff,#e0559b,#ffb347) border-box;border:1.5px solid transparent}
  .pv-card h2{margin:0;font-size:16px;display:flex;align-items:center;gap:8px} .pv-price{font-size:13px;color:var(--muted, #888);margin:4px 0 12px}
  .pv-card ul{list-style:none;margin:0;padding:0} .pv-card li{display:flex;gap:9px;padding:6px 0;border-top:1px solid var(--border);font-size:13px}
  .pv-card li:first-child{border-top:0} .pv-card li i{font-style:normal;flex:0 0 auto;color:var(--good)} .pv-card.pro li i{color:#9b6bff}
  .pv-card li small{display:block;color:var(--muted, #888);font-size:11.5px;margin-top:2px}
  .pv-card li.hl{background:var(--accent-soft);border-radius:8px;padding-left:6px}
  .pv-tag{font-size:10px;font-weight:700;letter-spacing:.06em;padding:3px 7px;border-radius:999px;background:var(--accent-soft);color:var(--accent)}
  .pv-buy{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
  .pv-btn{border:0;border-radius:9px;padding:9px 14px;font:600 13px var(--font);cursor:pointer;color:#fff;background:linear-gradient(120deg,#7c5cff,#e0559b)}
  .pv-btn.alt{background:var(--surface);color:var(--ink);border:1px solid var(--border)} .pv-btn:disabled{opacity:.5;cursor:default}
  .pv-key{margin-top:18px} .pv-key .row{display:flex;gap:8px} .pv-key input{flex:1;min-width:0;padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--plane);color:var(--ink);font:13px var(--mono)}
  .pv-msg{margin-top:8px;font-size:12.5px} .pv-msg.err{color:var(--critical-ink)} .pv-msg.ok{color:var(--good-ink)}
  .pv-status{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .pv-foot{margin-top:18px;font-size:12px;color:var(--muted, #888);line-height:1.5}`;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  };

  // ------------------------------------------------------------------ plan chip on dashboards
  const init = window.__INITIAL__ || {};
  if (!init.premiumPage) {
    let st = window.__PREMIUM__ || { pro: false };
    let chip = null; let locked = false;
    const draw = () => {
      if (chip) chip.remove();
      chip = st.pro
        ? h('button', { class: 'pv-chip', title: 'Premium is active', onclick: () => post('upgrade') }, '✦ ', h('b', null, 'Premium'))
        : h('button', { class: 'pv-chip', title: 'See what Premium adds', onclick: () => post('upgrade') }, 'Basic · ', h('b', null, '✦ Upgrade'));
      document.body.appendChild(chip);
    };
    const ready = () => draw();
    if (document.body) ready(); else document.addEventListener('DOMContentLoaded', ready);
    window.addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.type === 'premiumState') { st = m.payload || st; draw(); }
      if (m.type === 'premiumState' && st.pro && locked) location.reload();
      if (m.type === 'premiumBlocked') {
        if (chip) { chip.classList.remove('pulse'); void chip.offsetWidth; chip.classList.add('pulse'); }
        // a dashboard section that was waiting for this data shows what unlocks it instead of a spinner
        const label = (m.payload && m.payload.label) || 'This feature';
        document.querySelectorAll('#app .boot').forEach((b) => {
          locked = true; b.textContent = '';
          b.append(h('div', { class: 'pv-lock' }, h('div', { class: 'pv-lock-ic' }, '✦'), h('b', null, label), h('div', null, 'is part of Premium.'),
            h('button', { class: 'pv-btn', onclick: () => post('upgrade', { feature: m.payload && m.payload.feature }) }, 'See Premium')));
        });
      }
    });
    return;
  }

  // ------------------------------------------------------------------ plans page
  let v = init.premiumPage; let highlight = init.highlight || ''; let msg = null;
  const app = document.getElementById('app');
  function render() {
    app.textContent = '';
    const when = v.checkedAt ? new Date(v.checkedAt).toLocaleDateString() : '';
    const keyBox = v.pro
      ? h('div', { class: 'pv-card pv-key' }, h('div', { class: 'pv-status' },
          h('span', { class: 'pv-tag' }, v.scope === 'all' ? 'ALL-ACCESS' : 'PREMIUM'),
          h('span', null, `Active · key ${v.keyHint} · ${v.provider === 'gumroad' ? 'Gumroad' : 'Lemon Squeezy'} · checked ${when}`),
          h('span', { style: 'flex:1' }),
          h('button', { class: 'pv-btn alt', onclick: () => post('recheck') }, 'Check now'),
          h('button', { class: 'pv-btn alt', onclick: () => post('remove') }, 'Remove from this device')))
      : h('div', { class: 'pv-card pv-key' },
          h('h2', null, 'Already bought it?'),
          h('div', { class: 'pv-price' }, 'Paste the licence key from your purchase email. A key for this extension or for ' + v.allName + ' both work.'),
          h('div', { class: 'row' },
            h('input', { id: 'pv-key', placeholder: 'XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX', spellcheck: 'false', autocomplete: 'off', onkeydown: (e) => { if (e.key === 'Enter') activate(); } }),
            h('button', { class: 'pv-btn', id: 'pv-activate', onclick: activate, disabled: !v.onSale }, 'Activate')),
          msg ? h('div', { class: 'pv-msg ' + (msg.ok ? 'ok' : 'err') }, msg.text) : null,
          v.lapsed ? h('div', { class: 'pv-msg err' }, 'Your licence could not be re-checked for 30 days, so Premium paused. Connect to the internet and activate again.') : null);

    app.append(h('div', { class: 'pv' },
      h('div', { class: 'pv-hero' }, h('h1', null, v.pro ? `✦ ${v.name} Premium is active` : `${v.name}: Basic & Premium`),
        h('p', null, v.pro ? 'Thank you for supporting independent tools. Every Premium feature is unlocked.' : 'Basic is free forever. Premium unlocks the power tools below, and supports future updates.')),
      h('div', { class: 'pv-plans' },
        h('div', { class: 'pv-card' }, h('h2', null, 'Basic', h('span', { class: 'pv-tag' }, 'FREE')), h('div', { class: 'pv-price' }, 'Everything you need day to day'),
          h('ul', null, v.basic.map((b) => h('li', null, h('i', null, '✓'), h('span', null, b))))),
        h('div', { class: 'pv-card pro' }, h('h2', null, '✦ Premium', v.pro ? h('span', { class: 'pv-tag' }, 'ACTIVE') : null),
          h('div', { class: 'pv-price' }, (v.price ? v.price + ' · ' : '') + 'Everything in Basic, plus:'),
          h('ul', null, v.premium.map((f) => h('li', { class: f.id === highlight ? 'hl' : '' }, h('i', null, '✦'), h('span', null, f.label, f.detail ? h('small', null, f.detail) : null)))),
          v.pro ? null : h('div', { class: 'pv-buy' },
            h('button', { class: 'pv-btn', disabled: !v.buyUrl, onclick: () => post('buy', { which: 'ext' }) }, v.buyUrl ? 'Get Premium' + (v.price ? ' · ' + v.price : '') : 'Premium: coming soon'),
            h('button', { class: 'pv-btn alt', disabled: !v.allBuyUrl, onclick: () => post('buy', { which: 'all' }) }, (v.allName || 'All-Access Pro') + (v.allPrice ? ' · ' + v.allPrice : '')))
        )),
      keyBox,
      h('div', { class: 'pv-foot' },
        (v.allIncludes ? v.allName + ' unlocks Premium in ' + v.allIncludes + '. ' : v.allName + ' unlocks Premium in every extension by the same author. '),
        'Payments and keys are handled by the store you buy from. Your key is kept in VS Code\'s secure storage and is re-checked about once a week; Premium keeps working offline for up to 30 days.')));
    const hl = app.querySelector('li.hl'); if (hl) hl.scrollIntoView({ block: 'center' });
  }
  function activate() {
    const input = document.getElementById('pv-key'); const key = input.value.trim();
    if (!key) { msg = { ok: false, text: 'Paste your licence key first.' }; render(); return; }
    const b = document.getElementById('pv-activate'); b.disabled = true; b.textContent = 'Checking…';
    post('activate', { key });
  }
  window.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.type === 'page') { v = m.payload; highlight = v.highlight || highlight; msg = null; render(); }
    if (m.type === 'activateResult') { msg = m.payload.ok ? { ok: true, text: 'Premium is active.' } : { ok: false, text: m.payload.error || 'That key did not work.' }; if (!m.payload.ok) render(); }
  });
  render();
})();
