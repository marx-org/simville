import { CONTRACT_SCHEMAS, type SchemaNode } from './generated/schemas.ts';

/** Builds a minimal valid sample value for a generated contract schema. */
export function sampleFromSchema(node: SchemaNode, name?: string, depth = 0): unknown {
  if (depth > 16) throw new Error(`Schema sample recursion limit at ${name}`);
  if (node.kind === 'ref') {
    const target = CONTRACT_SCHEMAS[node.name];
    if (!target) throw new Error(`Unknown schema ref ${node.name}`);
    return sampleFromSchema(target, node.name, depth + 1);
  }
  if (node.kind === 'union') {
    const nonUndefined = node.options.find((o) => o.kind !== 'undefined');
    return nonUndefined ? sampleFromSchema(nonUndefined, name, depth + 1) : null;
  }
  switch (node.kind) {
    case 'string': return 'sample';
    case 'number': return 0;
    case 'boolean': return false;
    case 'null': return null;
    case 'undefined': return undefined;
    case 'unknown': return null;
    case 'never': throw new Error(`No sample for never (${name})`);
    case 'literal': return node.value;
    case 'array': return [];
    case 'tuple': return node.items.map((item) => sampleFromSchema(item, name, depth + 1));
    case 'record': return {};
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const [key, prop] of Object.entries(node.properties)) {
        if (!prop.optional) out[key] = sampleFromSchema(prop.schema, key, depth + 1);
      }
      return out;
    }
  }
}
