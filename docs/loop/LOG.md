# Loop log

| Cycle | Change | Flag | PR | Result | Lesson |
|---|---|---|---|---|---|
| 1 | Reviews and chat use read-only agents | none (security fix) | [26](https://github.com/adisagar2003/PRWatch/pull/26) | Open. The owner decides: agent permissions. | A PR's own settings could run commands. Claude without a shell needs the diff as a file. |
| 1 | App flags and the Next PR card | `next-pr` | [27](https://github.com/adisagar2003/PRWatch/pull/27) | Open. The owner decides: stored data. | New app features need this PR first. |
| 1 | Website flags and the "Check your computer" step | `check` | [28](https://github.com/adisagar2003/PRWatch/pull/28) | Merged. CI passed. | Tests that run at the same time must not share files. One check gave a false result. |
| 2 | The watcher survives a broken config or state file | none (bug fix) | [29](https://github.com/adisagar2003/PRWatch/pull/29) | Merged. CI passed. The live site loads. | Break the real app on purpose. This found a crash that the tests missed. |
| 3 | `prw --help`, and a clear message for typos | none (bug fix) | [30](https://github.com/adisagar2003/PRWatch/pull/30) | Merged. CI passed. | Use the app as a new user: three wrong commands all opened the full-screen app. |
| 4 | `prw daemon` shows its status in the terminal | none (bug fix) | [31](https://github.com/adisagar2003/PRWatch/pull/31) | Merge when CI passes. | A fake `gh`, a fake agent and a local Git repo can test a full review with no login. |

## Ideas

- Security: conflict resolution also loads settings from the PR checkout (automatic pushes, so the owner decides).
- Review quality: a second pass that tries to disprove each finding (uses more agent calls, so the owner decides).
- Bug: after 3 failed reviews, a PR is never reviewed again, even after a new push (stored data, so the owner decides).
- Tests: add the fake full review to CI.
