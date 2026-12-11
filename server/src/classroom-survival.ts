import { randomInt } from 'node:crypto';
import { CELL, type Ant, type Simulation } from '@stigsim/sim-core';

export const SURVIVAL_TICKS = 5 * 60 * 20;
export const MAX_ENERGY = 600;
export const STARTING_RESERVE = 120;
export const FOOD_VALUE = 20;
export const ENERGY_PER_FOOD = 100;
export const REBIRTH_COST = 10;
export type SurvivalResult = 'won' | 'lost' | null;
const FIRST = ['Amber','Basil','Clover','Daisy','Ember','Fern','Hazel','Juniper','Maple','Moss','Olive','Poppy','River','Sage','Sunny','Thistle','Willow','Wren','Acorn','Birch'];
const LAST = ['Scout','Dash','Pebble','Twig','Bloom','Pip','Spark','Mirth','Sprout','Mallow','Drift','Berry','Dew','Ridge','Leaf','Flint','Dapple','Cricket','Cloud','Dune'];
export interface AntRecord { name: string; deliveries: number; alive: boolean }


/** Classroom-only economy. Each tick is 50 ms; no simulation state changes after a result. */
export class ClassroomSurvival {
  status: 'waiting' | 'running' | 'won' | 'lost' = 'waiting';
  reserve = STARTING_RESERVE;
  elapsedTicks = 0;
  deaths = 0;
  readonly energy = new Map<Ant, number>();
  readonly antRecords = new Map<Ant, AntRecord>();
  private readonly usedNames = new Set<string>();
  constructor(readonly sim: Simulation) { for (const ant of sim.allAnts) this.register(ant); }
  private register(ant: Ant) {
    let name: string;
    if (this.usedNames.size < FIRST.length * LAST.length) {
      do { name = `${FIRST[randomInt(FIRST.length)]} ${LAST[randomInt(LAST.length)]}`; } while (this.usedNames.has(name));
    } else name = `Ant ${this.usedNames.size + 1}`;
    this.usedNames.add(name); this.antRecords.set(ant, { name, deliveries: 0, alive: true }); this.energy.set(ant, MAX_ENERGY);
  }
  leaderboard(): AntRecord[] {
    return [...this.antRecords.values()].map(record => ({ ...record })).sort((a,b) => b.deliveries - a.deliveries || a.name.localeCompare(b.name));
  }
  start() { if (this.status === 'waiting') this.status = 'running'; }
  step(): Set<Ant> {
    const dead = new Set<Ant>();
    if (this.status !== 'running') return dead;
    const colony = this.sim.colonies[0], before = colony.foodCollected;
    const carrying = new Set(colony.ants.filter(ant => ant.hasFood));
    // Ants consume energy continuously; travelling costs more than waiting.
    for (const ant of colony.ants) {
      const moving = Math.abs(ant.x - (ant.tx + .5) * CELL) + Math.abs(ant.y - (ant.ty + .5) * CELL) > 1;
      const left = (this.energy.get(ant) ?? MAX_ENERGY) - (moving ? .35 : .10);
      this.energy.set(ant, left);
      if (left <= 0) dead.add(ant);
    }
    if (dead.size) {
      this.deaths += dead.size;
      for (const ant of dead) { this.energy.delete(ant); this.antRecords.get(ant)!.alive = false; }
      this.sim.removeAnts(0, ant => dead.has(ant));
    }
    if (colony.ants.length === 0) { this.status = 'lost'; return dead; }
    this.sim.step(); this.elapsedTicks++;
    for (const ant of colony.ants) {
      if (carrying.has(ant) && !ant.hasFood && ant.cx === colony.nestX && ant.cy === colony.nestY) this.antRecords.get(ant)!.deliveries++;
    }
    this.reserve += (colony.foodCollected - before) * FOOD_VALUE;
    for (const ant of colony.ants) {
      if (ant.cx !== colony.nestX || ant.cy !== colony.nestY) continue;
      const energy = this.energy.get(ant) ?? MAX_ENERGY;
      const supplied = Math.min(MAX_ENERGY - energy, this.reserve * ENERGY_PER_FOOD);
      if (supplied > 0) { this.energy.set(ant, energy + supplied); this.reserve = Math.max(0, this.reserve - supplied / ENERGY_PER_FOOD); }
    }
    if (this.elapsedTicks >= SURVIVAL_TICKS) this.status = 'won';
    return dead;
  }
  /** Rebirth consumes food and produces a new ant at the nest, only while the colony lives. */
  rebirth(): Ant | null {
    if (this.status !== 'running' || this.reserve < REBIRTH_COST || this.sim.colonies[0].ants.length === 0) return null;
    const ant = this.sim.spawnAnt(0); if (!ant) return null;
    this.reserve -= REBIRTH_COST; this.register(ant); ant.manual = true; return ant;
  }
}
