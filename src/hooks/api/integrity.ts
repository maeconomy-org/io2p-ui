'use client'

import { useMutation } from '@tanstack/react-query'

import { localPinStore } from '@/components/integrity/checkpoint-pin'
import {
  proofFile,
  saveJsonFile,
  type ProofDownload,
} from '@/components/integrity/download-proof'
import {
  checkIntegrity,
  type IntegrityCheck,
} from '@/components/integrity/verify-integrity'
import { getCachedConfig } from '@/constants/client'
import { useIomClient } from '@/lib/io2p'
import { logger } from '@/lib/observability/logger'

export type IntegrityEntityKind = 'object' | 'process'

/**
 * "Verify" on an object or process: fetches the proofs and checks them in the browser. The
 * verify code (and its CBOR encoder) loads on the first click, not with the sheet.
 */
export function useVerifyIntegrity(kind: IntegrityEntityKind, id: string) {
  const client = useIomClient()
  const mutation = useMutation<IntegrityCheck>({
    mutationFn: async () => {
      const verify = await import('io2p-client/verify')
      const entities = kind === 'object' ? client.objects : client.processes
      return checkIntegrity({
        entityId: id,
        verify,
        pin: localPinStore(
          window.localStorage,
          getCachedConfig()?.coreBaseUrl ?? window.location.origin
        ),
        fetchProof: () => entities.proof(id),
        fetchConsistency: (from, to) =>
          client.checkpoints.consistency(from, to),
        fetchCheckpointProof: (n, m) =>
          client.checkpoints.proof(n, { checkpoint: m }),
      })
    },
    onError: (err) => logger.warn('integrity_verify_failed', { err, kind }),
  })
  return {
    run: () => mutation.mutate(),
    isPending: mutation.isPending,
    check: mutation.data,
    error: mutation.error,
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
          ? { kind: 'state', proof: await entities.proof(id) }
          : {
              kind: 'event',
              proof: await entities.versionProof(id, request.version),
            }
      const file = proofFile(id, download)
      saveJsonFile(file.name, file.text)
      return file.name
    },
  })
}
