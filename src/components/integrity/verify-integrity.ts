import type { EntityProofDTO } from 'io2p-client'
import type * as Verify from 'io2p-client/verify'

import type { PinStore } from './checkpoint-pin'
import {
  trustCheckpoint,
  type CheckpointDistrust,
  type CheckpointTrustDeps,
  type TrustedCheckpoint,
} from './checkpoint-trust'
import {
  shownDifferences,
  type ShownArea,
  type ShownEntity,
} from './compare-shown'

export type IntegrityEntityKind = 'object' | 'process'

export type IntegrityCheck =
  | ({ outcome: 'verified'; checkpoint: number } & Pick<
      TrustedCheckpoint,
      'since' | 'confirmed' | 'stateProven'
    >)
  | { outcome: 'not-checkpointed' }
  /** The proof is good, but for another version than the one on screen. */
  | { outcome: 'other-version'; shown: number; proven: number }
  /** The proof is good and for this version, but it holds other data than the screen. */
  | { outcome: 'data-differs'; areas: ShownArea[] }
  | CheckpointDistrust

export interface IntegrityCheckDeps extends CheckpointTrustDeps {
  kind: IntegrityEntityKind
  /** The entity as the user sees it: the answer of the detail read, not a new download. */
  shown: ShownEntity
  verify: CheckpointTrustDeps['verify'] &
    Pick<typeof Verify, 'verifyEntityProof'>
  pin: PinStore
  fetchProof: () => Promise<EntityProofDTO>
}

/** Checks the proof, then the checkpoint behind it, then the screen against the proven data. */
export async function checkIntegrity(
  deps: IntegrityCheckDeps
): Promise<IntegrityCheck> {
  const { shown, verify, pin } = deps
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
  const trust = await trustCheckpoint(deps, entity.checkpoint, pin.read())
  if (trust.outcome !== 'trusted') return trust
  pin.write(trust.next)

  if (proof.record.version !== shown.currentVersion) {
    return {
      outcome: 'other-version',
      shown: shown.currentVersion,
      proven: proof.record.version,
    }
  }
  const areas = shownDifferences(shown, proof.view ?? {})
  if (areas.length > 0) return { outcome: 'data-differs', areas }

  const { since, confirmed, stateProven } = trust
  return {
    outcome: 'verified',
    checkpoint: trust.checkpoint.n,
    since,
    confirmed,
    stateProven,
  }
}
