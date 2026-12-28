'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { PreviewFormulaInput } from 'io2p-client'

import { Input, Label } from '@/components/ui'
import { useFormulas } from '@/hooks/api/leaves'
import { variablesOf } from '@/lib/formula-expression'
import { calcErrorText } from '@/components/entity-sheet/fields/value-provenance'
import {
  FormulaNotes,
  useWarningNotes,
} from '@/components/entity-sheet/fields/formula-warnings'

const SETTLE_MS = 400

/** `2,5` and `2.5` both read as 2.5; anything else that is not a finite number is `undefined`. */
function sampleNumber(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.')
  if (normalized === '') return undefined
  const value = Number(normalized)
  return Number.isFinite(value) ? value : undefined
}

function variablesIfValid(expression: string): string[] | undefined {
  if (expression.trim() === '') return undefined
  try {
    return variablesOf(expression)
  } catch {
    return undefined
  }
}

/**
 * A sample computation under the expression field, while the formula can still change. The node
 * does the arithmetic and the unit check through its preview route; nothing is computed here and
 * nothing is saved.
 */
export function FormulaTryOut({
  expression,
  unit,
}: {
  expression: string
  unit: string
}) {
  const variables = useMemo(() => variablesIfValid(expression), [expression])
  if (!variables) return null
  // Keyed by the variable list, so the samples start again at 1 when the variables change.
  return (
    <TryOutBody
      key={variables.join(',')}
      expression={expression}
      unit={unit}
      variables={variables}
    />
  )
}

function TryOutBody({
  expression,
  unit,
  variables,
}: {
  expression: string
  unit: string
  variables: string[]
}) {
  const t = useTranslations()
  const [samples, setSamples] = useState<Record<string, string>>(() =>
    Object.fromEntries(variables.map((name) => [name, '1']))
  )

  const body = useMemo((): PreviewFormulaInput | undefined => {
    const args: PreviewFormulaInput['args'] = []
    for (const name of variables) {
      const num = sampleNumber(samples[name] ?? '')
      if (num === undefined) return undefined
      args.push({ var: name, num })
    }
    return {
      expression: expression.trim(),
      ...(unit ? { unit } : {}),
      args,
    }
  }, [expression, unit, variables, samples])

  // Typing changes the question on every keystroke, and nothing waits on the answer.
  const bodyKey = body === undefined ? '' : JSON.stringify(body)
  const [settled, setSettled] = useState(body)
  useEffect(() => {
    const id = setTimeout(() => setSettled(body), SETTLE_MS)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the body's VALUE, not its identity
  }, [bodyKey])

  const { data: answer } = useFormulas().usePreview(settled)
  const current =
    (settled === undefined ? '' : JSON.stringify(settled)) === bodyKey
  const warningNotes = useWarningNotes(current ? (answer?.warnings ?? []) : [])

  return (
    <div
      data-testid="formula-try-out"
      className="space-y-2 rounded-md border bg-muted/30 p-3"
    >
      <p className="text-sm font-medium">{t('formulas.tryOut.title')}</p>
      <p className="text-xs text-muted-foreground">
        {t('formulas.tryOut.hint')}
      </p>

      {variables.map((name) => {
        const invalid = sampleNumber(samples[name] ?? '') === undefined
        return (
          <div key={name} className="flex items-center gap-2">
            <Label
              htmlFor={`formula-try-${name}`}
              className="w-16 shrink-0 font-mono text-sm"
            >
              {name} =
            </Label>
            <Input
              id={`formula-try-${name}`}
              data-testid={`formula-try-${name}`}
              inputMode="decimal"
              value={samples[name] ?? ''}
              aria-invalid={invalid}
              onChange={(e) =>
                setSamples((prev) => ({ ...prev, [name]: e.target.value }))
              }
              className="h-8"
            />
          </div>
        )
      })}

      <div role="status" aria-live="polite" className="space-y-1 text-sm">
        <span className="sr-only">
          {warningNotes.map((note) => (
            <span key={note.key}>{note.text}. </span>
          ))}
        </span>
        {body === undefined ? (
          <p className="text-xs text-muted-foreground">
            {t('formulas.tryOut.needNumbers')}
          </p>
        ) : !current || !answer ? null : answer.error ? (
          <p data-testid="formula-try-error" className="text-destructive">
            {calcErrorText(answer.error.code, t)}
          </p>
        ) : (
          <p data-testid="formula-try-result">
            <span className="text-muted-foreground">
              {t('formulas.tryOut.result')}{' '}
            </span>
            <span className="font-mono">
              {answer.data ?? String(answer.num ?? '')}
            </span>
          </p>
        )}
      </div>
      <FormulaNotes notes={warningNotes} />
    </div>
  )
}
