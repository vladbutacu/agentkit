var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { open } from "node:fs/promises";
import { isRecord } from "../runtime/value.mjs";
export async function codexStats(path) {
    const fields = [];
    let completed = 0;
    let transcriptUnavailable = false;
    let tokens = {};
    if (path) {
        try {
            const env_1 = { stack: [], error: void 0, hasError: false };
            try {
                const transcript = __addDisposableResource(env_1, await open(path, "r"), true);
                for await (const line of transcript.readLines()) {
                    let record;
                    try {
                        record = JSON.parse(line);
                    }
                    catch {
                        continue;
                    }
                    if (!isRecord(record) || record.type !== "event_msg" || !isRecord(record.payload))
                        continue;
                    const { type, info } = record.payload;
                    if (type === "task_complete" || type === "turn_completed")
                        completed++;
                    if (type === "token_count" && isRecord(info) && isRecord(info.total_token_usage)) {
                        tokens = info.total_token_usage;
                    }
                }
            }
            catch (e_1) {
                env_1.error = e_1;
                env_1.hasError = true;
            }
            finally {
                const result_1 = __disposeResources(env_1);
                if (result_1)
                    await result_1;
            }
        }
        catch {
            // A transcript may be unavailable when the host rotates it.
            transcriptUnavailable = true;
        }
    }
    if (transcriptUnavailable)
        fields.push("Codex transcript unavailable.");
    for (const [label, key] of [["Total tokens", "total_tokens"], ["Output tokens", "output_tokens"]]) {
        const value = tokens[key];
        if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
            fields.push(`${label}: ${value.toLocaleString("en-US")}`);
        }
    }
    if (completed)
        fields.push(`Completed turns: ${completed.toLocaleString("en-US")}`);
    return ["Agentkit session stats", ...fields, "Other metrics are unavailable from this Codex session."].join("\n");
}
