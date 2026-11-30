export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const maxErrorDepth = 4;
const maxErrorEntries = 8;
const maxErrorMessageLength = 500;

function safeErrorMessage(message: string): string {
  const redacted = message
    .replace(/\b(https?:\/\/)[^/\s@]+@/gi, "$1[redacted]@")
    .replace(/([?&](?:access_token|token|password|passwd|secret|key)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/((?:^|\s)(?:access_token|token|password|passwd|secret|authorization)=)[^\s&]+/gi, "$1[redacted]");
  return redacted.length > maxErrorMessageLength
    ? `${redacted.slice(0, maxErrorMessageLength)}…`
    : redacted;
}

export function errorText(error: unknown): string {
  const lines: string[] = [];
  const seen = new Set<Error>();
  let entries = 0;
  let omitted = false;

  const visit = (value: unknown, depth: number, label: string): void => {
    if (entries >= maxErrorEntries) {
      omitted = true;
      return;
    }
    entries++;

    if (!(value instanceof Error)) {
      const message = typeof value === "string" ? value : "Unknown error";
      lines.push(`${"  ".repeat(depth)}${label}${safeErrorMessage(message)}`);
      return;
    }
    if (seen.has(value)) {
      lines.push(`${"  ".repeat(depth)}${label}Repeated error omitted.`);
      return;
    }
    seen.add(value);
    lines.push(`${"  ".repeat(depth)}${label}${safeErrorMessage(value.message)}`);
    if (depth >= maxErrorDepth - 1) {
      if (value instanceof AggregateError && value.errors.length || value.cause !== undefined) omitted = true;
      return;
    }

    if (value instanceof AggregateError) {
      for (const nested of value.errors) visit(nested, depth + 1, "Related failure: ");
    }
    if (value.cause !== undefined) visit(value.cause, depth + 1, "Caused by: ");
  };

  visit(error, 0, "");
  if (omitted) lines.push("Additional error details omitted.");
  return lines.join("\n");
}

function throwCombinedCleanupError(operationError: unknown, cleanupError: unknown, context: string): never {
  throw new AggregateError([operationError, cleanupError], `Operation and cleanup failed at ${context}`);
}

export type SynchronousCallback<Callback extends (...args: never[]) => unknown> =
  Extract<ReturnType<Callback>, PromiseLike<unknown>> extends never ? Callback : never;

export function cleanupAfterFailure<Cleanup extends () => unknown>(
  operationError: unknown, context: string, cleanup: SynchronousCallback<Cleanup>,
): never {
  try {
    cleanup();
  } catch (cleanupError) {
    throwCombinedCleanupError(operationError, cleanupError, context);
  }
  throw operationError;
}

export function withCleanup<T, Operation extends () => T, Cleanup extends () => unknown>(
  context: string,
  operation: SynchronousCallback<Operation>,
  cleanup: SynchronousCallback<Cleanup>,
): T {
  let result: T;
  try {
    result = operation();
  } catch (error) {
    return cleanupAfterFailure(error, context, cleanup);
  }
  cleanup();
  return result;
}
