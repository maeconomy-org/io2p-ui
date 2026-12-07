// Runs checkIntegrity with the SDK's real verify code over proofs captured from io2p-core
// (fixture copied from io2p-client's verify tests).
import { describe, it, expect, beforeEach } from 'vitest'
import * as verify from 'io2p-client/verify'
import type {
  ConsistencyProofDTO,
  EntityProofDTO,
  EventProofDTO,
} from 'io2p-client'

import { checkIntegrity } from '@/components/integrity/verify-integrity'
import { localPinStore } from '@/components/integrity/checkpoint-pin'

import captured from './fixtures/core-proofs.json'

const objectProof = captured.objectProof as unknown as EntityProofDTO
const consistency = captured.consistency as unknown as ConsistencyProofDTO
const checkpoint1 = captured.checkpoints['1']
const checkpoint2 = captured.checkpoints['2']

function run(proof: EntityProofDTO) {
  return checkIntegrity({
    entityId: captured.objectId,
    verify,
    pin: localPinStore(localStorage, 'https://node'),
    fetchProof: async () => proof,
    fetchConsistency: async () => consistency,
    // No later checkpoint covers checkpoint 1 in this capture: the node answers `sealed`.
    fetchCheckpointProof: async () =>
      ({ status: 'sealed', event: {} }) as unknown as EventProofDTO,
  })
}

describe('checkIntegrity with real proofs', () => {
  beforeEach(() => localStorage.clear())

  it('pins checkpoint 2 on the first check, then verifies against it', async () => {
    expect(await run(objectProof)).toEqual({
      outcome: 'verified',
      checkpoint: checkpoint2,
      firstUse: true,
    })
    expect(await run(objectProof)).toMatchObject({
      outcome: 'verified',
      firstUse: false,
    })
  })

  it('proves the log from a pin at checkpoint 1 and waits for the state root', async () => {
    localPinStore(localStorage, 'https://node').write(checkpoint1)
    expect(await run(objectProof)).toEqual({
      outcome: 'state-pending',
      checkpoint: checkpoint2,
    })
    expect(localPinStore(localStorage, 'https://node').read()).toEqual(
      checkpoint1
    )
  })

  it('fails on a view the node changed after the checkpoint', async () => {
    const tampered = {
      ...objectProof,
      view: { ...objectProof.view, name: 'Changed' },
    } as EntityProofDTO
    expect(await run(tampered)).toEqual({
      outcome: 'failed',
      reason: 'view-mismatch',
    })
    expect(localPinStore(localStorage, 'https://node').read()).toBeUndefined()
  })

  it('fails when a pinned checkpoint 1 is not a prefix of the log', async () => {
    localPinStore(localStorage, 'https://node').write({
      ...checkpoint1,
      logRoot: checkpoint2.logRoot,
    })
    expect(await run(objectProof)).toEqual({
      outcome: 'failed',
      reason: 'untrusted-checkpoint',
    })
  })
})
