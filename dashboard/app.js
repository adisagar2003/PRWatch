import { mountLighthouse } from './lighthouse.js';
import { openSettings, settingsOpen, modeNames } from './settings.js';
import { nextPr } from './next.js';
import { period } from './stats.js';

const el = document.getElementById('pw-progress');
const s = { repo: '', scope: 0, days: 14, metric: 0, section: 0, selected: null, limit: 6 };
const prefs = { height: 162 };
let data,
  projects,
  fetching = false,
  error = '';
const esc = (x) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const date = (at) =>
  new Date(at).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const age = (at) => {
  const minutes = Math.max(0, Math.floor((Date.parse(data.at) - Date.parse(at)) / 60000));
  return minutes < 60
    ? minutes + 'm'
    : minutes < 1440
      ? Math.floor(minutes / 60) + 'h'
      : Math.floor(minutes / 1440) + 'd';
};
const icons = {
  settings:
    'M3 6h7m4 0h7M3 12h2m4 0h12M3 18h11m4 0h3M10 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M14 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  chart: 'M3 3v18h18M8 16v-5M13 16V5M18 16V8',
  jobs: 'M3 4h18v6H3zM3 14h18v6H3z',
  'git-pull-request':
    'M6 8v13M4 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 5h3q4 0 4 4v7M15 2l-3 3 3 3M17 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  'git-merge':
    'M6 7v11M4 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 7q1 9 11 9M17 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 20a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  repo: 'M5 3h14v18H5zM5 16h14M9 7h6',
  timer: 'M4 14a8 8 0 1 0 16 0a8 8 0 1 0-16 0M10 2h4M12 14l3-4',
  shield: 'M12 2l9 4v5q0 7-9 11-9-4-9-11V6zM8 12l3 3 5-6',
  gauge: 'M3 18a10 10 0 1 1 18 0H3zM12 15l4-6',
  check: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M7 12l4 4 6-8',
  stop: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M7 12h10',
  user: 'M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21q0-8 8-8t8 8',
  workflow: 'M2 2h8v8H2zM14 14h8v8h-8zM6 10v8h8',
  'chevron-down': 'M5 9l7 7 7-7',
  'chevron-up': 'M5 15l7-7 7 7',
  'chevron-right': 'M9 5l7 7-7 7',
  'arrow-down-right': 'M5 5l14 14M8 19h11V8',
  'arrow-up-right': 'M5 19L19 5M8 5h11v11',
  minus: 'M5 12h14',
  x: 'M5 5l14 14M5 19L19 5',
  refresh: 'M20 9a9 9 0 1 0 0 6M20 3v6h-6',
  back: 'M10 5l-7 7 7 7M3 12h17',
  sun: 'M7.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M19 5l-1.4 1.4M6.4 17.6L5 19',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z',
};
const ic = (n, c = '') =>
  '<svg aria-hidden="true" class="' +
  c +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[n] +
  '"/></svg>';
const btn = (action, label, cls = '', more = '') =>
  '<button type="button" data-do="' + action + '" class="' + cls + '" ' + more + '>' + label + '</button>';
const on = (x) => 'aria-pressed="' + String(x) + '"';
const label = (x) => 'aria-label="' + esc(x) + '"';
const projectIssues = () => data.open.filter(inProject);
const inProject = (p) => !s.repo || s.repo === p.repo;
const filtered = (scope) => projectIssues().filter((p) => filters[scope][1](p));
const filters = [
  ['All', () => true],
  ['Needs me', (p) => p.lane === 'Needs you'],
  ['Ready', (p) => p.lane === 'Ready'],
  ['CI unresolved', (p) => p.ci !== 'Pass'],
  ['Security unresolved', (p) => p.security !== 'Clear'],
  ['High risk or unknown', (p) => p.risk === 'High' || p.risk === 'Unknown'],
];
const danger = (p) => ['Block', 'Fixes'].includes(p.security);
const minFmt = (m) =>
  m == null ? '—' : m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
const pct = (a, b, volume) => {
  if (b == null || b === 0 || a == null) return '';
  const change = Math.round((100 * (a - b)) / b);
  const tone = volume ? 'key' : change < 0 ? 'green' : change > 0 ? 'amber' : 'dim';
  const txt = change > 0 ? 'arrow-up-right' : change < 0 ? 'arrow-down-right' : 'minus';
  const comp = (volume ? b + ' merged' : minFmt(b)) + ' in previous ' + s.days + ' days';
  return (
    '<span class="delta ' +
    tone +
    '" title="' +
    comp +
    '">' +
    ic(txt) +
    Math.abs(change) +
    '%</span><span class="dim mini mini-compare">vs prior ' +
    s.days +
    'd</span>'
  );
};
const shortRepo = (r) => r.split('/').at(-1);
const prUrl = (repo, number) =>
  'https://github.com/' + repo.split('/').map(encodeURIComponent).join('/') + '/pull/' + encodeURIComponent(number);
const legend = (counts, numbers = false) =>
  counts
    .map(
      (count, i) =>
        '<span class="chip" title="' +
        esc(projects[i]) +
        '"><span class="swatch p' +
        i +
        '"></span>' +
        esc(shortRepo(projects[i])) +
        (numbers ? ' <b>' + count + '</b>' : '') +
        '</span>',
    )
    .join('');

function health() {
  const open = projectIssues();
  const group = (name, icon, key, bad, mark) => {
    const count = filtered(key).length;
    const failed = open.filter(bad).length;
    const text = !open.length
      ? 'No PRs'
      : failed
        ? failed + (key === 5 ? ' high' : key === 4 ? ' flagged' : ' failed')
        : count
          ? count + ' unresolved'
          : key === 5
            ? 'No high risk'
            : key === 4
              ? 'All clear'
              : 'All passed';
    const segments = open
      .map(mark)
      .sort()
      .map((tone) => '<i class="' + tone + '"></i>')
      .join('');
    const html =
      '<span class="healthname">' +
      ic(icon, 'dim') +
      name +
      '<span class="push ' +
      (failed ? 'rose' : count ? 'sky' : 'green') +
      '">' +
      text +
      '</span>' +
      ic('chevron-right', 'dim endIcon') +
      '</span>' +
      '<span class="segments">' +
      segments +
      '</span>';
    return btn(
      'filter:' + key,
      html,
      'healthrow',
      on(s.scope === key) + ' ' + label(name + ' · ' + text + ' · Filter ' + filters[key][0]),
    );
  };
  return (
    '<section class="panel health"><div class="line pname">Open PR health<span class="mini dim push">Now · ' +
    open.length +
    ' PRs</span></div>' +
    group(
      'CI checks',
      'workflow',
      3,
      (p) => p.ci === 'Fail',
      (p) => (p.ci === 'Fail' ? 'fail' : p.ci === 'Pass' ? 'ok' : 'pending'),
    ) +
    group('Security', 'shield', 4, danger, (p) =>
      danger(p) ? 'fail' : p.security === 'Clear' ? 'ok' : 'pending',
    ) +
    group(
      'Merge risk',
      'gauge',
      5,
      (p) => p.risk === 'High',
      (p) => (p.risk === 'High' ? 'fail' : p.risk === 'Unknown' ? 'pending' : p.risk === 'Medium' ? 'med' : 'neutral'),
    ) +
    '</section>'
  );
}
function nextCard() {
  if (!data.flags?.['next-pr']) return '';
  const next = nextPr(projectIssues());
  if (!next) return '<div class="panel next dim">All clear. No PR needs you now.</div>';
  return btn(
    'pr:' + data.open.indexOf(next.pr),
    '<b>' + next.action + '</b><span class="title">' + esc(next.pr.title) + '</span>' +
      '<span class="dim small">' + esc(next.pr.why) + '</span>' + ic('chevron-right', 'push'),
    'panel next',
    label('Next: ' + next.action + ' · ' + next.pr.title),
  );
}
let current, prior;

const sections = [
  ['Dashboard', 'chart'],
  ['Pull requests', 'git-pull-request'],
  ['Merged', 'git-merge'],
  ['Review jobs', 'jobs'],
  ['Security', 'shield'],
];
function sidebar() {
  return (
    '<nav class="rail"><div class="brand"><span class="brandbox">' +
    '<svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor"><path d="M15 0h2v3h3l3 4H9l3-4h3zM10 8h2v5h8V8h2v5h2v3H8v-3h2zM12 17h8l.6 4h-9.2zM10.9 24h10.2l.6 4H10.3zM6 29h20v3H6z"/><path fill="#e9a02b" d="M14 8h4v4h-4zM7 9v3l-7 1V8zm18 0v3l7 1V8z"/></svg>' +
    '</span>PRWatch</div>' +
    sections
      .map(([name, icon], i) =>
        btn(
          'section:' + i,
          ic(icon) + '<span>' + name + '</span>',
          'navitem',
          on(s.section === i) + ' ' + label(name),
        ),
      )
      .join('') +
    btn(
      'settings',
      ic('settings') + '<span>Settings</span>',
      'navitem',
      label('Settings') + ' aria-haspopup="dialog"',
    ) +
    '<div class="beacon"></div>' +
    '<div class="local dim"><span class="dot ' +
    (data.noReviews ? 'rose' : 'green') +
    '"></span> ' +
    (data.noReviews ? 'Reviews off' : 'Reviews on') +
    '</div></nav>'
  );
}
function summary(name, value, note, values = []) {
  const max = Math.max(1, ...values);
  const points = values.map((v, i) => (100 * i) / (values.length - 1) + ',' + (40 - (36 * v) / max)).join(' ');
  const line = values.length
    ? '<svg viewBox="0 0 100 40" aria-hidden="true" class="spark"><polygon fill="currentColor" opacity=".12" points="0,40 ' +
      points +
      ' 100,40"/><polyline points="' +
      points +
      '" fill="none" stroke="currentColor"/></svg>'
    : '';
  return (
    '<section class="panel stat"><span class="label">' +
    name +
    '</span><strong class="big">' +
    value +
    '</strong><span class="dim small">' +
    note +
    '</span>' +
    line +
    '</section>'
  );
}
function reviewJobs() {
  return (data.jobs || []).filter((p) => inProject(p) && Date.parse(p.at) >= current.rows[0].at).reverse();
}
function jobList() {
  const jobs = reviewJobs();
  return (
    '<section class="panel"><h2>Recent review jobs · ' +
    jobs.length +
    '</h2>' +
    (jobs
      .map(
        (p) =>
          '<a class="job row" rel="noreferrer" target="_blank" href="' +
          prUrl(p.repo, p.pr) +
          '"><span class="what"><b>' +
          esc(p.title) +
          '</b><span class="dim small">' +
          esc(shortRepo(p.repo)) +
          ' #' +
          esc(p.pr) +
          ' · ' +
          age(p.at) +
          ' ago · took ' +
          Math.round(p.durationMs / 1000) +
          's</span>' +
          (p.reason ? '<span class="small">' + esc(p.reason) + '</span>' : '') +
          '</span><span class="push ' +
          (p.outcome === 'failed' ? 'rose' : p.outcome === 'posted' ? 'green' : 'dim') +
          '">' +
          esc(p.outcome[0].toUpperCase() + p.outcome.slice(1)) +
          '</span></a>',
      )
      .join('') || '<div class="empty">No review jobs recorded in this period</div>') +
    '</section>'
  );
}
function overview() {
  const merges = data.merged.filter(inProject);
  const repos = s.repo ? [s.repo] : data.repos;
  projects = repos.length > 3 ? [...repos.slice(0, 2), 'Other'] : repos;
  current = period(merges, data.at, s.days, 0, s.metric, projects);
  prior = period(merges, data.at, s.days, s.days, s.metric, projects);
  if (s.section === 1) return board();
  if (s.section === 2) return '<div class="activity">' + recent() + '</div>';
  if (s.section === 3) return '<div class="activity">' + jobList() + '</div>';
  if (s.section === 4)
    return (
      '<div class="activity"><div class="row between security-bar"><span class="line">' +
      ic('shield', 'key') +
      '<strong>SecurityWatch</strong><span class="count">' +
      modeNames[data.mode] +
      '</span></span>' +
      btn('settings', ic('settings') + 'Change coverage', 'softbutton', 'aria-haspopup="dialog"') +
      '</div>' +
      health() +
      '</div>' +
      board()
    );
  const jobs = reviewJobs();
  const jobDays = current.rows.map(
    (row) =>
      jobs.filter((job) => Date.parse(job.at) >= row.at && Date.parse(job.at) < row.at + 86400000).length,
  );
  const open = projectIssues();
  const stats =
    '<div class="stats">' +
    summary(
      'PRs merged',
      current.total,
      current.rows.at(-1).total + ' today',
      current.rows.map((r) => r.total),
    ) +
    summary(s.metric ? 'Review wait' : 'Cycle time', minFmt(current.med), 'Median · ' + s.days + ' days') +
    summary('Open PRs', open.length, filtered(2).length + ' ready · ' + filtered(1).length + ' need review') +
    summary(
      'Review jobs',
      jobs.length,
      jobs.filter((j) => j.outcome === 'failed').length + ' failed',
      jobDays,
    ) +
    '</div>';
  const hdr =
    '<div class="row between summarytabs"><b>Overview</b><span class="dim small">' +
    date(current.rows[0].at) +
    ' – ' +
    date(current.rows.at(-1).at) +
    ' UTC</span></div>';
  const slot = (name) =>
    '<div class="trend"><div class="plot" data-plot="' +
    name +
    '"></div></div><div hidden class="inspector" data-info="' +
    name +
    '"></div>';
  const volume =
    '<section class="panel"><div class="line pname">' +
    ic('git-merge', 'key') +
    'Merges per day <span class="push"></span>' +
    pct(current.total, prior.total, true) +
    '</div>' +
    slot('merged') +
    '<div class="legend row dim">' +
    legend(current.byRepo) +
    '</div></section>';
  const wait =
    '<label class="select"><select class="measure" aria-label="Time metric">' +
    ['Median merge time', 'Median review wait']
      .map(
        (name, i) =>
          '<option value="' + i + '" ' + (i === s.metric ? 'selected' : '') + '>' + name + '</option>',
      )
      .join('') +
    '</select>' +
    ic('chevron-down') +
    '</label>';
  const speed =
    '<section class="panel"><div class="line pname">' +
    ic('timer', 'green') +
    wait +
    '<span class="push"></span>' +
    pct(current.med, prior.med, false) +
    '</div>' +
    slot('time') +
    '<div class="row legend dim timeLegend"><span class="chip"><span class="marker"></span>Last ' +
    s.days +
    'd</span><span class="chip"><span class="marker before"></span>Prior ' +
    s.days +
    'd</span></div></section>';
  return (
    '<div class="activity">' +
    nextCard() +
    hdr +
    stats +
    '<div class="panels">' +
    volume +
    speed +
    '</div>' +
    health() +
    '</div>' +
    board()
  );
}
function graph(name, width) {
  const time = name === 'time',
    count = s.days,
    data = current.rows,
    previous = prior.rows;
  const h = prefs.height,
    y0 = 7,
    y1 = h - 22,
    x0 = time ? 36 : 20,
    x1 = width - 7;
  const slots = (x1 - x0) / count;
  const bw = Math.min(30, slots * 0.7);
  const ceiling = time
    ? Math.max(120, Math.ceil(Math.max(...data.concat(previous).map((d) => d.med || 0)) / 120) * 120)
    : Math.max(2, Math.ceil(Math.max(...data.map((d) => d.total)) / 2) * 2);
  const x = (i) => x0 + slots * (i + 0.5);
  const y = (v) => y1 - ((y1 - y0) * v) / ceiling;
  const labelY = (v) => (time ? v / 60 + 'h' : v);
  const ticks = width > 357 ? 5 : width > 240 ? 4 : width > 180 ? 3 : 2;
  const grid = [0, 0.5, 1]
    .map((t) => {
      const py = y(t * ceiling);
      return (
        '<line class="gridline" x1="' +
        x0 +
        '" x2="' +
        x1 +
        '" y1="' +
        py +
        '" y2="' +
        py +
        '"/><text text-anchor="end" x="' +
        (x0 - 6) +
        '" y="' +
        (py + 3.4) +
        '">' +
        labelY(t * ceiling) +
        '</text>'
      );
    })
    .join('');
  const axis = Array.from({ length: ticks }, (_, j) => {
    const i = Math.round((j * (count - 1)) / (ticks - 1));
    const tx = j === 0 ? x0 : j === ticks - 1 ? x1 : x(i);
    return (
      '<text text-anchor="' +
      (j === 0 ? 'start' : j === ticks - 1 ? 'end' : 'middle') +
      '" x="' +
      tx +
      '" y="' +
      (h - 4) +
      '">' +
      date(data[i].at) +
      '</text>'
    );
  }).join('');
  const cursor = data
    .map(
      (row, i) =>
        '<g class="pin" data-i="' +
        i +
        '"><line x1="' +
        x(i) +
        '" x2="' +
        x(i) +
        '" y1="' +
        y0 +
        '" y2="' +
        y1 +
        '" class="vline"/>' +
        (time && row.med !== null
          ? '<circle cx="' +
            x(i) +
            '" cy="' +
            y(row.med) +
            '" r="4.2" fill="var(--linecolor)" stroke="var(--paper)" stroke-width="1.5"/>'
          : '') +
        '</g>',
    )
    .join('');
  function bars() {
    return data
      .map((row, i) => {
        let base = 0;
        return (
          '<g data-stack="' +
          i +
          '">' +
          row.n
            .map((v, r) => {
              if (!v) return '';
              const from = y(base);
              base += v;
              const pos = y(base);
              return (
                '<rect fill="var(--p' +
                r +
                ')" x="' +
                (x(i) - bw / 2) +
                '" y="' +
                pos +
                '" width="' +
                bw +
                '" height="' +
                (from - pos) +
                '" rx="' +
                Math.min(1.5, bw / 4) +
                '"/>'
              );
            })
            .join('') +
          '</g>'
        );
      })
      .join('');
  }
  function series(rows, old) {
    const groups = [];
    let part = [];
    rows.forEach((r, i) => {
      if (r.med !== null) part.push([x(i), y(r.med)]);
      else if (part.length) {
        groups.push(part);
        part = [];
      }
    });
    if (part.length) groups.push(part);
    return groups
      .map((points) => {
        const head = points[0],
          tail = points[points.length - 1];
        const d = 'M' + points.map((p) => p.join(',')).join(' L');
        const area = old
          ? ''
          : '<path fill="url(#pw-merge-area)" d="' +
            d +
            ' L' +
            tail[0] +
            ',' +
            y1 +
            ' L' +
            head[0] +
            ',' +
            y1 +
            ' Z" stroke="none"/>';
        const end =
          points.length === 1 || (!old && tail[0] === x(count - 1))
            ? '<circle cx="' +
              tail[0] +
              '" cy="' +
              tail[1] +
              '" r="' +
              (old ? 1.7 : 3.1) +
              '" fill="' +
              (old ? 'var(--faint)' : 'var(--linecolor)') +
              '"/>'
            : '';
        return (
          area +
          '<path d="' +
          d +
          '" fill="none" stroke-linejoin="round" stroke-linecap="round" ' +
          (old
            ? 'stroke="var(--faint)" stroke-dasharray="3 4" stroke-width="1.3" opacity=".68"'
            : 'stroke="var(--linecolor)" stroke-width="2.15"') +
          '/>' +
          end
        );
      })
      .join('');
  }
  const marks = time
    ? '<defs><linearGradient id="pw-merge-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--linecolor)" stop-opacity=".21"/><stop offset="100%" stop-color="var(--linecolor)" stop-opacity=".015"/></linearGradient></defs>' +
      series(previous, true) +
      series(data, false)
    : bars();
  const description =
    (time
      ? s.metric
        ? 'Daily median wait for review'
        : 'Daily median time to merge'
      : 'Daily merges by project') +
    '. ' +
    data.map((r) => date(r.at) + ' ' + (time ? minFmt(r.med) : r.total)).join(', ');
  return (
    '<svg class="graph" role="img" aria-label="' +
    description +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    h +
    '" width="' +
    width +
    '" height="' +
    h +
    '">' +
    grid +
    axis +
    marks +
    cursor +
    '</svg>'
  );
}
function inspect(index) {
  const row = current.rows[index],
    prev = prior.rows[index];
  el.querySelectorAll('.pin').forEach((g) => g.classList.toggle('hit', Number(g.dataset.i) === index));
  el.querySelectorAll('[data-stack]').forEach((g) => {
    g.style.opacity = !row || Number(g.dataset.stack) === index ? '1' : '.48';
  });
  for (const tip of el.querySelectorAll('.inspector')) {
    tip.hidden = !row;
    if (!row) continue;
    const volume = tip.dataset.info === 'merged';
    const v = volume ? row.total + ' merged' : minFmt(row.med);
    const body = volume ? legend(row.n, true) : date(prev.at) + ' · ' + minFmt(prev.med) + ' prior';
    tip.innerHTML =
      '<div><div class="datecap">' +
      date(row.at) +
      ' <b>' +
      v +
      '</b></div><div class="row legend dim">' +
      body +
      '</div></div>';
  }
}
let pinned = -1;
function layoutPlot(node) {
  const w = Math.floor(node.getBoundingClientRect().width);
  if (w < 100) return;
  node.innerHTML = graph(node.dataset.plot, w);
  if (pinned !== -1) inspect(pinned);
}
const resize =
  typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => entries.forEach((e) => layoutPlot(e.target)))
    : null;
function attachPlots() {
  for (const node of el.querySelectorAll('.plot')) {
    const indexAt = (e) => {
      const box = node.getBoundingClientRect(),
        start = node.dataset.plot === 'time' ? 36 : 20;
      return Math.min(
        s.days - 1,
        Math.max(0, Math.floor(((e.clientX - box.left - start) / (box.width - 7 - start)) * s.days)),
      );
    };
    node.tabIndex = 0;
    layoutPlot(node);
    resize?.observe(node);
    node.addEventListener('pointermove', (e) => {
      if (pinned === -1 && e.pointerType !== 'touch') inspect(indexAt(e));
    });
    node.addEventListener('pointerleave', () => {
      if (pinned === -1) inspect(-1);
    });
    node.addEventListener('click', (e) => {
      const idx = indexAt(e);
      pinned = idx === pinned ? -1 : idx;
      inspect(pinned);
    });
  }
}

function themeButton() {
  const dark = window.prwatchTheme.isDark();
  return btn(
    'theme',
    ic(dark ? 'sun' : 'moon'),
    'softbutton',
    label(dark ? 'Switch to light mode' : 'Switch to dark mode'),
  );
}
function header() {
  const options = ['', ...data.repos].map(
    (r) =>
      '<option ' +
      (s.repo === r ? 'selected' : '') +
      ' value="' +
      esc(r) +
      '">' +
      esc(r || 'All projects') +
      '</option>',
  );
  return (
    '<div class="nav"><h1>' +
    sections[s.section][0] +
    '</h1><span class="push"></span>' +
    '<label class="select"><select aria-label="Project">' +
    options.join('') +
    '</select>' +
    ic('chevron-down') +
    '</label>' +
    '<div class="seg ranges">' +
    [7, 14, 30]
      .map((n) => btn('range:' + n, n + ' days', '', on(s.days === n) + ' ' + label('Last ' + n + ' days')))
      .join('') +
    '</div><div class="line dim small tools">' +
    themeButton() +
    btn('refresh', ic('refresh'), 'softbutton', label('Refresh dashboard')) +
    '</div></div>'
  );
}
const identity = (p) =>
  '<span class="repo" title="' +
  esc(p.repo) +
  '">' +
  ic('repo') +
  esc(shortRepo(p.repo)) +
  '</span><span class="prid">#' +
  esc(p.number) +
  '</span>';
const badge = (icon, name, tone) => '<span class="chip ' + tone + '">' + ic(icon) + esc(name) + '</span>';
const ci = (p) => badge('workflow', 'CI ' + p.ci, p.ci === 'Pass' ? 'green' : p.ci === 'Fail' ? 'rose' : 'sky');
const security = (p) =>
  badge('shield', p.security, danger(p) ? 'rose' : p.security === 'Clear' ? 'green' : 'dim');
const risk = (p) => badge('gauge', p.risk, p.risk === 'High' ? 'rose' : p.risk === 'Medium' || p.risk === 'Unknown' ? 'amber' : 'dim');
function card(p) {
  return btn(
    'pr:' + data.open.indexOf(p),
    '<span class="line">' +
      identity(p) +
      '<span class="push age mini dim">' +
      age(p.created) +
      '</span></span>' +
      '<span class="title">' +
      esc(p.title) +
      '</span><span class="cause ' +
      (p.lane === 'Blocked' ? 'rose' : 'dim') +
      '">' +
      esc(p.why) +
      '</span>' +
      '<span class="badges">' +
      ci(p) +
      security(p) +
      '<span class="push">' +
      risk(p) +
      '</span></span>',
    'tile',
    label(p.title + ' · CI ' + p.ci + ' · Security ' + p.security + ' · ' + p.risk + ' risk'),
  );
}
function media(p, large = false) {
  const fallback = large
    ? '<p class="context">No preview attached to this merge.</p>'
    : '<span class="screen">' + ic('git-merge') + '</span>';
  if (!p.preview || !p.head) return fallback;
  const src = 'proof/' + encodeURIComponent(p.head) + '/' + data.merged.indexOf(p);
  const video = /\.mp4$/i.test(p.preview);
  if (video && !large) return '<span class="screen">▶ Video</span>';
  const image =
    '<img loading="lazy" class="' + (large ? 'media' : '') + '" src="' + src + '" alt="Merge preview">';
  if (!large) return '<span class="screen">' + image + '</span>';
  return video ? '<video class="media" controls playsinline src="' + src + '"></video>' : image;
}
function recent() {
  const merges = data.merged.filter((p) => inProject(p) && Date.parse(p.merged) >= current.rows[0].at);
  const cards = merges
    .slice(0, s.limit)
    .map((p) =>
      btn(
        'film:' + data.merged.indexOf(p),
        media(p) +
          '<span><span class="line">' +
          identity(p) +
          '</span><b>' +
          esc(p.title) +
          '</b><span class="mono">' +
          date(p.merged) +
          ' · ' +
          esc(p.head?.slice(0, 7) || 'Merged') +
          '</span></span>',
        'proof',
      ),
    )
    .join('');
  return (
    '<section class="merged"><div class="row between"><h2 class="line">' +
    ic('git-merge', 'plum') +
    'Recently merged <span class="count">' +
    merges.length +
    '</span></h2>' +
    (merges.length > s.limit ? btn('more', 'Show more', 'quiet') : '') +
    '</div>' +
    (cards
      ? '<div class="proofs">' + cards + '</div>'
      : '<div class="empty">No merges found for this period</div>') +
    '</section>'
  );
}
function board() {
  const list = filtered(s.scope);
  const stages = [
    ['Checking', 'timer', 'sky'],
    ['Blocked', 'stop', 'rose'],
    ['Needs you', 'user', 'amber'],
    ['Ready', 'check', 'green'],
  ];
  if (projectIssues().some((p) => p.lane === 'Draft')) stages.unshift(['Draft', 'git-pull-request', 'dim']);
  const active = stages.filter(([name]) => list.some((p) => p.lane === name));
  const columns = active
    .map(([name, icon, tone]) => {
      const prs = list.filter((p) => p.lane === name);
      return (
        '<section class="lane"><h2 class="lanehead line">' +
        ic(icon, tone) +
        name +
        '<span class="count">' +
        prs.length +
        '</span></h2>' +
        prs.map(card).join('') +
        '</section>'
      );
    })
    .join('');
  const note =
    s.scope >= 3
      ? btn('filter:0', filters[s.scope][0] + ' ' + ic('x'), 'filterpill', label('Clear active filter'))
      : '';
  const tabs = [0, 1, 2].map((i) =>
    btn(
      'filter:' + i,
      filters[i][0] + ' <span class="mono">' + filtered(i).length + '</span>',
      '',
      on(i === s.scope),
    ),
  );
  return (
    '<div class="content' +
    (s.section === 1 ? ' solo' : '') +
    '"><div class="row between"><div class="row">' +
    (s.section === 1 ? '' : '<h1>Pull requests</h1>') +
    '<span class="count">' +
    list.length +
    ' open</span>' +
    note +
    '</div><div class="seg">' +
    tabs.join('') +
    '</div></div><div class="flowgrid ' +
    (active.length <= 2 ? 'grouped' : active.length === 3 ? 'three' : active.length === 5 ? 'five' : '') +
    '">' +
    (columns || '<div class="empty">No matching pull requests</div>') +
    '</div>' +
    (s.section === 0 ? recent() : '') +
    '</div>'
  );
}

const approvals = { APPROVED: 'Approved', CHANGES_REQUESTED: 'Changes requested', REVIEW_REQUIRED: 'Required' };
function evidence(p) {
  const check = (name, html) => '<div class="check"><span class="dim">' + name + '</span>' + html + '</div>';
  const ev = p.evidence;
  const coverage = ev
    ? check('Completed', esc(ev.ran.join(', '))) +
      check('Missing or failed', esc([...ev.missing, ...ev.errors].join(', ') || 'None')) +
      check(
        'Findings',
        esc(
          Object.entries(ev.counts)
            .filter(([, n]) => n)
            .map(([k, n]) => n + ' ' + k)
            .join(', ') || 'None',
        ),
      ) +
      check('Scanned base', esc(ev.baseSha.slice(0, 7)))
    : '';
  return (
    '<p class="context">' +
    esc(p.why) +
    ' · @' +
    esc(p.author) +
    ' → ' +
    esc(p.base) +
    '</p><div class="inspect">' +
    check('PRWatch review', esc(p.prwatch)) +
    check('GitHub approval', approvals[p.approval] || 'None') +
    check('Merge risk', risk(p)) +
    check('Checks', ci(p)) +
    check('SecurityWatch', security(p)) +
    coverage +
    '</div>' +
    (p.riskReason ? '<p class="context reason">' + esc(p.riskReason) + ' · ' +
      esc(({ High: 'Request human and code owner review', Medium: 'Request independent review and human sign-off',
        Unknown: 'Verify all changed paths before merging', Low: 'Verify checks before manual merge' })[p.risk]) + '</p>' : '') +
    '<h3>Changed files ' +
    (p.partial ? '(partial)' : '') +
    ' <span class="green">+' +
    esc(p.additions) +
    '</span> <span class="rose">−' +
    esc(p.deletions) +
    '</span></h3>' +
    p.paths.map((path) => '<div class="mono file">' + esc(path) + '</div>').join('')
  );
}
function details() {
  const p = s.selected;
  const link = prUrl(p.repo, p.number);
  return (
    '<div class="single"><div class="crumb">' +
    btn('back', ic('back') + 'Back to overview', 'quiet') +
    '<span class="label">' +
    (p.merged ? 'Merged · ' + date(p.merged) : esc(p.lane)) +
    '</span></div><article class="focus">' +
    '<div class="line">' +
    identity(p) +
    '</div><h2 tabindex="-1">' +
    esc(p.title) +
    '</h2>' +
    (p.merged ? media(p, true) : evidence(p)) +
    '<div class="detailbottom"><span class="mono dim">' +
    esc(p.head || '') +
    '</span><a class="softbutton primary" rel="noreferrer" target="_blank" href="' +
    link +
    '">Open on GitHub ' +
    ic('arrow-up-right') +
    '</a></div></article></div>'
  );
}

/** No numbers without data: a zero here would look like a real count. */
function unavailable() {
  const repos = s.repo ? [s.repo] : data.repos;
  if (!repos.every((repo) => data.failed?.includes(repo))) return '';
  return (
    '<div class="content solo"><div class="empty unavailable" role="alert"><b>' +
    esc(data.problem ? 'First, fix this: ' + data.problem : 'No data from GitHub') +
    '</b>' +
    btn('refresh', ic('refresh') + 'Retry', 'softbutton primary') +
    '</div></div>'
  );
}

function draw() {
  resize?.disconnect();
  pinned = -1;
  // One thing to fix at a time: first gh and the repos, then the watcher.
  const stopped = data?.repos.length && !data.problem ? data.noReviews : '';
  const warnings = [error, stopped, ...(data?.warnings || [])]
    .filter(Boolean)
    .map((msg) => '<div class="notice" role="alert">' + esc(msg).replace(/: (prw (?:daemon|service install))$/, ': <code>$1</code>') + '</div>')
    .join('');
  if (!data) {
    el.innerHTML =
      '<div class="content solo"><div class="empty unavailable" role="alert"><b>' +
      esc(error) +
      '</b>' +
      btn('refresh', ic('refresh') + 'Retry', 'softbutton primary') +
      '</div></div>';
    return;
  }
  const main = () => {
    const page = overview();
    // Review jobs come from this computer, not from GitHub.
    return s.section === 3 ? page : unavailable() || page;
  };
  const content = !data.repos.length
    ? '<div class="empty">Run prw and press r to add a repository.</div>'
    : s.selected
      ? details()
      : main();
  el.innerHTML =
    '<div class="shell">' +
    sidebar() +
    '<div class="app">' +
    header() +
    warnings +
    content +
    '<div class="footer">' +
    btn(
      'settings',
      ic('shield') + 'SecurityWatch · ' + modeNames[data.mode],
      'line',
      'aria-haspopup="dialog"',
    ) +
    '<span>Updated ' +
    new Date(data.at).toLocaleTimeString() +
    ' · Refreshes every minute</span></div></div></div>';
  mountLighthouse(el.querySelector('.beacon'));
  attachPlots();
}
let revision = 0;
function coverageChanged(mode) {
  // Leave existing review evidence alone. Only the no-evidence labels depend on the setting.
  revision++;
  data.mode = mode;
  for (const pr of data.open) {
    if (!['Off', 'Missing'].includes(pr.security)) continue;
    pr.security = mode === 'off' ? 'Off' : 'Missing';
    if (pr.why.startsWith('Security · ')) pr.why = 'Security · ' + pr.security.toLowerCase();
  }
  draw();
}
function flagChanged(name, on) {
  revision++;
  data.flags = { ...data.flags, [name]: on };
  draw();
}
async function refresh() {
  if (fetching || s.selected || settingsOpen()) return;
  const started = revision;
  fetching = true;
  try {
    const response = await fetch('api').catch(() => {
      throw new Error('The dashboard stopped. Run prw dashboard, then open the new link.');
    });
    if (!response.ok) throw new Error(await response.text());
    const next = await response.json();
    if (s.selected || started !== revision || settingsOpen()) return;
    data = next;
    if (!data.repos.includes(s.repo)) s.repo = '';
    error = '';
  } catch (err) {
    error = err.message + (data ? ' This page shows old data.' : '');
  } finally {
    fetching = false;
  }
  if (!s.selected && started === revision && !settingsOpen()) draw();
}
el.addEventListener(
  'error',
  (event) => {
    if (event.target.matches('img,video')) event.target.replaceWith('Preview unavailable');
  },
  true,
);
el.addEventListener('change', (e) => {
  if (!e.target.matches('select')) return;
  const metric = e.target.classList.contains('measure');
  if (metric) s.metric = Number(e.target.value);
  else Object.assign(s, { repo: e.target.value, scope: 0, selected: null, limit: 6 });
  draw();
  el.querySelector(metric ? '.measure' : '.nav select')?.focus({ preventScroll: true });
});
let previous = '',
  scroll = 0;
el.addEventListener('click', (e) => {
  const t = e.target.closest('button[data-do]');
  if (!t) return;
  const key = t.dataset.do;
  const [action, arg] = key.split(':'),
    value = Number(arg);
  if (action === 'settings') return openSettings(coverageChanged, flagChanged);
  if (action === 'theme') return window.prwatchTheme.toggle();
  if (action === 'refresh') {
    s.selected = null;
    return refresh();
  }
  if (action === 'range') {
    s.selected = null;
    s.days = value;
    s.limit = 6;
  }
  if (action === 'section') {
    Object.assign(s, { section: value, selected: null, scope: value === 4 ? 4 : 0, limit: 6 });
    window.scrollTo(0, 0);
  }
  if (action === 'filter') s.scope = s.scope === value ? 0 : value;
  if (action === 'more') s.limit += 6;
  if (action === 'pr' || action === 'film') {
    previous = key;
    scroll = window.scrollY;
    s.selected = action === 'pr' ? data.open[value] : data.merged[value];
  }
  if (action === 'back') s.selected = null;
  draw();
  if (s.selected) {
    window.scrollTo(0, 0);
    el.querySelector('.focus h2')?.focus();
    return;
  }
  if (action === 'back') window.scrollTo(0, scroll);
  el.querySelector('[data-do="' + (action === 'back' ? previous : key) + '"]')?.focus({ preventScroll: true });
});
el.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && s.selected) el.querySelector('[data-do="back"]').click();
  if (!e.target.matches('.plot')) return;
  if (e.key === 'Escape') pinned = -1;
  else if (e.key === 'ArrowRight') pinned = Math.min(pinned + 1, s.days - 1);
  else if (e.key === 'ArrowLeft') pinned = pinned < 0 ? s.days - 1 : Math.max(pinned - 1, 0);
  else return;
  e.preventDefault();
  inspect(pinned);
});
// Colors come from CSS, so only the button's icon and label need to follow the theme.
document.addEventListener('themechange', () => {
  const button = el.querySelector('[data-do="theme"]');
  if (!button) return;
  const focused = button === document.activeElement;
  button.outerHTML = themeButton();
  if (focused) el.querySelector('[data-do="theme"]').focus({ preventScroll: true });
});
refresh();
setInterval(() => {
  if (!document.hidden && !s.selected && pinned === -1) refresh();
}, 61000);
