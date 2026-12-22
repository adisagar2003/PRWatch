import { parseArgs } from 'node:util';
import { updateConfig } from '../config.js';
import { SECURITY_MODES } from '../security/types.js';

/** An explicit CLI choice can be applied from a writable shell before opening the dashboard. */
export async function prepareDashboard(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { 'no-open': { type: 'boolean' }, security: { type: 'string' } },
  });
  const security = SECURITY_MODES.find((mode) => mode === values.security);
  if (values.security !== undefined) {
    if (!security) throw new Error('Use --security off, builtin or full.');
    await updateConfig(() => ({ security }));
  }
  return { open: !values['no-open'], security };
}
