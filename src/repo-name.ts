/** "owner/name" from what a user types or pastes: owner/name or any GitHub link to the repo. */
export function parseRepo(text: string): string | undefined {
  const typed = text.trim();
  const path = typed.replace(/^(?:(?:https?:\/\/|ssh:\/\/git@)?(?:www\.)?github\.com\/|git@github\.com:)/i, '');
  const link = path !== typed;
  // A link can go deeper, for example to a pull request.
  const [owner, name, ...rest] = (link ? path.replace(/[?#].*$/, '') : path).split('/');
  if (!link && rest.length > 0) return undefined;
  const repo = name?.replace(/\.git$/i, '') ?? '';
  if (!/^[a-z\d][a-z\d-]*$/i.test(owner) || !/^[\w.-]+$/.test(repo) || /^\.+$/.test(repo)) return undefined;
  return `${owner}/${repo}`;
}
