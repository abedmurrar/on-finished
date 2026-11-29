/*!
 * on-finished
 * Copyright(c) 2013 Jonathan Ong
 * Copyright(c) 2014 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { EventEmitter } from 'node:events'
import type { IncomingMessage, OutgoingMessage } from 'node:http'

/** The `onFinished` function, and `onFinished.isFinished`. */
export interface OnFinished {
  <T extends IncomingMessage | OutgoingMessage>(msg: T, listener: (err: Error | null, msg: T) => void): T
  isFinished(msg: IncomingMessage | OutgoingMessage): boolean
}

/**
 * A socket, as this module reads it.
 * @private
 */
interface SocketLike extends EventEmitter {
  readable?: unknown
  writable?: unknown
}

/**
 * A request or response, as this module reads and writes it: the fields
 * isFinished() reads, the socket, and the shared listener it keeps on the
 * message as `__onFinished`.
 * @private
 */
interface MessageLike extends EventEmitter {
  socket?: SocketLike | null
  writableEnded?: unknown
  finished?: unknown
  complete?: unknown
  upgrade?: unknown
  readable?: unknown
  assignSocket?: unknown
  __onFinished?: AttachedListener | null
}

/**
 * A listener, as onFinished() takes it.
 * @private
 */
type Listener = (err: Error | null, msg: MessageLike) => void

/**
 * The one listener a message gets, with the queue of listeners it calls.
 * @private
 */
interface AttachedListener {
  (err: Error | null): void
  queue: Listener[] | null
}

/**
 * Module exports.
 * @public
 */

module.exports = onFinished
module.exports.isFinished = isFinished

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 *
 * 2.4.2 tried `require('async_hooks')` and fell back to `{}`; it is there
 * on every Node.js this fork runs on. AsyncResource is still read from the
 * module at each call, as 2.4.2 does.
 * @private
 */

const asyncHooks = require('node:async_hooks') as typeof import('node:async_hooks')
const first = require('ee-first') as typeof import('ee-first')

/**
 * Variables.
 *
 * 2.4.2 fell back to process.nextTick where there is no setImmediate;
 * every Node.js this fork runs on has it. It is read once, when the module
 * loads, as 2.4.2 does.
 * @private
 */

const defer = setImmediate

/**
 * Invoke callback when the response has finished, useful for
 * cleaning up resources afterwards.
 *
 * @param {object} msg
 * @param {function} listener
 * @return {object}
 * @public
 */

function onFinished(msg: MessageLike, listener: Listener): MessageLike {
  if (isFinished(msg) !== false) {
    defer(listener, null, msg)
    return msg
  }

  // attach the listener to the message
  attachListener(msg, wrap(listener))

  return msg
}

/**
 * Determine if message is already finished.
 *
 * @param {object} msg
 * @return {boolean}
 * @public
 */

function isFinished(msg: MessageLike): boolean | undefined {
  const socket = msg.socket
  const finished = writableEnded(msg)

  if (typeof finished === 'boolean') {
    // OutgoingMessage
    return Boolean(finished || (socket && !socket.writable))
  }

  if (typeof msg.complete === 'boolean') {
    // IncomingMessage
    return Boolean(msg.upgrade || !socket || !socket.readable || (msg.complete && !msg.readable))
  }

  // don't know
  return undefined
}

/**
 * Attach a finished listener to the message.
 *
 * @param {object} msg
 * @param {function} callback
 * @private
 */

function attachFinishedListener(msg: MessageLike, callback: (err: Error | null) => void): void {
  let eeMsg: { cancel(): void }
  let eeSocket: { cancel(): void }
  let finished = false

  function onFinish(error: Error | null): void {
    eeMsg.cancel()
    eeSocket.cancel()

    finished = true
    callback(error)
  }

  // finished on first message event
  eeMsg = eeSocket = first([[msg, 'end', 'finish']], onFinish)

  function onSocket(socket: SocketLike): void {
    // remove listener
    msg.removeListener('socket', onSocket)

    if (finished) return
    if (eeMsg !== eeSocket) return

    // finished on first socket event
    eeSocket = first([[socket, 'error', 'close']], onFinish)
  }

  if (msg.socket) {
    // socket already assigned
    onSocket(msg.socket)
    return
  }

  // wait for socket to be assigned
  msg.on('socket', onSocket)

  if (msg.socket === undefined) {
    // node.js 0.8 patch
    patchAssignSocket(msg, onSocket)
  }
}

/**
 * Attach the listener to the message.
 *
 * @param {object} msg
 * @return {function}
 * @private
 */

function attachListener(msg: MessageLike, listener: Listener): void {
  let attached = msg.__onFinished

  // create a private single listener with queue
  if (!attached || !attached.queue) {
    attached = msg.__onFinished = createListener(msg)
    attachFinishedListener(msg, attached)
  }
  // the queue is null here only if a 'newListener' listener finished the
  // message while attachFinishedListener() added its listeners: this then
  // throws, as 2.4.2 does
  attached.queue!.push(listener)
}

/**
 * Create listener on message.
 *
 * @param {object} msg
 * @return {function}
 * @private
 */

function createListener(msg: MessageLike): AttachedListener {
  function listener(err: Error | null): void {
    if (msg.__onFinished === listener) msg.__onFinished = null
    if (!listener.queue) return

    const queue = listener.queue
    listener.queue = null

    for (let i = 0; i < queue.length; i++) {
      // i < queue.length
      queue[i]!(err, msg)
    }
  }

  listener.queue = [] as Listener[] | null

  return listener
}

/**
 * Patch ServerResponse.prototype.assignSocket for node.js 0.8.
 *
 * Only a message whose `socket` is undefined (not null, as Node.js's own
 * messages have it before a socket is assigned) and that has an
 * `assignSocket` method gets here.
 *
 * @param {ServerResponse} res
 * @param {function} callback
 * @private
 */

function patchAssignSocket(res: MessageLike, callback: (socket: SocketLike) => void): void {
  const assignSocket = res.assignSocket

  if (typeof assignSocket !== 'function') return

  // res.on('socket', callback) is broken in 0.8
  res.assignSocket = function _assignSocket(this: MessageLike, socket: SocketLike): void {
    assignSocket.call(this, socket)
    callback(socket)
  }
}

/**
 * Wrap function with async resource.
 * AsyncResource.bind static method backported.
 *
 * 2.4.2 returned the function unwrapped where there is no AsyncResource or
 * no runInAsyncScope; every Node.js this fork runs on has both.
 * @private
 */

function wrap(fn: Listener): Listener {
  // create anonymous resource
  const res = new asyncHooks.AsyncResource(fn.name || 'bound-anonymous-fn')

  // return bound function
  return res.runInAsyncScope.bind(res, fn, null)
}

/**
 * Determines if a writable stream has finished.
 *
 * @param {Object} res
 * @returns {boolean}
 * @private
 */
function writableEnded(res: MessageLike): unknown {
  return typeof res.writableEnded === 'boolean' ? res.writableEnded : res.finished
}
