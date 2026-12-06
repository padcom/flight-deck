// Files the user saves and opens (parameter files, snapshots), from the renderer alone. The backend is a utility process with no
// dialogs, and the main process only joins the two, so the files go the way a web page's do, which Electron's renderer has:
// saving is a download of the text (Electron asks where with its own Save dialog), opening is a file input (its Open dialog),
// read with the File API. Nothing here touches Node.

/** Saving and opening text files. */
export interface FileAccess {
  /** Saves a text under a name the user may change. */
  save(name: string, text: string): void
  /** Asks for a file and reads its text; null when the user chose none. */
  open(accept: string): Promise<string | null>
}

/**
 * Saves a text as a download.
 *
 * @param doc the document
 * @param name the file's name
 * @param text its text
 */
function download(doc: Document, name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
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
 * Asks for a file with a file input, and reads it.
 *
 * @param doc the document
 * @param accept the extensions offered (`.param,.parm`)
 * @returns the text, or null when none was chosen
 */
async function choose(doc: Document, accept: string): Promise<string | null> {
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

  return file === null ? null : file.text()
}

/**
 * The files of a document: downloads and file inputs.
 *
 * @param doc the document
 * @returns the access
 */
export function browserFiles(doc: Document): FileAccess {
  return { save: (name, text) => download(doc, name, text), open: accept => choose(doc, accept) }
}
