'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui'
import { logger } from '@/lib/observability/logger'

interface FilterPanelBoundaryProps {
  id: string
  onError: () => void
  /** Must give the boundary a new `key`: that is what starts it again. */
  onRetry: () => void
  children: React.ReactNode
}

/** Keeps a failed load of the filter panel inside the dialog, away from the page under it. */
export class FilterPanelBoundary extends React.Component<
  FilterPanelBoundaryProps,
  { failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: Error) {
    logger.error('Filter panel failed', { err: error })
    this.props.onError()
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return <LoadFailed id={this.props.id} onRetry={this.props.onRetry} />
  }
}

function LoadFailed({ id, onRetry }: { id: string; onRetry: () => void }) {
  const t = useTranslations()
  return (
    <div id={id} className="flex flex-wrap items-center gap-3 p-4">
      <p role="alert" className="text-sm text-destructive">
        {t('filterPanel.loadFailed')}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  )
}
