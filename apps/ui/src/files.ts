// Files the user saves and opens (parameter files, snapshots), from the renderer alone. The backend is a utility process with no
// dialogs, and the main process only joins the two, so the files go the way a web page's do, which Electron's renderer has:
// saving is a download of the text (Electron asks where with its own Save dialog), opening is a file input (its Open dialog),
// read with the File API. Nothing here touches Node.

/** Saving and opening text files. */
export interface FileAccess {
  /** Saves a text under a name the user may change. */
  save(name: string, text: string): void
  /** Saves bytes under a name the user may change. */
  saveBytes(name: string, data: Uint8Array): void
  /** Asks for a file (of some extensions, else any); null when the user chose none. */
  openBytes(accept?: string): Promise<{ name: string, data: Uint8Array } | null>
  /** Asks for a file and reads its text; null when the user chose none. */
  open(accept: string): Promise<string | null>
}

/**
 * Saves a file as a download.
 *
 * @param doc the document
 * @param name the file's name
 * @param blob what it holds
 */
function download(doc: Document, name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const link = doc.createElement('a')
  link.href = url
  link.download = name
  link.hidden = true
  doc.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Asks for a file with a file input.
 *
 * @param doc the document
 * @param accept the extensions offered (`.param,.parm`; none: any)
 * @returns the file, or null when none was chosen
 */
async function choose(doc: Document, accept: string): Promise<File | null> {
  const input = doc.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.hidden = true
  doc.body.append(input)
  const file = await new Promise<File | null>(resolve => {
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
  input.remove()

  return file
}

/**
 * The files of a document: downloads and file inputs.
 *
 * @param doc the document
 * @returns the access
 */
export function browserFiles(doc: Document): FileAccess {
  return {
    save: (name, text) => download(doc, name, new Blob([text], { type: 'text/plain' })),
    saveBytes: (name, data) => download(doc, name, new Blob([Uint8Array.from(data)], { type: 'application/octet-stream' })),
    open: async accept => {
      const file = await choose(doc, accept)

      return file === null ? null : file.text()
    },
    openBytes: async (accept = '') => {
      const file = await choose(doc, accept)

      return file === null ? null : { name: file.name, data: new Uint8Array(await file.arrayBuffer()) }
    },
  }
}
