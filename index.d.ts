/// <reference types="node" />

// Hand-written, because tsc emits no declarations for a CommonJS
// `module.exports =` file. test/types.ts checks it against src/index.ts.
// The shape is that of @types/on-finished 2.3 (DefinitelyTyped, MIT), so
// code typed against @types/on-finished compiles unchanged.

import type { IncomingMessage, OutgoingMessage } from 'node:http'

export = onFinished

/**
 * Invoke `listener(err, msg)` once, when the request or response finishes,
 * closes or errors; on the next turn of the event loop if it already has.
 */
declare function onFinished<T extends IncomingMessage | OutgoingMessage>(
  msg: T,
  listener: (err: Error | null, msg: T) => void
): T

declare namespace onFinished {
  /** Whether the request or response has already finished. */
  function isFinished(msg: IncomingMessage | OutgoingMessage): boolean
}
