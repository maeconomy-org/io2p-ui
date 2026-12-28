'use client'

import { useTranslations } from 'next-intl'
import {
  Clock,
  Lock,
  Shield,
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
import { Badge, Popover, PopoverContent, PopoverTrigger } from '@/components/ui'

import type { PageState, ShownEntity } from './compare-shown'
import { DownloadPanel } from './download-panel'
import {
  checkResult,
  errorResult,
  type IntegrityResult,
} from './integrity-result'
import { VerifyPanel } from './verify-panel'

type BadgeLook = IntegrityStatus | 'verified' | 'failed'

const LOOK: Record<BadgeLook, { icon: LucideIcon; className: string }> = {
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
    icon: Shield,
    className:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300',
  },
  verified: {
    icon: ShieldCheck,
    className:
      'border-green-200 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300',
  },
  failed: {
    icon: ShieldAlert,
    className:
      'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300',
  },
}

function badgeLook(
  status: IntegrityStatus,
  result?: IntegrityResult
): BadgeLook {
  if (status !== 'checkpointed') return status
  if (result?.tone === 'good') return 'verified'
  return result?.tone === 'bad' ? 'failed' : status
}

interface IntegrityBadgeProps {
  kind: IntegrityEntityKind
  /** The entity on screen: a check compares the proven data with exactly this. */
  entity: ShownEntity
  integrity: EntityIntegrity
  /** Reads the entity again. */
  onReload: () => Promise<unknown>
  page: PageState
}

/** The integrity status of the version on screen, and the check of it. */
export function IntegrityBadge({
  kind,
  entity,
  integrity,
  onReload,
  page,
}: IntegrityBadgeProps) {
  const t = useTranslations('integrity')
  const verify = useVerifyIntegrity(kind, entity)
  const result = verify.error
    ? errorResult(verify.error)
    : verify.check && checkResult(verify.check, page)
  const checkpointed = integrity.status === 'checkpointed'
  const look = badgeLook(integrity.status, result)
  const { icon: Icon, className } = LOOK[look]
  const label = t(`status.${look}`)

  return (
    <Popover modal>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label={t('badgeLabel', { status: label })}
          data-testid="integrity-badge"
        >
          <Badge variant="outline" className={cn('gap-1', className)}>
            <Icon className="size-3" aria-hidden />
            {label}
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[var(--radix-popover-content-available-height)] w-80 space-y-3 overflow-y-auto text-sm"
      >
        {!(checkpointed && result) && <p>{t(`explain.${integrity.status}`)}</p>}
        {integrity.proven && integrity.status !== 'pending' && (
          <p className="text-muted-foreground">
            {t('recorded', {
              version: integrity.proven.version,
              checkpoint: integrity.proven.checkpoint,
            })}
          </p>
        )}
        {checkpointed && (
          <>
            <VerifyPanel
              result={result}
              isPending={verify.isPending}
              onVerify={() => verify.run()}
              onTrustAgain={() => verify.run({ trustAgain: true })}
              onReload={onReload}
              hasDraft={page === 'draft'}
            />
            <DownloadPanel
              key={entity.currentVersion}
              kind={kind}
              id={entity.id}
              version={integrity.proven?.version}
            />
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
