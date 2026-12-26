import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SQL } from 'bun';
import type { Backend } from './types.ts';

type SqlClient = InstanceType<typeof SQL>;

const MIGRATIONS_ROOT = join(import.meta.dir, '../../migrations');

/** 08 §8.1: numbered migration files, applied in order, recorded in schema_migrations. */
export async function migrate(sql: SqlClient, backend: Backend): Promise<void> {
  const dir = join(MIGRATIONS_ROOT, backend);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  await sql.begin(async (tx) => {
    await tx.unsafe(`CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
)`);
    const applied = await tx`SELECT version FROM schema_migrations`;
    const appliedSet = new Set(applied.map((row: any) => row.version as string));
    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      if (appliedSet.has(version)) continue;
      const raw = readFileSync(join(dir, file), 'utf8');
      const statements = raw.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s.length > 0);
      for (const statement of statements) {
        await tx.unsafe(statement);
      }
      await tx`INSERT INTO schema_migrations (version, applied_at) VALUES (${version}, ${new Date().toISOString()})`;
    }
  });
}
