'use client'

import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import {
  CircleAlert,
  Clock,
  Loader2,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui'

import type {
  IntegrityResult,
  ResultLine,
  ResultTone,
} from './integrity-result'
import { NotChecked } from './not-checked'
import { TrustAgain } from './trust-again'

const TONE: Record<ResultTone, { icon: LucideIcon; className: string }> = {
  good: {
    icon: ShieldCheck,
    className: 'text-green-700 dark:text-green-400',
  },
  wait: { icon: Clock, className: 'text-muted-foreground' },
  bad: { icon: ShieldAlert, className: 'text-destructive' },
  error: { icon: CircleAlert, className: 'text-destructive' },
}

const RELOADED = {
  done: 'result.reloaded',
  failed: 'result.reloadFailed',
} as const

export type Reload = () => Promise<{ isError: boolean }>

interface VerifyPanelProps {
  /** False when the node has no proof of this version. */
  available: boolean
  result?: IntegrityResult
  isPending: boolean
  onVerify: () => void
  onReload: Reload
  onTrustAgain: () => void
  /** The check does not cover it, and a reload does not come in before it ends. */
  hasDraft: boolean
}

/** Render it also when no check is available: a reload can end in such a version. */
export function VerifyPanel({
  available,
  result,
  isPending,
  onVerify,
  onReload,
  onTrustAgain,
  hasDraft,
}: VerifyPanelProps) {
  const t = useTranslations('integrity')
  const lineText = useLineText()
  const [reload, setReload] = useState<'running' | keyof typeof RELOADED>()
  const lines: ResultLine[] = result
    ? [
        ...result.lines,
        ...(result.reload && hasDraft
          ? [{ key: 'result.finishEditing' } as const]
          : []),
      ]
    : []
  const texts = lines.map((line) => ({ key: line.key, text: lineText(line) }))
  const reloaded = reload && reload !== 'running' && t(RELOADED[reload])
  const tone = result && TONE[result.tone]

  const verify = () => {
    setReload(undefined)
    onVerify()
  }
  const load = async () => {
    setReload('running')
    const { isError } = await onReload()
    setReload(isError ? 'failed' : 'done')
  }

  return (
    <div className={cn('space-y-2', available && 'border-t pt-3')}>
      {available && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isPending}
          onClick={verify}
          data-testid="integrity-verify"
        >
          {isPending ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <ShieldCheck className="size-4" aria-hidden />
          )}
          {t('verify')}
        </Button>
      )}
      {tone && (
        <div
          className={cn('flex items-start gap-1.5', tone.className)}
          data-testid="integrity-result"
        >
          <tone.icon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1">
            {texts.map(({ key, text }, i) => (
              <p key={key} className={cn(i > 0 && 'text-muted-foreground')}>
                {text}
              </p>
            ))}
          </div>
        </div>
      )}
      {reloaded && (
        <p className="text-muted-foreground" data-testid="integrity-reloaded">
          {reloaded}
        </p>
      )}
      <div role="status" className="sr-only">
        {texts.map(({ key, text }) => (
          <p key={key}>{text}</p>
        ))}
        {reloaded && <p>{reloaded}</p>}
      </div>
      {result?.reload && !hasDraft && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={reload === 'running'}
          onClick={() => void load()}
          data-testid="integrity-reload"
        >
          <RotateCw
            className={cn(
              'size-4',
              reload === 'running' && 'motion-safe:animate-spin'
            )}
            aria-hidden
          />
          {t('reload')}
        </Button>
      )}
      {result?.history && (
        <TrustAgain {...result.history} onTrustAgain={onTrustAgain} />
      )}
      {available && <NotChecked hasDraft={hasDraft} />}
    </div>
  )
}

function useLineText() {
  const t = useTranslations('integrity')
  const format = useFormatter()
  return ({ key, values, areas }: ResultLine) =>
    t(key, {
      ...values,
      areas: format.list((areas ?? []).map((area) => t(`area.${area}`))),
    })
}
