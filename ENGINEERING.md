# Engineering walkthrough

## Reproduce the comparison

Use the [README setup](README.md) to start the bundled demo and run the checks.

Replay a usage period containing tier crossings and duplicate events, then inspect a record outside the billing period.

## Verify the result

Approved usage reconciles to tier totals in exact minor units. Duplicate and excluded records stay traceable without changing total billed usage.

## Explain the tradeoff

Deterministic input order and period boundaries matter when explaining an invoice. Late-arriving corrections require a separate restatement or adjustment policy.
