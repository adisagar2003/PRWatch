import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import { listUserRepos } from '../forge/github.js';
import { fuzzyFilter } from './fuzzy.js';
import { parseRepo } from '../repo-name.js';
import { ui } from './ui.js';

const VISIBLE = 8;

/**
 * Add-repo screen: fuzzy-pick from the user's own GitHub repos, or name any other
 * repo, such as a team's. Only the text input shows when `gh` can't list repos.
 */
export function RepoPicker({
  existing,
  onDone,
}: {
  existing: string[];
  onDone: (repo: string | null) => void;
}) {
  const [repos, setRepos] = useState<string[] | null>(null); // null = loading
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    listUserRepos()
      .then((all) => {
        if (!alive) return;
        setRepos(all.filter((r) => !existing.includes(r)));
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [existing]);

  if (failed) return <ManualEntry reason="couldn't list your repos via gh" onDone={onDone} />;
  if (repos === null)
    return (
      <Box flexDirection="column">
        <Text dimColor>loading your repos…</Text>
      </Box>
    );
  if (repos.length === 0)
    return <ManualEntry reason="no new repos found to pick from" onDone={onDone} />;

  return <Picker repos={repos} existing={existing} onDone={onDone} />;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function Picker({ repos, existing, onDone }: {
  repos: string[]; existing: string[]; onDone: (repo: string | null) => void;
}) {
  const [filter, setFilter] = useState('');
  const [cursor, setCursor] = useState(0);

  const { matches, other, watched } = useMemo(() => {
    const typed = parseRepo(filter);
    const own = typed && repos.find((r) => same(r, typed));
    if (own) return { matches: [own] };
    const found = fuzzyFilter(typed ?? filter, repos);
    if (typed && existing.some((r) => same(r, typed))) return { matches: found, watched: typed };
    return { matches: typed ? [...found, typed] : found, other: typed };
  }, [filter, repos, existing]);

  // Keep the cursor inside the (shrinking/growing) match list as you type.
  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, matches.length - 1)));
  }, [matches.length]);

  useInput((_input, key) => {
    if (key.upArrow) setCursor((c) => Math.max(0, c - 1));
    if (key.downArrow) setCursor((c) => Math.min(matches.length - 1, c + 1));
    if (key.return && matches.length > 0) onDone(matches[cursor]);
  });

  // Scroll a VISIBLE-row window so the cursor stays on screen.
  const start = Math.min(Math.max(0, cursor - VISIBLE + 1), Math.max(0, matches.length - VISIBLE));
  const window = matches.slice(start, start + VISIBLE);

  return (
    <Box flexDirection="column">
      <Text color={ui.info}>{matches.length - (other ? 1 : 0)}/{repos.length} repos</Text>
      <Box>
        <Text color={ui.info}>filter </Text>
        <Text dimColor>❯ </Text>
        <TextInput value={filter} onChange={setFilter} placeholder="find, or paste a GitHub link" />
      </Box>
      {watched
        ? <Text dimColor>{watched} is already watched</Text>
        : matches.length === 0 && <Text dimColor>no match · for another repo, type owner/name</Text>}
      {window.map((repo, i) => {
        const selected = start + i === cursor;
        return (
          <Text key={repo} color={selected ? 'cyan' : undefined} bold={selected} dimColor={!selected}>
            {selected ? '❯ ' : '  '}
            {repo === other ? `add ${repo}` : repo}
          </Text>
        );
      })}
    </Box>
  );
}

function ManualEntry({ reason, onDone }: { reason: string; onDone: (repo: string | null) => void }) {
  const [value, setValue] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = (text: string) => {
    if (text.trim() === '') return onDone(null);
    const repo = parseRepo(text);
    if (repo) onDone(repo);
    else setWrong(true);
  };
  return (
    <Box flexDirection="column">
      <Text color={ui.warn}>⚠ {reason} — enter it manually</Text>
      <Box>
        <Text color={ui.info}>owner/name </Text>
        <Text dimColor>❯ </Text>
        <TextInput value={value} onChange={(v) => { setValue(v); setWrong(false); }} onSubmit={submit} />
      </Box>
      {wrong && <Text color={ui.warn}>Use owner/name or a GitHub link</Text>}
    </Box>
  );
}
