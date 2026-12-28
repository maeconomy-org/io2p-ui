import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { ApiError, ForbiddenError, ServiceUnavailableError } from 'io2p-client'

import { ProofNotCheckpointed } from '@/components/integrity/download-proof'
import { IntegrityBadge } from '@/components/integrity/integrity-badge'
import type { IntegrityCheck } from '@/components/integrity/verify-integrity'
import en from '@/messages/en.json'
import nl from '@/messages/nl.json'

const verify = {
  run: vi.fn(),
  isPending: false,
  check: undefined as IntegrityCheck | undefined,
  error: null as unknown,
}
const useVerifyIntegrity = vi.fn((..._args: unknown[]) => verify)
const download = {
  mutate: vi.fn(),
  isPending: false,
  isError: false,
  error: null as unknown,
  variables: undefined as { kind: string } | undefined,
}
const useDownloadProof = vi.fn((..._args: unknown[]) => download)
vi.mock('@/hooks/api/integrity', () => ({
  useVerifyIntegrity: (...args: unknown[]) => useVerifyIntegrity(...args),
  useDownloadProof: (...args: unknown[]) => useDownloadProof(...args),
}))

type Props = React.ComponentProps<typeof IntegrityBadge>

const problem = (status: number, type = 'about:blank') => ({
  type,
  title: 'Error',
  status,
})
const MISMATCH = new ApiError(
  problem(500, 'urn:io2p:problem:integrity-mismatch')
)
const BUSY = new ServiceUnavailableError(problem(503))

const ENTITY = { id: 'obj-1', currentVersion: 3 } as Props['entity']
const onReload = vi.fn(async () => {})

function badge(
  integrity: Props['integrity'],
  locale: 'en' | 'nl' = 'en',
  editing = false
) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={locale === 'nl' ? nl : en}
      onError={(error) => {
        throw error
      }}
    >
      <IntegrityBadge
        kind="object"
        entity={ENTITY}
        integrity={integrity}
        onReload={onReload}
        editing={editing}
      />
    </NextIntlClientProvider>
  )
}

function open(
  integrity: Props['integrity'],
  locale?: 'en' | 'nl',
  editing?: boolean
) {
  render(badge(integrity, locale, editing))
  fireEvent.click(screen.getByTestId('integrity-badge'))
}

const CHECKPOINTED = {
  status: 'checkpointed',
  proven: { version: 3, checkpoint: 5 },
} as const

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(verify, { isPending: false, check: undefined, error: null })
  Object.assign(download, { isPending: false, isError: false, error: null })
})

describe('IntegrityBadge at rest', () => {
  it.each([
    ['pending', 'Pending'],
    ['sealed', 'Sealed'],
    ['checkpointed', 'Recorded, not checked'],
  ] as const)('says what is known for %s', (status, label) => {
    render(badge({ status }))
    expect(
      screen.getByRole('button', { name: `Integrity: ${label}` })
    ).toHaveTextContent(label)
  })

  it('does not call a recorded version checked in Dutch', () => {
    render(badge({ status: 'checkpointed' }, 'nl'))
    expect(screen.getByTestId('integrity-badge')).toHaveTextContent(
      'Vastgelegd, niet gecontroleerd'
    )
  })

  it('offers Verify and the downloads only for a checkpointed version', () => {
    open({ status: 'sealed', proven: { version: 2, checkpoint: 4 } })
    expect(
      screen.getByText('Version 2 is recorded in checkpoint 4.')
    ).toBeInTheDocument()
    expect(screen.queryByTestId('integrity-verify')).not.toBeInTheDocument()
    expect(
      screen.queryByTestId('integrity-download-state')
    ).not.toBeInTheDocument()
  })

  it('says that a checkpointed version is not checked until Verify runs', () => {
    open(CHECKPOINTED)
    expect(screen.getByText(/It is not checked yet/)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(verify.run).toHaveBeenCalledTimes(1)
  })
})

describe('IntegrityBadge after a check', () => {
  const badgeText = () => screen.getByTestId('integrity-badge').textContent

  it('says Verified only after a good check', () => {
    verify.check = { outcome: 'verified', checkpoint: 5, stateProven: true }
    open(CHECKPOINTED)
    expect(badgeText()).toBe('Verified')
    expect(screen.queryByText(/It is not checked yet/)).not.toBeInTheDocument()
  })

  it.each<[string, Extract<IntegrityCheck, { outcome: 'verified' }>, string[]]>(
    [
      [
        'the first check on an idle node',
        { outcome: 'verified', checkpoint: 5, stateProven: true },
        ['The browser now remembers this checkpoint.'],
      ],
      [
        'the same checkpoint again',
        { outcome: 'verified', checkpoint: 5, since: 5, stateProven: true },
        ['This browser remembers the same checkpoint.'],
      ],
      [
        'a later checkpoint that confirms the check before',
        {
          outcome: 'verified',
          checkpoint: 5,
          since: 2,
          confirmed: 2,
          stateProven: false,
        },
        [
          'The log still holds everything from checkpoint 2',
          'Your earlier check at checkpoint 2 is now confirmed.',
          'a later checkpoint must still confirm it',
        ],
      ],
    ]
  )('says what the verdict rests on: %s', (_label, check, texts) => {
    verify.check = check
    open(CHECKPOINTED)
    const result = screen.getByTestId('integrity-result')
    const [verdict, ...rest] = [...result.querySelectorAll('p')].map(
      (p) => p.textContent
    )
    expect(verdict).toBe(
      'Verified. The data on this page matches checkpoint 5.'
    )
    expect(rest).toEqual(texts.map((text) => expect.stringContaining(text)))
  })

  it.each([
    [8, 3, /the node now shows the older checkpoint 3/],
    [5, 5, /is not the checkpoint 5 that this browser remembers/],
    [2, 5, /Checkpoint 5 of this node does not continue checkpoint 2/],
  ])(
    'explains a history that differs: remembered %i, shown %i',
    (remembered, shown, text) => {
      verify.check = { outcome: 'history-differs', remembered, shown }
      open(CHECKPOINTED)
      expect(screen.getByTestId('integrity-result')).toHaveTextContent(text)
      expect(badgeText()).toBe('Check failed')
    }
  )

  it('says that changed data must not be trusted', () => {
    verify.error = MISMATCH
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'This data does not match the log. Do not trust it.'
    )
    expect(badgeText()).toBe('Check failed')
  })

  it('asks to wait while a checkpoint is being written', () => {
    verify.error = BUSY
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'A checkpoint is being written. Try again in a few seconds.'
    )
    expect(badgeText()).toBe('Recorded, not checked')
  })

  it('does not blame the data when the proof did not load', () => {
    verify.error = new ApiError(problem(500))
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'Could not load the proof. Try again.'
    )
    expect(badgeText()).toBe('Recorded, not checked')
  })

  it('names the parts that are not in the proof', () => {
    verify.check = { outcome: 'data-differs', areas: ['name', 'inputs'] }
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'Do not trust it. Different: name and inputs.'
    )
    expect(badgeText()).toBe('Check failed')
  })

  it.each([
    [5, /You see version 3, and the proof is for version 5/],
    [2, /The version on this page is not proven/],
  ])('says that the proof is for version %i', (proven, text) => {
    verify.check = { outcome: 'other-version', shown: 3, proven }
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(text)
    expect(badgeText()).toBe('Recorded, not checked')
  })

  it('offers to load changed data again', () => {
    verify.check = { outcome: 'other-version', shown: 3, proven: 4 }
    open(CHECKPOINTED)
    fireEvent.click(screen.getByRole('button', { name: 'Load the data again' }))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('integrity-reload')).toBeDisabled()
  })

  it('does not reload over a draft', () => {
    verify.check = { outcome: 'other-version', shown: 3, proven: 4 }
    open(CHECKPOINTED, 'en', true)
    expect(screen.queryByTestId('integrity-reload')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Save or cancel your changes first.'
    )
  })

  it('lists what is not checked one click away', () => {
    open(CHECKPOINTED)
    expect(screen.queryByText('Totals and counts')).not.toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'What Verify does not check' })
    )
    expect(screen.getByText('Totals and counts')).toBeInTheDocument()
    expect(screen.queryByText('Your unsaved changes')).not.toBeInTheDocument()
  })

  it('adds the draft to that list in edit mode', () => {
    open(CHECKPOINTED, 'en', true)
    fireEvent.click(screen.getByTestId('integrity-not-checked'))
    expect(screen.getByText('Your unsaved changes')).toBeInTheDocument()
  })

  it('announces the result in a region that was there before it', () => {
    const { rerender } = render(badge(CHECKPOINTED))
    fireEvent.click(screen.getByTestId('integrity-badge'))
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()
    verify.error = BUSY
    rerender(badge({ ...CHECKPOINTED }))
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent('A checkpoint is being written.')
  })
})

describe('IntegrityBadge downloads', () => {
  it('downloads the state proof and the event proof of the version on screen', () => {
    open(CHECKPOINTED)
    fireEvent.click(screen.getByTestId('integrity-download-state'))
    fireEvent.click(screen.getByTestId('integrity-download-event'))
    expect(useDownloadProof).toHaveBeenCalledWith('object', 'obj-1')
    expect(download.mutate.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'state' },
      { kind: 'event', version: 3 },
    ])
  })

  it('hides the event proof when no version is proven', () => {
    open({ status: 'checkpointed' })
    expect(screen.getByTestId('integrity-download-state')).toBeInTheDocument()
    expect(
      screen.queryByTestId('integrity-download-event')
    ).not.toBeInTheDocument()
  })

  it.each([
    [new ProofNotCheckpointed(), /changed since you opened it/],
    [new ForbiddenError(problem(403)), /Only people who can edit this data/],
    [MISMATCH, /does not match the log/],
    [BUSY, /A checkpoint is being written/],
    [new ApiError(problem(500)), /Could not download the proof/],
  ])('explains a failed download: %s', (error, text) => {
    Object.assign(download, { isError: true, error })
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-download-error')).toHaveTextContent(
      text
    )
  })
})
