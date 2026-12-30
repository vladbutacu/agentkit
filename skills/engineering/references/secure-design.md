# Secure design

Trace one operation from the caller to the protected effect. Name who may act, on which resource, under what conditions and where the system enforces that decision. Apply the checks that affect this path.

## Limit access

- Expose only the entry points callers need. A local dashboard can listen on loopback and still require authentication.
- Give each component the narrowest permissions it needs for the task. Isolate credentials, caches and temporary files across users and installations.
- Keep independent conditions separate. A maintainer who can waive peer review must still pass mandatory checks. Scope the exception to the review rule.

## Enforce the decision

- Use one small, inspectable policy. Assume its implementation is public. Protect the keys and credentials it relies on.
- Check authority at each protected operation, including alternate entry points, retries and deferred work. If the check fails or the answer is unknown, withhold the protected effect.
- Parse untrusted input and allow only valid values for the operation. Recheck each new destination after a redirect.
- Make the safe action easy. Show the affected resource and consequences before asking for a decision. Preserve existing data when the user declines.

## Verify the outcome

Exercise an allowed request, a denied request and a failed check through the real entry point. Check the resulting state as well as the response. In review, look for evidence that the tests cover each relevant outcome.

For example, queue a site export for an authorized manager. Verify that it contains only that site's records. Revoke access before the worker runs, then repeat with the permission service unavailable. Neither run may publish a file or a download link.
