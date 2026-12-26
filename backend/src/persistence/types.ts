import '../../shared/contracts/index.ts';
import type { SQL } from 'bun';

export type SqlClient = InstanceType<typeof SQL>;

export type Backend = 'sqlite' | 'postgres';

/** 03 §3.13 canonical event envelope. */
export interface EventRow {
  id: string;
  frameTick: FrameNo;
  phase: number;
  ordinal: number;
  type: string;
  payload: unknown;
}

export interface CognitionResultRow {
  requestId: string;
  slot: 'decision' | 'dialogue' | 'narrative' | 'whisper';
  agentId: AgentId | null;
  requestTick: FrameNo;
  appliedTick: FrameNo;
  phase: number;
  ordinal: number;
  source: 'model' | 'fallback';
  modelId: string | null;
  payload: unknown;
}

export interface CommandRow {
  commandId: string;
  tick: FrameNo;
  step: number;
  ordinal: number;
  status: 'applied' | 'rejected';
  payloadHash: string;
  result: unknown;
  operatorId: string;
  command: string;
  payload: unknown;
}

/** One durable tick/group commit unit (18 §18.7). */
export interface TickFrame {
  tick: FrameNo;
  step: number;
  core: CoreState;
  stateHash: string;
  events: EventRow[];
  commands: CommandRow[];
  cognition: CognitionResultRow[];
}

export interface PersistenceAdapter {
  readonly backend: Backend;
  /** SQLite file path (backup/restore only). */
  readonly sqlitePath?: string;
  /** Adapter internals (migrations/tests only; simulation code never touches SQL). */
  readonly writer: SqlClient;
  readonly reader: SqlClient;
  migrate(): Promise<void>;
  health(): Promise<{ ok: boolean; latencyMs: number }>;
  acquireWriterLease(): Promise<() => Promise<void>>;
  commit(frames: TickFrame[]): Promise<void>;
  loadLatestCommitted(): Promise<{ core: CoreState; hash: string; durableTick: number }>;
  loadSnapshot(tick?: number): Promise<CoreState | null>;
  writeSnapshot(core: CoreState, hash: string, tick: FrameNo, engineVersion: string): Promise<void>;
  readEventsAfter(seq: number, limit?: number): Promise<EventRow[]>;
  readReplayInputs(fromTick: number, toTick: number): Promise<{ commands: CommandRow[]; cognition: CognitionResultRow[] }>;
  queryPortfolio(agentId: AgentId, view: 'public' | 'operator'): Promise<AgentPortfolio>;
  queryPlaceInspector(placeId: PlaceId): Promise<PlaceInspector>;
  end(): Promise<void>;
}

export type AdapterOptions = { url: string; backend: Backend };
export const SQL_ERROR = 'PERSISTENCE_ERROR';
