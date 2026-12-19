# Skill mechanics

## Choose invocation

Use automatic discovery when a request should invoke the skill without naming it. Describe the task, trigger and relevant exclusions in the description. Keep steps in the body. For manual operations require explicit invocation even on a host that displays every skill.

## Validate a skill

- Match the directory name to the frontmatter name. Use the repository's description limit and router layout. Give each independently selectable task a direct route. Open a linked reference only when its condition holds.
- Keep shared metadata values as strings. For Agentkit automatic routers, set `metadata` key `opencode/autoinvoke` to `"true"`. For manual routers omit that key, use `disable-model-invocation: true` and set `policy.allow_implicit_invocation` to boolean false in `agents/openai.yaml`.
- Check parsed metadata, links and staged files. In Agentkit, run the installer metadata tests and offline catalog tests. Compare an explicit request, an implicit match and a near miss. A recognized name does not prove that the correct reference loaded.

## Maintain a host adapter

Confirm the supported host version and how it interprets missing, false and unsupported values. Convert types only at a boundary that requires it. Test the packaged entry with optional features both enabled and absent. Report parser tests separately from live discovery.
