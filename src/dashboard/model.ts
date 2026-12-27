import { assessRisk, type ChangedFile } from './risk.js';
import { gaveUp, type RepoState, type ReviewRecord } from '../state.js';
import type { SecurityMode } from '../security/types.js';

export interface Pull {
  number: number;
  title: string;
  author: { login: string } | null;
  createdAt: string;
  headRefOid: string;
  baseRefOid: string;
  baseRefName: string;
  isDraft: boolean;
  mergeable: string;
  mergeStateStatus: string;
  reviewDecision: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  files: { nodes: ChangedFile[]; pageInfo: { hasNextPage: boolean } } | null;
  commits: { nodes: { commit: { oid: string; statusCheckRollup: { state: string } | null } }[] };
}

/** What the watcher did with this PR, in its own state file. */
function prwatchReview(pr: Pull, rs?: RepoState): string {
  if (!rs) return 'Not yet';
  if (gaveUp(rs, pr.number, pr.headRefOid)) return 'Failed · a new push tries again';
  if (rs.retries[String(pr.number)]) return 'Failed · tries again';
  if (rs.reviewed.includes(pr.number)) {
    const head = rs.reviewedHeads?.[String(pr.number)] ?? pr.headRefOid;
    return head === pr.headRefOid ? 'Done' : 'Done for an older commit';
  }
  return Date.parse(pr.createdAt) <= Date.parse(rs.watchStartedAt) ? 'None · opened before the watch' : 'Not yet';
}

/** A presentation heuristic. No write operation consumes a lane or risk estimate. */
export function summarize(
  repo: string, main: string, pr: Pull, records: ReviewRecord[], mode: SecurityMode, watched?: RepoState,
) {
  const paths = pr.files?.nodes.map((f) => f.path) ?? [];
  const partial = !paths.length || pr.files?.pageInfo.hasNextPage || pr.changedFiles !== paths.length;
  const { risk, riskReason } = assessRisk(pr.files?.nodes ?? [], partial, pr.additions + pr.deletions);

  const latest = [...records]
    .reverse()
    .find(
      (r) =>
        r.repo.toLowerCase() === repo.toLowerCase() &&
        r.pr === pr.number &&
        r.kind === 'review' &&
        r.outcome !== 'skipped',
    );
  const evidence = latest?.security;
  const current =
    !!evidence &&
    !!pr.baseRefOid &&
    !!pr.headRefOid &&
    evidence.headSha === pr.headRefOid &&
    evidence.baseSha === pr.baseRefOid;
  const security = !evidence
    ? mode === 'off'
      ? 'Off'
      : 'Missing'
    : !current
      ? 'Stale'
      : evidence.verdict === 'block'
        ? 'Block'
        : evidence.verdict === 'needs-fixes'
          ? 'Fixes'
          : latest?.outcome !== 'posted' ||
              evidence.verdict !== 'clear' ||
              evidence.errors?.length ||
              evidence.missing?.length ||
              !evidence.ran?.includes('builtin')
            ? 'Incomplete'
            : evidence.mode === 'full' && evidence.ran.includes('agent')
              ? 'Clear'
              : 'Built-in only';
  const last = pr.commits.nodes[0]?.commit;
  const state = last?.oid === pr.headRefOid ? last.statusCheckRollup?.state : undefined;
  const ci =
    state === 'SUCCESS'
      ? 'Pass'
      : state === 'ERROR' || state === 'FAILURE'
        ? 'Fail'
        : state === 'PENDING' || state === 'EXPECTED'
          ? 'Running'
          : 'Unknown';

  function classify() {
    if (pr.isDraft) return ['Draft', 'Waiting for the author'];
    if (security === 'Block' || security === 'Fixes') return ['Blocked', 'Resolve security findings'];
    if (pr.mergeable === 'CONFLICTING') return ['Blocked', 'Merge conflict'];
    if (ci === 'Fail') return ['Blocked', 'CI failed'];
    if (pr.reviewDecision === 'CHANGES_REQUESTED') return ['Blocked', 'Changes requested'];
    if (pr.baseRefName !== main) return ['Blocked', 'Targets ' + pr.baseRefName];
    if (ci === 'Running' || pr.mergeable === 'UNKNOWN') return ['Checking', 'Checks in progress'];
    if (pr.reviewDecision === 'REVIEW_REQUIRED') return ['Needs you', 'Review required'];
    if (pr.mergeStateStatus === 'BLOCKED' || pr.mergeStateStatus === 'BEHIND')
      return ['Blocked', 'Check branch rules'];
    if (security !== 'Clear') return ['Needs you', 'Security · ' + security.toLowerCase()];
    if (ci !== 'Pass') return ['Needs you', 'No CI result'];
    if (pr.mergeStateStatus !== 'CLEAN' || pr.mergeable !== 'MERGEABLE')
      return ['Needs you', 'Verify mergeability'];
    if (risk !== 'Low') return ['Needs you', partial ? 'Partial file list' : risk + ' merge risk'];
    return ['Ready', 'Checks passed · manual merge'];
  }
  const [lane, why] = classify();
  return {
    repo,
    number: pr.number,
    title: pr.title,
    author: pr.author?.login ?? 'ghost',
    created: pr.createdAt,
    head: pr.headRefOid,
    base: pr.baseRefName,
    additions: pr.additions,
    deletions: pr.deletions,
    prwatch: prwatchReview(pr, watched),
    approval: pr.reviewDecision,
    paths,
    partial,
    lane,
    why,
    risk,
    riskReason,
    ci,
    security,
    evidence: current ? evidence : undefined,
  };
}
