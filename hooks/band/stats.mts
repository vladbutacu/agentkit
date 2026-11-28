export type Stats = {
  cost?: number;
  tokens?: number;
  turns?: number;
  busyMs?: number;
  reused?: number;
  created?: number;
  tests?: string;
};

const measured = (value: number | undefined, format: (value: number) => string) =>
  value !== undefined && Number.isFinite(value) && value >= 0 ? format(value) : 'Unavailable';

function formatTokens(tokens: number) {
  return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(tokens).toLowerCase();
}

function formatTime(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours) return `${hours}h ${minutes % 60}m`;
  if (minutes) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

export function statsColumns({ cost, tokens, turns, busyMs, reused, created, tests }: Stats = {}) {
  const reuse = reused !== undefined && created !== undefined &&
    Number.isSafeInteger(reused) && Number.isSafeInteger(created) &&
    reused >= 0 && created >= 0 && reused + created > 0 ? reused / (reused + created) * 100 : undefined;
  return [
    { key: 'cost', label: 'Cost', value: measured(cost, value => `$${value.toFixed(2)}`) },
    { key: 'tokens', label: 'Tokens', value: measured(tokens, formatTokens) },
    { key: 'turns', label: 'Turns', value: measured(turns, String) },
    { key: 'time', label: 'Agent time', value: measured(busyMs, formatTime) },
    { key: 'reuse', label: 'Estimated reuse', value: measured(reuse, value => `${Math.round(value)}%`) },
    { key: 'tests', label: 'Tests', value: tests ?? 'Unavailable' },
  ];
}
