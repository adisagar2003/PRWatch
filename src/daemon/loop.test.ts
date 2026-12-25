import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defaultGit } from './git.js';
import { tick } from './loop.js';
import { ensureRepoState, MAX_ATTEMPTS, type State } from '../state.js';
import { DEFAULT_CONFIG, type Config } from '../config.js';
import type { ForgeAdapter, PR } from '../forge/types.js';
import { SignedOutError, type AgentAdapter } from '../agents/index.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-test-'));
  process.env.PRWATCH_HOME = tmp;
});

afterEach(async () => {
  delete process.env.PRWATCH_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});

const LONG_REVIEW = 'Verdict: APPROVE. '.repeat(10);

const mkPr = (n: number, createdAt: string): PR => ({
  number: n, title: `PR ${n}`, body: '', createdAt,
  headRef: 'b', headSha: 'sha1', baseRef: 'main', fromFork: false, author: 'adi',
});

function fakeForge(prs: PR[]): ForgeAdapter {
  return {
    name: 'fake',
    listOpenPRs: async () => prs,
    getDiff: async () => '',
    postLineComments: vi.fn(async () => {}),
    listCommentsSince: async () => [],
    isOpen: async () => true,
    isConflicting: async () => false,
    clone: async (_r, n, dir) => {
      await fs.mkdir(dir, { recursive: true });
      return prs.find((p) => p.number === n)!.headSha;
    },
    hasMarkerComment: async () => false,
    earlierReviews: async () => [],
    postComment: vi.fn(async () => {}),
  };
}

const okAgent: AgentAdapter = {
  name: 'claude', hasAuthCheck: false, isInstalled: async () => true,
  checkAuth: async () => 'unknown', review: async () => LONG_REVIEW,
};

function makeDeps(
  forge: ForgeAdapter, agent: AgentAdapter, state: State, over: Partial<Config> = {},
) {
  ensureRepoState(state, 'a/b', new Date('2026-07-21T00:00:00Z'));
  return {
    forge, agent, state,
    notify: vi.fn(),
    config: { ...DEFAULT_CONFIG, repos: ['a/b'], ...over },
    saveState: vi.fn(async () => {}),
    cacheRoot: path.join(tmp, 'cache'),
    log: () => {},
    now: () => new Date('2026-07-23T00:00:00Z'),
  };
}

describe('the first check of a repo', () => {
  // The fake clock says 2026-07-23T00:00:00Z.
  const first = (prs: PR[], previousPollAt?: string) => {
    const log = vi.fn();
    const deps = {
      ...makeDeps(fakeForge(prs), okAgent, { lastTickAt: null, repos: {} }),
      state: { lastTickAt: null, repos: {} } as State, log,
      previousPollAt: previousPollAt === undefined ? undefined : new Date(previousPollAt),
    };
    return { deps, log, lines: () => log.mock.calls.map(([m]) => m).filter((m) => m.includes('open before')) };
  };

  it('reviews a PR that was opened after the user added the repo to a running watcher', async () => {
    const { deps, lines } = first([mkPr(1, '2026-07-22T23:58:00Z')], '2026-07-22T23:57:00Z');
    await tick(deps);
    expect(deps.state.repos['a/b'].reviewed).toEqual([1]);
    expect(lines()).toEqual([]);
  });

  it('says once that older PRs get no review', async () => {
    const { deps, lines } = first(
      [mkPr(1, '2026-07-01T00:00:00Z'), mkPr(2, '2026-07-22T23:56:00Z')], '2026-07-22T23:57:00Z');
    await tick(deps);
    await tick(deps);
    expect(deps.forge.postComment).not.toHaveBeenCalled();
    expect(lines()).toEqual(['a/b: 2 PRs were open before, so they get no review. Open a new PR to get one.']);
  });

  it('starts from now when the watcher just started, so there is no backlog', async () => {
    const { deps, lines } = first([mkPr(1, '2026-07-22T23:58:00Z')]);
    await tick(deps);
    expect(deps.forge.postComment).not.toHaveBeenCalled();
    expect(lines()).toEqual(['a/b: 1 PR was open before, so it gets no review. Open a new PR to get one.']);
  });

  it('does not change the start time of a repo that it knows', async () => {
    const { deps } = first([], '2026-07-22T23:57:00Z');
    deps.state.repos['a/b'] = { watchStartedAt: '2026-07-01T00:00:00.000Z', reviewed: [], failed: [], retries: {} };
    await tick(deps);
    expect(deps.state.repos['a/b'].watchStartedAt).toBe('2026-07-01T00:00:00.000Z');
  });
});

describe('a signed-out agent', () => {
  const signedOut: AgentAdapter = { ...okAgent, review: async () => { throw new SignedOutError('claude'); } };

  it('stops the poll and keeps the attempts of each PR', async () => {
    const forge = fakeForge([mkPr(1, '2026-07-22T00:00:00Z'), mkPr(2, '2026-07-22T00:00:00Z')]);
    const state: State = { lastTickAt: null, repos: {} };
    for (let i = 0; i < MAX_ATTEMPTS + 1; i++) {
      await expect(tick(makeDeps(forge, signedOut, state))).rejects.toThrow(/claude is signed out/);
    }
    expect(state.active).toBeNull();
    expect(state.history ?? []).toEqual([]);
    expect(state.repos['a/b'].failed).toEqual([]);

    await tick(makeDeps(forge, okAgent, state));
    expect(state.repos['a/b'].reviewed).toEqual([1, 2]);
  });

  it('answers a chat question after you sign in', async () => {
    const forge = fakeForge([mkPr(1, '2026-07-01T00:00:00Z')]);
    forge.listCommentsSince = async () => [
      { id: 7, pr: 1, author: 'adi', association: 'OWNER', body: '@prwatch why?' },
    ] as Awaited<ReturnType<ForgeAdapter['listCommentsSince']>>;
    const state: State = { lastTickAt: null, repos: {} };
    ensureRepoState(state, 'a/b', new Date('2026-07-21T00:00:00Z')).chatSince = '2026-07-21T00:00:00Z';
    await expect(tick(makeDeps(forge, signedOut, state, { chat: true }))).rejects.toThrow(/signed out/);
    expect(forge.postComment).not.toHaveBeenCalled();
    await tick(makeDeps(forge, okAgent, state, { chat: true }));
    expect(forge.postComment).toHaveBeenCalledTimes(1);
  });
});

describe('tick', () => {
  it('reviews only new PRs and records them in the ledger', async () => {
    const forge = fakeForge([mkPr(1, '2026-07-20T00:00:00Z'), mkPr(2, '2026-07-22T00:00:00Z')]);
    const state: State = { lastTickAt: null, repos: {} };
    const deps = makeDeps(forge, okAgent, state);
    await tick(deps);
    expect(forge.postComment).toHaveBeenCalledTimes(1);
    expect(state.repos['a/b'].reviewed).toEqual([2]);
    expect(state.lastTickAt).toBe('2026-07-23T00:00:00.000Z');
    expect(deps.saveState).toHaveBeenCalled();
  });

  it('records a failure without crashing the tick', async () => {
    const forge = fakeForge([mkPr(3, '2026-07-22T00:00:00Z')]);
    const badAgent: AgentAdapter = {
      name: 'claude', isInstalled: async () => true,
      review: async () => { throw new Error('boom'); },
    };
    const state: State = { lastTickAt: null, repos: {} };
    await tick(makeDeps(forge, badAgent, state));
    expect(state.repos['a/b'].reviewed).toEqual([]);
    expect(state.repos['a/b'].retries['3']).toBe(1);
  });

  it('survives a forge listing error and still stamps lastTickAt', async () => {
    const forge = fakeForge([]);
    forge.listOpenPRs = async () => { throw new Error('rate limited'); };
    const state: State = { lastTickAt: null, repos: {} };
    await tick(makeDeps(forge, okAgent, state));
    expect(state.lastTickAt).toBe('2026-07-23T00:00:00.000Z');
  });

  it('sends a desktop notification naming the PR when a review is posted', async () => {
    const forge = fakeForge([mkPr(7, '2026-07-22T00:00:00Z')]);
    const state: State = { lastTickAt: null, repos: {} };
    const deps = makeDeps(forge, okAgent, state);
    await tick(deps);
    expect(deps.notify).toHaveBeenCalledWith('PRWatch', expect.stringContaining('a/b#7'));
    expect(deps.notify).toHaveBeenCalledWith('PRWatch', expect.stringContaining('posted'));
  });

  it('notifies once a PR is given up on, not on every retryable failure', async () => {
    const forge = fakeForge([mkPr(8, '2026-07-22T00:00:00Z')]);
    const badAgent: AgentAdapter = {
      name: 'claude', isInstalled: async () => true,
      review: async () => { throw new Error('boom'); },
    };
    const state: State = { lastTickAt: null, repos: {} };
    const deps = makeDeps(forge, badAgent, state);

    await tick(deps);
    expect(deps.notify).not.toHaveBeenCalled(); // retry still pending — log only

    for (let i = 1; i < MAX_ATTEMPTS; i++) await tick(deps);
    expect(deps.notify).toHaveBeenCalledTimes(1);
    expect(deps.notify).toHaveBeenCalledWith('PRWatch', expect.stringContaining('failed'));
  });

  it('stays silent when notifications are disabled in config', async () => {
    const forge = fakeForge([mkPr(9, '2026-07-22T00:00:00Z')]);
    const state: State = { lastTickAt: null, repos: {} };
    const deps = makeDeps(forge, okAgent, state, { notifications: false });
    await tick(deps);
    expect(deps.notify).not.toHaveBeenCalled();
  });

  describe('chat', () => {
    const mention = (id: number) => ({
      id, pr: 1, body: '@prwatch explain', author: 'tm', association: 'OWNER',
    });
    const clock = (iso: string) => () => new Date(iso);

    it('never reads comments while chat is off', async () => {
      const forge = fakeForge([]);
      const list = vi.fn(async () => []);
      forge.listCommentsSince = list;
      await tick(makeDeps(forge, okAgent, { lastTickAt: null, repos: {} }));
      expect(list).not.toHaveBeenCalled();
    });

    it('first tick only sets a baseline, later ticks answer new mentions once', async () => {
      const state: State = { lastTickAt: null, repos: {} };
      const pr = mkPr(1, '2026-07-20T00:00:00Z'); // predates the watch: chat still works
      const forge = fakeForge([pr]);
      const since: string[] = [];
      forge.listCommentsSince = async (_r, s) => { since.push(s); return [mention(5)]; };

      const d1 = { ...makeDeps(forge, okAgent, state, { chat: true }), now: clock('2026-07-23T00:00:00Z') };
      await tick(d1);
      expect(since).toEqual([]);
      expect(state.repos['a/b'].chatSince).toBe('2026-07-23T00:00:00.000Z');

      const d2 = { ...makeDeps(forge, okAgent, state, { chat: true }), now: clock('2026-07-23T00:03:00Z') };
      await tick(d2);
      await tick(d2); // same comment returned again: cursor stops a second reply
      // One minute of overlap so a comment landing mid-tick isn't missed.
      expect(since[0]).toBe('2026-07-22T23:59:00.000Z');
      expect(forge.postComment).toHaveBeenCalledTimes(1);
      expect(state.repos['a/b'].chatCursor).toBe(5);
    });

    it('baselines at tick start, so mentions made during a long review are not swallowed', async () => {
      const state: State = { lastTickAt: null, repos: {} };
      let t = Date.parse('2026-07-23T00:00:00Z');
      const slowAgent: AgentAdapter = { ...okAgent, review: async () => { t += 10 * 60_000; return LONG_REVIEW; } };
      const deps = { ...makeDeps(fakeForge([mkPr(2, '2026-07-22T00:00:00Z')]), slowAgent, state, { chat: true }), now: () => new Date(t) };
      await tick(deps);
      expect(state.repos['a/b'].chatSince).toBe('2026-07-23T00:00:00.000Z');
    });
  });
});

describe('tick conflict resolution', () => {
  const fresh = (over: Partial<ForgeAdapter>) => {
    const forge = { ...fakeForge([mkPr(1, '2026-07-22T00:00:00Z')]), ...over };
    return forge as ForgeAdapter;
  };

  it('never asks about conflicts while autoResolveConflicts is off', async () => {
    const isConflicting = vi.fn(async () => true);
    const state: State = { lastTickAt: null, repos: {} };
    await tick(makeDeps(fresh({ isConflicting }), okAgent, state));
    expect(isConflicting).not.toHaveBeenCalled();
  });

  it('checks conflicts and records a failed attempt when enabled', async () => {
    const isConflicting = vi.fn(async () => true);
    const state: State = { lastTickAt: null, repos: {} };
    // clone() makes an empty dir, so the merge blows up — the point is the wiring.
    await tick(makeDeps(fresh({ isConflicting }), okAgent, state, { autoResolveConflicts: true }));
    expect(isConflicting).toHaveBeenCalledWith('a/b', 1);
    expect(state.repos['a/b'].conflictAttempts).toEqual({ '1@sha1': 1 });
  });

  it('re-reviews a PR after the author pushes, scoped to the commits since', async () => {
    const state: State = { lastTickAt: null, repos: {} };
    const pr = mkPr(1, '2026-07-22T00:00:00Z');
    const forge = fakeForge([pr]);
    let prompt = '';
    const agent = { ...okAgent, review: async (o: { prompt: string }) => { prompt = o.prompt; return LONG_REVIEW; } };
    await tick(makeDeps(forge, agent, state));
    pr.headSha = 'sha2';
    await tick(makeDeps(forge, agent, state));
    expect(forge.postComment).toHaveBeenCalledTimes(2);
    expect(prompt).toContain('git diff sha1 HEAD');
    expect(state.repos['a/b'].reviewedHeads).toEqual({ '1': 'sha2' });
  });

  it('records the head the clone actually reviewed, not the stale listing one', async () => {
    const state: State = { lastTickAt: null, repos: {} };
    const forge = fakeForge([mkPr(1, '2026-07-22T00:00:00Z')]);
    forge.clone = async (_r, _p, dir) => { await fs.mkdir(dir, { recursive: true }); return 'sha2'; };
    await tick(makeDeps(forge, okAgent, state));
    expect(state.repos['a/b'].reviewedHeads).toEqual({ '1': 'sha2' });
  });

  it('does not re-review with reReviewOnPush off', async () => {
    const state: State = { lastTickAt: null, repos: {} };
    const pr = mkPr(1, '2026-07-22T00:00:00Z');
    const forge = fakeForge([pr]);
    await tick(makeDeps(forge, okAgent, state, { reReviewOnPush: false }));
    pr.headSha = 'sha2';
    await tick(makeDeps(forge, okAgent, state, { reReviewOnPush: false }));
    expect(forge.postComment).toHaveBeenCalledTimes(1);
  });

  it('upgrading from a SHA-less ledger pins the current head instead of re-reviewing', async () => {
    const state: State = { lastTickAt: null, repos: {} };
    const forge = fakeForge([{ ...mkPr(1, '2026-07-22T00:00:00Z'), headSha: 'sha9' }]);
    const deps = makeDeps(forge, okAgent, state);
    state.repos['a/b'].reviewed = [1];
    await tick(deps);
    expect(forge.postComment).not.toHaveBeenCalled();
    expect(state.repos['a/b'].reviewedHeads).toEqual({ '1': 'sha9' });
  });

  describe('job history', () => {
    it('marks the review live while it runs, then records how it ended', async () => {
      const forge = fakeForge([mkPr(9, '2026-07-22T00:00:00Z')]);
      const state: State = { lastTickAt: null, repos: {} };
      let seenActive: unknown;
      const agent: AgentAdapter = { ...okAgent, review: async () => { seenActive = structuredClone(state.active); return LONG_REVIEW; } };
      await tick(makeDeps(forge, agent, state));
      expect(seenActive).toMatchObject({ repo: 'a/b', pr: 9, kind: 'review', rereview: false });
      expect(state.active).toBeNull();
      expect(state.history).toHaveLength(1);
      expect(state.history![0]).toMatchObject({ repo: 'a/b', pr: 9, kind: 'review', outcome: 'posted', author: 'adi' });
    });

    it('records failures too', async () => {
      const forge = fakeForge([mkPr(4, '2026-07-22T00:00:00Z')]);
      const badAgent: AgentAdapter = { ...okAgent, review: async () => { throw new Error('boom'); } };
      const state: State = { lastTickAt: null, repos: {} };
      await tick(makeDeps(forge, badAgent, state));
      expect(state.history![0]).toMatchObject({ pr: 4, outcome: 'failed' });
    });
  });
});

describe('security in the review job', () => {
  const fresh = (): State => ({ lastTickAt: null, repos: {} });
  function setup() {
    const pr = { ...mkPr(7, '2026-07-22T00:00:00Z'), baseSha: 'base1' };
    const forge = fakeForge([pr]);
    forge.getDiff = vi.fn(async () =>
      'diff --git a/key b/key\n--- a/key\n+++ b/key\n@@ -0,0 +1 @@\n+-----BEGIN PRIVATE KEY-----\n');
    const clone = vi.spyOn(forge, 'clone');
    return { pr, forge, clone, deps: makeDeps(forge, okAgent, fresh(), { security: 'builtin' }) };
  }
  it('runs once on the cloned head and publishes a single comment with an independent verdict', async () => {
    const { forge, clone, deps } = setup();
    await tick(deps);
    await tick(deps);
    expect(clone).toHaveBeenCalledTimes(1);
    expect(forge.getDiff).toHaveBeenCalledWith('a/b', 'base1', 'sha1');
    expect(forge.postComment).toHaveBeenCalledTimes(1);
    const body = vi.mocked(forge.postComment).mock.calls[0][2];
    expect(body).toContain(LONG_REVIEW.trim());
    expect(body).toContain('Security: Block');
    expect(body).not.toContain('BEGIN PRIVATE KEY');
    expect(deps.state.history?.[0].security).toMatchObject({
      headSha: 'sha1', baseSha: 'base1', verdict: 'block', ran: ['builtin'], counts: { critical: 1 },
    });
    expect(await fs.readdir(deps.cacheRoot)).toEqual([]);
  });
  it('checks the full diff again after a push, even for an incremental review', async () => {
    const { pr, forge, deps } = setup();
    await tick(deps);
    pr.headSha = 'sha2';
    await tick(deps);
    expect(forge.getDiff).toHaveBeenLastCalledWith('a/b', 'base1', 'sha2');
    expect(deps.state.history?.map(r => r.security?.headSha)).toEqual(['sha1','sha2']);
  });
  it('never calls a missing diff clear or runs an agent against unprepared content', async () => {
    const { forge, deps } = setup();
    forge.getDiff = async () => { throw new Error('private transport detail'); };
    await tick(deps);
    expect(forge.postComment).not.toHaveBeenCalled();
    expect(deps.state.repos['a/b'].retries['7']).toBe(1);
    expect(await fs.readdir(deps.cacheRoot)).toEqual([]);
  });
  it('keeps the existing review path unchanged when off', async () => {
    const { forge, deps } = setup();
    deps.config.security = 'off';
    // A real clone has the default branch, so the diff comes from git and not the API.
    forge.clone = async (_r, _n, dir) => {
      await fs.mkdir(dir, { recursive: true });
      const git = (...args: string[]) => defaultGit(
        ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], dir);
      await git('init', '-q', '-b', 'main');
      await git('commit', '-q', '--allow-empty', '-m', 'base');
      await git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      await git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      return 'sha1';
    };
    await tick(deps);
    expect(forge.postComment).toHaveBeenCalledTimes(1);
    expect(forge.getDiff).not.toHaveBeenCalled();
    expect(deps.state.history?.[0].security).toBeUndefined();
  });
});

it('checks a conflict resolution on the next tick with security enabled', async () => {
  const conflict = await import('./conflict.js');
  const pr = { ...mkPr(9, '2026-07-22T00:00:00Z'), baseSha: 'base1' };
  const forge = fakeForge([pr]);
  forge.getDiff = vi.fn(async () => 'diff --git a/a.ts b/a.ts\n@@ -0,0 +1 @@\n+export const version = 1;\n');
  const deps = makeDeps(forge, okAgent, { lastTickAt: null, repos: {} }, {
    security: 'builtin', autoResolveConflicts: true,
  });
  const resolve = vi.spyOn(conflict, 'runConflictJob').mockImplementationOnce(async (job) => {
    job.onPushed?.('sha1', 'merge2');
    return 'resolved';
  });
  try {
    await tick(deps);
    pr.headSha = 'merge2';
    await tick(deps);
    expect(forge.getDiff).toHaveBeenLastCalledWith('a/b', 'base1', 'merge2');
    expect(deps.state.history?.at(-1)?.security).toMatchObject({ headSha: 'merge2', verdict: 'clear' });
  } finally {
    resolve.mockRestore();
  }
});
