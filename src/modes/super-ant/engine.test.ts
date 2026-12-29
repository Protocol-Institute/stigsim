import test from "node:test";
import assert from "node:assert/strict";
import { pathDistances, fingerprint } from "@stigsim/sim-core";
import { Game, defaults, HZ } from "./engine";
function move(g: Game, d: number) {
  while (g.cooldown) g.step();
  g.step(d);
}
test("idle colony matches worker RNG, field, stocks and deliveries until timeout", () => {
  const g = new Game();
  while (!g.done) g.step();
  assert.equal(fingerprint(g.sim), fingerprint(g.baseline));
  assert.ok(g.depleted > 0 && g.score > 0);
  assert.equal(g.tick, 300 * HZ);
  const last = JSON.stringify(g.events);
  g.step(1);
  g.act();
  g.act(true);
  assert.equal(JSON.stringify(g.events), last);
  assert.equal(g.scores.length, 301);
});
test("both E and Q place solid walls and reject worker crossings", () => {
  const g = new Game();
  move(g, 0);
  move(g, 0);
  assert.equal(g.act(), "Dig");
  assert.equal(g.held, "wall");
  const ant = g.colony.ants[0],
    p = g.target;
  Object.assign(ant, { tx: p.x, ty: p.y });
  assert.equal(g.act(), "Ant crossing");
  assert.equal(g.act(true), "Ant crossing");
  assert.equal(g.held, "wall");
  Object.assign(ant, { cx: p.x, cy: p.y, tx: 15, ty: 12 });
  assert.equal(g.act(), "Ant crossing");
  assert.equal(g.act(true), "Ant crossing");
  assert.equal(g.held, "wall");
  Object.assign(ant, { cx: 15, cy: 12 });
  assert.equal(g.act(true), "Build");
  assert.equal(g.act(true), "Hands empty");
  assert.equal(g.sim.occupancy.isOpen(p.x, p.y), false);
  assert.equal(g.act(), "Dig");
  assert.equal(g.act(), "Build");
  assert.equal(g.held, null);
  assert.equal(g.sim.occupancy.isOpen(p.x, p.y), false);
  assert.equal(g.loose.length, 4);
  for (let tick = 0; tick < 360; tick++) {
    g.step(0);
    assert.notDeepEqual(g.player, p);
    assert.ok(
      g.colony.ants.every(
        (a) => (a.cx !== p.x || a.cy !== p.y) && (a.tx !== p.x || a.ty !== p.y),
      ),
    );
  }
});
test("building cannot cut off the last route home", () => {
  const g = new Game();
  g.player = { x: 17, y: 12 };
  g.face = 1;
  g.held = "wall";
  for (const y of [11, 13])
    g.sim.apply({ kind: "setWall", x: 17, y, open: false });
  assert.equal(g.act(), "Only way home");
});
test("food pickup, drop and delivery count one unit exactly once", () => {
  const g = new Game({ ...defaults, workers: 1 });
  g.sim.foodSources[0] = { x: 16, y: 12, remaining: 2, total: 2 };
  move(g, 0);
  assert.equal(g.held, "food");
  g.act(true);
  g.act(true);
  assert.equal(g.sim.foodSources.length, 7);
  move(g, 0);
  move(g, 1);
  move(g, 1);
  assert.equal(g.personal, 1);
  assert.equal(g.held, null);
  // A worker may have collected the other unit while the scout was away.
  assert.equal(
    g.sim.foodSources[0].remaining +
      g.colony.ants.filter((a) => a.hasFood).length +
      g.score,
    2,
  );
  assert.equal(g.sim.foodSources[6].remaining, 0);
  assert.equal(g.score, g.colony.foodCollected + 1);
});
test("physical mushroom return, replacement, expiry and residual decay", () => {
  const g = new Game({ ...defaults, redBias: 1, blueSeconds: 1 });
  g.loose = [
    { x: 17, y: 12, item: "red" },
    { x: 13, y: 12, item: "blue" },
  ];
  move(g, 0);
  g.act();
  assert.equal(g.effect, null);
  g.act(true);
  g.act();
  move(g, 1);
  assert.equal(g.colony.doctrine.evapRate, g.c.redRate);
  assert.equal(g.colony.doctrine.forager.follow.searching.food.own, 1);
  move(g, 1);
  g.act();
  move(g, 0);
  assert.equal(g.colony.doctrine.evapRate, g.c.blueRate);
  assert.equal(g.colony.doctrine.forager.follow.searching.food.own, g.c.bias);
  g.colony.field.add("food", 1, 1, 100);
  for (let i = 1; i < HZ; i++) g.step();
  assert.equal(g.effect, null);
  assert.equal(g.colony.doctrine.evapRate, g.c.evaporation);
  const mass = g.colony.field.get("food", 1, 1);
  assert.ok(mass < 100 && mass > 99);
  assert.equal(g.personal, 0);
});
test("bounded settings and reachable seeded resources", () => {
  assert.throws(() => new Game({ ...defaults, width: 22 }));
  for (const size of [15, 17, 31, 51]) {
    const g = new Game({
      ...defaults,
      width: size,
      height: size,
      loops: 0,
      sources: 12,
      mushrooms: 12,
    });
    const d = pathDistances(g.sim.occupancy, g.nest.x, g.nest.y);
    const items = [...g.loose, ...g.sim.foodSources];
    assert.equal(new Set(items.map((p) => p.y * size + p.x)).size, 24);
    assert.ok(items.every((p) => d[p.y * size + p.x] >= 3));
  }
});
test("mixed movement and editing cannot create food or trap the player", () => {
  const g = new Game();
  const stock = g.sim.foodSources.reduce((sum, p) => sum + p.remaining, 0);
  while (!g.done) {
    if (g.tick % 7 === 0) g.act(g.tick % 21 === 0);
    g.step((g.tick * 13 + Math.floor(g.tick / 17)) % 4);
    if (g.tick % 12 === 0) {
      assert.equal(
        g.sim.foodSources.reduce((sum, p) => sum + p.remaining, 0) +
          Number(g.held === "food") +
          g.colony.ants.filter((a) => a.hasFood).length +
          g.score,
        stock,
      );
      assert.ok(
        pathDistances(g.sim.occupancy, g.nest.x, g.nest.y)[
          g.player.y * g.c.width + g.player.x
        ] >= 0,
      );
      assert.ok(
        g.colony.ants.every(
          (a) =>
            g.sim.occupancy.isOpen(a.cx, a.cy) &&
            g.sim.occupancy.isOpen(a.tx, a.ty),
        ),
      );
    }
  }
});
