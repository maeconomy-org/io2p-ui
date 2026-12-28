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

interface VerifyPanelProps {
  result?: IntegrityResult
  isPending: boolean
  onVerify: () => void
  onReload: () => Promise<unknown>
  onTrustAgain: () => void
  /** The form holds a draft: a reload would replace it, and the check does not cover it. */
  editing?: boolean
}

export function VerifyPanel({
  result,
  isPending,
  onVerify,
  onReload,
  onTrustAgain,
  editing = false,
}: VerifyPanelProps) {
  const t = useTranslations('integrity')
  const lineText = useLineText()
  const [reloading, setReloading] = useState(false)
  const lines: ResultLine[] = result
    ? [
        ...result.lines,
        ...(result.reload && editing
          ? [{ key: 'result.finishEditing' } as const]
          : []),
      ]
    : []
  const texts = lines.map((line) => ({ key: line.key, text: lineText(line) }))
  const tone = result && TONE[result.tone]

  const reload = () => {
    setReloading(true)
    void onReload().finally(() => setReloading(false))
  }

  return (
    <div className="space-y-2 border-t pt-3">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={onVerify}
        data-testid="integrity-verify"
      >
        {isPending ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <ShieldCheck className="size-4" aria-hidden />
        )}
        {t('verify')}
      </Button>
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
      <div role="status" className="sr-only">
        {texts.map(({ key, text }) => (
          <p key={key}>{text}</p>
        ))}
      </div>
      {result?.reload && !editing && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={reloading}
          onClick={reload}
          data-testid="integrity-reload"
        >
          <RotateCw
            className={cn('size-4', reloading && 'motion-safe:animate-spin')}
            aria-hidden
          />
          {t('reload')}
        </Button>
      )}
      {result?.history && (
        <TrustAgain {...result.history} onTrustAgain={onTrustAgain} />
      )}
      <NotChecked editing={editing} />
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
