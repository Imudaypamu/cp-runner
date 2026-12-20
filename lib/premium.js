'use strict';
/**
 * Basic / Premium for a VS Code extension.
 *
 *   const premium = createPremium(context, {
 *     id: 'glue-ops', name: 'Glue Ops', prefix: 'glueOps',
 *     basic: ['Jobs & crawlers tree', ...],
 *     premium: [{ id: 'liveDashboard', label: 'Live runs & cost dashboard', detail: '...' }],
 *     messages: { saveSvg: 'export' }          // webview message types that need Premium
 *   });
 *   vscode.commands.registerCommand('x', premium.guard('liveDashboard', handler));
 *
 * The licence key lives in VS Code SecretStorage; the plan record in globalState.
 * Products are configured in lib/premium.config.json (written by the build from _tooling/premium.json).
 */
const vscode = require('vscode');
const os = require('os');
const core = require('./license-core');
const panelLib = require('./panel');

let CONFIG = {};
try { CONFIG = require('./premium.config.json'); } catch (e) { CONFIG = {}; }

function createPremium(context, spec) {
  const RECORD = 'premium.record';
  const SECRET = 'premium.key';
  const features = new Map((spec.premium || []).map((f) => [f.id, f]));
  const changed = new vscode.EventEmitter();
  let record = context.globalState.get(RECORD) || null;
  let page = null;
  const fetchFn = (...a) => globalThis.fetch(...a);

  const isPro = () => core.status(record, Date.now()).pro;
  const view = () => core.view(spec, CONFIG, record, Date.now());
  const label = (id) => (features.get(id) || {}).label || 'This feature';

  async function setRecord(r) {
    record = r;
    await context.globalState.update(RECORD, r);
    syncContext();
    changed.fire(isPro());
    panelLib.broadcast('premiumState', state());
    if (page) page.post('page', view());
  }
  function syncContext() { vscode.commands.executeCommand('setContext', spec.prefix + '.pro', isPro()); }
  function state() { return { pro: isPro(), name: spec.name }; }

  /** Non-blocking: returns true when Premium is on, otherwise explains and offers the upgrade. */
  function gate(featureId) {
    if (isPro()) return true;
    const v = view();
    const actions = v.onSale ? ['See Premium', 'Enter licence key'] : ['See Premium'];
    vscode.window.showInformationMessage(`✦ ${label(featureId)} is a ${spec.name} Premium feature.`, ...actions).then((pick) => {
      if (pick === 'See Premium') openPage(featureId);
      else if (pick === 'Enter licence key') enterKey();
    });
    return false;
  }
  /** Wrap a command handler so it only runs on Premium. */
  const guard = (featureId, fn) => (...args) => (gate(featureId) ? fn(...args) : undefined);

  /** Wrap a code-action provider: on Basic, edits become "✦ … (Premium)" actions that open the plans page. */
  function lockCodeActions(provider, featureId) {
    const wrapped = {
      provideCodeActions: async (...args) => {
        const list = (await provider.provideCodeActions(...args)) || [];
        if (isPro()) return list;
        return list.map((a) => {
          if (!a || !a.edit) return a;
          const l = new vscode.CodeAction(`✦ ${a.title} (Premium)`, a.kind);
          l.diagnostics = a.diagnostics;
          l.command = { command: spec.prefix + '.premium', title: 'See Premium', arguments: [featureId] };
          return l;
        });
      }
    };
    if (provider.resolveCodeAction) wrapped.resolveCodeAction = provider.resolveCodeAction.bind(provider);
    return wrapped;
  }

  async function enterKey() {
    const key = await vscode.window.showInputBox({ title: `${spec.name} Premium`, prompt: 'Paste the licence key from your purchase email (a key for this extension or the All-Access bundle)', ignoreFocusOut: true, placeHolder: 'XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX' });
    if (key) return activateKey(key);
    return null;
  }

  async function activateKey(key) {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `${spec.name}: checking licence…` }, async () => {
      const res = await core.activate(key, CONFIG, { fetch: fetchFn, instanceName: `${spec.name} · ${os.hostname()}` });
      if (res.ok) {
        await context.secrets.store(SECRET, core.cleanKey(key));
        await setRecord(res.record);
        vscode.window.showInformationMessage(`✦ ${spec.name} Premium is active${res.record.scope === 'all' ? ' (All-Access)' : ''}. Thank you for supporting it!`);
      } else vscode.window.showErrorMessage(`${spec.name}: ${res.error}`);
      return res;
    });
  }

  async function recheck(force) {
    if (!record) return;
    const st = core.status(record, Date.now());
    if (!force && !st.needsCheck && !st.lapsed) return;
    const key = await context.secrets.get(SECRET);
    const r = await core.check(key, record, CONFIG, { fetch: fetchFn });
    if (r.state === 'valid') { await setRecord(Object.assign({}, record, { checkedAt: Date.now() })); if (force) vscode.window.showInformationMessage(`${spec.name}: licence is valid.`); }
    else if (r.state === 'invalid') {
      await context.secrets.delete(SECRET); await setRecord(null);
      vscode.window.showWarningMessage(`${spec.name} Premium was turned off: ${r.reason}`, 'See Premium').then((p) => p && openPage());
    } else if (force) vscode.window.showWarningMessage(`${spec.name}: could not reach the licence server. Premium keeps working offline for up to 30 days.`);
  }

  async function removeKey() {
    const key = await context.secrets.get(SECRET);
    if (record) await core.deactivate(key, record, { fetch: fetchFn });
    await context.secrets.delete(SECRET);
    await setRecord(null);
    vscode.window.showInformationMessage(`${spec.name}: licence removed from this device.`);
  }

  function openPage(featureId) {
    const { panel, reused, post } = panelLib.createPanel(context, {
      viewType: spec.prefix + '.premium', title: `${spec.name}: Basic & Premium`, script: 'premium.js', column: vscode.ViewColumn.Active,
      initial: { premiumPage: view(), highlight: featureId || '' },
      onMessage: async (msg) => {
        const p = msg.payload || {};
        if (msg.type === 'buy') { const url = p.which === 'all' ? view().allBuyUrl : view().buyUrl; if (url) vscode.env.openExternal(vscode.Uri.parse(url)); }
        else if (msg.type === 'activate') { const r = await activateKey(p.key || ''); post('activateResult', { ok: !!(r && r.ok), error: r && r.error }); }
        else if (msg.type === 'enterKey') await enterKey();
        else if (msg.type === 'recheck') await recheck(true);
        else if (msg.type === 'remove') {
          const ok = await vscode.window.showWarningMessage(`Remove the ${spec.name} licence from this device?`, { modal: true }, 'Remove');
          if (ok) await removeKey();
        }
      }
    });
    if (reused) post('page', Object.assign(view(), { highlight: featureId || '' }));
    else { page = { post }; panel.onDidDispose(() => { page = null; }); }
  }

  panelLib.usePremium({
    state, isPro, open: openPage, gate, label,
    featureFor: (type) => (spec.messages && spec.messages[type]) || null
  });
  context.subscriptions.push(
    vscode.commands.registerCommand(spec.prefix + '.premium', (f) => openPage(typeof f === 'string' ? f : undefined)),
    vscode.commands.registerCommand(spec.prefix + '.enterLicense', enterKey),
    changed
  );
  syncContext();
  setTimeout(() => { recheck(false).catch(() => {}); }, 4000);

  return { isPro, gate, guard, lockCodeActions, openPage, enterKey, activateKey, recheck, removeKey, onDidChange: changed.event, view };
}

module.exports = { createPremium };
