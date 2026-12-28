/**
 * Verify is only about the screen when the sheet hands the badge the very entity it renders, and
 * a reload must not run over a draft.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'

import { EMPTY_PROCESS_DRAFT } from '@/lib/entity/process'

const badge = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }))
vi.mock('@/components/integrity/integrity-badge', () => ({
  IntegrityBadge: (props: Record<string, unknown>) => {
    badge.props.push(props)
    return null
  },
}))
vi.mock('@/components/entity-sheet/entity-sheet-shell', () => ({
  EntitySheetShell: ({ status }: { status: ReactNode }) => status,
}))

const QUERY = vi.hoisted(() => ({
  data: {
    id: 'id-1',
    name: 'Wall',
    currentVersion: 3,
    properties: [],
    inputs: [],
    outputs: [],
    integrity: { status: 'checkpointed' },
  },
  isLoading: false,
  refetch: () => Promise.resolve(),
}))
const REST = vi.hoisted(() => ({ data: undefined, mutateAsync: () => {} }))
const hooks = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        get: (_t, key) =>
          key === 'then' ? undefined : () => (key === 'useGet' ? QUERY : REST),
      }
    )
)

function useDraftForm() {
  const form = useForm({ defaultValues: EMPTY_PROCESS_DRAFT })
  return { form, submit: vi.fn(), isSubmitting: false }
}
vi.mock('@/components/entity-sheet/hooks/use-entity-form', () => ({
  useEntityForm: () => useDraftForm(),
}))
vi.mock('@/components/entity-sheet/hooks/use-process-form', () => ({
  useProcessForm: () => useDraftForm(),
}))
vi.mock('@/components/entity-sheet/hooks/use-entity-lifecycle', () => ({
  useEntityLifecycle: () => hooks(),
}))
vi.mock('@/components/entity-sheet/hooks/use-sheet-draft', () => ({
  useSheetDraft: () => hooks(),
}))
vi.mock('@/hooks/api/entities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useObjects: () => hooks(),
  useProcesses: () => hooks(),
}))
vi.mock('@/hooks/api/rollup-rules', () => ({ useRollupRules: () => hooks() }))
vi.mock('@/hooks/drafts', () => ({ useObjectDrafts: () => hooks() }))
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ userId: 'u1' }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

import { EntitySheet } from '@/components/entity-sheet/entity-sheet'
import { ProcessSheet } from '@/components/entity-sheet/process-sheet'

beforeEach(() => {
  badge.props.length = 0
})

describe('the integrity badge of a sheet', () => {
  it.each([
    [
      'object',
      () => <EntitySheet open onOpenChange={vi.fn()} entityId="id-1" />,
    ],
    [
      'process',
      () => <ProcessSheet open onOpenChange={vi.fn()} processId="id-1" />,
    ],
  ])('gets the %s on screen and its reload', (kind, sheet) => {
    render(sheet())
    const props = badge.props.at(-1)
    expect(props).toMatchObject({ kind, editing: false })
    expect(props?.entity).toBe(QUERY.data)
    expect(props?.onReload).toBe(QUERY.refetch)
  })

  it('knows that the form holds a draft', () => {
    render(
      <ProcessSheet
        open
        onOpenChange={vi.fn()}
        processId="id-1"
        initialEditing
      />
    )
    expect(badge.props.at(-1)).toMatchObject({ editing: true })
  })
})
