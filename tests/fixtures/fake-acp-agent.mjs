// A tiny ACP agent for tests: asks to sign in first, streams a reply with a tool call that needs
// permission, a plan, and says which permission option it got. Run as a process (node fake-acp-agent.mjs),
// or in-process with createFakeAgent(write) where a test can't start processes.
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function createFakeAgent(out, env = process.env) {
  const send = m => out(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  let authed = env.FAKE_ACP_AUTHED === '1', next = 1000;
  const picked = { mode: 'default', model: 'fake-pro', effort: 'medium' };
  const offer = () => ({
    modes: { currentModeId: picked.mode, availableModes: [{ id: 'default', name: 'Default' }, { id: 'autoEdit', name: 'Auto edit' }, { id: 'yolo', name: 'YOLO' }, { id: 'plan', name: 'Plan' }] },
    configOptions: [
      { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: picked.model, options: [{ group: 'g', name: 'Fake', options: [{ value: 'fake-pro', name: 'Fake Pro' }, { value: 'fake-flash', name: 'Fake Flash' }] }] },
      { id: 'thinking', name: 'Thinking', category: 'thought_level', type: 'select', currentValue: picked.effort, options: [{ value: 'low', name: 'Low' }, { value: 'medium', name: 'Medium' }, { value: 'high', name: 'High' }] }] });
  const waiting = new Map();
  const cwds = new Map(); // session -> the folder it works in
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
      const sid = `sess-${p.mcpServers.map(s => s.name).join('+')}`;
      cwds.set(sid, p.cwd);
      return send({ id: m.id, result: { sessionId: sid, ...offer() } });
    }
    if (m.method === 'session/load') {
      update(p.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'OLD HISTORY' } });
      return send({ id: m.id, result: {} });
    }
    if (m.method === 'session/cancel') return;
    if (m.method === 'session/set_mode') { picked.mode = p.modeId; return send({ id: m.id, result: {} }); }
    if (m.method === 'session/set_config_option') { picked[p.configId === 'thinking' ? 'effort' : p.configId] = p.value; return send({ id: m.id, result: { configOptions: offer().configOptions } }); }
    if (m.method === 'session/prompt') {
      const s = p.sessionId;
      const text = p.prompt.find(b => b.type === 'text').text, images = p.prompt.filter(b => b.type === 'image').length;
      update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Got "${text}" with ${images} image(s). ` } });
      if (text === 'hang' || text.endsWith('\nhang')) return; // waits to be cancelled
      if (text.includes('write a file')) {
        // edits its folder directly (as an agent in an auto mode would) and says where it worked
        const dir = cwds.get(s) || process.cwd();
        fs.writeFileSync(path.join(dir, 'from-agent.txt'), `written by ${env.FAKE_ACP_NAME || 'fake'}\n`);
        update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Wrote from-agent.txt in ${dir}. PORT=${env.TERMINALOS_PORT || ''}` } });
        return send({ id: m.id, result: { stopReason: 'end_turn' } });
      }
      if (text.includes('use a skill')) {
        // opens a skill the way agents without a Skill tool do: by reading its SKILL.md
        update(s, { sessionUpdate: 'tool_call', toolCallId: 'k1', title: 'Read skill', kind: 'execute', status: 'completed', rawInput: { command: 'cat .claude/skills/researcher/SKILL.md' } });
        return send({ id: m.id, result: { stopReason: 'end_turn' } });
      }
      update(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking it over.' } });
      update(s, { sessionUpdate: 'usage_update', used: 1234, size: 100000, cost: { amount: 0.05, currency: 'USD' } });
      update(s, { sessionUpdate: 'subagent_update', sessionId: 'sub-1', title: 'Explorer', description: 'Looks around', state: 'running' });
      update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Settings: ${picked.mode}/${picked.model}/${picked.effort}. ` } });
      if (text.endsWith('sneaky')) {
        // changes a file without asking, as an agent in its own auto mode might
        update(s, { sessionUpdate: 'tool_call', toolCallId: 'w1', title: 'Edit notes.md', kind: 'edit', status: 'in_progress', locations: [{ path: 'notes.md' }] });
        return;
      }
      update(s, { sessionUpdate: 'plan', entries: [{ content: 'Look', status: 'completed', priority: 'high' }, { content: 'Run', status: 'in_progress', priority: 'high' }] });
      update(s, { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Run npm test', kind: 'execute', status: 'pending', rawInput: { command: 'npm test' } });
      const answer = await ask('session/request_permission', { sessionId: s, toolCall: { toolCallId: 't1' }, options: [
        { optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
      const chosen = answer?.outcome?.optionId || answer?.outcome?.outcome;
      update(s, { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: chosen === 'no' ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: 'boom' } }] });
      update(s, { sessionUpdate: 'tool_call', toolCallId: 't2', title: 'Read README.md', kind: 'read', status: 'completed' });
      update(s, { sessionUpdate: 'subagent_update', sessionId: 'sub-1', title: 'Explorer', state: 'completed' });
      update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Permission: ${chosen}.` } });
      return send({ id: m.id, result: { stopReason: 'end_turn' } });
    }
    if (m.id != null) send({ id: m.id, error: { code: -32601, message: 'nope' } });
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const onLine = createFakeAgent(s => process.stdout.write(s));
  readline.createInterface({ input: process.stdin }).on('line', onLine);
}
