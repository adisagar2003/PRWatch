export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export type ScanSource = 'agent' | 'builtin' | 'gitleaks' | 'semgrep' | 'osv-scanner';

/** A scanner or validated agent finding. Policy computes the aggregate verdict. */
export interface Finding {
  source: ScanSource;
  /** Stable id of the check, e.g. `secret/aws-access-key` or a semgrep check_id. */
  rule: string;
  severity: Severity;
  path: string;
  line?: number;
  message: string;
}

/** One file in a unified diff, with the lines the PR added (new-side line numbers). */
export interface FileDiff {
  path: string;
  /** Set on renames: the path before. */
  oldPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  binary: boolean;
  /** `new file mode`/`new mode` from the diff header, e.g. 120000 for a symlink. */
  newMode?: string;
  added: { line: number; text: string }[];
  removedCount: number;
}

export interface ScanReport {
  findings: Finding[];
  /** Checks that completed successfully, including any dedicated agent. */
  ran: ScanSource[];
  /** Required checks that were unavailable. */
  missing: ScanSource[];
  /** External scanners that were installed but failed or timed out, with why. */
  errors: string[];
}

export const severityRank = (s: Severity): number => SEVERITIES.indexOf(s);

export const SECURITY_MODES = ['off', 'builtin', 'full'] as const;
export type SecurityMode = typeof SECURITY_MODES[number];
export type SecurityVerdict = 'block' | 'needs-fixes' | 'incomplete' | 'clear';

/** Historical evidence only. No raw scanner output or model prose goes into state. */
export interface SecurityEvidence {
  mode: Exclude<SecurityMode, 'off'>;
  headSha: string;
  baseSha?: string;
  verdict: SecurityVerdict;
  counts: Record<Severity, number>;
  ran: ScanSource[];
  missing: ScanSource[];
  errors: string[];
}
