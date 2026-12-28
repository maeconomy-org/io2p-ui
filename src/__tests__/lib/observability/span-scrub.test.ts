// A real tracer, a test exporter at the far end: whatever reaches it is what would leave the process.

import { describe, it, expect, afterEach } from 'vitest'
import { trace } from '@opentelemetry/api'
import { NodeSDK } from '@opentelemetry/sdk-node'

import { ScrubbingSpanExporter } from '@/lib/observability/span-scrub'

type Exported = {
  name: string
  attributes: Record<string, unknown>
  events: { name: string; attributes?: Record<string, unknown> }[]
}

const KEY = 'HERE-KEY-123'
const TOKEN = 'RESET-TOKEN-456'
const EMAIL = 'jan.de.vries@example.nl'

let sdk: NodeSDK | undefined
afterEach(async () => {
  await sdk?.shutdown()
  sdk = undefined
})

async function run(
  work: (tracer: ReturnType<typeof trace.getTracer>) => void
): Promise<Exported[]> {
  const seen: Exported[] = []
  const testExporter = {
    export(spans: Exported[], done: (result: { code: number }) => void): void {
      seen.push(
        ...spans.map((s) => structuredClone(pick(s) as unknown as Exported))
      )
      done({ code: 0 })
    },
    shutdown: () => Promise.resolve(),
    forceFlush: () => Promise.resolve(),
  }
  sdk = new NodeSDK({
    traceExporter: new ScrubbingSpanExporter(
      testExporter as unknown as ConstructorParameters<
        typeof ScrubbingSpanExporter
      >[0]
    ),
  })
  sdk.start()
  work(trace.getTracer('test'))
  await sdk.shutdown()
  sdk = undefined
  trace.disable()
  return seen
}

function pick(s: Exported): Exported {
  return { name: s.name, attributes: s.attributes, events: s.events }
}

describe('ScrubbingSpanExporter', () => {
  it('leaves no key, token, query string or e-mail address in a span', async () => {
    const spans = await run((tracer) => {
      tracer
        .startSpan(
          `fetch GET https://autocomplete.search.hereapi.com/v1/autocomplete?q=ab&apiKey=${KEY}`,
          {
            attributes: {
              'http.url': `https://autocomplete.search.hereapi.com/v1/autocomplete?q=ab&apiKey=${KEY}`,
              'http.target': `/reset-password?token=${TOKEN}`,
              'url.full': `https://app.test/reset-password?token=${TOKEN}`,
              'url.query': `token=${TOKEN}`,
              'user.note': `mail ${EMAIL}`,
              'http.method': 'GET',
              'list.attr': [`/a?token=${TOKEN}`, 'plain'],
            },
          }
        )
        .end()
    })

    expect(spans).toHaveLength(1)
    const serialized = JSON.stringify(spans)
    expect(serialized).not.toContain(KEY)
    expect(serialized).not.toContain(TOKEN)
    expect(serialized).not.toContain(EMAIL)
    expect(serialized).not.toContain('apiKey')
    expect(spans[0]!.name).toBe(
      'fetch GET https://autocomplete.search.hereapi.com/v1/autocomplete'
    )
    expect(spans[0]!.attributes['http.url']).toBe(
      'https://autocomplete.search.hereapi.com/v1/autocomplete'
    )
    expect(spans[0]!.attributes['http.method']).toBe('GET')
    expect(spans[0]!.attributes['list.attr']).toEqual(['/a', 'plain'])
  })

  it('also scrubs span events such as an exception message', async () => {
    const spans = await run((tracer) => {
      const span = tracer.startSpan('GET /x')
      span.addEvent('exception', {
        'exception.message': `failed https://h.test/p?apiKey=${KEY} for ${EMAIL}`,
      })
      span.end()
    })
    const serialized = JSON.stringify(spans)
    expect(serialized).not.toContain(KEY)
    expect(serialized).not.toContain(EMAIL)
    expect(serialized).toContain('https://h.test/p')
  })

  it('sets a query attribute that Next writes after the span has started', async () => {
    const spans = await run((tracer) => {
      const span = tracer.startSpan('GET /reset-password')
      span.setAttribute('http.target', `/reset-password?token=${TOKEN}`)
      span.end()
    })
    expect(spans[0]!.attributes['http.target']).toBe('/reset-password')
  })
})
