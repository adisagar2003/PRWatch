import React, { useEffect, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { Menu } from './Menu.js';
import { Banner, bannerLayout, linesOf } from './Banner.js';
import { RepoPicker } from './RepoPicker.js';
import { Dashboard, problem, useDaemonData, reviewsOf } from './Dashboard.js';
import { BBox, Keys, keyLines, theme, useNow, useTerminalSize } from './btop.js';
import { prUrl } from './data.js';
import { openUrl } from './open.js';
import { updateConfig, type Config, type AgentName } from '../config.js';
import { installService, serviceInstalled, uninstallService } from '../service.js';
import { detectInstalledAgents } from '../agents/index.js';

type Screen = 'dashboard' | 'repos' | 'repos-add' | 'agent' | 'service';

export function App({
  initialConfig,
  open = openUrl,
}: {
  initialConfig: Config;
  /** Injected in tests so ⏎ doesn't launch a browser. */
  open?: (url: string) => void;
}) {
  const { exit } = useApp();
  const [config, setConfig] = useState(initialConfig);
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(0);
  const [showLog, setShowLog] = useState(false);
  const { cols, rows } = useTerminalSize();
  const now = useNow(1000);
  const data = useDaemonData(config.agent);
  const width = Math.max(40, cols);
  const list = reviewsOf(data);
  const fix = problem(config, data);
  const empty = config.repos.length === 0 && list.length === 0;

  const keys: Array<[string, string]> =
    screen !== 'dashboard' ? [['↑↓', 'move'], ['⏎', 'select'], ['esc', 'back']]
      : empty ? [['r', 'add a repo'], ['a', 'agent'], ['q', 'quit']]
        : [['↑↓', 'move'], ['⏎', 'open PR'], ['l', showLog ? 'reviews' : 'log'], ['r', 'repos'], ['a', 'agent'], ['s', 'security'], ['c', 'auto-fix'], ['i', 'service'], ['q', 'quit']];
  const hints = keyLines(keys, width);
  const bodyHeight = Math.max(8, rows - 1 - hints.length);
  const bannerHeight = bodyHeight - 3 - linesOf(fix ? `First, fix this: ${fix}` : 'x'.repeat(64), width - 4);
  // Not justifyContent="center": with an odd number of free lines, Ink puts one text line on another.
  const welcomeTop = Math.max(0, Math.floor((bannerHeight - bannerLayout(width - 4, bannerHeight).lines) / 2));
  const about = `${config.repos.length} repo${config.repos.length === 1 ? '' : 's'} · ${config.agent} · ${config.profile} `;
  // In a narrow terminal, a message is more useful than the summary.
  const showAbout = message === '' || 13 + message.length + about.length <= width;

  const update = (
    patch: Partial<Config> | ((latest: Config) => Partial<Config>),
    messageFor?: (saved: Config) => string,
  ) => {
    updateConfig(latest => typeof patch === 'function' ? patch(latest) : patch)
      .then(next => {
        if (!next) return;
        setConfig(next);
        if (messageFor) setMessage(messageFor(next));
      })
      .catch((e) => setMessage(`could not save config: ${(e as Error).message}`));
  };

  useInput((input, key) => {
    if (screen !== 'dashboard') {
      if (key.escape) setScreen('dashboard');
      return; // sub-screens own their keys
    }
    setMessage('');
    const max = Math.max(0, list.length - 1);
    if (key.upArrow || input === 'k') setSelected((s) => Math.max(0, Math.min(s, max) - 1));
    else if (key.downArrow || input === 'j') setSelected((s) => Math.min(max, s + 1));
    else if (key.return && !showLog) {
      const r = list[Math.min(selected, max)];
      if (r) {
        open(prUrl(r.repo, r.pr));
        setMessage(`opened ${r.repo}#${r.pr} in your browser`);
      }
    } else if (input === 'l') setShowLog((v) => !v);
    else if (input === 'r') setScreen('repos');
    else if (input === 'a') setScreen('agent');
    else if (input === 's') {
      update(({ security }) => ({
        security: security === 'off' ? 'builtin' : security === 'builtin' ? 'full' : 'off',
      }), next => `security ${next.security}`);
    }
    else if (input === 'c') {
      update(latest => ({ autoResolveConflicts: !latest.autoResolveConflicts }),
        next => `conflict auto-fix ${next.autoResolveConflicts ? 'on' : 'off'}`);
    }
    else if (input === 'i') setScreen('service');
    else if (input === 'q') exit();
  });

  return (
    <Box flexDirection="column" width={width} height={rows}>
      <Box width={width} justifyContent="space-between">
        <Text wrap="truncate">
          <Text color={theme.accent} bold> ◉ prwatch</Text>
          {message !== '' && <Text color={theme.warn}>   {message}</Text>}
        </Text>
        {showAbout && <Text color={theme.dim}>{about}</Text>}
      </Box>

      {screen === 'dashboard' && (empty ? (
        <BBox title="welcome" width={width} height={bodyHeight}>
          <Box flexDirection="column" alignItems="center" marginTop={welcomeTop}>
            <Banner width={width - 4} height={bannerHeight} />
            <Box marginTop={1} flexShrink={0}>
              {fix ? <Text color={theme.warn}>First, fix this: {fix}</Text> : <Text color={theme.text}>
                nothing watched yet · press <Text color={theme.key} bold>r</Text> to add a repo, then run{' '}
                <Text color={theme.title} bold>prw daemon</Text>
              </Text>}
            </Box>
          </Box>
        </BBox>
      ) : (
        <Dashboard config={config} data={data} selected={selected} showLog={showLog} width={width} height={bodyHeight} now={now} />
      ))}

      {screen === 'repos' && (
        <BBox title="repos" width={width} height={bodyHeight}>
          <Text color={theme.dim}>⏎ on a repo stops watching it</Text>
          {/* The key puts the cursor back on "add a repo" after each change, so enter does not remove the next repo. */}
          <Menu
            key={config.repos.join()}
            rows={bodyHeight - 3}
            items={['add a repo', ...config.repos.map((r) => `remove ${r}`)]}
            onSelect={(_item, index) => {
              if (index === 0) return setScreen('repos-add');
              const gone = config.repos[index - 1];
              update(({ repos }) => ({ repos: repos.filter((r) => r !== gone) }), () => `stopped watching ${gone}`);
            }}
          />
        </BBox>
      )}
      {screen === 'repos-add' && (
        <BBox title="add a repo" width={width} height={bodyHeight}>
          <RepoPicker
            existing={config.repos}
            onDone={(repo) => {
              if (repo && !config.repos.some((r) => r.toLowerCase() === repo.toLowerCase())) update({ repos: [...config.repos, repo] }, () => `watching ${repo}`);
              setScreen('repos');
            }}
          />
        </BBox>
      )}
      {screen === 'agent' && (
        <BBox title="agent" width={width} height={bodyHeight}>
          <AgentPicker onPick={(name) => { update({ agent: name }); setScreen('dashboard'); }} />
        </BBox>
      )}
      {screen === 'service' && (
        <BBox title="service" width={width} height={bodyHeight}>
          <ServiceScreen onDone={(msg) => { setMessage(msg); setScreen('dashboard'); }} />
        </BBox>
      )}

      <Keys lines={hints} />
    </Box>
  );
}

function AgentPicker({ onPick }: { onPick: (name: AgentName) => void }) {
  const [installed, setInstalled] = useState<AgentName[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    detectInstalledAgents()
      .then((a) => setInstalled(a.map((x) => x.name)))
      .catch((e) => setError((e as Error).message));
  }, []);
  if (error !== null) return <Text color={theme.bad}>⚠ agent detection failed: {error}</Text>;
  if (installed === null) return <Text color={theme.dim}>detecting installed agents…</Text>;
  if (installed.length === 0) return <Text color={theme.bad}>⚠ No agents found. Install claude, codex, or opencode first.</Text>;
  return <Menu items={installed} onSelect={(item) => onPick(item as AgentName)} />;
}

function ServiceScreen({ onDone }: { onDone: (msg: string) => void }) {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void serviceInstalled().then(setInstalled); }, []);
  if (installed === null) return null;
  if (busy) return <Text color={theme.dim}>one moment…</Text>;
  const act = (run: () => Promise<unknown>, done: string) => {
    setBusy(true);
    run().then(() => onDone(done)).catch((e) => onDone(`service: ${(e as Error).message}`));
  };
  return (
    <>
      <Text color={theme.dim}>{installed ? 'PRWatch starts at login' : 'start PRWatch now, and at login'}</Text>
      <Menu
        items={installed ? ['install again', 'stop and remove'] : ['install']}
        onSelect={(_item, index) => (index === 0
          ? act(() => installService(), 'service installed')
          : act(() => uninstallService(), 'service stopped and removed'))}
      />
    </>
  );
}
