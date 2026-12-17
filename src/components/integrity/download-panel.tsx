'use client'

import { useTranslations } from 'next-intl'
import { Download, Loader2 } from 'lucide-react'

import {
  useDownloadProof,
  type IntegrityEntityKind,
  type ProofRequest,
} from '@/hooks/api/integrity'
import { logger } from '@/lib/observability/logger'
import { Button } from '@/components/ui'

import { ProofNotCheckpointed } from './download-proof'

interface DownloadPanelProps {
  kind: IntegrityEntityKind
  id: string
  /** The checkpointed version on screen; its event proof is the second download. */
  version?: number
}

export function DownloadPanel({ kind, id, version }: DownloadPanelProps) {
  const t = useTranslations('integrity.download')
  const download = useDownloadProof(kind, id)
  const busy = download.isPending ? download.variables?.kind : undefined
  const save = (request: ProofRequest) =>
    download.mutate(request, {
      onError: (err) =>
        logger.warn('integrity_download_failed', {
          err,
          kind,
          proof: request.kind,
        }),
    })

  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={download.isPending}
          onClick={() => save({ kind: 'state' })}
          data-testid="integrity-download-state"
        >
          {busy === 'state' ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Download className="size-4" aria-hidden />
          )}
          {t('state')}
        </Button>
        {version !== undefined && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={download.isPending}
            onClick={() => save({ kind: 'event', version })}
            data-testid="integrity-download-event"
          >
            {busy === 'event' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Download className="size-4" aria-hidden />
            )}
            {t('event', { version })}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('note')}</p>
      {download.isError && (
        <p
          role="alert"
          className="text-destructive"
          data-testid="integrity-download-error"
        >
          {download.error instanceof ProofNotCheckpointed
            ? t('notCheckpointed')
            : t('error')}
        </p>
      )}
    </div>
  )
}
