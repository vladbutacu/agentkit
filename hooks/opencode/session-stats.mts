import type { Stats } from "../band/stats.mjs";

type Session = {
  cost?: number;
  tokens?: { input: number; output: number; reasoning: number; cache: { read: number; write: number } };
};

type Message = { type: string; time: { created: number } };

export function sessionStats(session?: Session | null, messages?: readonly Message[] | null): Stats {
  const stats: Stats = {};
  if (session) {
    stats.cost = session.cost;
    const tokens = session.tokens;
    if (tokens) {
      stats.tokens = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write;
    }
  }
  if (messages) {
    stats.turns = 0;
    let started: number | undefined;
    // The host's busy timestamp is a point in time, so sum completed execution windows.
    for (const message of messages) {
      if (message.type === 'user') stats.turns++;
      if (message.type === 'assistant') started ??= message.time.created;
      if (message.type === 'idle') {
        if (started !== undefined && message.time.created >= started) {
          stats.busyMs = (stats.busyMs ?? 0) + message.time.created - started;
        }
        started = undefined;
      }
    }
  }
  return stats;
}
