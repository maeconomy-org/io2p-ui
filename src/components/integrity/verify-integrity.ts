import type {
  CheckpointDTO,
  ConsistencyProofDTO,
  EntityProofDTO,
  EventProofDTO,
} from 'io2p-client'
import type * as Verify from 'io2p-client/verify'

import type { PinStore } from './checkpoint-pin'
import {
  shownDifferences,
  type ShownArea,
  type ShownEntity,
} from './compare-shown'

export type IntegrityEntityKind = 'object' | 'process'

type CheckpointCheck =
  | { outcome: 'verified'; checkpoint: CheckpointDTO; firstUse: boolean }
  /** The log extends the pin, but the newest state root has no covering checkpoint yet. */
  | { outcome: 'state-pending'; checkpoint: CheckpointDTO }
  | { outcome: 'failed'; reason: Verify.VerifyFailure }

export type IntegrityCheck =
  | CheckpointCheck
  | { outcome: 'not-checkpointed' }
  /** The proof is good, but for another version than the one on screen. */
  | { outcome: 'other-version'; shown: number; proven: number }
  /** The proof is good and for this version, but it holds other data than the screen. */
  | { outcome: 'data-differs'; areas: ShownArea[] }

export interface IntegrityCheckDeps {
  kind: IntegrityEntityKind
  /** The entity as the user sees it: the answer of the detail read, not a new download. */
  shown: ShownEntity
  verify: Pick<
    typeof Verify,
    | 'verifyEntityProof'
    | 'verifyConsistency'
    | 'verifyCheckpointProof'
    | 'sameCheckpoint'
  >
  pin: PinStore
  fetchProof: () => Promise<EntityProofDTO>
  fetchConsistency: (from: number, to: number) => Promise<ConsistencyProofDTO>
  /** Checkpoint `n`'s own event, proven in checkpoint `m`. */
  fetchCheckpointProof: (n: number, m: number) => Promise<EventProofDTO>
}

/** Checks the proof, then the checkpoint behind it, then the screen against the proven data. */
export async function checkIntegrity(
  deps: IntegrityCheckDeps
): Promise<IntegrityCheck> {
  const { shown, verify } = deps
  const proof = await deps.fetchProof()
  const entity = await verify.verifyEntityProof(shown.id, proof)
  if (!entity.ok) {
    return entity.reason === 'not-checkpointed'
      ? { outcome: 'not-checkpointed' }
      : { outcome: 'failed', reason: entity.reason }
  }
  if (proof.record?.entityType !== deps.kind) {
    return { outcome: 'failed', reason: 'wrong-entity' }
  }
  const checkpoint = await checkCheckpoint(deps, entity.checkpoint)
  if (checkpoint.outcome === 'failed') return checkpoint

  if (proof.record.version !== shown.currentVersion) {
    return {
      outcome: 'other-version',
      shown: shown.currentVersion,
      proven: proof.record.version,
    }
  }
  const areas = shownDifferences(shown, proof.view ?? {})
  return areas.length > 0 ? { outcome: 'data-differs', areas } : checkpoint
}

/**
 * The first check pins the node's checkpoint (trust on first use). A later checkpoint moves the
 * pin only once its log extends the pin and its state root is proven.
 */
async function checkCheckpoint(
  deps: IntegrityCheckDeps,
  current: CheckpointDTO
): Promise<CheckpointCheck> {
  const { verify, pin } = deps
  const pinned = pin.read()

  if (!pinned) {
    pin.write(current)
    return { outcome: 'verified', checkpoint: current, firstUse: true }
  }
  if (pinned.n >= current.n) {
    // An older checkpoint than the pin means the node rolled its history back.
    return pinned.n === current.n && verify.sameCheckpoint(pinned, current)
      ? { outcome: 'verified', checkpoint: current, firstUse: false }
      : { outcome: 'failed', reason: 'untrusted-checkpoint' }
  }

  const moved = await verify.verifyConsistency(
    pinned,
    await deps.fetchConsistency(pinned.n, current.n)
  )
  if (!moved.ok) return { outcome: 'failed', reason: moved.reason }
  const logProven = moved.checkpoint
  if (
    logProven.n !== current.n ||
    logProven.treeSize !== current.treeSize ||
    logProven.logRoot !== current.logRoot
  ) {
    return { outcome: 'failed', reason: 'untrusted-checkpoint' }
  }

  // Checkpoint n's own event lands in tree n + 1; on an idle node n − 1 carries n's state root.
  const previous = await verify.verifyCheckpointProof(
    current.n - 1,
    logProven,
    await deps.fetchCheckpointProof(current.n - 1, current.n)
  )
  if (!previous.ok) {
    return previous.reason === 'not-checkpointed'
      ? { outcome: 'state-pending', checkpoint: current }
      : { outcome: 'failed', reason: previous.reason }
  }
  if (previous.checkpoint.stateRoot !== current.stateRoot) {
    return { outcome: 'state-pending', checkpoint: current }
  }
  pin.write(current)
  return { outcome: 'verified', checkpoint: current, firstUse: false }
}
