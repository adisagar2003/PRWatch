// Thin git helpers for the conflict job (conflict.ts is the only caller): merge the
// base branch into a PR checkout, find what is still unresolved, and commit/push the
// result. Every command takes an injectable `git` so tests can fake or record it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DIFF_BASE } from '../forge/github.js';
import { runCommand } from '../run-command.js';

export type Git = (args: string[], cwd: string) => Promise<string>;

const GIT_TIMEOUT_MS = 120_000;

/** Merging needs a committer identity, and a fresh machine (CI, a Linux service) may have none. */
const IDENTITY = ['-c', 'user.name=PRWatch', '-c', 'user.email=prwatch@users.noreply.github.com'];

export const defaultGit: Git = (args, cwd) =>
  runCommand('git', args, { cwd, timeoutMs: GIT_TIMEOUT_MS });

/**
 * Merge origin/<baseRef> into the checked-out branch.
 * 'clean' = merged or already up to date; 'conflicted' = conflicts left in the worktree.
 */
export async function mergeBase(
  dir: string,
  baseRef: string,
  git: Git = defaultGit,
): Promise<'clean' | 'conflicted'> {
  // The PR checkout is shallow, so the merge base is usually missing from history.
  await git(['fetch', '--unshallow', 'origin'], dir).catch(() => '' /* already complete */);
  await git(['fetch', 'origin', `${baseRef}:refs/remotes/origin/${baseRef}`], dir);
  try {
    await git([...IDENTITY, 'merge', '--no-edit', `origin/${baseRef}`], dir);
    return 'clean';
  } catch (e) {
    if ((await unmergedPaths(dir, git)).length > 0) return 'conflicted';
    throw e;
  }
}

/** NUL-separated (`-z`) git output: without -z git quotes non-ASCII paths, which then can't be opened. */
const paths = (out: string) => out.split('\0').filter((p) => p !== '');

/** Files git still considers unresolved. */
export async function unmergedPaths(dir: string, git: Git = defaultGit): Promise<string[]> {
  return paths(await git(['diff', '-z', '--name-only', '--diff-filter=U'], dir));
}

const CONFLICT_MARKER = /^(<{7}|={7}|>{7})( |$)/m;

/** The agent claiming success isn't proof — check the files it touched. */
export async function hasConflictMarkers(dir: string, paths: string[]): Promise<boolean> {
  for (const p of paths) {
    const text = await fs.readFile(path.join(dir, p), 'utf8').catch(() => '');
    if (CONFLICT_MARKER.test(text)) return true;
  }
  return false;
}

/**
 * Paths the agent changed besides `allowed` (the conflicted files): unstaged edits and
 * new files. Merge-staged files only show up here if the agent touched them afterwards.
 */
export async function changedOutside(
  dir: string,
  allowed: string[],
  git: Git = defaultGit,
): Promise<string[]> {
  const changed = [
    ...paths(await git(['diff', '-z', '--name-only'], dir)),
    ...paths(await git(['ls-files', '-z', '--others', '--exclude-standard'], dir)),
  ];
  const ok = new Set(allowed);
  return changed.filter((p) => !ok.has(p));
}

export async function stageAll(dir: string, git: Git = defaultGit): Promise<void> {
  await git(['add', '-A'], dir);
}

export async function commitMerge(dir: string, git: Git = defaultGit): Promise<void> {
  await git([...IDENTITY, 'commit', '--no-edit'], dir);
}

export async function pushBranch(dir: string, headRef: string, git: Git = defaultGit): Promise<void> {
  await git(['push', 'origin', `HEAD:refs/heads/${headRef}`], dir);
}

export async function headSha(dir: string, git: Git = defaultGit): Promise<string> {
  return (await git(['rev-parse', 'HEAD'], dir)).trim();
}

/**
 * A file as committed on the repo's default branch (origin/HEAD), or null if it isn't
 * there. Used for repo settings (rubric, learnings) so a PR can't rewrite the rules
 * its own review follows. A symlink comes back as its target path, never followed.
 */
export async function defaultBranchFile(
  dir: string, file: string, git: Git = defaultGit,
): Promise<string | null> {
  const spec = `origin/HEAD:${file}`;
  let type: string;
  try {
    type = (await git(['cat-file', '-t', spec], dir)).trim();
  } catch {
    // Missing file, no origin/HEAD, or not a checkout: no repo setting, use the fallback.
    return null;
  }
  if (type !== 'blob') throw new Error(`${file} on the default branch is a ${type}, not a file`);
  return git(['cat-file', 'blob', spec], dir);
}

/** What the PR itself changes at a commit, without the parts that move when the base branch moves. */
async function ownChange(dir: string, commit: string, git: Git): Promise<string> {
  const diff = await git(['diff', '--no-color', '--no-ext-diff', '--no-textconv', `${DIFF_BASE}...${commit}`], dir);
  // The index line is the only sign that a binary file changed.
  if (/^Binary files /m.test(diff)) return diff;
  return diff.replace(/^index .*$/gm, '').replace(/^@@ -[\d,]+ \+[\d,]+ @@/gm, '@@');
}

/** The clone is shallow, so get an old commit, and its history back to the base branch. */
async function fetchCommit(dir: string, commit: string, git: Git): Promise<void> {
  // After a rebase, the old commit is not in the clone.
  await git(['cat-file', '-e', commit], dir)
    .catch(() => git(['fetch', '--depth', '50', 'origin', commit], dir));
  await git(['merge-base', DIFF_BASE, commit], dir)
    .catch(() => git(['fetch', '--deepen=1000', 'origin', commit], dir));
}

/** Whether the PR changes the same lines as it did at the commit `since`, such as after "Update branch". */
export async function sameChange(dir: string, since: string, git: Git = defaultGit): Promise<boolean> {
  try {
    await fetchCommit(dir, since, git);
    return (await ownChange(dir, since, git)) === (await ownChange(dir, 'HEAD', git));
  } catch {
    return false; // Not sure, so review it.
  }
}

/**
 * The version of the PR at the commit `since`, on top of the base branch that the PR has now. A diff
 * from this commit to HEAD shows only the new work of the author. Undefined = compare with `since`.
 */
export async function onNewBase(dir: string, since: string, git: Git = defaultGit): Promise<string | undefined> {
  try {
    await fetchCommit(dir, since, git);
    const base = async (commit: string) => (await git(['merge-base', DIFF_BASE, commit], dir)).trim();
    const now = await base('HEAD');
    if (now === await base(since)) return undefined;
    // This fails if the two conflict, or if Git is older than 2.38.
    const tree = (await git(['merge-tree', '--write-tree', now, since], dir)).trim();
    return (await git([...IDENTITY, 'commit-tree', tree, '-p', now, '-m', 'reviewed version'], dir)).trim();
  } catch {
    return undefined;
  }
}
