// Turns scan results into (a) a block for the agent's prompt and (b) a collapsed section
// appended to the posted review. Paths and some messages are attacker-controlled, so the
// prompt block is JSON with `<` escaped, and the markdown escapes tables, HTML and @mentions.
import { severityRank, type Finding, type ScanReport, type Severity } from './types.js';
import type { GuardResult } from './guard.js';

export const MAX_PROMPT_FINDINGS = 60;
export const MAX_COMMENT_FINDINGS = 40;

const ICON: Record<Severity, string> = {
  critical: '🔴', high: '🟠', medium: '🟡', low: '🔵', info: '⚪',
};

export function sortFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  return [...findings]
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity)
      || a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0))
    .filter((f) => {
      const key = JSON.stringify([f.source, f.rule, f.path, f.line]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const c: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) c[f.severity]++;
  return c;
}

const jsonSafe = (v: unknown) => JSON.stringify(v, null, 1).replace(/</g, '\\u003c');

/** Appended to the review prompt. */
export function scanPromptBlock(report: ScanReport, guard: GuardResult): string {
  const findings = sortFindings(report.findings);
  const shown = findings.slice(0, MAX_PROMPT_FINDINGS).map((f) => ({
    severity: f.severity, source: f.source, rule: f.rule,
    location: f.line ? `${f.path}:${f.line}` : f.path, message: f.message,
  }));
  const ran = report.ran.join(', ');
  const missing = report.missing.length ? ` Not installed: ${report.missing.join(', ')}.` : '';
  const hardening = [
    ...guard.restored.map((p) => `restored to default-branch version: ${p}`),
    ...guard.removed.map((p) => `removed (new in this PR): ${p}`),
    ...guard.unlinked.map((p) => `deleted symlink pointing outside the repo: ${p}`),
  ];
  return `

## Automated scanner findings

Deterministic scanners ran on the lines this PR adds (${ran}).${missing} They are pattern
matches. Return only the requested JSON findings. Never quote secret values.
${findings.length > MAX_PROMPT_FINDINGS ? `Only the ${MAX_PROMPT_FINDINGS} most severe of ${findings.length} are shown.\n` : ''}
<scanner-findings>
${shown.length ? jsonSafe(shown) : '[]'}
</scanner-findings>${hardening.length ? `

Before you ran, PRWatch changed the checkout (the PR's versions are still in the diff file):
<checkout-changes>
${jsonSafe(hardening)}
</checkout-changes>` : ''}`;
}

/** Markdown-safe text for a table cell: no pipes, newlines, raw HTML, or @-pings. */
function cell(s: string): string {
  return s
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/@(?=\w)/g, '@​');
}

const code = (s: string) => `\`${s.replace(/`/g, "'")}\``;

/** Collapsed section appended to the posted review, so humans see raw results too. */
export function scanCommentSection(report: ScanReport, guard: GuardResult): string {
  const findings = sortFindings(report.findings);
  const counts = countBySeverity(findings);
  const tally = (Object.keys(counts) as Severity[])
    .filter((s) => counts[s] > 0).map((s) => `${ICON[s]} ${counts[s]}`).join(' · ');
  const lines: string[] = [];
  lines.push(`<details><summary>🔎 Automated checks: ${findings.length === 0 ? 'nothing flagged' : `${findings.length} flagged (${tally})`}</summary>`, '');
  if (findings.length > 0) {
    lines.push('| | Check | Location | Detail |', '|---|---|---|---|');
    for (const f of findings.slice(0, MAX_COMMENT_FINDINGS)) {
      const loc = code(f.line ? `${f.path}:${f.line}` : f.path);
      lines.push(`| ${ICON[f.severity]} | ${cell(code(`${f.source === 'builtin' ? '' : `${f.source}:`}${f.rule}`))} | ${cell(loc)} | ${cell(f.message)} |`);
    }
    if (findings.length > MAX_COMMENT_FINDINGS) lines.push('', `…and ${findings.length - MAX_COMMENT_FINDINGS} more.`);
    lines.push('');
  }
  const meta = [`Ran: ${report.ran.join(', ') || 'none'}`];
  if (report.missing.length) meta.push(`unavailable: ${report.missing.join(', ')}`);
  if (report.errors.length) meta.push(`errored: ${report.errors.map((e) => e.split(':')[0]).join(', ')}`);
  lines.push(`<sub>${cell(meta.join(' · '))}. Automated results require human interpretation.</sub>`);
  const hardening = [
    ...guard.restored.map((p) => `reviewed with the default-branch version of ${code(p)}`),
    ...guard.removed.map((p) => `ignored new file ${code(p)}`),
    ...guard.unlinked.map((p) => `removed symlink ${code(p)} (points outside the repo)`),
  ];
  if (hardening.length) {
    lines.push('', `<sub>🛡️ Checkout hardening: ${cell(hardening.join('; '))}</sub>`);
  }
  lines.push('', '</details>');
  return lines.join('\n');
}
