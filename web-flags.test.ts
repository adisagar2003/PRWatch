import { expect, it } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

const script = fs.readFileSync(new URL('./web/flags.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('./web/index.html', import.meta.url), 'utf8');

/** Run the real script against fake [data-flag] elements. Returns the visible ones. */
function visible(search: string, names = ['check', 'other']) {
  const items = names.map((flag) => ({ dataset: { flag }, hidden: true }));
  vm.runInNewContext(script, {
    URLSearchParams,
    location: { search },
    document: { querySelectorAll: () => items },
  });
  return items.filter((i) => !i.hidden).map((i) => i.dataset.flag);
}

it('keeps every flag off by default', () => {
  expect(visible('')).toEqual([]);
  expect(visible('?flags=')).toEqual([]);
});

it('turns on only the named flags', () => {
  expect(visible('?flags=check')).toEqual(['check']);
  expect(visible('?flags=check,other')).toEqual(['check', 'other']);
});

it('ignores unknown or broken flags', () => {
  for (const search of ['?flags=nope', '?flags=%E0%A4%A', '?flags=[object]', '?flag=check', '?flags=CHECK']) {
    expect(visible(search)).toEqual([]);
  }
});

it('hides flagged content in the page itself, so it stays off without JavaScript', () => {
  const tags = page.match(/<[^>]*data-flag=[^>]*>/g) ?? [];
  expect(tags.length).toBeGreaterThan(0);
  for (const tag of tags) expect(tag).toMatch(/\shidden[\s>]/);
});
