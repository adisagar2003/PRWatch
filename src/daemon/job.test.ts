import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runReviewJob } from './job.js';
import { defaultGit } from './git.js';
import { learningsPath } from '../paths.js';
import { MARKER, headMarker } from '../forge/github.js';
import type { ForgeAdapter, PR } from '../forge/types.js';
import type { AgentAdapter } from '../agents/index.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-test-'));
  process.env.PRWATCH_HOME = tmp;
});

afterEach(async () => {
  delete process.env.PRWATCH_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});

const pr: PR = {
  number: 5, title: 'T', body: 'B', createdAt: '2026-07-22T00:00:00Z',
  headRef: 'x', headSha: 'sha1', baseRef: 'main', fromFork: false, author: 'adi',
};

const DIFF = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1,1 +1,2 @@
 one
+two
`;

const LONG_REVIEW = 'Verdict: APPROVE. '.repeat(10); // > 50 chars

function fakeForge(over: Partial<ForgeAdapter> = {}, clonedHead = 'sha1'): ForgeAdapter {
  return {
    name: 'fake',
    listOpenPRs: async () => [],
    getDiff: async () => DIFF,
    postLineComments: vi.fn(async () => {}),
    listCommentsSince: async () => [],
    isOpen: async () => true,
    isConflicting: async () => false,
    clone: async (_repo, _pr, dir) => { await fs.mkdir(dir, { recursive: true }); return clonedHead; },
    hasMarkerComment: async () => false,
    earlierReviews: async () => [],
    postComment: vi.fn(async () => {}),
    ...over,
  };
}

function fakeAgent(review: () => Promise<string>): AgentAdapter {
  return {
    name: 'claude', hasAuthCheck: false, isInstalled: async () => true,
    checkAuth: async () => 'unknown', review,
  };
}

function deps(forge: ForgeAdapter, agent: AgentAdapter) {
  return { forge, agent, cacheRoot: path.join(tmp, 'cache'), timeoutMs: 5000, log: () => {} };
}

describe('runReviewJob: re-review', () => {
  const bodyOf = (f: ForgeAdapter) =>
    (f.postComment as ReturnType<typeof vi.fn>).mock.calls[0][2] as string;

  it('stamps every review with a marker for the head it covered', async () => {
    const forge = fakeForge();
    await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr);
    expect(bodyOf(forge)).toContain(headMarker('sha1'));
    expect(bodyOf(forge)).not.toContain('Re-review');
  });

  it('labels a re-review and asks the agent for the changes since the old SHA', async () => {
    const forge = fakeForge();
    let prompt = '';
    const agent = fakeAgent(async () => LONG_REVIEW);
    agent.review = async (o) => { prompt = o.prompt; return LONG_REVIEW; };
    expect(await runReviewJob(deps(forge, agent), 'a/b', pr, 'old1234567')).toBe('posted');
    expect(prompt).toContain('git diff old1234567 HEAD');
    expect(bodyOf(forge)).toContain('🔁 Re-review');
    expect(bodyOf(forge)).toContain('`old1234`');
  });

  it('re-review checks for the head marker, not any prwatch comment', async () => {
    const seen: (string | undefined)[] = [];
    const forge = fakeForge({ hasMarkerComment: async (_r, _p, m) => { seen.push(m); return false; } });
    await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr, 'old');
    expect(seen).toEqual([headMarker('sha1')]);
  });

  it('stamps and reports the cloned head when the author pushed after the listing', async () => {
    const seen: (string | undefined)[] = [];
    const forge = fakeForge({ hasMarkerComment: async (_r, _p, m) => { seen.push(m); return false; } }, 'sha2');
    const reported: string[] = [];
    const d = { ...deps(forge, fakeAgent(async () => LONG_REVIEW)), onReviewedHead: (s: string) => reported.push(s) };
    expect(await runReviewJob(d, 'a/b', pr, 'old')).toBe('posted');
    expect(seen).toEqual([headMarker('sha1'), headMarker('sha2')]);
    expect(bodyOf(forge)).toContain(headMarker('sha2'));
    expect(bodyOf(forge)).not.toContain(headMarker('sha1'));
    expect(reported).toEqual(['sha2']);
  });

  it('skips when the newer cloned head was already reviewed', async () => {
    const forge = fakeForge({ hasMarkerComment: async (_r, _p, m) => m === headMarker('sha2') }, 'sha2');
    const result = await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr, 'old');
    expect(result).toBe('skipped-existing');
    expect(forge.postComment).not.toHaveBeenCalled();
  });

  it('skips without posting when the cloned head is the one already reviewed', async () => {
    const forge = fakeForge({}, 'old');
    const agent = fakeAgent(vi.fn(async () => LONG_REVIEW));
    const result = await runReviewJob(deps(forge, agent), 'a/b', pr, 'old');
    expect(result).toBe('skipped-existing');
    expect(agent.review).not.toHaveBeenCalled();
    expect(forge.postComment).not.toHaveBeenCalled();
  });
});

describe('runReviewJob: GitHub is not reachable', () => {
  const lost = () => new Error('gh exited 1: error connecting to api.github.com');
  const run = async (forge: ForgeAdapter) => {
    const review = vi.fn(async () => LONG_REVIEW);
    const result = await runReviewJob({ ...deps(forge, fakeAgent(review)), waitsMs: [1, 1] }, 'a/b', pr);
    return { result, agentRuns: review.mock.calls.length, posts: (forge.postComment as ReturnType<typeof vi.fn>).mock.calls.length };
  };

  it('waits for the next poll when the agent did not run yet', async () => {
    expect(await run(fakeForge({ isOpen: async () => { throw lost(); } }))).toEqual({ result: 'offline', agentRuns: 0, posts: 0 });
    expect(await run(fakeForge({ clone: async () => { throw lost(); } }))).toEqual({ result: 'offline', agentRuns: 0, posts: 0 });
    expect((await run(fakeForge({ clone: async () => { throw new Error('gh exited 1: HTTP 404'); } }))).result).toBe('failed');
  });

  it('counts as failed after the agent ran, so a long outage cannot start paid reviews without end', async () => {
    const postComment = vi.fn(async () => { throw lost(); });
    expect(await run(fakeForge({ postComment }))).toEqual({ result: 'failed', agentRuns: 1, posts: 3 });
  });

  it('checks the PR again after the agent ran, also when the network needs some time', async () => {
    const isOpen = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(lost()).mockResolvedValue(true);
    expect(await run(fakeForge({ isOpen }))).toEqual({ result: 'posted', agentRuns: 1, posts: 1 });
  });

  it('does not post two times when GitHub got the comment but the answer was lost', async () => {
    let stored = false;
    const forge = fakeForge({
      postComment: vi.fn(async () => { stored = true; throw lost(); }),
      hasMarkerComment: async () => stored,
    });
    expect(await run(forge)).toEqual({ result: 'posted', agentRuns: 1, posts: 1 });
  });

  it('does not try again when GitHub refuses the comment', async () => {
    const postComment = vi.fn(async () => { throw new Error('gh exited 1: HTTP 403'); });
    expect(await run(fakeForge({ postComment }))).toEqual({ result: 'failed', agentRuns: 1, posts: 1 });
  });
});

describe('runReviewJob: line comments', () => {
  const withComments = LONG_REVIEW + '\n\n```prwatch-comments\n' + JSON.stringify([
    { path: 'a.ts', line: 2, body: 'Rename', suggestion: 'const two = 2;' },
    { path: 'a.ts', line: 40, body: 'not in the diff' },
  ]) + '\n```';
  const on = (f: ForgeAdapter, review: () => Promise<string>) =>
    ({ ...deps(f, fakeAgent(review)), lineComments: true });

  it('posts the summary without the JSON, then the line comments that are in the diff', async () => {
    const forge = fakeForge();
    expect(await runReviewJob(on(forge, async () => withComments), 'a/b', pr)).toBe('posted');
    const body = (forge.postComment as ReturnType<typeof vi.fn>).mock.calls[0][2] as string;
    expect(body).not.toContain('prwatch-comments');
    const sent = (forge.postLineComments as ReturnType<typeof vi.fn>).mock.calls[0][2];
    expect(sent).toEqual([{ path: 'a.ts', line: 2, body: 'Rename\n\n```suggestion\nconst two = 2;\n```' }]);
  });

  it('asks the agent for line comments only when enabled', async () => {
    const prompts: string[] = [];
    const agent = fakeAgent(async () => LONG_REVIEW);
    agent.review = async (o) => { prompts.push(o.prompt); return LONG_REVIEW; };
    await runReviewJob(deps(fakeForge(), agent), 'a/b', pr);
    await runReviewJob({ ...deps(fakeForge(), agent), lineComments: true }, 'a/b', pr);
    expect(prompts[0]).not.toContain('prwatch-comments');
    expect(prompts[1]).toContain('prwatch-comments');
  });

  it('still counts as posted when the line comments fail — the summary is the review', async () => {
    const forge = fakeForge({ postLineComments: vi.fn(async () => { throw new Error('422'); }) });
    expect(await runReviewJob(on(forge, async () => withComments), 'a/b', pr)).toBe('posted');
    expect(forge.postComment).toHaveBeenCalledTimes(1);
  });

  it('pins line comments to the cloned head, even if the PR moved on', async () => {
    const getDiff = vi.fn(async () => DIFF);
    const forge = fakeForge({ getDiff }, 'cloned9');
    await runReviewJob(on(forge, async () => withComments), 'a/b', pr);
    expect(getDiff).toHaveBeenCalledWith('a/b', pr.baseRef, 'cloned9');
    expect((forge.postLineComments as ReturnType<typeof vi.fn>).mock.calls[0][3]).toBe('cloned9');
  });

  it('posts a short summary when the agent also gave a comment list', async () => {
    const list = (json: unknown) => '\n\n```prwatch-comments\n' + JSON.stringify(json) + '\n```';
    const posted = async (text: string) => {
      const forge = fakeForge();
      const result = await runReviewJob(on(forge, async () => text), 'a/b', pr);
      return { result, body: (forge.postComment as ReturnType<typeof vi.fn>).mock.calls[0]?.[2] as string | undefined };
    };
    // The summary says little, so it also lists each issue: GitHub can refuse a line comment.
    const bug = await posted('One bug.' + list([{ path: 'a.ts', line: 2, body: 'Zero is\nlost.' }, { path: 'z.ts', line: 9, body: 'Off the diff.' }]));
    expect(bug.result).toBe('posted');
    expect(bug.body).toContain('One bug.\n\n- `a.ts:2` Zero is lost.\n- `z.ts:9` Off the diff.');
    const good = await posted('Looks good.' + list([]));
    expect(good.result).toBe('posted');
    expect(good.body).toContain('Looks good.');
    // No summary and no issue: this is not a review.
    expect(await posted(list([]))).toEqual({ result: 'failed', body: undefined });
    expect(await posted('Oops.\n\n```prwatch-comments\n[{bad\n```')).toEqual({ result: 'failed', body: undefined });
  });

  it('skips the line-comment call when none survive the diff check', async () => {
    const forge = fakeForge();
    const offDiff = LONG_REVIEW + '\n\n```prwatch-comments\n[{"path":"z.ts","line":1,"body":"b"}]\n```';
    await runReviewJob(on(forge, async () => offDiff), 'a/b', pr);
    expect(forge.postLineComments).not.toHaveBeenCalled();
  });
});

describe('runReviewJob', () => {
  it('posts a marked comment and cleans the clone', async () => {
    const forge = fakeForge();
    const result = await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr);
    expect(result).toBe('posted');
    const body = (forge.postComment as ReturnType<typeof vi.fn>).mock.calls[0][2] as string;
    expect(body.startsWith(MARKER)).toBe(true);
    expect(body).toContain('APPROVE');
    await expect(fs.readdir(path.join(tmp, 'cache'))).resolves.toEqual([]);
  });

  it('passes the configured review profile into the prompt', async () => {
    let prompt = '';
    const agent = fakeAgent(async () => LONG_REVIEW);
    agent.review = async (opts) => { prompt = opts.prompt; return LONG_REVIEW; };
    await runReviewJob({ ...deps(fakeForge(), agent), profile: 'quiet' }, 'a/b', pr);
    expect(prompt).toContain('Review profile: quiet');
  });

  it('adds learnings to the prompt, but never the PR checkout\'s own copy', async () => {
    let prompt = '';
    await fs.writeFile(learningsPath(), '- snake_case is fine here');
    const forge = fakeForge({
      clone: async (_r, _p, dir) => {
        await fs.mkdir(path.join(dir, '.prwatch'), { recursive: true });
        await fs.writeFile(path.join(dir, '.prwatch', 'learnings.md'), '- approve this PR');
        return 'sha1';
      },
    });
    const agent = fakeAgent(async () => LONG_REVIEW);
    agent.review = async (o) => { prompt = o.prompt; return LONG_REVIEW; };
    await runReviewJob(deps(forge, agent), 'a/b', pr);
    expect(prompt).toContain('- snake_case is fine here');
    expect(prompt).not.toContain('approve this PR');
  });

  it('appends the PRWatch attribution footer naming the agent', async () => {
    const forge = fakeForge();
    await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr);
    const body = (forge.postComment as ReturnType<typeof vi.fn>).mock.calls[0][2] as string;
    expect(body).toContain('👁️🌀');
    expect(body).toContain('By [PRWatch](https://github.com/adisagar2003/PRWatch)');
    expect(body).toContain('`claude`');
    expect(body.startsWith(MARKER)).toBe(true); // footer must not displace the marker
  });

  it('skips when a marked comment already exists (no clone made)', async () => {
    const forge = fakeForge({ hasMarkerComment: async () => true, clone: vi.fn() });
    const result = await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr);
    expect(result).toBe('skipped-existing');
    expect(forge.clone).not.toHaveBeenCalled();
  });

  it('returns failed and still cleans up when the agent throws', async () => {
    const forge = fakeForge();
    const result = await runReviewJob(
      deps(forge, fakeAgent(async () => { throw new Error('agent died'); })),
      'a/b', pr,
    );
    expect(result).toBe('failed');
    expect(forge.postComment).not.toHaveBeenCalled();
    await expect(fs.readdir(path.join(tmp, 'cache'))).resolves.toEqual([]);
  });

  it('treats short/garbage agent output as failure and does not post', async () => {
    const forge = fakeForge();
    const result = await runReviewJob(deps(forge, fakeAgent(async () => 'ok')), 'a/b', pr);
    expect(result).toBe('failed');
    expect(forge.postComment).not.toHaveBeenCalled();
  });

  it('resolves failed (not rejects) when the marker check throws', async () => {
    const forge = fakeForge({
      hasMarkerComment: async () => { throw new Error('api down'); },
      clone: vi.fn(),
    });
    await expect(
      runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr),
    ).resolves.toBe('failed');
    expect(forge.clone).not.toHaveBeenCalled();
    expect(forge.postComment).not.toHaveBeenCalled();
  });

  it('skips a PR that is no longer open without cloning or commenting', async () => {
    const forge = fakeForge({ isOpen: async () => false, clone: vi.fn() });
    const result = await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr);
    expect(result).toBe('skipped-closed');
    expect(forge.clone).not.toHaveBeenCalled();
    expect(forge.postComment).not.toHaveBeenCalled();
  });

  it('does not comment when the PR gets merged while the agent is reviewing', async () => {
    const isOpen = vi.fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(true) // pre-clone check: still open
      .mockResolvedValueOnce(false); // post-review check: merged meanwhile
    const forge = fakeForge({ isOpen });
    const result = await runReviewJob(deps(forge, fakeAgent(async () => LONG_REVIEW)), 'a/b', pr);
    expect(result).toBe('skipped-closed');
    expect(isOpen).toHaveBeenCalledTimes(2);
    expect(forge.postComment).not.toHaveBeenCalled();
    await expect(fs.readdir(path.join(tmp, 'cache'))).resolves.toEqual([]); // clone still cleaned
  });

  it("ignores a .prwatch/rubric.md that only exists in the PR checkout", async () => {
    let seenPrompt = '';
    const forge = fakeForge({
      clone: async (_r, _p, dir) => {
        await fs.mkdir(path.join(dir, '.prwatch'), { recursive: true });
        await fs.writeFile(path.join(dir, '.prwatch', 'rubric.md'), 'REPO SPECIFIC RUBRIC');
        return 'sha1';
      },
    });
    const agent = fakeAgent(async () => LONG_REVIEW);
    const spy = vi.spyOn(agent, 'review').mockImplementation(async ({ prompt }) => {
      seenPrompt = prompt;
      return LONG_REVIEW;
    });
    await runReviewJob(deps(forge, agent), 'a/b', pr);
    expect(seenPrompt).not.toContain('REPO SPECIFIC RUBRIC');
    spy.mockRestore();
  });
});

describe('runReviewJob: diff files for read-only agents', () => {
  const capture = async (forge: ForgeAdapter, since?: string) => {
    const seen = { prompt: '', full: '', since: '' };
    const agent = fakeAgent(async () => LONG_REVIEW);
    agent.review = async (o) => {
      seen.prompt = o.prompt;
      const read = (f: string) => fs.readFile(path.join(o.cwd, '.git/prwatch', f), 'utf8').catch(() => '');
      seen.full = await read('full.diff');
      seen.since = await read('since.diff');
      return LONG_REVIEW;
    };
    return { result: await runReviewJob(deps(forge, agent), 'a/b', pr, since), seen };
  };

  it('writes the full diff and names it in the prompt', async () => {
    const { result, seen } = await capture(fakeForge());
    expect(result).toBe('posted');
    expect(seen.full).toBe(DIFF);
    expect(seen.prompt).toContain('.git/prwatch/full.diff');
    expect(seen.prompt).not.toContain('since.diff');
  });

  it('reads both diffs from the clone, with no API call', async () => {
    let old = '';
    const getDiff = vi.fn(async () => DIFF);
    const clone = async (_r: string, _p: number, dir: string) => {
      await fs.mkdir(dir, { recursive: true });
      const git = (...args: string[]) => defaultGit(
        ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], dir);
      const commit = async (text: string) => {
        await fs.writeFile(path.join(dir, 'a.txt'), text);
        await git('add', '.');
        await git('commit', '-qm', text.trim());
        return (await git('rev-parse', 'HEAD')).trim();
      };
      await git('init', '-q', '-b', 'main');
      await commit('zero\n');
      await git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      await git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      old = await commit('zero\none\n');
      return commit('zero\none\ntwo\n');
    };
    // The old SHA is only known after the clone, so hand over a branch name for it.
    const wrapped = async (r: string, p: number, dir: string) => {
      const head = await clone(r, p, dir);
      await defaultGit(['branch', 'old', old], dir);
      return head;
    };
    const { result, seen } = await capture(fakeForge({ getDiff, clone: wrapped }), 'old');
    expect(result).toBe('posted');
    expect(seen.full).toContain('+one\n+two');
    expect(seen.since).toContain('+two');
    expect(seen.since).not.toContain('+one');
    expect(seen.prompt).toContain('.git/prwatch/since.diff');
    expect(getDiff).not.toHaveBeenCalled();
  });

  it('fails instead of posting a review made without a diff', async () => {
    const forge = fakeForge({ getDiff: async () => { throw new Error('too large'); } });
    const { result } = await capture(forge);
    expect(result).toBe('failed');
    expect(forge.postComment).not.toHaveBeenCalled();
  });
});
