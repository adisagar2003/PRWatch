import fs from 'node:fs/promises';
import path from 'node:path';
import { guardCheckout } from './guard.js';
import { parseDiff, touchedPaths } from './diff.js';
import { runBuiltinChecks } from './builtin.js';
import { runExternalScanners } from './external.js';
import { scanCommentSection, scanPromptBlock, countBySeverity, sortFindings } from './report.js';
import { parseSecurityReview, securityPrompt, type SecurityReviewer } from './reviewer.js';
import type { ScanReport, SecurityEvidence, SecurityVerdict } from './types.js';

interface Options extends SecurityReviewer {
  mode: SecurityEvidence['mode'];
  dir: string;
  diff: string;
  headSha: string;
  baseSha?: string;
}

export const verdictLabel: Record<SecurityVerdict, string> = {
  block: 'Block', 'needs-fixes': 'Needs fixes', incomplete: 'Incomplete', clear: 'Clear',
};

export function verdictFor(report: ScanReport): SecurityVerdict {
  const counts = countBySeverity(report.findings);
  if (counts.critical || counts.high) return 'block';
  if (counts.medium) return 'needs-fixes';
  if (!report.ran.includes('builtin') || report.missing.length || report.errors.length) return 'incomplete';
  return 'clear';
}

/** Exact full PR diff, even for incremental code reviews. No publishing or merge privileges. */
export async function reviewSecurity(o: Options): Promise<{ evidence: SecurityEvidence; markdown: string }> {
  const files = parseDiff(o.diff);
  if (!files.length) throw new Error('unrecognized security diff');
  for (const p of touchedPaths(files)) {
    if (!p || path.isAbsolute(p) || p.split('/').some(s => !s || s === '..' || s === '.' || s.toLowerCase() === '.git')) {
      throw new Error('invalid path in security diff');
    }
  }
  const guard = await guardCheckout(o.dir, files);
  const report: ScanReport = { findings: runBuiltinChecks(files), ran: ['builtin'], missing: [], errors: [] };
  if (!o.baseSha) report.errors.push('base revision unavailable');
  if (files.some(f => f.binary && f.status !== 'deleted')) report.errors.push('binary changes');
  if (o.mode === 'full') {
    const scratch = await fs.mkdtemp(o.dir + '-security-');
    try {
      const external = await runExternalScanners({
        dir: o.dir, work: path.join(scratch, 'reports'), files,
        timeoutMs: 180_000, semgrepConfig: 'p/default',
      });
      report.findings.push(...external.findings);
      report.ran.push(...external.ran);
      report.missing.push(...external.missing);
      report.errors.push(...external.errors.map(error => error.split(':')[0]));
      if (o.agent.name === 'opencode') {
        // The OpenCode adapter cannot enforce a read-only review.
        report.missing.push('agent');
      } else {
        const cwd = path.join(scratch, 'review');
        await fs.mkdir(cwd);
        await fs.writeFile(path.join(cwd, 'changes.diff'), o.diff, { mode: 0o600 });
        try {
          const raw = await o.agent.review({
            cwd, timeoutMs: o.timeoutMs, security: true,
            prompt: securityPrompt + scanPromptBlock(report, guard),
          });
          report.findings.push(...parseSecurityReview(raw, files));
          report.ran.push('agent');
        } catch {
          report.errors.push('agent');
        }
      }
    } finally {
      await fs.rm(scratch, { recursive: true, force: true });
    }
  }
  report.findings = sortFindings(report.findings);
  const evidence: SecurityEvidence = {
    mode: o.mode, headSha: o.headSha, baseSha: o.baseSha,
    counts: countBySeverity(report.findings), verdict: verdictFor(report),
    ran: report.ran, missing: report.missing, errors: report.errors,
  };
  const summary = `**Security: ${verdictLabel[evidence.verdict]}** · ${o.mode} · \`${o.headSha.slice(0, 7)}\``;
  return { evidence, markdown: summary + '\n\n' + scanCommentSection(report, guard) };
}
