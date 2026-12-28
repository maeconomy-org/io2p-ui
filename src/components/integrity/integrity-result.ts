import { iomStatus, isIntegrityMismatch } from '@/lib/io2p-errors'

import type { ShownArea } from './compare-shown'
import type { IntegrityCheck } from './verify-integrity'

/** `error`: nothing was checked, so it says nothing about the data. */
export type ResultTone = 'good' | 'wait' | 'bad' | 'error'

export interface ResultLine {
  key: `result.${string}`
  values?: Record<string, string | number>
  /** Named in the text as `{areas}`. */
  areas?: ShownArea[]
}

export interface IntegrityResult {
  tone: ResultTone
  line: ResultLine
  /** A new read of the data can settle it. */
  reload?: boolean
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
      return {
        tone: 'wait',
        line: { key: 'result.notCheckpointed' },
        reload: true,
      }
    case 'other-version':
      return {
        tone: 'wait',
        line: {
          key:
            check.proven > check.shown
              ? 'result.newerVersion'
              : 'result.olderVersion',
          values: { shown: check.shown, proven: check.proven },
        },
        reload: true,
      }
    case 'data-differs':
      return {
        tone: 'bad',
        line: { key: 'result.dataDiffers', areas: check.areas },
        reload: true,
      }
    case 'failed':
      return {
        tone: 'bad',
        line: { key: 'result.failed', values: { reason: check.reason } },
      }
  }
}
