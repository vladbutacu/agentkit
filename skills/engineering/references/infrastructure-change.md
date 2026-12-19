# Infrastructure change

Identify the deployed revision, dependencies, blast radius and affected access, billing, network or data. Check the service runbook for change windows and approval owners. Record expected health and failure signals before mutation.

Define the rollback command, owner and recovery time. Flag a rollback that cannot meet the required window. Use a staging deployment, canary or dry run when available. Follow the authorized scope. Report change, risk, rollback, verification and outstanding approvals.

For the affected environment, compare declared configuration, rendered plan and observed state using authorized read access. Resolve material drift before applying. Check the target identity, immutable artifact, rollout order and mixed-version compatibility. Define a measurable stop condition and test recovery against the user path, including any irreversible data change. Verify alerts, runbook ownership and post-change drift. If live access or mutation is outside scope, report the missing evidence and leave the environment untouched.
