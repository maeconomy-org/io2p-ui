'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  AlertTriangle,
  ChevronRight,
  FunctionSquare,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  TextInitial,
} from 'lucide-react'
import {
  useFieldArray,
  useFormState,
  useWatch,
  type UseFormReturn,
} from 'react-hook-form'
import type { CalcInput, EntityRollupEntry } from 'io2p-client'

import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Label,
} from '@/components/ui'
import { useCountKeys } from '@/hooks/api/leaves'
import { cn } from '@/lib/utils'
import { PropertyNameCombobox } from './property-name-combobox'
import {
  getValuePlaceholder,
  resolvePropertyLabel,
  type PropertyDictionaryLocale,
} from '@/constants/property-dictionary'
import {
  calcFromProvenance,
  type EntityDraft,
  type DraftValue,
  type DraftFile,
} from '@/lib/entity'

import {
  FormulaSelect,
  FormulaBindings,
  unreadableInputNotes,
  type FormulaSibling,
} from './formula-value-editor'
import { FormulaNotes } from './formula-warnings'
import { AttachmentModal, FileList, FilesControl } from '../files'
import { DeletedRow } from './deleted-row'
import { fileBagActions } from './use-file-bag'
import {
  PropertyReadView,
  useValueDisplay,
  useValueText,
} from './property-read-view'
import { fileCount } from './property-values'
import { filterProperties } from './property-find'
import {
  ValueNormalization,
  formulaBoundValueIds,
  multiplierKeysOf,
  ruleKey,
} from './value-normalization'
import {
  draftNum,
  draftQuantityValues,
  resolveQuantity,
  type ResolvedQuantity,
} from './quantity'
import {
  ValueProvenanceDisplay,
  labelForValueId,
  type DerivedValues,
} from './value-provenance'

interface PropertyFieldsProps {
  form: UseFormReturn<EntityDraft>
  editing: boolean
  /**
   * Derived values on the loaded entity, keyed by value id — read-only (editing is phase 2).
   * Presence means "derived"; the payload is the node's evaluation trace, absent on older writes.
   */
  derivedValues: DerivedValues
  /**
   * Subtree totals keyed by RULE ID — one rule per key, per owner. Objects only — templates
   * and process flows have no rollups, and pass nothing.
   */
  rollups?: ReadonlyMap<string, EntityRollupEntry>
  /** Property key → the key its rollup rule multiplies by, both lower case. Objects only. */
  ruleMultipliers?: ReadonlyMap<string, string>
  entityId?: string
  /** Renders a header row (label + Add) instead of a trailing Add button — used by the create shell. */
  label?: string
  /**
   * False for entities io2p cannot attach files to (templates: the attach port routes through the
   * engine registry, which holds only objects and processes). Hides every file affordance rather
   * than offering one that silently drops what it is given.
   */
  allowFiles?: boolean
  /**
   * Where this property bag lives on the draft. Defaults to the entity's own `properties`; a process
   * FLOW passes its own path, which is how one editor serves objects, templates and flows instead of
   * a near-copy per container.
   */
  basePath?: PropertiesPath
  /**
   * False inside a process flow: the list/grid switch is a per-TAB preference, and one toggle per
   * flow row is the same control repeated down the page.
   */
  allowViewToggle?: boolean
  /**
   * Values a formula in this bag may bind to. Defaults to the bag itself. A process overrides it:
   * D76 makes calc siblings span the process's own properties AND every flow, so a flow's formula
   * can read a value from another flow.
   */
  siblingSource?: EntityDraft['properties']
  /** Read view only: show just the properties that hold every word of this text. */
  find?: string
}

/**
 * Every place a property bag can live on the draft. Written out rather than widened to `string` so
 * the nested `${basePath}.${index}.key` paths stay checked.
 */
export type PropertiesPath =
  'properties' | `inputs.${number}.properties` | `outputs.${number}.properties`

/** Where a value's recipe lives on the draft. */
export type CalcPath = `${PropertiesPath}.${number}.values.${number}.calc`

/**
 * Write a value's recipe so that rebinding a variable is never lost.
 *
 * react-hook-form's `deepEqual` skips every key named `ref` (its own field objects keep a DOM ref
 * there), and since 7.7x `setValue` drops a write that `deepEqual` calls unchanged. A binding is
 * `{ var, ref }`, so moving a variable from one value to another changes only `ref`, and the
 * whole-recipe write was silently thrown away. Each `ref` is written again as a string leaf, which
 * the library does compare.
 */
export function setCalc(
  form: UseFormReturn<EntityDraft>,
  path: CalcPath,
  calc: CalcInput
) {
  form.setValue(path, calc, { shouldDirty: true })
  calc.args.forEach((arg, i) => {
    if (arg.ref !== undefined) {
      form.setValue(`${path}.args.${i}.ref`, arg.ref, { shouldDirty: true })
    }
  })
}

// A new value carries a client `ref` so a sibling formula can bind to it (calc arg -> ref).
function newValue(): DraftValue {
  return { data: '', ref: crypto.randomUUID() }
}

/**
 * Text no number can be read from. A leading decimal comma (`,5`), a leading comma after a sign
 * and the typographic minus are numbers a person types, so they are not text here: calling one text
 * would warn about a value the node may read fine.
 */
const readsAsText = (data: string | undefined) => {
  const text = (data ?? '')
    .trim()
    .replace(/^[\u2212\u2013]/, '-')
    .replace(/^([+-]?),/, '$1.')
  return text !== '' && !Number.isFinite(Number.parseFloat(text))
}

/**
 * The values `collectSiblings` leaves out because they hold text, as key → label. A formula bound
 * to one of them is no longer a question the node can answer, so the editor warns instead of
 * saying nothing and storing an error.
 */
export function collectUnreadable(
  properties: EntityDraft['properties'],
  selfKey: string | undefined,
  locale: PropertyDictionaryLocale
): Map<string, string> {
  const out = new Map<string, string>()
  properties.forEach((p) => {
    p.values.forEach((v) => {
      const key = v.id ?? v.ref
      if (!key || key === selfKey || v.calc || v.deleted) return
      if (readsAsText(v.data)) {
        out.set(key, resolvePropertyLabel(p.key, p.label, locale) || '—')
      }
    })
  })
  return out
}

/**
 * Draft values a formula can bind to: key = existing id ?? client ref.
 *
 * Numeric values qualify, and so do EMPTY ones — a template preset applies with its values blank but
 * its formula already bound, and a binding whose target is absent from this list renders as unbound.
 * That made a correctly-applied template look like it had lost its mapping. Values holding actual
 * text stay excluded: a formula computes over numbers, and offering one would only produce NaN.
 */
export function collectSiblings(
  properties: EntityDraft['properties'],
  selfKey: string | undefined,
  locale: PropertyDictionaryLocale,
  derivedValues?: DerivedValues,
  countKeys: ReadonlySet<string> = new Set()
): FormulaSibling[] {
  const out: FormulaSibling[] = []
  properties.forEach((p) => {
    p.values.forEach((v) => {
      const key = v.id ?? v.ref
      // Skips self and a formula being written (`calc` in the draft). A SAVED formula value has no
      // `calc` here and is offered: core chains it, and an unchecked one makes the result unchecked,
      // so its `unitVerified` travels with it into the preview.
      if (!key || key === selfKey || v.calc || v.deleted) return
      if (readsAsText(v.data)) return
      const text = (v.data ?? '').trim()
      // An edited value still carries the number read for its OLD text.
      const current = v.parsedFrom?.trim() === text
      const num = draftNum(v)
      // A plain number typed under a count key is stored as pcs, so the preview reads it so too.
      const unit = current
        ? v.unit
        : num !== undefined && countKeys.has((p.key ?? '').toLowerCase())
          ? 'pcs'
          : undefined
      out.push({
        key,
        // The raw key, never the resolved label — the label is localized and the option's testid is
        // built from this.
        propertyKey: p.key ?? p.label ?? '',
        label: resolvePropertyLabel(p.key, p.label, locale) || '—',
        num,
        unit,
        ruleKey: ruleKey(p.key, p.label),
        ...(v.id &&
          v.calc === undefined &&
          derivedValues?.get(v.id)?.unitVerified === false && {
            unitVerified: false,
          }),
        // Only where there is no number to send instead: the node can read "10 t" and we cannot.
        ...(num === undefined && text !== '' && { data: text }),
      })
    })
  })
  return out
}

export function PropertyFields({
  form,
  editing,
  derivedValues,
  rollups,
  ruleMultipliers,
  entityId,
  label,
  allowFiles = true,
  allowViewToggle = true,
  basePath = 'properties',
  siblingSource,
  find,
}: PropertyFieldsProps) {
  const t = useTranslations()
  const locale = useLocale() as PropertyDictionaryLocale
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: basePath,
  })

  // `useWatch`, NOT `form.watch` — this component receives `form`, it does not own the `useForm`,
  // so a `watch` here subscribes the OWNER and leaves the read view rendering a stale tree until
  // something else happens to re-render it. Declared before the early return so the hook order
  // does not change with `editing`.
  const readProperties = useWatch({ control: form.control, name: basePath })
  const multiplierKeys = useMemo(() => multiplierKeysOf(rollups), [rollups])
  // Once per change of the form, for every key a row needs: its own key when a rule multiplies by
  // it, and the key its own rule multiplies by (for "counted twice").
  const quantities = useMemo(() => {
    const keys = new Set([
      ...multiplierKeys,
      ...(ruleMultipliers?.values() ?? []),
    ])
    return new Map(
      [...keys].map((key) => [
        key,
        resolveQuantity(
          draftQuantityValues(readProperties ?? [], key, derivedValues)
        ),
      ])
    )
  }, [multiplierKeys, ruleMultipliers, readProperties, derivedValues])

  /**
   * Patch one file anywhere under the properties tree, found by its `_localId` (unique across the
   * draft). Soft delete / restore already happened server-side, so this only catches the draft up —
   * `shouldDirty: false` because there is nothing left to save. One walker rather than a per-path
   * setter keeps the read view and the edit rows on identical behaviour.
   */
  const patchFile = (
    localId: string,
    patch: Partial<DraftFile>,
    options?: { dirty?: boolean }
  ) => {
    const apply = (fs?: DraftFile[]) =>
      fs?.map((f) => (f._localId === localId ? { ...f, ...patch } : f))
    form.setValue(
      basePath,
      (form.getValues(basePath) ?? []).map((p) => ({
        ...p,
        files: apply(p.files),
        values: p.values.map((v) => ({ ...v, files: apply(v.files) })),
      })),
      { shouldDirty: options?.dirty ?? false }
    )
  }

  /**
   * Removing a STORED property marks it instead of dropping it, so Save sends a soft delete the
   * server can reverse and the row stays on screen struck-through with a Restore action. A row that
   * was never stored has nothing to preserve, so it just goes.
   */
  const removeProperty = (index: number) => {
    if (form.getValues(`${basePath}.${index}.id`)) {
      form.setValue(`${basePath}.${index}.deleted`, true, { shouldDirty: true })
    } else {
      remove(index)
    }
  }

  const restoreProperty = (index: number) =>
    form.setValue(`${basePath}.${index}.deleted`, false, { shouldDirty: true })

  if (!editing) {
    const all = readProperties ?? []
    const shown = find ? filterProperties(all, find, locale) : all
    // The page says "no match" itself, so an empty list must not add its own "no properties".
    if (find?.trim() && shown.length === 0) return null
    return (
      <PropertyReadView
        properties={shown}
        derivedValues={derivedValues}
        rollups={rollups}
        entityId={entityId}
        onFileChange={patchFile}
        allowFiles={allowFiles}
        allowViewToggle={allowViewToggle}
        // A formula input is named by looking it up here, and a hidden property is still one.
        siblingSource={siblingSource ?? (shown === all ? undefined : all)}
        heading={allowViewToggle ? label : undefined}
      />
    )
  }

  const addProperty = () =>
    // RHF focuses the last registered input of the appended item — the value field — but a new
    // property wants its NAME first. Suppress that and let the row focus its own name input.
    append({ key: '', label: '', values: [newValue()] }, { shouldFocus: false })
  const addButton = (testId: string, className?: string) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      data-testid={testId}
      onClick={addProperty}
    >
      <Plus className="mr-2 h-4 w-4" />
      {t('objects.propertyEditor.addProperty')}
    </Button>
  )

  return (
    <div className="space-y-3">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{label}</h3>
          {addButton('add-property')}
        </div>
      )}
      {fields.map((field, index) => (
        <PropertyRow
          key={field.id}
          form={form}
          index={index}
          derivedValues={derivedValues}
          entityId={entityId}
          onFileChange={patchFile}
          onRemove={() => removeProperty(index)}
          onRestore={() => restoreProperty(index)}
          allowFiles={allowFiles}
          basePath={basePath}
          siblingSource={siblingSource}
          multiplierKeys={multiplierKeys}
          ruleMultipliers={ruleMultipliers}
          quantities={quantities}
        />
      ))}
      {/* A new property lands at the end, so the button that adds the next one sits there too;
          the header one alone meant scrolling up and down for every property. */}
      {!label
        ? addButton('add-property', 'w-full')
        : fields.length > 0 && addButton('add-property-end', 'w-full')}
    </div>
  )
}

// The open-files key for the property's own list; values use their field id.
const PROPERTY_FILES = 'property'

// The modal target within a row: the property itself, or one of its values (by field index).
type ModalTarget = { kind: 'property' } | { kind: 'value'; vIndex: number }

function PropertyRow({
  form,
  index,
  derivedValues,
  entityId,
  onFileChange,
  onRemove,
  onRestore,
  allowFiles,
  basePath,
  siblingSource,
  multiplierKeys,
  ruleMultipliers,
  quantities,
}: {
  form: UseFormReturn<EntityDraft>
  index: number
  derivedValues: DerivedValues
  entityId?: string
  onFileChange: (localId: string, patch: Partial<DraftFile>) => void
  onRemove: () => void
  onRestore: () => void
  allowFiles: boolean
  basePath: PropertiesPath
  siblingSource?: EntityDraft['properties']
  /** Property keys some rollup rule multiplies by — their values are calculation inputs. */
  multiplierKeys: ReadonlySet<string>
  ruleMultipliers?: ReadonlyMap<string, string>
  quantities: ReadonlyMap<string, ResolvedQuantity>
}) {
  const t = useTranslations()
  const locale = useLocale() as PropertyDictionaryLocale
  const countKeys = useCountKeys()
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: `${basePath}.${index}.values`,
  })
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null)
  // The read view's own rule, so a number and an equation's inputs read the same in both modes.
  const displayValue = useValueDisplay(derivedValues)
  // Which file lists are open: the property's own, and each value's by its field id (an index
  // would hand an open list to the next value when one above it is removed).
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const filesId = useId()
  const [confirmDelete, setConfirmDelete] = useState(false)
  // New properties (no key yet) open expanded to edit; loaded ones start collapsed to stay compact.
  const [isNew] = useState(() => !form.getValues(`${basePath}.${index}.key`))
  const [open, setOpen] = useState(isNew)
  /**
   * The key this property was COMMITTED under, for a property that already exists on the node.
   *
   * Read once: it is the baseline a rename is measured against, so re-reading it after the rename
   * would compare the new key with itself and never warn.
   */
  const [committedKey] = useState<string | undefined>(() =>
    form.getValues(`${basePath}.${index}.id`)
      ? form.getValues(`${basePath}.${index}.key`)
      : undefined
  )
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isNew) nameRef.current?.focus()
  }, [isNew])

  /**
   * Leaving formula mode. For a value the server DERIVED, an explicit `null` is what reverts it to
   * authored — `undefined` means "no calc change", which would leave the server recomputing it. For
   * a value that was only ever a draft recipe there is nothing to revert, so undefined is right.
   */
  const clearedCalc = (valueId?: string) =>
    valueId && derivedValues.has(valueId) ? null : undefined

  const boundValueIds = useMemo(
    () => formulaBoundValueIds(derivedValues),
    [derivedValues]
  )

  /**
   * `useWatch`, NOT `form.watch` — this component does not own the `useForm`, it receives it.
   *
   * `form.watch(name)` called in a child only reads: the subscription it registers re-renders the
   * component that CALLED useForm, and this one re-rendered merely because its parent did. That
   * cascade is invisible in development and disappears the moment the row is memoized — which is
   * exactly what the React Compiler does, and it runs in production only. The symptom was that
   * soft-deleting a property did nothing at all in a production build: `setValue` fired, the row
   * never re-rendered, and the struck-through row never appeared.
   *
   * One subscription for the whole row rather than one per field, because the per-value read below
   * sits inside a `.map()` where a hook cannot go.
   */
  /**
   * `useFormState` scoped to this key, NOT `form.formState` — the row receives `form`, so reading
   * the owner's formState subscribes the OWNER and this row would never re-render on the refusal.
   * Same trap `useWatch` avoids for values, one field further along.
   */
  const keyPath = `${basePath}.${index}.key` as const
  const rowFormState = useFormState({ control: form.control, name: keyPath })
  const keyError = form.getFieldState(keyPath, rowFormState).error

  const row = useWatch({ control: form.control, name: `${basePath}.${index}` })
  const ownProperties =
    useWatch({ control: form.control, name: basePath }) ?? []
  // Read mode's own rule for an equation's inputs, so both modes name them alike.
  const textForValue = useValueText(
    siblingSource ?? ownProperties,
    derivedValues
  )

  const propKey = row?.key
  const propLabel = row?.label
  const rowKey = ruleKey(propKey, propLabel)
  // How the node will resolve the quantity under this row's key, and — for "counted twice" — the
  // key this row's rule multiplies by, only when that quantity is one the rule can use.
  const quantity = multiplierKeys.has(rowKey)
    ? quantities.get(rowKey)
    : undefined
  const multipliedBy = ruleMultipliers?.get(rowKey)
  // Refused, the object counts zero times; not yet known, a warning is still worth showing.
  const usable = multipliedBy ? quantities.get(multipliedBy)?.kind : undefined
  const countedBy =
    usable === 'number' || usable === 'pending' ? multipliedBy : undefined
  // One resolved name for the whole row: the collapsed header, the deleted row and the Name field
  // must agree, or expanding a property appears to rename it.
  const displayLabel = resolvePropertyLabel(propKey, propLabel, locale)
  const propDeleted = row?.deleted ?? false
  const valuePlaceholder =
    getValuePlaceholder(propKey, locale) ?? t('objects.propertyEditor.value')
  const propFiles = row?.files ?? []
  const rowValues = row?.values ?? []
  const fileTotal = allowFiles && row ? fileCount(row) : 0
  // A saved formula is not opened for editing, so its inputs are checked here, from its trace.
  const unreadable = collectUnreadable(
    siblingSource ?? ownProperties,
    undefined,
    locale
  )
  const staleInputsOf = (value: DraftValue | undefined) =>
    value?.id && value.calc === undefined
      ? (derivedValues.get(value.id)?.args ?? []).map((arg) =>
          arg.source.kind === 'property'
            ? unreadable.get(arg.source.valueId)
            : undefined
        )
      : []
  const rowHasStaleInput = rowValues.some((v) =>
    staleInputsOf(v).some((label) => !!label)
  )
  // A property worth confirming before delete: it has a name, files, or any non-empty value.
  const hasContent =
    !!propKey ||
    propFiles.length > 0 ||
    rowValues.some(
      (v) => (v.data ?? '').trim() !== '' || (v.files?.length ?? 0) > 0
    )

  // Append files to the current modal target's draft `files` array (nothing uploads — lazy at Save).
  const addFiles = (files: DraftFile[]) => {
    if (!modalTarget) return
    const path =
      modalTarget.kind === 'property'
        ? (`${basePath}.${index}.files` as const)
        : (`${basePath}.${index}.values.${modalTarget.vIndex}.files` as const)
    fileBagActions(form, path).add(files)
    // Open the list it went into, so what was just attached is in view.
    const key =
      modalTarget.kind === 'property'
        ? PROPERTY_FILES
        : fields[modalTarget.vIndex]?.id
    if (key) setOpenFiles((prev) => new Set(prev).add(key))
  }

  const toggleFiles = (key: string) =>
    setOpenFiles((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })

  /**
   * The field's own paperclip is its one files control: with nothing attached it opens the dialog;
   * with files it shows the count and opens the list under the field, which ends with "Attach".
   */
  const fieldFiles = (
    key: string,
    files: DraftFile[],
    label: string,
    attachTestId: string,
    onAttach: () => void
  ) => (
    <FilesControl
      variant="field"
      count={files.length}
      open={openFiles.has(key)}
      onToggle={() => toggleFiles(key)}
      controls={`${filesId}-${key}`}
      label={label}
      onAttach={onAttach}
      attachTestId={attachTestId}
    />
  )

  // A deleted property is shown, never hidden — but it can't be edited until it's restored, so the
  // whole editor collapses to the name plus a way back.
  if (propDeleted) {
    return (
      <DeletedRow
        label={displayLabel || t('objects.propertyEditor.name')}
        onRestore={onRestore}
        testId={`property-deleted-${index}`}
      />
    )
  }

  return (
    <Collapsible
      // Forced open while refused: the name field is INSIDE, so a collapsed row would show the
      // error nowhere and read as Save doing nothing.
      open={open || !!keyError}
      onOpenChange={setOpen}
      className={cn(
        'rounded-md border',
        open && 'shadow-sm',
        keyError && 'border-destructive'
      )}
      data-testid={`property-row-${index}`}
    >
      <div className="flex items-center gap-1 px-3 py-1.5">
        <CollapsibleTrigger
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          data-testid={`property-toggle-${index}`}
        >
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 shrink-0 transition-transform',
              open && 'rotate-90'
            )}
          />
          <span className="truncate text-sm font-medium">
            {displayLabel || (
              <span className="italic text-muted-foreground">
                {t('objects.propertyEditor.namePlaceholder')}
              </span>
            )}
          </span>
          {rowHasStaleInput && (
            <AlertTriangle
              role="img"
              aria-label={t('objects.formulaEditor.inputNotNumberBadge')}
              data-testid={`property-input-warning-${index}`}
              className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-500"
            />
          )}
          {fileTotal > 0 && (
            <Badge
              variant="secondary"
              className="h-4 shrink-0 gap-0.5 px-1 text-[10px]"
            >
              <Paperclip className="h-2.5 w-2.5" />
              {fileTotal}
            </Badge>
          )}
        </CollapsibleTrigger>
        {confirmDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 shrink-0 px-2 text-xs text-destructive hover:text-destructive"
            data-testid={`property-remove-confirm-${index}`}
            onClick={() => {
              setConfirmDelete(false)
              onRemove()
            }}
            onBlur={() => setConfirmDelete(false)}
          >
            {t('common.confirm')}
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            aria-label={t('common.remove')}
            data-testid={`property-remove-${index}`}
            onClick={() => (hasContent ? setConfirmDelete(true) : onRemove())}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <CollapsibleContent className="space-y-3 border-t px-3 py-3">
        <div className="space-y-1.5">
          <Label className={cn(keyError && 'text-destructive')}>
            {t('objects.propertyEditor.name')}
          </Label>
          <div className="flex items-center gap-2">
            {/* One field, attach button inside (same pattern as the value field). */}
            <div className="flex flex-1 items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
              <PropertyNameCombobox
                ref={nameRef}
                className="h-8 border-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                placeholder={t('objects.propertyEditor.namePlaceholder')}
                data-testid={`property-name-${index}`}
                aria-invalid={!!keyError}
                aria-describedby={
                  keyError ? `property-key-error-${index}` : undefined
                }
                /*
                 * The LABEL, not the key — the field is called "Name" and every other surface
                 * (the row header, the read view, the grid) shows the label. Binding it to the key
                 * put `gross-floor-area` under a "Name" heading beside a card reading "Gross floor
                 * area", and typing over it read as renaming when core forbids a re-key.
                 *
                 * Localized through the dictionary for the same reason the read view is: a known
                 * term reads in the viewer's own language on both sides of Edit, so toggling into
                 * edit mode does not rename what the reader was just looking at.
                 */
                value={displayLabel}
                onChange={(key, label) => {
                  form.setValue(`${basePath}.${index}.key`, key, {
                    shouldDirty: true,
                  })
                  form.setValue(`${basePath}.${index}.label`, label, {
                    shouldDirty: true,
                  })
                  // The submit handler REFUSES a nameless property by hand
                  // (`setError`), and `setValue` does not clear a manually set
                  // error. Without this the sheet stays refused after the user
                  // has fixed the name — the save never fires again and the
                  // same toast reappears, with no way out but discarding.
                  if (key.trim() !== '')
                    form.clearErrors(`${basePath}.${index}.key`)
                }}
              />
              {allowFiles &&
                fieldFiles(
                  PROPERTY_FILES,
                  propFiles,
                  t('objects.files.onProperty'),
                  `property-attach-${index}`,
                  () => setModalTarget({ kind: 'property' })
                )}
            </div>
          </div>
          {keyError && (
            <p
              id={`property-key-error-${index}`}
              data-testid={`property-key-error-${index}`}
              role="alert"
              className="text-sm font-medium text-destructive"
            >
              {t(keyError.message || 'common.nameRequired')}
            </p>
          )}
          {committedKey && propKey && propKey !== committedKey && (
            /*
             * A committed property's key is IMMUTABLE — core rejects it in `PropertyUpdateShape`,
             * so `diffProperties` sends the new label and the key stays as authored. Silently that
             * leaves two properties reading alike in the sheet while totalling under different
             * rollup keys, and the renamed one drops out of its parent's total with nothing said.
             */
            <p
              className="text-xs text-amber-600 dark:text-amber-500"
              data-testid={`property-key-locked-${index}`}
            >
              {t('objects.propertyEditor.keyLocked', { key: committedKey })}
            </p>
          )}
          {allowFiles &&
            propFiles.length > 0 &&
            openFiles.has(PROPERTY_FILES) && (
              <FileList
                id={`${filesId}-${PROPERTY_FILES}`}
                files={propFiles}
                entityId={entityId}
                editing
                onRemove={(localId) =>
                  fileBagActions(form, `${basePath}.${index}.files`).remove(
                    localId
                  )
                }
                onChange={onFileChange}
                onAttach={() => setModalTarget({ kind: 'property' })}
              />
            )}
        </div>

        <div className="space-y-1.5">
          <Label>{t('objects.propertyEditor.value')}</Label>
          <div className="space-y-2">
            {fields.map((field, vIndex) => {
              const base = `${basePath}.${index}.values.${vIndex}` as const
              // From the row subscription above — a hook cannot be called inside this map.
              const value = rowValues[vIndex]

              // Same rule as properties: a stored value is marked, a never-stored one just goes.
              if (value?.deleted) {
                return (
                  <DeletedRow
                    key={field.id}
                    label={value.data || t('objects.propertyEditor.value')}
                    testId={`value-deleted-${index}-${vIndex}`}
                    onRestore={() =>
                      form.setValue(`${base}.deleted`, false, {
                        shouldDirty: true,
                      })
                    }
                  />
                )
              }

              // `calc === undefined` means "untouched", `null` means "the user just cleared it".
              // `!value.calc` conflated the two, so switching a server-derived value back to text
              // set null and bounced straight back to this read-only row — the text input never
              // appeared and the switch looked like it did nothing.
              const existingDerived =
                !!value?.id &&
                derivedValues.has(value.id) &&
                value.calc === undefined
              const isFormula = !!value?.calc
              const selfKey = value?.id ?? value?.ref
              const valueFiles = value?.files ?? []

              /**
               * A derived value shows its result until you ask to change it. Editing hydrates the
               * recipe from the trace ON DEMAND rather than at load: putting `calc` into every
               * derived value up front would mark them all dirty and rebind on save, so an untouched
               * object would rewrite formulas it never touched.
               */
              if (existingDerived) {
                const provenance = derivedValues.get(value.id as string)
                const hydration = provenance
                  ? calcFromProvenance(provenance)
                  : null
                const siblings = siblingSource ?? ownProperties
                const rowButtons = (
                  <>
                    {allowFiles && (
                      <FilesControl
                        variant="row"
                        count={valueFiles.length}
                        open={openFiles.has(field.id)}
                        onToggle={() => toggleFiles(field.id)}
                        controls={`${filesId}-${field.id}`}
                        label={t('objects.files.onValue')}
                      />
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      disabled={!hydration?.ok}
                      aria-label={t('objects.formulaEditor.editFormula')}
                      data-testid={`derived-value-edit-${index}-${vIndex}`}
                      title={
                        hydration?.ok || !hydration
                          ? t('objects.formulaEditor.editFormula')
                          : t(`objects.formulaEditor.${hydration.reason}`)
                      }
                      onClick={() =>
                        hydration?.ok &&
                        form.setValue(`${base}.calc`, hydration.calc, {
                          shouldDirty: true,
                        })
                      }
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      aria-label={t('common.remove')}
                      onClick={() =>
                        form.setValue(`${base}.deleted`, true, {
                          shouldDirty: true,
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )
                return (
                  <div key={field.id} className="space-y-1">
                    {/* The read view's own row, so a formula reads the same while editing: the
                        equation on the line and the details opening below it, full width. */}
                    <div
                      className="rounded-md border bg-muted/30 px-3 py-2 text-sm"
                      data-testid={`derived-value-${index}-${vIndex}`}
                    >
                      {provenance && value ? (
                        <ValueProvenanceDisplay
                          provenance={provenance}
                          unit={value.unit}
                          display={displayValue(value)}
                          exact={value.data}
                          labelForValue={(id) =>
                            labelForValueId(siblings, id, locale)
                          }
                          textForValue={textForValue}
                          // The same marks the read view shows, so a refused quantity says so while
                          // it is being edited too.
                          marker={
                            <ValueNormalization
                              value={value}
                              quantity={quantity}
                              usedAsMultiplier={quantity !== undefined}
                              derived
                            />
                          }
                          trailing={rowButtons}
                          multiplier={quantity}
                        />
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate">
                            {value?.data || '—'}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {t('objects.propertyEditor.derived')}
                          </Badge>
                          {rowButtons}
                        </div>
                      )}
                    </div>
                    <FormulaNotes
                      notes={unreadableInputNotes(staleInputsOf(value), t)}
                    />
                    {allowFiles &&
                      valueFiles.length > 0 &&
                      openFiles.has(field.id) && (
                        <FileList
                          id={`${filesId}-${field.id}`}
                          files={valueFiles}
                          entityId={entityId}
                        />
                      )}
                  </div>
                )
              }

              const toggleLabel = isFormula
                ? t('objects.formulaEditor.switchToText')
                : t('objects.formulaEditor.switchToFormula')

              return (
                <div key={field.id} className="space-y-2">
                  <div className="flex items-center gap-2">
                    {/* One field, attach + mode-switch buttons inside (currency-selector pattern). */}
                    <div className="flex flex-1 items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                      {isFormula ? (
                        <FormulaSelect
                          className="h-8 flex-1 border-0 shadow-none focus:ring-0 focus:ring-offset-0"
                          formulaId={value?.calc?.formulaId}
                          onSelect={(formulaId) =>
                            form.setValue(
                              `${base}.calc`,
                              { formulaId, args: [] },
                              { shouldDirty: true }
                            )
                          }
                        />
                      ) : (
                        <input
                          className="h-8 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
                          placeholder={valuePlaceholder}
                          data-testid={`property-value-${index}-${vIndex}`}
                          {...form.register(`${base}.data`)}
                        />
                      )}
                      {allowFiles &&
                        fieldFiles(
                          field.id,
                          valueFiles,
                          t('objects.files.onValue'),
                          `value-attach-${index}-${vIndex}`,
                          () => setModalTarget({ kind: 'value', vIndex })
                        )}
                      <button
                        type="button"
                        onClick={() =>
                          form.setValue(
                            `${base}.calc`,
                            isFormula ? clearedCalc(value?.id) : { args: [] },
                            { shouldDirty: true }
                          )
                        }
                        title={toggleLabel}
                        aria-label={toggleLabel}
                        data-testid={`value-mode-${index}-${vIndex}`}
                        // The MODE, not the icon: an assertion on the lucide glyph breaks when the
                        // icon changes and says nothing about which mode the value is actually in.
                        data-mode={isFormula ? 'formula' : 'text'}
                        className={cn(
                          'flex h-8 shrink-0 items-center border-l px-2.5 text-muted-foreground transition-colors hover:text-foreground',
                          isFormula && 'text-primary'
                        )}
                      >
                        {isFormula ? (
                          <TextInitial className="h-4 w-4" />
                        ) : (
                          <FunctionSquare className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {value && !isFormula && (
                      <ValueNormalization
                        value={value}
                        usedInFormula={
                          !!value.id && boundValueIds.has(value.id)
                        }
                        quantity={quantity}
                        usedAsMultiplier={quantity !== undefined}
                      />
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      aria-label={t('common.remove')}
                      data-testid={`value-remove-${index}-${vIndex}`}
                      onClick={() =>
                        value?.id
                          ? form.setValue(`${base}.deleted`, true, {
                              shouldDirty: true,
                            })
                          : remove(vIndex)
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {isFormula && value?.calc?.formulaId && (
                    <FormulaBindings
                      calc={value.calc}
                      siblings={collectSiblings(
                        siblingSource ?? ownProperties,
                        selfKey,
                        locale,
                        derivedValues,
                        countKeys
                      )}
                      unreadable={collectUnreadable(
                        siblingSource ?? ownProperties,
                        selfKey,
                        locale
                      )}
                      onChange={(calc) => setCalc(form, `${base}.calc`, calc)}
                      countedBy={countedBy}
                    />
                  )}
                  {allowFiles &&
                    valueFiles.length > 0 &&
                    openFiles.has(field.id) && (
                      <FileList
                        id={`${filesId}-${field.id}`}
                        files={valueFiles}
                        entityId={entityId}
                        editing
                        onRemove={(localId) =>
                          fileBagActions(form, `${base}.files`).remove(localId)
                        }
                        onChange={onFileChange}
                        onAttach={() =>
                          setModalTarget({ kind: 'value', vIndex })
                        }
                      />
                    )}
                </div>
              )
            })}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={`property-add-value-${index}`}
              onClick={() => append(newValue())}
            >
              <Plus className="mr-2 h-4 w-4" />
              {t('objects.propertyEditor.addValue')}
            </Button>
          </div>
        </div>
      </CollapsibleContent>

      {allowFiles && (
        <AttachmentModal
          open={modalTarget !== null}
          onOpenChange={(next) => !next && setModalTarget(null)}
          onAdd={addFiles}
        />
      )}
    </Collapsible>
  )
}
