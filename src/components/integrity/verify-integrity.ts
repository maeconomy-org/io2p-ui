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
  | ({
      outcome: 'verified'
      version: number
      checkpoint: number
      /** False when the browser cannot store the checkpoint, so a later check has less to go on. */
      remembered: boolean
      /** The user made the browser forget an older history for this check. */
      trustedAgain?: boolean
    } & Pick<
      TrustedCheckpoint,
      'since' | 'confirmed' | 'stateProven' | 'stillWaits'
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
  /** Forget what this browser remembers of the node, and start again with this check. */
  trustAgain?: boolean
}

/** Browsers offer Web Crypto only on HTTPS and localhost, and the check cannot hash without it. */
export class WebCryptoMissing extends Error {}

/** A history that differs is an alarm, so a second look at the node and the memory must agree. */
export async function checkIntegrity(
  deps: IntegrityCheckDeps
): Promise<IntegrityCheck> {
  const first = await checkOnce(deps)
  return first.outcome === 'history-differs' ? checkOnce(deps) : first
}

/** Checks the proof, then the checkpoint behind it, then the screen against the proven data. */
async function checkOnce(deps: IntegrityCheckDeps): Promise<IntegrityCheck> {
  const { shown, verify, pin, trustAgain = false } = deps
  // Before the proof: another tab can remember a newer checkpoint while this one loads.
  const memory = trustAgain ? undefined : pin.read()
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
  const trust = await trustCheckpoint(deps, entity.checkpoint, memory)
  if (trust.outcome !== 'trusted') return trust
  const remembered = pin.write(trust.next, { replace: trustAgain })

  if (proof.record.version !== shown.currentVersion) {
    return {
      outcome: 'other-version',
      shown: shown.currentVersion,
      proven: proof.record.version,
    }
  }
  const areas = shownDifferences(shown, proof.view ?? {})
  if (areas.length > 0) return { outcome: 'data-differs', areas }

  const { since, confirmed, stateProven, stillWaits } = trust
  return {
    outcome: 'verified',
    version: shown.currentVersion,
    checkpoint: trust.checkpoint.n,
    since,
    confirmed,
    stateProven,
    stillWaits,
    remembered,
    trustedAgain: deps.trustAgain,
  }
}
