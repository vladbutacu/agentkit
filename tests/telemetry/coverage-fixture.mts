export const coverageFixture = (matched = 0, total = 0) => {
  const ratio = () => ({ matched, total });
  return { session: ratio(), turn: ratio(), historical: ratio(),
    reads: { direct: 0, earlier: 0, unmatched: 0, unknown: 0, unverified: 0, unresolved: 0 },
    excluded: { incomplete: 0, inferred: 0, unknown: 0 }, skills: [], roles: [], versions: [] };
};
