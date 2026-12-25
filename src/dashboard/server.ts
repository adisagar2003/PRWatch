import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isSettingProblem } from '../config.js';
import { isOldWatcher } from '../daemon/one-watcher.js';
import { readProof, snapshot, type Snapshot } from './github.js';
import { flags, settings } from './settings.js';
import { openUrl } from '../tui/open.js';

const assets = new Map([
  ['index.html', 'text/html'],
  ['style.css', 'text/css'],
  ['app.js', 'text/javascript'],
  ['theme.js', 'text/javascript'],
  ['lighthouse.js', 'text/javascript'],
  ['settings.js', 'text/javascript'],
  ['stats.js', 'text/javascript'],
  ['next.js', 'text/javascript'],
  ['flags.js', 'text/javascript'],
]);

export function route(
  method: string | undefined,
  host: string | undefined,
  site: string | undefined,
  path: string,
  port: number,
  session: string,
): string | null {
  const prefix = '/' + session + '/';
  if (
    host !== '127.0.0.1:' + port ||
    !path.startsWith(prefix) ||
    (site && site !== 'none' && site !== 'same-origin')
  )
    return null;
  const key = path.slice(prefix.length) || 'index.html';
  if ((key === 'settings' || key === 'flags') && (method === 'POST' || method === 'GET')) return key;
  if (method !== 'GET') return null;
  return assets.has(key) || key === 'api' || /^proof\/[a-f0-9]{40}\/\d+$/.test(key) ? key : null;
}

export async function serve(load = snapshot, proof = readProof) {
  const session = randomBytes(24).toString('hex');
  let latest: Snapshot | undefined;
  let pending: Promise<Snapshot> | undefined;
  let expires = 0;
  async function refresh() {
    if (latest && Date.now() < expires) return latest;
    if (pending) return pending;
    const request = pending = load();
    try {
      const data = await request;
      if (pending === request) {
        latest = data;
        // Do not keep a failure, so Retry works as soon as the user fixes it.
        expires = data.failed || data.noReviews || data.warnings.some((w) => isSettingProblem(w) || isOldWatcher(w)) ? 0 : Date.now() + 60_000;
      }
      return data;
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function invalidate() {
    expires = 0;
    pending = undefined;
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "connect-src 'self'",
        "img-src 'self'",
        "media-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; '),
    );
    const key = route(
      req.method,
      req.headers.host,
      req.headers['sec-fetch-site'] as string | undefined,
      req.url ?? '',
      req.socket.localPort!,
      session,
    );
    try {
      if (key === 'settings') {
        await settings(req, res, invalidate);
        return;
      }
      if (key === 'flags') {
        await flags(req, res, invalidate);
        return;
      }
      if (key === 'api') {
        const data = await refresh();
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
        return;
      }
      if (key && assets.has(key)) {
        const file = await readFile(new URL('../../dashboard/' + key, import.meta.url));
        res.writeHead(200, { 'Content-Type': assets.get(key) + '; charset=utf-8' }).end(file);
        return;
      }
      if (key?.startsWith('proof/')) {
        const [, head, index] = key.split('/');
        const pr = latest?.merged[Number(index)];
        if (pr?.head === head && pr.preview) {
          const { type, bytes } = await proof(pr);
          res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length }).end(bytes);
          return;
        }
      }
      res.writeHead(404).end();
    } catch (err) {
      // Name the broken file, so the user can fix it. Only the user can open this page.
      const message = err instanceof Error && /^invalid (config|state) at /.test(err.message)
        ? 'First, fix this: ' + err.message
        : 'Unable to access local PRWatch data.';
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No dashboard port');
  return { server, url: 'http://127.0.0.1:' + address.port + '/' + session + '/' };
}

export async function dashboard(open: boolean) {
  const { url } = await serve();
  console.log('PRWatch dashboard (private local URL)\n' + url + '\nPress Ctrl+C to stop.');
  if (open) openUrl(url);
}
