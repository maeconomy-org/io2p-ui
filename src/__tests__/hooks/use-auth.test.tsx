import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

import { useAuth, AuthEffects } from '@/contexts/auth-context'

// --- next/navigation ---
const mockReplace = vi.fn()
const mockPush = vi.fn()
let mockPathname = '/'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  usePathname: () => mockPathname,
}))

// --- better-auth client (personal account identity) ---
let sessionState: { data: any; isPending: boolean } = {
  data: null,
  isPending: false,
}
const mockSignInEmail = vi.fn(async (_input?: any) => ({ error: null }) as any)
const mockSignOut = vi.fn()
const mockNotify = vi.fn()
const mockClearCoreToken = vi.fn()

vi.mock('@/lib/auth/client', () => ({
  useSession: () => sessionState,
  clearCoreToken: () => mockClearCoreToken(),
  authClient: {
    signIn: { email: (input: any) => mockSignInEmail(input) },
    signOut: () => mockSignOut(),
    $store: { notify: (signal: string) => mockNotify(signal) },
  },
}))

// --- io2p-client (/me = operational identity) ---
const mockMe = vi.fn(async () => ({
  id: 'core-1',
  email: 'a@b.com',
  identities: [],
}))
vi.mock('@/lib/io2p', () => ({
  useIomClient: () => ({ users: { me: () => mockMe() } }),
}))

// AuthEffects clears legacy drafts — stub it (localStorage-heavy).
vi.mock('@/hooks/drafts/use-object-drafts', () => ({
  clearLegacyDrafts: vi.fn(),
}))

// jsdom's `location` is non-configurable and its assign() throws "not implemented".
const mockAssign = vi.fn()
Object.defineProperty(window, 'location', {
  configurable: true,
  value: { ...window.location, assign: mockAssign },
})

let queryClient: QueryClient
let cancelSpy: ReturnType<typeof vi.spyOn>

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockPathname = '/'
  sessionState = { data: null, isPending: false }
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  cancelSpy = vi.spyOn(queryClient, 'cancelQueries')
})

describe('useAuth', () => {
  it('is unauthenticated with no session', () => {
    const { result } = renderHook(() => useAuth(), { wrapper })
    expect(result.current.isAuthenticated).toBe(false)
    expect(result.current.userId).toBeUndefined()
  })

  it('reflects session loading', () => {
    sessionState = { data: null, isPending: true }
    const { result } = renderHook(() => useAuth(), { wrapper })
    expect(result.current.authLoading).toBe(true)
  })

  it('does not query /me when unauthenticated', () => {
    renderHook(() => useAuth(), { wrapper })
    expect(mockMe).not.toHaveBeenCalled()
  })

  it('exposes account from the session and id from core /me', async () => {
    sessionState = {
      data: { user: { id: 'issuer-1', email: 'a@b.com', name: 'Alice' } },
      isPending: false,
    }
    const { result } = renderHook(() => useAuth(), { wrapper })

    expect(result.current.isAuthenticated).toBe(true)
    // account info is available immediately from the session
    expect(result.current.userInfo?.username).toBe('Alice')
    expect(result.current.userInfo?.identifier).toBe('a@b.com')
    // the operational id comes from /me (core), resolves async
    await waitFor(() => expect(result.current.userId).toBe('core-1'))
    expect(mockMe).toHaveBeenCalled()
    // authLoading only clears once /me resolves too
    await waitFor(() => expect(result.current.authLoading).toBe(false))
  })

  it('logout signs out at the issuer and leaves via a full document load', async () => {
    sessionState = { data: { user: { id: 'issuer-1' } }, isPending: false }
    const { result } = renderHook(() => useAuth(), { wrapper })
    await result.current.logout()
    expect(mockSignOut).toHaveBeenCalled()
    // A client-side push would leave the protected page mounted, and every query
    // on it refetches against the session being torn down.
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockAssign).toHaveBeenCalledWith('/')
  })

  it('does not leave when the issuer refuses the sign-out, and says so', async () => {
    sessionState = { data: { user: { id: 'issuer-1' } }, isPending: false }
    mockSignOut.mockResolvedValueOnce({ error: { status: 429 } })
    const { result } = renderHook(() => useAuth(), { wrapper })

    const signedOut = await result.current.logout()

    expect(signedOut).toBe(false)
    expect(mockAssign).not.toHaveBeenCalled()
  })

  it('keeps the token and the cached data when the sign-out is refused', async () => {
    sessionState = { data: { user: { id: 'issuer-1' } }, isPending: false }
    queryClient.setQueryData(['kept'], 'still here')
    mockSignOut.mockResolvedValueOnce({ error: { status: 503 } })
    const { result } = renderHook(() => useAuth(), { wrapper })

    await result.current.logout()

    expect(mockClearCoreToken).not.toHaveBeenCalled()
    expect(queryClient.getQueryData(['kept'])).toBe('still here')
  })

  it('clears the token and the cache only after the sign-out went through', async () => {
    sessionState = { data: { user: { id: 'issuer-1' } }, isPending: false }
    queryClient.setQueryData(['kept'], 'gone soon')
    mockSignOut.mockResolvedValueOnce({ data: {}, error: null })
    const { result } = renderHook(() => useAuth(), { wrapper })

    await result.current.logout()

    expect(mockClearCoreToken).toHaveBeenCalled()
    expect(queryClient.getQueryData(['kept'])).toBeUndefined()
    expect(mockSignOut.mock.invocationCallOrder[0]).toBeLessThan(
      mockClearCoreToken.mock.invocationCallOrder[0]
    )
  })

  it('reports a sign-out that went through', async () => {
    sessionState = { data: { user: { id: 'issuer-1' } }, isPending: false }
    mockSignOut.mockResolvedValueOnce({ data: { success: true }, error: null })
    const { result } = renderHook(() => useAuth(), { wrapper })

    expect(await result.current.logout()).toBe(true)
  })

  it('logout cancels in-flight queries before dropping the token', async () => {
    sessionState = { data: { user: { id: 'issuer-1' } }, isPending: false }
    const { result } = renderHook(() => useAuth(), { wrapper })
    await result.current.logout()
    expect(cancelSpy).toHaveBeenCalled()
    expect(cancelSpy.mock.invocationCallOrder[0]).toBeLessThan(
      mockClearCoreToken.mock.invocationCallOrder[0]
    )
  })

  it('handleEmailLogin delegates to authClient.signIn.email', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper })
    const res = await result.current.handleEmailLogin('a@b.com', 'pw')
    expect(mockSignInEmail).toHaveBeenCalledWith({
      email: 'a@b.com',
      password: 'pw',
    })
    expect(res.success).toBe(true)
  })

  // The shapes the issuer really sends: a Dutch message for a wrong password,
  // and nothing but a status when the gateway answers for a down issuer.
  it.each([
    [
      'a wrong password',
      {
        status: 401,
        code: 'INVALID_EMAIL_OR_PASSWORD',
        message: 'Ongeldig e-mailadres of wachtwoord',
      },
      'auth.errors.invalidCredentials',
    ],
    [
      'an issuer that is down',
      { status: 503, statusText: 'Service Unavailable' },
      'auth.errors.unavailable',
    ],
  ])(
    'handleEmailLogin names %s by its status and code',
    async (_n, error, key) => {
      mockSignInEmail.mockResolvedValueOnce({ error } as any)
      const { result } = renderHook(() => useAuth(), { wrapper })
      const res = await result.current.handleEmailLogin('a@b.com', 'pw')
      expect(res).toEqual({ success: false, errorKey: key })
    }
  )

  it('handleEmailLogin says sign-in is unavailable when the request never returns', async () => {
    mockSignInEmail.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useAuth(), { wrapper })
    const res = await result.current.handleEmailLogin('a@b.com', 'pw')
    expect(res).toEqual({ success: false, errorKey: 'auth.errors.unavailable' })
  })
})

describe('useAuth — handleAuth (certificate sign-in)', () => {
  const fetchMock = vi.fn()
  const setConfig = (config: Record<string, unknown> | undefined) => {
    ;(window as any).__IOM_CONFIG__ = config
  }

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    setConfig(undefined)
  })

  it('posts to the mTLS host with credentials, not to the auth host', async () => {
    setConfig({
      authBaseUrl: 'https://auth.example.com',
      mtlsBaseUrl: 'https://mtls-auth.example.com',
    })
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }))
    const { result } = renderHook(() => useAuth(), { wrapper })

    const res = await result.current.handleAuth()

    expect(fetchMock).toHaveBeenCalledWith(
      'https://mtls-auth.example.com/api/auth/mtls/login',
      { method: 'POST', credentials: 'include' }
    )
    // Without the signal, useSession stays empty and the guard bounces to '/'.
    expect(mockNotify).toHaveBeenCalledWith('$sessionSignal')
    expect(res.success).toBe(true)
  })

  it('does not call the network when mtlsBaseUrl is unset', async () => {
    setConfig({ authBaseUrl: 'https://auth.example.com' })
    const { result } = renderHook(() => useAuth(), { wrapper })

    const res = await result.current.handleAuth()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(res).toEqual({ success: false, errorKey: 'auth.errors.authFailed' })
  })

  it('fails without a session refresh when the issuer refuses the certificate', async () => {
    setConfig({ mtlsBaseUrl: 'https://mtls-auth.example.com' })
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'certificate not provisioned' }), {
        status: 403,
      })
    )
    const { result } = renderHook(() => useAuth(), { wrapper })

    const res = await result.current.handleAuth()

    expect(res).toEqual({
      success: false,
      errorKey: 'auth.errors.certificateFailed',
    })
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('fails when the TLS handshake or CORS rejects the request', async () => {
    setConfig({ mtlsBaseUrl: 'https://mtls-auth.example.com' })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useAuth(), { wrapper })

    const res = await result.current.handleAuth()

    expect(res).toEqual({ success: false, errorKey: 'auth.errors.authFailed' })
  })
})

describe('AuthEffects when the signed-in user changes', () => {
  const as = (id?: string, isPending = false) => {
    sessionState = {
      data: id ? { user: { id } } : null,
      isPending,
    }
  }

  it('loads a new document when one user is replaced by another', () => {
    mockPathname = '/objects'
    as('a')
    const { rerender } = render(<AuthEffects />, { wrapper })
    expect(mockAssign).not.toHaveBeenCalled()

    as('b')
    rerender(<AuthEffects />)

    expect(mockAssign).toHaveBeenCalledWith('/')
    expect(mockClearCoreToken).toHaveBeenCalled()
  })

  it('loads a new document when the session ends', () => {
    mockPathname = '/objects'
    as('a')
    const { rerender } = render(<AuthEffects />, { wrapper })

    as(undefined)
    rerender(<AuthEffects />)

    expect(mockAssign).toHaveBeenCalledWith('/')
  })

  it('does nothing for the same user across renders', () => {
    mockPathname = '/objects'
    as('a')
    const { rerender } = render(<AuthEffects />, { wrapper })

    as('a')
    rerender(<AuthEffects />)

    expect(mockAssign).not.toHaveBeenCalled()
    expect(mockClearCoreToken).not.toHaveBeenCalled()
  })

  it('does nothing while the session is only being read again', () => {
    mockPathname = '/objects'
    as('a')
    const { rerender } = render(<AuthEffects />, { wrapper })

    as(undefined, true)
    rerender(<AuthEffects />)
    as('a')
    rerender(<AuthEffects />)

    expect(mockAssign).not.toHaveBeenCalled()
  })

  it('does not reload for a first sign-in', () => {
    mockPathname = '/'
    as(undefined)
    const { rerender } = render(<AuthEffects />, { wrapper })

    as('a')
    rerender(<AuthEffects />)

    expect(mockAssign).not.toHaveBeenCalled()
  })
})

describe('AuthEffects', () => {
  it('redirects to / when unauthenticated on a private page', async () => {
    mockPathname = '/objects'
    sessionState = { data: null, isPending: false }
    render(<AuthEffects />, { wrapper })
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/')
    })
  })

  it('does not redirect on a public page', async () => {
    mockPathname = '/'
    sessionState = { data: null, isPending: false }
    render(<AuthEffects />, { wrapper })
    await new Promise((r) => setTimeout(r, 0))
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('does not redirect while the session is still pending', async () => {
    mockPathname = '/objects'
    sessionState = { data: null, isPending: true }
    render(<AuthEffects />, { wrapper })
    await new Promise((r) => setTimeout(r, 0))
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
