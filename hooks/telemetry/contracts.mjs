export const hosts = ["claude", "codex", "cursor"];
export const kinds = ["session", "turn", "skill", "skill-access", "command", "tool", "subagent"];
export const phases = ["start", "end"];
export const outcomes = ["success", "failure"];
export const origins = ["manual", "agent"];
function object(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
function number(value) {
    return typeof value === "number" && Number.isFinite(value);
}
export function isNonnegativeSafeInteger(value) {
    return Number.isSafeInteger(value) && value >= 0;
}
export function isTelemetryTimestamp(value) {
    return isNonnegativeSafeInteger(value) && value <= 8_640_000_000_000_000;
}
function safeInteger(value, minimum = 0) {
    return isNonnegativeSafeInteger(value) && value >= minimum;
}
function oneOf(values, value) {
    return typeof value === "string" && values.includes(value);
}
function validOrigins(value) {
    return object(value) && ["manual", "agent", "unknown"].every((key) => safeInteger(value[key]));
}
export function isTelemetryHost(value) {
    return oneOf(hosts, value);
}
export function isRetentionSettings(value) {
    return object(value) && isRetentionDays(value.retentionDays);
}
export function isRetentionDays(value) {
    return value === null || safeInteger(value, 1);
}
export function isOverviewResponse(value) {
    if (!object(value))
        return false;
    const counts = value.counts;
    const performance = value.performance;
    if (!object(counts) || !["sessions", "skills", "commands", "subagents"].every((key) => safeInteger(counts[key])) ||
        !validOrigins(value.skillOrigins) || !(value.agentSkillHost === null || isTelemetryHost(value.agentSkillHost)) ||
        !object(performance) || !["turns", "timedTurns", "tools", "failures", "knownToolOutcomes", "tokenSamples"]
        .every((key) => safeInteger(performance[key])) || !(performance.tokens === null || safeInteger(performance.tokens)) ||
        !(performance.medianTurnMs === null || (number(performance.medianTurnMs) && performance.medianTurnMs >= 0)) ||
        !Array.isArray(value.series) || !value.series.every((point) => object(point) && isTelemetryTimestamp(point.at) && safeInteger(point.count)) ||
        !Array.isArray(value.sessions) || !value.sessions.every((session) => object(session) && isTelemetryHost(session.host) &&
        typeof session.session === "string" && isTelemetryTimestamp(session.first) && isTelemetryTimestamp(session.last) &&
        safeInteger(session.turns) && safeInteger(session.actions)) || !Array.isArray(value.actions) ||
        !value.actions.every((action) => object(action) && oneOf(kinds, action.kind) && typeof action.name === "string" &&
            safeInteger(action.count) && (action.origins === undefined || validOrigins(action.origins))) ||
        !safeInteger(value.intervalDays, 1) || !safeInteger(value.page) || !safeInteger(value.pageSize, 1) ||
        typeof value.hasOlder !== "boolean" || typeof value.hasNewer !== "boolean")
        return false;
    return true;
}
export function isSessionResponse(value) {
    return object(value) && Array.isArray(value.events) && safeInteger(value.page) && safeInteger(value.pageSize, 1) &&
        typeof value.hasOlder === "boolean" && typeof value.hasNewer === "boolean" && value.events.every((event) => object(event) && isTelemetryTimestamp(event.at) && oneOf(kinds, event.kind) &&
        (event.name === undefined || typeof event.name === "string") &&
        (event.phase === undefined || oneOf(phases, event.phase)) &&
        (event.outcome === undefined || oneOf(outcomes, event.outcome)) &&
        (event.origin === undefined || oneOf(origins, event.origin)) &&
        (event.durationMs === undefined || safeInteger(event.durationMs)) &&
        (event.tokens === undefined || safeInteger(event.tokens)));
}
