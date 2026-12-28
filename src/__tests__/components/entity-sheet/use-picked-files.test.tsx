/** The queue owns a file from the first save: a later save must not send its bytes again. */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { ObjectDTO, ProcessDTO } from 'io2p-client'

const node = vi.hoisted(() => {
  const resource = () => ({ get: vi.fn(), update: vi.fn() })
  return { objects: resource(), processes: resource() }
})
const enqueue = vi.fn()

vi.mock('@/lib/io2p', () => ({ useIomClient: () => node }))
vi.mock('@/contexts/upload-queue-context', () => ({
  useOptionalUploadQueue: () => ({ enqueue }),
}))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { useEntityForm } from '@/components/entity-sheet/hooks/use-entity-form'
import { useProcessForm } from '@/components/entity-sheet/hooks/use-process-form'

const flow = (id: string) => [{ id, ref: 'obj-1', properties: [] }]
const saved = {
  id: 'id-1',
  name: 'Wall',
  currentVersion: 3,
  properties: [],
  parents: [],
  inputs: flow('in-1'),
  outputs: flow('out-1'),
}
const pick = (localId: string) => ({
  _localId: localId,
  kind: 'upload' as const,
  blob: new File(['x'], `${localId}.pdf`),
})

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  )
}

const useSavedObject = () => useEntityForm(saved as unknown as ObjectDTO)
const useSavedProcess = () => useProcessForm(saved as unknown as ProcessDTO)
type Form = ReturnType<typeof useSavedObject>

describe.each([
  ['object', node.objects, useSavedObject],
  [
    'process',
    node.processes,
    useSavedProcess as unknown as typeof useSavedObject,
  ],
] as const)('the files picked in the %s form', (_kind, resource, useForm) => {
  beforeEach(() => {
    vi.clearAllMocks()
    resource.get.mockResolvedValue(saved)
    resource.update.mockResolvedValue(saved)
  })

  const mount = () => renderHook(useForm, { wrapper }).result
  const setFiles = (form: { current: Form }, ...ids: string[]) =>
    act(() =>
      form.current.form.setValue('files', ids.map(pick), { shouldDirty: true })
    )
  const save = (form: { current: Form }) =>
    act(async () => {
      await form.current.submit()
    })
  const sentNames = () =>
    enqueue.mock.calls.map(([tasks]) =>
      tasks.map((task: { fileName: string }) => task.fileName)
    )

  it('go up once, also when another save follows before they arrive', async () => {
    const form = mount()
    setFiles(form, 'plan')
    await save(form)
    expect(sentNames()).toEqual([['plan.pdf']])
    expect(form.current.form.getValues('files')).toHaveLength(1)

    act(() =>
      form.current.form.setValue('name', 'Renamed', { shouldDirty: true })
    )
    await save(form)
    expect(resource.update).toHaveBeenCalledTimes(1)
    expect(sentNames()).toEqual([['plan.pdf']])
    // The second save has nothing to attach, so it needs no fresh tree either.
    expect(resource.get).toHaveBeenCalledTimes(1)
  })

  it('leave a file that was picked later for its own save', async () => {
    const form = mount()
    setFiles(form, 'plan')
    await save(form)
    setFiles(form, 'plan', 'photo')
    await save(form)
    expect(sentNames()).toEqual([['plan.pdf'], ['photo.pdf']])
  })

  it('go up on the next save when the first one failed', async () => {
    resource.get.mockRejectedValueOnce(new Error('down'))
    const form = mount()
    setFiles(form, 'plan')
    await save(form)
    expect(enqueue).not.toHaveBeenCalled()
    await save(form)
    expect(sentNames()).toEqual([['plan.pdf']])
  })
})
