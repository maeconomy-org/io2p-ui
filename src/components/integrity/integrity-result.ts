import { iomStatus, isIntegrityMismatch } from '@/lib/io2p-errors'

import type { IntegrityCheck } from './verify-integrity'

/** `error`: nothing was checked, so it says nothing about the data. */
export type ResultTone = 'good' | 'wait' | 'bad' | 'error'

export interface ResultLine {
  key: `result.${string}`
  values?: Record<string, string | number>
}

export interface IntegrityResult {
  tone: ResultTone
  line: ResultLine
}

/** Why no proof arrived. `busy` is normal for a few seconds in every checkpoint interval. */
export function proofErrorKind(error: unknown): 'mismatch' | 'busy' | 'error' {
  if (isIntegrityMismatch(error)) return 'mismatch'
  return iomStatus(error) === 503 ? 'busy' : 'error'
}

const ERROR_TONE = { mismatch: 'bad', busy: 'wait', error: 'error' } as const

export function errorResult(error: unknown): IntegrityResult {
  const kind = proofErrorKind(error)
  return { tone: ERROR_TONE[kind], line: { key: `result.${kind}` } }
}

export function checkResult(check: IntegrityCheck): IntegrityResult {
  switch (check.outcome) {
    case 'verified':
      return {
        tone: 'good',
        line: {
          key: check.firstUse ? 'result.pinned' : 'result.verified',
          values: { checkpoint: check.checkpoint.n },
        },
      }
    case 'state-pending':
      return {
        tone: 'wait',
        line: {
          key: 'result.statePending',
          values: { checkpoint: check.checkpoint.n },
        },
      }
    case 'not-checkpointed':
      return { tone: 'wait', line: { key: 'result.notCheckpointed' } }
    case 'failed':
      return {
        tone: 'bad',
        line: { key: 'result.failed', values: { reason: check.reason } },
      }
  }
}
