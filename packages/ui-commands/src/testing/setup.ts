// Runs before each test file. jsdom has no modal `<dialog>`: these stand-ins open and close it, and close() fires the `close`
// event. It has no canvas to draw on either (it prints "not implemented" for `getContext`): the stand-in gives nothing, quietly.
if (typeof window !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext']

  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true
  }

  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement, value?: string) {
    this.open = false
    this.returnValue = value ?? this.returnValue
    this.dispatchEvent(new Event('close'))
  }
}

export {}
