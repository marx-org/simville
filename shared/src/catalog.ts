import actions from '../catalog/action-defs.json';
import godActions from '../catalog/god-action-defs.json';
import situations from '../catalog/situations.json';
import templatesEn from '../catalog/templates.en.json';
import templatesPl from '../catalog/templates.pl.json';
import { CONTRACT_SCHEMAS } from './generated/schemas.ts';
import { sampleFromSchema } from './sample.ts';
import { validateContract } from './validate.ts';
import { REFERENCE_GOD_ACTIONS, EXTENSION_GOD_ACTIONS } from './god-actions.ts';

export { sampleFromSchema } from './sample.ts';
export { REFERENCE_GOD_ACTIONS, EXTENSION_GOD_ACTIONS } from './god-actions.ts';

export type ActionDef = {
  schema: string;
  handler: string;
  questionKey: string;
  templateKey: string;
  phase: number;
  defaultParams: unknown;
};
export type GodActionDef = {
  section: 'nature' | 'fate' | 'figures' | 'angelDemon' | 'knowledge' | 'extension';
  extension: boolean;
  schema: string;
  handler: string;
  templateKey: string;
  phase: number;
  defaultParams: unknown;
};
export type SituationDef = {
  questionKey: string;
  priority: number;
  candidateActions: string[];
};
export type Catalog = {
  actions: Record<string, ActionDef>;
  godActions: Record<string, GodActionDef>;
  situations: Record<string, SituationDef>;
  templatesEn: Record<string, string>;
  templatesPl: Record<string, string>;
};

export const DEFAULT_CATALOG: Catalog = {
  actions: actions as Record<string, ActionDef>,
  godActions: godActions as Record<string, GodActionDef>,
  situations: situations as Record<string, SituationDef>,
  templatesEn: templatesEn as Record<string, string>,
  templatesPl: templatesPl as Record<string, string>,
};

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([a-zA-Z0-9_.]+)\}/g)].map((m) => m[1]!).sort();
}

export type LintResult = {
  errors: string[];
  actionCount: number;
  godActionCount: number;
  situationCount: number;
  enKeys: number;
  plKeys: number;
  actions: Record<string, ActionDef>;
  godActions: Record<string, GodActionDef>;
};

/** T-CONTRACT catalog linter: keys, schemas, handlers, defaults, templates, phases and 28+6 God split. */
export function lintCatalog(override: Partial<Catalog> = {}): LintResult {
  const cat: Catalog = { ...DEFAULT_CATALOG, ...override };
  const errors: string[] = [];
  const actionSchema = CONTRACT_SCHEMAS['ActionParamsMap'];
  const godSchema = CONTRACT_SCHEMAS['GodParamsMap'];
  if (actionSchema?.kind !== 'object' || godSchema?.kind !== 'object') {
    throw new Error('Generated contract schemas missing ActionParamsMap/GodParamsMap');
  }
  const actionIds = Object.keys(actionSchema.properties);
  const godIds = Object.keys(godSchema.properties);

  for (const id of actionIds) {
    const def = cat.actions[id];
    if (!def) { errors.push(`action ${id}: missing ActionDef`); continue; }
    if (def.schema !== `ActionParamsMap.${id}`) errors.push(`action ${id}: wrong schema ref ${def.schema}`);
    if (!def.handler || def.handler !== id) errors.push(`action ${id}: missing handler`);
    if (def.phase < 0 || def.phase > 11) errors.push(`action ${id}: invalid phase ${def.phase}`);
    if (!def.templateKey || !cat.templatesEn[def.templateKey] || !cat.templatesPl[def.templateKey]) {
      errors.push(`action ${id}: missing en/pl template ${def.templateKey}`);
    }
    if (!def.questionKey || !cat.templatesEn[def.questionKey] || !cat.templatesPl[def.questionKey]) {
      errors.push(`action ${id}: missing en/pl question ${def.questionKey}`);
    }
    const valid = validateContract(def.schema, def.defaultParams);
    if (!valid.ok) errors.push(`action ${id}: invalid defaultParams (${valid.ok ? '' : valid.errors.join('; ')})`);
  }
  for (const id of Object.keys(cat.actions)) {
    if (!(id in actionSchema.properties)) errors.push(`actions: unknown ActionParamsMap key ${id}`);
  }

  const reference = godIds.filter((id) => !cat.godActions[id]?.extension).sort();
  const extensions = godIds.filter((id) => cat.godActions[id]?.extension).sort();
  if (JSON.stringify(reference) !== JSON.stringify([...REFERENCE_GOD_ACTIONS].sort())) {
    errors.push('GodParamsMap must contain exactly the 28 reference actions');
  }
  if (JSON.stringify(extensions) !== JSON.stringify([...EXTENSION_GOD_ACTIONS].sort())) {
    errors.push('GodParamsMap must contain exactly the 6 v1.1 extensions');
  }
  for (const id of godIds) {
    const def = cat.godActions[id];
    if (!def) { errors.push(`god ${id}: missing GodActionDef`); continue; }
    if (def.schema !== `GodParamsMap.${id}`) errors.push(`god ${id}: wrong schema ref`);
    if (!def.handler || def.handler !== id) errors.push(`god ${id}: missing handler`);
    if (def.phase !== 0) errors.push(`god ${id}: must apply at tick phase 0`);
    if (!def.templateKey || !cat.templatesEn[def.templateKey] || !cat.templatesPl[def.templateKey]) {
      errors.push(`god ${id}: missing en/pl template ${def.templateKey}`);
    }
    const valid = validateContract(def.schema, def.defaultParams);
    if (!valid.ok) errors.push(`god ${id}: invalid defaultParams`);
  }
  for (const id of Object.keys(cat.godActions)) {
    if (!(id in godSchema.properties)) errors.push(`godActions: unknown GodParamsMap key ${id}`);
  }

  const situationIds = Object.keys(cat.situations);
  const reachable = new Set<string>();
  for (const [id, def] of Object.entries(cat.situations)) {
    if (!def.questionKey || !cat.templatesEn[def.questionKey] || !cat.templatesPl[def.questionKey]) {
      errors.push(`situation ${id}: missing en/pl question template`);
    }
    if (def.priority < 0) errors.push(`situation ${id}: invalid priority`);
    for (const candidate of def.candidateActions) {
      reachable.add(candidate);
      if (!(candidate in actionSchema.properties) && !['rest', 'work', 'ignore', 'avoid', 'walk_away',
        'accept', 'question', 'spread', 'for', 'against', 'abstain', 'hide_coin', 'ask_exemption',
        'ask_for_it', 'warn_council', 'confront_publicly'].includes(candidate)) {
        errors.push(`situation ${id}: unknown candidate action ${candidate}`);
      }
    }
  }
  for (const id of actionIds) {
    const def = cat.actions[id];
    if (def && !reachable.has(id) && !['rest_idle', 'record_business'].includes(id)) {
      errors.push(`action ${id}: no reachable situation`);
    }
  }

  const enKeys = Object.keys(cat.templatesEn).sort();
  const plKeys = Object.keys(cat.templatesPl).sort();
  if (JSON.stringify(enKeys) !== JSON.stringify(plKeys)) errors.push('en/pl template key sets differ');
  for (const key of enKeys) {
    const en = cat.templatesEn[key] ?? '';
    const pl = cat.templatesPl[key] ?? '';
    if (!en.trim()) errors.push(`templates.en: empty ${key}`);
    if (!pl.trim()) errors.push(`templates.pl: empty ${key}`);
    if (JSON.stringify(placeholders(en)) !== JSON.stringify(placeholders(pl))) {
      errors.push(`template ${key}: placeholder mismatch en=${placeholders(en)} pl=${placeholders(pl)}`);
    }
  }

  return {
    errors,
    actionCount: actionIds.length,
    godActionCount: godIds.length,
    situationCount: situationIds.length,
    enKeys: enKeys.length,
    plKeys: plKeys.length,
    actions: cat.actions,
    godActions: cat.godActions,
  };
}
