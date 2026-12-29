import {
  defineMode,
  Simulation,
  DenseField,
  DenseGrid,
  makeSeeds,
  makeRng,
  shuffleInPlace,
  pathDistances,
  DIRS4,
  TOPOLOGY_PRIVATE,
  type CellType,
  type Command,
} from "@stigsim/sim-core";
import { settingDoctrine } from "../delivery/benchmark";

export const HZ = 12;
export const defaults = {
  seed: "Sorrel",
  width: 31,
  height: 25,
  loops: 0.1,
  seconds: 300,
  workers: 40,
  sources: 6,
  quantity: 85,
  evaporation: 0.003,
  bias: 6,
  mushrooms: 4,
  placement: 1,
  redRate: 0.02,
  redBias: 6,
  redSeconds: 25,
  blueRate: 0.0002,
  blueSeconds: 30,
  speed: 5,
  deposit: 100,
  radius: 5,
};
export type Config = typeof defaults;
export const ranges: Record<
  Exclude<keyof Config, "seed">,
  [number, number, number]
> = {
  width: [15, 51, 2],
  height: [15, 51, 2],
  loops: [0, 0.5, 0.01],
  seconds: [5, 900, 1],
  workers: [1, 100, 1],
  sources: [2, 12, 1],
  quantity: [1, 500, 1],
  evaporation: [0, 0.1, 0.0001],
  bias: [0, 12, 0.5],
  mushrooms: [0, 12, 1],
  placement: [0, 9999, 1],
  redRate: [0, 0.2, 0.0001],
  redBias: [0, 12, 0.5],
  redSeconds: [1, 90, 1],
  blueRate: [0, 0.1, 0.0001],
  blueSeconds: [1, 90, 1],
  speed: [1, 12, 1],
  deposit: [0, 500, 1],
  radius: [3, 10, 1],
};
type Cap = "red" | "blue";

type Point = { x: number; y: number };
export type Item = Cap | "wall" | "food";
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const doctrine = (evapRate: number, trailPower: number) =>
  settingDoctrine({ id: "super-ant", evapRate, trailPower, foodLayGain: 2 });

// Variable-size counterpart of the core DFS carver, with a central chamber.
function generate(c: Config) {
  const { width: w, height: h } = c,
    seeds = makeSeeds(c.seed),
    rng = makeRng(seeds.maze);
  const cells: CellType[][] = Array.from({ length: h }, () => Array(w).fill(0));
  function carve(x: number, y: number) {
    cells[y][x] = 1;
    const dirs = DIRS4.slice();
    shuffleInPlace(dirs, rng);
    for (const [dx, dy] of dirs) {
      const a = x + 2 * dx,
        b = y + 2 * dy;
      if (a > 0 && a < w - 1 && b > 0 && b < h - 1 && !cells[b][a]) {
        cells[y + dy][x + dx] = 1;
        carve(a, b);
      }
    }
  }
  carve(1, 1);
  const x = w >> 1,
    y = h >> 1;
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      if (
        Math.abs(i - x) + Math.abs(j - y) <= 2 ||
        (!cells[j][i] && (i % 2 || j % 2) && rng() < c.loops)
      )
        cells[j][i] = 1;
    }
  const occupancy = new DenseGrid(cells);
  const sim = new Simulation(
    {
      seeds,
      numAnts: c.workers,
      params: { tankMax: 6400 },
      loopRate: c.loops,
      numColonies: 1,
      numFoodSources: c.sources,
      foodPerSource: c.quantity,
      layout: "random",
    },
    {
      world: {
        occupancy,
        nests: [[x, y]],
        createField: () => new DenseField(w, h),
      },
      topology: TOPOLOGY_PRIVATE,
      doctrines: [doctrine(c.evaporation, c.bias)],
    },
  );
  const distances = pathDistances(occupancy, x, y);
  const pool = Array.from(distances, (distance, i) => ({
    x: i % w,
    y: Math.floor(i / w),
    distance,
  })).filter((p) => p.distance >= 3);
  shuffleInPlace(pool, makeRng(seeds.food));
  pool.sort((a, b) => a.distance - b.distance);
  // Sample successive distance bands. Avoid clustering on the same bend.
  sim.foodSources = [];
  for (let i = 0; i < c.sources; i++) {
    const start = Math.floor((pool.length * (i + 0.5)) / c.sources);
    const candidates = pool.slice(start).concat(pool.slice(0, start));
    const cell =
      candidates.find((p) =>
        sim.foodSources.every(
          (s) => Math.abs(s.x - p.x) + Math.abs(s.y - p.y) >= 5,
        ),
      ) ?? pool[start];
    pool.splice(pool.indexOf(cell), 1);
    const total = Math.max(
      1,
      Math.round(c.quantity * (0.55 + (0.9 * i) / (c.sources - 1))),
    );
    sim.foodSources.push({ x: cell.x, y: cell.y, total, remaining: total });
  }
  shuffleInPlace(pool, makeRng(c.seed + "-caps-" + c.placement));
  const loose: (Point & { item: Cap })[] = [];
  for (let i = 0; i < c.mushrooms; i++) {
    const p =
      (i < 2
        ? pool.find(
            (p) =>
              p.distance <= 8 &&
              loose.every((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) > 4),
          )
        : null) ?? pool[0];
    loose.push({ x: p.x, y: p.y, item: i % 2 ? "blue" : "red" });
    pool.splice(pool.indexOf(p), 1);
  }
  return { sim, loose, nest: { x, y } };
}

function validate(c: Config) {
  if (typeof c?.seed !== "string") throw Error("Missing seed");
  if (!c.seed.trim() || c.seed.length > 100) throw Error("Invalid seed");
  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max, step] = ranges[key],
      n = c[key];
    if (
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      Math.abs((n - min) / step - Math.round((n - min) / step)) > 1e-6
    )
      throw Error("Invalid " + key);
  }
}
export class Game {
  sim: Simulation;
  baseline: Simulation;
  nest: Point;
  loose: ReturnType<typeof generate>["loose"];
  player: Point;
  face = 0;
  held: Item | null = null;
  effect: { kind: Cap; end: number } | null = null;
  personal = 0;
  known = new Set<number>();
  private exhausted = new Set<number>();
  seen = new Set<Point>();
  events: { tick: number; action: string; x: number; y: number }[] = [];
  scores = [[0, 0]];
  cooldown = 0;
  constructor(readonly c: Config = defaults) {
    validate(c);
    const world = generate(c);
    this.sim = world.sim;
    this.baseline = generate(c).sim;
    this.nest = world.nest;
    this.player = { ...world.nest };
    this.loose = world.loose;
    this.observe();
  }
  get colony() {
    return this.sim.colonies[0];
  }
  get tick() {
    return this.sim.tick;
  }
  get done() {
    return this.tick >= this.c.seconds * HZ;
  }
  get score() {
    return this.colony.foodCollected + this.personal;
  }
  get target() {
    const [dx, dy] = DIRS4[this.face];
    return { x: this.player.x + dx, y: this.player.y + dy };
  }
  get depleted() {
    return this.sim.foodSources
      .slice(0, this.c.sources)
      .filter((s) => !s.remaining).length;
  }
  private command(cmd: Command) {
    if (!this.sim.enqueue(cmd)) throw Error("Command rejected: " + cmd.kind);
    this.sim.flushPending();
  }
  private record(action: string, p = this.player) {
    this.events.push({ tick: this.tick, action, x: p.x, y: p.y });
  }
  private observe() {
    const near = (p: Point) =>
      (p.x - this.player.x) ** 2 + (p.y - this.player.y) ** 2 <=
      this.c.radius ** 2;
    this.sim.foodSources.forEach((p, i) => {
      if (
        !this.known.has(i) &&
        (near(p) || this.colony.discoveredSources.has(i))
      ) {
        this.known.add(i);
        this.record("discover food", p);
      }
    });
    for (const p of this.loose) if (near(p)) this.seen.add(p);
  }
  private setEffect(kind: Cap | null) {
    const c = this.c;
    this.effect = kind
      ? {
          kind,
          end: this.tick + HZ * (kind === "red" ? c.redSeconds : c.blueSeconds),
        }
      : null;
    this.command({
      kind: "setDoctrine",
      colony: 0,
      doctrine: doctrine(
        kind === "red"
          ? c.redRate
          : kind === "blue"
            ? c.blueRate
            : c.evaporation,
        kind === "red" ? c.redBias : c.bias,
      ),
    });
  }
  private arrive() {
    const source = this.sim.foodSources.find(
      (s) => same(s, this.player) && s.remaining,
    );
    if (!this.held && source) {
      source.remaining--;
      this.held = "food";
      this.record("harvest");
    }
    if (same(this.player, this.nest) && this.held && this.held !== "wall") {
      if (this.held === "food") this.personal++;
      else this.setEffect(this.held);
      this.record("deliver " + this.held);
      this.held = null;
    }
    this.observe();
  }
  preview() {
    const p = this.target,
      { x, y } = p,
      { occupancy, foodSources } = this.sim;
    const loose =
      this.loose.find((s) => same(s, p)) ??
      (!this.held && this.loose.find((s) => same(s, this.player)));
    if (loose)
      return {
        label: this.held ? "Mushroom here" : "Take " + loose.item,
        action: this.held ? null : "take",
        p: loose,
      };
    if (!x || !y || x === this.c.width - 1 || y === this.c.height - 1)
      return { label: "Maze boundary", action: null, p };
    if (!occupancy.isOpen(x, y))
      return {
        label:
          this.held === "wall"
            ? "Wall already here"
            : this.held
              ? "Hands full"
              : "Dig",
        action: this.held ? null : "dig",
        p,
      };
    if (this.held !== "wall")
      return { label: "Face a wall to dig", action: null, p };
    if (same(p, this.nest) || foodSources.some((s) => same(s, p)))
      return { label: "Protected cell", action: null, p };
    if (
      this.colony.ants.some(
        (a) => (a.cx === x && a.cy === y) || (a.tx === x && a.ty === y),
      )
    )
      return { label: "Ant crossing", action: null, p };
    const blocked = {
      bounds: occupancy.bounds,
      isOpen: (a: number, b: number) =>
        (a !== x || b !== y) && occupancy.isOpen(a, b),
      setOpen: () => {},
    };
    if (
      pathDistances(blocked, this.nest.x, this.nest.y)[
        this.player.y * this.c.width + this.player.x
      ] < 0
    )
      return { label: "Only way home", action: null, p };
    return { label: "Build", action: "build", p };
  }
  act(drop = false) {
    if (this.done) return "";
    // A wall has no loose state. Both placement keys use the same safety checks.
    if (drop && this.held !== "wall") {
      if (!this.held) return "Hands empty";
      const p = this.target;
      if (
        !this.sim.occupancy.isOpen(p.x, p.y) ||
        same(p, this.nest) ||
        this.loose.some((s) => same(s, p)) ||
        this.sim.foodSources.some((s) => same(s, p) && s.remaining)
      )
        return "Face an empty path";
      if (this.held === "food") {
        if (
          this.sim.foodSources.slice(0, this.c.sources).some((s) => same(s, p))
        )
          return "Face an empty path";
        this.command({ kind: "setFood", ...p, amount: 1 });
      } else {
        if (this.sim.foodSources.some((s) => same(s, p)))
          return "Face an empty path";
        this.loose.push({ ...p, item: this.held });
      }
      this.record("drop " + this.held, p);
      this.held = null;
      this.observe();
      return "Dropped";
    }
    const { action, p, label } = this.preview();
    if (!action) return label;
    if (action === "take") {
      const index = this.loose.findIndex((s) => same(s, p));
      this.held = this.loose.splice(index, 1)[0].item;
      this.seen.delete(p);
      this.record("take " + this.held, p);
    } else {
      this.command({ kind: "setWall", x: p.x, y: p.y, open: action === "dig" });
      this.held = action === "dig" ? "wall" : null;
      this.record(action, p);
    }
    return label;
  }
  step(direction?: number) {
    if (this.done) return;
    if (direction !== undefined && DIRS4[direction]) {
      this.face = direction;
      const p = this.target;
      if (this.cooldown <= 0 && this.sim.occupancy.isOpen(p.x, p.y)) {
        const { x, y } = this.player;
        this.colony.field.add(
          this.held === "food" ? "food" : "home",
          x,
          y,
          this.c.deposit * (this.held === "food" ? 2 : 1),
        );
        this.player = p;
        this.cooldown += HZ;
        this.record("move");
        this.arrive();
      }
    }
    this.cooldown = Math.max(0, this.cooldown - this.c.speed);
    const score = this.colony.foodCollected;
    this.sim.step();
    this.baseline.step();
    if (this.effect && this.tick >= this.effect.end) {
      this.record("expire " + this.effect.kind, this.nest);
      this.setEffect(null);
    }
    if (this.colony.foodCollected !== score)
      this.record("workers +" + (this.colony.foodCollected - score), this.nest);
    this.sim.foodSources.forEach((s, i) => {
      if (i < this.c.sources && !s.remaining && !this.exhausted.has(i)) {
        this.exhausted.add(i);
        this.record("depleted", s);
      }
    });
    this.observe();
    if (this.tick % HZ === 0)
      this.scores.push([this.score, this.baseline.totalFoodCollected]);
  }
}

export const superAntMode = defineMode<Config, Game>({
  id: "super-ant",
  version: 2,
  parseConfig(input) {
    try {
      const c = input as Config;
      validate(c);
      const value = { ...defaults, seed: c.seed };
      for (const k of Object.keys(ranges) as (keyof typeof ranges)[])
        value[k] = c[k];
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  },
  create: (c) => new Game(c),
});
