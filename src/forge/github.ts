import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runCommand } from '../run-command.js';
import { quietMentions } from '../quiet-mentions.js';
import { hideSecrets } from '../security/hide.js';
import type { ForgeAdapter, LineComment, PR, PRComment } from './types.js';

export const MARKER = '<!-- prwatch -->';
/** Second, per-head marker: lets a re-review check it hasn't already posted for this exact commit. */
export const headMarker = (sha: string) => `<!-- prwatch head=${sha} -->`;

/**
 * The markers that PRWatch wrote: the first two lines of a review. The text after them is from the agent.
 * A PR can make the agent write the marker of a later commit, and that commit would then get no review.
 */
function markersOf(comment: string): string[] {
  const [first, second] = comment.split(/\r?\n/, 2);
  return first === MARKER ? [first, second] : [];
}

export type Exec = (
  cmd: string,
  args: string[],
  opts?: { cwd?: string },
) => Promise<{ stdout: string }>;

export const defaultExec: Exec = async (cmd, args, opts) => ({
  stdout: await runCommand(cmd, args, { cwd: opts?.cwd, timeoutMs: 120_000 }),
});

/** What the user must fix before gh works; undefined = ready. */
export async function ghProblem(exec: Exec = defaultExec): Promise<string | undefined> {
  try {
    await exec('gh', ['auth', 'status']);
    return undefined;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT'
      ? 'gh is not installed → https://cli.github.com'
      : 'gh is not logged in → gh auth login';
  }
}

/** List the authenticated user's repos as "owner/name", newest-updated first. */
export async function listUserRepos(
  limit = 300,
  exec: Exec = defaultExec,
): Promise<string[]> {
  const { stdout } = await exec('gh', [
    'repo',
    'list',
    '--limit',
    String(limit),
    '--json',
    'nameWithOwner',
  ]);
  const raw = JSON.parse(stdout) as Array<{ nameWithOwner: string }>;
  return raw.map((r) => r.nameWithOwner);
}

/** GitHub refuses a longer comment. */
const MAX_COMMENT = 65_536;
const CUT = '\n\n✂️ This comment was too long. PRWatch cut the end.';

/** Every text that PRWatch posts goes through here. Secrets first, because the second step changes the text. */
function safeToPost(text: string): string {
  const hidden = hideSecrets(text);
  let out = quietMentions(hidden);
  // Cut before the second step, because a cut can turn code into normal text.
  for (let keep = 60_000; out.length > MAX_COMMENT; keep -= 10_000) {
    out = quietMentions(hidden.slice(0, keep)) + CUT;
  }
  return out;
}

/** The temporary folder is shared, so another user could read the text, or make a file with a known name first. */
async function withPrivateFile(text: string, use: (file: string) => Promise<unknown>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-'));
  try {
    const file = path.join(dir, 'body');
    await fs.writeFile(file, text, { mode: 0o600 });
    await use(file);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** The local branch to compare a PR with. The prompts name it. */
export const DIFF_BASE = 'prwatch-base';

export class GitHubForge implements ForgeAdapter {
  name = 'github';

  constructor(private exec: Exec = defaultExec) {}

  private login?: Promise<string>;
  /** Where each cloned commit is, for localDiff. */
  private clones = new Map<string, string>();
  /** The branch that each listed PR targets, for clone. */
  private targets = new Map<string, string>();

  /** The gh user prwatch posts as, looked up once; a failed lookup is retried next call. */
  private viewer(): Promise<string> {
    this.login ??= this.exec('gh', ['api', 'user', '--jq', '.login']).then(
      ({ stdout }) => stdout.trim(),
      (e) => { this.login = undefined; throw e; },
    );
    return this.login;
  }

  async listOpenPRs(repo: string): Promise<PR[]> {
    const { stdout } = await this.exec('gh', [
      'api',
      `repos/${repo}/pulls?state=open&sort=created&direction=desc&per_page=50`,
    ]);
    const raw = JSON.parse(stdout) as Array<{
      number: number; title: string; body: string | null;
      created_at: string; head: { ref: string; sha: string; repo: { full_name: string } | null };
      base: { ref: string; sha: string }; user: { login: string };
    }>;
    for (const p of raw) this.targets.set(`${repo}#${p.number}`, p.base.ref);
    return raw.map((p) => ({
      number: p.number,
      title: p.title,
      body: p.body ?? '',
      createdAt: p.created_at,
      headRef: p.head.ref,
      headSha: p.head.sha,
      baseRef: p.base.ref,
      baseSha: p.base.sha,
      // GitHub names are case-insensitive; the configured repo may not match full_name's case.
      fromFork: p.head.repo?.full_name.toLowerCase() !== repo.toLowerCase(),
      author: p.user.login,
    }));
  }

  async isOpen(repo: string, pr: number): Promise<boolean> {
    const { stdout } = await this.exec('gh', ['api', `repos/${repo}/pulls/${pr}`]);
    return (JSON.parse(stdout) as { state: string }).state === 'open';
  }

  async isConflicting(repo: string, pr: number): Promise<boolean> {
    const { stdout } = await this.exec('gh', ['api', `repos/${repo}/pulls/${pr}`]);
    // mergeable is null while GitHub is still computing it — say no and retry next tick.
    return (JSON.parse(stdout) as { mergeable: boolean | null }).mergeable === false;
  }

  async clone(repo: string, pr: number, dir: string): Promise<string> {
    // A stop in the middle of a job leaves the old clone, and git refuses a folder that is not empty.
    await fs.rm(dir, { recursive: true, force: true });
    await this.exec('gh', ['repo', 'clone', repo, dir, '--', '--depth', '50']);
    // Not `gh pr checkout`: shallow clones are implicitly single-branch, so it
    // cannot create a tracking branch. refs/pull/N/head also covers fork PRs.
    await this.exec('git', ['fetch', '--depth', '50', 'origin', `pull/${pr}/head:prwatch-pr`], {
      cwd: dir,
    });
    await this.exec('git', ['checkout', 'prwatch-pr'], { cwd: dir });
    // May be newer than the PR listing if the author pushed in between.
    const { stdout } = await this.exec('git', ['rev-parse', 'HEAD'], { cwd: dir });
    const head = stdout.trim();
    this.clones.set(head, dir);
    await this.fetchTarget(repo, pr, dir);
    return head;
  }

  /**
   * Point the local branch prwatch-base at the branch that the PR targets. The clone has only the
   * default branch, and too few commits for an old PR, so `git diff` would be wrong or fail.
   */
  private async fetchTarget(repo: string, pr: number, dir: string): Promise<void> {
    const git = (...args: string[]) => this.exec('git', args, { cwd: dir });
    const target = this.targets.get(`${repo}#${pr}`);
    await git('branch', '--force', DIFF_BASE, 'origin/HEAD').catch(() => { /* no default branch */ });
    if (target === undefined) return;
    const branch = `+refs/heads/${target}:refs/heads/${DIFF_BASE}`;
    try {
      await git('fetch', '--depth', '50', 'origin', branch);
      for (const more of ['--deepen=1000', '--unshallow']) {
        if (await git('merge-base', DIFF_BASE, 'HEAD').then(() => true, () => false)) return;
        await git('fetch', more, 'origin', branch, `pull/${pr}/head`);
      }
    } catch {
      // The target branch is gone, or the two have no common commit. Use what the clone has.
    }
  }

  async listCommentsSince(repo: string, since: string): Promise<PRComment[]> {
    // Every page: the caller advances its cursor past what it sees, so a skipped page is lost.
    const { stdout } = await this.exec('gh', [
      'api',
      `repos/${repo}/issues/comments?since=${since}&sort=created&direction=asc&per_page=100`,
      '--paginate', '--jq', '.[]',
    ]);
    const raw = stdout.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as {
      id: number; body?: string; user: { login: string } | null;
      author_association: string; issue_url: string;
    });
    return raw.map((c) => ({
      id: c.id,
      pr: Number(c.issue_url.split('/').pop()),
      body: c.body ?? '',
      author: c.user?.login ?? 'ghost',
      association: c.author_association,
    }));
  }

  async hasMarkerComment(repo: string, pr: number, marker = MARKER): Promise<boolean> {
    return (await this.ownComments(repo, pr)).some((body) => markersOf(body).includes(marker));
  }

  async earlierReviews(repo: string, pr: number, markers = [MARKER]): Promise<string[]> {
    return (await this.ownComments(repo, pr))
      .filter((body) => markers.includes(body.split(/\r?\n/, 1)[0]))
      // Without the markers and the last line, which names PRWatch.
      .map((body) => body.replace(/<!-- prwatch[^>]*-->\n?/g, '').replace(/\n+---\n[^\n]*By \[PRWatch\][^\n]*\s*$/, '').trim())
      .reverse();
  }

  /** Only our own comments count: anyone can post a marker to suppress a review. Oldest first. */
  private async ownComments(repo: string, pr: number): Promise<string[]> {
    const me = await this.viewer();
    // --paginate prints one JSON array per page, which don't join into valid JSON,
    // so --jq emits one comment object per line instead.
    const { stdout } = await this.exec('gh', [
      'api', '--paginate',
      `repos/${repo}/issues/${pr}/comments?per_page=100`,
      '--jq', '.[] | {login: .user.login, body} | @json',
    ]);
    return stdout.split('\n').filter((l) => l.trim() !== '').flatMap((line) => {
      const c = JSON.parse(line) as { login?: string; body?: string };
      return c.login === me && typeof c.body === 'string' ? [c.body] : [];
    });
  }

  async postComment(repo: string, pr: number, body: string): Promise<void> {
    await withPrivateFile(safeToPost(body), (file) =>
      this.exec('gh', ['pr', 'comment', String(pr), '--repo', repo, '--body-file', file]));
  }

  async getDiff(repo: string, baseRef: string, headSha: string): Promise<string> {
    // Not `gh pr diff`: that follows the live head, which may have moved since the clone.
    try {
      const { stdout } = await this.exec('gh', [
        'api', '-H', 'Accept: application/vnd.github.diff', `repos/${repo}/compare/${baseRef}...${headSha}`,
      ]);
      return stdout;
    } catch (e) {
      // GitHub refuses to send a diff with more than 300 files or 20,000 lines.
      const dir = this.clones.get(headSha);
      if (dir === undefined) throw e;
      return this.localDiff(dir, baseRef, headSha).catch(() => { throw e; });
    }
  }

  /** The same diff, made from the clone. */
  private async localDiff(dir: string, base: string, head: string): Promise<string> {
    // The clone is shallow, so the common commit can be missing.
    await this.exec('git', ['fetch', '--unshallow', 'origin'], { cwd: dir }).catch(() => { /* already complete */ });
    await this.exec('git', ['fetch', 'origin', base], { cwd: dir });
    const { stdout } = await this.exec('git', [
      'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', `FETCH_HEAD...${head}`,
    ], { cwd: dir });
    return stdout;
  }

  async postLineComments(
    repo: string, pr: number, comments: LineComment[], headSha: string,
  ): Promise<void> {
    const payload = {
      event: 'COMMENT',
      // Line numbers refer to this commit, the one the agent reviewed.
      commit_id: headSha,
      comments: comments.map((c) => ({
        path: c.path,
        line: c.line,
        side: 'RIGHT',
        ...(c.startLine !== undefined && c.startLine < c.line
          ? { start_line: c.startLine, start_side: 'RIGHT' }
          : {}),
        body: safeToPost(c.body),
      })),
    };
    await withPrivateFile(JSON.stringify(payload), (file) => this.exec('gh', [
      'api', '-X', 'POST', `repos/${repo}/pulls/${pr}/reviews`, '--input', file,
    ]));
  }
}
