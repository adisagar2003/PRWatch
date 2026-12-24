import { expect, it } from 'vitest';
import { quietMentions } from './quiet-mentions.js';

const Z = '\u200b';

it('stops a mention, and keeps how the text looks', () => {
  expect(quietMentions('Ask @octocat or @acme/security.')).toBe(`Ask @${Z}octocat or @${Z}acme/security.`);
  expect(quietMentions('(@a) **@b** _@c_ \\@d')).toBe(`(@${Z}a) **@${Z}b** _@${Z}c_ \\@${Z}d`);
  expect(quietMentions('&#64;octocat &#x40;b @&#111;ctocat')).toBe(`&#64;${Z}octocat &#x40;${Z}b @${Z}&#111;ctocat`);
});

it('does not change code, emails or versions', () => {
  for (const same of [
    'Use `@Injectable()` and `npm i @types/node`.',
    'Fix:\n\n```ts\n@Injectable()\nclass A {}\n```\n\nDone.',
    '1. Fix:\n   ```ts\n   @Input() a;\n   ```\n2. Next',
    '```suggestion\n@Input() a;\n```',
    'If n < 3, use `@Injectable()`.',
    'Mail me@example.com, use react@18.2.0, clone git@github.com:a/b.git',
    '| File | Note |\n|---|---|\n| `@types/node` | old |',
    '<!-- prwatch -->\nUse `@media`.',
  ]) expect(quietMentions(same)).toBe(same);
});

it('keeps a link working', () => {
  expect(quietMentions('See https://www.npmjs.com/package/@types/node now')).toBe('See https://www.npmjs.com/package/%40types/node now');
});

it('is not fooled by text that only looks like code', () => {
  for (const text of [
    '`a\n` @victim `b`', '\\` @victim `', '| ` | @victim | ` |', '<a title="`"> @victim <a title="`">',
    '- ```\n@victim', '> ```\n@victim', '- a\n  ```\n@victim', '<div>\n```\n@victim\n```', '<pre>\n\n` @victim `',
    'www.a.com/` @victim `', '`\n```\ncode\n\n```\n@victim', '<!-- x --> ` @victim `', '<div>&#32@victim</div>',
  ]) expect(quietMentions(text), text).not.toMatch(/@victim/);
});

it('never offers a one-click fix with an invisible character in it', () => {
  const out = quietMentions('<pre>\n\n```suggestion\n@Input() a;\n```');
  expect(out).toContain(`@${Z}Input`);
  expect(out).not.toContain('suggestion');
});
