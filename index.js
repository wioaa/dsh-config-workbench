export const name = 'dsh-config-workbench';
export const inject = ['connection'];

const ROUTE_PREFIX = '/api/dsh-config-workbench';
const MAX_BODY_BYTES = 16 * 1024;
const NATIVE_MAX_TASKS = 256;

const KNOWN_SPEC = {
  key: 'known',
  entryId: 'agent-team',
  plugin: '@deepseek-ai/dsh-agent-team',
  fields: {
    defaultEnabled: { type: 'boolean', fallback: false },
    maxTasks: { type: 'integer', min: 1, fallback: NATIVE_MAX_TASKS },
  },
};

const EXPERIMENTAL_SPECS = [
  {
    key: 'history-search',
    entryId: 'session-query-sqlite',
    plugin: '@deepseek-ai/dsh-session-query-sqlite',
    fields: {
      openAt: { type: 'enum', values: ['startup', 'first-search', 'never'], fallback: 'startup' },
    },
  },
  {
    key: 'node-runtime',
    entryId: 'ptc-runtime',
    plugin: '@deepseek-ai/dsh-ptc-runtime-node',
    fields: {
      executionMode: {
        type: 'enum',
        values: ['persistent-in-memory', 'vm-script', 'per-call'],
        fallback: 'persistent-in-memory',
      },
    },
  },
  {
    key: 'web-search',
    entryId: 'web-deepseek-api',
    plugin: '@deepseek-ai/dsh-web-deepseek-api',
    fields: {
      count: { type: 'integer', min: 1, max: 50, fallback: 10 },
      sendOriginalQuestion: { type: 'boolean', fallback: true },
    },
  },
];

const EXPERIMENTAL_BY_KEY = new Map(EXPERIMENTAL_SPECS.map(spec => [spec.key, spec]));

function serviceOf(ctx, serviceName) {
  try {
    if (typeof ctx?.get === 'function') {
      const service = ctx.get(serviceName, false);
      if (service !== undefined) return service;
    }
  } catch {}
  try {
    return ctx?.[serviceName];
  } catch {
    return undefined;
  }
}

function log(ctx, level, message) {
  try {
    const logger = typeof ctx?.logger === 'function' ? ctx.logger('config-workbench') : undefined;
    if (logger && typeof logger[level] === 'function') {
      logger[level](message);
      return;
    }
  } catch {}
  if (level === 'warn' || level === 'error') console.warn(`[config-workbench] ${message}`);
}

function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readEntries(editor) {
  if (!editor || typeof editor.entries !== 'function') return null;
  const entries = editor.entries();
  if (!entries || typeof entries[Symbol.iterator] !== 'function') return null;
  const byId = new Map();
  for (const entry of entries) {
    const id = entry?.options?.id;
    if (typeof id === 'string' && !byId.has(id)) byId.set(id, entry);
  }
  return byId;
}

function readField(definition, value) {
  if (definition.type === 'boolean') return typeof value === 'boolean' ? value : definition.fallback;
  if (definition.type === 'enum') return definition.values.includes(value) ? value : definition.fallback;
  if (Number.isSafeInteger(value) && value >= definition.min && value <= (definition.max ?? Number.MAX_SAFE_INTEGER)) {
    return value;
  }
  return definition.fallback;
}

function readValues(spec, config) {
  const source = isPlainRecord(config) ? config : {};
  const values = {};
  for (const [key, definition] of Object.entries(spec.fields)) {
    values[key] = readField(definition, source[key]);
  }
  return values;
}

function targetOf(spec) {
  return { id: spec.entryId, plugin: spec.plugin };
}

function unavailableGroup(spec, reason) {
  return { available: false, reason, values: null };
}

function readSpec(editor, byId, spec) {
  if (!editor || typeof editor.edit !== 'function' || byId === null) return unavailableGroup(spec, 'target_unavailable');
  const entry = byId.get(spec.entryId);
  if (entry === undefined) return unavailableGroup(spec, 'target_missing');
  return { available: true, target: targetOf(spec), values: readValues(spec, entry.options?.config) };
}

function experimentalItems(editor, byId) {
  return EXPERIMENTAL_SPECS.map(spec => {
    const result = readSpec(editor, byId, spec);
    return { key: spec.key, ...result };
  });
}

export function publicState(editor) {
  let byId;
  try {
    byId = readEntries(editor);
  } catch {
    return {
      schemaVersion: 2,
      known: unavailableGroup(KNOWN_SPEC, 'read_failed'),
      experimental: { items: EXPERIMENTAL_SPECS.map(spec => ({ key: spec.key, ...unavailableGroup(spec, 'read_failed') })) },
    };
  }
  try {
    return {
      schemaVersion: 2,
      known: readSpec(editor, byId, KNOWN_SPEC),
      experimental: { items: experimentalItems(editor, byId) },
    };
  } catch {
    return {
      schemaVersion: 2,
      known: unavailableGroup(KNOWN_SPEC, 'read_failed'),
      experimental: { items: EXPERIMENTAL_SPECS.map(spec => ({ key: spec.key, ...unavailableGroup(spec, 'read_failed') })) },
    };
  }
}

function validateFields(spec, values) {
  if (!isPlainRecord(values)) return { ok: false, message: 'Expected a values object.' };
  const keys = Object.keys(values);
  if (keys.length === 0) return { ok: false, message: 'No settings were provided.' };
  for (const key of keys) {
    if (!Object.hasOwn(spec.fields, key)) return { ok: false, message: `Setting "${key}" is not editable here.` };
  }
  const changes = {};
  for (const key of keys) {
    const definition = spec.fields[key];
    const value = values[key];
    if (definition.type === 'boolean') {
      if (typeof value !== 'boolean') return { ok: false, message: `${key} must be a boolean.` };
    } else if (definition.type === 'enum') {
      if (!definition.values.includes(value)) {
        return { ok: false, message: `${key} must be one of: ${definition.values.join(', ')}.` };
      }
    } else if (definition.type === 'integer') {
      if (!Number.isSafeInteger(value) || value < definition.min || value > (definition.max ?? Number.MAX_SAFE_INTEGER)) {
        const upper = definition.max === undefined ? '' : ` and at most ${definition.max}`;
        return { ok: false, message: `${key} must be a whole number of at least ${definition.min}${upper}.` };
      }
    }
    changes[key] = value;
  }
  return { ok: true, changes };
}

export function validateUpdate(input) {
  if (!isPlainRecord(input) || !isPlainRecord(input.values)) {
    return { ok: false, message: 'Expected a JSON object with a values object.' };
  }
  if (Object.keys(input).some(key => key !== 'values')) {
    return { ok: false, message: 'Unexpected request fields.' };
  }
  return validateFields(KNOWN_SPEC, input.values);
}

export function validateExperimentalUpdate(input) {
  if (!isPlainRecord(input) || !isPlainRecord(input.values)) {
    return { ok: false, message: 'Expected a JSON object with a key and a values object.' };
  }
  if (Object.keys(input).some(key => key !== 'key' && key !== 'values')) {
    return { ok: false, message: 'Unexpected request fields.' };
  }
  if (typeof input.key !== 'string' || !EXPERIMENTAL_BY_KEY.has(input.key)) {
    return { ok: false, message: 'Unknown experimental setting.' };
  }
  const checked = validateFields(EXPERIMENTAL_BY_KEY.get(input.key), input.values);
  return checked.ok ? { ...checked, key: input.key } : checked;
}

function failure(code, message) {
  return { ok: false, error: { code, message } };
}

function errorDetail(error) {
  return (error instanceof Error ? error.message : String(error)).trim().slice(0, 600);
}

function mergeConfig(spec, current, changes) {
  const next = { ...(isPlainRecord(current) ? current : {}), ...changes };
  if (spec.key === 'node-runtime') {
    const mode = next.executionMode;
    next.scriptPersistence = false;
    next.replScoped = mode === 'persistent-in-memory';
    if (mode === 'per-call') next.disableNodeApi = false;
  }
  return next;
}

async function writeSpec(editor, spec, changes) {
  try {
    const before = readEntries(editor);
    if (before === null) return failure('editor_unavailable', 'The native configuration editor is not available.');
    const entry = before.get(spec.entryId);
    if (entry === undefined) return failure('target_missing', `The native ${spec.entryId} configuration row is not available.`);
    await editor.edit(entry, current => mergeConfig(spec, current, changes));
  } catch (error) {
    return failure('apply_failed', errorDetail(error));
  }
  return { ok: true };
}

export async function saveSettings(editor, input) {
  if (!editor || typeof editor.edit !== 'function' || typeof editor.entries !== 'function') {
    return failure('editor_unavailable', 'The native configuration editor is not available.');
  }
  const checked = validateUpdate(input);
  if (!checked.ok) return failure('invalid_input', checked.message);
  const written = await writeSpec(editor, KNOWN_SPEC, checked.changes);
  if (!written.ok) return written;
  let state;
  try {
    state = publicState(editor);
  } catch {
    return failure('read_failed', 'The change was applied, but the updated state could not be read.');
  }
  if (!state.known.available) return failure('read_failed', 'The change was applied, but the updated state could not be read.');
  return { ok: true, state };
}

export async function saveExperimentalSettings(editor, input) {
  if (!editor || typeof editor.edit !== 'function' || typeof editor.entries !== 'function') {
    return failure('editor_unavailable', 'The native configuration editor is not available.');
  }
  const checked = validateExperimentalUpdate(input);
  if (!checked.ok) return failure('invalid_input', checked.message);
  const spec = EXPERIMENTAL_BY_KEY.get(checked.key);
  const written = await writeSpec(editor, spec, checked.changes);
  if (!written.ok) return written;
  let state;
  try {
    state = publicState(editor);
  } catch {
    return failure('read_failed', 'The change was applied, but the updated state could not be read.');
  }
  const item = state.experimental.items.find(candidate => candidate.key === checked.key);
  if (!item?.available) return failure('read_failed', 'The change was applied, but the updated state could not be read.');
  return { ok: true, state, item };
}

function teamDefaultDesired(ctx) {
  try {
    const state = publicState(serviceOf(ctx, 'configEditor'));
    return state.known.available ? state.known.values.defaultEnabled : null;
  } catch {
    return null;
  }
}

export function createTeamDefaultGuard(ctx) {
  function services() {
    const teams = serviceOf(ctx, 'agentTeams');
    const agents = serviceOf(ctx, 'agents');
    if (!teams || typeof teams.setEnabled !== 'function' || typeof teams.projection?.stateOf !== 'function') return null;
    if (!agents || typeof agents.turnBoundaryOf !== 'function' || typeof agents.list !== 'function') return null;
    return { teams, agents };
  }

  function isReusableBlank(available, agent) {
    if (!agent?.session || agent.session.header?.origin === 'subagent') return false;
    try {
      const boundary = available.agents.turnBoundaryOf(agent.session);
      return boundary?.openTurnStartSeq === null && boundary.lastTurn === 0;
    } catch {
      return false;
    }
  }

  function readMode(teams, agent) {
    try {
      const state = teams.projection.stateOf(agent.session);
      return state && typeof state === 'object' ? state : null;
    } catch {
      return null;
    }
  }

  function hasTasks(state) {
    const tasks = state.tasks;
    if (Array.isArray(tasks)) return tasks.length > 0;
    return typeof tasks?.size === 'number' && tasks.size > 0;
  }

  async function onCreated(event) {
    const agent = event?.agent;
    if (event?.source !== 'startup' && event?.source !== 'resume') return;
    if (teamDefaultDesired(ctx) !== true) return;
    const available = services();
    if (available === null || !isReusableBlank(available, agent)) return;
    const state = readMode(available.teams, agent);
    if (state === null || state.enabled !== undefined || hasTasks(state)) return;
    try {
      await available.teams.setEnabled(agent, true, event.signal);
    } catch (error) {
      log(ctx, 'warn', `未能为空白对话同步智能体团队默认值：${errorDetail(error)}`);
    }
  }

  async function syncLive(desired = teamDefaultDesired(ctx)) {
    const report = { applied: 0, failed: 0, unavailable: false };
    if (typeof desired !== 'boolean') {
      report.unavailable = true;
      return report;
    }
    const available = services();
    if (available === null) {
      report.unavailable = true;
      return report;
    }
    if (!desired) return report;
    let live;
    try {
      live = Array.from(available.agents.list());
    } catch (error) {
      report.failed += 1;
      log(ctx, 'warn', `未能读取当前对话来同步智能体团队默认值：${errorDetail(error)}`);
      return report;
    }
    for (const agent of live) {
      if (!isReusableBlank(available, agent)) continue;
      const state = readMode(available.teams, agent);
      if (state === null || state.enabled !== undefined || hasTasks(state)) continue;
      try {
        await available.teams.setEnabled(agent, true);
        report.applied += 1;
      } catch (error) {
        report.failed += 1;
        log(ctx, 'warn', `未能为可复用的空白对话同步智能体团队模式：${errorDetail(error)}`);
      }
    }
    if (report.applied > 0) log(ctx, 'info', `已为 ${report.applied} 个可复用的空白对话同步智能体团队模式。`);
    return report;
  }

  return { onCreated, syncLive };
}

const TEAM_GUARDS = new WeakMap();

function teamGuardFor(ctx) {
  let guard = TEAM_GUARDS.get(ctx);
  if (guard === undefined) {
    guard = createTeamDefaultGuard(ctx);
    TEAM_GUARDS.set(ctx, guard);
  }
  return guard;
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function ok(value) {
  return json({ ok: true, value });
}

function fail(code, message, status = 200) {
  return json({ ok: false, error: { code, message } }, status);
}

function sameOrigin(request) {
  let requestUrl;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return false;
  }
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  if (origin === 'null' || origin.length === 0) return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;
    const host = request.headers.get('host') || requestUrl.host;
    return originUrl.host === host || originUrl.host === requestUrl.host;
  } catch {
    return false;
  }
}

function isJsonRequest(request) {
  const contentType = request.headers.get('content-type') || '';
  return contentType.split(';', 1)[0].trim().toLowerCase() === 'application/json';
}

async function readJson(request) {
  const text = await request.text();
  if (text.length === 0) return { ok: false, message: 'Request body is empty.' };
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return { ok: false, message: 'Request body is too large.' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, message: 'Request body is not valid JSON.' };
  }
}

export function createRoutes(ctx) {
  const teamGuard = teamGuardFor(ctx);
  async function updateRoute(request, mode) {
    let body;
    try {
      body = await readJson(request);
    } catch {
      return fail('invalid_input', 'The request body could not be read.', 400);
    }
    if (!body.ok) return fail('invalid_input', body.message, 400);
    const result = mode === 'known'
      ? await saveSettings(serviceOf(ctx, 'configEditor'), body.value)
      : await saveExperimentalSettings(serviceOf(ctx, 'configEditor'), body.value);
    if (result.ok) {
      log(ctx, 'info', mode === 'known'
        ? '已保存原生智能体团队配置，新的根对话将使用新默认值。'
        : '已保存一项实验性原生配置，原生插件将按所选模式重新加载。');
      if (mode === 'known') await teamGuard.syncLive(result.state.known.values.defaultEnabled);
      return ok(mode === 'known' ? { state: result.state } : { item: result.item, state: result.state });
    }
    log(ctx, 'warn', `未能保存原生配置（${result.error.code}）：${result.error.message}`);
    const status = result.error.code === 'invalid_input' ? 400 : 200;
    return fail(result.error.code, result.error.message, status);
  }

  return [
    {
      path: `${ROUTE_PREFIX}/state`,
      method: 'GET',
      handle: async () => ok(publicState(serviceOf(ctx, 'configEditor'))),
    },
    {
      path: `${ROUTE_PREFIX}/update`,
      method: 'POST',
      handle: request => updateRoute(request, 'known'),
    },
    {
      path: `${ROUTE_PREFIX}/experimental/update`,
      method: 'POST',
      handle: request => updateRoute(request, 'experimental'),
    },
  ];
}

export function installRoutes(ctx, connection, routes = createRoutes(ctx)) {
  if (!connection || typeof connection.fetch?.register !== 'function') {
    throw new TypeError('connection.fetch.register is unavailable');
  }
  const disposers = [];
  try {
    for (const route of routes) {
      const dispose = connection.fetch.register({
        path: route.path,
        methods: [route.method],
        requestBody: 'buffered',
        fetch: async request => {
          if (!sameOrigin(request)) return fail('forbidden_origin', 'Cross-origin requests are not allowed.', 403);
          if (route.method === 'POST' && !isJsonRequest(request)) {
            return fail('invalid_content_type', 'Content-Type must be application/json.', 415);
          }
          try {
            return await route.handle(request);
          } catch (error) {
            log(ctx, 'warn', `配置工坊路由失败：${errorDetail(error)}`);
            return fail('internal_error', 'The configuration request could not be completed.', 500);
          }
        },
      });
      if (typeof dispose === 'function') disposers.push(dispose);
    }
  } catch (error) {
    for (const dispose of disposers) {
      try { void dispose(); } catch {}
    }
    throw error;
  }
  return () => {
    for (const dispose of disposers.splice(0)) {
      try { void dispose(); } catch {}
    }
  };
}

export function apply(ctx) {
  const teamGuard = teamGuardFor(ctx);
  if (typeof ctx.on === 'function') {
    ctx.on('agent/created', event => teamGuard.onCreated(event));
  }
  void teamGuard.syncLive().catch(error => log(ctx, 'warn', `智能体团队默认值同步失败：${errorDetail(error)}`));
  const connection = serviceOf(ctx, 'connection') ?? ctx.connection;
  if (!connection || typeof connection.fetch?.register !== 'function') {
    log(ctx, 'warn', '宿主未提供 connection.fetch.register，配置工坊的设置页无法连接。');
    return;
  }
  ctx.effect(() => installRoutes(ctx, connection), 'config-workbench.routes');
}
