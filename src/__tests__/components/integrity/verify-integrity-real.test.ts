// Runs checkIntegrity with the SDK's real verify code over proofs captured from io2p-core
// (fixture copied from io2p-client's verify tests).
import { describe, it, expect, beforeEach } from 'vitest'
import * as verify from 'io2p-client/verify'
import type {
  ConsistencyProofDTO,
  EntityProofDTO,
  EventProofDTO,
  ObjectDTO,
  ProcessDTO,
} from 'io2p-client'

import { checkIntegrity } from '@/components/integrity/verify-integrity'
import { localPinStore } from '@/components/integrity/checkpoint-pin'

import captured from './fixtures/core-proofs.json'

const objectProof = captured.objectProof as unknown as EntityProofDTO
const consistency = captured.consistency as unknown as ConsistencyProofDTO
const checkpoint1 = captured.checkpoints['1']
const checkpoint2 = captured.checkpoints['2']

const PIN_KEY = 'io2p:checkpoint-pin:https://node'
const pinStore = (url: string) =>
  localPinStore(() => localStorage, url, 'https://ui.test')

const shown = {
  id: captured.objectId,
  currentVersion: 4,
  ...captured.objectProof.view,
} as ObjectDTO

function run(proof: EntityProofDTO, entity: ObjectDTO = shown) {
  return checkIntegrity({
    kind: 'object',
    shown: entity,
    verify,
    pin: pinStore('https://node'),
    fetchProof: async () => proof,
    fetchConsistency: async () => consistency,
    // No later checkpoint covers checkpoint 1 in this capture: the node answers `sealed`.
    fetchCheckpointProof: async () =>
      ({ status: 'sealed', event: {} }) as unknown as EventProofDTO,
  })
}

describe('checkIntegrity with real proofs', () => {
  beforeEach(() => localStorage.clear())

  it('remembers checkpoint 2 on the first check, then verifies against it', async () => {
    expect(await run(objectProof)).toEqual({
      outcome: 'verified',
      version: 4,
      checkpoint: 2,
      stateProven: false,
      remembered: true,
    })
    expect(await run(objectProof)).toMatchObject({
      outcome: 'verified',
      since: 2,
    })
  })

  it('goes on from the pin of an earlier release at checkpoint 1', async () => {
    localStorage.setItem(PIN_KEY, JSON.stringify(checkpoint1))
    expect(await run(objectProof)).toEqual({
      outcome: 'verified',
      version: 4,
      checkpoint: 2,
      since: 1,
      stateProven: false,
      stillWaits: 1,
      remembered: true,
    })
    expect(pinStore('https://node').read()).toEqual({
      log: checkpoint2,
      state: { checkpoint: checkpoint1, proven: false },
    })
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
    expect(pinStore('https://node').read()).toBeUndefined()
  })

  it('names what the page shows but the good proof does not hold', async () => {
    expect(await run(objectProof, { ...shown, name: 'Changed' })).toEqual({
      outcome: 'data-differs',
      areas: ['name'],
    })
  })

  it('does not verify a version that the proof is not for', async () => {
    expect(await run(objectProof, { ...shown, currentVersion: 3 })).toEqual({
      outcome: 'other-version',
      shown: 3,
      proven: 4,
    })
  })

  it('verifies a process, and a deleted object, as they are shown', async () => {
    const check = (
      kind: 'object' | 'process',
      proof: typeof captured.processProof | typeof captured.deletedProof,
      id: string
    ) =>
      checkIntegrity({
        kind,
        shown: { id, currentVersion: 3, ...proof.view } as
          ObjectDTO | ProcessDTO,
        verify,
        pin: pinStore(`https://${id}`),
        fetchProof: async () => proof as unknown as EntityProofDTO,
        fetchConsistency: async () => consistency,
        fetchCheckpointProof: async () =>
          ({ status: 'sealed' }) as EventProofDTO,
      })
    const { processProof, processId, deletedProof, deletedId } = captured
    expect(await check('process', processProof, processId)).toMatchObject({
      outcome: 'verified',
    })
    expect(await check('object', deletedProof, deletedId)).toMatchObject({
      outcome: 'verified',
    })
    expect(await check('object', processProof, processId)).toEqual({
      outcome: 'failed',
      reason: 'wrong-entity',
    })
  })

  it('fails when a pinned checkpoint 1 is not a prefix of the log', async () => {
    localStorage.setItem(
      PIN_KEY,
      JSON.stringify({ ...checkpoint1, logRoot: checkpoint2.logRoot })
    )
    expect(await run(objectProof)).toEqual({
      outcome: 'history-differs',
      remembered: 1,
      shown: 2,
    })
  })
})
