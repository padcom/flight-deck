// A spectrogram as a picture: the strongest red, the weakest nearly black. Pure.

/** The colours, from the weakest to the strongest. */
const STOPS = [[8, 10, 30], [40, 30, 130], [20, 130, 200], [60, 210, 120], [250, 220, 50], [230, 40, 30]] as const

/** How many decibels under the strongest are drawn. */
const RANGE = 60

/**
 * The colour of a share.
 *
 * @param share the share (0 to 1)
 * @returns red, green and blue
 */
export function heat(share: number): [number, number, number] {
  const at = Math.min(1, Math.max(0, share)) * (STOPS.length - 1)
  const low = Math.min(STOPS.length - 2, Math.floor(at))

  const [from, to] = [STOPS[low]!, STOPS[low + 1]!]

  return [0, 1, 2].map(i => Math.round(from[i]! + (to[i]! - from[i]!) * (at - low))) as [number, number, number]
}

/**
 * The pixels of a spectrogram, the greatest frequency at the top.
 *
 * @param of the spectrogram
 * @param of.columns how many times it has
 * @param of.rows how many frequencies
 * @param of.values how strong each is
 * @param decibels whether the colours are of decibels, not of strengths
 * @returns the pixels
 */
export function pixelsOf(
  of: { columns: number, rows: number, values: Float32Array }, decibels: boolean,
): Uint8ClampedArray<ArrayBuffer> {
  const { columns, rows, values } = of
  const most = values.reduce((high, value) => Math.max(high, value), 1e-12)
  const share = (value: number): number => (decibels ? 1 + 20 * Math.log10(Math.max(1e-12, value / most)) / RANGE : value / most)
  const pixels = new Uint8ClampedArray(columns * rows * 4)
  values.forEach((value, i) => {
    const at = ((rows - 1 - i % rows) * columns + Math.floor(i / rows)) * 4
    pixels.set([...heat(share(value)), 255], at)
  })

  return pixels
}
