import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { ApiError, ForbiddenError, ServiceUnavailableError } from 'io2p-client'

import type { VerifyFailure } from 'io2p-client/verify'

import { ProofNotCheckpointed } from '@/components/integrity/download-proof'
import { IntegrityBadge } from '@/components/integrity/integrity-badge'
import {
  WebCryptoMissing,
  type IntegrityCheck,
} from '@/components/integrity/verify-integrity'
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
const onReload = vi.fn(async () => ({ isError: false }))

function badge(
  integrity: Props['integrity'],
  locale: 'en' | 'nl' = 'en',
  page: Props['page'] = 'loaded'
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
        page={page}
      />
    </NextIntlClientProvider>
  )
}

function open(
  integrity: Props['integrity'],
  locale?: 'en' | 'nl',
  page?: Props['page']
) {
  render(badge(integrity, locale, page))
  fireEvent.click(screen.getByTestId('integrity-badge'))
}

const CHECKPOINTED = {
  status: 'checkpointed',
  proven: { version: 3, checkpoint: 5 },
} as const

const VERIFIED = {
  outcome: 'verified',
  version: 3,
  checkpoint: 5,
  stateProven: true,
  remembered: true,
} as const

// A reason that the SDK adds later fails the typecheck here until it has a text.
const REASONS: Record<VerifyFailure, true> = {
  'not-checkpointed': true,
  malformed: true,
  'wrong-entity': true,
  'wrong-version': true,
  'view-mismatch': true,
  'record-mismatch': true,
  'event-hash-mismatch': true,
  'proof-mismatch': true,
  'untrusted-checkpoint': true,
  'not-a-checkpoint': true,
}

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
    verify.check = VERIFIED
    open(CHECKPOINTED)
    expect(badgeText()).toBe('Verified')
    expect(screen.queryByText(/It is not checked yet/)).not.toBeInTheDocument()
  })

  it.each<[string, Extract<IntegrityCheck, { outcome: 'verified' }>, string[]]>(
    [
      [
        'the first check on an idle node',
        VERIFIED,
        ['The browser now remembers this checkpoint.'],
      ],
      [
        'a new start after the history changed',
        { ...VERIFIED, trustedAgain: true },
        [
          'This browser forgot what it remembered of this node. It now remembers this checkpoint.',
        ],
      ],
      [
        'the same checkpoint again',
        { ...VERIFIED, since: 5 },
        ['This browser remembers the same checkpoint.'],
      ],
      [
        'a browser that cannot store the first checkpoint',
        { ...VERIFIED, remembered: false },
        ['A later check compares with an older checkpoint, or with none.'],
      ],
      [
        'a later checkpoint that confirms the check before',
        { ...VERIFIED, since: 2, confirmed: 2, stateProven: false },
        [
          'The log still holds everything from checkpoint 2',
          'Your earlier check at checkpoint 2 is now confirmed.',
          'Checkpoint 5 is new. A later check can confirm it.',
        ],
      ],
      [
        'a node that does not confirm the check before',
        { ...VERIFIED, since: 4, stateProven: false, stillWaits: 2 },
        [
          'The log still holds everything from checkpoint 4',
          'The node has not confirmed your check at checkpoint 2 yet, and it is now 3 checkpoints further.',
        ],
      ],
      [
        'one checkpoint later',
        { ...VERIFIED, since: 4, stateProven: false, stillWaits: 4 },
        [
          'The log still holds everything from checkpoint 4',
          'it is now 1 checkpoint further.',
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
      'Verified. The data of version 3 matches checkpoint 5.'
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
      expect(badgeText()).toBe('Does not match')
    }
  )

  it('says that changed data must not be trusted', () => {
    verify.error = MISMATCH
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'The records of this node do not agree, so this data cannot be proven. Do not trust it.'
    )
    expect(badgeText()).toBe('Does not match')
  })

  it('asks to wait while a checkpoint is being written', () => {
    verify.error = BUSY
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'The node cannot give a proof now. It may be writing a checkpoint. Try again in a few seconds.'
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

  it.each(
    (Object.keys(REASONS) as VerifyFailure[]).flatMap((reason) => [
      ['en', reason] as const,
      ['nl', reason] as const,
    ])
  )('explains in %s a proof that failed with %s', (locale, reason) => {
    verify.check = { outcome: 'failed', reason }
    open(CHECKPOINTED, locale)
    const text = screen.getByTestId('integrity-result').textContent
    expect(text).toMatch(
      locale === 'en'
        ? /not verified\.$|Do not trust/
        : /niet geverifieerd\.$|Vertrouw .*niet/
    )
    expect(text).not.toContain(reason)
  })

  it('names the parts that are not in the proof', () => {
    verify.check = { outcome: 'data-differs', areas: ['name', 'inputs'] }
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'Do not trust it. Different: name and inputs.'
    )
    expect(badgeText()).toBe('Does not match')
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
    open(CHECKPOINTED, 'en', 'draft')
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
    for (const text of [
      /The unit of a calculated value/,
      /Names of people, linked objects, formulas and constants/,
      /A cover image or a deleted item that this page does not show/,
      /name, type and size of a file that was added before/,
    ]) {
      expect(screen.getByText(text)).toBeVisible()
    }
    expect(screen.queryByText('Your unsaved changes')).not.toBeInTheDocument()
  })

  it.each([
    ['en', 'draft', /^The saved version 3 .* unsaved changes .* not checked\./],
    ['nl', 'draft', /^De opgeslagen versie 3 .* wijzigingen .* niet gecon/],
    [
      'en',
      'unloaded',
      /^Version 3 .* last save is not loaded .* not checked\./,
    ],
    ['nl', 'unloaded', /^Versie 3 .* laatst hebt opgeslagen, .* niet gecon/],
  ] as const)(
    'says in %s that a good check does not cover the page: %s',
    (locale, page, text) => {
      verify.check = VERIFIED
      open(CHECKPOINTED, locale, page)
      expect(screen.getByTestId('integrity-result')).toHaveTextContent(text)
      expect(badgeText()).toBe(
        locale === 'en'
          ? 'Recorded, not checked'
          : 'Vastgelegd, niet gecontroleerd'
      )
      expect(screen.queryByText(/It is not checked yet/)).toBeNull()
      expect(screen.queryAllByTestId('integrity-reload')).toHaveLength(
        page === 'draft' ? 0 : 1
      )
    }
  )

  it('adds the draft to that list while the form has one', () => {
    open(CHECKPOINTED, 'en', 'draft')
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
    expect(region).toHaveTextContent('The node cannot give a proof now.')
  })

  it('names the real buttons in Dutch', () => {
    verify.check = { outcome: 'other-version', shown: 3, proven: 4 }
    open(CHECKPOINTED, 'nl', 'draft')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sla uw wijzigingen eerst op of annuleer ze.'
    )
    verify.check = undefined
    cleanup()
    open(CHECKPOINTED, 'nl')
    expect(
      screen.getByText(/Kies Verifiëren om deze versie in uw browser/)
    ).toBeVisible()
  })

  it('says that the check needs HTTPS', () => {
    verify.error = new WebCryptoMissing()
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      /works only on a page with HTTPS/
    )
    expect(badgeText()).toBe('Recorded, not checked')
  })

  it.each([
    ['en', false, 'The data is loaded again.'],
    ['nl', false, 'De gegevens zijn opnieuw geladen.'],
    ['en', true, 'Could not load the data again. Try again.'],
    ['nl', true, 'De gegevens konden niet opnieuw worden geladen.'],
  ] as const)(
    'announces in %s how a reload ended (failed: %s)',
    async (locale, isError, text) => {
      onReload.mockResolvedValueOnce({ isError })
      verify.check = { outcome: 'other-version', shown: 3, proven: 4 }
      open(CHECKPOINTED, locale)
      const region = screen.getByRole('status')
      expect(region).not.toHaveTextContent(text)
      fireEvent.click(screen.getByTestId('integrity-reload'))
      await waitFor(() => expect(region).toHaveTextContent(text))
      expect(screen.getByTestId('integrity-reloaded')).toHaveTextContent(text)
      expect(screen.getByTestId('integrity-reload')).toBeEnabled()

      fireEvent.click(screen.getByTestId('integrity-verify'))
      expect(region).not.toHaveTextContent(text)
    }
  )

  it('announces a reload also when the new version is in no checkpoint', async () => {
    verify.check = { outcome: 'other-version', shown: 3, proven: 4 }
    const { rerender } = render(badge(CHECKPOINTED))
    fireEvent.click(screen.getByTestId('integrity-badge'))
    const region = screen.getByRole('status')
    onReload.mockImplementationOnce(async () => {
      verify.check = undefined
      rerender(badge({ status: 'pending' }))
      return { isError: false }
    })
    fireEvent.click(screen.getByTestId('integrity-reload'))
    await waitFor(() =>
      expect(region).toHaveTextContent('The data is loaded again.')
    )
    expect(region).toBeInTheDocument()
    expect(screen.queryByTestId('integrity-verify')).toBeNull()
  })
})

describe('IntegrityBadge: trust this node again', () => {
  const ask = () =>
    screen.getByRole('button', { name: 'Trust this node again' })

  beforeEach(() => {
    verify.check = { outcome: 'history-differs', remembered: 8, shown: 3 }
  })

  it('warns with both checkpoints before anything happens', () => {
    open(CHECKPOINTED)
    fireEvent.click(ask())
    expect(verify.run).not.toHaveBeenCalled()
    const warning = screen.getByText(/Do this only when you know why/)
    expect(warning).toHaveTextContent('This browser remembers checkpoint 8')
    expect(warning).toHaveTextContent('the node now shows checkpoint 3')
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).toHaveFocus()
    expect(cancel).toHaveAccessibleDescription(/Do this only when you know/)
  })

  it('forgets the old checkpoint only on the second step', () => {
    open(CHECKPOINTED)
    fireEvent.click(ask())
    fireEvent.click(
      screen.getByRole('button', { name: 'Forget it and trust the node' })
    )
    expect(verify.run).toHaveBeenCalledExactlyOnceWith({ trustAgain: true })
  })

  it('goes back to the first step on Cancel', () => {
    open(CHECKPOINTED)
    fireEvent.click(ask())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(verify.run).not.toHaveBeenCalled()
    expect(ask()).toHaveFocus()
  })

  it.each<IntegrityCheck>([
    { outcome: 'failed', reason: 'view-mismatch' },
    { outcome: 'data-differs', areas: ['name'] },
    VERIFIED,
  ])('is not offered for $outcome', (check) => {
    verify.check = check
    open(CHECKPOINTED)
    expect(screen.queryByTestId('integrity-trust-again')).toBeNull()
  })

  it('does not trust again on a plain Verify', () => {
    open(CHECKPOINTED)
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(verify.run).toHaveBeenCalledExactlyOnceWith()
  })
})

describe('IntegrityBadge downloads', () => {
  it.each([
    ['en', /even after a later change replaced that data/],
    ['nl', /ook nadat een latere wijziging die gegevens heeft vervangen/],
  ] as const)(
    'warns in %s that an event proof outlives its data',
    (locale, text) => {
      open(CHECKPOINTED, locale)
      expect(screen.getByText(text)).toBeInTheDocument()
    }
  )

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
    [MISMATCH, /The records of this node do not agree.* no proof to download/],
    [BUSY, /The node cannot give a proof now/],
    [new ApiError(problem(500)), /Could not download the proof/],
  ])('explains a failed download: %s', (error, text) => {
    Object.assign(download, { isError: true, error })
    open(CHECKPOINTED)
    expect(screen.getByTestId('integrity-download-error')).toHaveTextContent(
      text
    )
  })
})
