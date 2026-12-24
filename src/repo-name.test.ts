import { expect, it } from 'vitest';
import { parseRepo } from './repo-name.js';

it('accepts owner/name and GitHub links', () => {
  for (const text of [
    'acme/api', ' acme/api ', 'https://github.com/acme/api', 'http://www.github.com/acme/api/', 'github.com/acme/api.git',
    'https://github.com/acme/api/pull/12?tab=files#top', 'git@github.com:acme/api.git', 'ssh://git@github.com/acme/api.git',
  ]) expect(parseRepo(text), text).toBe('acme/api');
  expect(parseRepo('My-Org/next.js_2')).toBe('My-Org/next.js_2');
});

it('refuses everything else', () => {
  for (const text of [
    '', 'atlas', 'acme/', '/api', 'acme/api/extra', 'acme/a b', '-x/api', 'acme/..', 'acme/.', '../api', 'acme/.git',
    'https://gitlab.com/acme/api', 'https://github.com/acme', 'https://evil.com/github.com/acme/api',
  ]) expect(parseRepo(text), text).toBeUndefined();
});
