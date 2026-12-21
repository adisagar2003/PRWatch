// Makes a PR checkout safer to point an agent and scanners at, before either runs:
//  1. Symlinks that resolve outside the checkout are deleted, so "read docs/notes.md" can't
//     become "read ~/.ssh/id_rsa" and land in a public review comment.
//  2. Agent-instruction and scanner-config files the PR touched are put back to their
//     default-branch version (or deleted if they're new), so the PR can't instruct the agent
//     that reviews it or allowlist its own findings. The PR's version stays reviewable in the
//     diff file. The builtin checks flag the change itself.
import fs from 'node:fs/promises';
import path from 'node:path';
import { defaultGit, type Git } from '../daemon/git.js';
import { touchedPaths } from './diff.js';
import { AGENT_CONFIG, SCANNER_CONFIG } from './builtin.js';
import type { FileDiff } from './types.js';

export interface GuardResult {
  /** Paths reset to their default-branch content. */
  restored: string[];
  /** Paths deleted because the default branch doesn't have them. */
  removed: string[];
  /** Symlinks deleted because they pointed outside the checkout. */
  unlinked: string[];
}

const MAX_WALK_ENTRIES = 100_000;

function inside(root: string, p: string): boolean {
  const rel = path.relative(root, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Deletes every symlink under root whose target resolves outside root. Skips .git. */
export async function removeEscapingSymlinks(root: string): Promise<string[]> {
  const removed: string[] = [];
  const stack = [root];
  let seen = 0;
  while (stack.length > 0) {
    const dir = stack.pop()!;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (++seen > MAX_WALK_ENTRIES) throw new Error('checkout too large to verify');
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!(dir === root && e.name === '.git')) stack.push(abs);
      } else if (e.isSymbolicLink()) {
        const target = await fs.readlink(abs);
        const resolved = path.resolve(path.dirname(abs), target);
        // Resolve chains too: a link to an in-repo link that points out still escapes.
        const real = await fs.realpath(abs).catch(() => resolved);
        if (!inside(root, resolved) || !inside(root, real)) {
          await fs.rm(abs, { force: true });
          removed.push(path.relative(root, abs));
        }
      }
    }
  }
  return removed;
}

// Walk each component before any removal or write. Even internal symlinks
// must not redirect a configuration restore to an unrelated file.
async function ensureParent(root: string, file: string): Promise<void> {
  let parent = root;
  for (const part of path.relative(root, path.dirname(file)).split(path.sep).filter(Boolean)) {
    parent = path.join(parent, part);
    try {
      await fs.mkdir(parent);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      if (!(await fs.lstat(parent)).isDirectory()) throw new Error('unsafe configuration path');
    }
  }
}

export async function guardCheckout(
  dir: string, files: FileDiff[], git: Git = defaultGit,
): Promise<GuardResult> {
  const result: GuardResult = { restored: [], removed: [], unlinked: [] };
  dir = await fs.realpath(dir);
  result.unlinked = await removeEscapingSymlinks(dir);

  for (const rel of touchedPaths(files)) {
    if (!AGENT_CONFIG.test(rel) && !SCANNER_CONFIG.test(rel)) continue;
    const abs = path.join(dir, rel);
    if (!inside(dir, abs)) continue;

    let onDefault: string | null = null;
    try {
      const type = (await git(['cat-file', '-t', `origin/HEAD:${rel}`], dir)).trim();
      if (type === 'blob') onDefault = await git(['cat-file', 'blob', `origin/HEAD:${rel}`], dir);
    } catch {
      /* not on the default branch */
    }

    await ensureParent(dir, abs);
    const st = await fs.lstat(abs).catch((e) => {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return null;
    });
    if (st?.isSymbolicLink()) await fs.rm(abs, { force: true });

    if (onDefault === null) {
      if (st) {
        await fs.rm(abs, { recursive: true, force: true });
        result.removed.push(rel);
      }
      continue;
    }
    await fs.writeFile(abs, onDefault);
    result.restored.push(rel);
  }
  return result;
}
