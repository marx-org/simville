import { CONTRACT_NAMES, CONTRACT_SCHEMAS, type SchemaNode } from './generated/schemas.ts';

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

export class ContractValidationError extends Error {
  readonly contract: string;
  readonly errors: string[];
  constructor(contract: string, errors: string[]) {
    super(`Contract validation failed for ${contract}: ${errors.join('; ')}`);
    this.name = 'ContractValidationError';
    this.contract = contract;
    this.errors = errors;
  }
}

export function contractSchemaNames(): readonly string[] {
  return CONTRACT_NAMES;
}

function match(node: SchemaNode, value: unknown, path: string, errors: string[]): boolean {
  if (node.kind === 'unknown') return true;
  if (node.kind === 'never') {
    errors.push(`${path}: unexpected value for never`);
    return false;
  }
  if (node.kind === 'literal') return value === node.value || push(errors, `${path}: expected literal ${JSON.stringify(node.value)}`);
  if (node.kind === 'null') return value === null || push(errors, `${path}: expected null`);
  if (node.kind === 'undefined') return value === undefined || push(errors, `${path}: expected undefined`);
  if (node.kind === 'string') return typeof value === 'string' || push(errors, `${path}: expected string`);
  if (node.kind === 'boolean') return typeof value === 'boolean' || push(errors, `${path}: expected boolean`);
  if (node.kind === 'number') {
    return typeof value === 'number' && Number.isFinite(value) || push(errors, `${path}: expected finite number`);
  }
  if (node.kind === 'ref') {
    const target = CONTRACT_SCHEMAS[node.name];
    if (!target) return push(errors, `${path}: unknown schema reference ${node.name}`);
    return match(target, value, path, errors);
  }
  if (node.kind === 'array') {
    if (!Array.isArray(value)) return push(errors, `${path}: expected array`);
    let ok = true;
    for (let i = 0; i < value.length; i++) {
      if (!match(node.items, value[i], `${path}[${i}]`, errors)) ok = false;
    }
    return ok;
  }
  if (node.kind === 'tuple') {
    if (!Array.isArray(value) || value.length !== node.items.length) {
      return push(errors, `${path}: expected tuple of length ${node.items.length}`);
    }
    let ok = true;
    for (let i = 0; i < node.items.length; i++) {
      if (!match(node.items[i]!, value[i], `${path}[${i}]`, errors)) ok = false;
    }
    return ok;
  }
  if (node.kind === 'record') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return push(errors, `${path}: expected record`);
    }
    let ok = true;
    for (const [key, entry] of Object.entries(value)) {
      if (!match(node.value, entry, `${path}.${key}`, errors)) ok = false;
    }
    return ok;
  }
  if (node.kind === 'union') {
    const attempts: string[][] = [];
    for (const option of node.options) {
      const subErrors: string[] = [];
      if (match(option, value, path, subErrors)) return true;
      attempts.push(subErrors);
    }
    const shortest = attempts.sort((a, b) => a.length - b.length)[0] ?? [];
    errors.push(...shortest.map((e) => `${path}: union branch failed (${e})`));
    return false;
  }
  // object: strict, no unknown keys, all required keys present
  if (node.kind !== 'object') return push(errors, `${path}: unsupported schema kind`);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return push(errors, `${path}: expected object`);
  }
  const obj = value as Record<string, unknown>;
  const allowed = new Set(Object.keys(node.properties));
  let ok = true;
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push(`${path}: unknown key "${key}"`);
      ok = false;
    }
  }
  for (const [key, prop] of Object.entries(node.properties)) {
    const present = Object.prototype.hasOwnProperty.call(obj, key);
    if (!present) {
      if (!prop.optional) {
        errors.push(`${path}: missing required field "${key}"`);
        ok = false;
      }
      continue;
    }
    if (!match(prop.schema, obj[key], `${path}.${key}`, errors)) ok = false;
  }
  return ok;
}

function push(errors: string[], message: string): false {
  errors.push(message);
  return false;
}

/** Validates against a generated contract name, optionally selecting a property (e.g. "ActionParamsMap.eat_bread"). */
export function validateContract(contract: string, value: unknown): ValidationResult {
  const [root, ...rest] = contract.split('.');
  const rootNode = root ? CONTRACT_SCHEMAS[root] : undefined;
  if (!rootNode) return { ok: false, errors: [`unknown contract "${contract}"`] };
  let node: SchemaNode = rootNode;
  for (const key of rest) {
    if (node.kind === 'ref') {
      const target: SchemaNode | undefined = CONTRACT_SCHEMAS[node.name];
      if (!target) return { ok: false, errors: [`unknown schema reference ${node.name}`] };
      node = target;
    }
    if (node.kind !== 'object') {
      return { ok: false, errors: [`unknown contract field "${key}" in "${contract}"`] };
    }
    const prop = node.properties[key];
    if (!prop) return { ok: false, errors: [`unknown contract field "${key}" in "${contract}"`] };
    node = prop.schema;
  }
  const errors: string[] = [];
  return match(node, value, contract, errors) ? { ok: true } : { ok: false, errors };
}

export function assertValidContract(contract: string, value: unknown): void {
  const result = validateContract(contract, value);
  if (!result.ok) throw new ContractValidationError(contract, result.errors);
}
