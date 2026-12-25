import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** A release is the file that `npm pack` makes. */
it('the release package has the current code, also when an old build is in the folder', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-pack-'));
  try {
    const source = path.join(dir, 'source');
    for (const name of ['src', 'dashboard', 'package.json', 'tsconfig.json', 'README.md', 'CHANGELOG.md']) {
      await fs.cp(name, path.join(source, name), { recursive: true });
    }
    await fs.symlink(path.resolve('node_modules'), path.join(source, 'node_modules'));
    await fs.mkdir(path.join(source, 'dist'));
    await fs.writeFile(path.join(source, 'dist', 'index.js'), "console.log('old build');");
    await fs.writeFile(path.join(source, 'dist', 'removed.js'), '');

    execFileSync('npm', ['pack', '--pack-destination', dir], { cwd: source, stdio: 'pipe' });
    const file = (await fs.readdir(dir)).find((f) => f.endsWith('.tgz'))!;
    execFileSync('tar', ['xzf', file], { cwd: dir });
    const app = path.join(dir, 'package');
    await fs.symlink(path.resolve('node_modules'), path.join(app, 'node_modules'));

    const help = execFileSync(process.execPath, [path.join(app, 'dist', 'index.js'), '--help'], { encoding: 'utf8' });
    expect(help).toContain('prw daemon');
    expect(await fs.readdir(path.join(app, 'dist'))).not.toContain('removed.js');
    expect(await fs.readdir(path.join(app, 'dashboard'))).toEqual(await fs.readdir('dashboard'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 60_000);
