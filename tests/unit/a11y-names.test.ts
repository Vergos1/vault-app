/**
 * Names and structure the live audit (scripts/audit-a11y.mjs) found broken, held in the shared components
 * (docs/design-system.md §17 «Імена контролів», «Рядки й плитки з кнопками всередині»): a trigger in a `Field`
 * without `htmlFor` is named by the field's label; a set chip's words are apart in its text (axe «Label in Name»); an empty table head
 * says «Дії»; `ItemGroup` is no list; a link row with its own buttons is no button around them.
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Select, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ItemGroup } from '@/components/ui/item'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/common/form/field'
import { ChoiceChip } from '@/components/common/record/choice-chip'
import { EntityRow } from '@/components/common/record/entity-link'

vi.stubGlobal('window', { vault: { rpc: async () => ({ ok: true, data: [] }) } })

const render = (node: ReactElement): string =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TooltipProvider, null, node)
      )
    )
  )

/** A labelled Field around one control (createElement wants `children` in Field's props for its types). */
const inField = (label: string, control: ReactNode): ReactElement =>
  createElement(
    Field as (p: { label: string; children?: ReactNode }) => ReactElement,
    { label },
    control
  )

describe('accessible names of shared controls', () => {
  it('a select in a Field without htmlFor is labelled by the field’s label', () => {
    const html = render(
      inField(
        'Повтор',
        createElement(
          Select,
          { value: 'none' },
          createElement(SelectTrigger, null, createElement(SelectValue))
        )
      )
    )
    const labelId = /<label[^>]*id="([^"]+)"/.exec(html)?.[1]
    expect(labelId).toBeTruthy()
    expect(html).toMatch(new RegExp(`role="combobox"[^>]*aria-labelledby="${labelId}"`))
  })

  it('a field-looking combobox takes the label too, its own aria-label wins', () => {
    const named = (props: Record<string, string>): string =>
      render(
        inField(
          'Тека',
          createElement(Button, { variant: 'field', role: 'combobox', ...props }, 'Робота')
        )
      )
    expect(named({})).toMatch(/<button[^>]*aria-labelledby="[^"]+"/)
    const own = named({ 'aria-label': 'Своє' })
    expect(own).toContain('aria-label="Своє"')
    expect(own).not.toMatch(/<button[^>]*aria-labelledby/)
  })

  it('a plain field button (a date) keeps its visible text as the name', () => {
    const html = render(inField('Дата', createElement(Button, { variant: 'field' }, '12 грудня')))
    expect(html).not.toMatch(/<button[^>]*aria-labelledby/)
  })

  it('a set chip: «Статус: У роботі», and its visible words are apart (Label in Name)', () => {
    const html = render(
      createElement(ChoiceChip, {
        label: 'Статус',
        value: 'doing',
        options: [{ value: 'doing', label: 'У роботі' }],
        onChange: () => {}
      })
    )
    expect(html).toContain('aria-label="Статус: У роботі"')
    // Without the space a checker read the visible text as «СтатусУ роботі» — not a part of the name.
    expect(html).toMatch(/>Статус<\/span> </)
  })

  it('an empty table head names the actions column', () => {
    const html = render(
      createElement(
        Table,
        null,
        createElement(
          TableHeader,
          null,
          createElement(
            TableRow,
            null,
            createElement(TableHead, null, 'Сума'),
            createElement(TableHead, null)
          )
        )
      )
    )
    expect(html).toContain('<span class="sr-only">Дії</span>')
    expect(html.match(/sr-only/g)).toHaveLength(1)
  })

  it('ItemGroup is not a list of buttons', () => {
    expect(render(createElement(ItemGroup, null))).not.toContain('role="list"')
  })

  it('a link row with its own button: the title is the button, the trailing one is its sibling', () => {
    const html = render(
      createElement(EntityRow, {
        item: { type: 'note', id: 'n1', title: 'Нотатка' } as never,
        menu: false,
        trailing: createElement(Button, { 'aria-label': 'Прибрати зв’язок' }, '✕')
      })
    )
    expect(html).not.toContain('role="button"')
    const row = /<button[^>]*data-card-link=""[^>]*>(.*?)<\/button>/.exec(html)
    expect(row?.[1]).toContain('Нотатка')
    expect(row?.[1]).not.toContain('Прибрати')
    expect(html).toContain('aria-label="Прибрати зв’язок"')
  })
})
