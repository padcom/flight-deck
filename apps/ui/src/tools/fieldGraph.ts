// The fields of the link's messages that are drawn over time.
import type { HeardMessage } from '@flight-deck/contract'

/** A field that is drawn. */
export interface Pick {
  /** The kind of message. */
  key: string
  /** The field. */
  field: string
  /** What it is called. */
  label: string
}

/**
 * What tells a kind of message from the others.
 *
 * @param one the message
 * @returns its key
 */
export const keyOf = (one: HeardMessage): string => [one.sent ? 'sent' : 'heard', one.system, one.component, one.id].join('.')

/**
 * A field to draw.
 *
 * @param one its message
 * @param field its name
 * @returns it
 */
export function pickOf(one: HeardMessage, field: string): Pick {
  return { key: keyOf(one), field, label: `${one.system}.${one.component} ${one.name}.${field}` }
}

/**
 * Whether a field's value is a number.
 *
 * @param text the value
 * @returns true when it is
 */
export const isNumber = (text: string): boolean => text !== '' && Number.isFinite(Number(text))

/**
 * What a field of a message says.
 *
 * @param message the message
 * @param field the field's name
 * @returns its value; '' when there is none
 */
export function textIn(message: HeardMessage | undefined, field: string): string {
  const [, value] = message?.fields.find(([name]) => name === field) ?? []

  return value ?? ''
}

/**
 * The value of a field that is drawn.
 *
 * @param messages the messages of the link
 * @param pick the field
 * @returns its value; null when it isn't heard
 */
export function fieldValue(messages: readonly HeardMessage[], pick: Pick): number | null {
  const value = textIn(messages.find(one => keyOf(one) === pick.key), pick.field)

  return isNumber(value) ? Number(value) : null
}
