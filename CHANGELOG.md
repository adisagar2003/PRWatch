# Next release

PRWatch is safer, loses fewer reviews, and says what to do when something is wrong.

**After the update, restart the watcher.** For the service, run `prw service install`. Or stop `prw daemon` and start it again. Your settings and review history stay the same.

**If your agent uses an API key, sign in first.** PRWatch does not give keys such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` to Claude or Codex. Run `claude` and type `/login`, or run `codex login`.

**Safer**

- **Read-only agents.** In reviews and chat, Claude can only read files, and Codex runs in its read-only mode. Claude ignores settings and hooks from a PR. OpenCode has no read-only mode.
- **Secrets.** PRWatch hides many more types of tokens, keys and passwords before it posts a comment.
- **PR authors.** A PR can no longer stop its own review with a very long description, or look already reviewed. With security on, it cannot hide instructions for the agent behind an unusual file name.
- **PR text.** Text from a PR stays marked as untrusted in the prompt. It cannot send control codes to your terminal.
- **Mentions.** A posted comment does not notify people or teams.
- **Private files.** Other users of your computer cannot read the code, logs and reviews that PRWatch saves.

**Better reviews**

- Each re-review gets the earlier reviews, so the agent can say what is fixed and what is still open.
- The agent sees the correct changes when a PR is old, or does not target the default branch.
- When you ask `@prwatch` a question, the agent also gets its review and its earlier answers. You can ask "why?".
- "Update branch" or a rebase does not start a new review when security is off.
- A very big PR gets a review.
- A one-click fix goes on the correct line. If the place is not clear, the comment has no fix.

**Fewer lost reviews**

- PRWatch waits when the network is down, or when the agent is missing, signed out or at its usage limit. Then it continues.
- When a review fails three times, the next push tries again. Before, the PR never got a review.
- Only one watcher runs at a time, so a PR does not get two reviews.
- A broken settings file or a stop during a review no longer breaks the next run.

**Easier to use**

- `prw`, `prw daemon` and the dashboard say what is wrong and what to do.
- `prw --help` shows all commands. `prw service uninstall` stops the background service.
- You can add any repo by its name or its GitHub link, also a team repo.
- **Review jobs** in the dashboard shows why a job failed or was skipped.
- **Settings → Beta** in the dashboard has switches for new features. The first is **Next PR**: it shows the one PR to look at next. It is off by default.
- After an update, PRWatch tells you if the watcher is still the old version.

# PRWatch 1.2.0

The dashboard has a new look, a dark mode and merge risk ratings that mean something.

- **Light and dark.** The dashboard follows your system. Use the sun or moon button to override it. PRWatch remembers the choice between launches.
- **Merge risk.** High is now reserved for sensitive paths such as authentication, payments, migrations, infrastructure, CI workflows and agent instructions. Size alone no longer makes a pull request High, and normal server code and dependency updates are Medium. Small documentation changes, new tests and a single stylesheet can be Low. An incomplete file list shows as Unknown.
- **Reasons.** Open a pull request to see why it got its rating and which review to ask for.
- **Board.** Empty columns no longer take up space.

Ratings stay advisory. Unknown and High pull requests never reach Ready, and the dashboard still cannot approve or merge.

# PRWatch 1.1.1

SecurityWatch now identifies read-only sessions before you save. The panel shows the saved mode, distinguishes a busy configuration from a permission failure and offers a command for a writable terminal. Run `prw dashboard --security full` to save Full and open the dashboard. Existing settings stay unchanged unless you explicitly select a mode.

# PRWatch 1.1.0

Choose **Settings → SecurityWatch** in the dashboard to turn security checks on or off. You can also open the panel from **Security → Change coverage**. Choose Off, Built-in or Full and save. The watcher applies the change on its next poll across all watched repositories. Existing reviews stay unchanged.

The panel detects changes made in another window before saving. PRWatch keeps your existing mode on upgrade and requires no new GitHub permissions.

The dashboard now requests binary media directly so GitHub CLI can load screenshots from merged PRs.

# PRWatch 1.0.0

The first stable release adds a local dashboard and security reviews to the existing watcher.

- Launch `prw dashboard` to see watched repositories, review delays and recent merges. Use `--no-open` to print the private URL without opening a browser.
- Filter open pull requests by CI, security and risk. Inspect the files, review status and revision behind a decision. Open a recent merge to see its proof or follow the GitHub link.
- Press **s** in the terminal UI to choose built-in checks or full SecurityWatch coverage. Full mode adds applicable external scanners and a separate agent pass. Missing checks and stale results stay visible.
- Run `prw --version` to check the installed version.

Existing config and review history remain compatible. Security checks start off and apply to future reviews. Full mode may use an extra agent call and network access for scanners. The dashboard is read-only. A Ready card still needs a manual merge.
