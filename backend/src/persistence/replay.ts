import '../../../shared/contracts/index.ts';
import { coreStateHash } from '../../../shared/src/determinism/hash.ts';
import type { CommandRow, CognitionResultRow, TickFrame } from './types.ts';

export class ReplayError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = 'ReplayError';
    this.code = code;
  }
}

export type ReplayInput = {
  snapshotTick: number;
  targetTick: number;
  inputs: { commands: CommandRow[]; cognition: CognitionResultRow[] };
  pendingAtSnapshot?: CoreState;
  requireCognition?: boolean;
};

export type ReplayResult = { errors: string[]; resolvedPending: string[] };

/**
 * 08 §8.8 / 18 §18.5: replay consumes recorded inputs only, ordered by tick/phase/ordinal.
 * Pure function; never calls models, RNG substreams or external services.
 */
export function replayInputs({ snapshotTick, targetTick, inputs, pendingAtSnapshot, requireCognition }: ReplayInput): ReplayResult {
  const errors: string[] = [];
  const resolvedPending: string[] = [];
  const inWindow = (tick: number) => tick > snapshotTick && tick <= targetTick;

  for (const row of inputs.cognition) {
    if (!inWindow(row.appliedTick)) continue;
    if (!row.requestId) errors.push('cognition row missing requestId');
    if (!row.source) errors.push(`cognition ${row.requestId} missing source`);
    if (row.payload === undefined || row.payload === null) errors.push(`cognition ${row.requestId} missing payload`);
    if (row.phase < 0 || row.phase > 11) errors.push(`cognition ${row.requestId} phase out of range`);
    if (row.ordinal < 0) errors.push(`cognition ${row.requestId} negative ordinal`);
  }
  for (const row of inputs.commands) {
    if (!inWindow(row.tick)) continue;
    if (!row.commandId) errors.push('command row missing commandId');
    if (!row.payloadHash) errors.push(`command ${row.commandId} missing payloadHash`);
    if (row.result === undefined || row.result === null) errors.push(`command ${row.commandId} missing result`);
  }
  if (requireCognition && inputs.cognition.filter((r) => inWindow(r.appliedTick) && r.slot === 'decision').length === 0) {
    throw new ReplayError('REPLAY_INPUT_MISSING', 'no recorded decision cognition in replay window');
  }
  if (pendingAtSnapshot) {
    const requestIds = new Set(inputs.cognition.map((r) => r.requestId));
    for (const interaction of Object.values(pendingAtSnapshot.pendingInteractions)) {
      if (requestIds.has(interaction.requestId)) resolvedPending.push(interaction.id);
    }
    for (const trial of Object.values(pendingAtSnapshot.pendingTrials)) {
      resolvedPending.push(trial.id);
    }
    for (const estate of Object.values(pendingAtSnapshot.estates)) {
      if (estate.status !== 'closed') resolvedPending.push(`estate:${estate.agentId}`);
    }
    for (const proposal of Object.values(pendingAtSnapshot.householdProposals)) {
      if (proposal.status === 'pending') resolvedPending.push(proposal.id);
    }
  }
  return { errors, resolvedPending };
}

/** Verifies the deterministic hash chain of committed frames (03 §3.13 / 18 §18.5). */
export function replayHashChain(frames: TickFrame[]): { verified: number; lastHash: string } {
  let lastTick = -1;
  let lastHash = '';
  for (const frame of frames) {
    if (frame.tick <= lastTick) throw new ReplayError('REPLAY_ORDER', `frames out of order at tick ${frame.tick}`);
    const computed = coreStateHash(frame.core);
    if (computed !== frame.stateHash) {
      throw new ReplayError('REPLAY_HASH', `frame ${frame.tick} state_hash mismatch`);
    }
    lastTick = frame.tick;
    lastHash = computed;
  }
  return { verified: frames.length, lastHash };
}
