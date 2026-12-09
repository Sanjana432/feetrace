# FeeTrace

FeeTrace replays a fictional usage ledger into an auditable invoice. It shows which usage events count, which ones are excluded or held for review, and where each paise of the total comes from.

## Run the demo

Use Node.js 24 or later. Run these commands from this directory.

```console
node server.mts
node cli.mts closed
node cli.mts grace
node cli.mts conflict
node cli.mts --input examples/custom.json
node --test
```

Open [the dashboard](http://127.0.0.1:8173/). No dependency install is required. The frontend and backend are written in TypeScript. Node strips type annotations from the small browser module at server startup. [Node module documentation](https://nodejs.org/docs/latest-v24.x/api/module.html#modulestriptypescripttypescode-options)

| Sample replay | Invoice | Mechanism |
|---|---:|---|
| Close on time | ₹105.40 | Bills four events, records one identical replay, and marks two receipts as late |
| Allow 48 hours for late arrivals | ₹116.00 | Keeps the usage period fixed and admits the two late receipts |
| Conflicting event ID | ₹88.40 | Quarantines every visible copy of one ID when its payload differs |

Select **Conflicting event ID** and filter the audit to **Conflicting ID**. Compare the event payloads, then switch to **Allow 48 hours for late arrivals** and inspect the additional tier charge. The example uses INR paise and fictional values throughout.

## Replay rules

1. UTC usage time determines eligibility in the half-open interval `[start, end)`. Receipt time determines what was known at the inclusive close cutoff. Events received later cannot change that snapshot.
2. A stable ID represents one meter, unit count, and occurrence time. Exact repeats known by close collapse to the earliest receipt. Input order breaks identical receipt ties. Different payloads sharing a visible ID are all quarantined, even if one occurred outside the period.
3. Graduated tiers charge only the units inside each band. Metered quantities, rates, and invoice totals use `BigInt`, and JSON encodes these integers as decimal strings.
4. The SHA-256 fingerprint identifies the period, charged lines, and accepted event IDs plus their billing payloads. It is stable across reordering the same input and changes when the billed snapshot changes. The full report also includes a source-row audit.

The CLI input accepts an object with `period` and `events`. See the [example input](examples/custom.json). Use integer unit counts as strings and UTC timestamps such as `2026-11-02T10:00:00Z`. The invoice engine accepts at most 500 events.

The server replays fixed examples in memory. It omits taxation, credits, persistence, real payment collection, and automatic adjustments to closed invoices. A production extension would freeze issued reports, store incoming events with a unique ID constraint, and post explicit adjustments for usage received after issuance.

[Engineering walkthrough](ENGINEERING.md) covers a reproducible comparison, the expected evidence, and the model boundary.
