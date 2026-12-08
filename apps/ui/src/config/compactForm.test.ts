// The boxes of a compact form.
import type { FormRow } from '@flight-deck/ui-forms'
import { expect, it } from 'vitest'
import { boxesOf } from './compactForm'

const facts = { vehicle: 1, draft: null, basis: undefined, write: 'idle' } as const

/**
 * The boxes of rows, by their headings.
 *
 * @param rows the rows: a parameter, a labelled one (`label=NAME`) or a heading (`# text`)
 * @returns the parameters of each
 */
function boxed(...rows: string[]): Record<string, string[]> {
  const made = rows.map((text): FormRow => {
    const [id, label] = text.split('=').reverse() as [string, string | undefined]

    return text.startsWith('# ')
      ? { kind: 'head', id: text, text: text.slice(2) }
      : { kind: 'param', id, facts, ...label !== undefined && { label } }
  })

  return Object.fromEntries(boxesOf(made).map(box => [box.heading, box.rows.map(row => row.id)]))
}

it('puts the parameters under their headings', () => {
  expect(boxed('A_X', '# One', 'A_Y', 'B_Y', '# None', '# Two', 'A_Z'))
    .toEqual({ '': ['A_X'], 'One': ['A_Y', 'B_Y'], 'Two': ['A_Z'] })
})

it('boxes parameters without headings by how their names start, unless the page names them', () => {
  expect(boxed('CAM1_TYPE', 'MNT1_TYPE', 'MNT1_RATE')).toEqual({ CAM1: ['CAM1_TYPE'], MNT1: ['MNT1_TYPE', 'MNT1_RATE'] })
  expect(boxed('BATT_LOW', 'BATT_FULL')).toEqual({ '': ['BATT_LOW', 'BATT_FULL'] })
  expect(boxed('Pin=A_PIN', 'Type=B_TYPE')).toEqual({ '': ['A_PIN', 'B_TYPE'] })
})
