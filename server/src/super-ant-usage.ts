import express from "express";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HOUR = 3600000;
const bucket = () => ({
  opens: 0,
  players: 0,
  starts: 0,
  finishes: 0,
  replays: 0,
  food: 0,
  baseline: 0,
  wins: 0,
  dug: 0,
  built: 0,
  red: 0,
  blue: 0,
});
type Counts = ReturnType<typeof bucket>;
type Visit = {
  last: number;
  round: number;
  started: number;
  finished: boolean;
  active: boolean;
};
type Data = { since: number; hours: Record<number, Counts> };

function validScore(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 6500
  );
}

// Single preview replica. Only hourly aggregates reach disk. Page IDs expire in RAM.
export function usageTracker(directory?: string, now = Date.now) {
  const file = directory && join(directory, "super-ant-usage.json");
  const visits = new Map<string, Visit>();
  const data: Data = { since: now(), hours: {} };
  let saved = false;
  try {
    if (file && existsSync(file)) {
      const old = JSON.parse(readFileSync(file, "utf8"));
      if (!Number.isFinite(old.since) || !old.hours)
        throw Error("Invalid usage data");
      data.hours = old.hours;
      data.since = old.since;
      saved = true;
    }
  } catch {
    console.error("Cannot load Super Ant usage history");
  }
  function save() {
    if (!file) return;
    try {
      writeFileSync(file + ".tmp", JSON.stringify(data));
      renameSync(file + ".tmp", file);
      saved = true;
    } catch {
      if (saved) console.error("Cannot persist Super Ant usage");
      saved = false;
    }
  }
  let lastCleanup = -Infinity;
  function clean(time: number) {
    if (time - lastCleanup < 60000) return;
    lastCleanup = time;
    for (const [id, v] of visits)
      if (time - v.last >= 2 * HOUR) visits.delete(id);
    for (const key of Object.keys(data.hours))
      if (+key < time - 31 * 24 * HOUR) delete data.hours[+key];
  }
  const hour = (t: number) => Math.floor(t / HOUR) * HOUR;
  const counts = (t: number) => (data.hours[hour(t)] ??= bucket());
  function record(body: Record<string, unknown>) {
    const { id, event, round, score, baseline, dug, built, red, blue } = body;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) return false;
    const time = now();
    clean(time);
    const visit = visits.get(id);
    if (event === "open") {
      if (visit) return true;
      if (visits.size >= 20000) return false;
      visits.set(id, {
        last: time,
        round: 0,
        started: 0,
        finished: false,
        active: false,
      });
      counts(time).opens++;
      save();
      return true;
    }
    if (
      !visit ||
      typeof round !== "number" ||
      !Number.isSafeInteger(round) ||
      round < 1
    )
      return false;
    if (event === "start" && round === visit.round + 1) {
      const c = counts(time);
      if (!visit.round) c.players++;
      else c.replays++;
      c.starts++;
      visit.round = round;
      visit.last = visit.started = time;
      visit.active = true;
      visit.finished = false;
      save();
      return true;
    }
    if (round !== visit.round || visit.finished) return false;
    if (event === "active" || event === "pause") {
      visit.last = time;
      visit.active = event === "active";
      return true;
    }
    if (
      event !== "finish" ||
      !validScore(score) ||
      !validScore(baseline) ||
      ![dug, built, red, blue].every((v) => typeof v === "boolean")
    )
      return false;
    // Credit the result to the hour the round began, even across midnight.
    const c = counts(visit.started);
    visit.finished = true;
    visit.active = false;
    c.finishes++;
    c.food += score;
    c.baseline += baseline;
    c.wins += Number(score > baseline);
    c.dug += Number(dug);
    c.built += Number(built);
    c.red += Number(red);
    c.blue += Number(blue);
    save();
    return true;
  }
  function summary() {
    const time = now();
    clean(time);
    let live = 0;
    for (const visit of visits.values())
      if (visit.active && time - visit.last < 45000) live++;
    return { ...data, live, time, saved };
  }
  return { record, summary };
}

export function usageEvents(tracker: ReturnType<typeof usageTracker>) {
  const router = express.Router();
  let minute = 0,
    accepted = 0;
  router.post(
    "/super-ant/event",
    (req, res, next) => {
      const origin = req.get("origin");
      if (
        !origin ||
        !["https://", "http://"].some(
          (protocol) => origin === protocol + req.get("host"),
        ) ||
        !req.is("application/json")
      ) {
        res.sendStatus(403);
        return;
      }
      const current = Math.floor(Date.now() / 60000);
      if (minute !== current) {
        minute = current;
        accepted = 0;
      }
      if (++accepted > 6000) {
        res.sendStatus(429);
        return;
      }
      next();
    },
    express.json({ limit: "512b" }),
    (req, res) => {
      res.status(req.body && tracker.record(req.body) ? 204 : 400).end();
    },
  );
  return router;
}
