// One turn with any Agent Client Protocol agent (Gemini, Antigravity, Copilot, Cursor, OpenCode, Qwen, or
// one the user added): a private stdio process per message, resuming the chat's session when the agent can.
// Its updates come out in the same shape as Codex's events (agent.delta, item.started/completed, todo_list,
// turn.completed), so the chat shows every engine the same way. Spec: agentclientprotocol.com/protocol.
//
// The chat's choices reach the agent through what it offers in session/new: its modes (Ask first, Accept
// edits, Plan only, Don't ask) and its config options (model, thought level), applied before the prompt.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const READ_KINDS = new Set(['read', 'search', 'think', 'fetch']);
const WRITE_KINDS = new Set(['edit', 'delete', 'move', 'execute']);

// Our MCP servers ({ name: { command, args, env } | { url, headers } }) as ACP's list.
export function acpMcpServers(servers = {}) {
  const out = [];
  for (const [name, s] of Object.entries(servers)) {
    if (!s) continue;
    if (s.url) out.push({ type: 'http', name, url: s.url, headers: Object.entries(s.headers || {}).map(([n, v]) => ({ name: n, value: String(v) })) });
    else if (s.command) out.push({ name, command: s.command, args: s.args || [], env: Object.entries(s.env || {}).map(([n, v]) => ({ name: n, value: String(v) })) });
  }
  return out;
}

// The text in an ACP tool call's content list (terminal output, diffs' paths, plain text).
const contentText = list => (Array.isArray(list) ? list : []).map(c => c?.content?.text || c?.text || (c?.type === 'diff' ? `diff ${c.path}` : '')).filter(Boolean).join('\n');

// A permission request's options, matched to the choices the approval card offers.
export function permissionChoices(options = []) {
  const by = kind => options.find(o => o.kind === kind)?.optionId;
  const map = { accept: by('allow_once'), acceptForSession: by('allow_always'), decline: by('reject_once') || by('reject_always') };
  return Object.fromEntries(Object.entries(map).filter(([, v]) => v));
}

// What a session offers, from session/new (or session/load): its models, thought levels and modes, each
// with how to set it. Config options are the spec's way; `models` is Gemini's older one (session/set_model).
const flat = options => (options || []).flatMap(o => Array.isArray(o.options) ? o.options : [o]);
export function sessionInfo(result = {}) {
  const configs = Array.isArray(result.configOptions) ? result.configOptions : [];
  const config = category => configs.find(c => c.category === category && c.type === 'select');
  const modelConfig = config('model'), effortConfig = config('thought_level'), modeConfig = config('mode');
  const list = (c, cur) => flat(c?.options).map(o => ({ id: String(o.value), name: String(o.name || o.value) }));
  const models = modelConfig ? list(modelConfig) : (result.models?.availableModels || []).map(m => ({ id: String(m.modelId), name: String(m.name || m.modelId) }));
  const modes = result.modes?.availableModes?.length ? result.modes.availableModes.map(m => ({ id: String(m.id), name: String(m.name || m.id) })) : list(modeConfig);
  return { models, efforts: list(effortConfig), modes,
    set: { model: modelConfig ? { configId: modelConfig.id } : models.length ? { method: 'session/set_model' } : null,
      effort: effortConfig ? { configId: effortConfig.id } : null,
      mode: result.modes?.availableModes?.length ? { method: 'session/set_mode' } : modeConfig ? { configId: modeConfig.id } : null } };
}

// The agent's own mode for the chat's permission mode, by its id or name.
const MODE_WORDS = { plan: /plan|read.?only|readonly/i, acceptEdits: /auto.?edit|accept.?edit/i, auto: /auto.?edit|accept.?edit/i,
  bypassPermissions: /yolo|bypass|full.?access|don.?t.?ask|never.?ask|auto.?approve|allow.?all/i, default: /^default$|^ask|normal|manual/i };
export function modeFor(modes = [], chatMode = '') {
  const re = MODE_WORDS[chatMode || 'default'];
  return re ? modes.find(m => re.test(m.id) || re.test(m.name)) || null : null;
}

function killTree(proc) {
  if (!proc?.pid || proc.exitCode != null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else try { proc.kill(); } catch { /* gone */ }
}

// The JSON-RPC connection to one agent process.
function connect({ command, args = [], env = {}, windowsVerbatimArguments, name, cwd, spawnProcess = spawn, onRequest, onUpdate, onEnd }) {
  const proc = spawnProcess(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...(windowsVerbatimArguments ? { windowsVerbatimArguments } : {}) });
  let nextId = 0, buffer = '', stderr = '', closed = false;
  const requests = new Map();
  const write = message => { if (!closed && !proc.stdin.destroyed) proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); };
  const end = error => {
    if (closed) return;
    closed = true;
    for (const { timer, reject } of requests.values()) { clearTimeout(timer); reject(new Error(error || 'Turn ended.')); }
    requests.clear();
    try { proc.stdin.end(); } catch { /* closed */ }
    const t = setTimeout(() => killTree(proc), 1500); t.unref?.();
    onEnd(error);
  };
  const request = (method, params, ms = 120000) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = ms ? setTimeout(() => { requests.delete(id); reject(new Error(`${name} didn't answer ${method} in time.`)); }, ms) : null;
    requests.set(id, { resolve, reject, timer });
    write({ id, method, params });
  });
  proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
      if (!line.startsWith('{')) continue; // some agents print banners on stdout
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.method && m.id != null) { void onRequest(m); continue; }
      if (m.id != null) {
        const w = requests.get(m.id); if (!w) continue;
        requests.delete(m.id); clearTimeout(w.timer);
        if (m.error) { const e = new Error(m.error.message || JSON.stringify(m.error)); e.code = m.error.code; w.reject(e); }
        else w.resolve(m.result || {});
      } else if (m.method === 'session/update') onUpdate(m.params?.update);
    }
  });
  proc.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
  proc.stdin.on('error', error => end(`${name} closed the connection: ${error.message}`));
  proc.on('error', error => end(`Could not start ${name}: ${error.message}`));
  proc.on('close', code => end(stderr.trim().split('\n').filter(Boolean).at(-1)?.slice(0, 400) || `${name} exited before finishing (${code}).`));
  return { proc, write, request, end, closed: () => closed };
}

const authNeeded = e => e?.code === -32000 || /auth|sign ?in|log ?in|credential|api key/i.test(e?.message || '');
const initParams = version => ({ protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: 'terminalos', title: 'TerminalOS', version } });
// The agent's sign-in: an API key we pass in its environment first, else its first method (usually a browser page)
const signInMethod = (methods, env) => (Object.keys(env).some(k => /API_KEY/.test(k)) && methods.find(m => /api.?key/i.test(m.id + m.name))) || methods[0];

// Starts an agent just to see what it offers (models, modes) and whether it's signed in; with login: true it
// signs in when it isn't (a browser page may open). No prompt is sent, so nothing is used up.
export function probeAcp({ login = false, cwd = os.tmpdir(), name = 'The agent', version = '1', ...launch }) {
  return new Promise(resolve => {
    let result = null;
    let c;
    try { c = connect({ ...launch, name, cwd, onRequest: m => c.write({ id: m.id, error: { code: -32601, message: 'Not supported while checking.' } }), onUpdate: () => {}, onEnd: error => resolve(result || { error: error || `${name} stopped.` }) }); }
    catch (error) { return resolve({ error: `Could not start ${name}: ${error.message}` }); }
    (async () => {
      const init = await c.request('initialize', initParams(version), 90000);
      const methods = init.authMethods || [];
      const open = () => c.request('session/new', { cwd, mcpServers: [] });
      let session;
      try { session = await open(); }
      catch (e) {
        if (!authNeeded(e)) throw e;
        if (!login || !methods.length) { result = { signedIn: false, methods: methods.map(m => m.name || m.id), agent: init.agentInfo || null }; return; }
        await c.request('authenticate', { methodId: signInMethod(methods, launch.env || {}).id }, 10 * 60 * 1000);
        session = await open();
      }
      result = { signedIn: true, info: sessionInfo(session), agent: init.agentInfo || null };
    })().catch(error => { result = { error: `${name}: ${error.message}` }; }).finally(() => c.end());
  });
}

export function runAcpTurn({ command, args = [], env = {}, windowsVerbatimArguments, name = 'The agent', cwd, session, prompt, images = [], mode, mcpServers = {},
  model = '', effort = '', denyAll = false, onSession = () => {}, onInfo = () => {}, onEvent = () => {}, onApproval = async () => 'decline', spawnProcess = spawn, version = '1' }) {
  let sessionId = null, loading = false, msg = 0, usage = null, context = null, stopTimer, settled = false, stopError = null;
  const pendingPermissions = new Map(), tools = new Map(), asked = new Set();
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const emit = event => { try { onEvent(event); } catch { /* the chat's problem */ } };
  let c;
  try { c = connect({ command, args, env, windowsVerbatimArguments, name, cwd, spawnProcess, onRequest: agentRequest, onUpdate: update, onEnd: error => finish(error) }); }
  catch (error) { return { proc: null, done: Promise.resolve({ error: `Could not start ${name}: ${error.message}` }), stop() {} }; }

  function finish(error = null) {
    if (settled) return;
    settled = true; clearTimeout(stopTimer);
    for (const ctl of pendingPermissions.values()) ctl.abort();
    pendingPermissions.clear();
    c.end(error);
    resolveDone({ error: stopError || error });
  }

  // The agent asking us something: permission for a tool call. We offer no file or terminal access of
  // our own, so the agent uses its own tools.
  async function agentRequest(message) {
    if (message.method !== 'session/request_permission') return c.write({ id: message.id, error: { code: -32601, message: `${message.method} is not supported by this client.` } });
    const p = message.params || {}, call = { ...tools.get(p.toolCall?.toolCallId), ...p.toolCall };
    if (call.toolCallId) asked.add(call.toolCallId);
    const choices = permissionChoices(p.options);
    const pick = choice => c.write({ id: message.id, result: { outcome: choices[choice] ? { outcome: 'selected', optionId: choices[choice] } : { outcome: 'cancelled' } } });
    if (denyAll) return pick('decline');
    if (mode === 'bypassPermissions') return pick(choices.accept ? 'accept' : 'acceptForSession');
    if (mode === 'plan') return pick(READ_KINDS.has(call.kind) ? 'accept' : 'decline');
    const controller = new AbortController(); pendingPermissions.set(message.id, controller);
    try {
      const command = call.rawInput?.command ? [].concat(call.rawInput.command).join(' ') : '';
      const decision = await onApproval({ method: 'acp/permission', title: call.title || 'Use a tool', kind: call.kind || 'other', ...(command ? { command } : {}),
        ...(call.locations?.length ? { paths: call.locations.map(l => l.path).slice(0, 10) } : {}),
        choices: [...Object.keys(choices), 'cancel'], signal: controller.signal });
      // a stopped turn answers "cancelled", as the spec asks
      pick(controller.signal.aborted ? 'cancel' : decision);
    } catch { pick(controller.signal.aborted ? 'cancel' : 'decline'); }
    finally { pendingPermissions.delete(message.id); }
  }

  function toolItem(call) {
    const status = call.status === 'failed' ? 'failed' : call.status === 'completed' ? 'completed' : 'in_progress';
    const command = call.rawInput?.command ? [].concat(call.rawInput.command).join(' ') : '';
    if (call.kind === 'execute' && command) return { id: call.toolCallId, type: 'command_execution', command, status, aggregatedOutput: status === 'failed' ? contentText(call.content).slice(-1200) : '' };
    if (['edit', 'delete', 'move'].includes(call.kind) && call.locations?.length) {
      return { id: call.toolCallId, type: 'file_change', status, changes: call.locations.map(l => ({ path: l.path, kind: call.kind === 'delete' ? 'delete' : 'update' })) };
    }
    return { id: call.toolCallId, type: 'acp_tool', title: call.title || call.kind || 'Tool', kind: call.kind, status };
  }

  // Plan only, enforced: a change the agent makes without asking ends the turn (its own mode may let it).
  function guard(call) {
    if (mode !== 'plan' && !denyAll) return;
    if (!WRITE_KINDS.has(call.kind) || asked.has(call.toolCallId) || !['in_progress', 'completed'].includes(call.status)) return;
    stopError = `${name} tried to ${call.kind === 'execute' ? 'run' : 'change'} “${call.title || call.kind}” without asking, so the turn was stopped (${denyAll ? 'side questions can\'t use tools' : 'Plan only'}). Check whether anything changed.`;
    stop();
  }

  function update(u) {
    if (loading || !u) return; // session/load replays the old conversation; the chat already shows it
    const kind = u.sessionUpdate;
    if (kind === 'agent_message_chunk') {
      const text = u.content?.type === 'text' ? u.content.text : '';
      if (text) emit({ type: 'agent.delta', itemId: `msg-${msg}`, text });
    } else if (kind === 'agent_thought_chunk') {
      const text = u.content?.type === 'text' ? u.content.text : '';
      if (text) emit({ type: 'thought.delta', text });
    } else if (kind === 'tool_call' || kind === 'tool_call_update') {
      msg++; // text after a tool call starts a new paragraph
      const call = { ...tools.get(u.toolCallId), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) };
      tools.set(u.toolCallId, call);
      const item = toolItem(call);
      emit({ type: item.status === 'in_progress' ? 'item.started' : 'item.completed', item });
      guard(call);
    } else if (kind === 'plan') {
      emit({ type: 'item.updated', item: { id: 'acp-plan', type: 'todo_list', items: (u.entries || []).map(e => ({ text: e.content, completed: e.status === 'completed', active: e.status === 'in_progress' })) } });
    } else if (kind === 'usage_update') {
      // the context window: tokens in it now and its size (and what the session cost, when the agent knows)
      context = { used: Number(u.used) || 0, size: Number(u.size) || 0, ...(u.cost?.amount != null ? { cost: Number(u.cost.amount), currency: u.cost.currency } : {}) };
      const t = u.cumulativeUsage;
      if (t?.totalTokens != null) usage = tokens(t);
    } else if (kind === 'token_usage' && u.usage) {
      usage = tokens(u.usage, usage);
    } else if (kind === 'subagent_update') {
      const id = u.sessionId || u.subagentId || 'subagent';
      emit({ type: 'subagent', id, title: u.title || 'Subagent', text: u.description || '', state: /complete|done|finish/i.test(u.state || '') ? 'done' : /fail|error|cancel/i.test(u.state || '') ? 'stopped' : 'running' });
    }
  }
  // the draft token_usage numbers (per call), added up over the turn
  function tokens(t, prev = null) {
    const n = v => Number(v) || 0;
    return { input_tokens: n(prev?.input_tokens) + n(t.inputTokens) + n(t.cachedReadTokens), cached_input_tokens: n(prev?.cached_input_tokens) + n(t.cachedReadTokens),
      output_tokens: n(prev?.output_tokens) + n(t.outputTokens), reasoning_output_tokens: n(prev?.reasoning_output_tokens) + n(t.thoughtTokens) };
  }

  // what the chat picked, in the agent's own terms; a choice it doesn't offer (any more) is skipped with a note
  async function apply(info) {
    const set = async (what, value) => {
      const how = info.set[what];
      if (!how || !value) return;
      try {
        if (how.configId) await c.request('session/set_config_option', { sessionId, configId: how.configId, value });
        else if (what === 'mode') await c.request('session/set_mode', { sessionId, modeId: value });
        else await c.request(how.method, { sessionId, modelId: value });
      } catch (e) { emit({ type: 'item.completed', item: { id: `acp-set-${what}`, type: 'acp_tool', title: `Couldn't set the ${what} to ${value}: ${e.message}`, status: 'failed' } }); }
    };
    const agentMode = modeFor(info.modes, denyAll ? 'plan' : mode);
    if (agentMode) await set('mode', agentMode.id);
    if (model && info.models.some(m => m.id === model)) await set('model', model);
    if (effort && info.efforts.some(m => m.id === effort)) await set('effort', effort);
  }

  void (async () => {
    const init = await c.request('initialize', initParams(version), 90000);
    const caps = init.agentCapabilities || {}, methods = init.authMethods || [];
    const servers = acpMcpServers(mcpServers).filter(s => !s.type || caps.mcpCapabilities?.[s.type]);
    async function open() {
      if (session && caps.loadSession) {
        loading = true;
        try { const r = await c.request('session/load', { sessionId: session, cwd, mcpServers: servers }); return { ...r, sessionId: session }; }
        catch (e) { if (authNeeded(e)) throw e; /* the agent lost it: start over */ }
        finally { loading = false; }
      }
      return c.request('session/new', { cwd, mcpServers: servers });
    }
    let opened;
    try { opened = await open(); }
    catch (e) {
      if (!authNeeded(e) || !methods.length) throw e;
      const method = signInMethod(methods, env);
      emit({ type: 'item.completed', item: { id: 'acp-auth', type: 'acp_tool', title: `Signing in to ${name}: ${method.name || method.id}. If a browser page opens, finish signing in there.`, status: 'completed' } });
      await c.request('authenticate', { methodId: method.id }, 10 * 60 * 1000);
      opened = await open();
    }
    sessionId = opened.sessionId;
    onSession(sessionId);
    const info = sessionInfo(opened);
    try { onInfo(info); } catch { /* cache only */ }
    await apply(info);
    const blocks = [{ type: 'text', text: prompt }];
    if (caps.promptCapabilities?.image) for (const file of images.slice(0, 10)) {
      const mimeType = MIME[path.extname(file).toLowerCase()];
      if (mimeType) try { blocks.push({ type: 'image', mimeType, data: fs.readFileSync(file).toString('base64') }); } catch { /* gone */ }
    }
    const result = await c.request('session/prompt', { sessionId, prompt: blocks }, 0);
    if (result.usage?.totalTokens != null && !usage) usage = tokens(result.usage); // older agents put it here
    emit({ type: 'turn.completed', usage, context });
    const stopped = result.stopReason;
    finish(stopped === 'refusal' ? `${name} declined to answer.` : stopped === 'max_tokens' ? `${name} ran out of room for its answer (max tokens).` : null);
  })().catch(error => finish(`${name}: ${error.message}`));

  function stop() {
    if (settled) return;
    for (const ctl of pendingPermissions.values()) ctl.abort();
    if (sessionId) c.write({ method: 'session/cancel', params: { sessionId } });
    stopTimer = setTimeout(() => finish(), 3000);
  }
  return { proc: c.proc, done, stop };
}
