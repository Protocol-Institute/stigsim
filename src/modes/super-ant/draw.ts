import { makeRng, CELL } from "@stigsim/sim-core";
import { Game, type Item } from "./engine";
type C = CanvasRenderingContext2D;
const tau = Math.PI * 2;
function oval(
  c: C,
  x: number,
  y: number,
  a: number,
  b: number,
  color: string,
  angle = 0,
) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, a, b, angle, 0, tau);
  c.fill();
}
function line(c: C, color: string, width: number, ...p: number[]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.stroke();
}
function light(c: C, x: number, y: number, r: number, color: string) {
  const gradient = c.createRadialGradient(x, y, 0, x, y, r);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = gradient;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function terrain(g: Game) {
  const canvas = document.createElement("canvas");
  const { width: w, height: h } = g.c;
  const size = 64;
  canvas.width = w * size;
  canvas.height = h * size;
  const c = canvas.getContext("2d")!;
  c.scale(size, size);
  c.lineCap = "round";
  c.fillStyle = "#65402c";
  c.fillRect(0, 0, w, h);
  const r = makeRng(g.c.seed + "-forest");
  for (let i = 0; i < w * h * 2; i++)
    light(
      c,
      r() * w,
      r() * h,
      0.4 + r(),
      r() < 0.5 ? "#27152443" : "#ec985739",
    );
  for (let i = 0; i < w * h * 50; i++) {
    const x = r() * w,
      y = r() * h,
      s = 0.007 + r() ** 4 * 0.055;
    oval(c, x, y, s, s * 0.62, r() < 0.55 ? "#31191459" : "#ffca874f", r() * 3);
  }
  const walls: { x: number; y: number }[] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      if (!g.sim.occupancy.isOpen(i, j)) walls.push({ x: i + 0.5, y: j + 0.5 });
  for (const { x, y } of walls) light(c, x, y + 0.16, 1.07, "#140d0dff");
  for (const { x, y } of walls) {
    c.fillStyle = "#30241c";
    c.beginPath();
    c.roundRect(x - 0.51, y - 0.45, 1.02, 1.06, 0.23);
    c.fill();
  }
  for (const { x, y } of walls) {
    moss(c, x, y, g.c.seed + "-wall-" + x + "-" + y);
  }
  const { x, y } = g.nest;
  c.translate(x + 0.5, y + 0.5);
  light(c, 0, 0, 1.45, "#ffba53c0");
  for (let i = 0; i < 105; i++) {
    const a = i * 2.4,
      s = 0.42 + r() * 0.45;
    oval(
      c,
      Math.cos(a) * s,
      Math.sin(a) * s,
      0.165,
      0.068,
      ["#713f21", "#b4753f", "#d69248", "#96542a"][i % 4],
      a + 1.35,
    );
  }
  oval(c, 0, 0, 0.56, 0.5, "#efb65b");
  oval(c, 0, 0.015, 0.51, 0.459, "#281512");
  oval(c, 0, 0.06, 0.42, 0.38, "#100e0a");
  return canvas;
}
function moss(c: C, x: number, y: number, seed: string, sprout = false) {
  const r = makeRng(seed);
  for (let i = 0; i < 24; i++) {
    const a = x + r() * 0.88 - 0.44,
      b = y + r() * 0.88 - 0.44,
      s = 0.1 + r() * 0.13;
    oval(c, a, b, s, s * 0.87, "#171f17");
    oval(
      c,
      a,
      b - 0.055,
      s * 0.96,
      s * 0.84,
      ["#35442a", "#52562b", "#49562a", "#334729", "#3c4c2f"][i % 5],
    );
    oval(c, a - 0.035, b - 0.115, s * 0.68, s * 0.37, "#9cab4b42", -0.34);
  }
  for (let i = 0; i < 100; i++) {
    const a = x + r() - 0.5,
      b = y + r() - 0.5,
      s = 0.012 + 0.05 * r();
    oval(
      c,
      a,
      b,
      s,
      s * 0.57,
      ["#c6cf5877", "#152f2099", "#72913899", "#f4db7666"][i % 4],
      3 * r(),
    );
  }
  if (r() < 0.42 || sprout) {
    c.save();
    c.translate(x, y);
    c.rotate(r() * tau);
    for (let i = 0; i < 8; i++) {
      c.rotate(0.785);
      const s = 0.18 + r() * 0.23;
      oval(c, s * 0.57, 0.02, s * 0.58, 0.085, "#0c2519b0");
      oval(c, s * 0.57, 0, s * 0.58, 0.075, i % 2 ? "#82a740" : "#527f35");
      line(c, "#bcd96699", 0.011, 0, 0, s, 0);
    }
    c.restore();
  } else if (r() < 0.27) {
    for (let i = 0; i < 3; i++) {
      const a = x + r() * 0.5 - 0.25,
        b = y + r() * 0.5 - 0.25,
        s = 0.07 + 0.12 * r();
      oval(c, a, b + 0.04, s, s * 0.8, "#18221d");
      oval(c, a, b, s, s * 0.78, "#777361");
      oval(c, a - 0.02, b - 0.04, s * 0.77, s * 0.52, "#aba585");
    }
  }
}
export function item(c: C, k: Item, x: number, y: number, scale = 1) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  oval(c, 0, 0.23, 0.31, 0.11, "#180d0c88");
  if (k === "wall") {
    c.scale(0.56, 0.56);
    c.fillStyle = "#352719";
    c.beginPath();
    c.roundRect(-0.53, -0.49, 1.06, 1.1, 0.2);
    c.fill();
    moss(c, 0, 0, "carried moss", true);
  } else if (k === "food") {
    oval(c, 0, 0, 0.27, 0.24, "#ae4f05");
    oval(c, -0.025, -0.05, 0.24, 0.19, "#ffbd16");
    oval(c, -0.095, -0.1, 0.09, 0.054, "#fff8ac", -0.6);
  } else {
    light(c, 0, 0, 0.8, k === "red" ? "#ff3e4088" : "#409affaa");
    oval(c, 0, 0.085, 0.13, 0.22, "#ffeab5");
    oval(c, 0, -0.05, 0.35, 0.16, "#ffe3b7");
    c.fillStyle = k === "red" ? "#ff493e" : "#419dff";
    c.beginPath();
    c.arc(0, -0.07, 0.36, Math.PI, tau);
    c.bezierCurveTo(0.32, 0.055, -0.32, 0.055, -0.36, -0.07);
    c.fill();
    for (const [a, b, s] of [
      [-0.17, -0.21, 0.072],
      [0.06, -0.32, 0.057],
      [0.175, -0.14, 0.051],
    ])
      oval(c, a, b, s, s, "#fffce0");
  }
  c.restore();
}
function ant(
  c: C,
  x: number,
  y: number,
  a: number,
  t: number,
  hero: boolean,
  held: Item | null,
  scale: number,
) {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.scale(scale, scale);
  const ink = hero ? "#411e11" : "#150e13";
  oval(c, 0, 0.02, 0.34, 0.17, "#17080660");
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      const swing = Math.sin(t * 23 + i * Math.PI) * 0.056 * side;
      line(
        c,
        ink,
        0.028,
        i * 0.07,
        0,
        i * 0.14 + swing,
        0.142 * side,
        i * 0.22 + swing,
        0.247 * side,
      );
    }
    line(
      c,
      ink,
      0.021,
      0.19,
      0.06 * side,
      0.32,
      0.119 * side,
      0.38,
      0.2 * side,
    );
  }
  for (const [u, v] of [
    [-0.19, 0.145],
    [0, 0.093],
    [0.17, 0.123],
  ]) {
    oval(c, u, 0, v * 1.13, v, ink);
    oval(c, u, -0.012, v * 0.94, v * 0.81, hero ? "#ffc338" : "#3c2220");
    oval(
      c,
      u - 0.02,
      -v * 0.45,
      v * 0.49,
      v * 0.19,
      hero ? "#fff8bd" : "#ab6650",
    );
  }
  for (const side of [-1, 1])
    oval(c, 0.21, 0.075 * side, 0.025, 0.025, hero ? "#201008" : "#e0b898");
  if (held && !hero) item(c, held, -0.19, 0, 0.6);
  if (held && hero) {
    // Carry the load above the mandibles. Keep it upright on every turn.
    line(
      c,
      ink,
      0.04,
      0.24,
      -0.09,
      0.44,
      -0.15,
      0.49,
      0,
      0.44,
      0.15,
      0.24,
      0.09,
    );
    c.translate(0.48, 0.018 * Math.sin(t * 14));
    c.rotate(-a);
    oval(c, 0, 0, 0.355, 0.355, "#241b12");
    oval(c, 0, 0, 0.323, 0.323, "#fff5bd");
    oval(c, 0, 0, 0.285, 0.285, "#342416");
    item(c, held, 0, 0, held === "food" ? 1 : 0.8);
  }
  c.restore();
}
export function renderer(canvas: HTMLCanvasElement, g: Game) {
  const ctx = canvas.getContext("2d")!,
    { width: w, height: h, radius } = g.c;
  let map = terrain(g),
    version = g.sim.gridVersion,
    zoom = 0,
    px = g.player.x + 0.5,
    py = g.player.y + 0.5;
  let last = 0;
  const ants = g.colony.ants.map((a) => ({
    x: a.x / CELL,
    y: a.y / CELL,
    a: 0,
  }));
  return (t: number, wide: boolean, now: number, finished: boolean) => {
    const dt = Math.min(0.1, now - last);
    last = now;
    const W = canvas.clientWidth,
      H = canvas.clientHeight,
      d = Math.min(2, devicePixelRatio);
    if (
      canvas.width !== Math.round(W * d) ||
      canvas.height !== Math.round(H * d)
    ) {
      canvas.width = Math.round(W * d);
      canvas.height = Math.round(H * d);
    }
    if (version !== g.sim.gridVersion) {
      map = terrain(g);
      version = g.sim.gridVersion;
    }
    zoom += ((wide ? 1 : 0) - zoom) * (1 - Math.exp(-10 * dt));
    const follow = 1 - Math.exp(-22 * dt);
    px += (g.player.x + 0.5 - px) * follow;
    py += (g.player.y + 0.5 - py) * follow;
    const space = finished && W > 960 ? W - 540 : W;
    const local = Math.min(W, H) / (radius * 1.95),
      far = Math.min((space - 36) / w, (H - 150) / h);
    const s = local * (1 - zoom) + Math.max(3, far) * zoom;
    const x = px * (1 - zoom) + (w / 2) * zoom,
      y = py * (1 - zoom) + (h / 2) * zoom;
    const c = ctx;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.fillStyle = "#101911";
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(space / 2, H / 2);
    c.scale(s, s);
    c.translate(-x, -y);
    c.lineCap = "round";
    c.drawImage(map, 0, 0, w, h);
    const field = g.colony.field;
    c.globalCompositeOperation = "screen";
    for (
      let j = Math.max(0, Math.floor(y - H / s / 2) - 1);
      j < Math.min(h, y + H / s / 2 + 1);
      j++
    )
      for (
        let i = Math.max(0, Math.floor(x - W / s / 2) - 1);
        i < Math.min(w, x + W / s / 2 + 1);
        i++
      ) {
        if (!g.sim.occupancy.isOpen(i, j)) continue;
        for (const channel of ["home", "food"] as const) {
          const f = field.get(channel, i, j);
          if (f < 2) continue;
          const home = channel === "home",
            color = home ? "#38cfff" : "#ff9c15",
            offset = home ? -0.109 : 0.109;
          c.globalAlpha = Math.min(0.94, Math.sqrt(f / 1900));
          const a = i + 0.5 + offset,
            b = j + 0.5 + offset;
          light(c, a, b, 0.67, color + "69");
          for (const [dx, dy] of [
            [1, 0],
            [0, 1],
          ]) {
            if (
              !g.sim.occupancy.isOpen(i + dx, j + dy) ||
              field.get(channel, i + dx, j + dy) < 2
            )
              continue;
            const bend = 0.085 * Math.sin(i * 73 + j * 54);
            const midX = a + dx * 0.5 + dy * bend,
              midY = b + dy * 0.5 + dx * bend;
            c.beginPath();
            c.moveTo(a, b);
            c.quadraticCurveTo(midX, midY, a + dx, b + dy);
            c.lineWidth = 0.14;
            c.strokeStyle = color + "58";
            c.stroke();
            c.lineWidth = 0.04;
            c.strokeStyle = color;
            c.stroke();
            for (let m = 0; m < 5; m++) {
              const z = (m + 0.5) / 5,
                l = 0.085 * Math.sin(i * 66 + j * 32 + m * 75 + t);
              oval(
                c,
                a + dx * z + dy * l,
                b + dy * z + dx * l,
                0.017,
                0.017,
                color,
              );
            }
          }
          for (let n = 0; n < 4; n++)
            oval(
              c,
              a + 0.17 * Math.sin(t + n * 17 + i),
              b + 0.15 * Math.cos(t + n * 23 + j),
              0.031,
              0.031,
              color,
            );
        }
      }
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    g.sim.foodSources.forEach((p, i) => {
      if (!g.known.has(i)) return;
      const a = p.x + 0.5,
        b = p.y + 0.5;
      if (!p.remaining) {
        line(c, "#dcc6a0", 0.07, a - 0.2, b - 0.2, a + 0.2, b + 0.2);
        line(c, "#dcc6a0", 0.07, a + 0.2, b - 0.2, a - 0.2, b + 0.2);
        return;
      }
      light(c, a, b, 0.88, "#ffb612aa");
      for (
        let n = i >= g.c.sources ? 0 : Math.ceil((p.remaining / p.total) * 10);
        n >= 0;
        n--
      )
        item(
          c,
          "food",
          a + 0.116 * Math.sqrt(n) * Math.cos(n * 2.4),
          b + 0.116 * Math.sqrt(n) * Math.sin(n * 2.4),
          0.62,
        );
      if (zoom < 0.5 && i < g.c.sources) {
        c.font = "bold .18px system-ui";
        c.textAlign = "center";
        c.fillStyle = "#fff5bf";
        c.fillText(String(p.remaining), a, b - 0.53);
      }
    });
    for (const p of g.loose)
      if (g.seen.has(p)) item(c, p.item, p.x + 0.5, p.y + 0.5, 1.12);
    g.colony.ants.forEach((a, i) => {
      const v = ants[i],
        dx = a.x / CELL - v.x,
        dy = a.y / CELL - v.y;
      if (Math.abs(dx) + Math.abs(dy) > 0.06) v.a = Math.atan2(dy, dx);
      v.x += dx * follow;
      v.y += dy * follow;
      ant(
        c,
        v.x + 0.115 * Math.sin(i * 34),
        v.y + 0.115 * Math.cos(i * 12),
        v.a,
        t + i,
        false,
        a.hasFood ? "food" : null,
        0.83,
      );
    });
    const nx = g.nest.x + 0.5,
      ny = g.nest.y + 0.5;
    c.strokeStyle = "#ffd77c";
    c.lineWidth = 0.046;
    c.beginPath();
    c.arc(nx, ny, 0.74, 0, tau);
    c.stroke();
    if (zoom < 0.4) {
      const { p, action } = g.preview();
      const placing = g.held === "wall";
      c.strokeStyle = placing
        ? action
          ? "#bfff86"
          : "#ff8470"
        : action
          ? "#ffed98"
          : "#fff6cf75";
      c.lineWidth = 0.032;
      if (!placing) c.setLineDash([0.1, 0.07]);
      c.beginPath();
      c.roundRect(p.x + 0.06, p.y + 0.06, 0.88, 0.88, 0.14);
      if (placing) {
        c.fillStyle = action ? "#adf96333" : "#ff54452d";
        c.fill();
      }
      c.stroke();
      c.setLineDash([]);
    }
    light(c, px, py, 1, "#ffe57a88");
    c.strokeStyle = "#fff3b2";
    c.lineWidth = 0.04 + zoom * 0.06;
    c.beginPath();
    c.arc(px, py, 0.52 + zoom * 0.28, 0, tau);
    c.stroke();
    ant(
      c,
      px,
      py,
      [0, Math.PI, Math.PI / 2, -Math.PI / 2][g.face],
      g.cooldown ? t : 0,
      true,
      g.held,
      1.26 + zoom * 0.45,
    );
    c.restore();
    const r = local * (radius + 0.55);
    const shade = c.createRadialGradient(
      W / 2,
      H / 2,
      0.42 * r,
      W / 2,
      H / 2,
      r,
    );
    shade.addColorStop(0, "#0b140d00");
    shade.addColorStop(0.72, "#0b140d78");
    shade.addColorStop(1, "#0b140d");
    c.globalAlpha = 1 - zoom;
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);
    c.globalAlpha = 1;
    if (g.effect) {
      const grad = c.createRadialGradient(
        W / 2,
        H / 2,
        H * 0.31,
        W / 2,
        H / 2,
        Math.hypot(W, H) / 2,
      );
      grad.addColorStop(0, "transparent");
      grad.addColorStop(1, g.effect.kind === "red" ? "#ff3e394f" : "#2b8aff60");
      c.fillStyle = grad;
      c.fillRect(0, 0, W, H);
    }
  };
}
