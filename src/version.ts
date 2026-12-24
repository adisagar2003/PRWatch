import { readFileSync } from 'node:fs';

/** The version on the disk now. After an update, a program that still runs is older than this. */
export const installedVersion = (): string =>
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
