import { describe, it, expect, vi, afterEach } from 'vitest'
import type { EntityProofDTO, EventProofDTO } from 'io2p-client'

import {
  ProofNotCheckpointed,
  proofFile,
  saveJsonFile,
} from '@/components/integrity/download-proof'

import { nodeFileLabel } from '@/components/integrity/node-url'

const NODE = 'node.test'
const CP = { n: 7, treeSize: 90, logRoot: 'aa', stateRoot: 'bb' }
const stateProof = {
  status: 'checkpointed',
  proven: { version: 3, checkpoint: 6 },
  checkpoint: CP,
  record: { version: 3 },
  view: { name: 'Beam' },
  stateProof: { leaf: { key: 'k', recordHash: 'r' }, steps: [] },
} as unknown as EntityProofDTO
const eventProof = {
  status: 'checkpointed',
  event: { entityId: 'id-1', version: 3 },
  checkpoint: CP,
  index: 41,
  proof: ['cc'],
} as unknown as EventProofDTO

describe('proofFile', () => {
  it('names a state proof by node, entity and checkpoint', () => {
    expect(
      proofFile(NODE, 'id-1', { kind: 'state', proof: stateProof }).name
    ).toBe('io2p-proof-node.test-id-1-cp7.json')
  })

  it('names an event proof by node, entity, version and checkpoint', () => {
    expect(
      proofFile(NODE, 'id-1', { kind: 'event', proof: eventProof }).name
    ).toBe('io2p-event-proof-node.test-id-1-v3-cp7.json')
  })

  it.each([
    ['state', stateProof],
    ['event', eventProof],
  ] as const)(
    'saves the %s proof unchanged, with no wrapper',
    (kind, proof) => {
      const { text } = proofFile(NODE, 'id-1', { kind, proof } as never)
      expect(JSON.parse(text)).toEqual(proof)
    }
  )

  it.each([
    { status: 'sealed', checkpoint: CP },
    { status: 'pending' },
    { status: 'checkpointed' },
  ])('refuses a proof with no checkpoint behind it: %j', (proof) => {
    expect(() =>
      proofFile(NODE, 'id-1', {
        kind: 'state',
        proof: proof as EntityProofDTO,
      })
    ).toThrow(ProofNotCheckpointed)
  })
})

describe('nodeFileLabel', () => {
  it.each([
    ['https://node.test/api', 'node.test'],
    ['http://localhost:3001', 'localhost_3001'],
    ['http://[::1]:3001', '_1_3001'],
    ['/core', 'ui.test'],
    ['', 'ui.test'],
    ['http://', 'unknown-node'],
  ])('names %j as %s', (url, label) => {
    expect(nodeFileLabel(url, 'https://ui.test')).toBe(label)
  })
})

describe('saveJsonFile', () => {
  afterEach(() => vi.restoreAllMocks())

  it('saves the text through a blob URL and frees it', async () => {
    let blob: Blob | undefined
    const create = vi.fn((b: Blob) => ((blob = b), 'blob:x'))
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('a.json')
        expect(this.href).toBe('blob:x')
      })

    saveJsonFile('a.json', '{"x":1}\n')

    expect(click).toHaveBeenCalledTimes(1)
    expect(await blob?.text()).toBe('{"x":1}\n')
    expect(blob?.type).toBe('application/json')
    expect(revoke).toHaveBeenCalledWith('blob:x')
  })
})
