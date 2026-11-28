# Diagnose weak prose

Read this when a draft feels generic or mechanical, or when interpreting lint findings.

| Symptom | Editorial fix |
| --- | --- |
| Empty emphasis, inflated claims, or vague attribution | Name the action, result, or source. Narrow the claim to the evidence. Cut it if there is nothing to substantiate. |
| Staged questions, contrasts, or declarations of importance | Say what happened or why it matters. Keep a question, contrast, or preview when it helps the reader understand or navigate. |
| Repeated sentence openings, fragments, or verdicts | Give each sentence a distinct job and express the connection. Leave useful repetition and natural rhythm alone. |
| Headings, lists, or punctuation draw more attention than the meaning | Use formatting and punctuation to show the structure or fit the applicable style. Keep them if they do that work. |

## Run the linter

Run from the writing skill directory. Pass a UTF-8 file path or pipe in the text.

```sh
node scripts/prose/unslop_lint.mjs <file>
```

`ERROR` and `WARN` are heuristic priorities. The command exits 0 after a scan and 2 for invalid arguments or unreadable input. Review findings in context. A clear technical term, quotation, required punctuation, or meaningful repetition can be worth keeping. A clean scan says nothing about whether the draft makes sense. Avoid changing style to satisfy authorship detectors or hit a numerical target.

The linter skips fenced and inline code. In a maintained Markdown source, `<!-- unslop: allow RULE-ID -->` suppresses that rule on the same line. Keep suppressions out of delivered prose.
