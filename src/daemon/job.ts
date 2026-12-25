import { reviewSecurity } from '../security/index.js';
import type { SecurityEvidence, SecurityMode } from '../security/types.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ForgeAdapter, PR } from '../forge/types.js';
import { AgentUnavailableError, type AgentAdapter } from '../agents/index.js';
import type { ReviewProfile } from '../config.js';
import { onNewBase, sameChange } from './git.js';
import { resolveRubric } from '../rubric.js';
import { buildPrompt, earlierReviewsNote, reReviewNote, lineCommentsNote } from '../prompt.js';
import { resolveLearnings } from '../learnings.js';
import { splitReview, commentableLines, keepInDiff, formatCommentBody, type AgentLineComment } from '../review-comments.js';
import { writeDiffFiles } from './diff-files.js';
import { MARKER, headMarker } from '../forge/github.js';
import { isOffline, whenOnline } from './offline.js';

/** offline = GitHub was not reachable, and no agent ran yet. */
export type JobResult = 'posted' | 'skipped-existing' | 'skipped-closed' | 'failed' | 'offline';

export interface JobDeps {
  forge: ForgeAdapter;
  agent: AgentAdapter;
  cacheRoot: string;
  timeoutMs: number;
  log: (msg: string) => void;
  /** Called with the head the clone actually has — newer than the listing if the author just pushed. */
  onReviewedHead?: (sha: string) => void;
  profile?: ReviewProfile;
  lineComments?: boolean;
  security?: SecurityMode;
  onSecurity?: (evidence: SecurityEvidence) => void;
  /** Replaced in tests. */
  waitsMs?: number[];
}

const MIN_OUTPUT_CHARS = 50;

export const PRWATCH_URL = 'https://github.com/adisagar2003/PRWatch';

function attribution(agentName: string): string {
  return `\n\n---\n👁️🌀 *By [PRWatch](${PRWATCH_URL}) · reviewed with \`${agentName}\`*`;
}

/** Best effort: the summary is already up, so a failure here is logged, never retried (no duplicates). */
async function postLineComments(
  forge: ForgeAdapter, repo: string, pr: PR, head: string,
  comments: AgentLineComment[], log: (msg: string) => void,
): Promise<void> {
  const where = `${repo}#${pr.number}`;
  try {
    // Diff and post against the cloned head, so lines match what the agent read even after a push.
    const diff = commentableLines(await forge.getDiff(repo, pr.baseRef, head));
    const { kept, dropped } = keepInDiff(comments, diff);
    if (dropped > 0) log(`${where}: dropped ${dropped} line comment(s) outside the diff`);
    if (kept.length === 0) return;
    await forge.postLineComments(
      repo, pr.number,
      kept.map((c) => ({ path: c.path, line: c.line, startLine: c.startLine, body: formatCommentBody(c) })),
      head,
    );
    log(`posted ${kept.length} line comment(s) for ${where}`);
  } catch (e) {
    log(`line comments failed for ${where}: ${(e as Error).message}`);
  }
}

/** sinceSha set = re-review: only the commits after the head the previous review covered. */
export async function runReviewJob(
  deps: JobDeps, repo: string, pr: PR, sinceSha?: string,
): Promise<JobResult> {
  const { forge, cacheRoot, timeoutMs, log, profile, lineComments = false } = deps;

  const dir = path.join(cacheRoot, `${repo.replace('/', '-')}-${pr.number}`);
  let agentRan = false;
  const agent: AgentAdapter = {
    ...deps.agent,
    review: (o) => { agentRan = true; return deps.agent.review(o); },
  };

  try {
    if (!(await forge.isOpen(repo, pr.number))) {
      log(`skip ${repo}#${pr.number}: no longer open`);
      return 'skipped-closed';
    }

    const existing = sinceSha === undefined ? MARKER : headMarker(pr.headSha);
    if (await forge.hasMarkerComment(repo, pr.number, existing)) {
      log(`skip ${repo}#${pr.number}: prwatch comment already exists`);
      return 'skipped-existing';
    }

    await fs.mkdir(cacheRoot, { recursive: true });

    log(`reviewing ${repo}#${pr.number} "${pr.title}" with ${agent.name}`);
    // The author may have pushed since the listing; review and stamp what we actually cloned.
    const head = await forge.clone(repo, pr.number, dir);
    deps.onReviewedHead?.(head);
    if (head === sinceSha) {
      log(`skip ${repo}#${pr.number}: no new commits since ${sinceSha.slice(0, 7)}`);
      return 'skipped-existing';
    }
    // Security results are for one exact commit and base, so they need a new check.
    if (sinceSha !== undefined && (deps.security ?? 'off') === 'off' && await sameChange(dir, sinceSha)) {
      log(`skip ${repo}#${pr.number}: only the base branch changed`);
      return 'skipped-existing';
    }
    if (sinceSha !== undefined && head !== pr.headSha
      && await forge.hasMarkerComment(repo, pr.number, headMarker(head))) {
      log(`skip ${repo}#${pr.number}: prwatch comment already exists`);
      return 'skipped-existing';
    }
    let securitySection = '';
    let known: string | undefined;
    if (deps.security && deps.security !== 'off') {
      const diff = await forge.getDiff(repo, pr.baseSha ?? pr.baseRef, head);
      known = diff;
      const { evidence, markdown } = await reviewSecurity({
        mode: deps.security, dir, diff, headSha: head, baseSha: pr.baseSha, agent, timeoutMs,
      });
      deps.onSecurity?.(evidence);
      log(`security ${repo}#${pr.number} at ${head.slice(0, 7)}: ${evidence.verdict}`);
      securitySection = markdown + '\n\n---\n\n';
    }
    let earlier = '';
    if (sinceSha !== undefined) {
      try {
        earlier = earlierReviewsNote(await forge.earlierReviews(repo, pr.number));
      } catch (e) {
        log(`${repo}#${pr.number}: could not read the earlier reviews: ${(e as Error).message}`);
      }
    }
    const rubric = await resolveRubric(dir);
    const reviewed = sinceSha === undefined ? undefined : await onNewBase(dir, sinceSha);
    let diffNote = '';
    try {
      diffNote = await writeDiffFiles({ forge, repo, pr, dir, head, known, sinceSha: reviewed ?? sinceSha });
    } catch (e) {
      // Claude has no shell here, so without a diff its review would be a guess.
      if (agent.name === 'claude') throw new Error(`no diff to review: ${(e as Error).message}`);
    }
    const prompt = buildPrompt(rubric, repo, pr, profile, await resolveLearnings(dir)) + (sinceSha ? reReviewNote(sinceSha, reviewed) : '')
      + diffNote
      + (lineComments ? lineCommentsNote() : '');
    const raw = (await agent.review({ cwd: dir, prompt: prompt + earlier, timeoutMs })).trim();
    const { summary, comments, error, listed } = splitReview(raw);
    if (error) log(`${repo}#${pr.number}: ${error}`);
    let output = summary;
    if (summary.length < MIN_OUTPUT_CHARS) {
      if (!listed || (summary === '' && comments.length === 0)) {
        throw new Error(`agent output too short (${summary.length} chars)`);
      }
      // GitHub can refuse a line comment, so a short summary also lists each issue.
      output = [summary, comments.map((c) => `- \`${c.path}:${c.line}\` ${c.body.trim().replace(/\s+/g, ' ')}`).join('\n')]
        .filter(Boolean).join('\n\n');
    }
    if (!(await whenOnline(() => forge.isOpen(repo, pr.number), deps.waitsMs))) {
      log(`skip ${repo}#${pr.number}: closed or merged while the review ran`);
      return 'skipped-closed';
    }
    const heading = sinceSha ? `**🔁 Re-review** — changes since \`${sinceSha.slice(0, 7)}\`\n\n` : '';
    let tried = false;
    await whenOnline(async () => {
      // The network can also stop after GitHub got the comment.
      if (tried && await forge.hasMarkerComment(repo, pr.number, headMarker(head))) return;
      tried = true;
      await forge.postComment(
        repo, pr.number,
        `${MARKER}\n${headMarker(head)}\n${heading}${securitySection}${output}${attribution(agent.name)}`,
      );
    }, deps.waitsMs);
    log(`posted review for ${repo}#${pr.number}${sinceSha ? ` (re-review since ${sinceSha.slice(0, 7)})` : ''}`);
    if (lineComments && comments.length > 0) {
      await postLineComments(forge, repo, pr, head, comments, log);
    }
    return 'posted';
  } catch (e) {
    if (e instanceof AgentUnavailableError) throw e; // Not the PR's fault, so it must not count as a failure.
    if (!agentRan && isOffline(e)) {
      log(`waiting for GitHub, will retry ${repo}#${pr.number}: ${(e as Error).message}`);
      return 'offline';
    }
    log(`FAILED ${repo}#${pr.number}: ${(e as Error).message}`);
    return 'failed';
  } finally {
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch (e) {
      log(`cleanup failed for ${dir}: ${(e as Error).message}`);
    }
  }
}
