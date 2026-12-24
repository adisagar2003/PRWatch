import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render } from 'ink-testing-library';
import { RepoPicker } from './RepoPicker.js';

let list: () => Promise<string[]>;
vi.mock('../forge/github.js', () => ({ listUserRepos: () => list() }));

const ENTER = '\r';
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');
const settle = () => new Promise((r) => setTimeout(r, 60));
const none: string[] = [];

async function open(existing = none) {
  const onDone = vi.fn();
  const view = render(<RepoPicker existing={existing} onDone={onDone} />);
  await settle();
  const type = async (text: string) => { view.stdin.write(text); await settle(); };
  return { onDone, type, frame: () => (view.lastFrame() ?? '').replace(ANSI, '') };
}

beforeEach(() => { list = async () => ['me/atlas', 'me/acme-api-notes', 'me/site']; });

describe('the repo list', () => {
  it('still picks from your own repos', async () => {
    const { onDone, type } = await open();
    await type('site');
    await type(ENTER);
    expect(onDone).toHaveBeenCalledWith('me/site');
  });

  it('adds a repo that is not in the list, such as one from your team', async () => {
    const { onDone, type, frame } = await open();
    await type('acme/api');
    expect(frame()).toContain('add acme/api');
    await type(ENTER);
    expect(onDone).toHaveBeenCalledWith('acme/api');
  });

  it('finds your own repo from a pasted link, with no second row for it', async () => {
    const { onDone, type, frame } = await open();
    await type('https://github.com/Me/Atlas/pull/3');
    expect(frame()).not.toContain('add ');
    await type(ENTER);
    expect(onDone).toHaveBeenCalledWith('me/atlas');
  });

  it('does not offer a repo that you already watch', async () => {
    const { onDone, type, frame } = await open(['acme/api']);
    await type('Acme/API');
    expect(frame()).toContain('already watched');
    await type(ENTER);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('with no list', () => {
  beforeEach(() => { list = async () => { throw new Error('gh failed'); }; });

  it('explains a wrong name, and keeps the screen open', async () => {
    const { onDone, type, frame } = await open();
    await type('atlas');
    await type(ENTER);
    expect(onDone).not.toHaveBeenCalled();
    expect(frame()).toContain('Use owner/name or a GitHub link');
  });

  it('turns a link into owner/name', async () => {
    const { onDone, type } = await open();
    await type('https://github.com/acme/api');
    await type(ENTER);
    expect(onDone).toHaveBeenCalledWith('acme/api');
  });

  it('goes back on an empty line', async () => {
    const { onDone, type } = await open();
    await type(ENTER);
    expect(onDone).toHaveBeenCalledWith(null);
  });
});
