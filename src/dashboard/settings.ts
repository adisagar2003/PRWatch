import fs from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { prwatchHome } from '../paths.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig, updateConfig, type Config } from '../config.js';
import { SECURITY_MODES } from '../security/types.js';

function permissionDenied(err: unknown) {
  return ['EPERM', 'EACCES', 'EROFS'].includes((err as NodeJS.ErrnoException).code ?? '');
}

// Atomic saves create a sibling file, then rename it. Check the directory, including
// first launch when PRWATCH_HOME may not exist yet. GET must never create a file.
async function readOnly() {
  let dir = resolve(prwatchHome());
  for (;;) {
    try {
      await fs.access(dir, fs.constants.W_OK | fs.constants.X_OK);
      return false;
    } catch (err) {
      if (permissionDenied(err)) return true;
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(dir) === dir) throw err;
      dir = dirname(dir);
    }
  }
}

function send(res: ServerResponse, { security, agent }: Config, readOnly = false) {
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ security, agent, readOnly }));
}

/** The browser can change one setting. Never accept a config document or return one. */
export async function settings(req: IncomingMessage, res: ServerResponse, invalidate: () => void) {
  if (req.method === 'GET') return send(res, await loadConfig(), await readOnly());
  if (req.headers.origin !== 'http://' + req.headers.host) return res.writeHead(403).end();
  if (req.headers['content-type'] !== 'application/json') return res.writeHead(415).end();
  // Require a bounded, fixed-length body. Browser fetch provides the length for JSON strings.
  if (!req.headers['content-length'] || Number(req.headers['content-length']) > 1024)
    return res.writeHead(413).end();
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) body += chunk;
  let input;
  try {
    input = JSON.parse(body);
  } catch {
    return res.writeHead(400).end();
  }
  if (
    !input ||
    Object.keys(input).length !== 2 ||
    !SECURITY_MODES.includes(input.security) ||
    !SECURITY_MODES.includes(input.previous)
  )
    return res.writeHead(400).end();

  let next;
  try {
    next = await updateConfig((current) =>
      current.security === input.previous ? { security: input.security } : null,
    );
  } catch (err) {
    // Write permissions can change while the dialog is open.
    if (permissionDenied(err))
      return res.writeHead(403, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'read_only' }));
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return res.writeHead(423).end();
    throw err;
  }
  if (!next) return res.writeHead(409).end();
  invalidate();
  send(res, next);
}
