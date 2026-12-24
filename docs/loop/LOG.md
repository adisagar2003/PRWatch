# Loop log

| Cycle | Change | Flag | PR | Result | Lesson |
|---|---|---|---|---|---|
| 1 | Reviews and chat use read-only agents | none (security fix) | [26](https://github.com/adisagar2003/PRWatch/pull/26) | Open. The owner decides: agent permissions. | A PR's own settings could run commands. Claude without a shell needs the diff as a file. |
| 1 | App flags and the Next PR card | `next-pr` | [27](https://github.com/adisagar2003/PRWatch/pull/27) | Open. The owner decides: stored data. | New app features need this PR first. |
| 1 | Website flags and the "Check your computer" step | `check` | [28](https://github.com/adisagar2003/PRWatch/pull/28) | Merged. CI passed. | Tests that run at the same time must not share files. One check gave a false result. |
| 2 | The watcher survives a broken config or state file | none (bug fix) | [29](https://github.com/adisagar2003/PRWatch/pull/29) | Merge when CI passes. | Break the real app on purpose. This found a crash that the tests missed. |

## Blocked

- The cloud network does not allow `prwatch-one.vercel.app`. Until it does, use the deploy status only.

## Ideas

- Security: conflict resolution also loads settings from the PR checkout (automatic pushes, so the owner decides).
- Review quality: a second pass that tries to disprove each finding (uses more agent calls, so the owner decides).
- Bug: after 3 failed reviews, a PR is never reviewed again, even after a new push (stored data, so the owner decides).
