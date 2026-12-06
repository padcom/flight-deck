// Runs before each test file. jsdom has no canvas to draw on (it prints "not implemented" for `getContext`): the stand-in gives
// nothing, quietly, and the map draws nothing.
if (typeof window !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext']
}

export {}
