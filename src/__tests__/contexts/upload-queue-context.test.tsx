import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import {
  UploadQueueProvider,
  resetUploadQueueSingleton,
  useOptionalUploadEnqueue,
  useUploadQueue,
} from '@/contexts/upload-queue-context'

const upload = vi.fn()
const get = vi.fn()
const client = { files: { upload, get } }

vi.mock('@/lib/io2p', () => ({ useIomClient: () => client }))
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ userId: 'u1' }),
}))
vi.mock('@/constants/client', () => ({ getCachedConfig: () => null }))

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <UploadQueueProvider>{children}</UploadQueueProvider>
    </QueryClientProvider>
  )
}

function enqueueOne(result: { current: ReturnType<typeof useUploadQueue> }) {
  act(() =>
    result.current.enqueue([
      {
        id: 't1',
        fileName: 'a.pdf',
        size: 1,
        file: new File(['x'], 'a.pdf'),
        target: { entityId: 'o1' },
      },
    ])
  )
}

function leavePage(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('UploadQueueProvider', () => {
  beforeEach(() => {
    resetUploadQueueSingleton()
    upload.mockReset()
    get.mockReset()
  })

  it('is not idle while the server checks a file, but lets the page close', async () => {
    upload.mockResolvedValue({ file: { id: 'f1', status: 'verifying' } })
    get.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useUploadQueue(), { wrapper })

    enqueueOne(result)
    await waitFor(() => expect(result.current.summary.verifying).toBe(1))

    expect(result.current.isIdle).toBe(false)
    expect(leavePage()).toBe(false)
  })

  it('guards the page while bytes are still going up', async () => {
    upload.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useUploadQueue(), { wrapper })

    enqueueOne(result)
    await waitFor(() => expect(result.current.summary.uploading).toBe(1))

    expect(result.current.isIdle).toBe(false)
    expect(leavePage()).toBe(true)
  })

  it('does not render a component that only reads enqueue when progress moves', async () => {
    let onProgress: (p: { loaded: number; total: number }) => void = () => {}
    upload.mockImplementation((_f, _t, options) => {
      onProgress = options.onProgress
      return new Promise(() => {})
    })
    let renders = 0
    let enqueue: ReturnType<typeof useOptionalUploadEnqueue> = null
    function Probe() {
      enqueue = useOptionalUploadEnqueue()
      renders += 1
      return null
    }
    render(<Probe />, { wrapper })

    act(() =>
      enqueue?.([
        {
          id: 't1',
          fileName: 'a.pdf',
          size: 1,
          file: new File(['x'], 'a.pdf'),
          target: { entityId: 'o1' },
        },
      ])
    )
    await waitFor(() => expect(upload).toHaveBeenCalled())
    const before = renders

    act(() => onProgress({ loaded: 25, total: 100 }))
    act(() => onProgress({ loaded: 50, total: 100 }))

    expect(renders).toBe(before)
  })

  it('is idle once the checked file is ready', async () => {
    upload.mockResolvedValue({ file: { id: 'f1', status: 'verifying' } })
    get.mockResolvedValue({ status: 'ready' })
    const { result } = renderHook(() => useUploadQueue(), { wrapper })

    enqueueOne(result)
    await waitFor(() => expect(result.current.summary.completed).toBe(1), {
      timeout: 2000,
    })

    expect(result.current.isIdle).toBe(true)
  })
})
