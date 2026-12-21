// Parses a unified diff (`git diff` / GitHub's compare diff) into files and the lines
// each one adds. Every check in this folder works from this, so a check only ever looks
// at what the PR introduced, never at code that was already there.
import type { FileDiff } from './types.js';

/** `a/x` → `x`; git quotes paths with unusual characters, which we unquote best-effort. */
function cleanPath(raw: string): string {
  let p = raw.trim();
  if (p.startsWith('"') && p.endsWith('"')) {
    p = p.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return p.replace(/^[ab]\//, '');
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | undefined;
  let newLine = 0;
  let inHunk = false;

  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      // `diff --git a/x b/x`. Paths with spaces are ambiguous here; ---/+++ and rename lines fix them up.
      const m = /^diff --git (?:"?a\/(.+?)"?) (?:"?b\/(.+?)"?)$/.exec(line);
      cur = {
        path: m ? m[2] : line.slice(11),
        status: 'modified',
        binary: false,
        added: [],
        removedCount: 0,
      };
      files.push(cur);
      inHunk = false;
      continue;
    }
    if (!cur) continue;

    if (!inHunk) {
      if (line.startsWith('new file mode ')) {
        cur.status = 'added';
        cur.newMode = line.slice(14).trim();
      } else if (line.startsWith('new mode ')) {
        cur.newMode = line.slice(9).trim();
      } else if (line.startsWith('deleted file mode ')) {
        cur.status = 'deleted';
      } else if (line.startsWith('rename from ')) {
        cur.oldPath = cleanPath(line.slice(12));
        cur.status = 'renamed';
      } else if (line.startsWith('rename to ')) {
        cur.path = cleanPath(line.slice(10));
      } else if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
        cur.binary = true;
      } else if (line.startsWith('+++ ') && !line.startsWith('+++ /dev/null')) {
        cur.path = cleanPath(line.slice(4));
      }
    }

    const hunk = HUNK.exec(line);
    if (hunk) {
      newLine = Number(hunk[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;

    if (line.startsWith('+')) {
      cur.added.push({ line: newLine, text: line.slice(1) });
      newLine++;
    } else if (line.startsWith('-')) {
      cur.removedCount++;
    } else if (line.startsWith(' ')) {
      newLine++;
    } else if (line.startsWith('\\')) {
      // "\ No newline at end of file"
    } else if (line === '') {
      // Blank context line whose leading space was stripped by a tool along the way.
      newLine++;
    } else {
      inHunk = false;
    }
  }
  return files;
}

/** Every path the diff touches, old and new names both. */
export function touchedPaths(files: FileDiff[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    out.add(f.path);
    if (f.oldPath) out.add(f.oldPath);
  }
  return [...out];
}

/** new-side line numbers the PR added, per path. */
export function addedLineIndex(files: FileDiff[]): Map<string, Set<number>> {
  const idx = new Map<string, Set<number>>();
  for (const f of files) idx.set(f.path, new Set(f.added.map((a) => a.line)));
  return idx;
}
