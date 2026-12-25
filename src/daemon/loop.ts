import type { SecurityEvidence } from '../security/types.js';
import { ensureDirs, cacheDir } from '../paths.js';
import { loadConfig, settingProblems, type Config } from '../config.js';
import {
  loadState, saveState as persistState, ensureRepoState,
  recordReviewed, recordFailure, recordConflictFailure, pruneConflictAttempts,
  backfillReviewedHeads, markOwnPush, recordHistory, type State,
} from '../state.js';
import { ensureHomeRubric } from '../rubric.js';
import { GitHubForge, ghProblem } from '../forge/github.js';
import { getAgent, type AgentAdapter } from '../agents/index.js';
import type { ForgeAdapter, PR } from '../forge/types.js';
import { olderPRs, prsNeedingReview, prsNeedingConflictCheck } from './filter.js';
import { runReviewJob } from './job.js';
import { runConflictJob } from './conflict.js';
import { selectChatRequests, runChatJob } from './chat.js';
import { createLogger } from './log.js';
import { POLL_FAILED, POLL_WORKS, reportFailure, reportSuccess, type RepoProblems } from './repo-problem.js';
import { claimWatcher } from './one-watcher.js';
import { startMessage, withTerminal } from './terminal.js';
import { killActiveProcessGroups } from '../run-command.js';
import { notify } from '../notify.js';

export interface TickDeps {
  forge: ForgeAdapter;
  agent: AgentAdapter;
  config: Config;
  state: State;
  saveState: (s: State) => Promise<void>;
  cacheRoot: string;
  log: (msg: string) => void;
  now: () => Date;
  notify: (title: string, message: string) => void;
  /** Kept between polls. */
  repoProblems?: RepoProblems;
  /** When this watcher last polled. A repo that is new now was added after that. */
  previousPollAt?: Date;
}

export async function tick(deps: TickDeps): Promise<void> {
  try {
    await runTick(deps);
  } catch (e) {
    // A job that stops the poll, such as a signed-out agent, must not look like it still runs.
    if (deps.state.active) {
      deps.state.active = null;
      await deps.saveState(deps.state);
    }
    throw e;
  }
}

async function runTick(deps: TickDeps): Promise<void> {
  const { forge, agent, config, state, saveState, cacheRoot, log, now, notify: send } = deps;
  const announce = (msg: string) => { if (config.notifications) send('PRWatch', msg); };
  const timeoutMs = config.agentTimeoutMinutes * 60_000;
  const problems = deps.repoProblems ?? new Map();
  // Taken before any review runs: chat baselines here, so mentions made mid-review still count.
  const tickStart = now();

  for (const repo of config.repos) {
    const firstCheck = state.repos[repo] === undefined;
    // From the previous poll, or a PR that the user opens before this poll never gets a review.
    const rs = ensureRepoState(state, repo, deps.previousPollAt ?? now());
    let prs;
    try {
      prs = await forge.listOpenPRs(repo);
    } catch (e) {
      reportFailure(problems, repo, e, log);
      continue;
    }
    reportSuccess(problems, repo, log);
    if (firstCheck) {
      const older = olderPRs(prs, rs).length;
      if (older > 0) log(`${repo}: ${noReview(older)} Open a new PR to get one.`);
    }
    backfillReviewedHeads(rs, prs);
    for (const pr of prsNeedingReview(prs, rs, config.reReviewOnPush)) {
      const sinceSha = rs.reviewed.includes(pr.number)
        ? rs.reviewedHeads?.[String(pr.number)]
        : undefined;
      // ponytail: a re-review failing MAX_ATTEMPTS times marks the PR failed for good, same
      // as a first review. Per-head failure counters (like conflictAttempts) if that bites.
      let reviewedHead = pr.headSha;
      let security: SecurityEvidence | undefined;
      const onReviewedHead = (sha: string) => { reviewedHead = sha; };
      const rereview = sinceSha !== undefined;
      const started = await startJob(deps, repo, pr, 'review', rereview);
      const result = await runReviewJob(
        { forge, agent, cacheRoot, timeoutMs, log, onReviewedHead, profile: config.profile,
          lineComments: config.lineComments, security: config.security,
          onSecurity: (result) => { security = result; } }, repo, pr, sinceSha,
      );
      if (result === 'offline') {
        state.active = null;
        await saveState(state);
        continue;
      }
      const outcome = result === 'skipped-existing' || result === 'skipped-closed' ? 'skipped' : result;
      finishJob(deps, repo, pr, 'review', rereview, started, outcome, security);
      if (result === 'failed') {
        recordFailure(rs, pr.number);
        // Only once we've given up — retries would otherwise notify MAX_ATTEMPTS times.
        if (rs.failed.includes(pr.number)) {
          announce(`review failed for ${repo}#${pr.number} · ${pr.title}`);
        }
      } else {
        recordReviewed(rs, pr.number, reviewedHead);
        if (result === 'posted') {
          const status = security ? ' · security ' + security.verdict : '';
          announce(`posted review for ${repo}#${pr.number}${status} · ${pr.title}`);
        }
      }
      await saveState(state);
    }

    if (config.chat) await answerMentions(deps, repo, prs, timeoutMs, tickStart);

    if (!config.autoResolveConflicts) continue;
    pruneConflictAttempts(rs, prs);
    for (const pr of prsNeedingConflictCheck(prs, rs)) {
      const onPushed = (before: string, after: string) => {
        // A conflict resolution is new code. With security enabled, let the next
        // poll review that revision instead of advancing the old review marker.
        if (config.security === 'off') markOwnPush(rs, pr.number, before, after);
      };
      const started = await startJob(deps, repo, pr, 'conflict', false);
      const result = await runConflictJob(
        { forge, agent, cacheRoot, timeoutMs, log, onPushed }, repo, pr,
      );
      // A clean PR is checked every tick: only log jobs that did something.
      if (result === 'skipped') deps.state.active = null;
      else finishJob(deps, repo, pr, 'conflict', false, started, result);
      if (result === 'failed') {
        recordConflictFailure(rs, pr.number, pr.headSha);
        announce(`could not resolve conflicts in ${repo}#${pr.number} · ${pr.title}`);
      } else if (result === 'resolved') {
        announce(`resolved conflicts in ${repo}#${pr.number} · ${pr.title}`);
      }
      await saveState(state);
    }
  }

  state.lastTickAt = now().toISOString();
  await saveState(state);
}

const noReview = (n: number) => (n === 1
  ? '1 PR was open before, so it gets no review.'
  : `${n} PRs were open before, so they get no review.`);

/** Mark a job live for the TUI. Returns its start time. */
async function startJob(deps: TickDeps, repo: string, pr: PR, kind: 'review' | 'conflict', rereview: boolean): Promise<Date> {
  const started = deps.now();
  deps.state.active = { repo, pr: pr.number, title: pr.title, kind, startedAt: started.toISOString(), rereview };
  await deps.saveState(deps.state);
  return started;
}

function finishJob(
  deps: TickDeps, repo: string, pr: PR, kind: 'review' | 'conflict', rereview: boolean,
  started: Date, outcome: 'posted' | 'failed' | 'skipped' | 'resolved', security?: SecurityEvidence,
): void {
  const at = deps.now();
  deps.state.active = null;
  recordHistory(deps.state, {
    repo, pr: pr.number, title: pr.title, author: pr.author, fromFork: pr.fromFork, kind,
    at: at.toISOString(), durationMs: at.getTime() - started.getTime(), outcome, rereview, security,
  });
}

const CHAT_OVERLAP_MS = 60_000;

async function answerMentions(
  deps: TickDeps, repo: string, prs: PR[], timeoutMs: number, tickStart: Date,
) {
  const { forge, agent, state, saveState, cacheRoot, log } = deps;
  const rs = state.repos[repo];
  if (rs.chatSince === undefined) {
    // No backlog: only mentions after chat was switched on get answers.
    rs.chatSince = tickStart.toISOString();
    await saveState(state);
    return;
  }
  let comments;
  try {
    const since = new Date(Date.parse(rs.chatSince) - CHAT_OVERLAP_MS).toISOString();
    comments = await forge.listCommentsSince(repo, since);
  } catch (e) {
    log(`could not list comments for ${repo}: ${(e as Error).message}`);
    return;
  }
  const cursor = rs.chatCursor ?? 0;
  const byNumber = new Map(prs.map((p) => [p.number, p]));
  for (const c of selectChatRequests(comments, prs, cursor)) {
    // Failures aren't retried: the asker can tag again.
    await runChatJob({ forge, agent, cacheRoot, timeoutMs, log }, repo, byNumber.get(c.pr)!, c);
    rs.chatCursor = c.id;
    await saveState(state);
  }
  rs.chatCursor = Math.max(cursor, rs.chatCursor ?? 0, ...comments.map((c) => c.id));
  rs.chatSince = tickStart.toISOString();
  await saveState(state);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PollResult {
  waitMs: number;
  /** Why this poll could not run. */
  problem?: string;
  repoProblems?: RepoProblems;
  /** Wrong names in config.json that the log already has. */
  settingProblems?: string[];
}

/** One poll. Never throws: a typo in config.json must not stop the watcher. */
export async function poll(
  log: (msg: string) => void, last: PollResult = { waitMs: 60_000 }, previousPollAt?: Date,
): Promise<PollResult> {
  let { waitMs } = last;
  const repoProblems: RepoProblems = last.repoProblems ?? new Map();
  let wrong = last.settingProblems ?? [];
  const keep = () => ({
    ...(repoProblems.size > 0 ? { repoProblems } : {}),
    ...(wrong.length > 0 ? { settingProblems: wrong } : {}),
  });
  try {
    const config = await loadConfig();
    waitMs = config.pollIntervalMinutes * 60_000;
    const known = wrong;
    wrong = settingProblems(config);
    for (const text of wrong) if (!known.includes(text)) log(text);
    const agent = getAgent(config.agent);
    // Without this, every open PR fails three times and is never reviewed again.
    if (config.repos.length > 0 && !(await agent.isInstalled())) {
      throw new Error(`${agent.name} is not installed, or not on your PATH`);
    }
    const state = await loadState();
    await tick({
      forge: new GitHubForge(),
      agent,
      config,
      state,
      saveState: persistState,
      cacheRoot: cacheDir(),
      log,
      now: () => new Date(),
      notify,
      repoProblems,
      previousPollAt,
    });
    if (last.problem) log(POLL_WORKS);
    return { waitMs, ...keep() };
  } catch (e) {
    const problem = (e as Error).message;
    // Report a problem once, not on every poll until it is fixed.
    if (problem !== last.problem) {
      log(POLL_FAILED + problem);
      // A terminal already shows the log line above. A service needs the reason in its error output.
      const reason = process.stdout.isTTY ? '' : `prwatch: ${problem}\n`;
      console.error(`${reason}Still running. Fix the problem and prwatch will continue.`);
    }
    return { waitMs, problem, ...keep() };
  }
}

const TURN_MS = 5000;

/** Only one watcher may run. In a terminal, say so and stop. A service waits, and takes over later. */
async function waitForTurn(log: (msg: string) => void): Promise<void> {
  let waiting = false;
  for (;;) {
    const claim = await claimWatcher();
    if (claim === 'unknown') log('could not check for another watcher. Run only one.');
    if (claim !== 'taken') return;
    if (process.stdout.isTTY) {
      console.log('PRWatch is already running. Run prw to see it.');
      process.exit(0);
    }
    if (!waiting) log('another watcher is running. This one waits until it stops.');
    waiting = true;
    await sleep(TURN_MS);
  }
}

export async function startDaemon(): Promise<never> {
  // Clones, logs and reviews can be from private repos, so only this user can read the new files.
  process.umask(0o077);
  await ensureDirs();
  await ensureHomeRubric();
  const file = createLogger();

  const problem = await ghProblem();
  if (problem) {
    file(problem);
    console.error(`prwatch: ${problem}`);
    process.exit(1);
  }

  await waitForTurn(file);

  const log = withTerminal(file);
  const shutdown = (signal: 'SIGINT' | 'SIGTERM') => {
    log(`daemon stopping (${signal})`);
    killActiveProcessGroups();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  log('daemon started');
  // A broken config is reported by the first poll.
  await loadConfig().then((c) => console.log(startMessage(c)), () => {});
  let last: PollResult | undefined;
  let previousPollAt: Date | undefined;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const at = new Date();
    last = await poll(log, last, previousPollAt);
    previousPollAt = at;
    await sleep(last.waitMs);
  }
}
