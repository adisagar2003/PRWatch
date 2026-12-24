# How to make a release

Users install PRWatch from a file on a GitHub release. They get no change from `main` until you make a new release.

1. On a new branch, set the version (`minor` for new features, `patch` for fixes only). Then add the changes at the top of `CHANGELOG.md`, and merge.

   ```sh
   npm version minor --no-git-tag-version
   ```

2. On `main`, make the package. This always builds the current code.

   ```sh
   git switch main && git pull && npm ci && npm test && npm pack
   ```

3. Publish it. Use the new version in place of `1.3.0`.

   ```sh
   gh release create v1.3.0 prwatch-1.3.0.tgz --target main --title "PRWatch 1.3.0" --generate-notes
   ```

   In the release notes, tell users to restart the watcher. See "Update" in `README.md`.

4. Put the new version in the install command in `README.md` and `web/index.html`, and merge.
