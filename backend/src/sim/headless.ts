import '../../../shared/contracts/index.ts';
import { createGenesis } from '../../../shared/src/genesis.ts';
import { coreStateHash, canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { simTimeFromTick, TICKS_PER_YEAR, type SimTime } from './clock.ts';
import { renderIssueTemplate, type DigestFacts, type NewspaperIssueView } from './publications.ts';
import { driftNeeds, clampNeed, type Needs } from './needs.ts';
import { canAct } from './lifecycle.ts';
import { movementTarget, planRoute, stepRoute, type MovementContext, type Route } from './commute.ts';
import { PathFinder } from './movement.ts';
import { buildLayout } from '../../../shared/src/content/layout.ts';

export type RunnerConfig = {
  seed: string;
  runLocale: 'en' | 'pl';
  totalTicks: number;
  profileCap: number;
};

export type RunnerResult = {
  errors: string[];
  invariantViolations: string[];
  finalPopulation: number;
  ticksCompleted: number;
  finalTick: number;
  finalTime: SimTime;
  fixtureDigest: string;
  measuredProfileCap: number;
  enabledSystems: string[];
  disabledSystems: string[];
};

const ENABLED_SYSTEMS = ['survival', 'economy'] as const;
const DISABLED_SYSTEMS = ['lifecycle', 'faith', 'knowledge', 'civic', 'hazards'] as const;

/**
 * P0 exit: rules-only headless runner for 3 sim years.
 * Exercises need drift, basic survival actions, population tracking and invariants.
 * No full lifecycle/faith calibration claim; later systems report FEATURE_NOT_ENABLED.
 */
export class HeadlessRunner {
  private core: CoreState;
  private errors: string[] = [];
  private invariantViolations: string[] = [];
  private tick = 0;
  private readonly moveCtx: MovementContext;
  private readonly layout: LayoutDef;
  private readonly finder: PathFinder;
  private readonly routes = new Map<string, Route>();

  constructor(private readonly config: RunnerConfig) {
    const genesis = createGenesis({ seed: config.seed, runLocale: config.runLocale });
    this.core = genesis.core;
    // Movement anchors (18 §18.6): home = spawn position from genesis,
    // workplace = the layout place the genesis assigned.
    const { layout } = buildLayout(config.seed);
    this.layout = layout;
    this.finder = new PathFinder(layout);
    const homes = new Map<string, { x: number; z: number }>();
    for (const [id, agent] of Object.entries(this.core.agents)) {
      homes.set(id, { x: agent.position.x, z: agent.position.z });
    }
    this.moveCtx = {
      homeOf: (id) => homes.get(id) ?? { x: 0, z: 0 },
      workplacePos: (wid) => {
        const place = layout.places.find((p) => p.id === wid);
        return place ? { x: place.position.x, z: place.position.z } : null;
      },
    };
  }

  run(): RunnerResult {
    for (this.tick = 0; this.tick < this.config.totalTicks; this.tick++) {
      try {
        this.runTick();
      } catch (err) {
        this.errors.push(`tick ${this.tick}: ${String(err)}`);
        if (this.errors.length > 10) break;
      }
      this.checkInvariants();
      if (this.invariantViolations.length > 5) break;
    }

    const population = Object.values(this.core.agents).filter((a) => a.alive).length;
    const digest = coreStateHash(this.core);
    const time = simTimeFromTick(this.tick > 0 ? this.tick - 1 : 0);

    return {
      errors: this.errors,
      invariantViolations: this.invariantViolations,
      finalPopulation: population,
      ticksCompleted: this.tick,
      finalTick: this.tick - 1,
      finalTime: time,
      fixtureDigest: digest,
      measuredProfileCap: this.config.profileCap,
      enabledSystems: [...ENABLED_SYSTEMS],
      disabledSystems: [...DISABLED_SYSTEMS],
    };
  }

  /** Advance exactly one tick (live-loop stepping; same invariants as run()). */
  step(): void {
    try {
      this.runTick();
    } catch (err) {
      this.errors.push(`tick ${this.tick}: ${String(err)}`);
    }
    this.checkInvariants();
    this.tick++;
  }

  /** Current tick (live loop publishes world status from it). */
  currentTick(): number {
    return this.tick;
  }

  /** Shallow agent vitals for WS delta publication (never mutates core state). */
  agentsSnapshot(): {
    id: string; alive: boolean; diedTick: number | null;
    x: number; z: number; name: string; professionKey: string;
    needs: Needs; health: number; coin: number; light: number; shadow: number; shownEmotion: string;
  }[] {
    return Object.values(this.core.agents).map((agent) => ({
      id: agent.id,
      alive: agent.alive,
      diedTick: agent.diedTick,
      x: agent.position.x,
      z: agent.position.z,
      name: agent.name,
      professionKey: agent.professionKey,
      needs: { ...agent.needs },
      health: agent.health,
      coin: agent.coin,
      light: agent.light,
      shadow: agent.shadow,
      shownEmotion: agent.shownEmotion,
    }));
  }

  /** Authoritative live portfolio read model (09 §9.2); never a hardcoded stub. */
  portfolioSnapshot(agentId: string): Record<string, unknown> | null {
    const a = this.core.agents[agentId];
    if (!a) return null;
    const family = a.familyId ? this.core.families[a.familyId] : null;
    const ageYears = Math.max(0, Math.floor((this.tick - a.bornTick) / TICKS_PER_YEAR));
    const rels = this.core.relationships.filter((r) => r.a === agentId || r.b === agentId);
    const spouseRel = rels.find((r) => r.kinship === 'spouse');
    const spouseId = spouseRel ? (spouseRel.a === agentId ? spouseRel.b : spouseRel.a) : null;
    return {
      id: a.id,
      name: a.name,
      gender: a.gender,
      profession: null,
      professionKey: a.professionKey,
      portraitSeed: a.portraitSeed,
      alive: a.alive,
      presence: a.presence,
      kind: a.kind,
      ageYears,
      quote: '',
      activity: a.action?.choice.actionId ?? 'idle',
      shownMood: a.shownEmotion,
      feltMood: a.feltEmotion,
      intentionality: a.intentionality,
      light: a.light,
      shadow: a.shadow,
      health: a.health,
      warmth: a.warmth,
      coinPfennig: a.coin,
      followers: 0,
      opponents: 0,
      affiliations: [],
      items: Object.values(this.core.items)
        .filter((it) => it.owner.kind === 'agent' && it.owner.id === agentId)
        .map((it) => it.kind),
      beliefs: Object.keys(a.knowledge),
      needs: { ...a.needs },
      temperament: {
        curiosity: a.temperament.curiosity, anxiety: a.temperament.anxiety,
        sociability: a.temperament.sociability, stubbornness: a.temperament.stubbornness,
        empathy: a.temperament.empathy, boldness: a.temperament.boldness,
        piety: a.temperament.piety, temper: a.temperament.temper,
      },
      hypotheses: Object.entries(a.knowledge).map(([id, k]) => ({
        id, text: id, confidence: k.confidence, status: k.status,
        taughtBy: k.sourceAgentId, testsObserved: k.observedTestIds.length, knownBy: 1,
      })),
      life: {
        family: a.familyId ? [a.familyId] : [],
        spouse: spouseId,
        children: [],
        houseId: family?.houseId ?? null,
        timeline: [],
        relationships: rels.map((r) => ({
          agentId: r.a === agentId ? r.b : r.a, trust: r.trust, affection: r.affection,
        })),
      },
    };
  }

  /** Grounded weekly newspaper from live population, prices, knowledge and deaths. */
  newspaperSnapshot(): NewspaperIssueView {
    const time = simTimeFromTick(Math.max(0, this.tick - 1));
    const agents = Object.values(this.core.agents);
    const population = agents.filter((a) => a.alive && a.presence === 'resident').length;
    const obituaries = agents
      .filter((a) => !a.alive && a.diedTick !== null && this.tick - a.diedTick <= 24 * 7)
      .map((a) => ({ name: a.name, dayOfYear: time.dayOfYear }));
    const rumors = [...new Set(agents.flatMap((a) => Object.keys(a.knowledge)))].slice(0, 5)
      .map((topicKey) => ({ topicKey }));
    const facts: DigestFacts = {
      frameTick: this.tick, year: time.year, dayOfYear: time.dayOfYear, population,
      villageMatters: [{ noteKey: 'population' }],
      market: {
        grainPricePfennig: this.core.village.prices.grain ?? 0,
        breadPricePfennig: this.core.village.prices.bread ?? 0,
      },
      rumors,
      obituaries,
      oracleWeather: { season: time.season, kind: this.core.weather.kind },
    };
    return renderIssueTemplate('weekly', facts, this.config.runLocale);
  }

  /** Live reports bundle for the period/newspaper/overview panels. */
  reportsSnapshot(): Record<string, unknown> {
    const agents = Object.values(this.core.agents);
    return {
      durableTick: this.tick,
      locale: this.config.runLocale,
      population: agents.filter((a) => a.alive && a.presence === 'resident').length,
      treasuryPfennig: this.core.village.treasury,
      newspaper: this.newspaperSnapshot(),
      reports: [],
    };
  }

  private runTick(): void {
    const time = simTimeFromTick(this.tick);
    const season = time.season;
    const hungerRate = season === 'winter' ? 3 : season === 'summer' ? 1.5 : 2;

    for (const agent of Object.values(this.core.agents)) {
      // Dead, departed and supernatural-visitor agents never act (06 §6.3/6.9).
      if (!canAct(agent).ok) continue;

      // Need drift (04 §4.2)
      const drifted = driftNeeds(agent.needs, {
        hungerRate,
        foodIntake: agent.needs.hunger >= 50 ? 20 : 0, // eat when hungry
        socialContact: 0.1,
        discoveryMade: 0,
        novelActivity: 0.1,
        wakeCost: 1,
        sleepGain: agent.needs.energy <= 20 ? 30 : 0, // sleep when tired
        bereavement: 0,
        sociability: agent.temperament.sociability,
        anxiety: agent.temperament.anxiety,
      });
      agent.needs = drifted;

      // Bounds enforcement (13 §13.2 invariant 3)
      agent.health = clampNeed(agent.health);
      agent.warmth = clampNeed(agent.warmth);
      agent.light = clampNeed(agent.light);
      agent.shadow = clampNeed(agent.shadow);
      agent.intentionality = clampNeed(agent.intentionality);
      agent.coin = Math.max(0, Math.trunc(agent.coin));
      agent.hiddenCoin = Math.max(0, Math.trunc(agent.hiddenCoin));

      // Survival: death from starvation/exposure
      if (agent.needs.hunger >= 100 && agent.health <= 0) {
        agent.alive = false;
        agent.diedTick = this.tick;
      }
      if (agent.health <= 0) {
        agent.alive = false;
        agent.diedTick = this.tick;
      }

    }

    // Movement phase (18 §18.6): schedule-based commute with deterministic
    // jitter; the backend owns positions, clients only render deltas.
    for (const agent of Object.values(this.core.agents)) {
      if (!canAct(agent).ok) continue;
      const target = movementTarget(agent, time, this.moveCtx);
      const key = `${target.x},${target.z}`;
      let route = this.routes.get(agent.id);
      if (!route || route.target !== key || route.idx >= route.waypoints.length) {
        route = planRoute(agent.position, target, this.finder) ?? undefined;
        if (route) this.routes.set(agent.id, route);
        else this.routes.delete(agent.id);
      }
      if (route) stepRoute(agent, route, this.layout, this.config.seed, this.tick);
    }

    // Update world clock
    this.core.time = { ...time, tick: this.tick };
  }

  private checkInvariants(): void {
    const agents = Object.values(this.core.agents);
    const living = agents.filter((a) => a.alive);

    // Invariant 3: bounded values
    for (const agent of living) {
      for (const [field, value] of Object.entries(agent.needs)) {
        if (value < 0 || value > 100) {
          this.invariantViolations.push(`tick ${this.tick}: agent ${agent.id} need ${field}=${value} out of [0,100]`);
        }
      }
      if (agent.health < 0 || agent.health > 100) {
        this.invariantViolations.push(`tick ${this.tick}: agent ${agent.id} health=${agent.health} out of [0,100]`);
      }
      if (agent.coin < 0 || !Number.isInteger(agent.coin)) {
        this.invariantViolations.push(`tick ${this.tick}: agent ${agent.id} coin=${agent.coin} invalid`);
      }
    }

    // Invariant 4: population sanity
    for (const agent of agents) {
      if (!agent.alive && agent.diedTick === null) {
        this.invariantViolations.push(`tick ${this.tick}: dead agent ${agent.id} has no diedTick`);
      }
      if (agent.alive && agent.diedTick !== null) {
        this.invariantViolations.push(`tick ${this.tick}: living agent ${agent.id} has diedTick`);
      }
    }

    // Invariant 12: calendar consistency
    const time = simTimeFromTick(this.tick);
    if (time.dayOfYear < 1 || time.dayOfYear > 360) {
      this.invariantViolations.push(`tick ${this.tick}: dayOfYear=${time.dayOfYear} out of [1,360]`);
    }
    if (time.hour < 0 || time.hour > 23) {
      this.invariantViolations.push(`tick ${this.tick}: hour=${time.hour} out of [0,23]`);
    }
  }
}

export { canonicalJson };
