import test from 'node:test';
import assert from 'node:assert/strict';
import {
  name,
  inject,
  apply,
  publicState,
  validateUpdate,
  validateExperimentalUpdate,
  saveSettings,
  saveExperimentalSettings,
  installRoutes,
  createTeamDefaultGuard,
} from '../index.js';

const TARGETS = {
  known: { id: 'agent-team', plugin: '@deepseek-ai/dsh-agent-team' },
  'history-search': { id: 'session-query-sqlite', plugin: '@deepseek-ai/dsh-session-query-sqlite' },
  'node-runtime': { id: 'ptc-runtime', plugin: '@deepseek-ai/dsh-ptc-runtime-node' },
  'web-search': { id: 'web-deepseek-api', plugin: '@deepseek-ai/dsh-web-deepseek-api' },
};

const DEFAULTS = {
  'agent-team': { defaultEnabled: false, maxTasks: 256 },
  'session-query-sqlite': { path: ':memory:', openAt: 'never', journalMode: 'wal', defaultLimit: 20 },
  'ptc-runtime': { executionMode: 'persistent-in-memory', scriptPersistence: false, replScoped: true, disableNodeApi: false, timeoutMs: 120000 },
  'web-deepseek-api': {
    count: 10,
    searchRequestsPerSecond: 5,
    sendOriginalQuestion: true,
    searchBaseUrl: 'https://private-endpoint.invalid',
    searchApiKeyEnv: 'PRIVATE_SEARCH_KEY_REFERENCE',
    searchBilling: 'auto',
    fetchBilling: 'auto',
  },
};

function fakeEditor(overrides = {}, options = {}) {
  const rows = Object.entries({ ...DEFAULTS, ...overrides })
    .filter(([, config]) => config !== null)
    .map(([id, config]) => ({ options: { id, config: structuredClone(config), extra: { untouched: true } } }));
  rows.push({ options: { id: 'other-plugin', config: { secret: 'not returned' } } });
  const editor = {
    editCalls: 0,
    editedIds: [],
    lastMeta: null,
    entries() {
      if (options.throwOnRead) throw new Error('read exploded with private data');
      return rows.slice();
    },
    async edit(target, updater, meta) {
      editor.editCalls += 1;
      editor.lastMeta = meta;
      if (typeof options.beforeEdit === 'function') await options.beforeEdit(editor);
      if (options.reject) throw new Error(options.reject);
      const index = rows.findIndex(row => row.options.id === target.options.id);
      assert.ok(index >= 0, `unexpected target ${target.options.id}`);
      editor.editedIds.push(target.options.id);
      const next = await updater({ ...target.options.config });
      assert.ok(next && typeof next === 'object' && !Array.isArray(next));
      rows[index] = { ...target, options: { ...target.options, config: structuredClone(next) } };
      return rows[index];
    },
  };
  return { editor, rows };
}

function rawConfig(rows, id) {
  return rows.find(row => row.options.id === id).options.config;
}

function fakeContext(editor, connection, services = {}) {
  const context = {
    connection,
    loggerRecords: [],
    listeners: new Map(),
    get(serviceName) {
      if (Object.hasOwn(services, serviceName)) return services[serviceName];
      if (serviceName === 'configEditor') return editor;
      if (serviceName === 'connection') return connection;
      return undefined;
    },
    on(eventName, listener) {
      context.listeners.set(eventName, listener);
      return () => context.listeners.delete(eventName);
    },
    logger(namespace) {
      return {
        info(message) { context.loggerRecords.push({ namespace, level: 'info', message }); },
        warn(message) { context.loggerRecords.push({ namespace, level: 'warn', message }); },
        error(message) { context.loggerRecords.push({ namespace, level: 'error', message }); },
      };
    },
    effect(effect) {
      const cleanup = effect();
      if (typeof cleanup === 'function') context.cleanups.push(cleanup);
      return cleanup;
    },
    cleanups: [],
  };
  return context;
}

function fakeConnection() {
  const connection = {
    registrations: [],
    fetch: {
      register(definition) {
        connection.registrations.push(definition);
        return () => { definition.disposed = true; };
      },
    },
  };
  return connection;
}

function fakeTeamRuntime(defaultEnabled, definitions = []) {
  const { editor } = fakeEditor({ 'agent-team': { defaultEnabled, maxTasks: 256 } });
  const states = new Map();
  const boundaries = new Map();
  const agents = [];
  const calls = [];
  const failing = new Set();
  function addAgent(id, options = {}) {
    const session = { id, header: { origin: options.origin ?? 'root' } };
    const agent = { id, session };
    agents.push(agent);
    states.set(session, options.state ?? { enabled: undefined, tasks: [] });
    boundaries.set(session, options.boundary ?? { openTurnStartSeq: null, lastTurn: 0 });
    if (options.fail) failing.add(id);
    return agent;
  }
  for (const [id, options] of definitions) addAgent(id, options);
  const teams = {
    projection: {
      stateOf(session) {
        return states.get(session) ?? null;
      },
    },
    async setEnabled(agent, enabled, signal) {
      calls.push({ id: agent.id, enabled, signal });
      if (failing.has(agent.id)) throw new Error(`native write refused for ${agent.id}`);
      const state = states.get(agent.session);
      if (!state) throw new Error('unknown agent');
      state.enabled = enabled;
    },
  };
  const registry = {
    list() {
      return agents.slice();
    },
    turnBoundaryOf(session) {
      return boundaries.get(session);
    },
  };
  const ctx = fakeContext(editor, undefined, { configEditor: editor, agentTeams: teams, agents: registry });
  return { ctx, editor, teams, registry, states, calls, addAgent, failing };
}

function registeredRoutes(ctx) {
  const routes = [];
  installRoutes(ctx, { fetch: { register(definition) { routes.push(definition); return () => {}; } } });
  return routes;
}

function request(route, init) {
  return route.fetch(new Request(`http://127.0.0.1:5757${route.path}`, init));
}

async function body(response) {
  return response.json();
}

const sameOriginHeaders = { origin: 'http://127.0.0.1:5757', 'sec-fetch-site': 'same-origin' };
const jsonPost = bodyText => ({ method: 'POST', headers: { ...sameOriginHeaders, 'content-type': 'application/json; charset=utf-8' }, body: bodyText });

test('exports a host-only bundle entry with the connection inject', () => {
  assert.equal(name, 'dsh-config-workbench');
  assert.deepEqual(inject, ['connection']);
  assert.equal(typeof apply, 'function');
});

test('publicState exposes only allowlisted known and advanced values', () => {
  const overrides = {
    'agent-team': { defaultEnabled: true, maxTasks: 37, apiKey: 'hidden-agent-secret', nested: { a: 1 } },
    'session-query-sqlite': { path: ':memory:', openAt: 'startup', journalMode: 'wal', customIndexPath: 'private-sqlite-path' },
    'ptc-runtime': { executionMode: 'vm-script', scriptPersistence: true, replScoped: false, disableNodeApi: true, timeoutMs: 987654 },
    'web-deepseek-api': { count: 23, searchRequestsPerSecond: 4, sendOriginalQuestion: false, searchBaseUrl: 'https://private-endpoint.invalid', searchApiKeyEnv: 'PRIVATE_SEARCH_KEY_REFERENCE', searchBilling: 'account' },
  };
  const { editor } = fakeEditor(overrides);
  const state = publicState(editor);
  assert.deepEqual(state, {
    schemaVersion: 2,
    known: { available: true, target: TARGETS.known, values: { defaultEnabled: true, maxTasks: 37 } },
    experimental: {
      items: [
        { key: 'history-search', available: true, target: TARGETS['history-search'], values: { openAt: 'startup' } },
        { key: 'node-runtime', available: true, target: TARGETS['node-runtime'], values: { executionMode: 'vm-script' } },
        { key: 'web-search', available: true, target: TARGETS['web-search'], values: { count: 23, sendOriginalQuestion: false } },
      ],
    },
  });
  const serialized = JSON.stringify(state);
  for (const hidden of ['hidden-agent-secret', 'private-sqlite-path', 'private-endpoint', 'PRIVATE_SEARCH_KEY_REFERENCE', '987654', 'other-plugin', 'scriptPersistence', 'searchRequestsPerSecond', 'journalMode']) {
    assert.equal(serialized.includes(hidden), false, `state leaked ${hidden}`);
  }
});

test('publicState falls back to native defaults for absent, invalid, or out-of-range values', () => {
  const { editor } = fakeEditor({
    'agent-team': { defaultEnabled: 'yes', maxTasks: 0 },
    'session-query-sqlite': { openAt: 'sometimes', path: ':memory:' },
    'ptc-runtime': { executionMode: 'native-addon', scriptPersistence: false },
    'web-deepseek-api': { count: 51, sendOriginalQuestion: 'yes' },
  });
  const state = publicState(editor);
  assert.deepEqual(state.known.values, { defaultEnabled: false, maxTasks: 256 });
  assert.deepEqual(state.experimental.items.map(item => item.values), [
    { openAt: 'startup' },
    { executionMode: 'persistent-in-memory' },
    { count: 10, sendOriginalQuestion: true },
  ]);
});

test('publicState reports editor failures and missing targets without throwing or leaking details', () => {
  const unavailable = reason => ({ available: false, reason, values: null });
  assert.deepEqual(publicState(undefined), {
    schemaVersion: 2,
    known: unavailable('target_unavailable'),
    experimental: { items: ['history-search', 'node-runtime', 'web-search'].map(key => ({ key, ...unavailable('target_unavailable') })) },
  });
  assert.deepEqual(publicState({ entries() { return []; }, edit() {} }), {
    schemaVersion: 2,
    known: unavailable('target_missing'),
    experimental: { items: ['history-search', 'node-runtime', 'web-search'].map(key => ({ key, ...unavailable('target_missing') })) },
  });
  const { editor, rows } = fakeEditor({ 'ptc-runtime': null });
  rows.splice(rows.findIndex(row => row.options.id === 'agent-team'), 1);
  const partial = publicState(editor);
  assert.equal(partial.known.reason, 'target_missing');
  assert.equal(partial.known.values, null);
  assert.equal(partial.experimental.items[1].reason, 'target_missing');
  assert.equal(partial.experimental.items[0].available, true);
  const broken = { entries() { throw new Error('raw secret should not escape'); }, async edit() {} };
  assert.deepEqual(publicState(broken), {
    schemaVersion: 2,
    known: unavailable('read_failed'),
    experimental: { items: ['history-search', 'node-runtime', 'web-search'].map(key => ({ key, ...unavailable('read_failed') })) },
  });
});

test('validateUpdate accepts only the two allowlisted known fields', () => {
  assert.deepEqual(validateUpdate({ values: { defaultEnabled: true } }), { ok: true, changes: { defaultEnabled: true } });
  assert.deepEqual(validateUpdate({ values: { maxTasks: 1 } }), { ok: true, changes: { maxTasks: 1 } });
  assert.deepEqual(validateUpdate({ values: { defaultEnabled: false, maxTasks: Number.MAX_SAFE_INTEGER } }), { ok: true, changes: { defaultEnabled: false, maxTasks: Number.MAX_SAFE_INTEGER } });
});

test('validateUpdate rejects malformed input, advanced fields, and sensitive or removed config keys', () => {
  const invalid = [
    null, undefined, [], 'true', true, {}, { values: null }, { values: [] }, { values: {} },
    { values: { defaultEnabled: true }, extra: 1 }, { values: { key: 'history-search', openAt: 'startup' } },
    { values: { defaultEnabled: 1 } }, { values: { defaultEnabled: 'true' } },
    { values: { maxTasks: '256' } }, { values: { maxTasks: null } },
    { values: { maxTasks: 0 } }, { values: { maxTasks: -1 } }, { values: { maxTasks: 1.5 } },
    { values: { maxTasks: Number.NaN } }, { values: { maxTasks: Number.POSITIVE_INFINITY } },
    { values: { maxTasks: Number.MAX_SAFE_INTEGER + 1 } },
    { values: { apiKey: 'x' } }, { values: { maxMembers: 9 } }, { values: { openAt: 'startup' } }, { values: JSON.parse('{"__proto__":{"polluted":true}}') },
  ];
  for (const input of invalid) {
    const result = validateUpdate(input);
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(input)}`);
    assert.equal(typeof result.message, 'string');
    assert.ok(result.message.length > 0);
  }
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
});

test('validateExperimentalUpdate accepts only each card allowlist and its native value domain', () => {
  assert.deepEqual(validateExperimentalUpdate({ key: 'history-search', values: { openAt: 'first-search' } }), { ok: true, changes: { openAt: 'first-search' }, key: 'history-search' });
  for (const mode of ['startup', 'first-search', 'never']) {
    assert.deepEqual(validateExperimentalUpdate({ key: 'history-search', values: { openAt: mode } }), { ok: true, changes: { openAt: mode }, key: 'history-search' });
  }
  for (const mode of ['persistent-in-memory', 'vm-script', 'per-call']) {
    assert.deepEqual(validateExperimentalUpdate({ key: 'node-runtime', values: { executionMode: mode } }), { ok: true, changes: { executionMode: mode }, key: 'node-runtime' });
  }
  assert.deepEqual(validateExperimentalUpdate({ key: 'web-search', values: { count: 1, sendOriginalQuestion: false } }), { ok: true, changes: { count: 1, sendOriginalQuestion: false }, key: 'web-search' });
  assert.deepEqual(validateExperimentalUpdate({ key: 'web-search', values: { count: 50 } }), { ok: true, changes: { count: 50 }, key: 'web-search' });
  assert.deepEqual(validateExperimentalUpdate({ key: 'web-search', values: { sendOriginalQuestion: true } }), { ok: true, changes: { sendOriginalQuestion: true }, key: 'web-search' });
});

test('validateExperimentalUpdate rejects unknown cards, widened payloads, wrong types, and out-of-range numbers', () => {
  const invalid = [
    null, undefined, [], 'startup', {}, { key: 'history-search' }, { values: { openAt: 'startup' } }, { key: 'known', values: { openAt: 'startup' } },
    { key: 'search', values: { openAt: 'startup' } }, { key: '__proto__', values: { openAt: 'startup' } }, { key: 7, values: { openAt: 'startup' } },
    { key: 'history-search', values: null }, { key: 'history-search', values: [] }, { key: 'history-search', values: {} },
    { key: 'history-search', values: { openAt: 'startup' }, extra: true }, { key: 'history-search', values: { openAt: 'startup' }, path: '/tmp/db' },
    { key: 'history-search', values: { openAt: 'startup', path: '/tmp/db' } }, { key: 'history-search', values: { openAt: 'startup', journalMode: 'wal' } },
    { key: 'history-search', values: { openAt: 'never ', journalMode: 'wal' } }, { key: 'history-search', values: { openAt: true } }, { key: 'history-search', values: { openAt: 1 } },
    { key: 'node-runtime', values: { executionMode: 'persistent' } }, { key: 'node-runtime', values: { executionMode: 'worker-thread' } },
    { key: 'node-runtime', values: { executionMode: 'vm-script', scriptPersistence: true } }, { key: 'node-runtime', values: { executionMode: 'per-call', disableNodeApi: true } },
    { key: 'node-runtime', values: { replScoped: true } }, { key: 'node-runtime', values: { executionMode: null } },
    { key: 'web-search', values: { count: '10' } }, { key: 'web-search', values: { count: null } }, { key: 'web-search', values: { count: true } },
    { key: 'web-search', values: { count: 0 } }, { key: 'web-search', values: { count: -1 } }, { key: 'web-search', values: { count: 51 } }, { key: 'web-search', values: { count: 10.5 } },
    { key: 'web-search', values: { count: Number.NaN } }, { key: 'web-search', values: { count: Number.POSITIVE_INFINITY } }, { key: 'web-search', values: { count: Number.MAX_SAFE_INTEGER + 1 } },
    { key: 'web-search', values: { count: 10, sendOriginalQuestion: 1 } }, { key: 'web-search', values: { count: 10, sendOriginalQuestion: 'false' } },
    { key: 'web-search', values: { searchRequestsPerSecond: 5 } }, { key: 'web-search', values: { count: 10, apiKey: 'x' } },
    { key: 'web-search', values: { count: 10, searchBaseURL: 'https://example.invalid' } }, { key: 'web-search', values: { count: 10, searchApiKeyEnv: 'SECRET_REF' } },
    { key: 'web-search', values: { count: 10, searchBilling: 'account' } }, { key: 'web-search', values: { count: 10, path: '/tmp/search' } },
    { key: 'web-search', values: JSON.parse('{"count":10,"__proto__":{"polluted":true}}') },
  ];
  for (const input of invalid) {
    const result = validateExperimentalUpdate(input);
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(input)}`);
    assert.equal(typeof result.message, 'string');
    assert.ok(result.message.length > 0);
  }
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
});

test('saveSettings spreads changes over current config and preserves other native rows', async () => {
  const { editor, rows } = fakeEditor({ 'agent-team': { defaultEnabled: false, maxTasks: 512, futureOption: 'keep-me' } });
  const result = await saveSettings(editor, { values: { defaultEnabled: true } });
  assert.equal(result.ok, true);
  assert.equal(editor.editCalls, 1);
  assert.deepEqual(result.state.known.values, { defaultEnabled: true, maxTasks: 512 });
  assert.deepEqual(rawConfig(rows, 'agent-team'), { defaultEnabled: true, maxTasks: 512, futureOption: 'keep-me' });
  assert.deepEqual(rawConfig(rows, 'ptc-runtime'), DEFAULTS['ptc-runtime']);
});

test('saveSettings validates before invoking native edit', async () => {
  const { editor } = fakeEditor();
  const result = await saveSettings(editor, { values: { unknown: true } });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'invalid_input');
  assert.equal(editor.editCalls, 0);
});

test('saveSettings reports rejected edits and never claims success', async () => {
  const { editor } = fakeEditor({ 'agent-team': { defaultEnabled: false, maxTasks: 256 } }, { reject: 'Schema validation failed for maxTasks' });
  const result = await saveSettings(editor, { values: { defaultEnabled: true, maxTasks: 3 } });
  assert.deepEqual(result, {
    ok: false,
    error: { code: 'apply_failed', message: 'Schema validation failed for maxTasks' },
  });
  assert.equal(publicState(editor).known.values.defaultEnabled, false);
});

test('saveSettings handles unavailable editor and missing target', async () => {
  assert.equal((await saveSettings(undefined, { values: { defaultEnabled: true } })).error.code, 'editor_unavailable');
  const { editor, rows } = fakeEditor();
  rows.shift();
  assert.equal((await saveSettings(editor, { values: { defaultEnabled: true } })).error.code, 'target_missing');
});

test('saveSettings reports an unreadable post-write state distinctly', async () => {
  const { editor } = fakeEditor();
  const originalEntries = editor.entries.bind(editor);
  let reads = 0;
  editor.entries = () => {
    reads += 1;
    if (reads > 1) throw new Error('stale entry with private detail');
    return originalEntries();
  };
  const result = await saveSettings(editor, { values: { maxTasks: 7 } });
  assert.deepEqual(result, { ok: false, error: { code: 'read_failed', message: 'The change was applied, but the updated state could not be read.' } });
  assert.equal(editor.editCalls, 1);
});

test('saveExperimentalSettings updates history indexing without altering paths or unknown native options', async () => {
  const raw = { path: ':memory:', openAt: 'never', journalMode: 'wal', futureOption: 'keep-me', privateToken: 'hidden' };
  const { editor, rows } = fakeEditor({ 'session-query-sqlite': raw });
  const result = await saveExperimentalSettings(editor, { key: 'history-search', values: { openAt: 'first-search' } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.item, { key: 'history-search', available: true, target: TARGETS['history-search'], values: { openAt: 'first-search' } });
  assert.deepEqual(result.state.experimental.items[0], result.item);
  assert.deepEqual(rawConfig(rows, 'session-query-sqlite'), { ...raw, openAt: 'first-search' });
  assert.deepEqual(editor.editedIds, ['session-query-sqlite']);
  assert.equal(JSON.stringify(result).includes('hidden'), false);
  assert.equal(JSON.stringify(result).includes('futureOption'), false);
  assert.deepEqual(rawConfig(rows, 'web-deepseek-api'), DEFAULTS['web-deepseek-api']);
});

test('saving a Node execution mode keeps timeout and unknown options and writes valid companion fields atomically', async () => {
  const expected = {
    'persistent-in-memory': { scriptPersistence: false, replScoped: true, disableNodeApi: true },
    'vm-script': { scriptPersistence: false, replScoped: false, disableNodeApi: true },
    'per-call': { scriptPersistence: false, replScoped: false, disableNodeApi: false },
  };
  for (const mode of Object.keys(expected)) {
    const raw = { executionMode: 'persistent-in-memory', scriptPersistence: false, replScoped: false, disableNodeApi: true, timeoutMs: 123456, futureOption: { keep: true } };
    const { editor, rows } = fakeEditor({ 'ptc-runtime': raw });
    const result = await saveExperimentalSettings(editor, { key: 'node-runtime', values: { executionMode: mode } });
    assert.equal(result.ok, true, mode);
    assert.deepEqual(result.item.values, { executionMode: mode });
    assert.equal(editor.editCalls, 1, mode);
    assert.deepEqual(rawConfig(rows, 'ptc-runtime'), { ...raw, executionMode: mode, ...expected[mode] }, mode);
    assert.equal(JSON.stringify(result.state).includes('123456'), false, mode);
  }
});

test('web-search saves only the two tuneable fields and keeps its credential and endpoint configuration untouched', async () => {
  const raw = { count: 10, sendOriginalQuestion: false, searchRequestsPerSecond: 5, searchBaseUrl: 'https://private.invalid', searchApiKeyEnv: 'SECRET_REF', custom: 'keep' };
  const { editor, rows } = fakeEditor({ 'web-deepseek-api': raw });
  const first = await saveExperimentalSettings(editor, { key: 'web-search', values: { count: 25 } });
  assert.equal(first.ok, true);
  assert.deepEqual(first.item.values, { count: 25, sendOriginalQuestion: false });
  assert.deepEqual(rawConfig(rows, 'web-deepseek-api'), { ...raw, count: 25 });
  const second = await saveExperimentalSettings(editor, { key: 'web-search', values: { count: 50, sendOriginalQuestion: true } });
  assert.equal(second.ok, true);
  assert.deepEqual(second.item.values, { count: 50, sendOriginalQuestion: true });
  assert.deepEqual(rawConfig(rows, 'web-deepseek-api'), { ...raw, count: 50, sendOriginalQuestion: true });
  assert.equal(editor.editCalls, 2);
  for (const hidden of ['private.invalid', 'SECRET_REF', 'searchRequestsPerSecond', 'custom']) {
    assert.equal(JSON.stringify(second).includes(hidden), false, hidden);
  }
});

test('saveExperimentalSettings validates before editing and never merges companion or sensitive fields from the request', async () => {
  const { editor } = fakeEditor();
  for (const input of [
    { key: 'not-a-card', values: { openAt: 'startup' } },
    { key: 'history-search', values: { openAt: 'whenever' } },
    { key: 'node-runtime', values: { executionMode: 'vm-script', scriptPersistence: true } },
    { key: 'web-search', values: { count: 6, searchRequestsPerSecond: 999 } },
    { values: { openAt: 'startup' } },
  ]) {
    const result = await saveExperimentalSettings(editor, input);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'invalid_input');
  }
  assert.equal(editor.editCalls, 0);
});

test('saveExperimentalSettings reports missing targets, unavailable editors, native rejection, and unreadable post-write state', async () => {
  assert.equal((await saveExperimentalSettings(undefined, { key: 'history-search', values: { openAt: 'startup' } })).error.code, 'editor_unavailable');
  const missing = fakeEditor({ 'session-query-sqlite': null });
  assert.equal((await saveExperimentalSettings(missing.editor, { key: 'history-search', values: { openAt: 'startup' } })).error.code, 'target_missing');
  assert.equal(missing.editor.editCalls, 0);
  const rejected = fakeEditor({}, { reject: 'native runtime refused mode' });
  const refused = await saveExperimentalSettings(rejected.editor, { key: 'node-runtime', values: { executionMode: 'vm-script' } });
  assert.deepEqual(refused, { ok: false, error: { code: 'apply_failed', message: 'native runtime refused mode' } });
  assert.equal(rawConfig(rejected.rows, 'ptc-runtime').executionMode, 'persistent-in-memory');
  const { editor } = fakeEditor();
  const originalEntries = editor.entries.bind(editor);
  let reads = 0;
  editor.entries = () => {
    reads += 1;
    if (reads > 1) throw new Error('stale entry with private detail');
    return originalEntries();
  };
  const unreadable = await saveExperimentalSettings(editor, { key: 'web-search', values: { count: 33 } });
  assert.deepEqual(unreadable, { ok: false, error: { code: 'read_failed', message: 'The change was applied, but the updated state could not be read.' } });
  assert.equal(editor.editCalls, 1);
});

test('apply registers all three routes with buffered request bodies and cleans them up', () => {
  const { editor } = fakeEditor();
  const connection = fakeConnection();
  const ctx = fakeContext(editor, connection);
  apply(ctx);
  assert.deepEqual(connection.registrations.map(route => [route.path, route.methods, route.requestBody]), [
    ['/api/dsh-config-workbench/state', ['GET'], 'buffered'],
    ['/api/dsh-config-workbench/update', ['POST'], 'buffered'],
    ['/api/dsh-config-workbench/experimental/update', ['POST'], 'buffered'],
  ]);
  assert.equal(ctx.cleanups.length, 1);
  for (const route of connection.registrations) assert.equal(typeof route.fetch, 'function');
  for (const cleanup of ctx.cleanups) cleanup();
  assert.ok(connection.registrations.every(route => route.disposed));
});

test('apply warns and stays inert when the host connection is unavailable', () => {
  const ctx = fakeContext(undefined, undefined);
  assert.doesNotThrow(() => apply(ctx));
  assert.equal(ctx.loggerRecords.length, 1);
  assert.equal(ctx.loggerRecords[0].level, 'warn');
});

test('route registration rolls back earlier routes if a later registration fails', () => {
  const { editor } = fakeEditor();
  const ctx = fakeContext(editor, undefined);
  const disposed = [];
  const partial = {
    fetch: {
      register(definition) {
        partial.count = (partial.count || 0) + 1;
        if (partial.count === 2) throw new Error('duplicate route');
        return () => disposed.push(definition.path);
      },
    },
  };
  assert.throws(() => installRoutes(ctx, partial), /duplicate route/);
  assert.deepEqual(disposed, ['/api/dsh-config-workbench/state']);
});

test('GET /state returns only the versioned sanitized groups', async () => {
  const { editor } = fakeEditor({ 'agent-team': { defaultEnabled: false, maxTasks: 77, apiKey: 'hidden' } });
  const routes = registeredRoutes(fakeContext(editor, fakeConnection()));
  assert.deepEqual(routes.map(route => route.path), [
    '/api/dsh-config-workbench/state',
    '/api/dsh-config-workbench/update',
    '/api/dsh-config-workbench/experimental/update',
  ]);
  const response = await request(routes[0], { headers: { accept: 'application/json' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const payload = await body(response);
  assert.equal(payload.ok, true);
  assert.equal(payload.value.schemaVersion, 2);
  assert.deepEqual(payload.value.known.values, { defaultEnabled: false, maxTasks: 77 });
  assert.equal(payload.value.experimental.items.length, 3);
  for (const hidden of ['hidden', 'private-endpoint', 'PRIVATE_SEARCH_KEY_REFERENCE', 'searchBaseUrl']) {
    assert.equal(JSON.stringify(payload).includes(hidden), false, hidden);
  }
});

test('POST /update validates, saves, and returns the reread state and advanced groups', async () => {
  const { editor } = fakeEditor();
  const ctx = fakeContext(editor, fakeConnection());
  const [, updateRoute] = registeredRoutes(ctx);
  const response = await request(updateRoute, jsonPost(JSON.stringify({ values: { defaultEnabled: true, maxTasks: 42 } })));
  assert.equal(response.status, 200);
  const payload = await body(response);
  assert.equal(payload.ok, true);
  assert.equal(payload.value.state.schemaVersion, 2);
  assert.deepEqual(payload.value.state.known.values, { defaultEnabled: true, maxTasks: 42 });
  assert.equal(payload.value.state.experimental.items.length, 3);
  assert.equal(editor.editCalls, 1);
  assert.equal(ctx.loggerRecords.at(-1).level, 'info');
});

test('known and advanced POST routes reject cross-origin and non-JSON requests before editing', async () => {
  const { editor } = fakeEditor();
  const ctx = fakeContext(editor, fakeConnection());
  const [, updateRoute, experimentalRoute] = registeredRoutes(ctx);
  const knownBody = JSON.stringify({ values: { defaultEnabled: true } });
  const advancedBody = JSON.stringify({ key: 'web-search', values: { count: 20, sendOriginalQuestion: true } });
  const cases = [
    [{ origin: 'https://evil.example', 'content-type': 'application/json' }, 403, 'forbidden_origin'],
    [{ origin: 'http://127.0.0.1:5757', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' }, 403, 'forbidden_origin'],
    [{ origin: 'null', 'content-type': 'application/json' }, 403, 'forbidden_origin'],
    [{ origin: 'file://', 'content-type': 'application/json' }, 403, 'forbidden_origin'],
    [{ origin: 'http://127.0.0.1:5757', 'content-type': 'text/plain' }, 415, 'invalid_content_type'],
    [{ origin: 'http://127.0.0.1:5757' }, 415, 'invalid_content_type'],
  ];
  for (const route of [updateRoute, experimentalRoute]) {
    for (const [headers, status, code] of cases) {
      const response = await request(route, { method: 'POST', headers, body: route === updateRoute ? knownBody : advancedBody });
      assert.equal(response.status, status, JSON.stringify(headers));
      const payload = await body(response);
      assert.equal(payload.ok, false);
      assert.equal(payload.error.code, code);
    }
  }
  assert.equal(editor.editCalls, 0);
});

test('known and advanced POST routes reject malformed JSON, invalid payloads, and oversized bodies', async () => {
  const { editor } = fakeEditor();
  const [, updateRoute, experimentalRoute] = registeredRoutes(fakeContext(editor, fakeConnection()));
  for (const payload of ['', '{bad', '[]', '"text"', JSON.stringify({ values: { maxTasks: 0 } }), JSON.stringify({ values: { maxTasks: 5 }, extra: true })]) {
    const response = await request(updateRoute, jsonPost(payload));
    assert.equal(response.status, 400);
    assert.equal((await body(response)).error.code, 'invalid_input');
  }
  for (const payload of [
    '', '{bad', '[]', '{}', JSON.stringify({ key: 'unknown', values: { count: 10 } }),
    JSON.stringify({ key: 'history-search', values: { openAt: 'later' } }),
    JSON.stringify({ key: 'node-runtime', values: { executionMode: 'vm-script', scriptPersistence: true } }),
    JSON.stringify({ key: 'web-search', values: { count: 51 } }),
    JSON.stringify({ key: 'web-search', values: { count: 10, sendOriginalQuestion: 'no' } }),
    JSON.stringify({ key: 'web-search', values: { count: 10 }, extra: true }),
  ]) {
    const response = await request(experimentalRoute, jsonPost(payload));
    assert.equal(response.status, 400, payload);
    assert.equal((await body(response)).error.code, 'invalid_input', payload);
  }
  const huge = JSON.stringify({ key: 'web-search', values: { count: 10 }, padding: 'x'.repeat(17000) });
  for (const [route, payload] of [[updateRoute, JSON.stringify({ values: { defaultEnabled: true }, padding: 'x'.repeat(17000) })], [experimentalRoute, huge]]) {
    const response = await request(route, jsonPost(payload));
    assert.equal(response.status, 400);
    assert.equal((await body(response)).error.code, 'invalid_input');
  }
  assert.equal(editor.editCalls, 0);
});

test('POST /update reports native rejection without throwing or logging success', async () => {
  const { editor } = fakeEditor({}, { reject: 'native validation refused update' });
  const ctx = fakeContext(editor, fakeConnection());
  const [, updateRoute] = registeredRoutes(ctx);
  const response = await request(updateRoute, jsonPost(JSON.stringify({ values: { defaultEnabled: true } })));
  assert.equal(response.status, 200);
  assert.deepEqual(await body(response), { ok: false, error: { code: 'apply_failed', message: 'native validation refused update' } });
  assert.equal(ctx.loggerRecords.some(record => record.level === 'info'), false);
  assert.equal(ctx.loggerRecords.at(-1).level, 'warn');
});

test('POST /experimental/update returns only the saved card and reread state, and failed native edits are not logged as applied', async () => {
  const { editor, rows } = fakeEditor();
  const ctx = fakeContext(editor, fakeConnection());
  const [, , experimentalRoute] = registeredRoutes(ctx);
  const response = await request(experimentalRoute, jsonPost(JSON.stringify({ key: 'node-runtime', values: { executionMode: 'vm-script' } })));
  assert.equal(response.status, 200);
  const payload = await body(response);
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.value.item, { key: 'node-runtime', available: true, target: TARGETS['node-runtime'], values: { executionMode: 'vm-script' } });
  assert.equal(payload.value.state.schemaVersion, 2);
  assert.deepEqual(payload.value.state.experimental.items[1], payload.value.item);
  assert.equal(rawConfig(rows, 'ptc-runtime').scriptPersistence, false);
  assert.equal(rawConfig(rows, 'ptc-runtime').replScoped, false);
  assert.equal(ctx.loggerRecords.at(-1).level, 'info');
  assert.doesNotMatch(ctx.loggerRecords.at(-1).message, /scriptPersistence|123456/);

  const rejectedEditor = fakeEditor({}, { reject: 'native runtime refused vm script' });
  const rejectedContext = fakeContext(rejectedEditor.editor, fakeConnection());
  const [, , rejectedRoute] = registeredRoutes(rejectedContext);
  const rejected = await request(rejectedRoute, jsonPost(JSON.stringify({ key: 'node-runtime', values: { executionMode: 'vm-script' } })));
  assert.equal(rejected.status, 200);
  assert.deepEqual(await body(rejected), { ok: false, error: { code: 'apply_failed', message: 'native runtime refused vm script' } });
  assert.equal(rejectedContext.loggerRecords.some(record => record.level === 'info'), false);
  assert.equal(rejectedContext.loggerRecords.at(-1).level, 'warn');
});

test('same-origin POST requests without Origin but with same-origin site metadata are accepted on both save routes', async () => {
  const { editor, rows } = fakeEditor();
  const [, updateRoute, experimentalRoute] = registeredRoutes(fakeContext(editor, fakeConnection()));
  for (const [route, payload] of [[updateRoute, { values: { maxTasks: 9 } }], [experimentalRoute, { key: 'web-search', values: { count: 18 } }]]) {
    const response = await request(route, { method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    assert.equal(response.status, 200);
    assert.equal((await body(response)).ok, true);
  }
  assert.equal(editor.editCalls, 2);
  assert.equal(rawConfig(rows, 'agent-team').maxTasks, 9);
  assert.equal(rawConfig(rows, 'web-deepseek-api').count, 18);
});

test('team default sync fills only reusable blank roots without a saved choice', async () => {
  const runtime = fakeTeamRuntime(true, [
    ['unselected', { state: { enabled: undefined, tasks: [] } }],
    ['broken', { state: { enabled: undefined, tasks: [] }, fail: true }],
    ['another-unselected', { state: { tasks: [] } }],
    ['explicit-off', { state: { enabled: false, tasks: [] } }],
    ['already-on', { state: { enabled: true, tasks: [] } }],
    ['has-task', { state: { enabled: undefined, tasks: [{ id: 't1' }] } }],
    ['started', { boundary: { openTurnStartSeq: 4, lastTurn: 1 } }],
    ['between-turns', { boundary: { openTurnStartSeq: null, lastTurn: 2 } }],
    ['helper', { origin: 'subagent' }],
  ]);
  const guard = createTeamDefaultGuard(runtime.ctx);
  const report = await guard.syncLive();
  assert.deepEqual(report, { applied: 2, failed: 1, unavailable: false });
  assert.deepEqual(runtime.calls.map(call => [call.id, call.enabled]), [['unselected', true], ['broken', true], ['another-unselected', true]]);
  assert.equal(runtime.states.get(runtime.registry.list()[0].session).enabled, true);
  assert.equal(runtime.states.get(runtime.registry.list()[2].session).enabled, true);
  assert.equal(runtime.states.get(runtime.registry.list()[1].session).enabled, undefined);
  assert.equal(runtime.states.get(runtime.registry.list()[3].session).enabled, false);
  assert.equal(runtime.states.get(runtime.registry.list()[5].session).enabled, undefined);
  assert.equal(runtime.states.get(runtime.registry.list()[6].session).enabled, undefined);
  assert.equal(runtime.states.get(runtime.registry.list()[8].session).enabled, undefined);
  assert.equal(runtime.ctx.loggerRecords.filter(record => record.level === 'warn').length, 1);
  assert.match(runtime.ctx.loggerRecords.find(record => record.level === 'info').message, /2 个/);
});

test('team default sync never enables when the default is off and makes no writes without native services', async () => {
  const runtime = fakeTeamRuntime(false, [
    ['unselected', { state: { enabled: undefined, tasks: [] } }],
    ['already-on', { state: { enabled: true, tasks: [] } }],
  ]);
  const guard = createTeamDefaultGuard(runtime.ctx);
  assert.deepEqual(await guard.syncLive(), { applied: 0, failed: 0, unavailable: false });
  assert.deepEqual(runtime.calls, []);
  assert.equal(runtime.states.get(runtime.registry.list()[0].session).enabled, undefined);
  assert.equal(runtime.states.get(runtime.registry.list()[1].session).enabled, true);

  const noTeams = fakeContext(fakeEditor().editor, undefined);
  assert.deepEqual(await createTeamDefaultGuard(noTeams).syncLive(true), { applied: 0, failed: 0, unavailable: true });
});

test('restored blank roots receive the team default during creation without overriding explicit choices', async () => {
  const runtime = fakeTeamRuntime(true, [
    ['restored-blank', { state: { enabled: undefined, tasks: [] } }],
    ['restored-explicit-off', { state: { enabled: false, tasks: [] } }],
    ['restored-explicit-on', { state: { enabled: true, tasks: [] } }],
    ['restored-nonblank', { boundary: { openTurnStartSeq: 8, lastTurn: 2 } }],
    ['restored-helper', { origin: 'subagent' }],
  ]);
  const guard = createTeamDefaultGuard(runtime.ctx);
  const [blank, explicitOff, explicitOn, nonblank, helper] = runtime.registry.list();
  const signal = new AbortController().signal;
  for (const agent of [explicitOff, explicitOn, nonblank, helper]) await guard.onCreated({ agent, source: 'resume', signal });
  assert.deepEqual(runtime.calls, []);
  await guard.onCreated({ agent: blank, source: 'resume', signal });
  assert.deepEqual(runtime.calls, [{ id: 'restored-blank', enabled: true, signal }]);
  assert.equal(runtime.states.get(blank.session).enabled, true);

  await guard.onCreated({ agent: explicitOff, source: 'startup' });
  await guard.onCreated({ agent: blank, source: 'clear' });
  await guard.onCreated({ agent: blank, source: 'compact' });
  assert.equal(runtime.calls.length, 1);
});

test('restored blank roots stay untouched with the default off, and native write failures are logged not thrown', async () => {
  const off = fakeTeamRuntime(false, [['blank', { state: { enabled: undefined, tasks: [] } }]]);
  const offGuard = createTeamDefaultGuard(off.ctx);
  await offGuard.onCreated({ agent: off.registry.list()[0], source: 'resume' });
  await offGuard.onCreated({ agent: off.registry.list()[0], source: 'startup' });
  assert.deepEqual(off.calls, []);
  assert.equal(off.states.get(off.registry.list()[0].session).enabled, undefined);

  const failing = fakeTeamRuntime(true, [['blank', { state: { enabled: undefined, tasks: [] }, fail: true }]]);
  const failGuard = createTeamDefaultGuard(failing.ctx);
  await assert.doesNotReject(() => failGuard.onCreated({ agent: failing.registry.list()[0], source: 'resume' }));
  assert.equal(failing.calls.length, 1);
  assert.equal(failing.states.get(failing.registry.list()[0].session).enabled, undefined);
  assert.equal(failing.ctx.loggerRecords.at(-1).level, 'warn');
  assert.match(failing.ctx.loggerRecords.at(-1).message, /native write refused for blank/);
});

test('saving the native default on synchronizes live blank roots through the update route', async () => {
  const runtime = fakeTeamRuntime(false, [
    ['live-blank', { state: { enabled: undefined, tasks: [] } }],
    ['explicit-off', { state: { enabled: false, tasks: [] } }],
    ['already-used', { boundary: { openTurnStartSeq: 1, lastTurn: 1 } }],
  ]);
  const [, updateRoute] = registeredRoutes(runtime.ctx);
  const response = await request(updateRoute, jsonPost(JSON.stringify({ values: { defaultEnabled: true, maxTasks: 42 } })));
  assert.equal(response.status, 200);
  const payload = await body(response);
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.value.state.known.values, { defaultEnabled: true, maxTasks: 42 });
  assert.deepEqual(runtime.calls.map(call => [call.id, call.enabled]), [['live-blank', true]]);
  assert.equal(runtime.states.get(runtime.registry.list()[0].session).enabled, true);
  assert.equal(runtime.states.get(runtime.registry.list()[1].session).enabled, false);
  assert.equal(runtime.states.get(runtime.registry.list()[2].session).enabled, undefined);
  assert.match(runtime.ctx.loggerRecords.at(-1).message, /1 个可复用/);
});

test('apply subscribes to restored agents and synchronizes existing live blanks at activation', async () => {
  const runtime = fakeTeamRuntime(true, [['live-blank', { state: { enabled: undefined, tasks: [] } }]]);
  apply(runtime.ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(runtime.calls.map(call => [call.id, call.enabled]), [['live-blank', true]]);
  assert.equal(typeof runtime.ctx.listeners.get('agent/created'), 'function');
  const restored = runtime.addAgent('restored-later', { state: { enabled: undefined, tasks: [] } });
  await runtime.ctx.listeners.get('agent/created')({ agent: restored, source: 'resume' });
  assert.deepEqual(runtime.calls.map(call => [call.id, call.enabled]), [['live-blank', true], ['restored-later', true]]);
});
