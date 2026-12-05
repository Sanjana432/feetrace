import assert from "node:assert/strict";
import { test } from "node:test";
import { invoice, InputError } from "../invoice.mts";
import type { UsageInput } from "../invoice.mts";
import { scenario, STANDARD } from "../examples.mts";

const sample: UsageInput = {
  id: "e1", meter: "api", units: "12",
  occurredAt: "2026-11-10T00:00:00Z", receivedAt: "2026-11-11T00:00:00Z",
};

test("graduated prices span the tiers in exact minor units", () => {
  const report = scenario("closed");
  assert.equal(report.totalMinor, "10540");
  assert.deepEqual(report.meterLines[0].tiers.map(row => [row.units, row.rateMinor, row.subtotalMinor]), [
    ["1000", "3", "3000"], ["3000", "2", "6000"], ["100", "1", "100"],
  ]);
  assert.deepEqual(report.counts, { billed: 4, duplicate: 1, after_close: 2, outside_period: 2, conflict: 0 });
});

test("usage window is half-open and receipt cutoff includes equality", () => {
  const report = invoice(STANDARD, [
    { ...sample, id: "include", occurredAt: STANDARD.start, receivedAt: STANDARD.close },
    { ...sample, id: "next", occurredAt: STANDARD.end, receivedAt: STANDARD.close },
    { ...sample, id: "late", receivedAt: "2026-12-01T00:00:01Z" },
  ]);
  assert.deepEqual(report.audit.map(row => row.result), ["billed", "outside_period", "after_close"]);
});

test("out-of-order identical events select earliest receipt and keep the digest stable", () => {
  const events = [sample, { ...sample, receivedAt: "2026-11-12T00:00:00Z" }];
  const normal = invoice(STANDARD, events);
  const reversed = invoice(STANDARD, events.toReversed());
  assert.deepEqual(reversed.audit.map(row => row.result), ["duplicate", "billed"]);
  assert.equal(reversed.totalMinor, normal.totalMinor);
  assert.equal(reversed.fingerprint, normal.fingerprint);
});

test("a post-close conflict cannot rewrite the earlier billing snapshot", () => {
  const revised = { ...sample, units: "22", receivedAt: "2026-12-01T01:00:00Z" };
  const closed = invoice(STANDARD, [sample, revised]);
  assert.equal(closed.totalMinor, "36");
  assert.deepEqual(closed.audit.map(row => row.result), ["billed", "after_close"]);
  const extended = invoice({ ...STANDARD, close: revised.receivedAt }, [sample, revised]);
  assert.equal(extended.totalMinor, "0");
  assert.deepEqual(extended.audit.map(row => row.result), ["conflict", "conflict"]);
});

test("identical repeats cannot turn a quarantined ID into billed usage", () => {
  const report = scenario("conflict");
  assert.equal(report.totalMinor, "8840");
  assert.deepEqual(report.audit.filter(row => row.id === "API-102").map(row => row.result), [
    "conflict", "conflict", "conflict",
  ]);
});

test("a later close allows late receipts without changing the usage window", () => {
  const report = scenario("grace");
  assert.equal(report.totalMinor, "11600");
  assert.equal(report.counts.billed, 6);
  assert.equal(report.counts.outside_period, 2);
});

test("aggregation remains exact beyond Number.MAX_SAFE_INTEGER", () => {
  const units = "999999999999999";
  const events = Array.from({ length: 20 }, (_, index) => ({ ...sample, id: "a" + index, units }));
  const report = invoice(STANDARD, events);
  const summed = 20n * BigInt(units);
  assert.equal(report.meterLines[0].units, String(summed));
  assert.equal(report.totalMinor, String(9000n + summed - 4000n));
});

test("invalid dates, amounts and inverted cutoff are rejected", () => {
  assert.throws(() => invoice(STANDARD, [{ ...sample, occurredAt: "2026-11-31T00:00:00Z" }]), InputError);
  assert.throws(() => invoice(STANDARD, [{ ...sample, units: 12 }]), InputError);
  assert.throws(() => invoice(STANDARD, [{ ...sample, meter: "__proto__" }]), InputError);
  assert.throws(() => invoice(STANDARD, [{ ...sample, receivedAt: STANDARD.start }]), InputError);
  assert.throws(() => invoice({ ...STANDARD, close: STANDARD.start }, [sample]), InputError);
  assert.throws(() => invoice(STANDARD, Array(501).fill(sample)), InputError);
});
