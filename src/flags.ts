// Feature flags for new, unproven features. To add one: add a row to FLAGS, then check
// `config.flags['name']`. Flags are off by default. Anything except `true` means off.
export const FLAGS = [
  { name: 'next-pr', label: 'Next PR', hint: 'Show the one PR to look at next.' },
] as const;

export type FlagName = (typeof FLAGS)[number]['name'];
/** Holds only the flags that are on. */
export type Flags = Partial<Record<FlagName, true>>;

export const isFlag = (name: unknown): name is FlagName => FLAGS.some((f) => f.name === name);

/** Never throws: a broken flag must not stop reviews. */
export function parseFlags(raw: unknown): Flags {
  const flags: Flags = {};
  if (typeof raw !== 'object' || raw === null) return flags;
  for (const { name } of FLAGS) {
    if (Object.hasOwn(raw, name) && (raw as Record<string, unknown>)[name] === true) flags[name] = true;
  }
  return flags;
}
