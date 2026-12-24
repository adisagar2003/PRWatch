import { expect, it } from 'vitest';
import { runCommand } from './run-command.js';

it('keeps a character whole when a program prints it in two parts', async () => {
  // Pipes also cut large output at any byte, so é, ログ and emoji can come in two parts.
  const parts = (stream: string, text: string) => `{ const b = Buffer.from(${JSON.stringify(text)});
    process.${stream}.write(b.subarray(0, 1)); setTimeout(() => process.${stream}.write(b.subarray(1)), 100); }`;
  expect(await runCommand(process.execPath, ['-e', parts('stdout', '✅ é')], { timeoutMs: 5000 })).toBe('✅ é');
  await expect(runCommand(process.execPath, ['-e', `${parts('stderr', 'ログ')} process.exitCode = 1;`], { timeoutMs: 5000 }))
    .rejects.toThrow('ログ');
});
