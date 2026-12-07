import type {
  CheckpointDTO,
  ConsistencyProofDTO,
  EntityProofDTO,
  EventProofDTO,
} from 'io2p-client'
import type * as Verify from 'io2p-client/verify'

import type { PinStore } from './checkpoint-pin'

export type IntegrityCheck =
  /** The state is proven under a checkpoint this browser trusts. */
  | { outcome: 'verified'; checkpoint: CheckpointDTO; firstUse: boolean }
  /** The log extends the pin, but the newest state root has no covering checkpoint yet. */
  | { outcome: 'state-pending'; checkpoint: CheckpointDTO }
  /** No finished checkpoint holds the current version (it changed since the read). */
  | { outcome: 'not-checkpointed' }
  | { outcome: 'failed'; reason: Verify.VerifyFailure }

export interface IntegrityCheckDeps {
  entityId: string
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

/**
 * Proves the entity's current state against the checkpoint this browser pinned for the node.
 * The first check pins the node's checkpoint (trust on first use). A later checkpoint is
 * accepted only when its log extends the pin and its state root is proven; the pin then moves
 * to it. A failed or partial check never moves the pin.
 */
export async function checkIntegrity(
  deps: IntegrityCheckDeps
): Promise<IntegrityCheck> {
  const { verify, pin } = deps
  const entity = await verify.verifyEntityProof(
    deps.entityId,
    await deps.fetchProof()
  )
  if (!entity.ok) {
    return entity.reason === 'not-checkpointed'
      ? { outcome: 'not-checkpointed' }
      : { outcome: 'failed', reason: entity.reason }
  }
  const current = entity.checkpoint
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

  // The latest checkpoint's own event lands in the next tree. An idle node writes one cover
  // checkpoint with an unchanged state root, so proving n − 1 in n proves n's state root.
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
