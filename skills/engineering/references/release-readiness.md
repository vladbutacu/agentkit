# Release readiness

Identify the revision, version policy, migrations, configuration changes and flags. Use [verification](verification.md) for the release-critical checks on that revision. Verify rollback and test the upgrade from the supported earlier version when installation or state migration changes. Name any unverified environment.

Report release blockers, deployment order, approval owners and rollback evidence. Follow the repository’s changelog convention. If release notes are requested, use the [release notes guide](../../writing/references/release-notes.md).

When packaging, runtime inputs or installation change, identify the exact artifact by digest and target. Compare its contents and effective configuration with the intended build, including generated files, native dependencies and platform overrides. Exercise the packaged entry point in isolation. Check clean install, upgrade with existing state and interrupted recovery on affected targets. Verify signatures where required and confirm the promoted bytes match the tested artifact. Use disposable profiles and staged feeds within authorization. Report source, packaged and live evidence separately.
