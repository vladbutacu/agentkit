# Generate project configuration

Use the selected generator's project-type table, placeholder definitions, and output check. Run the renderer from the `repo-ops` skill directory and give it an absolute output path.

1. Select a matching project type. If none fits, ask the user how to proceed.
2. Run `node scripts/render-template.mjs <makefile|pyproject> list <type>`. Collect only the listed values. If the renderer lists `GIT_HOST`, ask for it first. For `github`, `gitlab`, and `bitbucket`, the renderer fills the related host values. For `other`, collect the related values from the list.
3. Run `node scripts/render-template.mjs <makefile|pyproject> render <type> --set KEY=VALUE ... --out <path>`. For an existing destination, render to a temporary path. Correct missing or unused values and rerun the renderer.
4. Run the selected generator's output check on the rendered file and confirm every placeholder was resolved. For a replacement, show the preview diff and obtain approval before writing to the destination. Validate the final file after installation.
5. When reviewing template changes, run `node --test "tests/repo-ops/*.test.mts"` from the Agentkit source checkout. Require at least one test and zero failures.
