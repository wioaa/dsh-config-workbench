import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = await readFile(path.join(root, 'client.js'), 'utf8');
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
let definition;
const ReactStub = {
  createElement(type, props, ...children) { return { type, props: props || {}, children }; },
  useState() {},
  useEffect() {},
  Fragment: Symbol('Fragment'),
};
const appendedStyles = [];
const sandbox = {
  window: { __ModuleLoader__: { load(value) { definition = value; } } },
  AbortController,
  fetch: (...args) => globalThis.fetch(...args),
  console,
  document: {
    createElement() {
      return { attributes: {}, textContent: '', setAttribute(name, value) { this.attributes[name] = value; }, remove() {} };
    },
    head: { appendChild(node) { appendedStyles.push(node); } },
  },
};
vm.runInNewContext(source, sandbox, { filename: 'client.js' });
const plugin = definition.factory(name => {
  assert.equal(name, 'react');
  return ReactStub;
});
const api = plugin.__dshConfigWorkbenchInternals;
const plain = value => JSON.parse(JSON.stringify(value));

const ITEMS = {
  'history-search': {
    key: 'history-search',
    available: true,
    target: { id: 'session-query-sqlite', plugin: '@deepseek-ai/dsh-session-query-sqlite' },
    values: { openAt: 'never' },
  },
  'node-runtime': {
    key: 'node-runtime',
    available: true,
    target: { id: 'ptc-runtime', plugin: '@deepseek-ai/dsh-ptc-runtime-node' },
    values: { executionMode: 'persistent-in-memory' },
  },
  'web-search': {
    key: 'web-search',
    available: true,
    target: { id: 'web-deepseek-api', plugin: '@deepseek-ai/dsh-web-deepseek-api' },
    values: { count: 10, sendOriginalQuestion: true },
  },
};

function makeState(patch = {}) {
  return {
    schemaVersion: 2,
    known: {
      available: true,
      target: { id: 'agent-team', plugin: '@deepseek-ai/dsh-agent-team' },
      values: { defaultEnabled: false, maxTasks: 256 },
    },
    experimental: { items: Object.values(ITEMS).map(item => structuredClone(item)) },
    ...patch,
  };
}

test('client bundle registers through the DSH module loader and declares its dependencies', () => {
  assert.equal(definition.id, 'dsh-config-workbench');
  assert.deepEqual([...plugin.inject], ['slots', 'locale']);
  assert.equal(typeof plugin.apply, 'function');
  assert.equal(packageJson.name, definition.id);
  assert.equal(packageJson.dsh.client.platform, 'web');
  assert.equal(packageJson.dsh.client.immediately, true);
  assert.equal(packageJson.dsh.bundle.patch, './cordis.patch.yml');
});

test('package files and exports cover each runtime asset', async () => {
  for (const relative of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/zh.json', 'locale/en.json', 'docs/DETAIL.md', 'docs/DETAIL.en.md', 'README.md', 'LICENSE']) {
    assert.ok((await stat(path.join(root, relative))).size > 0, relative);
  }
  assert.equal(packageJson.exports['.'], './index.js');
  assert.equal(packageJson.exports['./client'], './client.js');
  assert.equal(packageJson.exports['./icon'], './icon.svg');
  assert.equal(packageJson.exports['./locale/*.json'], './locale/*.json');
  assert.equal(packageJson.type, 'module');
  assert.equal(packageJson.private, undefined);
  assert.equal(packageJson.version, '0.2.2');
});

test('bundle patch only inserts this plugin and never overrides native config', async () => {
  const patch = await readFile(path.join(root, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /^- insert:\s*$/m);
  assert.match(patch, /id: dsh-config-workbench/);
  assert.match(patch, /name: 'dsh-config-workbench'/);
  assert.doesNotMatch(patch, /agent-team|defaultEnabled|maxTasks|session-query-sqlite|ptc-runtime|web-deepseek-api|config:/);
});

test('icon is original, self-contained vector artwork with no tile, text, or script', async () => {
  const icon = await readFile(path.join(root, 'icon.svg'), 'utf8');
  assert.match(icon, /viewBox="0 0 36 36"/);
  assert.match(icon, /width="36" height="36"/);
  assert.match(icon, /aria-label="Config Workbench"/);
  assert.doesNotMatch(icon, /<(script|style|text|image|foreignObject)\b/i);
  assert.doesNotMatch(icon, /\son\w+=|javascript:|<rect\b/i);
  assert.ok(Buffer.byteLength(icon) < 256 * 1024);
});

test('locale metadata is complete and points to existing detail documents', async () => {
  for (const [locale, title] of [['zh', '配置工坊'], ['en', 'Config Workbench']]) {
    const meta = JSON.parse(await readFile(path.join(root, 'locale', `${locale}.json`), 'utf8')).meta;
    assert.equal(meta.title, title);
    assert.ok(meta.description.length > 30);
    const detail = path.join(root, meta.detail);
    assert.ok((await stat(detail)).size > 200);
  }
});

test('every literal and dynamic translation key used by the client exists in both languages', () => {
  const literalKeys = new Set([...source.matchAll(/\bt\('([^']+)'\)/g)].map(match => match[1]));
  const dynamicKeys = [];
  for (const key of api.EXPERIMENTAL_KEYS) dynamicKeys.push(`exp.${key}.title`, `exp.${key}.description`, `exp.notice.${key}`);
  for (const mode of api.HISTORY_OPEN_MODES) dynamicKeys.push(`exp.history-search.option.${mode}`);
  for (const mode of api.NODE_MODES) dynamicKeys.push(`exp.node-runtime.option.${mode}`, `exp.node-runtime.hint.${mode}`);
  for (const key of [...literalKeys, ...dynamicKeys]) {
    for (const locale of ['zh', 'en']) {
      assert.equal(typeof api.MESSAGES[locale][key], 'string', `${locale}: ${key}`);
      assert.ok(api.MESSAGES[locale][key].length > 0, `${locale}: ${key}`);
    }
  }
  assert.deepEqual(Object.keys(api.MESSAGES.zh).sort(), Object.keys(api.MESSAGES.en).sort());
  for (const reason of ['target_unavailable', 'target_missing', 'editor_unavailable', 'read_failed', 'unavailable']) {
    assert.ok(api.MESSAGES.zh[`reason.${reason}`]);
    assert.ok(api.MESSAGES.en[`reason.${reason}`]);
  }
  assert.deepEqual([...api.HISTORY_OPEN_MODES].sort(), ['first-search', 'never', 'startup']);
  assert.deepEqual([...api.NODE_MODES].sort(), ['per-call', 'persistent-in-memory', 'vm-script']);
  assert.deepEqual([...api.EXPERIMENTAL_KEYS].sort(), ['history-search', 'node-runtime', 'web-search']);
});

test('styles use only host theme variables for colors and scope every class', () => {
  const sheet = api.STYLES;
  assert.doesNotMatch(sheet, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(sheet, /\b(?:r?rgba?|hsl|hsla|oklch|lab|lch)\(/i);
  assert.doesNotMatch(sheet, /:\s*(?:white|black|red|blue|green|gray|grey|orange)\b/i);
  assert.doesNotMatch(sheet, /(?:^|[},])\s*(?:body|html)\b|:root/);
  assert.equal(sheet.match(/!important/g)?.length, 1);
  assert.match(sheet, /@media \(prefers-reduced-motion:reduce\)\{\.dsh-cw-root \*\{transition:none!important\}/);
  for (const match of sheet.matchAll(/\.([a-z][\w-]*)/g)) {
    assert.ok(match[1].startsWith('dsh-cw-') || match[1].startsWith('is-') || match[1] === 'dsh-config-workbench', `unscoped class ${match[1]}`);
  }
  assert.match(sheet, /prefers-reduced-motion:reduce/);
  assert.match(sheet, /color-mix\(in srgb,var\(--dsw-alias-state-error-primary\)/);
  assert.match(sheet, /\.dsh-cw-exp-caution\{[^}]*var\(--dsw-alias-state-error-primary\)/);
  assert.match(sheet, /\.dsh-cw-select\{[^}]*background:var\(--dsw-alias-bg-base\)/);
  assert.match(sheet, /@media \(max-width:560px\)/);
});

test('locale translator falls back to English for unknown locales and keys', () => {
  assert.equal(api.translator('zh')('nav.label'), '配置工坊');
  assert.equal(api.translator('en')('nav.label'), 'Config Workbench');
  assert.equal(api.translator('fr')('nav.label'), 'Config Workbench');
  assert.equal(api.translator('zh')('missing.key'), 'missing.key');
});

test('parseMaxTasks accepts only positive safe integers', () => {
  for (const [text, expected] of [['1', 1], ['256', 256], ['0007', 7], [' 42 ', 42], ['9007199254740991', 9007199254740991]]) {
    assert.equal(api.parseMaxTasks(text), expected, text);
  }
  for (const text of ['', ' ', '0', '000', '-1', '+1', '1.0', '1.5', '1e3', '0x10', '12abc', 'abc', '9007199254740992', '99999999999999999999', null, undefined]) {
    assert.equal(api.parseMaxTasks(text), null, String(text));
  }
  assert.equal(api.DEFAULT_MAX_TASKS, 256);
});

test('draftFromState copies only the known editable values and supplies defaults when unavailable', () => {
  assert.deepEqual(plain(api.draftFromState(makeState())), { defaultEnabled: false, maxTasks: '256' });
  const state = makeState({ experimental: { items: [{ key: 'web-search', available: true, values: { count: 41, secret: 'ignore me' } }] } });
  state.known.values = { defaultEnabled: true, maxTasks: 17, secret: 'x' };
  assert.deepEqual(plain(api.draftFromState(state)), { defaultEnabled: true, maxTasks: '17' });
  assert.deepEqual(plain(api.draftFromState({ available: true, values: { defaultEnabled: true, maxTasks: 17 } })), { defaultEnabled: false, maxTasks: '256' });
  assert.deepEqual(plain(api.draftFromState(makeState({ known: { available: false, reason: 'target_missing', values: null } }))), { defaultEnabled: false, maxTasks: '256' });
  assert.deepEqual(plain(api.draftFromState(null)), { defaultEnabled: false, maxTasks: '256' });
});

test('validateDraft produces the exact narrow update payload or rejects it', () => {
  const valid = api.validateDraft({ defaultEnabled: true, maxTasks: ' 512 ' });
  assert.deepEqual(plain(valid), { ok: true, maxTasks: 512, values: { defaultEnabled: true, maxTasks: 512 } });
  const invalid = api.validateDraft({ defaultEnabled: true, maxTasks: '0' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.maxTasks, null);
  assert.equal('values' in invalid, false);
  assert.equal(api.validateDraft({ defaultEnabled: 'yes', maxTasks: '1' }).ok, false);
});

test('experimentalDraft returns only each card fields and uses safe fallbacks for absent or invalid native values', () => {
  for (const key of api.EXPERIMENTAL_KEYS) {
    const expected = key === 'web-search' ? { count: '10', sendOriginalQuestion: true } : ITEMS[key].values;
    assert.deepEqual(plain(api.experimentalDraft(ITEMS[key], key)), expected);
  }
  assert.deepEqual(plain(api.experimentalDraft({ available: true, values: { openAt: 'first-search', path: '/private', journalMode: 'wal' } }, 'history-search')), { openAt: 'first-search' });
  assert.deepEqual(plain(api.experimentalDraft({ available: true, values: { executionMode: 'vm-script', scriptPersistence: true, timeoutMs: 55 } }, 'node-runtime')), { executionMode: 'vm-script' });
  assert.deepEqual(plain(api.experimentalDraft({ available: true, values: { count: 50, sendOriginalQuestion: false, searchBaseUrl: 'https://private.invalid' } }, 'web-search')), { count: '50', sendOriginalQuestion: false });
  assert.deepEqual(plain(api.experimentalDraft({ available: false, values: { openAt: 'startup' } }, 'history-search')), { openAt: 'never' });
  assert.deepEqual(plain(api.experimentalDraft(null, 'node-runtime')), { executionMode: 'persistent-in-memory' });
  assert.deepEqual(plain(api.experimentalDraft({ available: true, values: { count: 0, sendOriginalQuestion: 'yes' } }, 'web-search')), { count: '10', sendOriginalQuestion: true });
  assert.deepEqual(plain(api.experimentalDraft({ available: true, values: { openAt: 'later' } }, 'history-search')), { openAt: 'never' });
  assert.deepEqual(plain(api.experimentalDraft({ available: true, values: { executionMode: 'native-addon' } }, 'node-runtime')), { executionMode: 'persistent-in-memory' });
  assert.deepEqual(plain(api.experimentalItem(makeState(), 'web-search')), plain(ITEMS['web-search']));
  assert.equal(api.experimentalItem(makeState(), 'missing'), null);
  assert.equal(api.experimentalItem(null, 'web-search'), null);
});

test('validateExperimentalDraft produces exact narrow native payloads and rejects invalid values', () => {
  for (const openAt of api.HISTORY_OPEN_MODES) assert.deepEqual(plain(api.validateExperimentalDraft('history-search', { openAt, path: '/ignored' })), { ok: true, values: { openAt } });
  for (const executionMode of api.NODE_MODES) assert.deepEqual(plain(api.validateExperimentalDraft('node-runtime', { executionMode, scriptPersistence: true })), { ok: true, values: { executionMode } });
  assert.deepEqual(plain(api.validateExperimentalDraft('web-search', { count: ' 050 ', sendOriginalQuestion: false })), { ok: true, count: 50, values: { count: 50, sendOriginalQuestion: false } });
  assert.deepEqual(plain(api.validateExperimentalDraft('web-search', { count: 1, sendOriginalQuestion: true })), { ok: true, count: 1, values: { count: 1, sendOriginalQuestion: true } });
  for (const draft of [{ count: '', sendOriginalQuestion: true }, { count: 'abc', sendOriginalQuestion: true }, { count: '0', sendOriginalQuestion: true }, { count: '51', sendOriginalQuestion: true }, { count: '1.5', sendOriginalQuestion: true }, { count: '-1', sendOriginalQuestion: true }, { count: '1e2', sendOriginalQuestion: true }, { count: 10, sendOriginalQuestion: 'true' }]) {
    const result = api.validateExperimentalDraft('web-search', draft);
    assert.equal(result.ok, false, JSON.stringify(draft));
    assert.equal('values' in result, false);
  }
  assert.equal(api.validateExperimentalDraft('history-search', { openAt: 'whenever' }).ok, false);
  assert.equal(api.validateExperimentalDraft('node-runtime', { executionMode: 'persistent' }).ok, false);
  assert.equal(api.validateExperimentalDraft('unknown', {}).ok, false);
  assert.equal(api.validateExperimentalDraft('history-search', null).ok, false);
});

test('experimentalDirty compares only the allowlisted fields and treats invalid edits as dirty', () => {
  assert.equal(api.experimentalDirty(ITEMS['history-search'], api.validateExperimentalDraft('history-search', { openAt: 'never' })), false);
  assert.equal(api.experimentalDirty(ITEMS['history-search'], api.validateExperimentalDraft('history-search', { openAt: 'first-search' })), true);
  assert.equal(api.experimentalDirty(ITEMS['node-runtime'], api.validateExperimentalDraft('node-runtime', { executionMode: 'vm-script' })), true);
  assert.equal(api.experimentalDirty(ITEMS['web-search'], api.validateExperimentalDraft('web-search', { count: '10', sendOriginalQuestion: true })), false);
  assert.equal(api.experimentalDirty(ITEMS['web-search'], api.validateExperimentalDraft('web-search', { count: '11', sendOriginalQuestion: true })), true);
  assert.equal(api.experimentalDirty({ key: 'web-search', available: true, values: { count: 10, sendOriginalQuestion: true } }, { ok: true, values: { count: 10 } }), false);
  assert.equal(api.experimentalDirty(ITEMS['web-search'], api.validateExperimentalDraft('web-search', { count: '99', sendOriginalQuestion: true })), true);
  assert.equal(api.experimentalDirty({ key: 'web-search', available: false, values: null }, { ok: true, values: { count: 10, sendOriginalQuestion: true } }), false);
  assert.equal(api.experimentalDirty(null, { ok: true, values: {} }), false);
});

test('isPublicState accepts only the versioned grouped envelope', () => {
  assert.equal(api.isPublicState(makeState()), true);
  assert.equal(api.isPublicState(makeState({ known: { available: false, reason: 'target_missing', values: null } })), true);
  for (const state of [
    makeState({ known: { available: true } }),
    makeState({ known: { available: 'yes' } }),
    makeState({ known: { available: false, values: null } }),
    makeState({ known: { available: true, values: { defaultEnabled: true, maxTasks: 0 } } }),
    makeState({ experimental: { items: {} } }),
    makeState({ experimental: { items: Object.values(ITEMS).slice(0, 2) } }),
    makeState({ experimental: { items: [...Object.values(ITEMS), structuredClone(ITEMS['web-search'])] } }),
    makeState({ experimental: { items: [{ ...ITEMS['web-search'], values: { count: 0, sendOriginalQuestion: true } }, ...Object.values(ITEMS).slice(0, 2)] } }),
    makeState({ experimental: { items: [{ ...ITEMS['node-runtime'], available: false, values: { executionMode: 'vm-script' } }, ...Object.values(ITEMS).slice(1)] } }),
  ]) assert.equal(api.isPublicState(state), false, JSON.stringify(state));
  assert.equal(api.isPublicState(makeState({ known: { available: false, reason: 'target_missing', values: null } })), true);
  for (const bad of [null, undefined, {}, { schemaVersion: 1, available: true, target: { id: 'agent-team' }, values: { defaultEnabled: true, maxTasks: 256 } }, { schemaVersion: 2, known: { available: true }, experimental: { items: [] } }, { schemaVersion: 2, known: { available: 'yes' }, experimental: { items: [] } }, { schemaVersion: 2, known: { available: true }, experimental: { items: {} } }]) {
    assert.equal(api.isPublicState(bad), false, JSON.stringify(bad));
  }
});

test('parseEnvelope returns values and preserves structured host failures', () => {
  assert.deepEqual(plain(api.parseEnvelope({ ok: true, value: { available: true } }, 200)), { available: true });
  assert.throws(() => api.parseEnvelope({ ok: false, error: { code: 'apply_failed', message: 'native refused' } }, 200), error => error.code === 'apply_failed' && error.message === 'native refused');
  assert.throws(() => api.parseEnvelope({ nope: true }, 502), error => error.code === 'invalid_response');
  assert.throws(() => api.parseEnvelope(null, 500), error => error.code === 'invalid_response');
});

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  sandbox.fetch = (pathname, options) => globalThis.fetch(new URL(pathname, base), options);
  try {
    await run({ base });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

test('fetchState talks to the same-origin state route with no-store GET and accepts version 2', async () => {
  const seen = [];
  await withServer(async (request, response) => {
    seen.push([request.method, request.url, request.headers.accept]);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ok: true, value: makeState() }));
  }, async () => {
    const state = await api.fetchState();
    assert.equal(state.schemaVersion, 2);
    assert.deepEqual(state.known.values, { defaultEnabled: false, maxTasks: 256 });
    assert.equal(state.experimental.items.length, 3);
  });
  assert.deepEqual(seen, [['GET', '/api/dsh-config-workbench/state', 'application/json']]);
});

test('saveSettings POSTs only the known values envelope as JSON and returns the reread state', async () => {
  let received;
  const nextState = makeState();
  nextState.known.values = { defaultEnabled: true, maxTasks: 512 };
  await withServer(async (request, response) => {
    received = { method: request.method, url: request.url, type: request.headers['content-type'], body: await readBody(request) };
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ok: true, value: { state: nextState } }));
  }, async () => {
    const next = await api.saveSettings({ defaultEnabled: true, maxTasks: 512 });
    assert.deepEqual(next.known.values, { defaultEnabled: true, maxTasks: 512 });
    assert.equal(next.experimental.items.length, 3);
  });
  assert.deepEqual(received, {
    method: 'POST',
    url: '/api/dsh-config-workbench/update',
    type: 'application/json',
    body: JSON.stringify({ values: { defaultEnabled: true, maxTasks: 512 } }),
  });
});

test('saveSettings surfaces a refused native edit and never treats it as saved', async () => {
  await withServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ok: false, error: { code: 'apply_failed', message: 'Native validation rejected maxTasks' } }));
  }, async () => {
    await assert.rejects(api.saveSettings({ defaultEnabled: true, maxTasks: 1 }), error => error.code === 'apply_failed' && error.message === 'Native validation rejected maxTasks');
  });
});

test('saveExperimentalSettings POSTs only the card key and values and returns the confirmed reread item', async () => {
  let received;
  const saved = { ...structuredClone(ITEMS['web-search']), values: { count: 25, sendOriginalQuestion: false } };
  const state = makeState();
  state.experimental.items[2] = saved;
  await withServer(async (request, response) => {
    received = { method: request.method, url: request.url, type: request.headers['content-type'], body: await readBody(request) };
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ok: true, value: { item: saved, state } }));
  }, async () => {
    const item = await api.saveExperimentalSettings('web-search', { count: 25, sendOriginalQuestion: false });
    assert.deepEqual(plain(item), plain(saved));
  });
  assert.deepEqual(received, {
    method: 'POST',
    url: '/api/dsh-config-workbench/experimental/update',
    type: 'application/json',
    body: JSON.stringify({ key: 'web-search', values: { count: 25, sendOriginalQuestion: false } }),
  });
});

test('saveExperimentalSettings rejects unknown cards before making a request', async () => {
  let calls = 0;
  sandbox.fetch = () => { calls += 1; throw new Error('must not be called'); };
  for (const key of ['known', 'history', '__proto__', '', null, undefined]) {
    await assert.rejects(api.saveExperimentalSettings(key, { openAt: 'startup' }), error => error.code === 'invalid_response' && /Unknown experimental/.test(error.message));
  }
  assert.equal(calls, 0);
});

test('saveExperimentalSettings surfaces structured native refusal and rejects mismatched or incomplete replies', async () => {
  let reply;
  await withServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(reply));
  }, async () => {
    reply = { ok: false, error: { code: 'apply_failed', message: 'native runtime refused mode' } };
    await assert.rejects(api.saveExperimentalSettings('node-runtime', { executionMode: 'vm-script' }), error => error.code === 'apply_failed' && error.message === 'native runtime refused mode');
    for (const item of [
      null, [], {}, { ...ITEMS['node-runtime'], key: 'web-search' }, { ...ITEMS['node-runtime'], available: false }, { ...ITEMS['node-runtime'], values: null }, { ...ITEMS['node-runtime'], values: 'vm-script' },
    ]) {
      reply = { ok: true, value: { item, state: makeState() } };
      await assert.rejects(api.saveExperimentalSettings('node-runtime', { executionMode: 'vm-script' }), error => error.code === 'invalid_response');
    }
  });
});

test('non-JSON or malformed host replies become explicit client errors', async () => {
  let reply = ['not json', 502];
  await withServer((request, response) => {
    response.statusCode = reply[1];
    response.setHeader('content-type', 'application/json');
    response.end(reply[0]);
  }, async () => {
    await assert.rejects(api.fetchState(), error => error.code === 'invalid_response' && /HTTP 502/.test(error.message));
    reply = [JSON.stringify({ ok: true, value: { available: 'maybe' } }), 200];
    await assert.rejects(api.fetchState(), error => error.code === 'invalid_response');
    reply = [JSON.stringify({ ok: true, value: { schemaVersion: 1, available: true, target: { id: 'agent-team' }, values: { defaultEnabled: true, maxTasks: 256 } } }), 200];
    await assert.rejects(api.fetchState(), error => error.code === 'invalid_response');
    reply = [JSON.stringify({ ok: true, value: { state: null } }), 200];
    await assert.rejects(api.saveSettings({ defaultEnabled: true }), error => error.code === 'invalid_response');
    reply = [JSON.stringify({ ok: true, value: { state: makeState({ schemaVersion: 1 }) } }), 200];
    await assert.rejects(api.saveSettings({ defaultEnabled: true }), error => error.code === 'invalid_response');
    reply = [JSON.stringify({ ok: true, value: { state: makeState({ known: { available: false, values: null } }) } }), 200];
    await assert.rejects(api.saveSettings({ defaultEnabled: true }), error => error.code === 'invalid_response');
  });
});

test('unreachable host is reported as a localized network error', async () => {
  const closed = http.createServer();
  await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve));
  const port = closed.address().port;
  await new Promise(resolve => closed.close(resolve));
  sandbox.fetch = (pathname, options) => globalThis.fetch(new URL(pathname, `http://127.0.0.1:${port}`), options);
  await assert.rejects(api.fetchState(), error => error.code === 'network_error');
  await assert.rejects(api.saveExperimentalSettings('web-search', { count: 10 }), error => error.code === 'network_error');
  try {
    await api.fetchState();
  } catch (error) {
    assert.equal(api.errorMessage(error, api.translator('zh')), '无法连接到 DSH 宿主，请确认应用仍在运行。');
    assert.equal(api.errorMessage(error, api.translator('en')), 'Could not reach the DSH host. Check that the app is still running.');
  }
  assert.equal(api.errorMessage(new Error('host said no'), api.translator('en')), 'host said no');
  assert.equal(api.errorMessage(null, api.translator('en')), 'An unknown error occurred.');
});

test('translator maps saved and advanced notices, warnings, and inline validation in both interface languages', () => {
  assert.match(api.translator('zh')('notice.saved'), /原生配置/);
  assert.match(api.translator('zh')('notice.saved'), /已有对话保留现有设置/);
  assert.match(api.translator('en')('number.invalid'), /greater than 0/);
  assert.match(api.translator('zh')('number.invalid'), /9007199254740991/);
  assert.match(api.translator('zh')('exp.title'), /实验/);
  assert.match(api.translator('en')('exp.badge.highRisk'), /High risk/);
  assert.match(api.translator('zh')('exp.notice.node-runtime'), /释放/);
  assert.match(api.translator('en')('exp.node-runtime.note'), /not an extra security isolation boundary/);
  assert.match(api.translator('zh')('exp.web-search.count.invalid'), /1 到 50/);
  assert.match(api.translator('en')('exp.web-search.count.invalid'), /1 through 50/);
  assert.match(api.translator('zh')('exp.history-search.hint'), /SQLite/);
  assert.match(api.translator('en')('exp.disclaimer'), /Experimental options/);
});

function createToolboxHarness() {
  const slots = [];
  const injectCalls = [];
  const effects = [];
  const locale = { current: 'zh' };
  let disposed = false;
  const ctx = {
    locale: {
      register(namespace, messages) {
        assert.equal(namespace, 'dsh-config-workbench');
        assert.equal(messages, api.MESSAGES);
        return () => {};
      },
      bind(namespace) {
        assert.equal(namespace, 'dsh-config-workbench');
        return key => api.translator(locale.current)(key);
      },
    },
    slots: {
      inject(name, mount) {
        injectCalls.push(name);
        const disposeRegistration = mount();
        return () => {
          if (typeof disposeRegistration === 'function') disposeRegistration();
        };
      },
      register(options, render) {
        const registration = { options, render, active: true, disposeCalls: 0 };
        slots.push(registration);
        return () => {
          registration.disposeCalls += 1;
          registration.active = false;
        };
      },
    },
    effect(callback, label) {
      const dispose = callback();
      effects.push({ label, dispose });
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
  };
  plugin.apply(ctx);
  const toolboxEffect = effects.find(effect => effect.label === 'config-workbench:toolbox');
  assert.ok(toolboxEffect, 'the toolbox registration must be owned by a ctx.effect');
  return {
    ctx,
    slots,
    activeSlots: () => slots.filter(registration => registration.active),
    injectCalls,
    effects,
    locale,
    registry: api.toolPanelRegistry(),
    disposeTool() {
      if (disposed) return;
      disposed = true;
      toolboxEffect.dispose();
    },
  };
}

test('toolbox registry: without a hub the workbench mounts its existing standalone settings section', t => {
  const registry = api.toolPanelRegistry();
  assert.equal(sandbox[api.TOOLBOX_REGISTRY_KEY], registry);
  assert.equal(registry.version, 1);
  assert.equal(registry.hasHub(), false);
  const descriptor = Object.getOwnPropertyDescriptor(sandbox, api.TOOLBOX_REGISTRY_KEY);
  assert.equal(descriptor.enumerable, false);
  assert.equal(descriptor.writable, false);
  assert.equal(descriptor.configurable, true);
  const stylesBefore = appendedStyles.length;
  const harness = createToolboxHarness();
  t.after(() => harness.disposeTool());
  assert.equal(appendedStyles.length, stylesBefore + 1);
  assert.deepEqual(harness.effects.map(effect => effect.label), [
    'config-workbench:dictionaries',
    'config-workbench:styles',
    'config-workbench:toolbox',
  ]);
  assert.deepEqual(harness.injectCalls, ['settings.section']);
  assert.equal(harness.slots.length, 1);
  const [registration] = harness.slots;
  assert.equal(registration.active, true);
  assert.equal(registration.options.name, 'settings.section');
  assert.equal(registration.options.id, 'config-workbench');
  assert.equal(registration.options.order, 65);
  assert.equal(registration.options.locale, 'dsh-config-workbench');
  assert.equal(registration.options.label(), '配置工坊');
  harness.locale.current = 'en';
  assert.equal(registration.options.label(), 'Config Workbench');
  const standaloneElement = registration.render({ active: true, extra: 'kept' });
  assert.equal(standaloneElement.type, api.ConfigWorkbenchPanel);
  assert.equal(standaloneElement.props.ctx, harness.ctx);
  assert.equal(standaloneElement.props.active, true);
  assert.equal(standaloneElement.props.extra, 'kept');
  assert.equal(standaloneElement.props.t('nav.label'), 'Config Workbench');
  assert.deepEqual([...registry.getSnapshot()].map(entry => entry.id), ['config-workbench']);
  const [entry] = registry.getSnapshot();
  assert.equal(entry.order, 65);
  assert.equal(typeof entry.label, 'function');
  assert.equal(entry.label(), 'Config Workbench');
  harness.locale.current = 'zh';
  assert.equal(entry.label(), '配置工坊');
  assert.equal(typeof entry.description, 'function');
  assert.equal(entry.description(), api.MESSAGES.zh['page.lede']);
  harness.locale.current = 'en';
  assert.equal(entry.description(), api.MESSAGES.en['page.lede']);
  assert.equal(entry.description(), api.translator('en')('page.lede'));
  assert.equal(typeof entry.render, 'function');
  assert.equal(typeof entry.standaloneDispose, 'function');
  const hubElement = entry.render();
  assert.equal(hubElement.type, api.ConfigWorkbenchPanel);
  assert.equal(hubElement.props.ctx, harness.ctx);
  assert.equal(hubElement.props.t('nav.label'), 'Config Workbench');
  assert.deepEqual(Object.keys(hubElement.props).sort(), ['ctx', 't']);
  harness.disposeTool();
  assert.equal(registration.active, false);
  assert.equal(registration.disposeCalls, 1);
  assert.deepEqual([...registry.getSnapshot()], []);
});

test('toolbox registry: a hub active before the tool suppresses standalone mounting but can still render the panel', t => {
  const registry = api.toolPanelRegistry();
  assert.equal(registry.hasHub(), false);
  const hubDispose = registry.registerHub('test-hub-before-tool');
  t.after(hubDispose);
  let notifications = 0;
  const unsubscribe = registry.subscribe(() => { notifications += 1; });
  t.after(unsubscribe);
  const harness = createToolboxHarness();
  t.after(() => harness.disposeTool());
  assert.equal(notifications, 1);
  assert.equal(registry.hasHub(), true);
  assert.deepEqual(harness.injectCalls, []);
  assert.equal(harness.slots.length, 0);
  assert.equal(harness.activeSlots().length, 0);
  const [entry] = registry.getSnapshot();
  assert.equal(entry.id, 'config-workbench');
  assert.equal(entry.standaloneDispose, null);
  const element = entry.render();
  assert.equal(element.type, api.ConfigWorkbenchPanel);
  assert.equal(element.props.ctx, harness.ctx);
  assert.equal(element.props.t('nav.label'), '配置工坊');
  harness.disposeTool();
  assert.equal(harness.injectCalls.length, 0);
  hubDispose();
  assert.equal(harness.injectCalls.length, 0);
  assert.equal(harness.slots.length, 0);
  assert.deepEqual([...registry.getSnapshot()], []);
  assert.equal(registry.hasHub(), false);
});

test('toolbox registry: a hub registered after the tool disposes the old standalone section and rendering still works', t => {
  const registry = api.toolPanelRegistry();
  const harness = createToolboxHarness();
  t.after(() => harness.disposeTool());
  assert.deepEqual(harness.injectCalls, ['settings.section']);
  assert.equal(harness.slots.length, 1);
  const [standalone] = harness.slots;
  assert.equal(standalone.active, true);
  assert.equal(standalone.disposeCalls, 0);
  const [entry] = registry.getSnapshot();
  assert.equal(typeof entry.standaloneDispose, 'function');
  const hubDispose = registry.registerHub('test-hub-after-tool');
  t.after(hubDispose);
  assert.equal(standalone.active, false);
  assert.equal(standalone.disposeCalls, 1);
  assert.deepEqual(harness.activeSlots(), []);
  assert.equal(entry.standaloneDispose, null);
  assert.equal(registry.getSnapshot().length, 1);
  assert.equal(registry.hasHub(), true);
  for (let render = 0; render < 2; render += 1) {
    const element = entry.render();
    assert.equal(element.type, api.ConfigWorkbenchPanel);
    assert.equal(element.props.ctx, harness.ctx);
    assert.equal(element.props.t('nav.label'), '配置工坊');
    assert.deepEqual(Object.keys(element.props).sort(), ['ctx', 't']);
  }
  harness.locale.current = 'en';
  assert.equal(entry.render().props.t('nav.label'), 'Config Workbench');
  hubDispose();
  assert.equal(registry.hasHub(), false);
  assert.deepEqual(harness.injectCalls, ['settings.section', 'settings.section']);
  assert.equal(harness.slots.length, 2);
  assert.equal(harness.activeSlots().length, 1);
  assert.equal(standalone.active, false);
  assert.equal(standalone.disposeCalls, 1);
  const restored = harness.activeSlots()[0];
  assert.notEqual(restored, standalone);
  assert.equal(restored.options.id, 'config-workbench');
  assert.equal(restored.options.order, 65);
  assert.equal(restored.render({ marker: 'slot-prop' }).props.marker, 'slot-prop');
  assert.equal(typeof entry.standaloneDispose, 'function');
  assert.equal(registry.getSnapshot()[0], entry);
});

test('toolbox registry: standalone is restored exactly once when the last hub unregisters', t => {
  const registry = api.toolPanelRegistry();
  const hubA = registry.registerHub('test-hub-a');
  const hubB = registry.registerHub('test-hub-b');
  t.after(() => {
    hubA();
    hubB();
  });
  const harness = createToolboxHarness();
  t.after(() => harness.disposeTool());
  assert.equal(harness.slots.length, 0);
  assert.deepEqual(harness.injectCalls, []);
  assert.equal(registry.getSnapshot().length, 1);
  const [entry] = registry.getSnapshot();
  assert.equal(entry.standaloneDispose, null);
  hubA();
  assert.equal(registry.hasHub(), true);
  assert.equal(harness.slots.length, 0);
  assert.deepEqual(harness.injectCalls, []);
  assert.equal(entry.standaloneDispose, null);
  hubB();
  assert.equal(registry.hasHub(), false);
  assert.deepEqual(harness.injectCalls, ['settings.section']);
  assert.equal(harness.slots.length, 1);
  assert.equal(harness.activeSlots().length, 1);
  assert.equal(harness.slots[0].disposeCalls, 0);
  assert.equal(typeof entry.standaloneDispose, 'function');
  assert.equal(registry.getSnapshot()[0], entry);
  hubB();
  hubA();
  assert.equal(harness.slots.length, 1);
  assert.equal(harness.injectCalls.length, 1);
  harness.disposeTool();
  assert.equal(harness.activeSlots().length, 0);
  assert.equal(harness.slots[0].disposeCalls, 1);
  assert.deepEqual([...registry.getSnapshot()], []);
});

test('toolbox registry: disposing the tool removes standalone and never resurrects it later', t => {
  const registry = api.toolPanelRegistry();
  const standaloneHarness = createToolboxHarness();
  const [firstRegistration] = standaloneHarness.slots;
  assert.equal(standaloneHarness.activeSlots().length, 1);
  standaloneHarness.disposeTool();
  assert.equal(firstRegistration.active, false);
  assert.equal(firstRegistration.disposeCalls, 1);
  assert.deepEqual(standaloneHarness.activeSlots(), []);
  assert.equal(registry.getSnapshot().length, 0);
  const hubDispose = registry.registerHub('test-hub-after-tool-disposal');
  t.after(hubDispose);
  assert.equal(standaloneHarness.injectCalls.length, 1);
  assert.equal(standaloneHarness.slots.length, 1);
  hubDispose();
  assert.equal(standaloneHarness.injectCalls.length, 1);
  assert.equal(standaloneHarness.slots.length, 1);
  const reapplied = createToolboxHarness();
  t.after(() => reapplied.disposeTool());
  assert.equal(reapplied.slots.length, 1);
  assert.equal(reapplied.activeSlots().length, 1);
  assert.equal(registry.getSnapshot().length, 1);
  assert.equal(registry.getSnapshot()[0].id, 'config-workbench');
});

test('toolbox registry: disposing the tool while a hub is active leaves no pending standalone mount', t => {
  const registry = api.toolPanelRegistry();
  const hubDispose = registry.registerHub('test-hub-during-tool-disposal');
  t.after(hubDispose);
  const harness = createToolboxHarness();
  t.after(() => harness.disposeTool());
  const [entry] = registry.getSnapshot();
  assert.equal(harness.slots.length, 0);
  assert.deepEqual(harness.injectCalls, []);
  assert.equal(entry.standaloneDispose, null);
  harness.disposeTool();
  assert.deepEqual([...registry.getSnapshot()], []);
  assert.equal(harness.slots.length, 0);
  assert.deepEqual(harness.injectCalls, []);
  hubDispose();
  assert.equal(registry.hasHub(), false);
  assert.equal(harness.slots.length, 0);
  assert.deepEqual(harness.injectCalls, []);
  assert.deepEqual([...registry.getSnapshot()], []);
});
