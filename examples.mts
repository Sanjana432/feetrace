import { InputError, invoice } from "./invoice.mts";
import type { Settings, UsageInput } from "./invoice.mts";

export const STANDARD: Settings = {
  start: "2026-11-01T00:00:00Z",
  end: "2026-12-01T00:00:00Z",
  close: "2026-12-01T00:00:00Z",
};

const events: UsageInput[] = [
  { id: "API-102", meter: "api", units: "900", occurredAt: "2026-11-11T09:00:00Z", receivedAt: "2026-11-11T09:00:01Z" },
  { id: "API-101", meter: "api", units: "600", occurredAt: "2026-11-05T08:00:00Z", receivedAt: "2026-11-06T08:11:00Z" },
  { id: "JOB-101", meter: "export", units: "130", occurredAt: "2026-11-18T15:20:00Z", receivedAt: "2026-11-18T15:20:01Z" },
  { id: "API-102", meter: "api", units: "900", occurredAt: "2026-11-11T09:00:00Z", receivedAt: "2026-11-29T09:00:03Z" },
  { id: "API-103", meter: "api", units: "2600", occurredAt: "2026-11-27T12:00:00Z", receivedAt: "2026-12-01T00:00:00Z" },
  { id: "API-104", meter: "api", units: "700", occurredAt: "2026-11-30T23:55:00Z", receivedAt: "2026-12-02T01:00:00Z" },
  { id: "JOB-102", meter: "export", units: "45", occurredAt: "2026-11-30T10:00:00Z", receivedAt: "2026-12-02T20:00:00Z" },
  { id: "API-099", meter: "api", units: "150", occurredAt: "2026-10-31T23:00:00Z", receivedAt: "2026-11-01T01:00:00Z" },
  { id: "JOB-103", meter: "export", units: "20", occurredAt: "2026-12-01T00:00:00Z", receivedAt: "2026-12-01T00:00:00Z" },
];

export function scenario(name = "closed", overrideClose?: string) {
  const period = { ...STANDARD };
  let rows = [...events];
  let description = "Use the on-time close. Requests received later remain in the audit feed.";
  switch (name) {
    case "closed": break;
    case "grace":
      period.close = "2026-12-03T00:00:00Z";
      description = "Allow 48 extra hours for usage from the same billing period.";
      break;
    case "conflict":
      rows = [...rows, { ...events[0], units: "1900", receivedAt: "2026-11-28T23:00:00Z" }];
      description = "Two different payloads claim API-102. The invoice excludes that ID for review.";
      break;
    default: throw new InputError("Choose the closed, grace or conflict scenario.");
  }
  if (overrideClose !== undefined) {
    period.close = overrideClose;
    description = name === "conflict"
      ? "Replay the conflicting ID fixture using a custom close time."
      : "Replay the sample using a custom close time. The usage period stays fixed.";
  }
  return { name, description, standardTotalMinor: invoice(STANDARD, events).totalMinor, ...invoice(period, rows) };
}
