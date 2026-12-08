// The languages of the app: what each calls itself, and which is spoken.

/** The languages, by what each calls itself: English first, then by the code. */
export const LANGUAGES: Readonly<Record<string, string>> = {
  'en': 'English',
  'bs': 'Bosanski',
  'cnr': 'Crnogorski',
  'cs': 'Čeština',
  'de': 'Deutsch',
  'es': 'Español',
  'fr': 'Français',
  'hr': 'Hrvatski',
  'hu': 'Magyar',
  'it': 'Italiano',
  'ja': '日本語',
  'ko': '한국어',
  'mk': 'Македонски',
  'nl': 'Nederlands',
  'pl': 'Polski',
  'pt': 'Português',
  'ro': 'Română',
  'sk': 'Slovenčina',
  'sl': 'Slovenščina',
  'sr': 'Српски (ћирилица)',
  'sr-Latn': 'Srpski (latinica)',
  'uk': 'Українська',
  'zh': '简体中文',
}

/** Their codes. */
export const LANGUAGE_CODES = Object.keys(LANGUAGES)

/** The codes that computers have for some of them, by how they begin. */
const ALSO: readonly (readonly [RegExp, string])[] = [
  [/^sr-(?:\w+-)?ME\b/u, 'cnr'], [/^(?:sr-Latn|sh)\b/u, 'sr-Latn'], [/^mo\b/u, 'ro'],
]

/**
 * The language of the app that is a computer's, or its nearest.
 *
 * @param code the computer's (`pt-BR`)
 * @returns ours, or undefined when there is none
 */
function ours(code: string): string | undefined {
  const named = ALSO.find(([pattern]) => pattern.test(code))?.[1] ?? code.split('-')[0]

  return LANGUAGE_CODES.find(one => one === named)
}

/**
 * Which language is spoken.
 *
 * @param chosen what the user chose (a language, or anything else for the computer's)
 * @param preferred the computer's languages, the best first
 * @returns the language
 */
export function languageOf(chosen: string, preferred: readonly string[]): string {
  return LANGUAGE_CODES.find(code => code === chosen) ?? preferred.map(ours).find(code => code !== undefined) ?? 'en'
}
