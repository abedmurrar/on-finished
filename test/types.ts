// The hand-written index.d.ts and the implementation's types must describe
// the same module: each is assignable to the other.
import onFinished = require('..')
import type { OnFinished } from '../src/index'
import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http'

const declared: OnFinished = onFinished
const implemented: typeof onFinished = null as unknown as OnFinished
void declared
void implemented

// what @types/on-finished users write
declare const req: IncomingMessage
declare const res: ServerResponse
declare const clientReq: ClientRequest

const sameRes: ServerResponse = onFinished(res, function (err: Error | null, msg: ServerResponse) {
  void err
  void msg
})
const sameReq: IncomingMessage = onFinished(req, (err, msg) => {
  const message: Error | null = err
  const request: IncomingMessage = msg
  void [message, request]
})
onFinished(clientReq, (_err, msg: ClientRequest) => void msg)
const done: boolean = onFinished.isFinished(res) || onFinished.isFinished(req)
void [sameRes, sameReq, done]

// @ts-expect-error a request or a response, not any object
onFinished({}, () => {})
// @ts-expect-error the listener is required
onFinished(res)
// @ts-expect-error the listener gets the message it was given
onFinished(req, (_err: Error | null, msg: ServerResponse) => void msg)
// @ts-expect-error isFinished takes a request or a response
onFinished.isFinished({})
