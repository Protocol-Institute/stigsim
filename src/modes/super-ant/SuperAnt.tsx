import { useEffect, useRef, useState } from "react";
import {
  Game,
  superAntMode,
  defaults,
  HZ,
  ranges,
  type Config,
} from "./engine";
import { renderer, item } from "./draw";
import "./style.css";
const keys = [
  "d",
  "a",
  "s",
  "w",
  "arrowright",
  "arrowleft",
  "arrowdown",
  "arrowup",
];
const clock = (s: number) =>
  Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
type Screen = "ready" | "play" | "pause" | "guide" | "settings" | "end";
export default function SuperAnt({ usage }: { usage?: (game: Game, playing: boolean) => void }) {
  const view = useRef({ mode: "ready" as Screen, wide: false });
  const icon = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [g, setGame] = useState(() => superAntMode.create(defaults));
  const [mode, setMode] = useState<Screen>("ready");
  useEffect(() => {
    if (!usage) return;
    usage(g, mode === "play");
    if (mode !== "play") return;
    const heartbeat = window.setInterval(() => usage(g, true), 20000);
    return () => window.clearInterval(heartbeat);
  }, [g, mode, usage]);
  const [wide, setWide] = useState(false);
  const [notice, setNotice] = useState("");
  const [, render] = useState(0);
  const previous = useRef<Screen>("ready");
  const held = useRef<string[]>([]);
  const tap = useRef<number | undefined>(undefined);
  function change(next: Screen) {
    held.current = [];
    tap.current = undefined;
    setWide(false);
    setNotice("");
    setMode(next);
  }
  function start(c: Config) {
    setGame(superAntMode.create(c));
    change("ready");
  }
  function menu(next: Screen) {
    previous.current = mode;
    change(next);
  }
  useEffect(() => {
    view.current = { mode, wide };
  }, [mode, wide]);
  useEffect(() => {
    document.title = "Super Ant · Stigsim";
    const draw = renderer(canvas.current!, g);
    let frame = 0,
      last = performance.now(),
      debt = 0,
      time = 0;
    function loop(now: number) {
      const { mode, wide } = view.current;
      const dt = Math.max(0, now - last);
      last = now;
      if (mode === "play" && !g.done) {
        time += dt / 1000;
        debt += dt;
        while (debt >= 1000 / HZ && !g.done) {
          const key = held.current.at(-1);
          const ready = g.cooldown === 0;
          g.step(tap.current ?? (key ? keys.indexOf(key) % 4 : undefined));
          if (ready) tap.current = undefined;
          debt -= 1000 / HZ;
          render((v) => v + 1);
        }
        if (g.done) change("end");
      }
      draw(time, wide || g.done, now / 1000, g.done && !wide);
      frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [g]);
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (mode === "settings" && k !== "escape") return;
      if (
        k === " " &&
        e.target instanceof HTMLButtonElement &&
        mode !== "play" &&
        mode !== "end"
      )
        return;
      if (
        !keys.includes(k) &&
        ![" ", "escape", "p", "h", "q", "e", "enter"].includes(k)
      )
        return;
      if (k === "enter" && e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (e.repeat) return;
      if (mode === "guide" || mode === "settings") {
        if (k === "escape" || k === "h") change(previous.current);
        return;
      }
      if (mode === "end") {
        if (k === " ") setWide(true);
        return;
      }
      if (k === "h") {
        menu("guide");
        return;
      }
      if (k === "escape" || k === "p") {
        change(mode === "pause" ? "play" : "pause");
        return;
      }
      if (mode === "pause") return;
      if (k === " ") {
        setWide(true);
        return;
      }
      if (keys.includes(k)) {
        const dir = keys.indexOf(k) % 4;
        g.face = dir;
        if (e.shiftKey) {
          held.current = [];
          tap.current = undefined;
        }
        if (!e.shiftKey) {
          setMode("play");
          setNotice("");
          held.current.push(k);
          tap.current = dir;
        }
        render((v) => v + 1);
      }
      if (k === "enter") setMode("play");
      if (k === "e" || k === "q") {
        if (wide) return;
        setMode("play");
        const result = g.act(k === "q");
        setNotice(
          result === "Build"
            ? "Wall placed"
            : result === "Dig"
              ? "Wall picked up"
              : result,
        );
        render((v) => v + 1);
      }
    }
    function up(e: KeyboardEvent) {
      held.current = held.current.filter((k) => k !== e.key.toLowerCase());
      if (e.key === " ") setWide(false);
    }
    function blur() {
      if (mode === "play") change("pause");
      else setWide(false);
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [mode, g, wide]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => setNotice(""), 1150);
      return () => clearTimeout(id);
    }
  }, [notice, g]);
  const rate = g.score - g.scores[Math.max(0, g.scores.length - 16)][0];
  const effect = g.effect;
  const preview = g.preview();
  const cargo = g.held;
  useEffect(() => {
    const c = icon.current?.getContext("2d");
    if (!c || !cargo) return;
    c.setTransform(72, 0, 0, 72, 32, 33);
    c.clearRect(-0.5, -0.5, 1, 1);
    item(c, cargo, 0, 0);
  }, [cargo]);
  return (
    <main className="sa">
      <canvas
        ref={canvas}
        aria-label="Super Ant maze. Move with arrows. H opens the field guide."
      />
      <header>
        <strong>
          <svg viewBox="0 0 40 44" width="34" fill="currentColor">
            <g
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
            >
              <path d="M17 8 11 2M23 8 29 2M20 18 8 13 5 7M20 18 32 13 35 7M20 21 6 21 2 26M20 21 34 21 38 26M20 24 10 30 8 39M20 24 30 30 32 39" />
            </g>
            <circle cx="20" cy="11" r="6" />
            <circle cx="20" cy="21" r="5" />
            <ellipse cx="20" cy="34" rx="7" ry="9" />
          </svg>
          Super Ant
        </strong>
        <div className="metrics">
          <div>
            <small>Colony food</small>
            <b className="gold">{g.score}</b> <em>+{rate} / 15s</em>
          </div>
          <div>
            <small>Time left</small>
            <b>{clock(Math.ceil(g.c.seconds - g.tick / HZ))}</b>
          </div>
          <div>
            <small>Carrying</small>
            <b className={g.held ?? ""}>
              {cargo && (
                <canvas
                  className="cargo"
                  ref={icon}
                  width="64"
                  height="64"
                  aria-hidden="true"
                />
              )}
              {g.held === "red" || g.held === "blue"
                ? g.held + " cap"
                : (g.held ?? "Empty")}
            </b>
          </div>
        </div>
        <nav inert={mode !== "ready" && mode !== "play"}>
          <button onClick={() => menu("guide")}>
            Guide <kbd>H</kbd>
          </button>
          <button aria-label="Pause" onClick={() => change("pause")}>
            Ⅱ
          </button>
        </nav>
      </header>
      {effect && (
        <aside className={effect.kind}>
          {effect.kind === "red" ? "Forget" : "Remember"} ·{" "}
          {Math.ceil((effect.end - g.tick) / HZ)}s
        </aside>
      )}
      {mode === "ready" && !wide && (
        <section className="welcome">
          <small>
            {g.c.workers} workers · {g.c.seed}
          </small>
          <h2>Feed the colony</h2>
          <p>
            Move the gold ant with WASD or arrows. Bring food home or reshape
            the paths workers follow.
          </p>
          <button className="primary" onClick={() => change("play")}>
            Start foraging
          </button>{" "}
          <button onClick={() => menu("settings")}>Experiment</button>
        </section>
      )}
      {(mode === "play" || mode === "ready") && (
        <>
          <div className="context">
            {wide
              ? "Colony view"
              : notice ||
                (preview.action ? (
                  <>
                    <kbd>{cargo === "wall" ? "E / Q" : "E"}</kbd>{" "}
                    {cargo === "wall" ? "Place wall" : preview.label}
                  </>
                ) : cargo === "wall" ? (
                  preview.label
                ) : g.held ? (
                  "Carrying " + g.held
                ) : (
                  "Ant view"
                ))}
          </div>
          <footer>
            <span>
              <kbd>WASD</kbd> Move
            </span>
            <span>
              <kbd>Shift</kbd> + direction to aim
            </span>
            <span>
              <kbd>E</kbd> Dig / build / take
            </span>
            <span>
              <kbd>Q</kbd> {cargo === "wall" ? "Place wall" : "Drop"}
            </span>
            <span>
              <kbd>Space</kbd> Hold for colony
            </span>
          </footer>
        </>
      )}
      {mode !== "ready" && mode !== "play" && !(mode === "end" && wide) && (
        <div className={"veil " + mode}>
          <article role="dialog" aria-modal="true">
            {mode === "guide" && (
              <>
                <small>Field guide</small>
                <h2>One ant among many</h2>
                <p>
                  Move with arrows or WASD. The ring follows you. Hold Space to
                  see the colony. Time keeps running. Workers and scouts reveal
                  food. Only you spot mushrooms. Press P or Esc to pause.
                </p>
                <p>
                  <b className="blue">Cyan trails</b> lead home.{" "}
                  <b className="gold">Amber trails</b> mark food runs. Stronger
                  trails shine brighter. A cross marks an empty source.
                </p>
                <p>
                  Walk onto food with empty hands and return to the gold ring to
                  score. Each worker delivery counts just as much.
                </p>
                <p>
                  Hold Shift and tap a direction to aim. E lifts a mossy wall or
                  takes a mushroom. Press E or Q to place a solid wall on a
                  green cell. Red means blocked. Q drops food or mushrooms
                  ahead.
                </p>
                <p>
                  Bring a <b className="red">red mushroom</b> home to fade
                  trails faster or a <b className="blue">blue mushroom</b> to
                  preserve them. Each replaces the previous effect.
                </p>
                <button
                  className="primary"
                  onClick={() => change(previous.current)}
                >
                  Back <kbd>Esc</kbd>
                </button>
              </>
            )}
            {mode === "pause" && (
              <>
                <small>
                  {g.c.seed} · {clock(Math.ceil(g.c.seconds - g.tick / HZ))}{" "}
                  left
                </small>
                <h2>Paused</h2>
                <button className="primary" onClick={() => change("play")}>
                  Resume
                </button>{" "}
                <button onClick={() => menu("guide")}>Field guide</button>{" "}
                <button onClick={() => menu("settings")}>Experiment</button>
              </>
            )}
            {mode === "settings" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const values = new FormData(e.currentTarget);
                  const c = {
                    ...defaults,
                    seed: String(values.get("seed")).trim(),
                  };
                  for (const key of Object.keys(
                    ranges,
                  ) as (keyof typeof ranges)[])
                    c[key] = Number(values.get(key));
                  start(c);
                }}
              >
                <small>Experimental settings</small>
                <h2>Set up a round</h2>
                <div className="fields">
                  <label>
                    Maze seed
                    <input
                      required
                      pattern=".*\S.*"
                      maxLength={100}
                      name="seed"
                      defaultValue={g.c.seed}
                    />
                  </label>
                  {(Object.keys(ranges) as (keyof typeof ranges)[]).map((k) => (
                    <label key={k}>
                      {k === "placement"
                        ? "Cap placement seed"
                        : k.replace(/[A-Z]/g, (a) => " " + a.toLowerCase())}
                      <input
                        type="number"
                        required
                        min={ranges[k][0]}
                        max={ranges[k][1]}
                        step={ranges[k][2]}
                        defaultValue={g.c[k]}
                        name={k}
                      />
                    </label>
                  ))}
                </div>
                <p>
                  Rates are fractions lost per tick. Speed is cells per second.
                  Quantity is the average per source. Starting over discards
                  this round.
                </p>
                <button className="primary">Start over</button>{" "}
                <button type="button" onClick={() => change(previous.current)}>
                  Cancel
                </button>
              </form>
            )}
            {mode === "end" && <Results g={g} start={start} />}
          </article>
        </div>
      )}
    </main>
  );
}
function Results({ g, start }: { g: Game; start: (c: Config) => void }) {
  const baseline = g.baseline.totalFoodCollected,
    diff = g.score - baseline;
  const count = (name: string) =>
    g.events.filter((e) => e.action === name).length;
  const max = Math.max(1, g.score, baseline);
  return (
    <>
      <small>{g.c.seed} · Round complete · Hold Space for map</small>
      <h2>{g.score} food delivered</h2>
      <p>
        {g.personal} by you · {g.colony.foodCollected} by workers · {g.depleted}
        /{g.c.sources} sources depleted
      </p>
      <b>
        Unattended {baseline}　{" "}
        <span className="gold">
          Difference {diff > 0 ? "+" : ""}
          {diff}
        </span>
      </b>
      <svg
        viewBox="0 0 440 120"
        width="100%"
        role="img"
        aria-label="Cumulative food delivered over the round"
      >
        {g.events
          .filter(
            (e) =>
              [
                "dig",
                "build",
                "deliver red",
                "deliver blue",
                "deliver food",
              ].includes(e.action) || e.action.startsWith("drop "),
          )
          .map((e, i) => (
            <path
              key={i}
              d={"M" + (e.tick / g.tick) * 440 + " 0v116"}
              stroke={
                e.action === "deliver red"
                  ? "#ff7873"
                  : e.action === "deliver blue"
                    ? "#69caff"
                    : "#ffffff44"
              }
            >
              <title>
                {clock(Math.floor(e.tick / HZ))} {e.action}
              </title>
            </path>
          ))}
        {[1, 0].map((i) => (
          <polyline
            key={i}
            points={g.scores
              .map(
                (a, j) =>
                  (j * 440) / g.c.seconds + "," + (116 - (110 * a[i]) / max),
              )
              .join(" ")}
            stroke={i ? "#afc6c1" : "#ffcb54"}
            strokeWidth="2"
            strokeDasharray={i ? "5 4" : undefined}
            fill="none"
          />
        ))}
      </svg>
      <small>
        <span className="gold">Your colony</span>　 ┄ Unattended　 ·　{" "}
        {clock(g.c.seconds)}
      </small>
      <p>
        {count("dig")} dug · {count("build")} built ·{" "}
        <span className="red">{count("deliver red")} forget</span> ·{" "}
        <span className="blue">{count("deliver blue")} remember</span>
        <br />
        Marks show edits, drops and your deliveries.
      </p>
      <p>
        Same seed and workers. Paths can diverge after any change, so the gap
        can’t isolate a single action.
      </p>
      <button className="primary" onClick={() => start(g.c)}>
        Same maze
      </button>{" "}
      <button
        onClick={() => start({ ...g.c, seed: crypto.randomUUID().slice(0, 8) })}
      >
        New maze
      </button>{" "}
      <button
        onClick={() => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(
            new Blob(
              [
                JSON.stringify({
                  mode: superAntMode.id,
                  version: superAntMode.version,
                  config: g.c,
                  hz: HZ,
                  events: g.events,
                  scores: g.scores,
                }),
              ],
              { type: "application/json" },
            ),
          );
          link.download = "super-ant.json";
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }}
      >
        Save log
      </button>
    </>
  );
}
