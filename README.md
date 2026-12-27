<div align="center">

<img src="https://raw.githubusercontent.com/adisagar2003/PRWatch/main/assets/banner.svg" alt="PRWatch" width="100%" />

<br />

**[Website &amp; docs → prwatch-one.vercel.app](https://prwatch-one.vercel.app)**

<br />

[![release](https://img.shields.io/github/v/release/adisagar2003/PRWatch?style=flat-square&color=2ea8ff&labelColor=04070c&logo=github)](https://github.com/adisagar2003/PRWatch/releases)
[![license](https://img.shields.io/badge/license-MIT-ff3b30?style=flat-square&labelColor=04070c)](#license)
[![node](https://img.shields.io/badge/node-%E2%89%A520-2ea8ff?style=flat-square&labelColor=04070c&logo=node.js&logoColor=79e6ff)](https://nodejs.org)
[![agents](https://img.shields.io/badge/agents-claude%20%7C%20codex%20%7C%20opencode-79e6ff?style=flat-square&labelColor=04070c)](#prerequisites)
[![CI cost](https://img.shields.io/badge/CI%20cost-%240.00-ff3b30?style=flat-square&labelColor=04070c)](#why)

</div>

---

Review your own pull requests with the AI agent you **already pay for** — locally, with zero CI cost.

prwatch is a small daemon + TUI (terminal user interface — a keyboard-driven app that runs in your terminal). You pick GitHub repos to watch; whenever a **new** PR is opened, prwatch shallow-clones it, runs your local agent (Claude Code, Codex, or OpenCode) against a review rubric, and posts one structured review comment on the PR. Temp clones are always deleted afterward.

<img src="https://raw.githubusercontent.com/adisagar2003/PRWatch/main/assets/flow.svg" alt="new PR → shallow clone → your agent runs the rubric → one review comment → clone deleted" width="100%" />

## Why

|  | |
|---|---|
| 💸 **Zero CI cost** | Nothing runs in GitHub Actions. The review happens on your machine with the agent subscription you already have. |
| 🤖 **Your agent, your rules** | `claude`, `codex`, or `opencode`, auto-detected from your `PATH`. The rubric is a markdown file you own. |
| 🧹 **No backlog, no spam** | Only PRs opened after you start watching. One review per commit pushed — never twice for the same code. Temp clones always deleted. |

## Prerequisites

- Node.js ≥ 20
- `gh` (GitHub CLI), logged in as a user: `gh auth login` (GitHub App / installation tokens aren't supported — prwatch only trusts its markers in comments written by the logged-in user)
- At least one agent CLI: `claude`, `codex`, or `opencode`

## Install

```sh
npm install -g https://github.com/adisagar2003/PRWatch/releases/download/v1.2.0/prwatch-1.2.0.tgz
```

PRWatch ships as a GitHub release. It is not on the npm registry, so install it from this URL. [All releases](https://github.com/adisagar2003/PRWatch/releases)

## Update

1. Run the install command again.
2. Restart the watcher. It has the old code until then. For the service, run `prw service install`. Or stop `prw daemon` and start it again.

If you forget step 2, `prw` and the dashboard tell you.

## Use

```sh
prw                   # TUI: add repos, pick your agent, check status
prw dashboard         # open the local browser dashboard
prw daemon            # start the watcher in the foreground (tmux-friendly)
prw service install   # optional: run at login via launchd/systemd
prw service uninstall # stop it, and do not run at login
prw --help            # list the commands
```

### Local dashboard

Use `prw` and press **r** to choose repositories, then run `prw dashboard`. This separate process reads GitHub through the signed-in `gh` CLI and reads local review history. It works without starting the daemon, and shows **Reviews off** and what to do when new PRs get no review. The page refreshes roughly once a minute. Press Ctrl+C in the terminal to stop it.

The server listens on a random loopback port. Treat its unique URL as private. Pass `--no-open` to print it without launching a browser. No GitHub token goes to the page.

- **Settings → SecurityWatch** controls coverage for future reviews across all watched repositories. Select **Built-in** or **Full** and click **Save changes**. Choose **Off** to disable it. You can also open the same panel from **Security → Change coverage**. The dashboard can change only this local setting. It cannot approve or merge pull requests.
- **Read-only session** means the dashboard cannot write the configuration directory. The panel shows the saved mode and offers a command for the selected mode. In a writable terminal using the same PRWatch home, run `prw dashboard --security full` (v1.1.1+) to save Full and open the dashboard. You can also specify `off` or `builtin`. Omitting the flag keeps your saved setting. This command does not start the watcher or rescan existing PRs.
- **Activity** compares the last 7, 14 or 30 UTC calendar days including today against the preceding window. The line shows daily medians. The headline median uses all eligible merges. Review wait runs from opening to the first submitted non-author review found in the first 20 reviews, including bot reviews. Missing times are excluded. Hover, click or use arrow keys to inspect a date.
- **Open PR health** filters the board by unresolved CI, unresolved security or high/unknown risk. Select a card to see the reason and suggested review.
  - **High** flags sensitive paths such as authentication, permissions, payments, schemas, migrations, infrastructure, CI workflows, credentials and agent instructions. Request human and code owner review.
  - **Unknown** means the file list is incomplete and no visible High trigger matched. This includes PRs over the 100-file query limit. Verify the remaining paths manually.
  - **Low** allows up to 100 added plus deleted lines of recognized documentation and newly added test files, or a single new or modified stylesheet under ui, components or styles. Renames stay out of Low.
  - **Medium** covers other changes, including normal server code, dependency updates and large diffs without sensitive paths. Seek independent review and human sign-off.

  These are path and size estimates. They cannot establish test quality, CSS isolation or runtime impact. SecurityWatch evaluates the diff separately. Review recommendations do not enforce GitHub permissions or approvals.
- **Review jobs** lists each review, and why it failed or was skipped. The reason comes from the watcher log, so an old job can have none.
- **PRWatch review** on a PR page shows what PRWatch did: done, failed, not yet, or none because the PR was opened before the watch. **GitHub approval** is the approval of a person on GitHub.
- **Light and dark** follow your system. Use the sun or moon button to override it. PRWatch remembers the choice in a cookie on `127.0.0.1`.
- **Ready** requires low risk, passing head CI, a clean merge into the default branch and clear full security evidence matching both revisions. Drafts and outstanding review requirements stay out. It is a manual review cue. The dashboard cannot merge or approve PRs.
- **Recently merged** looks for PNG, JPEG, GIF, WebP or MP4 files in `docs/proof/` among the first 100 changed paths. It fetches matching media at the merge commit through `gh`, up to 16 MiB. The GitHub link is available even without media.

Each repository query stops after 600 PRs per state ordered by update time. Partial results and inaccessible repositories show a warning. Local evidence is limited to the most recent 500 jobs. Changing a base or head revision invalidates previous security evidence.

### TUI keys

The dashboard shows health and what the daemon is doing up top, and your recent reviews below.

| Key | Does |
|---|---|
| `↑` `↓` | Move through reviews |
| `⏎` | Open the selected PR in your browser |
| `l` | Switch between reviews and the daemon log |
| `r` / `a` / `i` | Repos, agent, service: install or remove |
| `c` | Turn conflict auto-fix on or off |
| `s` | Cycle security checks through off, builtin and full |
| `q` | Quit |

<img width="1502" alt="prwatch TUI" src="https://github.com/user-attachments/assets/4c1b8abc-f259-4fc9-955a-3e49e5c229df" />

Only PRs opened **after** you start watching a repo are reviewed — no backlog spam. Each PR is reviewed when it opens, then **re-reviewed after each push**, covering only the new commits (turn off with `"reReviewOnPush": false`). The agent also gets its earlier reviews, to say what is fixed and what is still open. With security off, a push that only brings in the base branch ("Update branch", or a rebase) is not reviewed again. If the review of a commit fails 3 times, prwatch stops until the next push. Every comment carries hidden `<!-- prwatch -->` and `<!-- prwatch head=SHA -->` markers, so running twice can't post a second review of the same commit. With security off, prwatch skips its own conflict-resolution commits. With security enabled and re-review on push active, it checks them on the next poll.

## Security review

Open **Settings → SecurityWatch** on the local dashboard, press **s** in the terminal UI or set `security` in `~/.prwatch/config.json`. The daemon reads the setting on its next poll. It applies to new review jobs. Changing modes does not rescan old reviews.

| Mode | Coverage |
|---|---|
| `off` | Default. Keeps the original review workflow. |
| `builtin` | Checks the full PR diff for possible secrets, unsafe workflow settings, dependency and agent configuration changes, and risky code patterns. No extra model call. |
| `full` | Adds Gitleaks, Semgrep and OSV-Scanner for applicable files, plus a separate security review with the selected agent. Install the scanner binaries on the daemon's PATH. Semgrep uses `p/default`. External scanners may need network access. |

PRWatch runs the internal SecurityWatch module in the existing review job. It uses the same checkout and posts a single summary. The security section lists findings, scanner coverage, and the reviewed revision. It checks the full diff on every re-review, even when the general reviewer sees only new commits.

**Block** means critical or high findings. **Needs fixes** means medium findings. **Incomplete** (PARTIAL in the TUI) means the selected checks could not finish, including a missing applicable scanner, an unscanned binary, or an invalid security response. A known blocker takes precedence over incomplete coverage. **Clear** applies only to the selected checks on the recorded revision. Verdicts are advisory. This feature does not merge, enforce branch protection, or grant GitHub permissions.

The full security pass uses Claude with the Read tool or Codex in read-only mode in a temporary directory with the diff. It can use an additional agent call per review. OpenCode lacks an enforced read-only adapter, so the dedicated pass is unavailable and coverage is incomplete. Scanner and security-agent processes receive a reduced environment and still run as your OS user. Use CLI sign-in and run only on a machine and repositories appropriate for your agent permissions. Regular reviews and chat use the same limits. Conflict resolution can still write files.

## Configuration

`~/.prwatch/config.json`. The TUI writes it; editing by hand is fine.

```json
{
  "repos": ["adisagar2003/PRWatch"],
  "agent": "claude",
  "pollIntervalMinutes": 3,
  "agentTimeoutMinutes": 10,
  "notifications": true,
  "autoResolveConflicts": false,
  "reReviewOnPush": true,
  "security": "off",
  "profile": "chill"
}
```

If you write a name wrong, such as `securty`, PRWatch ignores that setting and tells you the correct name.

| Key | Default | Notes |
|---|---|---|
| `repos` | `[]` | Array of `owner/name` strings. |
| `agent` | `"claude"` | One of `claude`, `codex`, `opencode`. |
| `pollIntervalMinutes` | `3` | How often open PRs are listed. |
| `agentTimeoutMinutes` | `10` | Hard timeout per review; the agent process is killed past it. |
| `autoResolveConflicts` | `false` | Off by default — it pushes commits. See [Auto-resolving merge conflicts](#auto-resolving-merge-conflicts). |
| `reReviewOnPush` | `true` | After the first review, review again whenever the author pushes, scoped to the commits since the last review. Pushes between polls are batched into one re-review. |
| `notifications` | `true` | Desktop notification when a review is posted, or when one is abandoned after its retries (macOS `osascript`, Linux `notify-send`; no-op elsewhere). Set to `false` on headless machines. |
| `security` | `off` | Choose `builtin` or `full` for an independent [security review](#security-review) in the same comment. |
| `lineComments` | `false` | Also post issues as comments on the changed lines, with one-click **suggested fixes**. The summary comment is unchanged. PRWatch compares the agent's copy of the code with the diff, and corrects a wrong line number or removes the fix. Comments on lines outside the diff are dropped. |
| `profile` | `"chill"` | How much the review reports: `quiet` (Critical/Major only), `chill` (the rubric as written), `assertive` (minor issues too). Applies on top of any rubric, including repo overrides. |
| `chat` | `false` | Answer `@prwatch …` questions in PR comments. See [Chat](#chat). |

## Auto-resolving merge conflicts

Off by default. Turn it on with `c` in the TUI, or `"autoResolveConflicts": true`.

Each tick, for every watched PR GitHub reports as conflicting, prwatch clones it, merges the base
branch, hands the conflicted files to your agent, and — only if no conflict markers survive and git
reports nothing unresolved — commits the merge and pushes it to the PR branch.

It gives up (and notifies) after 3 failed attempts on a given head commit — a new push from the PR
author earns a fresh 3 — and skips PRs from forks, which you cannot push to. Conflicts git can't mark up — binary files, or one side deleting a file the other edited — are never auto-resolved; prwatch gives up and notifies you. **This writes to other
people's branches**: the merge commit is authored by `PRWatch`, and a bad automated resolution is a
real way to lose someone's changes. Leave it off for repos with outside contributors.

## Rubric

The default rubric lives at `~/.prwatch/rubric.md` — edit it freely.
A repo can override it by committing `.prwatch/rubric.md` at its root. The override is read from the repo's **default branch**, never from the PR being reviewed, so a PR can't rewrite the rules its own review follows.

Every review opens with a **🎯 Merge Confidence** rating (High 🟢 / Medium 🟡 / Low 🔴,
set by the issues found) and a **🧭 Review Order** Mermaid diagram showing which
files to read first, colored red where 🔥 Critical or ⚠️ Major issues were found. GitHub draws the diagram
inside the comment.

An un-edited `~/.prwatch/rubric.md` is upgraded to the new default automatically.
If you edited yours (or use a repo override), copy the *Merge confidence* and
*Review order diagram* sections from `DEFAULT_RUBRIC` in
[`src/rubric.ts`](./src/rubric.ts) to get them.

## Learnings

Stop prwatch re-flagging things your team already decided. Write them as markdown bullets in:

- `.prwatch/learnings.md` committed on the repo's default branch (shared with the team), and/or
- `~/.prwatch/learnings.md` (yours, applies to every repo).

```md
- Default exports are fine in `src/pages/`.
- We intentionally swallow errors in `telemetry.ts`.
```

Both are added to every review prompt (repo first, each capped at 4,000 characters). Like the rubric override, the repo file comes from the default branch: a PR that adds or edits it doesn't change its own review.

## Chat

Off by default. Turn it on with `"chat": true`.

Tag `@prwatch` in a comment on any open PR in a watched repo and prwatch replies with your agent's answer at the next poll. The agent gets its review and its earlier answers on this PR, so you can ask about them:

> @prwatch why does `retry()` not need a timeout here?

- Only repo **owners, members and collaborators** get answers, so strangers on a public repo can't run your agent. Note "members" means anyone in the repo's org, and collaborators include read-only ones.
- Only comments written after chat was switched on are answered. Each comment is answered once; a failed answer isn't retried, so tag again.
- The agent runs against a fresh clone of the PR with the same CLI flags as a review. Claude and Codex can only read (see [Security](#security)). OpenCode has no read-only mode.

## Security

Watching a public repo means running your agent against untrusted input: the PR title/body, and the PR's own files (which can include agent-instruction files like `CLAUDE.md` that an attacker committed to influence your agent). Recommendations:

- Only watch repos you trust, or ones where you review PRs from trusted contributors only.
- Reviews and chat run Claude with the Read tool only and Codex in its read-only sandbox. Both ignore environment variables such as `GH_TOKEN` and `ANTHROPIC_API_KEY`, so sign in with the CLI. They do get your proxy, certificate and sign-in folder settings, such as `HTTPS_PROXY` and `CODEX_HOME`. Claude also ignores settings and hooks from the PR.
- These limits do not apply to OpenCode or to automatic conflict resolution. A read-only agent can still read your files. This is not an OS sandbox.
- Run the agent with restrictive permission settings (e.g. no auto-approve of shell/network tools) when watching third-party repos.

prwatch fences the PR title/description inside `<untrusted-pr-content>` tags in the prompt sent to your agent, but this cannot prevent an agent from reading attacker-added files in the checkout itself — that mitigation must come from your agent's own permission model.

Before PRWatch posts a comment, it removes secrets in common formats, such as private keys and GitHub, AWS, Google or OpenAI tokens. It also removes a random-looking value (16 characters or more) next to a name such as `password` or `token`. It cannot find encoded secrets, short passwords or passwords made of words.

In a very big PR, PRWatch reads the first 20,000 characters of the description, and cuts the end of a comment that is too long for GitHub.

A posted comment does not notify people or teams. PRWatch puts an invisible character after the `@` in a name, but not in code.

prwatch's own settings files (`.prwatch/rubric.md`, `.prwatch/learnings.md`) are read from the default branch, not the PR checkout, so a PR can't edit them to change its review or symlink them to a local secret.

## State

Everything lives in `~/.prwatch/`:

| Path | Contents |
|---|---|
| `config.json` | Watched repos, agent, intervals. |
| `state.json` | Watch start times and the reviewed-PR ledger. |
| `rubric.md` | Your default review rubric. |
| `logs/daemon.log` | Poll, review, and post activity — first place to look. |
| `cache/` | Temp shallow clones. Empty between reviews. |
| `daemon.sock` | Shows that a watcher is running. Only one can run at a time. |

## Finding repos to watch

If you installed prwatch, the TUI has this built in: **Repos → add a repo** fuzzy-searches your GitHub repos live (type to filter, enter to add) — no extra tools needed.

### `repo-find.sh` (source checkout only)

There's also a standalone shell helper for use outside the TUI. It is **not bundled in the npm package** — it only ships in a source checkout of this repo (`git clone`). Requires `gh` (logged in) and `fzf`.

```sh
./repo-find.sh          # pick a repo, print its URL
./repo-find.sh open     # pick a repo, open it in the browser
./repo-find.sh clone    # pick a repo, clone it into the current folder
./repo-find.sh view     # pick a repo, show its details in the terminal
```

A live preview pane shows `gh repo view` details for whatever you're hovering. The repo list is cached for 10 minutes under `${XDG_CACHE_HOME:-~/.cache}/prwatch/` so repeat runs are fast. Fetches up to 300 repos by default — raise it with `REPO_LIMIT=500 ./repo-find.sh`.

## Development

```sh
npm install
npm run dev         # run the TUI from source
npm run typecheck
npm test
```

Manual end-to-end walkthrough: [`docs/e2e.md`](./docs/e2e.md). The website lives in [`web/`](./web) and deploys to Vercel as a static page.

## License

MIT

<div align="center">
<sub><a href="https://prwatch-one.vercel.app">prwatch-one.vercel.app</a> · <a href="https://github.com/adisagar2003/PRWatch/releases">releases</a> · <a href="https://github.com/adisagar2003/PRWatch/issues">issues</a></sub>
</div>
