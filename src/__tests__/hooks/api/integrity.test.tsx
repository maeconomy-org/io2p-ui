import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { ObjectDTO } from 'io2p-client'

const CP = { n: 4, treeSize: 50, logRoot: 'aa', stateRoot: 'bb' }

const client = {
  objects: { proof: vi.fn(), versionProof: vi.fn() },
  processes: { proof: vi.fn(), versionProof: vi.fn() },
  checkpoints: { consistency: vi.fn(), proof: vi.fn() },
}
const config = {
  current: { coreBaseUrl: 'https://node.test' } as object | null,
}

vi.mock('@/lib/io2p', () => ({ useIomClient: () => client }))
vi.mock('@/constants/client', () => ({
  getCachedConfig: () => config.current,
}))
vi.mock('io2p-client/verify', () => ({
  verifyEntityProof: vi.fn(async () => ({ ok: true, checkpoint: CP })),
  verifyConsistency: vi.fn(),
  verifyCheckpointProof: vi.fn(async () => ({
    ok: false,
    reason: 'not-checkpointed',
  })),
  sameCheckpoint: vi.fn(() => true),
}))

const saveJsonFile = vi.fn()
vi.mock('@/components/integrity/download-proof', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveJsonFile: (...args: unknown[]) => saveJsonFile(...args),
}))

import { ProofNotCheckpointed } from '@/components/integrity/download-proof'
import { WebCryptoMissing } from '@/components/integrity/verify-integrity'
import { useDownloadProof, useVerifyIntegrity } from '@/hooks/api/integrity'

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

const shown = (over: object = {}) =>
  ({ id: 'id-1', currentVersion: 3, name: 'Wall', ...over }) as ObjectDTO
const proof = (entityType: 'object' | 'process') => ({
  record: { entityType, version: 3 },
  view: { name: 'Wall' },
})

async function runVerify(kind: 'object' | 'process') {
  const { result } = renderHook(() => useVerifyIntegrity(kind, shown()), {
    wrapper,
  })
  act(() => result.current.run())
  await waitFor(() =>
    expect(result.current.check ?? result.current.error).toBeTruthy()
  )
  return result
}

describe('useVerifyIntegrity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    config.current = { coreBaseUrl: 'https://node.test' }
    client.objects.proof.mockResolvedValue(proof('object'))
    client.processes.proof.mockResolvedValue(proof('process'))
  })

  it('proves an object and pins its checkpoint under the core origin', async () => {
    const result = await runVerify('object')
    expect(result.current.check).toEqual({
      outcome: 'verified',
      version: 3,
      checkpoint: 4,
      stateProven: false,
      remembered: true,
      trustedAgain: false,
    })
    expect(client.objects.proof.mock.calls[0]?.[0]).toBe('id-1')
    expect(client.processes.proof).not.toHaveBeenCalled()
    expect(
      JSON.parse(
        localStorage.getItem('io2p:checkpoint-pin:https://node.test') ?? 'null'
      )
    ).toEqual({ log: CP, state: { checkpoint: CP, proven: false } })
    expect(client.checkpoints.proof).toHaveBeenCalledWith(3, { checkpoint: 4 })
  })

  it('asks the process route for a process', async () => {
    await runVerify('process')
    expect(client.processes.proof.mock.calls[0]?.[0]).toBe('id-1')
    expect(client.objects.proof).not.toHaveBeenCalled()
  })

  it('keys the pin on the page origin when no config is cached', async () => {
    config.current = null
    await runVerify('object')
    expect(
      localStorage.getItem(`io2p:checkpoint-pin:${window.location.origin}`)
    ).not.toBeNull()
  })

  it('is pending while the proof loads', async () => {
    let answer: (value: object) => void = () => {}
    client.objects.proof.mockReturnValue(
      new Promise((resolve) => (answer = resolve))
    )
    const { result } = renderHook(() => useVerifyIntegrity('object', shown()), {
      wrapper,
    })
    act(() => result.current.run())
    await waitFor(() => expect(result.current.isPending).toBe(true))
    await act(async () => answer(proof('object')))
    await waitFor(() => expect(result.current.check).toBeDefined())
    expect(result.current.isPending).toBe(false)
  })

  it('forgets the remembered checkpoint only when asked to trust again', async () => {
    const newer = { ...CP, n: 9 }
    const key = 'io2p:checkpoint-pin:https://node.test'
    localStorage.setItem(
      key,
      JSON.stringify({
        log: newer,
        state: { checkpoint: newer, proven: true },
      })
    )
    const { result } = renderHook(() => useVerifyIntegrity('object', shown()), {
      wrapper,
    })
    act(() => result.current.run({ trustAgain: true }))
    await waitFor(() => expect(result.current.check).toBeDefined())
    expect(JSON.parse(localStorage.getItem(key) ?? 'null').log).toEqual(CP)
  })

  it('keeps the result for the same data and drops it when the data changes', async () => {
    const { result, rerender } = renderHook(
      ({ entity }) => useVerifyIntegrity('object', entity),
      { wrapper, initialProps: { entity: shown() } }
    )
    act(() => result.current.run())
    await waitFor(() => expect(result.current.check).toBeDefined())
    rerender({ entity: shown() })
    expect(result.current.check).toBeDefined()
    rerender({ entity: shown({ name: 'Other' }) })
    expect(result.current.check).toBeUndefined()
    expect(result.current.error).toBeNull()
  })

  it('drops a check that is in flight when the data changes', async () => {
    let answer: (value: object) => void = () => {}
    client.objects.proof.mockReturnValue(
      new Promise((resolve) => (answer = resolve))
    )
    const { result, rerender } = renderHook(
      ({ entity }) => useVerifyIntegrity('object', entity),
      { wrapper, initialProps: { entity: shown() } }
    )
    act(() => result.current.run())
    await waitFor(() => expect(result.current.isPending).toBe(true))
    rerender({ entity: shown({ currentVersion: 4 }) })
    expect(result.current.isPending).toBe(false)
    await act(async () => answer(proof('object')))
    expect(result.current.check).toBeUndefined()
  })

  it('asks the node for nothing when the browser has no Web Crypto', async () => {
    vi.stubGlobal('crypto', {})
    try {
      const result = await runVerify('object')
      expect(result.current.error).toBeInstanceOf(WebCryptoMissing)
      expect(client.objects.proof).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reports a failed fetch as an error and pins nothing', async () => {
    client.objects.proof.mockRejectedValue(new Error('503'))
    const result = await runVerify('object')
    expect(result.current.error).toEqual(new Error('503'))
    expect(localStorage.length).toBe(0)
  })
})

describe('useDownloadProof', () => {
  beforeEach(() => vi.clearAllMocks())

  async function runDownload(
    kind: 'object' | 'process',
    request: Parameters<ReturnType<typeof useDownloadProof>['mutate']>[0]
  ) {
    const { result } = renderHook(() => useDownloadProof(kind, 'id-1'), {
      wrapper,
    })
    act(() => result.current.mutate(request))
    await waitFor(() => expect(result.current.isIdle).toBe(false))
    await waitFor(() => expect(result.current.isPending).toBe(false))
    return result
  }

  it('saves the state proof of an object as the node served it', async () => {
    const proof = { status: 'checkpointed', checkpoint: CP, view: { a: 1 } }
    client.objects.proof.mockResolvedValue(proof)
    const result = await runDownload('object', { kind: 'state' })
    expect(client.objects.proof.mock.calls[0]?.[0]).toBe('id-1')
    expect(result.current.data).toBe('io2p-proof-node.test-id-1-cp4.json')
    const [name, text] = saveJsonFile.mock.calls[0] as [string, string]
    expect(name).toBe('io2p-proof-node.test-id-1-cp4.json')
    expect(JSON.parse(text)).toEqual(proof)
  })

  it('saves the event proof of the asked version of a process', async () => {
    client.processes.versionProof.mockResolvedValue({
      status: 'checkpointed',
      checkpoint: CP,
      event: { version: 3 },
    })
    await runDownload('process', { kind: 'event', version: 3 })
    expect(client.processes.versionProof).toHaveBeenCalledWith('id-1', 3)
    expect(client.objects.versionProof).not.toHaveBeenCalled()
    expect(saveJsonFile.mock.calls[0]?.[0]).toBe(
      'io2p-event-proof-node.test-id-1-v3-cp4.json'
    )
  })

  it('saves nothing when the version is no longer checkpointed', async () => {
    client.objects.proof.mockResolvedValue({ status: 'sealed' })
    const result = await runDownload('object', { kind: 'state' })
    expect(result.current.error).toBeInstanceOf(ProofNotCheckpointed)
    expect(saveJsonFile).not.toHaveBeenCalled()
  })
})
