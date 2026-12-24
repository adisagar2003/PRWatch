// Flag "next-pr": the one PR to look at now. PRs still in draft or in CI can wait.
const actions = [
  ['Ready', 'Final check'],
  ['Needs you', 'Review'],
  ['Blocked', 'Fix'],
];

export function nextPr(open) {
  for (const [lane, action] of actions) {
    const [pr] = open
      .filter((p) => p.lane === lane)
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
    if (pr) return { pr, action };
  }
  return null;
}
