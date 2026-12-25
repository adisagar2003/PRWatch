# Loop playbook

How the improvement loop works. Update this file every 5 cycles, with evidence from [LOG.md](LOG.md).

## Each cycle

1. Read this file, the log, open PRs, CI and new comments. Check that open PRs still merge with `main`. Fix broken work first.
2. Pick one change. Order: security, bugs, review quality, ease of use, new features. At least one of each five cycles starts with a security check, also when no problem is known.
3. Branch `claude/<topic>` from `main`. Reproduce the problem in the real app and save the output. The "before" run must show the bug. Write a failing test and read why it fails. Then write the code. Put a fix where all callers use it.
4. Run `npm run typecheck` and `npm test`. If the change has a flag, use the app with the flag on and off.
5. Look at each picture, and check that the open PRs still merge. Then open a PR with proof in `docs/proof/<topic>/`.
6. Merge when CI passes, unless the owner must decide. If the change conflicts with an open PR, move the change. If that is not possible, update that PR in the same cycle. Check the Vercel deploy.
7. Update the log. If users see the change, also add it to "Next release" in `CHANGELOG.md`.

## The owner decides

Leave the PR open if it changes agent permissions, automatic pushes, stored data or paid services.

## Flags

| Where | Turn on | Add a flag |
|---|---|---|
| Website | `?flags=name` in the URL | Add `data-flag="name" hidden` to the element |
| App | Dashboard → Settings → Beta | Add it to `src/flags.ts` (waits for the app flags PR) |

Flags are off by default. Remove a flag only after the owner approves the feature.

## Working notes

- To find bugs, use the app as a new user. On each page, check that it says what happened and what to do. Then do that, and check that the message goes away. The dashboard keeps its data for 60 seconds, so also press Refresh. Run the commands that a prompt gives, and count the agent runs for each GitHub action. To find security problems, follow the PR text: into the prompt, onto the disk, and out to GitHub.
- Before you add a delete or a retry, find who else uses the same data.
- To test an agent error, use the real CLI with a temporary home folder and a local server that sends the error. Do not use a real login. Use `codex` for this. In the cloud container, `claude` finds the login of the container, also with a temporary home folder (cycle 48).
- Use one git worktree for each branch, and one temporary folder for each test run.
- If a test takes more than a few seconds, measure it. Test the whole text on a screen, not a part of it.
- Test the watcher with `src/daemon/full-review.test.ts`: a fake `gh`, a fake agent and a local Git repo. No login is necessary. Add a case there for each watcher bug. Make the fake like real GitHub: a default branch, other target branches, many repos. Test data must be possible in the real app. Also make each `gh` call fail, as when a laptop sleeps. Also use unusual input: other languages, emoji, long text, control codes, links and renamed files.
- For each rule that skips or stops a review, ask if the PR author can cause it.
- After you find one way around a security check, look for more before you write the fix.
- Users get the package, not the source. When a change adds a file or a dependency, install the result of `npm pack` and use it. Also test the update: run the last release first, and then the new package with the same home folder.
- Compare what the prompts, the README and the website promise with what the code does.
- Limit each browser wait to 4 seconds.
- When you add text to a prompt or a comment, measure the largest total size with `<`, emoji and Japanese text. Test each list with thousands of items.
- For code that several programs run at the same time, also do a stress test with real programs, on the old and the new code.
- A test must wait for the result, not for a fixed time. If CI fails, find the cause before you run it again. Wait for CI for up to 2 minutes.
- `kills the whole process tree on timeout` can fail in the cloud container, but passes in CI. Do not change the test.
- Vercel deploys `web/` only. Read the deploy status with `gh api repos/adisagar2003/PRWatch/deployments`, then open https://prwatch-one.vercel.app.
- Vercel allows 100 deploys a day, and each PR uses two. Do at most one cycle each hour. In cycle 47, the limit stopped the deploys.
- For each new limit on an agent, test what it blocks and also what must still work: a proxy, a certificate, a custom folder.
