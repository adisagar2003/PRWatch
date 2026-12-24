// This computer can sleep, or lose its network, at any moment of a job. That is not the fault of the PR.

/** Texts from gh, git and curl. */
const OFFLINE = /error connecting to|could not resolve|no such host|dial tcp|failed to connect|connection (refused|reset|timed out)|network is unreachable|i\/o timeout|TLS handshake timeout|unexpected (EOF|disconnect)|early EOF|HTTP 5\d\d|returned error: 5\d\d/i;

/** GitHub was not reachable, or had a server problem. */
export const isOffline = (e: unknown): boolean => e instanceof Error && OFFLINE.test(e.message);

/** About two minutes in total. After sleep, the network needs some seconds. */
const WAITS_MS = [5_000, 15_000, 30_000, 60_000];

/** Try again while GitHub is not reachable. For work after the agent ran: a new run costs money. */
export async function whenOnline<T>(step: () => Promise<T>, waitsMs = WAITS_MS): Promise<T> {
  for (const ms of waitsMs) {
    try {
      return await step();
    } catch (e) {
      if (!isOffline(e)) throw e;
    }
    await new Promise((r) => setTimeout(r, ms));
  }
  return step();
}
