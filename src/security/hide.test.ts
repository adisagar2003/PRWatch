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

  const mixed = 'aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9dE2fG4hJ6kL8mN1pQ3rS5';
  const hex = '3f9a1c7e5b2d8064'.repeat(4);

  it.each([
    ['GitLab', 'glpat-' + mixed.slice(0, 20)],
    ['Google OAuth secret', 'GOCSPX-' + mixed.slice(0, 28)],
    ['Google access', 'ya29.' + mixed],
    ['Google refresh', '1//0g' + mixed],
    ['Hugging Face', 'hf_' + mixed.slice(0, 34)],
    ['SendGrid', 'SG.' + mixed.slice(0, 22) + '.' + mixed.slice(0, 43)],
    ['Slack app', 'xapp-1-A012345-123456789012-' + hex],
    ['Stripe webhook', 'whsec_' + mixed.slice(0, 32)],
    ['PyPI', 'pypi-AgEIcHlwaS5vcmc' + mixed],
    ['DigitalOcean', 'dop_v1_' + hex],
    ['Docker', 'dckr_pat_' + mixed.slice(0, 27)],
    ['Groq', 'gsk_' + mixed.slice(0, 52)],
    ['xAI', 'xai-' + mixed],
    ['Linear', 'lin_api_' + mixed.slice(0, 40)],
  ])('removes a %s token without a name next to it', (_name, secret) => {
    expect(hideSecrets(`See ${secret} here.`)).toContain('See [secret removed] here.');
  });

  it('removes the password of a URL without a user name', () => {
    expect(hideSecrets(`redis://:${mixed.slice(0, 16)}@cache.acme.io:6379`)).not.toContain(mixed.slice(0, 16));
  });

  it.each([
    ['AWS credentials file', 'aws_secret_access_key = ', mixed.slice(0, 38) + '/+'],
    ['.env', 'DB_PASSWORD=', mixed.slice(0, 20)],
    ['.env, signs in the value', 'DB_PASSWORD="', 'aB3$dE5!fG7#hJ9%kL2&'],
    ['JSON', '"client_secret": "', mixed.slice(0, 28)],
    ['YAML', 'oauth_token: ', hex.slice(0, 40)],
    ['.npmrc', '//registry.acme.io/:_authToken=', hex.slice(0, 36)],
    ['.netrc', 'machine api.acme.io login me password ', mixed.slice(0, 24)],
    ['HTTP header', 'Authorization: Bearer ', mixed.slice(0, 40)],
    ['URL', 'https://acme.io/a?access_token=', hex.slice(0, 32)],
    ['Markdown', '- **API key**: `', mixed.slice(0, 32)],
    ['table', '| `JWT_SECRET` | `', mixed.slice(0, 32)],
    ['sentence', 'The password is `', mixed.slice(0, 20)],
  ])('removes a random value next to its name: %s', (_name, before, secret) => {
    const out = hideSecrets(`Before\n${before}${secret}`);
    expect(out).toContain(`Before\n${before}[secret removed]`);
    expect(out).not.toContain(secret.slice(-6));
  });

  it.each([
    'const token = await getAccessToken2FromRequest(request);',
    'const secret = process.env.JWT_SECRET_V2_PRODUCTION;',
    'password: string; apiKey?: string; token: AccessTokenV2Response',
    'API_KEY=your-api-key-goes-here-123',
    'token: ${{ secrets.GITHUB_TOKEN }}',
    'The token is checked in `src/auth/token2.ts:41`, see src/auth/session-token-v2.test.ts',
    'secret: arn:aws:secretsmanager:us-east-1:prod/database',
    'The password check uses createHash("sha256") and timingSafeEqual.',
    'This was fixed in commit ' + hex.slice(0, 40) + '.',
  ])('leaves normal code and text unchanged: %s', (text) => {
    expect(hideSecrets(text)).toBe(text);
  });

  it('stays fast on long text', () => {
    const started = performance.now();
    hideSecrets((head + '\n' + 'A'.repeat(50) + ' ').repeat(2000));
    hideSecrets('A'.repeat(200_000));
    hideSecrets('secret'.repeat(40_000));
    hideSecrets('password: '.repeat(20_000));
    hideSecrets('token=' + 'a1'.repeat(100_000));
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
