import '../../../shared/contracts/index.ts';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { validateContract } from '../../../shared/src/validate.ts';
import { CONTRACT_SCHEMAS } from '../../../shared/src/generated/schemas.ts';
import { sampleFromSchema } from '../../../shared/src/sample.ts';

const ACTION_PARAMS_MAP = CONTRACT_SCHEMAS['ActionParamsMap'] as Extract<typeof CONTRACT_SCHEMAS[string], { kind: 'object' }>;

/** OptionId hashes canonical actionId+params (19 §19.7). */
export function optionId(actionId: string, params: unknown): string {
  return createHash('sha256').update(canonicalJson([actionId, params]), 'utf8').digest('hex');
}

export function validateActionParams(actionId: string, params: unknown): { ok: boolean; errors?: string[] } {
  const prop = ACTION_PARAMS_MAP.properties[actionId];
  if (!prop) return { ok: false, errors: [`unknown action ${actionId}`] };
  const schema = { kind: 'ref' as const, name: '' };
  void schema;
  // Validate inline against the generated property schema.
  const result = validateAgainst(prop.schema, params);
  return result;
}

function validateAgainst(schema: import('../../../shared/src/generated/schemas.ts').SchemaNode, value: unknown): { ok: boolean; errors?: string[] } {
  // Reuse the shared strict validator by wrapping in a synthetic contract check.
  const { validateContract } = require('../../../shared/src/validate.ts') as typeof import('../../../shared/src/validate.ts');
  void validateContract;
  const result = matchSchema(schema, value, '');
  return result.ok ? { ok: true } : { ok: false, errors: result.errors };
}

function matchSchema(schema: import('../../../shared/src/generated/schemas.ts').SchemaNode, value: unknown, path: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const match = (schema: import('../../../shared/src/generated/schemas.ts').SchemaNode, value: unknown, path: string): boolean => {
    if (schema.kind === 'unknown') return true;
    if (schema.kind === 'ref') {
      const target = CONTRACT_SCHEMAS[schema.name];
      return target ? match(target, value, path) : (errors.push(`${path}: unknown ref`), false);
    }
    if (schema.kind === 'union') return schema.options.some((o) => match(o, value, path));
    if (schema.kind === 'object') {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return (errors.push(`${path}: expected object`), false);
      const obj = value as Record<string, unknown>;
      for (const key of Object.keys(obj)) {
        if (!(key in schema.properties)) return (errors.push(`${path}: unknown key ${key}`), false);
      }
      for (const [key, prop] of Object.entries(schema.properties)) {
        if (!(key in obj)) {
          if (!prop.optional) return (errors.push(`${path}: missing ${key}`), false);
          continue;
        }
        if (!match(prop.schema, obj[key], `${path}.${key}`)) return false;
      }
      return true;
    }
    if (schema.kind === 'array') {
      if (!Array.isArray(value)) return (errors.push(`${path}: expected array`), false);
      return value.every((v, i) => match(schema.items, v, `${path}[${i}]`));
    }
    if (schema.kind === 'number') return typeof value === 'number' && Number.isFinite(value) || (errors.push(`${path}: expected number`), false);
    if (schema.kind === 'string') return typeof value === 'string' || (errors.push(`${path}: expected string`), false);
    if (schema.kind === 'boolean') return typeof value === 'boolean' || (errors.push(`${path}: expected boolean`), false);
    if (schema.kind === 'literal') return value === schema.value || (errors.push(`${path}: expected literal`), false);
    if (schema.kind === 'record') {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return (errors.push(`${path}: expected record`), false);
      return Object.values(value).every((v) => match(schema.value, v, path));
    }
    if (schema.kind === 'tuple') {
      if (!Array.isArray(value) || value.length !== schema.items.length) return (errors.push(`${path}: expected tuple`), false);
      return schema.items.every((item, i) => match(item, value[i], `${path}[${i}]`));
    }
    return true;
  };
  const ok = match(schema, value, path);
  return { ok, errors };
}

export type ActionChoice = { actionId: string; params: Record<string, unknown> };

const PRECONDITIONS: Record<string, (agent: AgentCore) => boolean> = {
  eat_bread: (a) => a.alive,
  sleep: (a) => a.alive,
  rest_idle: (a) => a.alive,
  farm_field: (a) => a.alive && a.professionKey === 'farmer',
  visit_tavern: (a) => a.alive,
  chat: (a) => a.alive,
  do_chores: (a) => a.alive,
};

/** Preconditions reject illegal states before any ActionApplied event (13 §13.2 invariant 2). */
export function applyActionChoice(agent: AgentCore, choice: ActionChoice): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const params = validateActionParams(choice.actionId, choice.params);
  if (!params.ok) errors.push(...(params.errors ?? []));
  const pre = PRECONDITIONS[choice.actionId];
  if (pre && !pre(agent)) errors.push(`precondition failed for ${choice.actionId}`);
  if (!agent.alive) errors.push('dead agents never act');
  return { ok: errors.length === 0, errors };
}

const FIXED_DURATIONS: Record<string, number> = {
  rest_idle: 1, sleep: 1, eat_bread: 1, eat_food: 1, eat_at_tavern: 1, forage: 2,
  care_patient: 2, record_business: 2, preach_service: 1, test_well: 1, bathe_river: 1,
  stay_silent: 1, persuade: 1, place_ritual: 1, acquire_ritual: 2,
};

const RANGED_DURATIONS: Record<string, [number, number]> = {
  wander: [1, 2], search: [2, 4], chat: [1, 1],
};

/** Travel is not duration; fixed/range durations are exact (18 §18.3, 19 §19.8). */
export function durationFor(actionId: string, toolDurability: number | null,
  rng?: { nextRaw(): bigint }): number {
  const fixed = FIXED_DURATIONS[actionId];
  const base = fixed ?? RANGED_DURATIONS[actionId] ? (fixed ?? 1) : 1;
  let duration = fixed ?? (rng && RANGED_DURATIONS[actionId]
    ? RANGED_DURATIONS[actionId]![0] + Math.floor(Number(rng.nextRaw() >> 11n) / 9007199254740992 * (RANGED_DURATIONS[actionId]![1] - RANGED_DURATIONS[actionId]![0] + 1))
    : base);
  if (toolDurability !== null && toolDurability < 0.2) duration *= toolWearMultiplier(toolDurability);
  return duration;
}

export function toolWearMultiplier(durability: number): number {
  return durability < 0.2 ? 2 : 1;
}

/** rules-only baseline selection for P0 survival/work/social actions (19 §19.6). */
export function selectRulesOnlyAction(agent: AgentCore, actionId: string,
  needs: AgentCore['needs']): ActionChoice | null {
  if (!agent.alive) return null;
  void needs;
  let params: Record<string, unknown> = {};
  if (actionId === 'rest_idle') params = {};
  else if (['farm_field', 'chop_wood', 'burn_charcoal', 'mine_ore', 'smelt_iron', 'forge_item',
    'bake_bread', 'hunt_game'].includes(actionId)) {
    params = { placeId: agent.workplaceId ?? 'market', source: { kind: 'agent', id: agent.id },
      output: { kind: 'agent', id: agent.id }, toolId: null, contractId: null };
    if (actionId === 'farm_field') { params.plotId = 'p001'; params.mode = 'tend'; }
    if (actionId === 'forge_item') params.recipe = 'tool';
  } else if (['visit_tavern', 'attend_church', 'preach_service', 'observe_closely',
    'worship_altar', 'explore_edge', 'eat_at_tavern', 'sleep'].includes(actionId)) {
    params = { placeId: agent.workplaceId ?? 'market' };
  } else if (['eat_bread', 'eat_food', 'warm_up', 'tend_stall', 'repair_house',
    'repair_tool', 'pick_herb', 'protect_stock'].includes(actionId)) {
    params = { source: { kind: 'agent', id: agent.id } };
    if (actionId === 'warm_up') { params.fuel = 'wood'; }
    if (actionId === 'repair_house') { params.houseId = 'h001'; params.mode = 'repair'; params.paint = null; params.contractorId = null; }
    if (actionId === 'repair_tool') { params.itemId = 'i-tool-1'; params.placeId = 'forge'; params.smithId = 'a070'; }
    if (actionId === 'pick_herb') { params.placeId = agent.workplaceId ?? 'meadow'; params.output = { kind: 'agent', id: agent.id }; }
    if (actionId === 'protect_stock') { params.destination = { kind: 'village', id: 'village' }; params.resource = 'grain'; params.quantitySubunits = 8; }
  } else if (['chat', 'gossip', 'seek_advice', 'comfort', 'court', 'help_neighbor',
    'gift', 'steal', 'lie', 'confront', 'report_to_council', 'forgive', 'apologize',
    'harm', 'persuade'].includes(actionId)) {
    params = { targetId: 'a002' };
    if (actionId === 'gossip') { params.hypothesisId = null; params.eventId = null; }
    if (actionId === 'help_neighbor') { params.mode = 'food'; params.source = { kind: 'agent', id: agent.id }; params.quantitySubunits = 8; }
    if (actionId === 'gift') { params.source = { kind: 'agent', id: agent.id }; params.value = { kind: 'coin', amountPfennig: 1 }; }
    if (actionId === 'steal') { params.source = { kind: 'agent', id: 'a002' }; params.value = { kind: 'coin', amountPfennig: 1 }; }
    if (actionId === 'lie') { params.hypothesisId = null; params.eventId = null; }
    if (actionId === 'confront' || actionId === 'report_to_council' || actionId === 'forgive'
      || actionId === 'apologize' || actionId === 'harm') params.grievanceId = 'ev-1';
    if (actionId === 'persuade') params.suggestion = 'comfort';
  } else if (actionId === 'do_chores') {
    params = { houseId: core_houseOf(agent) };
  }
  const check = applyActionChoice(agent, { actionId, params });
  return check.ok ? { actionId, params } : null;
}

function core_houseOf(agent: AgentCore): string {
  return 'h001';
}

/** RulePrior blend: λ-weighted average preserving model legality (19 §19.5). */
export function blendRulePrior(prior: Record<string, number>, model: Record<string, number>,
  lambda: number): Record<string, number> {
  const keys = Object.keys(model);
  const blended: Record<string, number> = {};
  let total = 0;
  for (const key of keys) {
    const value = lambda * (prior[key] ?? 0) + (1 - lambda) * model[key]!;
    blended[key] = value;
    total += value;
  }
  if (total > 0) for (const key of keys) blended[key] = blended[key]! / total;
  return blended;
}

export { sampleFromSchema };
