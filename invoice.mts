import { createHash } from "node:crypto";

export const METERS = {
  api: { label: "API calls", tiers: [[1000n, 3n], [4000n, 2n], [null, 1n]] },
  export: { label: "Export jobs", tiers: [[100n, 12n], [null, 8n]] },
} as const;

export type Meter = keyof typeof METERS;
export type Status = "billed" | "duplicate" | "after_close" | "outside_period" | "conflict";
export type UsageInput = { id: string; meter: Meter; units: string; occurredAt: string; receivedAt: string };
export type Settings = { start: string; end: string; close: string };
type ParsedEvent = UsageInput & { row: number; occurred: number; received: number };
export type AuditRow = UsageInput & { row: number; result: Status };
export type TierLine = { from: string; to: string; units: string; rateMinor: string; subtotalMinor: string };
export type MeterLine = { meter: Meter; label: string; units: string; amountMinor: string; tiers: TierLine[] };
export type InvoiceReport = {
  period: Settings;
  currency: "INR";
  totalMinor: string;
  counts: Record<Status, number>;
  meterLines: MeterLine[];
  audit: AuditRow[];
  fingerprint: string;
};

export const STATUS: readonly Status[] = ["billed", "duplicate", "after_close", "outside_period", "conflict"];

export class InputError extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new InputError("Expected a JSON object.");
  }
  return value as Record<string, unknown>;
}

function fields(value: Record<string, unknown>, names: string[], message: string) {
  if (Object.keys(value).length !== names.length || !names.every(name => Object.hasOwn(value, name))) {
    throw new InputError(message);
  }
}

function instant(value: unknown, field: string): number {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) {
    throw new InputError(field + " must use YYYY-MM-DDTHH:mm:ssZ.");
  }
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString() !== value.slice(0, -1) + ".000Z") {
    throw new InputError(field + " must be a real UTC date and time.");
  }
  return stamp;
}

function parseSettings(raw: unknown) {
  const settings = object(raw);
  fields(settings, ["start", "end", "close"], "Use the period's start, end and close fields.");
  const start = instant(settings.start, "Period start");
  const end = instant(settings.end, "Period end");
  const close = instant(settings.close, "Invoice close");
  if (start >= end || end > close) {
    throw new InputError("Choose a start before the period end and an invoice close at or after the period end.");
  }
  return { start, end, close, period: settings as Settings };
}

function parseEvent(raw: unknown, row: number): ParsedEvent {
  const value = object(raw);
  fields(value, ["id", "meter", "units", "occurredAt", "receivedAt"], "Each usage event needs id, meter, units, occurredAt and receivedAt.");
  if (typeof value.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(value.id)) {
    throw new InputError("Use an event ID of up to 48 letters, numbers, dashes or underscores.");
  }
  if (typeof value.meter !== "string" || !Object.hasOwn(METERS, value.meter)) {
    throw new InputError("Meter must be api or export.");
  }
  if (typeof value.units !== "string" || !/^[1-9]\d{0,14}$/.test(value.units)) {
    throw new InputError("Use a decimal string of 1 to 15 digits for units.");
  }
  const occurred = instant(value.occurredAt, "Usage time");
  const received = instant(value.receivedAt, "Receipt time");
  if (received < occurred) throw new InputError("Receipt time must be at or after usage time.");
  return { ...(value as UsageInput), row, occurred, received };
}

function payloadKey(event: UsageInput) {
  return JSON.stringify([event.meter, event.units, event.occurredAt]);
}

function rate(meter: Meter, totalUnits: bigint): MeterLine {
  const plan = METERS[meter];
  const tiers: TierLine[] = [];
  let amount = 0n;
  let consumed = 0n;
  for (const [limit, price] of plan.tiers) {
    if (consumed === totalUnits) break;
    const to = limit === null || limit > totalUnits ? totalUnits : limit;
    const units = to - consumed;
    const subtotal = units * price;
    tiers.push({ from: String(consumed + 1n), to: String(to), units: String(units),
      rateMinor: String(price), subtotalMinor: String(subtotal) });
    consumed = to;
    amount += subtotal;
  }
  return { meter, label: plan.label, units: String(totalUnits), amountMinor: String(amount), tiers };
}

export function invoice(rawPeriod: unknown, rawEvents: unknown): InvoiceReport {
  const { start, end, close, period } = parseSettings(rawPeriod);
  if (!Array.isArray(rawEvents) || rawEvents.length > 500) {
    throw new InputError("Supply a JSON array with up to 500 usage events.");
  }
  const events = rawEvents.map((row, index) => {
    try {
      return parseEvent(row, index + 1);
    } catch (error) {
      if (error instanceof InputError) throw new InputError("Event " + (index + 1) + ". " + error.message);
      throw error;
    }
  });

  // Group across the snapshot, including out-of-period rows, to prevent an ID from
  // representing different payloads across periods. Rows after close cannot rewrite it.
  const seen = new Map<string, { first: ParsedEvent; payload: string; conflict: boolean }>();
  for (const event of events) {
    if (event.received > close) continue;
    const payload = payloadKey(event);
    const entry = seen.get(event.id);
    if (!entry) {
      seen.set(event.id, { first: event, payload, conflict: false });
      continue;
    }
    if (payload !== entry.payload) entry.conflict = true;
    if (event.received < entry.first.received) entry.first = event;
  }

  const counts: Record<Status, number> = { billed: 0, duplicate: 0, after_close: 0, outside_period: 0, conflict: 0 };
  const units: Record<Meter, bigint> = { api: 0n, export: 0n };
  const accepted: string[][] = [];
  const audit: AuditRow[] = [];
  for (const event of events) {
    const entry = seen.get(event.id);
    let result: Status;
    if (event.received > close) {
      result = "after_close";
    } else if (entry!.conflict) {
      result = "conflict";
    } else if (entry!.first !== event) {
      result = "duplicate";
    } else if (event.occurred < start || event.occurred >= end) {
      result = "outside_period";
    } else {
      result = "billed";
      units[event.meter] += BigInt(event.units);
      accepted.push([event.id, payloadKey(event)]);
    }
    counts[result]++;
    const { occurred, received, ...row } = event;
    audit.push({ ...row, result });
  }

  const meterLines = (Object.keys(METERS) as Meter[]).map(meter => rate(meter, units[meter]));
  const total = meterLines.reduce((sum, item) => sum + BigInt(item.amountMinor), 0n);
  const snapshot = JSON.stringify({ period: [period.start, period.end, period.close], meters: meterLines, accepted: accepted.sort() });
  return {
    period, currency: "INR", totalMinor: String(total), counts, meterLines, audit,
    fingerprint: createHash("sha256").update(snapshot).digest("hex"),
  };
}
