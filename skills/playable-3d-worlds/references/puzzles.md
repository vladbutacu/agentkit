# Procedural puzzles

Map each lock to the observations, items or actions it needs. Distinguish prerequisites that must all hold from alternative routes. Track consumable items and irreversible choices in the state. Keep a reproducible seed, generator version and action history for failures.

## Generate and challenge the solution

1. Choose a valid end state. Work backward through legal predecessors or construct a reachable route forward for one-way actions. Generate decoys only after establishing the route. Bound attempts and verify a fallback by the same checks.
2. Start a separate search from the real initial state. Enumerate legal moves without using the generator's answer or hint policy. Compare the resulting paths with the intended constraints. Count distinct solutions only when uniqueness matters. Equivalent move orders may lead to one answer.
3. Check recoverability after mistakes. Model each allowed reset as an edge to the actual restored state, including spent items and persistent flags. For small finite boards, traverse forward from the start and backward only from wins. Investigate every reachable state outside the backward set that should allow recovery. A reset that closes the door while leaving the only key spent can trap the player.
4. For large worlds, bound the search, report the limit and sample different seeds, boundary values and misleading choices. Record the shortest failing trace you find. A budget exhausted without a solution is inconclusive.
5. Test each intended deduction. List the answers consistent with the observations so far. Omit one clue at a time while keeping the other clues and physical constraints fixed. If the same answer remains unique, the player can bypass that clue. Check combinations when clues repeat the same information.
6. For generated puzzles, compare alternative decoys on the same seeds. Prefer plausible wrong answers that different clues rule out. Recheck the full solution, later dependencies and saved progress. Bound the search and keep the best verified candidate. Report how often each clue matters separately from solution length.

## Keep discovery fair

Derive visible markings, journal entries and accessible descriptions from the same earned observations. Test a new game, each unlock and a reload for premature disclosure. In a discovery-led game, keep solution text behind a deliberate hint request. Offer an observation, then a relationship, then one legal move from the current state. Recompute after moves or undo.

A solver can prove reachability within its model. A player must still be able to perceive the evidence and infer what to do. Test both.
