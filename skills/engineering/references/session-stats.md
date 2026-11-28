# Session stats

Report the current session’s available cost, token usage, completed turns, active agent time, estimated code reuse, and test status. Use host-provided counters or the Agentkit session stats supplied with the request. Label the remaining fields unavailable. A context-window percentage measures context occupancy. Report it separately from cumulative tokens.

For test status, use the result of a test run that covers the latest edits. Report an earlier result as stale after a subsequent code change. Cost requires a host-reported amount or an explicitly supplied billing figure. A token total alone cannot establish what was charged.
