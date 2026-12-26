import { lintCatalog } from '../src/catalog.ts';

const result = lintCatalog();
if (result.errors.length > 0) {
  console.error(result.errors.join('\n'));
  process.exit(1);
}
console.log(`Catalog OK: ${result.actionCount} actions, ${result.godActionCount} God actions (28+6), ${result.situationCount} situations, ${result.enKeys} en/pl keys`);
