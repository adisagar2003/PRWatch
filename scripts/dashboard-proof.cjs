// Render the packaged page with synthetic data. No GitHub account, tokens or user state.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const now = Date.UTC(2026, 11, 22, 14);
const since = (minutes) => new Date(now - minutes * 60000).toISOString();
const repos = ['sample/Atlas', 'sample/Relay', 'sample/Console'];
const merged = Array.from({ length: 60 }, (_, i) =>
  Array.from({ length: [4, 2, 6, 3, 1, 4, 2, 1, 4, 3, 5, 2, 2, 1, 3, 4, 1][i % 17] }, (_, j) => {
    const offset = 1440 * i + 45 * j;
    return {
      title: [
        'Restore saved filters',
        'Add a branch selector',
        'Retry interrupted syncs',
        'Explain review status',
        'Fix compact navigation',
        'Update quick start',
      ][j],
      number: 600 - i * 10 - j,
      repo: repos[(i + j) % 3],
      merged: since(offset),
      created: since(offset + 75 + ((i * 37) % 150) + 12 * j),
      review: since(offset + 55 + ((i * 18) % 90)),
      head: (600 - i * 10 - j).toString(16).padEnd(40, '0'),
    };
  }),
).flat();
const open = [
  ['Add a search shortcut', 'Checking', 'Checks in progress', 'Running', 'Missing', 'Medium'],
  ['Handle expired sessions', 'Blocked', 'Resolve security findings', 'Pass', 'Block', 'High'],
  ['Refine empty states', 'Needs you', 'Review required', 'Pass', 'Clear', 'Medium'],
  ['Document the export command', 'Ready', 'Checks passed · manual merge', 'Pass', 'Clear', 'Low'],
  ['Paginate project history', 'Checking', 'Checks in progress', 'Running', 'Clear', 'Medium'],
  ['Run tests on Node 22', 'Blocked', 'CI failed', 'Fail', 'Stale', 'High'],
  ['Display author initials', 'Needs you', 'Security · incomplete', 'Pass', 'Incomplete', 'Medium'],
  ['Clarify setup instructions', 'Ready', 'Checks passed · manual merge', 'Pass', 'Clear', 'Low'],
].map(([title, lane, why, ci, security, risk], i) => ({
  title,
  repo: repos[i % 3],
  number: 630 - i,
  created: since(80 + 100 * i),
  author: 'dev',
  head: 'b'.repeat(40),
  base: 'main',
  additions: 14,
  deletions: 2,
  review: 'APPROVED',
  paths: [risk === 'Low' ? 'README.md' : 'src/app.ts'],
  lane,
  why,
  ci,
  security,
  risk,
}));

async function run() {
  const home = await mkdtemp(join(tmpdir(), 'prw-browser-proof-'));
  process.env.PRWATCH_HOME = home;
  const { serve } = await import('../dist/dashboard/server.js');
  const { loadConfig, saveConfig } = await import('../dist/config.js');
  // GitHub fails first. Retry must then load the real page at once.
  let broken = true;
  const { server, url } = await serve(async () => ({
    ...(broken ? { failed: repos, problem: 'gh is not logged in → gh auth login' } : {}),
    at: since(0),
    repos,
    merged,
    open,
    jobs: merged.slice(0, 52).map((m, i) => ({
      repo: m.repo,
      pr: m.number,
      at: m.merged,
      outcome: i % 12 ? 'posted' : 'failed',
      durationMs: 47000,
    })),
    warnings: [],
    mode: (await loadConfig()).security,
    flags: (await loadConfig()).flags,
  }));
  let browser;
  try {
    assert.equal((await fetch(new URL('/api', url))).status, 404);
    assert.equal((await fetch(url + 'api', { method: 'POST' })).status, 404);
    await mkdir('proof', { recursive: true });
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(url);
    await page.getByText('First, fix this: gh is not logged in').waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.stat').count(), 0);
    broken = false;
    await page.locator('.unavailable').getByRole('button', { name: 'Retry' }).click();
    await page.locator('.tile').first().waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.tile').count(), 8);
    assert.equal(await page.locator('.graph').count(), 2);
    assert.equal(await page.locator('.proof').count(), 6);
    await page.screenshot({ path: 'proof/overview.png', fullPage: true });
    await page.getByRole('button', { name: 'Last 7 days' }).click();
    assert.equal(await page.locator('[data-stack]').count(), 7);
    await page.getByLabel('Time metric').selectOption('1');
    await page.getByRole('button', { name: /Filter High risk/ }).click();
    assert.equal(await page.locator('.tile').count(), 2);
    await page.locator('.tile').first().click();
    await page.getByText('Open on GitHub').waitFor();
    await page.getByText('Back to overview').click();
    await page.getByRole('button', { name: 'Clear active filter' }).click();
    await page.getByLabel('Project', { exact: true }).selectOption(repos[0]);
    assert.equal(await page.locator('.tile').count(), 3);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'proof/mobile.png', fullPage: true });
    // The theme follows the system until toggled, survives a reload, and returns to the system on match.
    const theme = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    const cookies = async () => (await page.context().cookies()).filter((c) => c.name === 'prwatch-theme').length;
    const night = await theme();
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    const day = await theme();
    assert.notEqual(day, night);
    await page.reload();
    await page.getByRole('button', { name: 'Switch to dark mode' }).waitFor();
    assert.equal(await theme(), day);
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    assert.equal(await theme(), night);
    assert.equal(await cookies(), 0);
    await page.locator('.proof').first().click();
    await page.getByText('No preview attached to this merge.').waitFor();
    await page.getByText('Back to overview').click();

    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    const coverage = page.getByRole('dialog', { name: 'Settings' });
    const radio = (name) => coverage.getByRole('radio', { name });
    const save = coverage.getByRole('button', { name: 'Save changes' });
    const checked = async (mode) => {
      await coverage.locator('input[value="' + mode + '"]:enabled:checked').waitFor({ timeout: 5000 });
    };
    await settings.click();
    await checked('off');
    assert(await save.isDisabled());
    await radio(/Built-in/).check();
    await page.screenshot({ path: 'proof/settings-mobile.png' });
    await coverage.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await loadConfig()).security, 'off');
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.getByRole('button', { name: 'Security', exact: true }).click();
    await page.getByRole('button', { name: 'Change coverage' }).click();
    await checked('off');
    await radio(/Built-in/).check();
    await page.screenshot({ path: 'proof/settings.png' });
    await save.click();
    await coverage.waitFor({ state: 'hidden' });
    assert.equal((await loadConfig()).security, 'builtin');
    await page.reload();
    await settings.click();
    await checked('builtin');
    await radio(/Full/).check();
    await save.click();
    await coverage.waitFor({ state: 'hidden' });
    assert.equal((await loadConfig()).security, 'full');
    await settings.click();
    await checked('full');
    await radio(/^Off/).check();
    await saveConfig({ ...(await loadConfig()), security: 'builtin' });
    await save.click();
    await coverage.getByText(/Coverage changed elsewhere/).waitFor({ timeout: 5000 });
    assert.equal((await loadConfig()).security, 'builtin');
    await coverage.getByRole('button', { name: 'Reload' }).click();
    await checked('builtin');
    await radio(/^Off/).check();
    await save.click();
    await coverage.waitFor({ state: 'hidden' });
    assert.equal((await loadConfig()).security, 'off');
    // A Beta switch saves at once, shows its feature, and removes it again.
    const beta = coverage.getByRole('switch', { name: /Next PR/ });
    const next = page.getByRole('button', { name: /^Next: Final check/ });
    assert.equal(await next.count(), 0);
    await settings.click();
    await beta.click();
    await next.waitFor({ state: 'attached' });
    assert.deepEqual((await loadConfig()).flags, { 'next-pr': true });
    await page.screenshot({ path: 'proof/flags.png' });
    await coverage.getByRole('button', { name: 'Cancel' }).click();
    await page.screenshot({ path: 'proof/next-pr.png' });
    await settings.click();
    await beta.click();
    await next.waitFor({ state: 'detached' });
    assert.deepEqual((await loadConfig()).flags, {});
    await coverage.getByRole('button', { name: 'Cancel' }).click();
    // Simulate a read-only host and a permission change after the panel opens.
    await page.route('**/settings', (route) =>
      route.fulfill({ json: { security: 'off', agent: 'claude', readOnly: true } }),
    );
    await settings.click();
    await checked('off');
    await coverage.getByText('Read-only session. Saved coverage is Off.').waitFor();
    assert(await save.isHidden());
    await radio(/Full/).check();
    await coverage.getByText('prw dashboard --security full', { exact: true }).waitFor();
    await page.screenshot({ path: 'proof/settings-read-only.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'proof/settings-read-only-mobile.png' });
    await page.unroute('**/settings');
    await coverage.getByRole('button', { name: 'Reload' }).click();
    await checked('off');
    await radio(/Built-in/).check();
    await page.route('**/settings', (route) => route.fulfill({ status: 403, json: { error: 'read_only' } }));
    await save.click();
    await coverage.getByText('prw dashboard --security builtin', { exact: true }).waitFor();
    assert(await save.isHidden());
    assert.equal((await loadConfig()).security, 'off');
    assert.deepEqual(errors, []);
    console.log(
      'Dashboard proof passed: local access, charts, ranges, metric, filters, details, merged items and SecurityWatch settings.',
    );
  } finally {
    await browser?.close();
    server.close();
    await rm(home, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
