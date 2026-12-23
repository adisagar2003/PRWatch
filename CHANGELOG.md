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
