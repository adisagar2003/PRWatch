import fs from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { prwatchHome } from '../paths.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig, updateConfig, type Config } from '../config.js';
import { FLAGS, isFlag, parseFlags } from '../flags.js';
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

/** Read a small JSON body from our own page. Replies and returns undefined if it is not acceptable. */
async function readBody(req: IncomingMessage, res: ServerResponse) {
  if (req.headers.origin !== 'http://' + req.headers.host) return void res.writeHead(403).end();
  if (req.headers['content-type'] !== 'application/json') return void res.writeHead(415).end();
  // Require a bounded, fixed-length body. Browser fetch provides the length for JSON strings.
  if (!req.headers['content-length'] || Number(req.headers['content-length']) > 1024)
    return void res.writeHead(413).end();
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) body += chunk;
  try {
    return JSON.parse(body) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Save, or reply with the reason it failed and return undefined. null = the change was refused. */
async function save(res: ServerResponse, change: (current: Config) => Partial<Config> | null) {
  try {
    return await updateConfig(change);
  } catch (err) {
    // Write permissions can change while the dialog is open.
    if (permissionDenied(err))
      return void res.writeHead(403, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'read_only' }));
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return void res.writeHead(423).end();
    throw err;
  }
}

/** Change one security mode. Never accept a config document or return one. */
export async function settings(req: IncomingMessage, res: ServerResponse, invalidate: () => void) {
  if (req.method === 'GET') return send(res, await loadConfig(), await readOnly());
  const input = await readBody(req, res);
  if (res.writableEnded) return;
  if (
    !input ||
    Object.keys(input).length !== 2 ||
    !SECURITY_MODES.includes(input.security) ||
    !SECURITY_MODES.includes(input.previous)
  )
    return res.writeHead(400).end();

  const next = await save(res, (current) =>
    current.security === input.previous ? { security: input.security } : null,
  );
  if (next === undefined) return;
  if (!next) return res.writeHead(409).end();
  invalidate();
  send(res, next);
}

function sendFlags(res: ServerResponse, config: Config, readOnly = false) {
  const flags = FLAGS.map((f) => ({ ...f, on: config.flags[f.name] === true }));
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ flags, readOnly }));
}

/** Switch one known flag. */
export async function flags(req: IncomingMessage, res: ServerResponse, invalidate: () => void) {
  if (req.method === 'GET') return sendFlags(res, await loadConfig(), await readOnly());
  const input = await readBody(req, res);
  if (res.writableEnded) return;
  if (!input || Object.keys(input).length !== 2 || !isFlag(input.name) || typeof input.on !== 'boolean')
    return res.writeHead(400).end();
  const next = await save(res, (current) => ({ flags: parseFlags({ ...current.flags, [input.name]: input.on }) }));
  if (!next) return;
  invalidate();
  sendFlags(res, next);
}
