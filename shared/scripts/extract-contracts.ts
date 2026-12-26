import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PROJECT_ROOT = resolve(import.meta.dir, '../..');
const DEFAULT_DOCS = join(PROJECT_ROOT, 'docs');
const DEFAULT_OUT = join(PROJECT_ROOT, 'shared/contracts');

// 18 §18.1 canonical SimTime; referenced by 03 contract:world but documented in prose.
const KERNEL = `type SimTime = {
  tick: number;          // monotonic hour counter since world creation
  step: number;          // 0..59 inside the current tick (minute of the hour)
  hour: number;          // 0..23
  dayOfYear: number;     // 1..360
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  year: number;          // 1-based
};
`;

export function extractMarkedContracts(docsDir: string = DEFAULT_DOCS): Map<string, string> {
  const blocks = new Map<string, string>();
  const files = readdirSync(docsDir).filter((f) => f.endsWith('.md')).sort();
  for (const file of files) {
    const text = readFileSync(join(docsDir, file), 'utf8');
    const re = /<!-- contract:([a-z0-9-]+) -->\s*```ts\r?\n([\s\S]*?)```/g;
    for (const match of text.matchAll(re)) {
      const name = match[1]!;
      if (blocks.has(name)) throw new Error(`Duplicate marked contract: ${name} (${file})`);
      blocks.set(name, match[2]!);
    }
  }
  return blocks;
}

export function writeExtractedContracts(
  docsDir: string = DEFAULT_DOCS,
  outDir: string = DEFAULT_OUT,
): Map<string, string> {
  const blocks = extractMarkedContracts(docsDir);
  if (blocks.size !== 22) throw new Error(`Expected 22 marked contract blocks, found ${blocks.size}`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, '00-kernel.ts'), KERNEL);
  for (const [name, body] of blocks) {
    writeFileSync(join(outDir, `${name}.ts`), body);
  }
  const names = ['00-kernel', ...[...blocks.keys()].sort()];
  // Marked blocks are ambient global declarations: they cross-reference each other by name.
  // Compile them once via all.ts; individual files remain for doc traceability.
  writeFileSync(join(outDir, 'all.ts'),
    names.map((n) => `// contract:${n}\n${readFileSync(join(outDir, `${n}.ts`), 'utf8')}`).join('\n') + '\n');
  writeFileSync(join(outDir, 'index.ts'),
    '/// <reference path="./all.ts" />\nexport {};\n');
  return blocks;
}

if (import.meta.main) {
  const blocks = writeExtractedContracts();
  console.log(`Extracted ${blocks.size} marked contract blocks + SimTime kernel into shared/contracts`);
}
