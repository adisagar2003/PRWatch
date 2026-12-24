// What `prw daemon` shows in a terminal. The log file stays the full record.
import type { Config } from '../config.js';

export function startMessage(config: Config): string {
  const n = config.repos.length;
  if (n === 0) return 'No repos yet. Run prw in another terminal and press r to add one.';
  return `Watching ${n} repo${n === 1 ? '' : 's'} with ${config.agent}. Checks every ${config.pollIntervalMinutes} min. Press Ctrl+C to stop.`;
}

interface Out { isTTY?: boolean; write(text: string): unknown }

/** Also show each log line on screen. Services have no terminal, so their output does not change. */
export function withTerminal(log: (msg: string) => void, out: Out = process.stdout): (msg: string) => void {
  if (!out.isTTY) return log;
  return (msg) => {
    log(msg);
    // Log lines can hold a PR title. Control codes in it could change the terminal.
    const safe = msg.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
    out.write(`${new Date().toTimeString().slice(0, 5)}  ${safe}\n`);
  };
}
