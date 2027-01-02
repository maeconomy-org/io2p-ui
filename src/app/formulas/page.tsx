'use client'

import { useState, useCallback, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PlusCircle, HelpCircle, FunctionSquare, Share2 } from 'lucide-react'
import dynamic from 'next/dynamic'
import type { FormulaDTO } from 'io2p-client'

import { Button } from '@/components/ui'
import {
  FilterMenu,
  deletedSection,
  ownerSection,
  scopeSection,
  type OwnerFilterValue,
} from '@/components/filters'
import {
  BulkActionBar,
  EntityTable,
  canWriteLibraryItem,
  useEntityListActions,
  useEntityListFilters,
  useEntityListQuery,
  usePageResetting,
} from '@/components/entity-list'
import { DeleteConfirmationDialog } from '@/components/dialogs'
import { useShownSearch } from '@/components/search-highlight'
import { useFormulas } from '@/hooks/api/leaves'
import { useScopePreference } from '@/hooks/ui/use-scope-preference'
import { useAuth, useListSearch } from '@/contexts'
import { SearchFilterNote } from '@/components/global-search/search-filter-note'
import {
  listSearchQuery,
  searchApplies,
  searchKey,
} from '@/components/global-search/search-parser'
import { anchor } from '@/constants'
import { PageHelp } from '@/components/onboarding/page-help'
import {
  TOUR_ACTIONS,
  useTourAction,
} from '@/components/onboarding/use-tour-action'

import {
  buildFormulaColumns,
  type FormulaColumnActions,
} from './components/formula-columns'

const ShareSheet = dynamic(
  () => import('@/components/access').then((mod) => mod.ShareSheet),
  { ssr: false }
)
const LibraryBulkShareSheet = dynamic(
  () => import('@/components/access').then((mod) => mod.LibraryBulkShareSheet),
  { ssr: false }
)
const FormulaSheet = dynamic(
  () =>
    import('@/app/formulas/components/formula-sheet').then(
      (m) => m.FormulaSheet
    ),
  { ssr: false }
)

const FormulaReferenceDialog = dynamic(
  () =>
    import('@/components/dialogs/formula-reference-dialog').then(
      (m) => m.FormulaReferenceDialog
    ),
  { ssr: false }
)

const FORMULA_MESSAGES = {
  deleted: 'formulas.deleted',
  deleteFailed: 'formulas.deleteFailed',
  restored: 'formulas.restored',
  restoreFailed: 'formulas.restoreFailed',
}

type SheetState =
  | { mode: 'create' }
  | { mode: 'duplicate' | 'correction' | 'view'; formula: FormulaDTO }

export default function FormulasPage() {
  const t = useTranslations()

  const [sheet, setSheet] = useState<SheetState | null>(null)
  const [referenceOpen, setReferenceOpen] = useState(false)
  const [owner, setOwner] = useState<OwnerFilterValue>(undefined)
  const [scope, setScope, defaultScope] = useScopePreference('formulaScope')
  const [shareTarget, setShareTarget] = useState<FormulaDTO | null>(null)
  const [bulkShareOpen, setBulkShareOpen] = useState(false)

  const search = useListSearch('formulas')
  const searching = searchApplies(search)
  const { userId } = useAuth()

  const listQuery = useEntityListQuery(
    {},
    { resetPageOn: searchKey(search), pageInUrl: true }
  )
  const { useList, useRemove, useRestore } = useFormulas()
  const removeMutation = useRemove()
  const restoreMutation = useRestore()

  const setPage = listQuery.setPage
  const resetPage = useCallback(() => setPage(1), [setPage])
  const filters = useEntityListFilters(resetPage)
  const pickScope = usePageResetting(setScope, resetPage)
  const pickOwner = usePageResetting(setOwner, resetPage)

  const {
    data: formulasPage,
    error: listError,
    refetch: refetchList,
    isFetching,
    isPlaceholderData,
  } = useList(
    {
      ...listQuery.query,
      size: filters.pageSize,
      scope,
      ...listSearchQuery(search, filters.showDeleted),
      system: owner,
    },
    { keepPreviousData: true }
  )
  const shownSearch = useShownSearch(search?.params.q, isPlaceholderData)

  useTourAction(TOUR_ACTIONS.createFormula, () => setSheet({ mode: 'create' }))
  useTourAction(TOUR_ACTIONS.closeSheet, () => setSheet(null))

  const list = useEntityListActions({
    page: formulasPage,
    remove: removeMutation,
    restore: restoreMutation,
    entityName: 'formula',
    canAct: (row) => canWriteLibraryItem(row, userId),
    messages: FORMULA_MESSAGES,
  })

  const actions: FormulaColumnActions = useMemo(
    () => ({
      onViewDetails: (formula) => setSheet({ mode: 'view', formula }),
      onDuplicate: (formula) => setSheet({ mode: 'duplicate', formula }),
      onCorrect: (formula) => setSheet({ mode: 'correction', formula }),
      onShare: setShareTarget,
      onDelete: list.setToDelete,
      onRestore: list.handleRestore,
    }),
    [list.setToDelete, list.handleRestore]
  )

  const columns = useMemo(
    () => buildFormulaColumns({ t, actions }),
    [t, actions]
  )

  return (
    <>
      <div className="container mx-auto flex-1 p-4">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <h2 className="text-2xl font-semibold">{t('formulas.title')}</h2>
              <PageHelp concept="formula" tour="write-formula" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FilterMenu
                sections={[
                  scopeSection(t, scope, pickScope, defaultScope),
                  ownerSection(t, owner, pickOwner),
                  deletedSection(
                    t,
                    filters.showDeleted,
                    filters.setShowDeleted,
                    search?.params.deleted
                  ),
                ]}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setReferenceOpen(true)}
                {...anchor('formulasReference')}
              >
                <HelpCircle className="mr-2 h-4 w-4" />
                {t('formulas.reference.title')}
              </Button>
              <Button
                size="sm"
                onClick={() => setSheet({ mode: 'create' })}
                {...anchor('formulasCreate')}
              >
                <PlusCircle className="mr-2 h-4 w-4" />
                {t('formulas.create')}
              </Button>
            </div>
          </div>

          <SearchFilterNote search={search} />

          <EntityTable
            error={listError}
            onRetry={() => void refetchList()}
            highlight={shownSearch}
            columns={columns}
            page={formulasPage}
            capped
            requestedPage={listQuery.query.page}
            getRowId={(formula) => formula.id}
            fetching={isFetching}
            sort={listQuery.query.sort}
            onSortChange={listQuery.setSort}
            enableRowSelection
            rowSelection={list.rowSelection}
            onRowSelectionChange={list.setRowSelection}
            onPageChange={listQuery.setPage}
            onPageSizeChange={filters.handlePageSizeChange}
            pageSize={filters.pageSize}
            onRowClick={(formula) => setSheet({ mode: 'view', formula })}
            emptyIcon={
              <FunctionSquare className="h-10 w-10 text-muted-foreground/50" />
            }
            emptyTitle={
              searching ? t('search.noResultsTitle') : t('formulas.empty.title')
            }
            emptyDescription={
              searching
                ? t('search.noResultsDescription')
                : t('formulas.empty.description')
            }
          />
        </div>
      </div>

      {sheet && (
        <FormulaSheet
          open
          onOpenChange={(open) => !open && setSheet(null)}
          mode={sheet.mode}
          formula={sheet.mode === 'create' ? null : sheet.formula}
        />
      )}

      <FormulaReferenceDialog
        open={referenceOpen}
        onOpenChange={setReferenceOpen}
      />

      {shareTarget && (
        <ShareSheet
          open
          onOpenChange={(open) => !open && setShareTarget(null)}
          target={{
            type: 'formula',
            id: shareTarget.id,
            name: shareTarget.name,
          }}
          // Ownership, NOT the permission helper: a library item carries no `permission`, and
          // the helper reads an absent one as unrestricted — it would answer true for a stranger.
          canViewGrants={shareTarget.ownerUserId === userId}
        />
      )}

      <BulkActionBar
        count={list.selectedRows.length}
        onClear={list.clearSelection}
        canDelete={list.anyLive}
        canRestore={list.anyDeleted}
        busy={list.isBusy}
        onDelete={() => list.setConfirmBulk(true)}
        onRestore={() => list.runBulk('restore')}
        actions={[
          {
            key: 'share',
            // A bundle needs `share` on EVERY resource or the node refuses the whole call, so a
            // selection mixing yours with someone else's would fail as a unit.
            label: t('access.share'),
            icon: Share2,
            hidden: list.actionableRows.length === 0,
            actionable: list.actionableRows.length,
            onSelect: () => setBulkShareOpen(true),
          },
        ]}
      />

      {bulkShareOpen && (
        <LibraryBulkShareSheet
          open
          onOpenChange={(open) => !open && setBulkShareOpen(false)}
          resources={list.actionableRows.map((row) => ({
            type: 'formula' as const,
            id: row.id,
            name: row.name,
          }))}
          onDone={list.clearSelection}
        />
      )}

      <DeleteConfirmationDialog
        open={list.confirmBulk}
        onOpenChange={list.setConfirmBulk}
        objectName=""
        title={t('common.bulk.deleteTitle')}
        description={t('common.bulk.deleteDescription', {
          count: list.deletableCount,
        })}
        onDelete={() => list.runBulk('delete')}
      />

      <DeleteConfirmationDialog
        open={!!list.toDelete}
        onOpenChange={(open) => !open && list.setToDelete(null)}
        onDelete={list.confirmDelete}
        objectName={list.toDelete?.name ?? ''}
      />
    </>
  )
}
