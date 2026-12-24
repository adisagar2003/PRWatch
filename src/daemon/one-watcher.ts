import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { prwatchHome } from '../paths.js';

const socketPath = () => path.join(prwatchHome(), 'daemon.sock');

/** False also when this system cannot make the socket. */
export const watcherRuns = async (): Promise<boolean> =>
  Buffer.byteLength(socketPath()) <= MAX_PATH && answers(socketPath());

/** A recent check also counts, because a watcher from an old version has no socket. */
export const checkedRecently = (lastTickAt: string | null | undefined, pollIntervalMinutes: number, now: Date): boolean =>
  !!lastTickAt && now.getTime() - Date.parse(lastTickAt) < pollIntervalMinutes * 60_000 + 30_000;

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
    const server = net.createServer((socket) => socket.destroy());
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
