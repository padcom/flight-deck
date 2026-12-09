// The languages the voice speaks. Imports nothing: tools/voice reads it too, to know what to record.

/** The languages there are recordings in (English: the American and the British). */
export const VOICE_LANGUAGES = ['en', 'en-GB', 'de', 'es', 'it', 'pl', 'pt']

/** Where English is spoken more like the British than like the Americans do. */
const BRITISH = /^en-(?:GB|IE|AU|NZ|ZA|IN)\b/u

/**
 * The English of a computer.
 *
 * @param computer the languages of the computer, the most wanted first
 * @returns the British or the American
 */
function englishOf(computer: readonly string[]): string {
  const first = computer.find(one => /^en\b/u.test(one)) ?? 'en'

  return BRITISH.test(first) ? 'en-GB' : 'en'
}

/**
 * The language the voice speaks.
 *
 * @param chosen the one chosen for it ('' for none)
 * @param app the app's
 * @param computer those of the computer, the most wanted first
 * @returns the one chosen, else the app's if there are recordings in it, else English: that of the computer
 */
export function spokenLanguage(chosen: string, app: string, computer: readonly string[]): string {
  if (chosen !== '') {
    return chosen
  }

  return VOICE_LANGUAGES.find(one => one === app && one !== 'en') ?? englishOf(computer)
}
