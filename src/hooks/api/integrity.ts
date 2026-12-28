'use client'

import { useMemo } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { Io2pClient, ReadOptions } from 'io2p-client'

import { localPinStore } from '@/components/integrity/checkpoint-pin'
import {
  sameShown,
  type ShownEntity,
} from '@/components/integrity/compare-shown'
import {
  proofFile,
  saveJsonFile,
  type ProofDownload,
} from '@/components/integrity/download-proof'
import { nodeFileLabel } from '@/components/integrity/node-url'
import {
  checkIntegrity,
  WebCryptoMissing,
  type IntegrityCheck,
  type IntegrityEntityKind,
} from '@/components/integrity/verify-integrity'
import { getCachedConfig } from '@/constants/client'
import { useIomClient } from '@/lib/io2p'
import { logger } from '@/lib/observability/logger'

export type { IntegrityEntityKind }

/** The configured node URL, and the page that a relative or an empty one resolves against. */
const nodeUrl = (): [url: string, page: string] => [
  getCachedConfig()?.coreBaseUrl ?? '',
  window.location.origin,
]

/**
 * The state proof, asked for without file details. An older node adds file sizes and links to the
 * proven data otherwise, so the proof no longer matches its own hash. The SDK sends `query` but
 * does not declare it. Goes away once no supported node adds those details to a proof.
 */
function stateProof(client: Io2pClient, kind: IntegrityEntityKind, id: string) {
  const options = { query: { enrichFiles: false } } as ReadOptions
  const entities = kind === 'object' ? client.objects : client.processes
  return entities.proof(id, options)
}

interface VerifyRequest {
  shown: ShownEntity
  trustAgain: boolean
}

/**
 * "Verify" on an object or process: fetches the proofs and checks them, and the data on screen, in
 * the browser. The verify code (and its CBOR encoder) loads on the first click, not with the sheet.
 *
 * A result belongs to the data it checked: when `shown` changes, the result and a check in flight
 * are gone.
 */
export function useVerifyIntegrity(
  kind: IntegrityEntityKind,
  shown: ShownEntity
) {
  const client = useIomClient()
  const mutation = useMutation<IntegrityCheck, Error, VerifyRequest>({
    mutationFn: async (request) => {
      if (!globalThis.crypto?.subtle) throw new WebCryptoMissing()
      const { id } = request.shown
      const verify = await import('io2p-client/verify')
      return checkIntegrity({
        kind,
        shown: request.shown,
        verify,
        trustAgain: request.trustAgain,
        pin: localPinStore(() => window.localStorage, ...nodeUrl()),
        fetchProof: () => stateProof(client, kind, id),
        fetchConsistency: (from, to) =>
          client.checkpoints.consistency(from, to),
        fetchCheckpointProof: (n, m) =>
          client.checkpoints.proof(n, { checkpoint: m }),
      })
    },
    onError: (err) => logger.warn('integrity_verify_failed', { err, kind }),
  })
  const checked = mutation.variables?.shown
  const current = useMemo(
    () => !!checked && sameShown(checked, shown),
    [checked, shown]
  )
  return {
    run: ({ trustAgain = false }: { trustAgain?: boolean } = {}) =>
      mutation.mutate({ shown, trustAgain }),
    isPending: current && mutation.isPending,
    check: current ? mutation.data : undefined,
    error: current ? mutation.error : null,
  }
}

export type ProofRequest =
  { kind: 'state' } | { kind: 'event'; version: number }

/** "Download proof": saves the proof as the node served it, for an outside verifier. */
export function useDownloadProof(kind: IntegrityEntityKind, id: string) {
  const client = useIomClient()
  return useMutation<string, Error, ProofRequest>({
    mutationFn: async (request) => {
      const entities = kind === 'object' ? client.objects : client.processes
      const download: ProofDownload =
        request.kind === 'state'
          ? { kind: 'state', proof: await stateProof(client, kind, id) }
          : {
              kind: 'event',
              proof: await entities.versionProof(id, request.version),
            }
      const file = proofFile(nodeFileLabel(...nodeUrl()), id, download)
      saveJsonFile(file.name, file.text)
      return file.name
    },
  })
}
