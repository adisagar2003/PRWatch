import { AGENT_CONFIG, LOCKFILE, MANIFEST, SECRET_FILE } from '../security/builtin.js';

export type ChangedFile = { path: string; changeType?: string };

const tripwires: [string, RegExp][] = [
  ['Identity or security', /(^|\/)(auth|authn|authz|authentication|authorization|oauth|security|crypto|permissions?|iam|secrets?)(?:\/|$|[._-][^/]*$)/i],
  ['Financial', /(^|\/)(payments?|billing|stripe)(?:\/|$|[._-][^/]*$)/i],
  ['Database', /(^|\/)(migrations?|schemas?)(?:\/|$|[._-][^/]*$)|\.prisma$/i],
  ['Infrastructure', /(^|\/)(infra|infrastructure|iac|terraform|k8s|helm|Dockerfile)(?:\/|$|[._-][^/]*$)|\.tf(vars)?(\.json)?$/i],
  ['Automation or ownership', /^\.github\/(workflows|actions)\/|(^|\/)(CODEOWNERS|action\.ya?ml|Jenkinsfile|\.gitlab-ci\.yml|\.prwatch)(\/|$)/i],
  ['Agent instructions', AGENT_CONFIG],
  ['Credential file', SECRET_FILE],
];
const docs = /^(?:docs\/.*\.(md|txt|rst)|(?:README|CONTRIBUTING|CHANGELOG)(?:\.md)?)$/i;
const styles = /(^|\/)(ui|components|styles)\/.*\.(css|scss|less)$/i;
const tests = /\.(test|spec)\.[cm]?[jt]sx?$|_test\.go$|(^|\/)test_[^/]+\.py$/i;

export function assessRisk(files: ChangedFile[], partial: boolean, lines: number) {
  for (const [category, pattern] of tripwires) {
    const hit = files.find(({ path }) => pattern.test(path));
    if (hit) return { risk: 'High', riskReason: category + ' · ' + hit.path };
  }
  if (partial || !files.length) return { risk: 'Unknown', riskReason: 'Incomplete file list' };

  const dependency = files.find(({ path }) => MANIFEST.test(path) || LOCKFILE.test(path) || /\.lockb?$/.test(path));
  if (dependency) return { risk: 'Medium', riskReason: 'Dependency review · ' + dependency.path };
  if (lines > 100) return { risk: 'Medium', riskReason: lines + ' lines changed (Low limit is 100)' };

  const other = files.find(({ path, changeType }) => {
    if (changeType === 'RENAMED') return true;
    if (docs.test(path)) return false;
    if (styles.test(path) && files.length === 1) return changeType !== 'ADDED' && changeType !== 'MODIFIED';
    return !tests.test(path) || changeType !== 'ADDED';
  });
  if (other) return { risk: 'Medium', riskReason: 'Review required · ' + other.path };
  return { risk: 'Low', riskReason: styles.test(files[0].path) ? 'Single stylesheet' : 'Documentation or new tests' };
}
