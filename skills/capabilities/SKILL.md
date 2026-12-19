---
name: capabilities
description: >-
  Use when deterministic work repeats: to reuse the repository's tested capabilities first, to decide after a meaningful workflow whether it becomes one, and when running a capability command or checking the store's health. Skip single reads; a one-off resolves to `SKIP` or `NOTE` at close-out.
metadata:
  opencode/autoinvoke: "true"
---

# Capabilities Workflow Router

## Routing Table

| User Intent / Trigger | Reference File to Read |
| :--- | :--- |
| Deterministic work that repeats, or checking what the repository's capabilities already carry | `references/reuse.md` |
| A meaningful workflow finished and may be worth keeping as a tested capability | `references/extraction.md` |
| Running a capability command, or checking the store's health | `references/registry.md` |
