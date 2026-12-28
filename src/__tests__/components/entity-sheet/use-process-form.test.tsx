import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ValidationError, type ProcessDTO } from 'io2p-client'

import { MAX_NAME_CHARS } from '@/constants'
import { useProcessForm } from '@/components/entity-sheet/hooks/use-process-form'

const { processUpdate } = vi.hoisted(() => ({ processUpdate: vi.fn() }))

vi.mock('@/lib/io2p', () => ({
  useIomClient: () => ({ processes: { get: vi.fn() }, files: {} }),
}))
vi.mock('@/contexts/upload-queue-context', () => ({
  useOptionalUploadQueue: () => ({ enqueue: vi.fn() }),
}))
vi.mock('@/hooks/api/entities', () => ({
  useProcesses: () => ({
    useCreate: () => ({ mutateAsync: vi.fn() }),
    useUpdate: () => ({ mutateAsync: processUpdate }),
  }),
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(
    QueryClientProvider,
    { client: new QueryClient() },
    children
  )
}

function process(over: Partial<ProcessDTO> = {}): ProcessDTO {
  return {
    id: 'p1',
    name: 'Real Name',
    description: 'desc',
    currentVersion: 1,
    properties: [],
    inputs: [],
    outputs: [],
    ...over,
  } as unknown as ProcessDTO
}

/**
 * Mounts a real input against `register`, the way MetadataFields does. The DOM node is what the
 * regression is about: the sheet opens in edit mode BEFORE the fetch resolves, so the field is
 * already registered when the process lands.
 */
function mountInput(
  form: ReturnType<typeof useProcessForm>['form'],
  name: 'name' | 'description'
) {
  const el = document.createElement('input')
  const field = form.register(name)
  el.name = field.name
  act(() => field.ref(el))
  // React wires `onChange` as a prop, so a bare DOM event would never reach the form.
  const type = (text: string) =>
    act(() => {
      el.value = text
      void field.onChange({ target: el, type: 'change' })
    })
  return { el, type }
}

describe('useProcessForm', () => {
  it('keeps an already-registered field alive when the process arrives late', () => {
    const { result, rerender } = renderHook(
      ({ p }: { p?: ProcessDTO }) => useProcessForm(p),
      { wrapper, initialProps: {} as { p?: ProcessDTO } }
    )

    const { el: name } = mountInput(result.current.form, 'name')
    expect(name.value).toBe('')

    rerender({ p: process() })

    // The load must reach the mounted input, not just the form's internal values — a reset that
    // drops `_fields` leaves this node blank and unable to dirty, which is the bug this pins.
    expect(name.value).toBe('Real Name')
    expect(result.current.form.getValues('name')).toBe('Real Name')
  })

  it('still reports a typed change after the late load', () => {
    const { result, rerender } = renderHook(
      ({ p }: { p?: ProcessDTO }) => useProcessForm(p),
      { wrapper, initialProps: {} as { p?: ProcessDTO } }
    )

    const description = mountInput(result.current.form, 'description')
    rerender({ p: process() })

    description.type('typed')

    expect(result.current.form.getValues('description')).toBe('typed')
    expect(result.current.form.formState.dirtyFields.description).toBe(true)
  })

  it('re-syncs when a different process is loaded', () => {
    const { result, rerender } = renderHook(
      ({ p }: { p?: ProcessDTO }) => useProcessForm(p),
      { wrapper, initialProps: { p: process() } as { p?: ProcessDTO } }
    )

    const { el: name } = mountInput(result.current.form, 'name')
    expect(name.value).toBe('Real Name')

    rerender({ p: process({ id: 'p2', name: 'Second' }) })

    expect(name.value).toBe('Second')
    expect(result.current.form.getValues('name')).toBe('Second')
  })

  it('does not discard a pending edit when the same version is refetched', () => {
    const { result, rerender } = renderHook(
      ({ p }: { p?: ProcessDTO }) => useProcessForm(p),
      { wrapper, initialProps: { p: process() } as { p?: ProcessDTO } }
    )

    const name = mountInput(result.current.form, 'name')
    name.type('Edited')

    // A background refetch hands back a fresh object with the same identity — an upload landing
    // does exactly this, and it must not overwrite what the user is typing.
    rerender({ p: process() })

    expect(result.current.form.getValues('name')).toBe('Edited')
  })

  it('fills a mounted field again when the same version brings other data', () => {
    const { result, rerender } = renderHook(
      ({ p }: { p?: ProcessDTO }) => useProcessForm(p),
      { wrapper, initialProps: { p: process() } as { p?: ProcessDTO } }
    )
    const { el } = mountInput(result.current.form, 'name')
    const truth = process({ name: 'True name' })
    rerender({ p: truth })
    expect(el.value).toBe('True name')
    expect(result.current.loaded).toBe(truth)
  })

  it('holds a new version while the form has unsaved changes, and saves against the old one', async () => {
    processUpdate.mockClear()
    const flows = {
      inputs: [{ id: 'f-in', ref: 'obj-in', properties: [] }],
      outputs: [{ id: 'f-out', ref: 'obj-out', properties: [] }],
    } as unknown as Partial<ProcessDTO>
    const { result, rerender } = renderHook(
      ({ p }: { p?: ProcessDTO }) => useProcessForm(p),
      { wrapper, initialProps: { p: process(flows) } as { p?: ProcessDTO } }
    )
    act(() =>
      result.current.form.setValue('name', 'My edit', { shouldDirty: true })
    )
    rerender({ p: process({ ...flows, name: 'Theirs', currentVersion: 2 }) })
    expect(result.current.form.getValues('name')).toBe('My edit')
    expect(result.current.loaded?.name).toBe('Real Name')

    await act(async () => {
      await result.current.submit()
    })
    expect(processUpdate).toHaveBeenCalledWith({
      id: 'p1',
      body: { name: 'My edit' },
      options: { ifMatch: 1 },
    })
  })

  it('keeps the full text of a rejected save in the form, detail included', async () => {
    processUpdate.mockRejectedValueOnce(
      new ValidationError({
        type: 'about:blank',
        title: 'Unprocessable Entity',
        status: 422,
        detail: 'a flow needs an object',
      })
    )
    const { result } = renderHook(
      () => {
        const r = useProcessForm(
          process({
            inputs: [{ id: 'f-in', ref: 'obj-in', properties: [] }],
            outputs: [{ id: 'f-out', ref: 'obj-out', properties: [] }],
          } as unknown as Partial<ProcessDTO>)
        )
        void r.form.formState.errors
        return r
      },
      { wrapper }
    )

    act(() =>
      result.current.form.setValue('name', 'Renamed', { shouldDirty: true })
    )
    await act(async () => {
      await result.current.submit()
    })

    expect(processUpdate).toHaveBeenCalledTimes(1)
    expect(result.current.form.formState.errors.root?.save?.message).toBe(
      'objects.saveError.invalid:{"detail":"a flow needs an object"}'
    )
  })

  it('refuses a name over the limit without sending it', async () => {
    processUpdate.mockClear()
    const { result } = renderHook(
      () => {
        const r = useProcessForm(
          process({
            inputs: [{ id: 'f-in', ref: 'obj-in', properties: [] }],
            outputs: [{ id: 'f-out', ref: 'obj-out', properties: [] }],
          } as unknown as Partial<ProcessDTO>)
        )
        void r.form.formState.errors
        return r
      },
      { wrapper }
    )

    act(() =>
      result.current.form.setValue('name', 'x'.repeat(MAX_NAME_CHARS + 1), {
        shouldDirty: true,
      })
    )
    await act(async () => {
      await result.current.submit()
    })

    expect(processUpdate).not.toHaveBeenCalled()
    expect(result.current.form.formState.errors.name?.message).toBe(
      'common.nameTooLong'
    )
  })
})
