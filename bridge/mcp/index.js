#!/usr/bin/env node
/**
 * Claude Code's entry for Premation (.mcp.json → `node bridge/mcp/index.js`).
 *
 * A thin launcher around the upstream MCP server (packages/mcp-server, bundled
 * by `npm run electron:compile` into build/mcp/premation-mcp.cjs). It only
 * points the server at the running app's door:
 *
 *   Claude Code ──stdio──▶ this process ──unix socket + token──▶ Electron main
 *               ──IPC──▶ editor page tool runtime ──▶ premation-engine
 *
 * No network: the server's only I/O is stdio and the local socket in
 * $PREMATION_MCP_DIR (default: the folder bridge/start-premation.sh uses).
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');

process.env.PREMATION_MCP_DIR ||= process.platform === 'win32'
  ? path.join(require('node:os').homedir(), '.premation-bridge', 'userData', 'mcp')
  : '/home/user/.premation-bridge/userData/mcp';

const bundle = path.join(__dirname, '..', '..', 'build', 'mcp', 'premation-mcp.cjs');
if (!fs.existsSync(bundle)) {
  process.stderr.write(`[premation bridge] ${bundle} is missing — run \`npm run electron:compile\` first.\n`);
  process.exit(1);
}
require(bundle);
