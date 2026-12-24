import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { prwatchHome } from '../paths.js';
import { serviceInstalled } from '../service.js';
import { installedVersion } from '../version.js';

const socketPath = () => path.join(prwatchHome(), 'daemon.sock');

/** False also when this system cannot make the socket. */
export const watcherRuns = async (): Promise<boolean> =>
  Buffer.byteLength(socketPath()) <= MAX_PATH && answers(socketPath());

/** A recent check also counts, because a watcher from an old version has no socket. */
export const checkedRecently = (lastTickAt: string | null | undefined, pollIntervalMinutes: number, now: Date): boolean =>
  !!lastTickAt && now.getTime() - Date.parse(lastTickAt) < pollIntervalMinutes * 60_000 + 30_000;

const OLD = 'The watcher is an old version. ';
export const isOldWatcher = (text: string) => text.startsWith(OLD);

/** After an update, a running watcher still has the old code. Undefined = no old watcher runs. */
export async function oldWatcher(
  lastTickAt: string | null | undefined, pollIntervalMinutes: number, now = new Date(),
): Promise<string | undefined> {
  const file = socketPath();
  if (Buffer.byteLength(file) > MAX_PATH) return undefined;
  const version = await versionOf(file);
  if (version === undefined) {
    // Version 1.2.0 and older have no socket. A newer watcher leaves its file when it stops.
    if (await fs.access(file).then(() => true, () => false)) return undefined;
    if (!checkedRecently(lastTickAt, pollIntervalMinutes, now)) return undefined;
    if (!(await canListen(file))) return undefined; // A new watcher has no socket here too.
  } else {
    try {
      if (version === installedVersion()) return undefined;
    } catch {
      return undefined; // An update runs at this moment.
    }
  }
  return OLD + (await serviceInstalled() ? 'Run: prw service install' : 'Stop it, then run: prw daemon');
}

async function canListen(file: string): Promise<boolean> {
  try {
    const server = await listen(`${file}.${randomBytes(3).toString('hex')}`);
    await new Promise((r) => server.close(r)); // This also deletes the file.
    return true;
  } catch {
    return false;
  }
}

/** Undefined = nothing answers. Empty = the watcher does not tell its version. */
function versionOf(file: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let text = '';
    const socket = net.connect(file);
    socket.setTimeout(1000, () => { resolve(undefined); socket.destroy(); });
    socket.once('connect', () => socket.once('close', () => resolve(text)));
    socket.on('data', (d) => { text += d; });
    socket.once('error', () => resolve(undefined));
  });
}

/** macOS allows 103 bytes. Node can cut a longer path with no error. The rest is for the name of a moved file. */
const MAX_PATH = 103 - 7;

/**
 * Two watchers use the same clone folders and state, so they break each other's reviews and post twice.
 * The running watcher holds this local socket. Unlike a file with a process number, it cannot look alive after a crash.
 *
 * Returns the held socket, 'taken', or 'unknown' when this system cannot make the socket.
 */
export async function claimWatcher(): Promise<net.Server | 'taken' | 'unknown'> {
  const home = prwatchHome();
  const file = socketPath();
  if (Buffer.byteLength(file) > MAX_PATH) return 'unknown';
  await fs.mkdir(home, { recursive: true });
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await listen(file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') return 'unknown';
    }
    if (await answers(file)) return 'taken';
    // A crash left the file. Move it before the delete: another watcher may have just replaced it.
    const old = `${file}.${randomBytes(3).toString('hex')}`;
    try {
      await fs.rename(file, old);
    } catch {
      continue; // Another watcher moved it first.
    }
    if (await answers(old)) {
      await fs.rename(old, file);
      return 'taken';
    }
    await fs.rm(old, { force: true });
  }
  return 'taken';
}

function listen(file: string): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const version = installedVersion();
    const server = net.createServer((socket) => {
      socket.on('error', () => { /* The other side did not wait for the answer. */ });
      socket.end(version);
    });
    server.once('error', reject);
    server.listen(file, () => resolve(server));
  });
}

function answers(file: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(file);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}
