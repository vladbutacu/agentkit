interface Route {
  host: string;
  configuration: string;
  origin: 'simulated' | 'observed';
  always: string[];
  routers: string[];
  references: string[];
}

// Count complete reads only. A tool call alone cannot establish how much text reached the model.
export function routeCost(route: Route, read: (path: string) => string) {
  const { host, configuration, origin } = route;
  const seen = new Set<string>();
  const reads = (['always', 'routers', 'references'] as const).flatMap((kind) =>
    route[kind].map((path) => {
      const text = read(path);
      if (typeof text !== 'string') throw new Error(`Missing route source: ${path}`);
      const repeated = seen.has(path);
      seen.add(path);
      return { path, kind, words: text.match(/\S+/gu)?.length ?? 0, repeated };
    }));
  const words = reads.reduce((n, r) => n + r.words, 0);
  const repeatWords = reads.reduce((n, r) => n + (r.repeated ? r.words : 0), 0);
  return { host, configuration, origin, reads, words, repeatWords };
}
