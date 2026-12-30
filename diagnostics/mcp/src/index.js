#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { readConfig, VERSION } from './config.js';
import { createServer } from './server.js';

const config = readConfig();
serveStdio(() => createServer(config));
// stdout belongs to the protocol; the host shows stderr in its log.
console.error(`Jornada 365 MCP ${VERSION}: ${config.problem || config.site}`);
