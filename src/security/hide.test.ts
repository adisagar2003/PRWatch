import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { hideSecrets } from './hide.js';
import { GitHubForge, type Exec } from '../forge/github.js';

// Built from parts, so no scanner takes this file for a leak.
const token = 'ghp_' + 'a1B2'.repeat(9);
const awsKey = 'AKIA' + 'ABCD1234'.repeat(2);
const body = Array.from({ length: 4 }, () => 'MIIEow'.repeat(10));
const head = ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ');
const tail = ['-----END RSA', 'PRIVATE KEY-----'].join(' ');

describe('hideSecrets', () => {
  it('leaves a normal review unchanged', () => {
    const text = '## Summary\nUse `??` in `src/a.ts:4`. See https://example.com/a?b=c.\n```ts\nconst token = getToken();\n```';
    expect(hideSecrets(text)).toBe(text);
  });

  it('removes every known secret and says so once', () => {
    const out = hideSecrets(`One ${token}, again ${token}, and ${awsKey}.\nKeep this.`);
    expect(out).not.toContain(token);
    expect(out).not.toContain(awsKey);
    expect(out).toContain('One [secret removed], again [secret removed], and [secret removed].\nKeep this.');
    expect(out.match(/PRWatch removed 3 possible secrets/g)).toHaveLength(1);
  });

  it('removes the whole private key, not only its first line', () => {
    const shapes = [
      [head, ...body, tail].join('\n'),
      [head, ...body, tail].join('\\n'),
      [head, ...body, tail].map((l) => `> ${l}`).join('\n'),
      [head, ...body, tail].map((l) => `+${l}`).join('\n'),
      [head, ...body].join('\n'), // cut off
    ];
    for (const key of shapes) {
      const out = hideSecrets(`Before\n${key}\n\nAfter the key.`);
      expect(out).not.toContain('MIIEow');
      expect(out).toContain('Before');
      expect(out).toContain('After the key.');
    }
  });

  it('keeps the review when it only names a key header', () => {
    const out = hideSecrets(`This file starts with ${head}\nPlease delete the file and rotate the key.`);
    expect(out).toContain('Please delete the file and rotate the key.');
  });

  it('turns off a one-click suggestion that held a secret', () => {
    const out = hideSecrets(`Fix:\n\n\`\`\`suggestion\nconst t = '${token}';\n\`\`\``);
    expect(out).not.toContain('```suggestion');
    expect(hideSecrets('```suggestion\nconst t = 1;\n```')).toContain('```suggestion');
  });

  it('stays fast on long text', () => {
    const started = performance.now();
    hideSecrets((head + '\n' + 'A'.repeat(50) + ' ').repeat(2000));
    hideSecrets('A'.repeat(200_000));
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('GitHubForge', () => {
  it('never sends a known secret in a comment or a line comment', async () => {
    const sent: string[] = [];
    const exec: Exec = async (_cmd, args) => {
      sent.push(await fs.readFile(args[args.length - 1], 'utf8'));
      return { stdout: '' };
    };
    const forge = new GitHubForge(exec);
    await forge.postComment('a/b', 1, `leak ${token}`);
    await forge.postLineComments('a/b', 1, [{ path: 'a.ts', line: 1, body: `leak ${token}` }], 'sha');
    expect(sent).toHaveLength(2);
    for (const text of sent) {
      expect(text).toContain('[secret removed]');
      expect(text).not.toContain(token);
    }
  });
});
