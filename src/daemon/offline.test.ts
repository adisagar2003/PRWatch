import { expect, it, vi } from 'vitest';
import { CommandError } from '../run-command.js';
import { isOffline, whenOnline } from './offline.js';

const gh = (text: string) => new CommandError('gh', 1, '', text);

it('knows the texts of gh and git for a lost network', () => {
  for (const text of [
    'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com',
    'Post "https://api.github.com/graphql": dial tcp 127.0.0.1:1: connect: connection refused',
    "fatal: unable to access 'https://github.com/a/b/': Failed to connect to github.com port 443 after 0 ms: Couldn't connect to server",
    "fatal: unable to access 'https://github.com/a/b/': Could not resolve host: github.com",
    "fatal: unable to access 'https://github.com/a/b/': The requested URL returned error: 502",
    'gh: Server Error (HTTP 502)',
  ]) expect(isOffline(gh(text)), text).toBe(true);
  for (const text of [
    'gh: Not Found (HTTP 404)', 'gh: Bad credentials (HTTP 401)', 'gh: Validation Failed (HTTP 422)',
    'GraphQL: Body is too long (maximum is 65536 characters) (addComment)',
    "fatal: couldn't find remote ref pull/5/head", 'fatal: write error: No space left on device',
  ]) expect(isOffline(gh(text)), text).toBe(false);
});

it('tries again only while GitHub is not reachable, and not forever', async () => {
  const lost = gh('error connecting to api.github.com');
  const back = vi.fn().mockRejectedValueOnce(lost).mockRejectedValueOnce(lost).mockResolvedValue('ok');
  expect(await whenOnline(back, [1, 1, 1])).toBe('ok');
  expect(back).toHaveBeenCalledTimes(3);

  const down = vi.fn().mockRejectedValue(lost);
  await expect(whenOnline(down, [1, 1])).rejects.toBe(lost);
  expect(down).toHaveBeenCalledTimes(3);

  const wrong = vi.fn().mockRejectedValue(gh('gh: Not Found (HTTP 404)'));
  await expect(whenOnline(wrong, [1, 1])).rejects.toThrow('404');
  expect(wrong).toHaveBeenCalledTimes(1);
});
