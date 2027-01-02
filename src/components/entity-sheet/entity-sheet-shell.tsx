'use client'

import {
  useEffect,
  useRef,
  useState,
  type FormEventHandler,
  type ReactNode,
} from 'react'
import { AlertCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { UnsavedChangesDialog } from '@/components/drafts/unsaved-changes-dialog'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetDropzone,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui'
import { Alert } from '@/components/ui/alert'
import { useUnits } from '@/hooks/api/leaves'
import { cn } from '@/lib/utils'
import { anchor } from '@/constants'

import { DirtyDot, UnsavedBar } from './sheet-lifecycle-footer'

export interface SheetTab {
  value: string
  label: string
  /** Marks the trigger with a dot when this tab holds edited fields. */
  dirty: boolean
  /**
   * True when this tab holds a field the submit refused. Radix unmounts inactive tab content, so an
   * error raised on a field the user cannot see reads as Save doing nothing — the shell opens the
   * tab instead.
   */
  invalid?: boolean
  /**
   * Plain content, or a render prop receiving `guardUnsaved` — same shape as `footer`, and needed
   * for the same reason: anything inside a tab that LEAVES the sheet (a link out, a route push)
   * throws away unsaved work, and a guard the panel applies but a tab skips is worse than none.
   */
  content: ReactNode | ((guardUnsaved: GuardUnsaved) => ReactNode)
}

export type GuardUnsaved = (proceed: () => void) => void

// Tailwind resolves classes from literal source text, so the column count can't be interpolated.
const TAB_COLUMNS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
}

export interface EntitySheetShellProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Already-resolved heading text; also the accessible description. */
  title: string
  /** Status badges beside the title (deleted, system, …). */
  badges?: ReactNode
  /** Controls beside the title, outside the heading, so they stay out of the sheet's name. */
  status?: ReactNode
  loading: boolean
  /** Drops are only accepted in edit mode. */
  editing: boolean
  isDirty: boolean
  dirtyCount: number
  /**
   * The last failed save, already translated; required so a sheet cannot forget it. Shown above
   * the footer until the next submit (react-hook-form clears `errors.root` there).
   */
  saveError: string | undefined
  /**
   * The save is on its way to the node. The fields then take no text and no files: the write
   * cannot carry what arrives now, and the reload after it would remove it.
   */
  isWriting: boolean
  /** The unsaved changes were made on an older version, so the node will refuse them. */
  hasNewerVersion?: boolean
  /** Omit for an entity that cannot hold files — the dropzone is then not mounted at all. */
  onFiles?: (files: File[]) => void
  onSubmit: FormEventHandler<HTMLFormElement>
  /** Tabbed body (edit/view). Omit for a linear body and pass `children` instead. */
  tabs?: SheetTab[]
  /** Linear body, used when `tabs` is omitted — the create flow. */
  children?: ReactNode
  /**
   * Offered as a third option when closing dirty. Omit on an edit — the entity already exists
   * server-side, so a local draft of it would be a rival copy with no way to say which is newer.
   */
  onSaveDraft?: () => void
  /** Warn in the close dialog that pending file picks cannot be carried into a draft. */
  droppedUploads?: boolean
  /**
   * Receives `guardUnsaved` so footer buttons that throw work away — Cancel, above all — run the
   * same prompt as closing does. A guard the panel applies but the footer skips is worse than none:
   * Escape asks, and the button right next to Save silently discards.
   */
  footer: (guardUnsaved: GuardUnsaved) => ReactNode
}

/**
 * The chrome every entity sheet shares: the sliding panel, header, loading skeleton, whole-sheet
 * dropzone, the single `<form>` that wraps body and footer, and the unsaved-changes strip.
 *
 * What varies between entities is content, so it arrives as slots — `tabs` for the view/edit body,
 * `children` for the linear create body, `footer` for the lifecycle buttons. Tabs are a descriptor
 * list rather than markup so the trigger row, dirty dots and column count stay consistent however
 * many tabs an entity has.
 *
 * Closing with unsaved work confirms first; that guard lives here because the shell owns the panel's
 * open state, and every sheet that forgot it would lose a user's edits silently.
 */
export function EntitySheetShell({
  open,
  onOpenChange,
  title,
  badges,
  status,
  loading,
  editing,
  isDirty,
  dirtyCount,
  onFiles,
  onSubmit,
  tabs,
  children,
  onSaveDraft,
  droppedUploads,
  footer,
  saveError,
  isWriting,
  hasNewerVersion = false,
}: EntitySheetShellProps) {
  const t = useTranslations('objects.detailsSheet')
  const showNewer = hasNewerVersion && !saveError
  // Read here, not in the property row: a plain `5` under Quantity counts as pcs only once the
  // node's count keys arrive, and a row that starts the read previews it unitless first.
  useUnits({ enabled: open })

  // Wrapped in an object because `useState` treats a bare function as a lazy initializer and would
  // call the pending action instead of storing it.
  const [pending, setPending] = useState<{ run: () => void } | null>(null)

  const guardUnsaved = (proceed: () => void) => {
    if (!isDirty) {
      proceed()
      return
    }
    setPending({ run: proceed })
  }

  const resolve = () => {
    const run = pending?.run
    setPending(null)
    run?.()
  }

  const requestClose = () => guardUnsaved(() => onOpenChange(false))

  // A browser drops the focus when it disables the focused control, and a refused save leaves the
  // user in the form.
  const submittedFrom = useRef<Element | null>(null)
  useEffect(() => {
    if (isWriting) return
    const control = submittedFrom.current
    submittedFrom.current = null
    if (
      control instanceof HTMLElement &&
      document.activeElement === document.body
    )
      control.focus()
  }, [isWriting])

  const firstInvalid = tabs?.find((tab) => tab.invalid)?.value
  const [active, setActive] = useState(firstInvalid ?? tabs?.[0]?.value)
  const [shown, setShown] = useState(firstInvalid)

  /**
   * Open the tab holding a refused field, once per refusal.
   *
   * Adjusted DURING render rather than in an effect: an effect would paint the old tab first, and
   * the user would see Save do nothing for a frame before the panel moved. `shown` is what makes it
   * once — the error stands until the field is fixed, and without it every later render would drag
   * the user back off any tab they opened in the meantime.
   */
  if (firstInvalid !== shown) {
    setShown(firstInvalid)
    if (firstInvalid) setActive(firstInvalid)
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : requestClose())}
      >
        <SheetContent
          className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-xl"
          data-testid="entity-sheet"
        >
          <SheetHeader className="border-b px-6 py-4 pr-12">
            <div className="flex items-center gap-2">
              <SheetTitle className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate">{title}</span>
                {badges}
              </SheetTitle>
              {status}
            </div>
            <SheetDescription className="sr-only">{title}</SheetDescription>
          </SheetHeader>

          {loading && (
            <div className="flex-1 space-y-3 px-6 py-6">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-8 w-2/3" />
            </div>
          )}

          {!loading && (
            <MaybeDropzone onFiles={onFiles} editing={editing && !isWriting}>
              <form
                onSubmit={(event) => {
                  submittedFrom.current = document.activeElement
                  onSubmit(event)
                }}
                className="flex min-h-0 flex-1 flex-col"
              >
                {tabs ? (
                  <Tabs
                    value={active ?? tabs[0]?.value}
                    onValueChange={setActive}
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    <div className="px-6 pt-4">
                      <TabsList
                        {...anchor('sheetTabs')}
                        className={cn(
                          'grid w-full',
                          TAB_COLUMNS[tabs.length] ?? 'grid-cols-3'
                        )}
                      >
                        {tabs.map((tab) => (
                          <TabsTrigger
                            key={tab.value}
                            value={tab.value}
                            data-testid={`sheet-tab-${tab.value}`}
                          >
                            {tab.label}
                            <DirtyDot show={tab.dirty} />
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </div>

                    <FieldsBody disabled={isWriting}>
                      {tabs.map((tab) => (
                        <TabsContent
                          key={tab.value}
                          value={tab.value}
                          className="mt-0"
                        >
                          {typeof tab.content === 'function'
                            ? tab.content(guardUnsaved)
                            : tab.content}
                        </TabsContent>
                      ))}
                    </FieldsBody>
                  </Tabs>
                ) : (
                  <FieldsBody disabled={isWriting}>{children}</FieldsBody>
                )}

                {isDirty && <UnsavedBar count={dirtyCount} />}

                <p
                  role="status"
                  className={cn(showNewer && 'border-t px-6 py-2 text-sm')}
                  data-testid="newer-version"
                >
                  {showNewer && t('newerVersion')}
                </p>

                {/* The hooks keep their toast: role="alert" announces only when this mounts, so
                    a second identical failure is announced by the toast's live region alone. */}
                {saveError && (
                  <Alert
                    variant="destructive"
                    className="rounded-none border-x-0 border-b-0 bg-destructive/10 px-6 py-2 text-sm font-medium text-red-700 dark:text-red-400"
                    data-testid="save-error"
                  >
                    {/* Wrapped: Alert positions a direct-child svg absolutely, for a card.
                        red-700 / red-400: --destructive on this tint is about 3.3:1, below 4.5. */}
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
                      <span>{saveError}</span>
                    </div>
                  </Alert>
                )}

                {footer(guardUnsaved)}
              </form>
            </MaybeDropzone>
          )}
        </SheetContent>
      </Sheet>

      <UnsavedChangesDialog
        open={!!pending}
        onOpenChange={(open) => !open && setPending(null)}
        count={dirtyCount}
        onSaveDraft={
          onSaveDraft
            ? () => {
                onSaveDraft()
                resolve()
              }
            : undefined
        }
        onDiscard={resolve}
        droppedUploads={droppedUploads}
      />
    </>
  )
}

/** A fieldset, because it disables every control in it, and `contents`, so it adds no box. */
function FieldsBody({
  disabled,
  children,
}: {
  disabled: boolean
  children: ReactNode
}) {
  return (
    <SheetBody>
      <fieldset role="presentation" className="contents" disabled={disabled}>
        {children}
      </fieldset>
    </SheetBody>
  )
}

/**
 * Wraps the body in a whole-sheet dropzone only when the entity can actually hold files.
 *
 * Templates cannot: io2p routes a file's attach target through the engine registry, which knows only
 * objects and processes, so an upload aimed at a template is rejected. Mounting a dropzone that
 * silently discards what it catches is worse than having none.
 */
function MaybeDropzone({
  onFiles,
  editing,
  children,
}: {
  onFiles?: (files: File[]) => void
  editing: boolean
  children: ReactNode
}) {
  if (!onFiles) return <>{children}</>
  return (
    <SheetDropzone
      onFiles={onFiles}
      disabled={!editing}
      className="flex min-h-0 flex-1 flex-col"
    >
      {children}
    </SheetDropzone>
  )
}
