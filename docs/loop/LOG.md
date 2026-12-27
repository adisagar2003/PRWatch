# Loop log

| Cycle | Change | Flag | PR | Result | Lesson |
|---|---|---|---|---|---|
| 1 | Reviews and chat use read-only agents | none (security fix) | [26](https://github.com/adisagar2003/PRWatch/pull/26) | Merged. The owner approved it. | A PR's own settings could run commands. Claude without a shell needs the diff as a file. |
| 1 | App flags and the Next PR card | `next-pr` | [27](https://github.com/adisagar2003/PRWatch/pull/27) | Merged. The owner approved it. | New app features need this PR first. |
| 1 | Website flags and the "Check your computer" step | `check` | [28](https://github.com/adisagar2003/PRWatch/pull/28) | Merged. CI passed. | Tests that run at the same time must not share files. One check gave a false result. |
| 2 | The watcher survives a broken config or state file | none (bug fix) | [29](https://github.com/adisagar2003/PRWatch/pull/29) | Merged. CI passed. The live site loads. | Break the real app on purpose. This found a crash that the tests missed. |
| 3 | `prw --help`, and a clear message for typos | none (bug fix) | [30](https://github.com/adisagar2003/PRWatch/pull/30) | Merged. CI passed. | Use the app as a new user: three wrong commands all opened the full-screen app. |
| 4 | `prw daemon` shows its status in the terminal | none (bug fix) | [31](https://github.com/adisagar2003/PRWatch/pull/31) | Merged. CI passed. | A fake `gh`, a fake agent and a local Git repo can test a full review with no login. |
| 5 | The watcher waits for a missing agent and does not give up on PRs | none (bug fix) | [32](https://github.com/adisagar2003/PRWatch/pull/32) | Merged. CI passed. | The fake full review found it at once. |
| 6 | Secrets in common formats are removed before PRWatch posts a comment | none (security fix) | [33](https://github.com/adisagar2003/PRWatch/pull/33) | Merged. CI passed. | Put a safety check at the one place that all output goes through. |
| 7 | A signed-out agent does not use up the attempts of a PR | none (bug fix) | [34](https://github.com/adisagar2003/PRWatch/pull/34) | Merged. CI passed. | Test the real CLI first. `opencode` works with no login, so a check before the review would block valid users. |
| 8 | The first screen says what to fix: `gh` missing, `gh` signed out, or no agent | none (bug fix) | [35](https://github.com/adisagar2003/PRWatch/pull/35) | Merged. CI passed. | Start the app with nothing installed. The old advice named a command that the user did not have. |
| 9 | Add any repo by name or GitHub link, also a team repo | none (bug fix) | [36](https://github.com/adisagar2003/PRWatch/pull/36) | Merged. CI passed. | Read the code around a small bug. The larger bug was next to it: team repos could not be added. |
| 10 | PR text cannot leave its "untrusted" block in the review and chat prompts | none (security fix) | [37](https://github.com/adisagar2003/PRWatch/pull/37) | Merged. CI passed. | One prompt was already safe, and two were not. Use one shared function for a safety rule. |
| 11 | The dashboard shows one message, not false zeros, when GitHub gives no data | none (bug fix) | [38](https://github.com/adisagar2003/PRWatch/pull/38) | Merged. CI passed. | Test the Retry button too. The server kept the failure for 60 seconds. |
| 12 | A stop during a job no longer breaks the next run. The fake full review is now a test | none (bug fix) | [39](https://github.com/adisagar2003/PRWatch/pull/39) | Merged. CI passed. | Check that a "does not contain" test can fail. The first version read the wrong output. |
| 13 | The terminal app names a repo that PRWatch cannot read, and the log reports it once | none (bug fix) | [40](https://github.com/adisagar2003/PRWatch/pull/40) | Merged. CI passed. | The app said that it watched the broken repo. Check what each screen says during a failure. |
| 14 | Only one watcher runs at a time | none (bug fix) | [41](https://github.com/adisagar2003/PRWatch/pull/41) | Merged. CI passed. | The cycle 12 fix made this bug worse: the second watcher deleted the clone of the first. Before a delete, ask who else uses the folder. |
| 15 | PRWatch waits when the agent is at its usage limit. Third playbook review | none (bug fix) | [42](https://github.com/adisagar2003/PRWatch/pull/42) | Merged. CI passed. | A small local server lets the real `codex` show its real error, with no login. |
| 16 | The terminal app shows the true watcher status, and why it waits | none (bug fix) | [43](https://github.com/adisagar2003/PRWatch/pull/43) | Merged. CI passed. | Ask the running program for its status. Do not guess it from an old time. |
| 17 | A posted comment does not notify people or teams. The full test covers chat | none (security fix) | [44](https://github.com/adisagar2003/PRWatch/pull/44) | Merged. CI passed. | Compare text rules with a real parser on random text. |
| 18 | A very big PR gets a review. Before, it failed three times and was never reviewed | none (bug fix) | [45](https://github.com/adisagar2003/PRWatch/pull/45) | Merged. CI passed. | List the limits of each outside service, and test each limit. |
| 19 | A small terminal shows every key and the whole welcome text | none (bug fix) | [46](https://github.com/adisagar2003/PRWatch/pull/46) | Merged. CI passed. | Look at the picture before you trust a passing test. The first fix passed, but a letter was still missing. |
| 20 | `r` and then Enter opens "add a repo", and does not remove a repo. Long repo lists scroll. Fourth playbook review | none (bug fix) | [47](https://github.com/adisagar2003/PRWatch/pull/47) | Merged. CI passed. | Press Enter on each screen without reading it. The first choice must be safe. |
| 21 | The background service can be turned off, and works when PATH has a space (WSL) | none (bug fix) | [48](https://github.com/adisagar2003/PRWatch/pull/48) | Merged. CI passed. | Use the real parser of a file format. `systemd-analyze verify` found the first bug, and also a mistake in my fix. |
| 22 | A short review is posted, and a fenced review does not show as code | none (bug fix) | [49](https://github.com/adisagar2003/PRWatch/pull/49) | Merged. CI passed. | Send many kinds of agent output through the real watcher. The good case passed; three other kinds lost or spoiled a paid review. |
| 23 | The dashboard loads many repos faster, and says what is broken | none (bug fix) | [50](https://github.com/adisagar2003/PRWatch/pull/50) | Merged. CI passed. | Test with 8 repos, not 1. Slow loading does not show with one repo. |
| 24 | The agent sees the right diff when a PR does not target the default branch, or is old | none (bug fix) | [51](https://github.com/adisagar2003/PRWatch/pull/51) | Merged. CI passed. | Run the commands that a prompt gives. The fake repo had no default branch, so the full test could not show this bug. |
| 25 | "Update branch" or a rebase does not start a new paid review. Fifth playbook review | none (bug fix) | [52](https://github.com/adisagar2003/PRWatch/pull/52) | Merged. CI passed. | List what a user does on GitHub, and count the agent runs for each action. |
| 26 | A re-review after "Update branch" or a rebase gets only the new work | none (bug fix) | [53](https://github.com/adisagar2003/PRWatch/pull/53) | Merged. CI passed. | Git can do this work: `git merge-tree` puts the old version on the new base branch. |
| 27 | A PR that is opened directly after its repo is added gets a review. The watcher says when older PRs get none | none (bug fix) | [54](https://github.com/adisagar2003/PRWatch/pull/54) | Merged. CI passed. | Test what a new user has: a PR that is already open, and a watcher that already runs. |
| 28 | The dashboard says when new PRs get no review, and what to do | none (bug fix: a green dot showed also with no watcher) | [55](https://github.com/adisagar2003/PRWatch/pull/55) | Merged. CI passed. | A green status must check the real thing. Also test a page while the other part of the app is stopped. |
| 29 | A PR page in the dashboard shows what PRWatch did with the PR | none (bug fix: "Review: No decision" was wrong for a user) | [56](https://github.com/adisagar2003/PRWatch/pull/56) | Merged. The first CI run failed: a terminal app test waited a fixed time for a saved file. Fixed in the same PR. | On each page, ask: does it answer the first question of a user? Here: did PRWatch review this PR? |
| 30 | The Review jobs page shows the title, a link, and why a job failed or was skipped. Sixth playbook review | none (bug fix: "failed" gave no reason) | [57](https://github.com/adisagar2003/PRWatch/pull/57) | Merged. CI passed. | The answer was already in the log. Look for data that the app has but does not show. |
| 31 | A PR title, a file name or agent text cannot send control codes to the terminal, or add a false log entry | none (security fix) | [58](https://github.com/adisagar2003/PRWatch/pull/58) | Merged. CI passed. | A fix in one place is not sufficient. `prw daemon` removed these codes, but `prw` did not. Fix where the text is read and written. |
| 32 | Other users of the same computer cannot read the code, logs and reviews of private repos | none (security fix) | [59](https://github.com/adisagar2003/PRWatch/pull/59) | Merged. CI passed. Only file permissions change, not the stored data. | Test access as a real second user. Set a private default one time, not for each file. |
| 33 | With security on, a PR cannot hide instructions for the agent behind an unusual file name | none (security fix) | [60](https://github.com/adisagar2003/PRWatch/pull/60) | Merged. CI passed. | When a security check compares names, test each way to write the same name: other languages, quotes, renames, links, upper and lower case. |
| 34 | Non-English text and emoji stay correct in long reviews, diffs and PR lists | none (bug fix) | [61](https://github.com/adisagar2003/PRWatch/pull/61) | Merged. CI passed. | Test with other languages and with more than 64 KB of text. English and short text hide this bug. |
| 35 | A re-review gets the earlier reviews, so the agent can say what is fixed and what is still open. Seventh playbook review | none (bug fix: the prompt named a review that the agent did not have) | [62](https://github.com/adisagar2003/PRWatch/pull/62) | Merged. CI passed. | Compare what the app and the website promise with what the code does. |
| 36 | PRWatch hides more secrets before it posts: 13 more token formats, and random values next to a name such as `password` | none (security fix) | [63](https://github.com/adisagar2003/PRWatch/pull/63) | Merged. CI passed. | The app posted 23 of 27 test secrets. One was the AWS secret key, which the README says is hidden. Test each promise with a list of real examples, and measure false alarms on real text. |
| 37 | A wrong name in `config.json` gives a message with the correct name (watcher, `prw`, dashboard). A typo no longer makes `prw` crash | none (bug fix: `"securty": "full"` left the scan off with no message) | [64](https://github.com/adisagar2003/PRWatch/pull/64) | Merged. CI passed. | Test the repair too, not only the message: after the correction, Refresh still showed the old message. |
| 38 | Settings can be saved again after a save that stopped, such as at a power cut | none (bug fix) | [65](https://github.com/adisagar2003/PRWatch/pull/65) | Merged. CI passed. | My first version lost 39 of 1968 changes. All its tests passed; only a stress test with real programs, on the old and the new code, found it. |
| 39 | An author can no longer stop the review of a PR with a description that makes the prompt too long | none (security fix) | [66](https://github.com/adisagar2003/PRWatch/pull/66) | Merged. CI passed. | An earlier limit counted characters before the escape, so 20,000 characters became 120,000. Measure what the program gets, not what goes in. Cycle 35 added text to the same prompt and did not measure the total. |
| 40 | An author can no longer make a bad commit look already reviewed. PRWatch trusts only the markers that it wrote. Eighth playbook review | none (security fix) | [67](https://github.com/adisagar2003/PRWatch/pull/67) | Merged. CI passed. | Text from the agent went into the same place as data that PRWatch trusts. Ask of each rule that skips a review: can the author make it true? |
| 41 | With security checks on, many agent files in a PR no longer push the review out of the comment | none (security fix) | [68](https://github.com/adisagar2003/PRWatch/pull/68) | Merged. CI passed. | The lists of findings had a limit, but the list of changed files did not. Test each list with thousands of items. My first fix limited only the paths. A test with long messages showed that the messages also need a limit. |
| 42 | A one-click fix goes on the correct line, also when the agent counts lines wrong. If the place is not clear, the comment has no fix | none (bug fix; `lineComments` is off by default) | [69](https://github.com/adisagar2003/PRWatch/pull/69) | Merged. CI passed. | PRWatch checked that a line is in the diff, but not that it is the line that the agent meant. For data from the agent, also check the meaning, not only the format. |
| 43 | A lost network or a GitHub problem no longer loses a review. PRWatch waits, and then posts the review that it already has | none (bug fix) | [70](https://github.com/adisagar2003/PRWatch/pull/70) | Merged. CI passed. | All earlier watcher tests had a network. A laptop sleeps, so test each step also without a network. |
| 44 | `npm pack` always builds the current code. Before, a release could have no `prw` command, or old code without the security fixes. Release steps in `docs/RELEASE.md` | none (bug fix) | [71](https://github.com/adisagar2003/PRWatch/pull/71) | Merged. CI passed. | All tests ran the source code. Users run the package. Install the package and run the watcher tests on it. |
| 45 | After an update, `prw` and the dashboard say when the watcher still runs the old code, and what to do. Ninth playbook review | none (bug fix) | [72](https://github.com/adisagar2003/PRWatch/pull/72) | Merged. CI passed. | An update is not complete when the files are new. The old program still ran, with the old security problems, and the app showed "daemon up". Test the update from the last release. My first version showed a false message on a system with no local socket. A review of the diff before the merge found it. |
| 46 | Release notes for all changes since v1.2.0, and a full practice release of 1.3.0. Nothing was published | none (docs) | [73](https://github.com/adisagar2003/PRWatch/pull/73) | Merged. CI passed. | 45 merged PRs had no release notes. Write each note in the same cycle as the change, because it is slow to collect them later. |
| 47 | A chat question also gives the agent its review and its earlier answers, so "why?" works. I also checked the dashboard server, chat and notifications for security problems and found none | none (bug fix; `chat` is off by default) | [74](https://github.com/adisagar2003/PRWatch/pull/74) | Merged. CI passed. No deploy: Vercel was at its limit of 100 a day. | A question is about something. Test a second question, not only the first. The fix is on the same line as PR 26, so I updated PR 26. |
| 48 | Agents work again behind a proxy, with a company certificate, or with a custom sign-in folder. PR 26 stopped this. The release notes name the new sign-in rule | none (bug fix) | [75](https://github.com/adisagar2003/PRWatch/pull/75) | Merged. The owner approved it. | PR 26 was open for 47 cycles, and I tested only what it blocks. For each limit, also test what must still work. |
| 49 | After three failed reviews, a new push starts a new count | none (bug fix) | [76](https://github.com/adisagar2003/PRWatch/pull/76) | Open. The owner chose this behavior, and decides about the merge: stored data. | Conflict fixes already counted for each commit, but reviews did not. When two parts have the same rule, compare them. |

## Review after cycle 45

| Found | Evidence | Playbook change |
|---|---|---|
| Tests of the source did not show what users get. | Cycle 44: the package could have no program, or old code. Cycle 45: after an update, the old code still ran. | Also test the update from the last release. |
| "Make each `gh` call fail" works. | Cycle 43: a lost network lost a finished review. | Keep it. |
| "Test the repair too" works. | Cycle 45: after the restart, Refresh still showed the old message for 60 seconds. Found before the merge. It is the same cause as in cycle 37. | Name the cause: the dashboard keeps its data for 60 seconds. |
| "Put a new import last" did not stop conflicts. | Cycle 42: an import line was again in conflict with PR 26. Moving the code to another file fixed it, and step 6 already says this. | Removed. |
| Users do not have these fixes yet. | All changes in this loop are newer than release v1.2.0. | Next: write the release notes, so that the owner can publish quickly. |

## Review after cycle 40

| Found | Evidence | Playbook change |
|---|---|---|
| "Compare the promises with the code" works. | New since cycle 35. Cycle 36: the README said that AWS tokens are removed, but 23 of 27 secrets were posted. | Keep it. |
| Authors can try to avoid the review. No earlier cycle looked for this. | Cycles 39 and 40: two ways, both proven with the real watcher. | For each rule that skips or stops a review, ask if the author can cause it. |
| My own changes caused problems. | Cycle 38: a new lock lost 39 of 1968 changes, found before the merge. Cycle 39: text from cycle 35 made the prompt too long, found after the merge. | Two rules: stress test, and measure the prompt size. |
| The message was tested, but not the repair. | Cycle 37: after the correction, Refresh still showed the old message. | Test the repair too. |
| Wait for CI was too short. | Cycle 36: the script stopped after 75 seconds, and CI needed 72 seconds plus the start. | Wait for up to 2 minutes. |
| One rule had no use. | "Check a generated file with its real parser": no use in cycles 31 to 40. | Removed. |

## Review after cycle 35

| Found | Evidence | Playbook change |
|---|---|---|
| The security rule works. | It is new since cycle 30. Cycles 31, 32 and 33 each found a real security problem. | Keep it. |
| Normal test data hides problems. | Cycles 31 to 34: control codes, a second user, unusual file names, and other languages each showed a bug. | List the unusual inputs before the test. |
| One way around a check often means more ways. | Cycle 33: the first bug was a non-English name. A search for more found renames, binary files, links and letter case. | After you find one way, look for more before you write the fix. |
| Promises in text can be false. | Cycle 35: the prompt said "earlier review", and the website shows a checked fix. The agent got neither. | Compare the text with the code. |
| A browser script waited 30 seconds for a page that it did not know. | Cycle 35. | Limit each browser wait to 4 seconds. |

## Review after cycle 30

| Found | Evidence | Playbook change |
|---|---|---|
| No cycle looked for security problems for a long time. | The last security fix was cycle 17. The order says "security first", but bugs from normal use always came first. | At least one of each five cycles starts with a security check. Cycle 31 is the first. |
| The app was silent when it did nothing. | Cycles 27, 28 and 29: a lost PR, a green dot with no watcher, and a hidden failure. | On each page, check that it says what happened and what to do. |
| My own test data was wrong two times. | Cycle 27: `head` hid the output. Cycle 29: a PR with no review had a security result. | Test data must be possible in the real app. |
| A fixed wait fails on a slow computer. | Cycle 29: CI failed. A slow save gave the same error, and found four more weak tests. | Added in cycle 29: wait for the result. |
| One rule did not help. | "Before a cosmetic fix, read one part of the code" was not used after cycle 24. | Replaced by the security rule. |

## Review after cycle 25

| Found | Evidence | Playbook change |
|---|---|---|
| A fake that is too simple hides bugs. | Cycle 24: the fake repo had no default branch, and all tests passed. Cycle 23: slow loading showed only with 8 repos. | Make each fake like the real thing: default branch, other target branches, many repos. |
| The largest review bugs were in what the agent gets and gives. | Cycles 22, 24 and 25: lost short reviews, a wrong diff, and paid reviews with no new work. | Run the commands in the prompt, and count the agent runs. |
| A real parser finds mistakes in a fix. | Cycle 21: `systemd-analyze verify` found a wrong escape that my own test accepted. | Check a generated file with its real parser. |
| It is cheaper to avoid a conflict than to update an open PR. | Cycles 18, 22 and 24: a different place for the change kept PR 26 clean. No open PR needed an update since cycle 15. | Move the change first. Update the open PR only if that is not possible. |

## Review after cycle 20

| Found | Evidence | Playbook change |
|---|---|---|
| A passing test can miss a visible problem. | Cycle 19: the first fix passed, but the picture showed a missing letter. | Look at each picture before the PR. Test the whole text, not a part. |
| The planned small fix was not the most useful work. | Cycles 17 and 18: reading the code first found public notifications and big PRs that got no review. | Before a cosmetic fix, read one part of the code for outside limits and unsafe defaults. |
| The place of a fix matters. | Cycle 18: the first version conflicted with PR 26, and PR 26 still had the bug. | Put a fix where all callers use it. |
| Slow test steps cost time in each run. | Cycle 18: 60 `git commit` calls took 5 seconds. `git fast-import` took less than 1. | Measure a slow test before you accept it. |
| One rule said the same thing two times. | "While the app flags PR waits, work on bugs" repeats the order in step 2 and the flags table. | Removed. |

## Review after cycle 15

| Found | Evidence | Playbook change |
|---|---|---|
| A fix can make another bug worse. | Cycle 12 added a delete. In cycle 14, that delete broke a second watcher's review. | Before you add a delete or a retry, find who else uses the same data. |
| A new test can pass or fail for the wrong reason. | Cycle 12 first read the wrong output. Cycle 14 needed a comparison with the old code. | Read why the new test fails before you write the fix. |
| Real programs show what fakes cannot. | Cycle 15: the real `codex` uses a curly apostrophe and prints the error two times. | Use the real CLI with a local server. |
| The step "flag on and off" was not used. | Cycles 2 to 15 had no new app flag, because PR 27 waits. | Do that step only for a change that has a flag. |

## Review after cycle 10

| Found | Evidence | Playbook change |
|---|---|---|
| Two methods find different problems. | Use of the app found cycles 7 to 9. Reading where PR text goes found cycles 6 and 10. | Use both. For security, follow the PR text. |
| A merge can break an open PR. | PRs 32 and 34 each made PR 26 conflict. | Check before the merge, and update the open PR in the same cycle. |
| The fake full review is the most useful tool, but it is not in the repo. | Cycles 4 to 7 and 10 used it. It is lost if the container stops. | Next: add it to the repo and to CI. |
| Shell quoting in test scripts gives false starts. | Cycle 10: the first replay sent bad JSON. | Check that the "before" run shows the bug. |

## Review after cycle 5

| Found | Evidence | Playbook change |
|---|---|---|
| Use of the real app finds more than reading code. | Cycles 2 to 5: four bugs, and all unit tests passed before each fix. | Reproduce the problem in the real app first. |
| Parallel checks can give a false result. | Cycle 1: two runs shared one marker file. | One folder for each run. |
| New app features cannot ship yet. | PR 27 waits for the owner. | Work on bugs and the website until it is merged. |
| Open PRs can go out of date. | `main` changed four times while PRs 26 and 27 waited. | Check them against `main` in each cycle. |

## Ideas

- Security: conflict resolution also loads settings from the PR checkout (automatic pushes, so the owner decides).
- Review quality: a second pass that tries to disprove each finding (uses more agent calls, so the owner decides).
- Ease of use: with security checks off (the default), no PR is ever "Ready" in the dashboard. The README and a test say that this is intended, so the owner decides.
- Bug: remove a repo and add it again later, and all PRs from the time between get a paid review. Found by reading the code (stored data, so the owner decides).
- New feature: `prw review <PR link>` for a PR that was open before (behind a flag).
- Security: the conflict job runs `git commit` and `git push` after the agent. An agent that can write in `.git` could add a Git hook that then runs. This is about automatic pushes, so the owner decides.
- Paid reviews: a draft PR gets a review, and again after each push. Many tools skip drafts. A new setting needs a flag.
- Small gap: with security off, a push that only moves the same lines to another place, with the same text around them, looks like "only the base branch changed" and gets no review. Found by reading the code.
- Line comments: a fix that is an empty text puts an empty line in place of the code, and does not delete the line. Check this on real GitHub first.
- Ease of use: line comments, chat and the review profile need a change in `config.json`. Switches in the dashboard Settings are a new feature, so they need a flag.
- When the network stops while the agent works, the agent fails, and this counts as a failed review.
- Chat: a question under a line comment gets no answer, because PRWatch reads only the main comments. This is a new feature.
- Chat: when an answer fails, the person who asked sees nothing on GitHub. Only the log has the reason.
