import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ghProblem } from '../forge/github.js';
import { parseLog, tailLog, type LogEntry } from '../daemon/log.js';
import { checkedRecently, oldWatcher, watcherRuns } from '../daemon/one-watcher.js';
import { pollProblem } from '../daemon/repo-problem.js';
import { runCommand } from '../run-command.js';
import { loadConfig, settingProblems } from '../config.js';
import { loadState } from '../state.js';
import { jobReason } from './jobs.js';
import { summarize, type Pull } from './model.js';

const exec = promisify(execFile);
const DAY = 86_400_000;
const REPOS_AT_ONCE = 4;
const repoName = /^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/;
const sha = /^[0-9a-f]{40}$/;
const proofPath = /^docs\/proof\/(?:[\w.-]+\/)*[\w.-]+\.(gif|png|jpe?g|webp|mp4)$/i;

interface Merge {
  number: number;
  title: string;
  createdAt: string;
  mergedAt: string;
  author: { login: string } | null;
  mergeCommit: { oid: string } | null;
  reviews: { nodes: { author: { login: string } | null; submittedAt: string | null }[] };
  files: { nodes: { path: string }[] } | null;
}
type Page<T> = {
  data: {
    repository: {
      defaultBranchRef: { name: string };
      pullRequests: { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
    };
  };
};

const openFields = `
  headRefOid baseRefOid baseRefName isDraft mergeable mergeStateStatus reviewDecision
  additions deletions changedFiles
  files(first:100) { nodes { path changeType } pageInfo { hasNextPage } }
  commits(last:1) { nodes { commit { oid statusCheckRollup { state } } } }`;
const mergedFields = `
  mergedAt mergeCommit { oid }
  reviews(first:20) { nodes { submittedAt author { login } } }
  files(first:100) { nodes { path } }`;

type Query = (args: string[]) => Promise<string>;
const query: Query = (args) => runCommand('gh', args, { timeoutMs: 30_000 });

/** Page by update time. A merge cannot be more recent than its last update. */
export async function list<T extends Pull | Merge>(
  repo: string,
  state: 'OPEN' | 'MERGED',
  since: number,
  run = query,
) {
  if (!repoName.test(repo) || repo.endsWith('/..') || repo.endsWith('/.'))
    throw new Error('invalid repository');
  const [owner, name] = repo.split('/');
  const text = `query($owner:String!,$name:String!,$cursor:String) {
    repository(owner:$owner,name:$name) {
      defaultBranchRef { name }
      pullRequests(first:30, after:$cursor, states:[${state}], orderBy:{field:UPDATED_AT,direction:DESC}) {
        pageInfo { hasNextPage endCursor }
        nodes { number title createdAt updatedAt author { login } ${state === 'OPEN' ? openFields : mergedFields} }
      }
    }
  }`;
  const nodes: T[] = [];
  let cursor = '';
  for (let page = 0; ; page++) {
    const args = ['api', 'graphql', '-f', 'query=' + text, '-f', 'owner=' + owner, '-f', 'name=' + name];
    if (cursor) args.push('-f', 'cursor=' + cursor);
    const response: Page<T & { updatedAt: string }> = JSON.parse(await run(args));
    const { defaultBranchRef, pullRequests } = response.data.repository;
    nodes.push(...pullRequests.nodes.filter((p) => !('mergedAt' in p) || Date.parse(p.mergedAt) >= since));
    const last = pullRequests.nodes.at(-1);
    const done =
      !pullRequests.pageInfo.hasNextPage || (state === 'MERGED' && last && Date.parse(last.updatedAt) < since);
    if (done || page === 19) return { nodes, main: defaultBranchRef.name, truncated: !done };
    cursor = pullRequests.pageInfo.endCursor;
    if (!cursor) throw new Error('missing cursor');
  }
}

export function mergedRow(repo: string, pr: Merge) {
  const first = pr.reviews.nodes.find((r) => r.submittedAt && r.author && r.author.login !== pr.author?.login);
  const files =
    pr.files?.nodes.map((f) => f.path).filter((p) => proofPath.test(p) && !p.split('/').includes('..')) ?? [];
  const preview = files.find((p) => /\/(lineup|preview|screenshot|turntable|showreel)\./i.test(p)) ?? files[0];
  return {
    repo,
    number: pr.number,
    title: pr.title,
    merged: pr.mergedAt,
    created: pr.createdAt,
    review: first?.submittedAt ?? null,
    head: pr.mergeCommit?.oid,
    preview,
  };
}

const NO_REVIEWS = 'New PRs get no review now. ';

/** Why new PRs get no review, or undefined when the watcher works. */
async function noReviews(
  lastTickAt: string | null, pollIntervalMinutes: number, entries: LogEntry[],
): Promise<string | undefined> {
  const up = await watcherRuns();
  if (!up && !checkedRecently(lastTickAt, pollIntervalMinutes, new Date())) {
    return NO_REVIEWS + 'Start the watcher: prw daemon';
  }
  const problem = up && pollProblem(entries);
  return problem ? NO_REVIEWS + 'First, fix this: ' + problem : undefined;
}

export async function snapshot() {
  const [config, local] = await Promise.all([loadConfig(), loadState()]);
  const since = Date.now() - 60 * DAY;
  const repos = [...new Set(config.repos)];
  const open: ReturnType<typeof summarize>[] = [];
  const merged: ReturnType<typeof mergedRow>[] = [];
  const warnings = settingProblems(config);
  const old = await oldWatcher(local.lastTickAt, config.pollIntervalMinutes);
  if (old) warnings.push(old);
  const failed: string[] = [];
  const load = (repo: string) => Promise.allSettled([
    list<Pull>(repo, 'OPEN', since),
    list<Merge>(repo, 'MERGED', since),
  ]);
  const results: Awaited<ReturnType<typeof load>>[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: REPOS_AT_ONCE }, async () => {
    while (next < repos.length) {
      const i = next++;
      results[i] = await load(repos[i]);
    }
  }));
  for (const [i, repo] of repos.entries()) {
    const [active, archive] = results[i];
    if (active.status === 'rejected' && archive.status === 'rejected') {
      failed.push(repo);
      continue;
    }
    if (active.status === 'fulfilled') {
      const { nodes, main, truncated } = active.value;
      open.push(...nodes.map((p) => summarize(repo, main, p, local.history ?? [], config.security, local.repos[repo])));
      if (truncated) warnings.push(repo + ' · Only the first 600 open PRs are shown.');
    } else warnings.push(repo + ' · Open PRs unavailable.');
    if (archive.status === 'fulfilled') {
      merged.push(...archive.value.nodes.map((p) => mergedRow(repo, p)));
      if (archive.value.truncated) warnings.push(repo + ' · Merge history is partial.');
    } else warnings.push(repo + ' · Merge history unavailable. Totals may be incomplete.');
  }
  const problem = failed.length ? await ghProblem() : undefined;
  // One message about gh is enough. Without one, the repo itself is the likely cause.
  if (!problem) warnings.push(...failed.map((repo) => repo + ' · Could not load. Check the repo name and your access.'));
  const entries = parseLog(await tailLog(1000));
  const stopped = await noReviews(local.lastTickAt, config.pollIntervalMinutes, entries);
  return {
    ...(stopped ? { noReviews: stopped } : {}),
    ...(failed.length ? { failed, ...(problem ? { problem } : {}) } : {}),
    repos,
    open,
    merged: merged.sort((a, b) => Date.parse(b.merged) - Date.parse(a.merged)),
    warnings,
    jobs: (local.history ?? [])
      .filter((job) => repos.includes(job.repo) && job.kind === 'review')
      .map((job) => {
        const { repo, pr, title, at, outcome, durationMs } = job;
        return { repo, pr, title, at, outcome, durationMs, reason: jobReason(entries, job) };
      }),
    mode: config.security,
    flags: config.flags,
    at: new Date().toISOString(),
    lastTick: local.lastTickAt,
  };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

/** Only fetch an exact, revision-pinned path discovered in a watched merge. */
export async function readProof(pr: Snapshot['merged'][number]) {
  if (
    !pr.preview ||
    !pr.head ||
    !repoName.test(pr.repo) ||
    !sha.test(pr.head) ||
    !proofPath.test(pr.preview) ||
    pr.preview.split('/').includes('..')
  )
    throw new Error('invalid proof');
  const { stdout } = await exec(
    'gh',
    [
      'api',
      '-H',
      // gh may try to parse binary images as JSON when the media type ends in +json.
      'Accept: application/vnd.github.raw',
      'repos/' + pr.repo + '/contents/' + pr.preview + '?ref=' + pr.head,
    ],
    { encoding: 'buffer', timeout: 25_000, maxBuffer: 16 * 1024 * 1024 },
  );
  const type = proofType(stdout);
  if (!type) throw new Error('unsupported proof');
  return { type, bytes: stdout };
}

export function proofType(bytes: Buffer) {
  const magic = bytes.subarray(0, 12).toString('hex');
  if (magic.startsWith('89504e470d0a1a0a')) return 'image/png';
  if (magic.startsWith('ffd8ff')) return 'image/jpeg';
  if (/^47494638(37|39)61/.test(magic)) return 'image/gif';
  if (/^52494646.{8}57454250/.test(magic)) return 'image/webp';
  if (/^.{8}66747970/.test(magic)) return 'video/mp4';
}
