'use strict';
/**
 * Licence engine for Basic / Premium (no dependencies; runs in VS Code, browsers and Node tests).
 *
 * Works with the free-to-start payment services that issue licence keys:
 *   - Lemon Squeezy  (POST https://api.lemonsqueezy.com/v1/licenses/{activate,validate,deactivate})
 *   - Gumroad        (POST https://api.gumroad.com/v2/licenses/verify)
 * Neither call needs a secret API key, so nothing secret ships in the extension.
 *
 * A key unlocks Premium when it was bought for THIS extension or for the All-Access bundle.
 * Keys are re-checked every 7 days; when offline, Premium keeps working for 30 days after the last good check.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PremiumCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DAY = 864e5;
  const RECHECK_MS = 7 * DAY;
  const GRACE_MS = 30 * DAY;
  const LS = 'https://api.lemonsqueezy.com/v1/licenses/';
  const GR = 'https://api.gumroad.com/v2/licenses/verify';
  const HOSTS = ['https://api.lemonsqueezy.com/*', 'https://api.gumroad.com/*'];

  const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

  /** Every product that can unlock Premium, from the per-extension config. */
  function products(cfg) {
    const out = [];
    const add = (src, scope) => {
      if (!src) return;
      const ls = src.lemonsqueezy || {}; const gr = src.gumroad || {};
      if (str(ls.productId)) out.push({ provider: 'lemonsqueezy', productId: str(ls.productId), storeId: str(ls.storeId), scope });
      if (str(gr.productId)) out.push({ provider: 'gumroad', productId: str(gr.productId), scope });
    };
    add(cfg && cfg.product, 'ext');
    add(cfg && cfg.allAccess, 'all');
    return out;
  }
  const configured = (cfg) => products(cfg).length > 0;

  function cleanKey(k) {
    const s = str(k).replace(/\s+/g, '');
    return /^[A-Za-z0-9-]{8,100}$/.test(s) ? s : '';
  }
  function mask(k) { const s = cleanKey(k); return s ? '•••• ' + s.slice(-4).toUpperCase() : ''; }

  async function post(fetchFn, url, data) {
    const body = Object.keys(data).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(data[k])).join('&');
    const r = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body });
    let json = null;
    try { json = await r.json(); } catch (e) { json = null; }
    if (!json && r.status >= 500) { const err = new Error('server ' + r.status); err.server = true; throw err; }
    return { status: r.status, json: json || {} };
  }

  /** Gumroad purchase that no longer grants access → reason, else ''. */
  function gumroadProblem(p) {
    if (!p) return 'Purchase not found.';
    if (p.refunded) return 'This purchase was refunded.';
    if (p.chargebacked || p.disputed) return 'This purchase was disputed.';
    if (p.subscription_ended_at || p.subscription_cancelled_at || p.subscription_failed_at) {
      const end = Date.parse(p.subscription_ended_at || p.subscription_cancelled_at || p.subscription_failed_at);
      if (!isNaN(end) && end <= Date.now()) return 'This subscription has ended.';
    }
    return '';
  }

  const lsMatch = (list, meta) => meta && list.find((p) => p.provider === 'lemonsqueezy' && p.productId === str(meta.product_id) && (!p.storeId || p.storeId === str(meta.store_id)));

  /**
   * Activate a key on this device.
   * @returns {Promise<{ok:true, record:object}|{ok:false, error:string, network?:boolean}>}
   */
  async function activate(key, cfg, opts) {
    const fetchFn = opts.fetch; const now = (opts.now || Date.now)();
    const k = cleanKey(key);
    if (!k) return { ok: false, error: 'That does not look like a licence key. Paste the key from your purchase email.' };
    const list = products(cfg);
    if (!list.length) return { ok: false, error: 'Premium is not on sale yet for this extension.' };
    const fallback = 'This key is not valid for this extension or the All-Access bundle.';
    let error = fallback; let network = false;

    if (list.some((p) => p.provider === 'lemonsqueezy')) {
      try {
        const { json } = await post(fetchFn, LS + 'activate', { license_key: k, instance_name: opts.instanceName || 'device' });
        if (json.activated) {
          const m = lsMatch(list, json.meta);
          const iid = json.instance && json.instance.id;
          if (m) {
            return { ok: true, record: { provider: 'lemonsqueezy', productId: m.productId, scope: m.scope, instanceId: iid || '', keyHint: mask(k), activatedAt: now, checkedAt: now } };
          }
          if (iid) { try { await post(fetchFn, LS + 'deactivate', { license_key: k, instance_id: iid }); } catch (e) { /* best effort */ } }
          error = 'This key belongs to a different product.';
        } else if (json.error && !/not found/i.test(json.error)) error = json.error;
      } catch (e) { network = true; }
    }
    for (const p of list.filter((x) => x.provider === 'gumroad')) {
      try {
        const { json } = await post(fetchFn, GR, { product_id: p.productId, license_key: k, increment_uses_count: 'true' });
        if (json.success) {
          const problem = gumroadProblem(json.purchase);
          if (problem) { error = problem; continue; }
          const max = Number(cfg.maxDevices) || 0;
          if (max && Number(json.uses) > max) { error = `This key is already used on ${max} devices.`; continue; }
          return { ok: true, record: { provider: 'gumroad', productId: p.productId, scope: p.scope, instanceId: '', keyHint: mask(k), activatedAt: now, checkedAt: now } };
        }
        if (json.message && !/does not exist/i.test(json.message)) error = json.message;
      } catch (e) { network = true; }
    }
    if (network && error === fallback) return { ok: false, network: true, error: 'Could not reach the licence server. Check your connection and try again.' };
    return { ok: false, error };
  }

  /**
   * Re-check an activated key.
   * @returns {Promise<{state:'valid'|'invalid'|'offline', reason?:string}>}
   */
  async function check(key, record, cfg, opts) {
    const fetchFn = opts.fetch; const k = cleanKey(key);
    if (!k || !record) return { state: 'invalid', reason: 'No licence key stored.' };
    const list = products(cfg);
    const still = list.find((p) => p.provider === record.provider && p.productId === record.productId);
    if (!still) return { state: 'invalid', reason: 'The product for this key is no longer offered.' };
    try {
      if (record.provider === 'lemonsqueezy') {
        const data = { license_key: k }; if (record.instanceId) data.instance_id = record.instanceId;
        const { json } = await post(fetchFn, LS + 'validate', data);
        if (json.valid && lsMatch(list, json.meta)) return { state: 'valid' };
        const st = json.license_key && json.license_key.status;
        return { state: 'invalid', reason: st ? 'Licence status: ' + st + '.' : (json.error || 'The key is no longer valid.') };
      }
      const { json } = await post(fetchFn, GR, { product_id: record.productId, license_key: k, increment_uses_count: 'false' });
      if (json.success) { const problem = gumroadProblem(json.purchase); return problem ? { state: 'invalid', reason: problem } : { state: 'valid' }; }
      return { state: 'invalid', reason: json.message || 'The key is no longer valid.' };
    } catch (e) { return { state: 'offline' }; }
  }

  /** Free this device's activation (Lemon Squeezy only; Gumroad has no public call for it). */
  async function deactivate(key, record, opts) {
    const k = cleanKey(key);
    if (!k || !record || record.provider !== 'lemonsqueezy' || !record.instanceId) return { ok: true };
    try { const { json } = await post(opts.fetch, LS + 'deactivate', { license_key: k, instance_id: record.instanceId }); return { ok: !!json.deactivated || !json.error }; } catch (e) { return { ok: false }; }
  }

  /** Is Premium on right now? */
  function status(record, now) {
    if (!record || typeof record.checkedAt !== 'number') return { pro: false };
    const age = (now || Date.now()) - record.checkedAt;
    if (age > GRACE_MS) return { pro: false, lapsed: true };
    return { pro: true, scope: record.scope, needsCheck: age > RECHECK_MS };
  }

  /** The public view of the plan, for UIs. */
  function view(spec, cfg, record, now) {
    const st = status(record, now);
    const c = cfg || {}; const pr = c.product || {}; const all = c.allAccess || {};
    return {
      name: spec.name, id: spec.id, basic: spec.basic || [], premium: (spec.premium || []).map((f) => ({ id: f.id, label: f.label, detail: f.detail || '' })),
      pro: st.pro, lapsed: !!st.lapsed, scope: st.pro ? record.scope : '', provider: st.pro ? record.provider : '', keyHint: st.pro ? record.keyHint : '', checkedAt: st.pro ? record.checkedAt : 0,
      onSale: configured(c), price: str(pr.price), buyUrl: str(pr.buyUrl), allName: str(all.name) || 'All-Access Pro', allPrice: str(all.price), allBuyUrl: str(all.buyUrl),
      allIncludes: str(all.includes)
    };
  }

  return { products, configured, cleanKey, mask, activate, check, deactivate, status, view, gumroadProblem, RECHECK_MS, GRACE_MS, HOSTS };
});
