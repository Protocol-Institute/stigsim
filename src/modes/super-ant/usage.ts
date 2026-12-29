import type { Game } from "./engine";

// One random ID per page load. Nothing is stored in cookies or local storage.
export function trackUsage() {
  const id = crypto.randomUUID?.();
  let round = 0;
  let queue = Promise.resolve();
  function report(event: string, extra: Record<string, number | boolean> = {}) {
    if (!id) return;
    const body = JSON.stringify({ id, event, round, ...extra });
    queue = queue
      .then(async () => {
        await fetch("/super-ant/event", {
          method: "POST",
          credentials: "omit",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(5000),
        });
      })
      .catch(() => {
        /* Telemetry must never interrupt a game. */
      });
  }
  report("open");
  let current: Game | undefined;
  return (game: Game, playing: boolean) => {
    if (game.done && current === game) {
      const used = (action: string) =>
        game.events.some((e) => e.action === action);
      report("finish", {
        score: game.score,
        baseline: game.baseline.totalFoodCollected,
        dug: used("dig"),
        built: used("build"),
        red: used("deliver red"),
        blue: used("deliver blue"),
      });
      current = undefined;
    } else if (playing) {
      if (current !== game) {
        current = game;
        round++;
        report("start");
      } else report("active");
    } else if (current === game) report("pause");
  };
}
