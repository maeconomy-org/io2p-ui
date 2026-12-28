'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { TriangleAlert } from 'lucide-react'

import { Button } from '@/components/ui'

interface TrustAgainProps {
  remembered: number
  shown: number
  onTrustAgain: () => void
}

/** Two steps, because it ends the only warning this browser can give about a changed history. */
export function TrustAgain({
  remembered,
  shown,
  onTrustAgain,
}: TrustAgainProps) {
  const t = useTranslations('integrity.trustAgain')
  const warningId = useId()
  const [step, setStep] = useState<'closed' | 'asking' | 'cancelled'>('closed')

  if (step !== 'asking') {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        autoFocus={step === 'cancelled'}
        onClick={() => setStep('asking')}
        data-testid="integrity-trust-again"
      >
        {t('ask')}
      </Button>
    )
  }

  return (
    <div
      role="group"
      aria-label={t('ask')}
      className="space-y-2 rounded-md border border-destructive p-3"
    >
      <p id={warningId} className="flex items-start gap-1.5">
        <TriangleAlert
          className="mt-0.5 size-4 shrink-0 text-destructive"
          aria-hidden
        />
        {t('warning', { remembered, shown })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          autoFocus
          aria-describedby={warningId}
          onClick={() => setStep('cancelled')}
        >
          {t('cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          aria-describedby={warningId}
          onClick={onTrustAgain}
          data-testid="integrity-trust-again-confirm"
        >
          {t('confirm')}
        </Button>
      </div>
    </div>
  )
}
