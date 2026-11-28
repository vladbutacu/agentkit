---
name: audit
description: >-
  Use for a read-only quality audit of a repository, folder, or package.
  Trigger on requests to review a whole codebase, find bloat, or identify
  what can be deleted.
metadata:
  opencode/autoinvoke: true
---

# Repository audit

## Routing Table

| User intent | Reference |
| :--- | :--- |
| Audit the named scope, or the whole repository when none is named | `references/audit.md` |

Read and follow the reference. Return the report without changing files.
