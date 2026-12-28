import { logger } from '@/lib/observability/logger'
import { tripwire } from '@/lib/http/tripwire'
import { checkSimpleRateLimit, getClientIp } from '@/lib/http/rate-limit'
import { addressFetchTimeoutMs } from '@/lib/http/address-config'
import { addressLimits } from '@/lib/http/rate-limit-config'
import { NextRequest, NextResponse } from 'next/server'

const AUTOCOMPLETE_URL =
  'https://autocomplete.search.hereapi.com/v1/autocomplete'
const LOOKUP_URL = 'https://lookup.search.hereapi.com/v1/lookup'

const WINDOW_SECONDS = 60
/** HERE ignores anything longer, and the value is forwarded verbatim. */
const MAX_QUERY_LENGTH = 100

/**
 * Proxy for HERE, so the API key never reaches the client. Two modes:
 *
 * - `?q=` — autocomplete, one request per debounced keystroke.
 * - `?id=` — resolve ONE picked suggestion to its coordinates.
 *
 * They are separate endpoints at HERE, not a flag: `/autocomplete` is tuned for per-keystroke
 * latency and omits geometry entirely (`show=position` is rejected with a 400). The `id` it returns
 * is the handoff token to `/lookup`. So coordinates cost one request per address SELECTED.
 *
 * Serves no private data — HERE's index is public. The thing being protected is the API key's
 * QUOTA, which is why both a per-caller and a global limit sit in front of it.
 */
export async function GET(request: NextRequest) {
  const blocked = tripwire(request)
  if (blocked) return blocked

  // Per IP: generous on purpose, one office NAT is one bucket. The global limit bounds the HERE
  // bill, which N sources would otherwise multiply.
  const limits = addressLimits()
  const ip = getClientIp(request)
  if (
    !checkSimpleRateLimit('address', ip, limits.perIp, WINDOW_SECONDS).allowed
  ) {
    return tooManyRequests()
  }
  if (
    !checkSimpleRateLimit('address-global', '*', limits.global, WINDOW_SECONDS)
      .allowed
  ) {
    logger.warn('address_global_rate_limit', { ip })
    return tooManyRequests()
  }

  const searchParams = request.nextUrl.searchParams
  const id = searchParams.get('id')
  const query = searchParams.get('q')?.slice(0, MAX_QUERY_LENGTH)

  if (!id && (!query || query.length < 2)) {
    return NextResponse.json({ items: [] })
  }

  const apiKey = process.env.HERE_API_KEY
  if (!apiKey) {
    logger.error('HERE_API_KEY not configured')
    return NextResponse.json(
      { error: 'Address service not configured' },
      { status: 500 }
    )
  }

  try {
    const signal = AbortSignal.timeout(addressFetchTimeoutMs())
    if (id) {
      const response = await fetch(
        `${LOOKUP_URL}?id=${encodeURIComponent(id)}&apiKey=${apiKey}`,
        { signal }
      )
      // An error body would otherwise be returned as a successful lookup carrying no position,
      // which the client cannot tell from an address HERE genuinely has no coordinates for.
      if (!response.ok) {
        throw new Error(`HERE lookup responded ${response.status}`)
      }
      const data = await response.json()
      // Narrowed rather than passed through: the contract with the client becomes explicit instead
      // of "whatever HERE sent", and the payload drops the mapView/access/scoring HERE includes.
      return NextResponse.json({
        title: data.title,
        address: data.address,
        position: data.position,
      })
    }

    const response = await fetch(
      `${AUTOCOMPLETE_URL}?q=${encodeURIComponent(query!)}&apiKey=${apiKey}`,
      { signal }
    )
    if (!response.ok) {
      throw new Error(`HERE autocomplete responded ${response.status}`)
    }
    const data = await response.json()
    const items: HereSuggestion[] = Array.isArray(data?.items) ? data.items : []
    return NextResponse.json({ items: items.map(narrowSuggestion) })
  } catch (error) {
    logger.error('HERE API error:', { err: error })
    return NextResponse.json(
      { error: 'Address lookup failed' },
      { status: 500 }
    )
  }
}

interface HereSuggestion {
  id?: string
  title?: string
  address?: Record<string, unknown>
}

const ADDRESS_FIELDS = [
  'label',
  'street',
  'houseNumber',
  'city',
  'postalCode',
  'countryCode',
  'countryName',
  'state',
  'district',
] as const

/** Only what the address picker reads; the rest of HERE's answer stays on the server. */
function narrowSuggestion(item: HereSuggestion) {
  const address = item.address
    ? Object.fromEntries(
        ADDRESS_FIELDS.filter((key) => key in item.address!).map((key) => [
          key,
          item.address![key],
        ])
      )
    : undefined
  return { id: item.id, title: item.title, address }
}

function tooManyRequests(): NextResponse {
  return NextResponse.json(
    { error: 'Too many requests' },
    { status: 429, headers: { 'Retry-After': String(WINDOW_SECONDS) } }
  )
}
