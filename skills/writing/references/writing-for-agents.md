# Writing instructions for agents

Start with the task that went wrong. Record the request, what the agent did and the result you need. For a small edit, change the instruction that controls that decision. Keep surrounding conventions.

1. State when the rule applies, the action to take and how to recognize completion. Include a limit when the action needs permission or could lose work.
2. Keep the rule with its owner. Link to an existing check or command for details the repository already maintains. Put a condition beside each link so routine work can skip rare branches.
3. Replay the original request and a similar request where the rule should stay idle. Compare results and required reads. Remove instructions that add no observable value.

For examples of ambiguous triggers or long procedures, see [editing examples](writing-for-agents/examples.md). When changing discovery, invocation or packaging, use [skill mechanics](writing-for-agents/SKILL-MECHANICS.md).
