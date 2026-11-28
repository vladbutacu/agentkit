export function sessionStats(session, messages) {
    const stats = {};
    if (session) {
        stats.cost = session.cost;
        const tokens = session.tokens;
        if (tokens) {
            stats.tokens = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write;
        }
    }
    if (messages) {
        stats.turns = 0;
        let started;
        // The host's busy timestamp is a point in time, so sum completed execution windows.
        for (const message of messages) {
            if (message.type === 'user')
                stats.turns++;
            if (message.type === 'assistant')
                started ??= message.time.created;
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
