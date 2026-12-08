// Files the user saves and opens (parameter files, snapshots), from the renderer alone. The backend is a utility process with no
// dialogs, and the main process only joins the two, so the files go the way a web page's do, which Electron's renderer has:
// saving is a download of the text (Electron asks where with its own Save dialog), opening is a file input (its Open dialog),
// read with the File API. Nothing here touches Node.
import { useFileDialog } from '@vueuse/core'

/** A piece of a file. */
export interface Piece {
  /** Where it begins. */
  at: number
  /** Its bytes. */
  data: Uint8Array
}

/** A folder the user chose. */
export interface Folder {
  /** Saves a file in it, or in a folder there when the name has one: never over another, which keeps its name. */
  save(name: string, data: Uint8Array): Promise<void>
  /** Saves a file of pieces: where each begins, and its bytes; there are zeros in between. */
  savePieces(name: string, pieces: readonly Piece[]): Promise<void>
}

/** A folder of the File System Access API (which Electron's renderer has, and TypeScript's library does not name in full). */
interface Picker {
  showDirectoryPicker?(options: { mode: 'readwrite' }): Promise<FileSystemDirectoryHandle>
}

/** Saving and opening text files. */
export interface FileAccess {
  /** Saves a text under a name the user may change. */
  save(name: string, text: string): void
  /** Saves bytes under a name the user may change. */
  saveBytes(name: string, data: Uint8Array): void
  /** Asks for a file (of some extensions, else any); null when the user chose none. */
  openBytes(accept?: string): Promise<{ name: string, data: Uint8Array } | null>
  /** Asks for several files; none when the user chose none. */
  openMany(accept: string): Promise<File[]>
  /** Asks for a folder to save several files in; null when the user chose none. */
  folder(): Promise<Folder | null>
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
 * Asks for files with a file input.
 *
 * @param doc the document
 * @param accept the extensions offered (`.param,.parm`; none: any)
 * @param multiple whether several may be chosen
 * @returns the files: none when none was chosen
 */
function chooseAll(doc: Document, accept: string, multiple: boolean): Promise<File[]> {
  const { open, onChange, onCancel } = useFileDialog({ accept, multiple, document: doc })

  return new Promise(resolve => {
    onChange(files => resolve(Array.from(files ?? [])))
    onCancel(() => resolve([]))
    open()
  })
}

/**
 * Asks for a file with a file input.
 *
 * @param doc the document
 * @param accept the extensions offered
 * @returns the file, or null when none was chosen
 */
async function choose(doc: Document, accept: string): Promise<File | null> {
  const [file] = await chooseAll(doc, accept, false)

  return file ?? null
}

/**
 * What comes of something, or null when it fails in one way.
 *
 * @param name the failure's name
 * @param work it
 * @returns what comes of it
 */
async function unless<T>(name: string, work: Promise<T>): Promise<T | null> {
  try {
    return await work
  } catch (error) {
    if (error instanceof DOMException && error.name === name) {
      return null
    }
    throw error
  }
}

/**
 * A name that no file of a folder has: the name, or with a number.
 *
 * @param folder the folder
 * @param name the name
 * @param n the number to try (1: none)
 * @returns the name
 */
async function freeName(folder: FileSystemDirectoryHandle, name: string, n = 1): Promise<string> {
  const tried = n === 1 ? name : name.replace(/(?<extension>\.\w+)?$/u, ` (${n})$<extension>`)
  const there = await unless('NotFoundError', folder.getFileHandle(tried))

  return there === null ? tried : freeName(folder, name, n + 1)
}

/**
 * A folder inside a folder, made when it isn't there.
 *
 * @param folder the folder
 * @param path the folders to go through
 * @returns the last of them
 */
async function within(folder: FileSystemDirectoryHandle, path: readonly string[]): Promise<FileSystemDirectoryHandle> {
  const [first, ...rest] = path

  return first === undefined ? folder : within(await folder.getDirectoryHandle(first, { create: true }), rest)
}

/**
 * A new file of a folder.
 *
 * @param folder the folder
 * @param name the file's name
 * @returns what writes it
 */
async function writerOf(folder: FileSystemDirectoryHandle, name: string): Promise<FileSystemWritableFileStream> {
  const [own, ...path] = name.split('/').filter(part => !['', '.', '..'].includes(part)).reverse()
  const at = await within(folder, path.reverse())
  const file = await at.getFileHandle(await freeName(at, own!), { create: true })

  return file.createWritable()
}

/**
 * Asks for a folder.
 *
 * @param picker what has the dialog
 * @returns the folder, or null when none was chosen
 */
async function chooseFolder(picker: Picker): Promise<Folder | null> {
  const folder = await unless('AbortError', picker.showDirectoryPicker!({ mode: 'readwrite' }))

  return folder === null
    ? null
    : {
      save: async (name, data) => {
        const writer = await writerOf(folder, name)
        await writer.write(Uint8Array.from(data))
        await writer.close()
      },
      savePieces: async (name, pieces) => {
        const writer = await writerOf(folder, name)
        for (const { at, data } of pieces) {
          // eslint-disable-next-line no-await-in-loop -- one after the other
          await writer.write({ type: 'write', position: at, data: Uint8Array.from(data) })
        }
        await writer.close()
      },
    }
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
    openMany: accept => chooseAll(doc, accept, true),
    folder: () => chooseFolder(doc.defaultView as Picker),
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
