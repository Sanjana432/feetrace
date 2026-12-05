import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import { createDemoServer } from "../server.mts";

test("dashboard and replay share the typed engine over localhost", async () => {
  const server = createDemoServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = "http://127.0.0.1:" + address.port;
  try {
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /From usage to invoice\./);
    const script = await fetch(url + "/app.js");
    assert.equal(script.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.doesNotMatch(await script.text(), /import type|type DemoReport/);
    const sample = await fetch(url + "/api/demo");
    assert.equal((await sample.json()).totalMinor, "10540");
    const post = (data: object) => fetch(url + "/api/invoice", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    const grace = await post({ scenario: "grace" });
    assert.equal(grace.status, 200);
    assert.equal((await grace.json()).totalMinor, "11600");
    const bad = await post({ scenario: "grace", close: "2026-11-05T00:00:00Z" });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /close at or after the period end/);
    const large = await post({ scenario: "x".repeat(2000) });
    assert.equal(large.status, 413);
    await large.json();
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => { server.close(() => resolve()); });
  }
});
