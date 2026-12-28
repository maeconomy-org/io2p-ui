import type {
  CheckpointDTO,
  ConsistencyProofDTO,
  EventProofDTO,
} from 'io2p-client'
import type * as Verify from 'io2p-client/verify'

import { iomStatus } from '@/lib/io2p-errors'

import type { RememberedCheckpoints } from './checkpoint-pin'

export interface CheckpointTrustDeps {
  verify: Pick<
    typeof Verify,
    'verifyConsistency' | 'verifyCheckpointProof' | 'sameCheckpoint'
  >
  fetchConsistency: (from: number, to: number) => Promise<ConsistencyProofDTO>
  /** Checkpoint `n`'s own event, proven in checkpoint `m`. */
  fetchCheckpointProof: (n: number, m: number) => Promise<EventProofDTO>
}

export type CheckpointDistrust =
  | { outcome: 'failed'; reason: Verify.VerifyFailure }
  /** The node's history does not continue what this browser remembers. */
  | { outcome: 'history-differs'; remembered: number; shown: number }

export interface TrustedCheckpoint {
  outcome: 'trusted'
  checkpoint: CheckpointDTO
  /** The newest checkpoint remembered before this check; absent on the first one. */
  since?: number
  /** An earlier check that this one confirmed. */
  confirmed?: number
  /** False while the state root of `checkpoint` waits for a later checkpoint. */
  stateProven: boolean
  /**
   * An older checkpoint whose state root the node still does not confirm. Honest while the node
   * has a backlog of writes, but a false state root would look the same, so the user must see it.
   */
  stillWaits?: number
  next: RememberedCheckpoints
}

/**
 * Compares the node's current checkpoint with what this browser remembers. The first check trusts
 * the node (trust on first use); every later one must continue the remembered log, and must hold
 * the state root that an earlier check used.
 */
export async function trustCheckpoint(
  deps: CheckpointTrustDeps,
  current: CheckpointDTO,
  memory: RememberedCheckpoints | undefined
): Promise<TrustedCheckpoint | CheckpointDistrust> {
  const { verify } = deps
  const differs = (remembered: CheckpointDTO): CheckpointDistrust => ({
    outcome: 'history-differs',
    remembered: remembered.n,
    shown: current.n,
  })

  if (memory && !verify.sameCheckpoint(memory.log, current)) {
    // An older checkpoint than the remembered one means the node rolled its history back.
    if (memory.log.n >= current.n) return differs(memory.log)
    const consistency = await consistencyFrom(deps, memory.log, current)
    if (consistency === undefined) return differs(memory.log)
    const moved = await verify.verifyConsistency(memory.log, consistency)
    if (!moved.ok) {
      return moved.reason === 'malformed'
        ? { outcome: 'failed', reason: moved.reason }
        : differs(memory.log)
    }
    if (!verify.sameCheckpoint(moved.checkpoint, current)) {
      return { outcome: 'failed', reason: 'untrusted-checkpoint' }
    }
  }

  const ownEvent = async (n: number) =>
    verify.verifyCheckpointProof(
      n,
      current,
      await deps.fetchCheckpointProof(n, current.n)
    )

  let state = memory?.state
  let confirmed: number | undefined
  if (state && !state.proven && state.checkpoint.n < current.n) {
    const own = await ownEvent(state.checkpoint.n)
    if (own.ok) {
      if (!verify.sameCheckpoint(own.checkpoint, state.checkpoint)) {
        return differs(state.checkpoint)
      }
      confirmed = state.checkpoint.n
      state = { ...state, proven: true }
    } else if (own.reason !== 'not-checkpointed') {
      return { outcome: 'failed', reason: own.reason }
    }
  }

  if (
    !state ||
    (state.proven && !verify.sameCheckpoint(state.checkpoint, current))
  ) {
    let proven = false
    // On an idle node checkpoint n − 1 carries n's state root, and log n already holds its event.
    if (current.n > 1) {
      const previous = await ownEvent(current.n - 1)
      if (!previous.ok && previous.reason !== 'not-checkpointed') {
        return { outcome: 'failed', reason: previous.reason }
      }
      proven =
        previous.ok && previous.checkpoint.stateRoot === current.stateRoot
    }
    state = { checkpoint: current, proven }
  }

  return {
    outcome: 'trusted',
    checkpoint: current,
    since: memory?.log.n,
    confirmed,
    stateProven:
      state.proven && verify.sameCheckpoint(state.checkpoint, current),
    stillWaits:
      !state.proven && state.checkpoint.n < current.n
        ? state.checkpoint.n
        : undefined,
    next: { log: current, state },
  }
}

/** Undefined when the node does not know the remembered checkpoint: a finished one never goes. */
async function consistencyFrom(
  deps: CheckpointTrustDeps,
  from: CheckpointDTO,
  to: CheckpointDTO
): Promise<ConsistencyProofDTO | undefined> {
  try {
    return await deps.fetchConsistency(from.n, to.n)
  } catch (error) {
    if (iomStatus(error) === 404) return undefined
    throw error
  }
}
