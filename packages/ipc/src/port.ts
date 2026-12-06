/** The least a message channel must offer: send, and listen. Adapters wrap MessagePort, MessagePortMain and others. */
export interface Port {
  /**
   * Sends a message. It is copied with the structured clone algorithm.
   *
   * @param message what to send
   */
  postMessage(message: unknown): void
  /**
   * Listens for messages.
   *
   * @param listener called with each message's data
   * @returns a function that stops listening
   */
  listen(listener: (message: unknown) => void): () => void
}
