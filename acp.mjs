// One turn with any Agent Client Protocol agent (Gemini, Antigravity, Copilot, Cursor, OpenCode, Qwen, or
// one the user added): a private stdio process per message, resuming the chat's session when the agent can.
// Its updates come out in the same shape as Codex's events (agent.delta, item.started/completed, todo_list,
// turn.completed), so the chat shows every engine the same way. Spec: agentclientprotocol.com/protocol.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const READ_KINDS = new Set(['read', 'search', 'think', 'fetch']);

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

function killTree(proc) {
  if (!proc?.pid || proc.exitCode != null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else try { proc.kill(); } catch { /* gone */ }
}

export function runAcpTurn({ command, args = [], env = {}, windowsVerbatimArguments, name = 'The agent', cwd, session, prompt, images = [], mode, mcpServers = {},
  onSession = () => {}, onEvent = () => {}, onApproval = async () => 'decline', spawnProcess = spawn, version = '1' }) {
  let proc;
  try { proc = spawnProcess(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...(windowsVerbatimArguments ? { windowsVerbatimArguments } : {}) }); }
  catch (error) { return { proc: null, done: Promise.resolve({ error: `Could not start ${name}: ${error.message}` }), stop() {} }; }
  let nextId = 0, settled = false, buffer = '', stderr = '', sessionId = null, loading = false, msg = 0, usage = null, stopTimer;
  const requests = new Map(), pendingPermissions = new Map(), tools = new Map();
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const emit = event => { try { onEvent(event); } catch { /* the chat's problem */ } };
  const write = message => { if (!settled && !proc.stdin.destroyed) proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); };

  function finish(error = null) {
    if (settled) return;
    settled = true; clearTimeout(stopTimer);
    for (const { timer, reject } of requests.values()) { clearTimeout(timer); reject(new Error(error || 'Turn ended.')); }
    requests.clear();
    for (const c of pendingPermissions.values()) c.abort();
    pendingPermissions.clear();
    try { proc.stdin.end(); } catch { /* closed */ }
    const t = setTimeout(() => killTree(proc), 1500); t.unref?.();
    resolveDone({ error });
  }
  function request(method, params, ms = 120000) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = ms ? setTimeout(() => { requests.delete(id); reject(new Error(`${name} didn't answer ${method} in time.`)); }, ms) : null;
      requests.set(id, { resolve, reject, timer, method });
      write({ id, method, params });
    });
  }

  // The agent asking us something: permission for a tool call. We offer no file or terminal access of
  // our own, so the agent uses its own tools.
  async function agentRequest(message) {
    if (message.method !== 'session/request_permission') return write({ id: message.id, error: { code: -32601, message: `${message.method} is not supported by this client.` } });
    const p = message.params || {}, call = { ...tools.get(p.toolCall?.toolCallId), ...p.toolCall };
    const choices = permissionChoices(p.options);
    const pick = choice => write({ id: message.id, result: { outcome: choices[choice] ? { outcome: 'selected', optionId: choices[choice] } : { outcome: 'cancelled' } } });
    if (mode === 'bypassPermissions') return pick(choices.accept ? 'accept' : 'acceptForSession');
    if (mode === 'plan' && !READ_KINDS.has(call.kind)) return pick('decline');
    if (mode === 'plan') return pick('accept');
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

  function update(u) {
    if (loading || !u) return; // session/load replays the old conversation; the chat already shows it
    const kind = u.sessionUpdate;
    if (kind === 'agent_message_chunk') {
      const text = u.content?.type === 'text' ? u.content.text : '';
      if (text) emit({ type: 'agent.delta', itemId: `msg-${msg}`, text });
    } else if (kind === 'tool_call' || kind === 'tool_call_update') {
      msg++; // text after a tool call starts a new paragraph
      const call = { ...tools.get(u.toolCallId), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) };
      tools.set(u.toolCallId, call);
      const item = toolItem(call);
      emit({ type: item.status === 'in_progress' ? 'item.started' : 'item.completed', item });
    } else if (kind === 'plan') {
      emit({ type: 'item.updated', item: { id: 'acp-plan', type: 'todo_list', items: (u.entries || []).map(e => ({ text: e.content, completed: e.status === 'completed', active: e.status === 'in_progress' })) } });
    } else if (kind === 'usage_update') {
      const t = u.usage || u;
      if (t.inputTokens != null || t.input_tokens != null) usage = { input_tokens: t.inputTokens ?? t.input_tokens, cached_input_tokens: t.cachedReadTokens ?? t.cachedInputTokens ?? 0, output_tokens: t.outputTokens ?? t.output_tokens ?? 0 };
    }
  }

  proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
      if (!line.startsWith('{')) continue; // some agents print banners on stdout
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.method && m.id != null) { void agentRequest(m); continue; }
      if (m.id != null) {
        const w = requests.get(m.id); if (!w) continue;
        requests.delete(m.id); clearTimeout(w.timer);
        if (m.error) { const e = new Error(m.error.message || JSON.stringify(m.error)); e.code = m.error.code; e.data = m.error.data; w.reject(e); }
        else w.resolve(m.result || {});
      } else if (m.method === 'session/update') update(m.params?.update);
    }
  });
  proc.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
  proc.stdin.on('error', error => finish(`${name} closed the connection: ${error.message}`));
  proc.on('error', error => finish(`Could not start ${name}: ${error.message}`));
  proc.on('close', code => finish(stderr.trim().split('\n').filter(Boolean).at(-1)?.slice(0, 400) || `${name} exited before finishing the turn (${code}).`));

  const authNeeded = e => e?.code === -32000 || /auth|sign ?in|log ?in|credential|api key/i.test(e?.message || '');
  void (async () => {
    const init = await request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'terminalos', title: 'TerminalOS', version } }, 90000);
    const caps = init.agentCapabilities || {}, methods = init.authMethods || [];
    const servers = acpMcpServers(mcpServers).filter(s => !s.type || caps.mcpCapabilities?.[s.type]);
    async function open() {
      if (session && caps.loadSession) {
        loading = true;
        try { await request('session/load', { sessionId: session, cwd, mcpServers: servers }); return session; }
        catch (e) { if (authNeeded(e)) throw e; /* the agent lost it: start over */ }
        finally { loading = false; }
      }
      return (await request('session/new', { cwd, mcpServers: servers })).sessionId;
    }
    try { sessionId = await open(); }
    catch (e) {
      if (!authNeeded(e) || !methods.length) throw e;
      // Sign in the way the agent offers (an API key we pass in its environment first, else its first
      // method, which usually opens a browser sign-in page), then try again.
      const keyed = Object.keys(env).some(k => /API_KEY/.test(k));
      const method = (keyed && methods.find(m => /api.?key/i.test(m.id + m.name))) || methods[0];
      emit({ type: 'item.completed', item: { id: 'acp-auth', type: 'acp_tool', title: `Signing in to ${name}: ${method.name || method.id}. If a browser page opens, finish signing in there.`, status: 'completed' } });
      await request('authenticate', { methodId: method.id }, 10 * 60 * 1000);
      sessionId = await open();
    }
    onSession(sessionId);
    const blocks = [{ type: 'text', text: prompt }];
    if (caps.promptCapabilities?.image) for (const file of images.slice(0, 10)) {
      const mimeType = MIME[path.extname(file).toLowerCase()];
      if (mimeType) try { blocks.push({ type: 'image', mimeType, data: fs.readFileSync(file).toString('base64') }); } catch { /* gone */ }
    }
    const result = await request('session/prompt', { sessionId, prompt: blocks }, 0);
    emit({ type: 'turn.completed', usage });
    const stop = result.stopReason;
    finish(stop === 'refusal' ? `${name} declined to answer.` : stop === 'max_tokens' ? `${name} ran out of room for its answer (max tokens).` : null);
  })().catch(error => finish(`${name}: ${error.message}`));

  return { proc, done, stop() {
    if (settled) return;
    for (const c of pendingPermissions.values()) c.abort();
    if (sessionId) write({ method: 'session/cancel', params: { sessionId } });
    stopTimer = setTimeout(() => finish(), 3000);
  } };
}
