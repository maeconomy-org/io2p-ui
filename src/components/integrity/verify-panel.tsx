'use client'

import { useTranslations } from 'next-intl'
import {
  CircleAlert,
  Clock,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui'

import type { IntegrityResult, ResultTone } from './integrity-result'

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
}

export function VerifyPanel({ result, isPending, onVerify }: VerifyPanelProps) {
  const t = useTranslations('integrity')
  const text = result && t(result.line.key, result.line.values)
  const tone = result && TONE[result.tone]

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
        <p
          className={cn('flex items-start gap-1.5', tone.className)}
          data-testid="integrity-result"
        >
          <tone.icon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {text}
        </p>
      )}
      <p role="status" className="sr-only">
        {text}
      </p>
    </div>
  )
}
