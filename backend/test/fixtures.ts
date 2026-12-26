import { createGenesis } from '../../shared/src/genesis.ts';
import { coreStateHash } from '../../shared/src/determinism/hash.ts';
import type { CognitionResultRow, EventRow, CommandRow, TickFrame } from '../src/persistence/types.ts';

const genesis = createGenesis({ seed: 'thecity-001', runLocale: 'en' });
export const SAMPLE_CORE = genesis.core;
export const SAMPLE_HASH = coreStateHash(SAMPLE_CORE);

export function makeTickFrame(tick: number): TickFrame {
  const events: EventRow[] = [{
    id: `ev-${tick}-1`, frameTick: tick, phase: 0, ordinal: 0,
    type: 'tick_committed', payload: { tick },
  }];
  const commands: CommandRow[] = [];
  const cognition: CognitionResultRow[] = [{
    requestId: `cog-${tick}`, slot: 'decision', agentId: 'a001', requestTick: tick, appliedTick: tick,
    phase: 4, ordinal: 0, source: 'fallback', modelId: null, payload: { probabilities: {} },
  }];
  return { tick, step: 0, core: SAMPLE_CORE, stateHash: SAMPLE_HASH, events, commands, cognition };
}
