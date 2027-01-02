import type { EntityProofDTO, EventProofDTO } from 'io2p-client'

export type ProofDownload =
  | { kind: 'state'; proof: EntityProofDTO }
  | { kind: 'event'; proof: EventProofDTO }

/** The version changed after the sheet opened, so no checkpoint proves it yet. */
export class ProofNotCheckpointed extends Error {
  constructor() {
    super('proof-not-checkpointed')
    this.name = 'ProofNotCheckpointed'
  }
}

/**
 * The file an outside verifier loads: the API response unchanged, because the verifier tells the
 * proof kind from its shape. A wrapper object would hide it. The name says which node to compare
 * with: every node has the same checkpoint numbers.
 */
export function proofFile(
  node: string,
  entityId: string,
  download: ProofDownload
): { name: string; text: string } {
  const { proof } = download
  const event = download.kind === 'event' ? download.proof.event : undefined
  if (
    proof.status !== 'checkpointed' ||
    !proof.checkpoint ||
    (download.kind === 'event' && !event)
  ) {
    throw new ProofNotCheckpointed()
  }
  const cp = `cp${proof.checkpoint.n}`
  const name = event
    ? `io2p-event-proof-${node}-${entityId}-v${event.version}-${cp}.json`
    : `io2p-proof-${node}-${entityId}-${cp}.json`
  return { name, text: JSON.stringify(proof, null, 2) + '\n' }
}

export function saveJsonFile(name: string, text: string): void {
  // A blob URL points at the bytes in memory, so the proof never travels in a URL.
  const url = URL.createObjectURL(
    new Blob([text], { type: 'application/json' })
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
