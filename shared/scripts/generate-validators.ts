import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const PROJECT_ROOT = resolve(import.meta.dir, '../..');
const DEFAULT_CONTRACTS = join(PROJECT_ROOT, 'shared/contracts');
const DEFAULT_OUT = join(PROJECT_ROOT, 'shared/src/generated/schemas.ts');

export type SchemaNode =
  | { kind: 'string' | 'number' | 'boolean' | 'null' | 'undefined' | 'unknown' | 'never' }
  | { kind: 'literal'; value: string | number | boolean }
  | { kind: 'array'; items: SchemaNode }
  | { kind: 'tuple'; items: SchemaNode[] }
  | { kind: 'record'; value: SchemaNode }
  | { kind: 'object'; properties: Record<string, { schema: SchemaNode; optional: boolean }>; allowExtra: false }
  | { kind: 'union'; options: SchemaNode[] }
  | { kind: 'ref'; name: string };

function buildSchemas(contractsDir: string): { schemas: Record<string, SchemaNode>; names: string[]; source: string } {
  const files = readdirSync(contractsDir)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts' && f !== 'all.ts')
    .sort()
    .map((f) => join(contractsDir, f));
  const options: ts.CompilerOptions = {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    noEmit: true,
  };
  const program = ts.createProgram(files, options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length > 0) {
    throw new Error('Marked contracts failed to compile together:\n' +
      diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  }
  const checker = program.getTypeChecker();
  const named = new Map<string, ts.Type>();
  for (const sf of program.getSourceFiles()) {
    if (!files.includes(sf.fileName)) continue;
    for (const stmt of sf.statements) {
      if (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) {
        const name = stmt.name.text;
        if (named.has(name)) throw new Error(`Duplicate contract type: ${name}`);
        const sym = checker.getSymbolAtLocation(stmt.name);
        if (!sym) throw new Error(`Missing symbol for contract type: ${name}`);
        named.set(name, checker.getDeclaredTypeOfSymbol(sym));
      }
    }
  }

  const schemas: Record<string, SchemaNode> = {};
  const visiting = new Set<string>();

  const describe = (type: ts.Type, selfName?: string): SchemaNode => {
    const flags = type.flags;
    if (flags & ts.TypeFlags.StringLiteral) return { kind: 'literal', value: (type as ts.StringLiteralType).value };
    if (flags & ts.TypeFlags.NumberLiteral) return { kind: 'literal', value: (type as ts.NumberLiteralType).value };
    if (flags & ts.TypeFlags.BooleanLiteral) {
      return { kind: 'literal', value: (type as ts.Type & { intrinsicName: string }).intrinsicName === 'true' };
    }
    if (flags & ts.TypeFlags.StringLike) return { kind: 'string' };
    if (flags & ts.TypeFlags.NumberLike) return { kind: 'number' };
    if (flags & ts.TypeFlags.BooleanLike) return { kind: 'boolean' };
    if (flags & ts.TypeFlags.Null) return { kind: 'null' };
    if (flags & ts.TypeFlags.Undefined) return { kind: 'undefined' };
    if (flags & ts.TypeFlags.Never) return { kind: 'never' };
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return { kind: 'unknown' };

    const alias = type.aliasSymbol?.getName();
    const symName = type.symbol?.getName();
    for (const candidate of [alias, symName]) {
      if (candidate && candidate !== selfName && named.has(candidate)) return { kind: 'ref', name: candidate };
    }

    if (type.isUnion()) {
      const options = type.types.map((t) => describe(t));
      return options.length === 1 ? options[0]! : { kind: 'union', options };
    }
    if (type.isIntersection()) {
      let merged: SchemaNode = { kind: 'object', properties: {}, allowExtra: false };
      for (const member of type.types) {
        merged = mergeIntersection(merged, describe(member));
      }
      return merged;
    }
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      const args = checker.getTypeArguments(type as ts.TypeReference);
      if (checker.isTupleType(type)) return { kind: 'tuple', items: args.map((t) => describe(t)) };
      if (args.length !== 1) throw new Error(`Unsupported array type: ${checker.typeToString(type)}`);
      return { kind: 'array', items: describe(args[0]!) };
    }
    if (flags & ts.TypeFlags.TypeParameter) return { kind: 'unknown' };
    if (type.getCallSignatures().length > 0 ||
        flags & ts.TypeFlags.EnumLike || flags & ts.TypeFlags.BigIntLike) {
      throw new Error(`Unsupported type in marked contracts: ${checker.typeToString(type)}`);
    }

    const stringIndex = checker.getIndexInfosOfType(type).find((info) =>
      Boolean(info.keyType.flags & ts.TypeFlags.StringLike) || Boolean(info.keyType.flags & ts.TypeFlags.NumberLike));
    const properties: Record<string, { schema: SchemaNode; optional: boolean }> = {};
    for (const prop of type.getProperties()) {
      if (prop.getName() === '__index') continue;
      const propType = checker.getTypeOfSymbolAtLocation(prop, prop.valueDeclaration ?? prop.declarations?.[0] ?? undefined as never);
      properties[prop.getName()] = {
        schema: describe(propType),
        optional: Boolean(prop.flags & ts.SymbolFlags.Optional),
      };
    }
    if (stringIndex) {
      if (Object.keys(properties).length > 0) {
        throw new Error(`Mixed index signature and named fields: ${checker.typeToString(type)}`);
      }
      return { kind: 'record', value: describe(stringIndex.type) };
    }
    return { kind: 'object', properties, allowExtra: false };
  };

  const expandRef = (node: SchemaNode): SchemaNode => {
    if (node.kind === 'ref' && named.has(node.name)) return describe(named.get(node.name)!, node.name);
    return node;
  };

  const mergeIntersection = (rawA: SchemaNode, rawB: SchemaNode): SchemaNode => {
    const a = expandRef(rawA);
    const b = expandRef(rawB);
    if (a.kind === 'union') return { kind: 'union', options: a.options.map((o) => mergeIntersection(o, b)) };
    if (b.kind === 'union') return { kind: 'union', options: b.options.map((o) => mergeIntersection(a, o)) };
    if (a.kind === 'object' && b.kind === 'object') {
      return {
        kind: 'object',
        allowExtra: false,
        properties: {
          ...a.properties,
          ...b.properties,
          ...Object.fromEntries(Object.entries(a.properties).filter(([k, v]) =>
            b.properties[k] && !v.optional && b.properties[k]!.optional).map(([k]) => [k, b.properties[k]!])),
        },
      };
    }
    if (a.kind === 'record' && b.kind === 'object') return b;
    if (b.kind === 'record' && a.kind === 'object') return a;
    throw new Error(`Unsupported intersection: ${JSON.stringify(a)} & ${JSON.stringify(b)}`);
  };

  for (const name of [...named.keys()].sort()) {
    if (schemas[name]) continue;
    visiting.add(name);
    schemas[name] = describe(named.get(name)!, name);
    visiting.delete(name);
  }

  const names = Object.keys(schemas).sort();
  const source = `// Generated by shared/scripts/generate-validators.ts from 22 docs marked contract blocks.\n` +
    `// Do not edit by hand; update owning docs and rerun bun run contracts:generate.\n\n` +
    `export type SchemaNode =\n` +
    `  | { kind: 'string' | 'number' | 'boolean' | 'null' | 'undefined' | 'unknown' | 'never' }\n` +
    `  | { kind: 'literal'; value: string | number | boolean }\n` +
    `  | { kind: 'array'; items: SchemaNode }\n` +
    `  | { kind: 'tuple'; items: SchemaNode[] }\n` +
    `  | { kind: 'record'; value: SchemaNode }\n` +
    `  | { kind: 'object'; properties: Record<string, { schema: SchemaNode; optional: boolean }>; allowExtra: false }\n` +
    `  | { kind: 'union'; options: SchemaNode[] }\n` +
    `  | { kind: 'ref'; name: string };\n\n` +
    `export const CONTRACT_SCHEMAS: Record<string, SchemaNode> = ${JSON.stringify(schemas, null, 2)};\n\n` +
    `export const CONTRACT_NAMES: readonly string[] = ${JSON.stringify(names)};\n`;
  return { schemas, names, source };
}

export function generateContractSchemas(contractsDir: string = DEFAULT_CONTRACTS): { schemas: Record<string, SchemaNode>; names: string[] } {
  const { schemas, names } = buildSchemas(contractsDir);
  return { schemas, names };
}

if (import.meta.main) {
  const { names, source } = buildSchemas(DEFAULT_CONTRACTS);
  mkdirSync(dirname(DEFAULT_OUT), { recursive: true });
  writeFileSync(DEFAULT_OUT, source);
  console.log(`Generated runtime schemas for ${names.length} contract types into shared/src/generated/schemas.ts`);
}
