import { iomStatus, isIntegrityMismatch } from '@/lib/io2p-errors'

import type { PageState, ShownArea } from './compare-shown'
import { WebCryptoMissing, type IntegrityCheck } from './verify-integrity'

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
  /** The verdict first, then what it rests on. */
  lines: ResultLine[]
  /** A new read of the data can settle it. */
  reload?: boolean
  /** The two checkpoints that do not fit; the user may decide to trust the node again. */
  history?: { remembered: number; shown: number }
}

/** Why no proof arrived. `busy` is normal for a few seconds in every checkpoint interval. */
export function proofErrorKind(error: unknown): 'mismatch' | 'busy' | 'error' {
  if (isIntegrityMismatch(error)) return 'mismatch'
  return iomStatus(error) === 503 ? 'busy' : 'error'
}

const ERROR_TONE = { mismatch: 'bad', busy: 'wait', error: 'error' } as const

export function errorResult(error: unknown): IntegrityResult {
  if (error instanceof WebCryptoMissing) {
    return { tone: 'error', lines: [{ key: 'result.needsHttps' }] }
  }
  const kind = proofErrorKind(error)
  return { tone: ERROR_TONE[kind], lines: [{ key: `result.${kind}` }] }
}

/** Good only when the page holds nothing beside the entity that was checked. */
export function checkResult(
  check: IntegrityCheck,
  page: PageState
): IntegrityResult {
  switch (check.outcome) {
    case 'verified':
      return {
        tone: page === 'loaded' ? 'good' : 'wait',
        lines: verifiedLines(check, page),
        reload: page === 'unloaded',
      }
    case 'not-checkpointed':
      return {
        tone: 'wait',
        lines: [{ key: 'result.notCheckpointed' }],
        reload: true,
      }
    case 'other-version':
      return {
        tone: 'wait',
        lines: [
          {
            key:
              check.proven > check.shown
                ? 'result.newerVersion'
                : 'result.olderVersion',
            values: { shown: check.shown, proven: check.proven },
          },
        ],
        reload: true,
      }
    case 'data-differs':
      return {
        tone: 'bad',
        lines: [{ key: 'result.dataDiffers', areas: check.areas }],
        reload: true,
      }
    case 'history-differs':
      return {
        tone: 'bad',
        lines: [
          {
            key: historyKey(check.remembered, check.shown),
            values: { remembered: check.remembered, shown: check.shown },
          },
        ],
        history: { remembered: check.remembered, shown: check.shown },
      }
    case 'failed':
      return { tone: 'bad', lines: [{ key: `result.failed.${check.reason}` }] }
  }
}

function historyKey(remembered: number, shown: number): ResultLine['key'] {
  if (shown < remembered) return 'result.rolledBack'
  return shown === remembered
    ? 'result.otherCheckpoint'
    : 'result.historyDiffers'
}

const VERDICT = {
  loaded: 'result.verified',
  draft: 'result.verifiedNotDraft',
  unloaded: 'result.verifiedNotSave',
} as const

function verifiedLines(
  {
    version,
    checkpoint,
    since,
    confirmed,
    stateProven,
    stillWaits,
    remembered,
    trustedAgain,
  }: Extract<IntegrityCheck, { outcome: 'verified' }>,
  page: PageState
): ResultLine[] {
  const lines: ResultLine[] = [
    { key: VERDICT[page], values: { version, checkpoint } },
  ]
  if (!remembered) lines.push({ key: 'result.notRemembered' })
  if (since === undefined) {
    if (remembered) {
      lines.push({
        key: trustedAgain ? 'result.trustedAgain' : 'result.firstCheck',
      })
    }
  } else if (since === checkpoint) lines.push({ key: 'result.sameCheckpoint' })
  else lines.push({ key: 'result.extends', values: { since } })
  if (confirmed !== undefined) {
    lines.push({ key: 'result.confirmed', values: { confirmed } })
  }
  if (stillWaits !== undefined) {
    lines.push({
      key: 'result.stillWaits',
      values: { waits: stillWaits, newer: checkpoint - stillWaits },
    })
  } else if (!stateProven) {
    lines.push({ key: 'result.stateWaits', values: { checkpoint } })
  }
  return lines
}
