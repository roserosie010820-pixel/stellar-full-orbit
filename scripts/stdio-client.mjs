import manifest from '../package.json' with {type:'json'};
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

// A small independent stdio client shared by tests and the optional judge walkthrough.
export function client(args = [], timeoutMs = 15000) {
  const server = fileURLToPath(new URL('./demo-agent.mjs', import.meta.url));
  const flags = process.execArgv.filter(s => s === '--use-env-proxy');
  const child = spawn(process.execPath, [...flags, server, ...args], { stdio: ['pipe','pipe','pipe'], windowsHide: true });
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const replies = reader[Symbol.asyncIterator]();
  const close = once(child, 'close');
  let stderr = '', nextId = 0;
  child.stderr.on('data', b => { stderr += b; });
  const send = value => child.stdin.write(JSON.stringify(value) + '\n');
  async function request(method, params) {
    const id = ++nextId;
    send({ jsonrpc:'2.0', id, method, params });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    try {
      const line = await replies.next();
      if (line.done) throw new Error(`MCP server closed: ${stderr.slice(0,160)}`);
      const response = JSON.parse(line.value);
      if (response.id !== id || response.jsonrpc !== '2.0') throw new Error('MCP response ID or version mismatch.');
      return response;
    } finally { clearTimeout(timer); }
  }
  async function init(version = '2025-11-25') {
    const response = await request('initialize', { protocolVersion: version, capabilities:{}, clientInfo:{name:'OrbitPact-QA',version:manifest.version} });
    if (response.result?.protocolVersion !== '2025-11-25' || !response.result?.capabilities.tools) throw new Error('MCP negotiation failed.');
    send({ jsonrpc:'2.0', method:'notifications/initialized' });
    return response.result;
  }
  async function finish() {
    child.stdin.end();
    const [code] = await close;
    if (code !== 0 || stderr) throw new Error(`MCP shutdown ${code}: ${stderr.slice(0,160)}`);
  }
  return { request, init, finish, call: (name, args = {}) => request('tools/call', { name, arguments: args }) };
}
