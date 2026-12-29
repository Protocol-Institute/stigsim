import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import { usageTracker, usageEvents } from "./super-ant-usage";
import { previewPages } from "./model-ant-preview-access";

test("starts, replays, matched scores and active visits are counted once", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "super-ant-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let clock = 3500000;
  const usage = usageTracker(dir, () => clock);
  const id = randomUUID();
  const send = (event: string, round = 1, extra = {}) =>
    usage.record({ event, id, round, ...extra });
  assert.ok(!send("start"));
  send("open");
  send("open");
  send("start");
  send("start");
  assert.equal(usage.summary().live, 1);
  send("pause");
  assert.equal(usage.summary().live, 0);
  send("active");
  clock += 46000;
  assert.equal(usage.summary().live, 0);
  send("active");
  assert.equal(usage.summary().live, 1);
  clock += 100000;
  const result = {
    score: 376,
    baseline: 261,
    dug: true,
    built: false,
    red: false,
    blue: true,
  };
  assert.ok(!send("finish", 1, { ...result, score: -5 }));
  assert.ok(send("finish", 1, result));
  assert.ok(!send("finish", 1, result));
  assert.equal(usage.summary().live, 0);
  assert.ok(send("start", 2));
  const restored = usageTracker(dir, () => clock).summary();
  assert.deepEqual(restored.hours[0], {
    opens: 1,
    players: 1,
    starts: 1,
    finishes: 1,
    replays: 0,
    food: 376,
    baseline: 261,
    wins: 1,
    dug: 1,
    built: 0,
    red: 0,
    blue: 1,
  });
  assert.equal(restored.hours[3600000].replays, 1);
  assert.equal(restored.live, 0);
  assert.ok(
    !(await readFile(join(dir, "super-ant-usage.json"), "utf8")).includes(id),
  );
  clock += 32 * 86400000;
  assert.deepEqual(usage.summary().hours, {});
});
test("anonymous event submission never grants dashboard or API access", async (t) => {
  const app = express();
  const tracker = usageTracker();
  app.use(usageEvents(tracker));
  app.use(previewPages(tmpdir(), "local-test-password"));
  app.get("/super-ant/dashboard/data", (_req, res) =>
    res.json(tracker.summary()),
  );
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const post = (source: string, event = "open") =>
    fetch(origin + "/super-ant/event", {
      method: "POST",
      headers: { Origin: source, "Content-Type": "application/json" },
      body: JSON.stringify({ id: randomUUID(), event }),
    });
  assert.equal((await post("https://other.example")).status, 403);
  assert.equal((await post(origin, "unknown")).status, 400);
  assert.equal((await post(origin)).status, 204);
  for (const path of [
    "/super-ant/dashboard",
    "/super-ant/dashboard/data",
    "/api/model-ant",
  ])
    assert.equal((await fetch(origin + path)).status, 401);
  const headers = {
    Authorization:
      "Basic " + Buffer.from("preview:local-test-password").toString("base64"),
  };
  assert.equal(
    (await fetch(origin + "/super-ant/dashboard/data", { headers })).status,
    200,
  );
});
