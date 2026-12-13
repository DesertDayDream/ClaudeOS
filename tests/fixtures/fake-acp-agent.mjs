// A tiny ACP agent for tests: asks to sign in first, streams a reply with a tool call that needs
// permission, a plan, and says which permission option it got. Run as a process (node fake-acp-agent.mjs),
// or in-process with createFakeAgent(write) where a test can't start processes.
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

export function createFakeAgent(out, env = process.env) {
  const send = m => out(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  let authed = env.FAKE_ACP_AUTHED === '1', next = 1000;
  const waiting = new Map();
  const ask = (method, params) => new Promise(resolve => { const id = next++; waiting.set(id, resolve); send({ id, method, params }); });
  const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } });
  out('banner line that is not JSON\n');
  return async line => {
    const m = JSON.parse(line);
    if (m.id != null && !m.method) return waiting.get(m.id)?.(m.result);
    const p = m.params || {};
    if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, mcpCapabilities: { http: false } }, authMethods: [{ id: 'oauth', name: 'Sign in' }, { id: 'api-key', name: 'API key' }] } });
    if (m.method === 'authenticate') { authed = true; return send({ id: m.id, result: {} }); }
    if (m.method === 'session/new') {
      if (!authed) return send({ id: m.id, error: { code: -32000, message: 'Authentication required' } });
      return send({ id: m.id, result: { sessionId: `sess-${p.mcpServers.map(s => s.name).join('+')}` } });
    }
    if (m.method === 'session/load') {
      update(p.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'OLD HISTORY' } });
      return send({ id: m.id, result: {} });
    }
    if (m.method === 'session/cancel') return;
    if (m.method === 'session/prompt') {
      const s = p.sessionId;
      const text = p.prompt.find(b => b.type === 'text').text, images = p.prompt.filter(b => b.type === 'image').length;
      update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Got "${text}" with ${images} image(s). ` } });
      if (text === 'hang') return; // waits to be cancelled
      update(s, { sessionUpdate: 'plan', entries: [{ content: 'Look', status: 'completed', priority: 'high' }, { content: 'Run', status: 'in_progress', priority: 'high' }] });
      update(s, { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Run npm test', kind: 'execute', status: 'pending', rawInput: { command: 'npm test' } });
      const answer = await ask('session/request_permission', { sessionId: s, toolCall: { toolCallId: 't1' }, options: [
        { optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
      const picked = answer?.outcome?.optionId || answer?.outcome?.outcome;
      update(s, { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: picked === 'no' ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: 'boom' } }] });
      update(s, { sessionUpdate: 'tool_call', toolCallId: 't2', title: 'Read README.md', kind: 'read', status: 'completed' });
      update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Permission: ${picked}.` } });
      return send({ id: m.id, result: { stopReason: 'end_turn' } });
    }
    if (m.id != null) send({ id: m.id, error: { code: -32601, message: 'nope' } });
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const onLine = createFakeAgent(s => process.stdout.write(s));
  readline.createInterface({ input: process.stdin }).on('line', onLine);
}
