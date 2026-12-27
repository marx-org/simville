import '../../../shared/contracts/index.ts';
import { STEPS_PER_TICK, TICKS_PER_DAY, simTimeFromTick, type SimTime } from './clock.ts';

export const SPEEDS = [1, 10, 60, 600] as const;
export const MAX_SPEED = 600;

/** Base tick interval at 1× (#49): 6 s per sim-hour ≈ prototype 0.167 h/s,
 *  so villagers walk ~1 m/s at 1× and a sim day takes ~2.4 min. */
export const BASE_TICK_MS = 6000;

export type Speed = 1 | 10 | 60 | 600;

export type ControlCommand =
  | { type: 'speed'; speed: Speed }
  | { type: 'pause' }
  | { type: 'resume' };

export type WorldCommand = { type: 'god' | 'control'; commandId: string };

export type SimEvent =
  | { type: 'tick'; tick: number; time: SimTime }
  | { type: 'world_command_applied'; commandId: string; tick: number }
  | { type: 'effective_speed'; requested: number; effective: number };

export type Receipt =
  | { status: 'accepted' }
  | { status: 'queued' }
  | { status: 'rejected'; code: string };

export type SchedulerOptions = {
  speed: Speed;
  clock: { now: number };
  maxSpeed: number;
  onTick: (tick: number, time: SimTime) => void;
  onEvent?: (event: SimEvent) => void;
};

/**
 * 18 §18.2–18.3 two coupled clocks: sim clock drives deterministic rule phases;
 * wall clock paces ticks. Rules never wait beyond the tick interval.
 */
export class Scheduler {
  speed: Speed;
  tick = 0;
  paused = false;
  private lastWall: number;
  private accumulated = 0;
  private running = false;
  private worldQueue: WorldCommand[] = [];
  private controlMailbox: ControlCommand[] = [];
  private effective = 0;
  private ruleWallMs = 0;

  constructor(private readonly options: SchedulerOptions) {
    this.speed = options.speed;
    this.lastWall = options.clock.now;
  }

  start(): void {
    this.running = true;
    this.lastWall = this.options.clock.now;
  }

  stop(): void {
    this.running = false;
  }

  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; this.lastWall = this.options.clock.now; this.accumulated = 0; }

  tickIntervalMs(): number { return BASE_TICK_MS / this.speed; }

  /** Fractional progress [0,1) into the pending tick interval (#48 publish lerp). */
  tickFrac(): number {
    return Math.max(0, Math.min(1, this.accumulated / this.tickIntervalMs()));
  }

  effectiveSpeed(): number {
    if (this.effective > 0) return this.effective;
    return this.speed;
  }

  submitControl(command: ControlCommand): Receipt {
    if (command.type === 'speed' && command.speed > this.options.maxSpeed) {
      return { status: 'rejected', code: 'SPEED_ABOVE_CAP' };
    }
    this.controlMailbox.push(command);
    this.drainControlMailbox();
    return { status: 'accepted' };
  }

  submitWorldCommand(command: WorldCommand): Receipt {
    this.worldQueue.push(command);
    return { status: 'queued' };
  }

  private drainControlMailbox(): void {
    for (const command of this.controlMailbox.splice(0)) {
      if (command.type === 'speed') this.speed = command.speed;
      else if (command.type === 'pause') this.paused = true;
      else if (command.type === 'resume') this.resume();
    }
  }

  /** Service due ticks; returns number of ticks executed. Call from the wall-clock loop. */
  runDue(): number {
    if (!this.running || this.paused) { this.lastWall = this.options.clock.now; return 0; }
    const now = this.options.clock.now;
    this.accumulated += now - this.lastWall;
    this.lastWall = now;
    let executed = 0;
    const interval = this.tickIntervalMs();
    while (this.accumulated >= interval) {
      this.accumulated -= interval;
      const start = this.options.clock.now;
      this.options.onTick(this.tick, simTimeFromTick(this.tick));
      this.options.onEvent?.({ type: 'tick', tick: this.tick, time: simTimeFromTick(this.tick) });
      this.applyWorldCommands();
      const elapsed = this.options.clock.now - start;
      this.ruleWallMs += Math.max(0, elapsed);
      this.tick++;
      executed++;
    }
    if (executed > 0) {
      const expectedWall = executed * interval;
      // Honest effective speed: rule time overruns reduce achieved speed (18 §18.2).
      this.effective = this.ruleWallMs > expectedWall
        ? Math.max(0, this.speed * (expectedWall / this.ruleWallMs))
        : this.speed;
      this.options.onEvent?.({ type: 'effective_speed', requested: this.speed, effective: this.effective });
    }
    return executed;
  }

  private applyWorldCommands(): void {
    for (const command of this.worldQueue.splice(0)) {
      this.options.onEvent?.({ type: 'world_command_applied', commandId: command.commandId, tick: this.tick });
    }
  }

  get time(): SimTime { return simTimeFromTick(this.tick); }
  get stepsPerTick(): number { return STEPS_PER_TICK; }
  get ticksPerDay(): number { return TICKS_PER_DAY; }
}
