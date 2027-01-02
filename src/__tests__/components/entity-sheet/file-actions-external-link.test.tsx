import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

import type { DraftFile } from '@/lib/entity'
import { FileActions } from '@/components/entity-sheet/files/file-actions'
import type { FileState } from '@/components/entity-sheet/files/use-file-state'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

const state = {
  name: 'Plan',
  deleted: false,
  previewable: false,
  downloadable: false,
  downloading: false,
  file: {},
} as unknown as FileState

const reference = (url: string): DraftFile =>
  ({ _localId: 'l1', kind: 'reference', reference: { url } }) as DraftFile

const renderActions = (url: string) =>
  render(
    <FileActions
      file={reference(url)}
      state={state}
      editing={false}
      onDownload={vi.fn()}
    />
  )

describe('FileActions — the link to an external file', () => {
  it('opens an allowed address in a new tab', () => {
    renderActions('https://plans.example.com/a.pdf')
    const link = screen.getByTestId('file-open-external')
    expect(link).toHaveAttribute('href', 'https://plans.example.com/a.pdf')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it.each([
    'javascript:alert(1)',
    'http://10.0.0.1/a.pdf',
    'https://bank.example@evil.example/a',
    'data:text/html,x',
  ])('shows no link for the stored address %s', (url) => {
    renderActions(url)
    expect(screen.queryByTestId('file-open-external')).toBeNull()
  })
})
