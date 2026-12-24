// The conflict job: when auto-resolve is on, the daemon loop (loop.ts) calls this for
// each watched PR GitHub reports as conflicting. It merges the base branch in a fresh
// clone, lets the agent edit the conflicted files, verifies the result, and pushes a
// merge commit to the PR branch. It is the only code path in prwatch that pushes.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ForgeAdapter, PR } from '../forge/types.js';
import { AgentUnavailableError, type AgentAdapter } from '../agents/index.js';
import { buildConflictPrompt } from '../prompt.js';
import {
  mergeBase, unmergedPaths, hasConflictMarkers, changedOutside, stageAll, commitMerge, pushBranch,
  headSha,
} from './git.js';

export type ConflictResult = 'resolved' | 'skipped' | 'failed';

export interface ConflictDeps {
  forge: ForgeAdapter;
  agent: AgentAdapter;
  cacheRoot: string;
  timeoutMs: number;
  log: (msg: string) => void;
  /** Called once the merge commit is on the PR branch: the head it was built on, and its own SHA. */
  onPushed?: (before: string, after: string) => void;
}

/** Merge the base branch into the PR branch, have the agent fix conflicts, push the result. */
export async function runConflictJob(
  deps: ConflictDeps,
  repo: string,
  pr: PR,
): Promise<ConflictResult> {
  const { forge, agent, cacheRoot, timeoutMs, log } = deps;

  if (pr.fromFork) {
    log(`skip conflicts ${repo}#${pr.number}: PR is from a fork`);
    return 'skipped';
  }

  const dir = path.join(cacheRoot, `${repo.replace('/', '-')}-${pr.number}-merge`);
  try {
    if (!(await forge.isConflicting(repo, pr.number))) return 'skipped';

    log(`resolving conflicts in ${repo}#${pr.number} with ${agent.name}`);
    await fs.mkdir(cacheRoot, { recursive: true });
    const before = await forge.clone(repo, pr.number, dir);

    if ((await mergeBase(dir, pr.baseRef)) === 'clean') {
      log(`skip conflicts ${repo}#${pr.number}: base merged cleanly`);
      return 'skipped';
    }

    const files = await unmergedPaths(dir);
    // Binary and delete-vs-edit conflicts leave no markers, so staging would silently keep
    // one side and push it to someone else's branch. Those need a human.
    const markerless = [];
    for (const f of files) if (!(await hasConflictMarkers(dir, [f]))) markerless.push(f);
    if (markerless.length > 0) {
      throw new Error(`conflicts without markers need a human: ${markerless.join(', ')}`);
    }
    await agent.review({
      cwd: dir, prompt: buildConflictPrompt(repo, pr, files), timeoutMs, write: true,
    });

    if (await hasConflictMarkers(dir, files)) {
      throw new Error('conflict markers remain after the agent ran');
    }
    // Checkout files can carry prompt injection and `add -A` stages everything, so
    // anything beyond the conflicted files must not ride along in a pushed commit.
    const extra = await changedOutside(dir, files);
    if (extra.length > 0) {
      throw new Error(`agent changed files outside the conflicts: ${extra.join(', ')}`);
    }
    // Staging is what marks a conflict resolved; the agent only edits files.
    await stageAll(dir);
    if ((await unmergedPaths(dir)).length > 0) {
      throw new Error('git still reports unresolved paths');
    }

    await commitMerge(dir);
    // Read before pushing: once pushed, nothing may fail and leave our own commit unmarked.
    const after = await headSha(dir);
    await pushBranch(dir, pr.headRef);
    deps.onPushed?.(before, after);
    log(`pushed conflict resolution for ${repo}#${pr.number}`);
    return 'resolved';
  } catch (e) {
    if (e instanceof AgentUnavailableError) throw e; // Not the PR's fault, so it must not count as a failure.
    log(`CONFLICT FAILED ${repo}#${pr.number}: ${(e as Error).message}`);
    return 'failed';
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
