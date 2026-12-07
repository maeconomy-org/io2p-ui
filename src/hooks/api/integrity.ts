'use client'

import { useMutation } from '@tanstack/react-query'

import { localPinStore } from '@/components/integrity/checkpoint-pin'
import {
  checkIntegrity,
  type IntegrityCheck,
} from '@/components/integrity/verify-integrity'
import { getCachedConfig } from '@/constants/client'
import { useIomClient } from '@/lib/io2p'

export type IntegrityEntityKind = 'object' | 'process'

/**
 * "Verify" on an object or process: fetches the proofs and checks them in the browser. The
 * verify code (and its CBOR encoder) loads on the first click, not with the sheet.
 */
export function useVerifyIntegrity(kind: IntegrityEntityKind, id: string) {
  const client = useIomClient()
  return useMutation<IntegrityCheck>({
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
  })
}
