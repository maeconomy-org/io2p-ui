import type { NodeSDKConfiguration } from '@opentelemetry/sdk-node'

import { scrubUrlText } from './redact'

type SpanExporter = NonNullable<NodeSDKConfiguration['traceExporter']>
type Spans = Parameters<SpanExporter['export']>[0]

// Next writes the full URL, query string included, into the span name and into `http.url` /
// `http.target`; some of it is set after the span starts, so only the end of the span is a safe
// place to clean.
const QUERY_ATTRIBUTES = new Set(['url.query', 'http.query'])

function scrubAttributes(attributes: Record<string, unknown> | undefined) {
  if (!attributes) return
  for (const key of Object.keys(attributes)) {
    if (QUERY_ATTRIBUTES.has(key)) {
      delete attributes[key]
      continue
    }
    const value = attributes[key]
    if (typeof value === 'string') {
      attributes[key] = scrubUrlText(value)
    } else if (Array.isArray(value)) {
      attributes[key] = value.map((v) =>
        typeof v === 'string' ? scrubUrlText(v) : v
      )
    }
  }
}

function scrubSpans(spans: Spans): void {
  for (const span of spans) {
    // Mutated in place: a copy of a span instance loses its prototype getters.
    const mutable = span as unknown as {
      name: string
      attributes: Record<string, unknown>
      events?: { name: string; attributes?: Record<string, unknown> }[]
    }
    mutable.name = scrubUrlText(mutable.name)
    scrubAttributes(mutable.attributes)
    for (const event of mutable.events ?? []) scrubAttributes(event.attributes)
  }
}

/** Wraps a span exporter so no query string, fragment or e-mail address leaves in a span. */
export class ScrubbingSpanExporter implements SpanExporter {
  constructor(private readonly inner: SpanExporter) {}

  export(
    spans: Spans,
    resultCallback: Parameters<SpanExporter['export']>[1]
  ): void {
    try {
      scrubSpans(spans)
    } catch {
      // Dropping the batch is safer than exporting spans that could not be cleaned.
      resultCallback({ code: 1 })
      return
    }
    this.inner.export(spans, resultCallback)
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown()
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve()
  }
}
