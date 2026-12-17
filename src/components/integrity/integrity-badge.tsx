'use client'

import { useTranslations } from 'next-intl'
import {
  Clock,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import type { EntityIntegrity, IntegrityStatus } from 'io2p-client'

import { cn } from '@/lib/utils'
import {
  useVerifyIntegrity,
  type IntegrityEntityKind,
} from '@/hooks/api/integrity'
import { logger } from '@/lib/observability/logger'
import {
  Badge,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui'

import { DownloadPanel } from './download-panel'
import type { IntegrityCheck } from './verify-integrity'

const STATUS_LOOK: Record<
  IntegrityStatus,
  { icon: LucideIcon; className: string }
> = {
  pending: {
    icon: Clock,
    className:
      'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300',
  },
  sealed: {
    icon: Lock,
    className:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300',
  },
  checkpointed: {
    icon: ShieldCheck,
    className:
      'border-green-200 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300',
  },
}

interface IntegrityBadgeProps {
  kind: IntegrityEntityKind
  id: string
  integrity: EntityIntegrity
}

/**
 * The integrity status of the version on screen. Remount it (`key`) when the version changes:
 * a verify result belongs to the version it checked.
 */
export function IntegrityBadge({ kind, id, integrity }: IntegrityBadgeProps) {
  const t = useTranslations('integrity')
  const { icon: Icon, className } = STATUS_LOOK[integrity.status]
  const label = t(`status.${integrity.status}`)

  return (
    <Popover modal>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="shrink-0 rounded-md"
          aria-label={t('badgeLabel', { status: label })}
          data-testid="integrity-badge"
        >
          <Badge variant="outline" className={cn('gap-1', className)}>
            <Icon className="size-3" aria-hidden />
            {label}
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3 text-sm">
        <p>{t(`explain.${integrity.status}`)}</p>
        {integrity.proven && integrity.status !== 'pending' && (
          <p className="text-muted-foreground">
            {t('proven', {
              version: integrity.proven.version,
              checkpoint: integrity.proven.checkpoint,
            })}
          </p>
        )}
        {integrity.status === 'checkpointed' && (
          <>
            <VerifyPanel kind={kind} id={id} />
            <DownloadPanel
              kind={kind}
              id={id}
              version={integrity.proven?.version}
            />
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

function VerifyPanel({ kind, id }: { kind: IntegrityEntityKind; id: string }) {
  const t = useTranslations('integrity')
  const verify = useVerifyIntegrity(kind, id)
  const line = verify.isError
    ? { tone: 'bad' as const, text: t('result.error') }
    : verify.data
      ? resultLine(verify.data, t)
      : undefined

  return (
    <div className="space-y-2 border-t pt-3">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={verify.isPending}
        onClick={() =>
          verify.mutate(undefined, {
            onError: (err) =>
              logger.warn('integrity_verify_failed', { err, kind }),
          })
        }
        data-testid="integrity-verify"
      >
        {verify.isPending ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <ShieldCheck className="size-4" aria-hidden />
        )}
        {t('verify')}
      </Button>
      <p
        role="status"
        className={cn(
          'flex items-start gap-1.5',
          line?.tone === 'good' && 'text-green-700 dark:text-green-400',
          line?.tone === 'wait' && 'text-muted-foreground',
          line?.tone === 'bad' && 'text-destructive'
        )}
        data-testid="integrity-result"
      >
        {line?.tone === 'good' && (
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        )}
        {line?.tone === 'bad' && (
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        )}
        {line?.text}
      </p>
    </div>
  )
}

function resultLine(
  check: IntegrityCheck,
  t: ReturnType<typeof useTranslations<'integrity'>>
): { tone: 'good' | 'wait' | 'bad'; text: string } {
  switch (check.outcome) {
    case 'verified':
      return {
        tone: 'good',
        text: t(check.firstUse ? 'result.pinned' : 'result.verified', {
          checkpoint: check.checkpoint.n,
        }),
      }
    case 'state-pending':
      return {
        tone: 'wait',
        text: t('result.statePending', { checkpoint: check.checkpoint.n }),
      }
    case 'not-checkpointed':
      return { tone: 'wait', text: t('result.notCheckpointed') }
    case 'failed':
      return {
        tone: 'bad',
        text: t('result.failed', { reason: check.reason }),
      }
  }
}
