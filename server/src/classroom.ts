// Temporary, in-memory classroom rooms. The server owns every simulation.
import type { IncomingMessage, Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { Simulation, DEFAULT_PARAMS, DEFAULT_DOCTRINE, cloneDoctrine, makeRoleTable, makeSeeds, DenseField, CELL, ARRIVE_THRESH, type Ant } from '@stigsim/sim-core';
import { registerWebSocketRoute } from './upgrade-router';
import { isAllowedWebSocketOrigin } from './security';
import { ClassroomSurvival, MAX_ENERGY, SURVIVAL_TICKS } from './classroom-survival';

type Room = { pheromonesEnabled: boolean; sim: Simulation; queen: WebSocket; players: Map<WebSocket, Ant | null>; survival: ClassroomSurvival; rebirths: Map<WebSocket, number>; controlled: Map<WebSocket, Set<string>>; laid: Map<Ant, 'home' | 'food'>; deliveries: Map<WebSocket, number>; sockets: Set<WebSocket> };
const rooms = new Map<string, Room>();
export function attachClassroom(server: Server, origins: string[], requireOrigin: boolean, authorize?: (request: IncomingMessage) => boolean) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  registerWebSocketRoute(server, '/api/classroom/ws', (req, socket, head) => {
    if (!isAllowedWebSocketOrigin(req.headers.origin, origins, requireOrigin) || (authorize && !authorize(req))) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });
  const timer = setInterval(() => {
    for (const room of rooms.values()) {
      const carrying = new Map([...room.players].map(([socket, ant]) => [socket, ant?.hasFood ?? false]));
      if (room.survival.status === 'running') {
        const colony = room.sim.colonies[0];
        for (const ant of colony.ants) {
          const dx = (ant.tx + .5) * CELL - ant.x, dy = (ant.ty + .5) * CELL - ant.y;
          if (Math.hypot(dx, dy) <= ARRIVE_THRESH || ant.tank <= 0 || (room.survival.energy.get(ant) ?? 0) <= .35 || (ant.state === 'returning' && !ant.hasFood)) continue;
          const row = room.sim.doctrineFor(ant, colony)[ant.role].lay[ant.state];
          if (row.home.own > 0) room.laid.set(ant, 'home');
          else if (row.food.own > 0) room.laid.set(ant, 'food');
        }
      }
      const dead = room.survival.step();
      const nest = room.sim.colonies[0];
      for (const [socket, ant] of room.players) {
        if (ant && !dead.has(ant) && wasDelivered(carrying.get(socket) === true, ant, nest)) room.deliveries.set(socket, (room.deliveries.get(socket) ?? 0) + 1);
        if (ant && dead.has(ant)) { room.players.set(socket, null); room.rebirths.set(socket, (room.rebirths.get(socket) ?? 0) + 1); }
      }
      for (const [socket, ant] of room.players) if (!ant && room.survival.status === 'running') {
        let replacement = room.survival.rebirth();
        if (!replacement) {
          const assigned = new Set(room.players.values());
          replacement = room.sim.allAnts.find(candidate => !assigned.has(candidate)) ?? null;
          if (replacement) { replacement.cx = nest.nestX; replacement.cy = nest.nestY; replacement.tx = nest.nestX; replacement.ty = nest.nestY; replacement.prevCx = nest.nestX; replacement.prevCy = nest.nestY; replacement.x = (nest.nestX + .5) * CELL; replacement.y = (nest.nestY + .5) * CELL; replacement.hasFood = false; replacement.state = 'searching'; replacement.manual = true; }
        }
        if (replacement) { room.players.set(socket, replacement); room.controlled.get(socket)?.add(room.survival.antRecords.get(replacement)!.name); }
      }
      if (room.survival.status === 'running' && room.survival.elapsedTicks % 3 !== 0) continue;
      const { sim } = room, colony = sim.colonies[0];
      const field = colony.field as DenseField;
      const grid = Array.from({ length: sim.bounds.cols * sim.bounds.rows }, (_, i) => sim.occupancy.isOpen(i % sim.bounds.cols, Math.floor(i / sim.bounds.cols)) ? 1 : 0);
      const snapshot = { type: 'state', cols: sim.bounds.cols, rows: sim.bounds.rows, grid, home: Array.from(field.layer('home'), n => Math.round(n)), foodTrail: Array.from(field.layer('food'), n => Math.round(n)), ants: sim.allAnts.map(a => ({ x: a.x / CELL, y: a.y / CELL, name: room.survival.antRecords.get(a)?.name ?? 'Ant', food: a.hasFood, laying: room.laid.get(a) ?? null, tank: a.tank, dx: a.tx !== a.cx || a.ty !== a.cy ? a.tx - a.cx : a.cx - a.prevCx, dy: a.tx !== a.cx || a.ty !== a.cy ? a.ty - a.cy : a.cy - a.prevCy })), food: sim.foodSources, nest: [colony.nestX, colony.nestY], collected: colony.foodCollected, evaporation: colony.doctrine.evapRate, pheromonesEnabled: room.pheromonesEnabled, players: room.players.size, survival: { status: room.survival.status, secondsLeft: Math.max(0, Math.ceil((SURVIVAL_TICKS - room.survival.elapsedTicks) / 20)), reserve: Math.floor(room.survival.reserve), population: colony.ants.length, deaths: room.survival.deaths }, leaderboard: room.survival.status === 'won' || room.survival.status === 'lost' ? room.survival.leaderboard() : [] };
      for (const ws of room.sockets) if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 256000) ws.send(JSON.stringify({ ...snapshot, personalDeliveries: room.deliveries.get(ws) ?? 0, antIndex: room.players.get(ws) ? sim.allAnts.indexOf(room.players.get(ws)!) : null, energy: room.players.get(ws) ? Math.max(0, Math.round((room.survival.energy.get(room.players.get(ws)!) ?? 0) / MAX_ENERGY * 100)) : 0, rebirths: room.rebirths.get(ws) ?? 0, controlledNames: [...(room.controlled.get(ws) ?? [])] }));
      room.laid.clear();
    }
  }, 50);
  wss.on('connection', (ws, req) => {
    if (!isAllowedWebSocketOrigin(req.headers.origin, origins, requireOrigin)) { ws.close(1008, 'Origin not allowed'); return; }
    let room: Room | undefined, code = '', count = 0;
    const limiter = setInterval(() => { count = 0; }, 1000);
    const send = (obj: object) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); };
    ws.on('message', raw => {
      if (++count > 30) { ws.close(1008, 'Too many messages'); return; }
      let msg: any; try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (!room && msg.type === 'create') {
        if (rooms.size >= 20) { send({ type: 'error', message: 'Server has too many rooms.' }); return; }
        do { code = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
        const sim = new Simulation({ seeds: makeSeeds('classroom-maze'), numAnts: 40, params: DEFAULT_PARAMS, loopRate: 0.1, numColonies: 1, numFoodSources: 3, foodPerSource: 500 });
        setPheromones(sim, false);
        room = { pheromonesEnabled: false, sim, queen: ws, players: new Map(), survival: new ClassroomSurvival(sim), rebirths: new Map(), controlled: new Map(), laid: new Map(), deliveries: new Map(), sockets: new Set([ws]) }; rooms.set(code, room);
        send({ type: 'joined', role: 'queen', code });
      } else if (!room && msg.type === 'join' && typeof msg.code === 'string') {
        code = msg.code.toUpperCase(); room = rooms.get(code);
        if (!room) { send({ type: 'error', message: 'Room not found.' }); return; }
        const used = new Set(room.players.values()); const index = room.sim.allAnts.findIndex(ant => !used.has(ant));
        if (room.survival.status === 'won' || room.survival.status === 'lost' || index < 0) { room = undefined; send({ type: 'error', message: 'Room is full.' }); return; }
        room.players.set(ws, room.sim.allAnts[index]); room.rebirths.set(ws, 0); room.controlled.set(ws, new Set([room.survival.antRecords.get(room.sim.allAnts[index])!.name])); room.deliveries.set(ws, 0); room.sockets.add(ws); room.sim.allAnts[index].manual = true;
        send({ type: 'joined', role: 'ant', code, index });
      } else if (room && ws === room.queen && msg.type === 'start') {
        room.survival.start();
      } else if (room && ws === room.queen && msg.type === 'pheromones' && typeof msg.enabled === 'boolean' && room.survival.status !== 'won' && room.survival.status !== 'lost') {
        if (room.pheromonesEnabled !== msg.enabled) { setPheromones(room.sim, msg.enabled); room.pheromonesEnabled = msg.enabled; room.laid.clear(); }
      } else if (room && ws === room.queen && msg.type === 'evaporation' && room.pheromonesEnabled && typeof msg.value === 'number' && Number.isFinite(msg.value) && msg.value >= 0.0001 && msg.value <= 0.08) {
        room.sim.setColonyDoctrine(0, { ...room.sim.colonies[0].doctrine, evapRate: msg.value });
      } else if (room && room.survival.status === 'running' && room.players.get(ws) && msg.type === 'move' && Number.isInteger(msg.dx) && Number.isInteger(msg.dy) && Math.abs(msg.dx) + Math.abs(msg.dy) === 1) {
        const ant = room.players.get(ws)!; const nx = ant.cx + msg.dx, ny = ant.cy + msg.dy;
        if (room.sim.occupancy.isOpen(nx, ny)) { ant.prevCx = ant.cx; ant.prevCy = ant.cy; ant.tx = nx; ant.ty = ny; }
      }
    });
    ws.on('close', () => {
      clearInterval(limiter); if (!room) return;
      room.sockets.delete(ws);
      if (ws === room.queen) { rooms.delete(code); for (const peer of room.sockets) peer.close(1000, 'Queen ended the room'); }
      else { const ant = room.players.get(ws); if (ant) ant.manual = false; room.players.delete(ws); room.deliveries.delete(ws); room.rebirths.delete(ws); room.controlled.delete(ws); }
    });
  });
  return () => { clearInterval(timer); for (const room of rooms.values()) for (const ws of room.sockets) ws.close(); rooms.clear(); wss.close(); };
}

/** Count only the tick in which a carried item is delivered at the nest. */
export function wasDelivered(wasCarrying: boolean, ant: { hasFood: boolean; cx: number; cy: number }, nest: { nestX: number; nestY: number }): boolean {
  return wasCarrying && !ant.hasFood && ant.cx === nest.nestX && ant.cy === nest.nestY;
}

/** Turn laying and following off together; retained field continues to evaporate. */
export function setPheromones(sim: Simulation, enabled: boolean): void {
  const doctrine = cloneDoctrine(DEFAULT_DOCTRINE);
  doctrine.evapRate = sim.colonies[0].doctrine.evapRate;
  if (!enabled) { doctrine.forager = makeRoleTable({}); doctrine.spoiler = makeRoleTable({}); }
  sim.setColonyDoctrine(0, doctrine);
}
