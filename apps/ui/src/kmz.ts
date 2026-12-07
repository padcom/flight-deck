// A KMZ file: a KML in a ZIP.

/** The marks of a ZIP's parts. */
const CENTRAL = 0x02014b50

const END = 0x06054b50

/**
 * Where a ZIP lists its files.
 *
 * @param view the ZIP
 * @returns the place, or the end when it is no ZIP
 */
function listOf(view: DataView): number {
  for (let at = view.byteLength - 22; at >= 0; at -= 1) {
    if (view.getUint32(at, true) === END) {
      return view.getUint32(at + 16, true)
    }
  }

  return view.byteLength
}

/** A file. */
export interface NamedFile {
  /** Its name. */
  name: string
  /** What it holds. */
  data: Uint8Array
}

/** A file in a ZIP. */
interface Entry {
  /** Its name. */
  name: string
  /** How it is packed (0: not). */
  method: number
  /** It, packed. */
  data: Uint8Array
}

/**
 * The files in a ZIP.
 *
 * @param zip the ZIP
 * @returns the files
 */
function entriesOf(zip: Uint8Array): Entry[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.length)
  const entries: Entry[] = []
  let at = listOf(view)
  while (at + 46 <= zip.length && view.getUint32(at, true) === CENTRAL) {
    const [method, size, name, extra, comment, local] = [
      view.getUint16(at + 10, true),
      view.getUint32(at + 20, true),
      view.getUint16(at + 28, true),
      view.getUint16(at + 30, true),
      view.getUint16(at + 32, true),
      view.getUint32(at + 42, true),
    ]
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const called = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name))
    entries.push({ name: called, method, data: zip.slice(from, from + size) })
    at += 46 + name + extra + comment
  }

  return entries
}

/**
 * Unpacks a file of a ZIP.
 *
 * @param entry the file
 * @returns what it holds
 */
async function unpacked(entry: Entry): Promise<Uint8Array> {
  if (entry.method === 0) {
    return entry.data
  }
  const plain = new Response(Uint8Array.from(entry.data)).body!.pipeThrough(new DecompressionStream('deflate-raw'))

  return new Uint8Array(await new Response(plain).arrayBuffer())
}

/**
 * The files of a ZIP that are read: its KML, else its shapefile and its `.prj`.
 *
 * @param zip the ZIP
 * @returns the files
 */
function wantedOf(zip: Uint8Array): Entry[] {
  const entries = entriesOf(zip)
  const kml = entries.find(entry => entry.name.toLowerCase().endsWith('.kml'))

  return kml === undefined ? entries.filter(entry => /\.(?:shp|prj)$/iu.test(entry.name)) : [kml]
}

/**
 * The KML of a KMZ, or the shapefile of a ZIP and its `.prj`; another file as it is.
 *
 * @param file the file
 * @returns the files in it, or a KML of nothing when it has none
 */
export async function unzipped(file: NamedFile): Promise<NamedFile[]> {
  if (!/\.(?:kmz|zip)$/iu.test(file.name)) {
    return [file]
  }
  const nothing = { name: file.name.replace(/\.\w+$/u, '.kml'), data: new Uint8Array() }
  try {
    const files = await Promise.all(wantedOf(file.data).map(async entry => ({ name: entry.name, data: await unpacked(entry) })))

    return files.length === 0 ? [nothing] : files
  } catch {
    return [nothing]
  }
}
