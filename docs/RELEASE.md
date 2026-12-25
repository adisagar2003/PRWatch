# How to make a release

Users install PRWatch from a file on a GitHub release. They get no change from `main` until you make a new release.

1. On a new branch, set the version (`minor` for new features, `patch` for fixes only). At the top of `CHANGELOG.md`, change "Next release" to "PRWatch 1.3.0". Read the notes, and merge.

   ```sh
   npm version minor --no-git-tag-version
   ```

2. On `main`, make the package. This always builds the current code.

   ```sh
   git switch main && git pull && npm ci && npm test && npm pack
   ```

3. Publish it with the notes from `CHANGELOG.md`. Use the new version in place of `1.3.0`.

   ```sh
   awk '/^# /{n++; next} n==1' CHANGELOG.md | gh release create v1.3.0 prwatch-1.3.0.tgz --target main --title "PRWatch 1.3.0" --notes-file -
   ```

4. Put the new version in the install command in `README.md` and `web/index.html`, and merge.
