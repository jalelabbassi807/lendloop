#!/usr/bin/env node
/**
 * Talk to Premation the way Claude Code does: start the MCP server
 * (bridge/mcp/index.js → build/mcp/premation-mcp.cjs) over stdio and call tools.
 *
 *   node bridge/mcp-call.mjs list                     tool names (and count)
 *   node bridge/mcp-call.mjs call <tool> '<json args>' [--save-images dir]
 *   node bridge/mcp-call.mjs script <file.json>       [{tool,args}, …] in order
 *
 * Images in results are written as PNG files (default: bridge/out/) and their
 * paths printed instead of the base64.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const saveIdx = argv.indexOf('--save-images');
const outDir = saveIdx >= 0 ? argv.splice(saveIdx, 2)[1] : path.join(here, 'out');
// --server templates: talk to the template MCP (bridge/template-mcp) instead of Premation's own.
const serverIdx = argv.indexOf('--server');
const serverName = serverIdx >= 0 ? argv.splice(serverIdx, 2)[1] : 'premation';
const [cmd, ...rest] = argv;

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverName === 'templates' ? path.join(here, 'template-mcp', 'server.mjs') : path.join(here, 'mcp', 'index.js')],
  env: { ...process.env },
  stderr: 'inherit',
});
const client = new Client({ name: 'bridge-smoke', version: '1.0.0' });
await client.connect(transport);

let imageN = 0;
function show(tool, res) {
  const lines = [];
  for (const c of res.content ?? []) {
    if (c.type === 'text') lines.push(c.text);
    else if (c.type === 'image') {
      fs.mkdirSync(outDir, { recursive: true });
      const f = path.join(outDir, `${Date.now()}-${tool}-${imageN++}.png`);
      fs.writeFileSync(f, Buffer.from(c.data, 'base64'));
      lines.push(`[image] ${f}`);
    }
  }
  console.log(`── ${tool}${res.isError ? ' (ERROR)' : ''}\n${lines.join('\n')}`);
  return !res.isError;
}

let ok = true;
try {
  if (cmd === 'list') {
    const { tools } = await client.listTools();
    console.log(tools.map((t) => t.name).join('\n'));
    console.log(`(${tools.length} tools)`);
  } else if (cmd === 'call') {
    const [tool, json] = rest;
    ok = show(tool, await client.callTool({ name: tool, arguments: json ? JSON.parse(json) : {} }, undefined, { timeout: 600_000 }));
  } else if (cmd === 'script') {
    const steps = JSON.parse(fs.readFileSync(rest[0], 'utf8'));
    for (const s of steps) {
      ok = show(s.tool, await client.callTool({ name: s.tool, arguments: s.args ?? {} }, undefined, { timeout: 600_000 })) && ok;
    }
  } else {
    console.error('usage: mcp-call.mjs list | call <tool> [json] | script <file>');
    ok = false;
  }
} finally {
  await client.close();
}
process.exit(ok ? 0 : 1);
