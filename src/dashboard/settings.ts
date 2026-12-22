import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig, updateConfig, type Config } from '../config.js';
import { SECURITY_MODES } from '../security/types.js';

function send(res: ServerResponse, { security, agent }: Config) {
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ security, agent }));
}

/** The browser can change one setting. Never accept a config document or return one. */
export async function settings(req: IncomingMessage, res: ServerResponse, invalidate: () => void) {
  if (req.method === 'GET') return send(res, await loadConfig());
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

  const next = await updateConfig((current) =>
    current.security === input.previous ? { security: input.security } : null,
  );
  if (!next) return res.writeHead(409).end();
  invalidate();
  send(res, next);
}
