import type { InvoiceReport, Meter, Status } from "../invoice.mts";

type DemoReport = InvoiceReport & { name: string; description: string; standardTotalMinor: string };
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const select = el<HTMLSelectElement>("scenario");
const closeInput = el<HTMLInputElement>("cutoff");
const status = el("status");
const run = el<HTMLButtonElement>("run");
const filter = el<HTMLSelectElement>("filter");
const labels: Record<Status, string> = {
  billed: "Billed", duplicate: "Duplicate", after_close: "After close",
  outside_period: "Outside period", conflict: "Conflicting ID",
};
const meterNames: Record<Meter, string> = { api: "API", export: "Export" };
let view: DemoReport | undefined;
let request = 0;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, label = "") {
  const item = document.createElement(tag);
  item.textContent = label;
  return item;
}

function cash(raw: string | bigint) {
  const amount = BigInt(raw);
  const absolute = amount < 0n ? -amount : amount;
  const rupees = (absolute / 100n).toLocaleString("en-IN");
  return (amount < 0n ? "−" : "") + "₹" + rupees + "." + String(absolute % 100n).padStart(2, "0");
}

function time(stamp: string) {
  return stamp.slice(0, 10) + " " + stamp.slice(11, 19);
}

function renderRows(report: DemoReport) {
  const rows = report.audit.filter(row => filter.value === "all" || row.result === filter.value);
  const events = rows.map(row => {
    const tr = node("tr");
    const item = node("td", row.id + " · " + meterNames[row.meter]);
    const tag = node("span", labels[row.result]);
    tag.className = "tag";
    tag.dataset.state = row.result;
    const decision = node("td");
    decision.append(tag);
    tr.append(item, node("td", BigInt(row.units).toLocaleString("en-IN")),
      node("td", time(row.occurredAt)), node("td", time(row.receivedAt)), decision);
    return tr;
  });
  if (!events.length) {
    const empty = node("tr");
    const cell = node("td", "No events match this filter.");
    cell.colSpan = 5;
    empty.append(cell);
    events.push(empty);
  }
  el("events").replaceChildren(...events);
}

function render(report: DemoReport) {
  el("total").textContent = cash(report.totalMinor);
  const difference = BigInt(report.totalMinor) - BigInt(report.standardTotalMinor);
  el("delta").textContent = difference === 0n ? "Same total as the on-time close." :
    cash(difference < 0n ? -difference : difference) + (difference > 0n ? " more than the on-time close." : " less than the on-time close.");
  el("period").textContent = "Usage from " + time(report.period.start) + " to before " + time(report.period.end);
  el("closed-at").textContent = "Closed " + time(report.period.close) + " UTC";
  el("description").textContent = report.description;
  el("fingerprint").textContent = report.fingerprint;
  el("meters").replaceChildren(...report.meterLines.map(line => {
    const item = node("article");
    item.className = "meter";
    const tierList = node("ul");
    for (const tier of line.tiers) {
      tierList.append(node("li", tier.units + " × " + cash(tier.rateMinor) + " = " + cash(tier.subtotalMinor)));
    }
    if (!line.tiers.length) tierList.append(node("li", "No billed units."));
    item.append(node("h3", line.label), node("p", BigInt(line.units).toLocaleString("en-IN") + " units · " + cash(line.amountMinor)), tierList);
    return item;
  }));
  el("counts").replaceChildren(...Object.entries(labels).map(([key, name]) => {
    const block = node("div");
    block.append(node("dt", name), node("dd", String(report.counts[key as Status])));
    return block;
  }));
  renderRows(report);
  el("bill").hidden = false;
  el("review").hidden = false;
}

async function replay(useDefault = false) {
  const id = ++request;
  status.textContent = "Replaying events…";
  status.dataset.error = "false";
  run.disabled = true;
  try {
    const raw = closeInput.value;
    const override = raw ? raw + (raw.length === 16 ? ":00Z" : "Z") : undefined;
    const result = useDefault ? await fetch("/api/demo") : await fetch("/api/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: select.value, close: override }),
    });
    const response = await result.json();
    if (id !== request) return;
    if (!result.ok) throw new Error(response.error ?? "The replay failed.");
    view = response as DemoReport;
    render(view);
    status.textContent = "Replay complete.";
  } catch (error) {
    if (id !== request) return;
    status.dataset.error = "true";
    status.textContent = (error instanceof Error ? error.message : String(error)) + (view ? " Showing the last successful replay." : "");
  } finally {
    if (id === request) run.disabled = false;
  }
}

el<HTMLFormElement>("settings").addEventListener("submit", event => { event.preventDefault(); void replay(); });
select.addEventListener("change", () => { closeInput.value = ""; void replay(); });
filter.addEventListener("change", () => { if (view) renderRows(view); });
el("download").addEventListener("click", () => {
  if (!view) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(view, null, 2)], { type: "application/json" }));
  const anchor = node("a");
  anchor.href = url;
  anchor.download = "feetrace-invoice.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
void replay(true);
