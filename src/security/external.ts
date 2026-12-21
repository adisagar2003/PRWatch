// Optional external scanners: gitleaks (secrets), semgrep (code patterns) and osv-scanner
// (known-vulnerable dependencies). Each runs only when it is on PATH, and each is scoped
// to the PR: results on lines the PR didn't add are dropped, so pre-existing debt doesn't
// drown the review. They read the checkout and never execute anything from it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { runCommand } from '../run-command.js';
import { addedLineIndex } from './diff.js';
import { GENERATED, LOCKFILE, SCANNER_CONFIG, redact } from './builtin.js';
import type { FileDiff, Finding, ScanSource, Severity } from './types.js';

export type Run = (
  bin: string, args: string[], opts: { cwd?: string; timeoutMs: number; okCodes?: number[] },
) => Promise<string>;

export interface ExternalOptions {
  /** Checkout of the PR. */
  dir: string;
  /** Scratch dir for reports and staged files. Must not be inside a path the agent reviews. */
  work: string;
  files: FileDiff[];
  timeoutMs: number;
  semgrepConfig: string;
  run?: Run;
  which?: (bin: string) => Promise<boolean>;
}

export interface ExternalResult {
  findings: Finding[];
  ran: ScanSource[];
  missing: ScanSource[];
  errors: string[];
}

const MAX_FILE_BYTES = 2_000_000;
const MAX_TARGETS = 500;

export const defaultWhich = async (bin: string) => {
  try {
    await runCommand('/usr/bin/which', [bin], { timeoutMs: 5_000 });
    return true;
  } catch {
    return false;
  }
};

/** Regular files the PR leaves behind, small enough to scan. Symlinks are never followed. */
async function scanTargets(dir: string, files: FileDiff[]): Promise<string[]> {
  const out: string[] = [];
  const root = await fs.realpath(dir);
  for (const f of files) {
    if (f.status === 'deleted' || f.binary || out.length >= MAX_TARGETS) continue;
    const abs = path.join(dir, f.path);
    if (!abs.startsWith(dir + path.sep)) continue;
    try {
      if (await fs.realpath(abs) !== path.join(root, f.path)) continue;
      const st = await fs.lstat(abs);
      if (st.isFile() && st.size <= MAX_FILE_BYTES) out.push(f.path);
    } catch {
      /* removed by the guard, or not in the checkout */
    }
  }
  return out;
}

const touchesAdded = (idx: Map<string, Set<number>>, p: string, start: number, end = start) => {
  const lines = idx.get(p);
  if (!lines) return false;
  for (let l = start; l <= end; l++) if (lines.has(l)) return true;
  return false;
};

// ---------- gitleaks ----------

interface GitleaksHit { RuleID?: string; Description?: string; File?: string; StartLine?: number; Secret?: string }

async function gitleaks(o: Required<ExternalOptions>, targets: string[]): Promise<Finding[]> {
  // Stage only the PR's files: the whole repo would be slow and full of old findings.
  // Scanner config files are left out, so a PR can't ship its own allowlist.
  const src = path.join(o.work, 'gitleaks-src');
  for (const t of targets) {
    if (SCANNER_CONFIG.test(t)) continue;
    const to = path.join(src, t);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(path.join(o.dir, t), to);
  }
  // Our own config, so a repo .gitleaks.toml can't loosen the rules.
  const config = path.join(o.work, 'gitleaks.toml');
  await fs.writeFile(config, '[extend]\nuseDefault = true\n');
  const report = path.join(o.work, 'gitleaks.json');
  const common = ['--no-banner', '--exit-code', '0', '--report-format', 'json', '--report-path', report, '--config', config, '--log-level', 'error'];
  try {
    await o.run('gitleaks', ['dir', src, ...common], { timeoutMs: o.timeoutMs });
  } catch {
    // gitleaks < 8.19 has no `dir` subcommand.
    await o.run('gitleaks', ['detect', '--no-git', '--source', src, ...common], { timeoutMs: o.timeoutMs });
  }
  const hits = JSON.parse(await fs.readFile(report, 'utf8')) as GitleaksHit[];
  const idx = addedLineIndex(o.files);
  const out: Finding[] = [];
  for (const h of hits) {
    if (!h.File || !h.StartLine) continue;
    const rel = path.relative(src, path.isAbsolute(h.File) ? h.File : path.join(src, h.File));
    if (!touchesAdded(idx, rel, h.StartLine)) continue;
    out.push({
      source: 'gitleaks', rule: `gitleaks/${h.RuleID ?? 'secret'}`, severity: 'high', path: rel, line: h.StartLine,
      message: `${h.Description ?? 'Secret'}${h.Secret ? ` (\`${redact(h.Secret)}\`)` : ''}`,
    });
  }
  return out;
}

// ---------- semgrep ----------

interface SemgrepResult {
  errors?: unknown[];
  results?: Array<{
    check_id: string; path: string;
    start: { line: number }; end: { line: number };
    extra: { message?: string; severity?: string; metadata?: { cwe?: string | string[] } };
  }>;
}

const SEMGREP_SEVERITY: Record<string, Severity> = { ERROR: 'high', WARNING: 'medium', INFO: 'low' };

async function semgrep(o: Required<ExternalOptions>, targets: string[]): Promise<Finding[]> {
  const code = targets.filter((t) => !GENERATED.test(t));
  if (code.length === 0) return [];
  const out = await o.run('semgrep', [
    'scan', '--config', o.semgrepConfig, '--json', '--metrics=off', '--quiet', '--disable-version-check',
    // Inline `nosemgrep` comments are author-controlled: a PR could silence its own findings.
    '--disable-nosem', '--timeout', '20', '--max-target-bytes', String(MAX_FILE_BYTES), '--', ...code,
  ], { cwd: o.dir, timeoutMs: o.timeoutMs, okCodes: [0, 1] });
  const parsed = JSON.parse(out) as SemgrepResult;
  if (!Array.isArray(parsed.results) || parsed.errors?.length) throw new Error('incomplete semgrep results');
  const idx = addedLineIndex(o.files);
  const findings: Finding[] = [];
  for (const r of parsed.results ?? []) {
    const p = path.normalize(r.path);
    if (!touchesAdded(idx, p, r.start.line, r.end.line)) continue;
    const cwe = r.extra.metadata?.cwe;
    const cweText = cwe ? ` [${(Array.isArray(cwe) ? cwe[0] : cwe).split(':')[0]}]` : '';
    const msg = (r.extra.message ?? r.check_id).replace(/\s+/g, ' ').trim();
    findings.push({
      source: 'semgrep', rule: r.check_id.split('.').slice(-1)[0] ?? r.check_id,
      severity: SEMGREP_SEVERITY[r.extra.severity ?? ''] ?? 'medium', path: p, line: r.start.line,
      message: `${msg.length > 280 ? `${msg.slice(0, 279)}…` : msg}${cweText}`,
    });
  }
  return findings;
}

// ---------- osv-scanner ----------

interface OsvOutput {
  results?: Array<{
    packages?: Array<{
      package: { name: string; version?: string };
      vulnerabilities?: Array<{ id: string }>;
      groups?: Array<{ max_severity?: string }>;
    }>;
  }>;
}

function cvssSeverity(score: number): Severity {
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  if (score >= 4) return 'medium';
  return 'low';
}

async function osv(o: Required<ExternalOptions>, targets: string[]): Promise<Finding[]> {
  const findings: Finding[] = [];
  const locks = o.files.filter((f) => targets.includes(f.path) && LOCKFILE.test(f.path) && f.added.length > 0);
  for (const lock of locks) {
    // Exit 1 = vulnerabilities found. Unrecognized input is incomplete coverage.
    const opts = { cwd: o.dir, timeoutMs: o.timeoutMs, okCodes: [0, 1] };
    let out: string;
    try {
      out = await o.run('osv-scanner', ['scan', 'source', '--format', 'json', '--lockfile', lock.path], opts);
    } catch {
      out = await o.run('osv-scanner', ['--format', 'json', '--lockfile', lock.path], opts); // v1 CLI
    }
    const parsed = JSON.parse(out) as OsvOutput;
    if (!Array.isArray(parsed.results)) throw new Error('incomplete osv-scanner results');
    for (const r of parsed.results ?? []) {
      for (const p of r.packages ?? []) {
        const vulns = p.vulnerabilities ?? [];
        if (vulns.length === 0) continue;
        // Only packages this PR added or bumped: their name shows up on an added lockfile line.
        const hit = lock.added.find((a) => a.text.includes(p.package.name));
        if (!hit) continue;
        const score = Math.max(0, ...(p.groups ?? []).map((g) => Number(g.max_severity) || 0));
        const ids = vulns.map((v) => v.id).slice(0, 5).join(', ');
        findings.push({
          source: 'osv-scanner', rule: 'osv/vulnerable-dependency',
          severity: score > 0 ? cvssSeverity(score) : 'medium', path: lock.path, line: hit.line,
          message: `\`${p.package.name}@${p.package.version ?? '?'}\` has ${vulns.length} known vulnerabilit${vulns.length === 1 ? 'y' : 'ies'}: ${ids}${vulns.length > 5 ? ', …' : ''}`,
        });
      }
    }
  }
  return findings;
}

// ---------- entry ----------

export async function runExternalScanners(opts: ExternalOptions): Promise<ExternalResult> {
  const o: Required<ExternalOptions> = {
    run: (bin, args, options) => runCommand(bin, args, { ...options, restricted: true }),
    which: defaultWhich,
    ...opts,
  };
  await fs.mkdir(o.work, { recursive: true });
  const targets = await scanTargets(o.dir, o.files);
  const result: ExternalResult = { findings: [], ran: [], missing: [], errors: [] };

  const candidates = o.files.filter(f => f.status !== 'deleted' && !f.binary && f.added.length);
  if (candidates.some(f => !targets.includes(f.path))) result.errors.push('coverage: unscanned changes');

  const scanners: Array<[ScanSource, () => Promise<Finding[]>, boolean]> = [
    ['gitleaks', () => gitleaks(o, targets), targets.some(t => !SCANNER_CONFIG.test(t))],
    ['semgrep', () => semgrep(o, targets), targets.some(t => !GENERATED.test(t))],
    ['osv-scanner', () => osv(o, targets), candidates.some(f => LOCKFILE.test(f.path) && targets.includes(f.path))],
  ];
  for (const [name, scan, relevant] of scanners) {
    if (!relevant) continue;
    if (!(await o.which(name))) {
      result.missing.push(name);
      continue;
    }
    try {
      result.findings.push(...(await scan()));
      result.ran.push(name);
    } catch (e) {
      result.errors.push(`${name}: ${(e as Error).message.split('\n')[0].slice(0, 200)}`);
    }
  }
  return result;
}
