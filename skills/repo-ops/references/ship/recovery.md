# Shipping recovery

Stay within the [shipment](../ship.md) the user authorized. Preserve unrelated work and keep merge authority with the maintainer.

## Push

Repeat the gate and any feature completion check on the committed tree if the IDs differ. If a push fails because the remote branch advanced, fetch and inspect it before rebasing. Repeat the gate and any feature completion check on the rebased tree before retrying without force. Report permission or policy denials as returned by the host.

## CI

For each failing check, save `gh run view --log-failed` once, reproduce the failure locally on that case alone, fix it, commit, push, and watch again. Report and stop after three fix rounds.

If a CI fix changes the feature's PR head, repeat the inspected gate and the feature completion check before pushing the fix. Keep the feature record stable and save CI logs outside it. Record the new verified SHA after the push. If the feature record changed since the previous receipt, report the error and keep the record.

## Interrupted wait

If the shipping session ends early, run the [cleanup command](../ship.md#8-report) from the checkout holding the scratch records with no slug to check all recorded features. It uses the authenticated GitHub CLI and needs no agent. Each receipt is checked independently, and folders with an unverified merge or changed contents stay in place. Report the cleanup result when the session observes it.
