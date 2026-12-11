import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { attachClassroom } from './classroom';

test('queen and ants share a room with separate permissions and seats', async () => {
  const server = createServer(); const stop = attachClassroom(server, [], false);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No port');
  const connect = () => new Promise<WebSocket>(resolve => { const ws = new WebSocket(`ws://127.0.0.1:${address.port}/api/classroom/ws`); ws.once('open', () => resolve(ws)); });
  const next = (ws: WebSocket, type: string) => new Promise<any>((resolve, reject) => { const timeout = setTimeout(() => reject(new Error(`No ${type}`)), 3000); const listener = (raw: Buffer) => { const msg = JSON.parse(raw.toString()); if (msg.type === type) { clearTimeout(timeout); ws.off('message', listener); resolve(msg); } }; ws.on('message', listener); });
  const queen = await connect(); const created = next(queen, 'joined'); queen.send(JSON.stringify({type:'create'})); const room = await created;
  const a = await connect(); const aj = next(a, 'joined'); a.send(JSON.stringify({type:'join',code:room.code})); const first = await aj;
  const b = await connect(); const bj = next(b, 'joined'); b.send(JSON.stringify({type:'join',code:room.code})); const second = await bj;
  assert.equal(room.role, 'queen'); assert.notEqual(first.index, second.index);
  const aState = await next(a, 'state'), bState = await next(b, 'state');
  assert.deepEqual(aState.controlledNames, [aState.ants[aState.antIndex].name]);
  assert.deepEqual(bState.controlledNames, [bState.ants[bState.antIndex].name]);
  assert.notEqual(aState.controlledNames[0], bState.controlledNames[0]);
  assert.equal(aState.pheromonesEnabled, false);
  a.send(JSON.stringify({type:'pheromones',enabled:true})); const before = await next(queen, 'state'); assert.equal(before.pheromonesEnabled, false);
  queen.send(JSON.stringify({type:'pheromones',enabled:true})); const enabled = await next(queen, 'state'); assert.equal(enabled.pheromonesEnabled, true);
  a.send(JSON.stringify({type:'evaporation',value:0.04}));
  queen.send(JSON.stringify({type:'evaporation',value:0.04})); const after = await next(queen, 'state'); assert.equal(after.evaporation, 0.04); assert.equal(after.players, 2);
  queen.send(JSON.stringify({type:'start'})); await next(queen, 'state');
  const ant = after.ants[first.index]; const x = Math.floor(ant.x), y = Math.floor(ant.y);
  const direction = [[1,0],[-1,0],[0,1],[0,-1]].find(([dx,dy]) => after.grid[(y+dy)*after.cols+x+dx] === 1);
  assert.ok(direction); a.send(JSON.stringify({type:'move',dx:direction[0],dy:direction[1]}));
  let moved = false, sawTrail = false; for (let i=0; i<12 && !(moved && sawTrail); i++) { const state = await next(queen, 'state'); const current = state.ants[first.index]; moved ||= Math.abs(current.x-ant.x) + Math.abs(current.y-ant.y) > 0.01; sawTrail ||= current.laying === 'home'; }
  assert.ok(moved, 'the ant moves in response to its player');
  assert.ok(sawTrail, 'moving searching ant reports a home pheromone deposit');
  const closed = new Promise<void>(resolve => a.once('close', () => resolve())); queen.close(); await closed;
  b.close(); stop(); await new Promise<void>(resolve => server.close(() => resolve()));
});

test('personal deliveries count only when a carrying ant reaches the nest', async () => {
  const { wasDelivered } = await import('./classroom');
  const nest = { nestX: 2, nestY: 3 };
  assert.equal(wasDelivered(true, { hasFood: false, cx: 2, cy: 3 }, nest), true);
  assert.equal(wasDelivered(false, { hasFood: false, cx: 2, cy: 3 }, nest), false);
  assert.equal(wasDelivered(true, { hasFood: true, cx: 2, cy: 3 }, nest), false);
  assert.equal(wasDelivered(true, { hasFood: false, cx: 4, cy: 3 }, nest), false);
});


test('survival consumes energy, refuels, ends at extinction or the five-minute goal', async () => {
  const { ClassroomSurvival, MAX_ENERGY, SURVIVAL_TICKS, REBIRTH_COST } = await import('./classroom-survival');
  const { Simulation, makeSeeds, DEFAULT_PARAMS } = await import('@stigsim/sim-core');
  const sim = new Simulation({ seeds: makeSeeds('survival-test'), numAnts: 2, params: DEFAULT_PARAMS, loopRate: .1, numColonies: 1, numFoodSources: 1, foodPerSource: 500 });
  const game = new ClassroomSurvival(sim), ant = sim.allAnts[0];
  game.step(); assert.equal(game.elapsedTicks, 0); game.start();
  game.energy.set(ant, 100); const before = game.reserve; game.step();
  assert.ok(game.energy.get(ant)! > 100); assert.ok(game.reserve < before);
  game.energy.set(ant, 0); const dead = game.step(); assert.ok(dead.has(ant)); assert.equal(sim.allAnts.length, 1);
  const reserve = game.reserve; const replacement = game.rebirth(); assert.ok(replacement?.manual); assert.equal(game.reserve, reserve - REBIRTH_COST); assert.equal(game.energy.get(replacement!), MAX_ENERGY);
  assert.equal(replacement!.cx, sim.colonies[0].nestX); assert.equal(replacement!.cy, sim.colonies[0].nestY);
  game.elapsedTicks = SURVIVAL_TICKS - 1; game.step(); assert.equal(game.status, 'won'); const tick = sim.tick; game.step(); assert.equal(sim.tick, tick);
  const doomed = new ClassroomSurvival(new Simulation({ seeds: makeSeeds('lost-test'), numAnts: 1, params: DEFAULT_PARAMS, loopRate: .1, numColonies: 1, numFoodSources: 1, foodPerSource: 500 }));
  doomed.start(); doomed.energy.set(doomed.sim.allAnts[0], 0); doomed.step(); assert.equal(doomed.status, 'lost'); assert.equal(doomed.rebirth(), null);
});

test('ant leaderboard retains individual deliveries and names across death and rebirth', async () => {
  const { ClassroomSurvival } = await import('./classroom-survival');
  const { Simulation, makeSeeds, DEFAULT_PARAMS } = await import('@stigsim/sim-core');
  const sim = new Simulation({ seeds: makeSeeds('leaderboard-test'), numAnts: 2, params: DEFAULT_PARAMS, loopRate: .1, numColonies: 1, numFoodSources: 1, foodPerSource: 500 });
  const game = new ClassroomSurvival(sim); const [first, second] = sim.allAnts;
  const firstName = game.antRecords.get(first)!.name, secondName = game.antRecords.get(second)!.name;
  assert.notEqual(firstName, secondName);
  game.start(); first.hasFood = true; first.state = 'returning'; game.step();
  assert.equal(game.antRecords.get(first)!.deliveries, 1);
  assert.equal(game.antRecords.get(second)!.deliveries, 0);
  game.energy.set(first, 0); game.step();
  const replacement = game.rebirth(); assert.ok(replacement);
  assert.notEqual(game.antRecords.get(replacement)!.name, firstName);
  const leaderboard = game.leaderboard(); assert.equal(leaderboard.length, 3);
  assert.deepEqual(leaderboard[0], { name: firstName, deliveries: 1, alive: false });
  assert.equal(leaderboard.reduce((total, record) => total + record.deliveries, 0), sim.colonies[0].foodCollected);
});


test('pheromone toggle disables laying and following, restores both and preserves evaporation', async () => {
  const { setPheromones } = await import('./classroom');
  const { Simulation, makeSeeds, DEFAULT_PARAMS } = await import('@stigsim/sim-core');
  const sim = new Simulation({ seeds: makeSeeds('pheromone-switch'), numAnts: 2, params: DEFAULT_PARAMS, loopRate: .1, numColonies: 1, numFoodSources: 1, foodPerSource: 500 });
  const ant = sim.allAnts[0], colony = sim.colonies[0];
  setPheromones(sim, false); let doctrine = sim.doctrineFor(ant, colony);
  assert.equal(doctrine.forager.lay.searching.home.own, 0);
  assert.equal(doctrine.forager.follow.searching.food.own, 0);
  doctrine = { ...colony.doctrine, evapRate: .02 }; sim.setColonyDoctrine(0, doctrine);
  setPheromones(sim, true); doctrine = sim.doctrineFor(ant, colony);
  assert.ok(doctrine.forager.lay.searching.home.own > 0);
  assert.ok(doctrine.forager.follow.searching.food.own > 0);
  assert.equal(doctrine.evapRate, .02);
});

test('preview classroom upgrades require both the preview credential and allowed origin', async () => {
  const { previewAuthorized } = await import('./model-ant-preview-access');
  const server = createServer();
  const stop = attachClassroom(server, ['https://preview.example'], true, req => previewAuthorized(req.headers.authorization, 'example-test-password'));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No port');
  const url = `ws://127.0.0.1:${address.port}/api/classroom/ws`;
  const auth = 'Basic ' + Buffer.from('preview:example-test-password').toString('base64');
  const attempt = (origin: string, authorization?: string) => new Promise<boolean>(resolve => {
    const ws = new WebSocket(url, { headers: { origin, ...(authorization ? { authorization } : {}) } });
    ws.once('open', () => { ws.close(); resolve(true); }); ws.once('error', () => resolve(false));
  });
  assert.equal(await attempt('https://preview.example'), false);
  assert.equal(await attempt('https://wrong.example', auth), false);
  assert.equal(await attempt('https://preview.example', auth), true);
  stop(); await new Promise<void>(resolve => server.close(() => resolve()));
});
