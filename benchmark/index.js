'use strict'

// The fork against on-finished 2.4.2 on the same calls: operations per
// second for each, and the ratio. Run with `npm run bench`. CI writes the
// table to the job summary.
//
// The messages are EventEmitters with the fields on-finished reads, made
// afresh for each call where the call changes them, so the numbers are
// on-finished's own work rather than Node.js's http module's.

const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const { Bench } = require('tinybench')
const fork = require('..')
const reference = require('on-finished-2.4.2')

function response(finished) {
  const res = new EventEmitter()
  const socket = new EventEmitter()
  socket.writable = true
  res.writableEnded = finished
  res.socket = socket
  return res
}

function request(complete) {
  const req = new EventEmitter()
  const socket = new EventEmitter()
  socket.readable = true
  req.complete = complete
  req.readable = !complete
  req.socket = socket
  return req
}

function noop() {}

const unfinished = response(false)
const finishedReq = request(true)

const calls = {
  // attach to an unfinished response, then finish it: the listener runs
  // and every listener on-finished added is removed
  'onFinished(res), then finish': {
    run(onFinished) {
      const res = response(false)
      onFinished(res, noop)
      res.writableEnded = true
      res.emit('finish')
    }
  },
  // three listeners on one response share one attachment
  'onFinished(res) x3, then finish': {
    run(onFinished) {
      const res = response(false)
      onFinished(res, noop)
      onFinished(res, noop)
      onFinished(res, noop)
      res.writableEnded = true
      res.emit('finish')
    }
  },
  // attach to a finished response: the listener runs on the next turn of
  // the event loop, which this waits for
  'onFinished(finished res)': {
    async: true,
    run(onFinished) {
      return new Promise((resolve) => onFinished(response(true), resolve))
    }
  },
  'isFinished(unfinished res)': {
    run(onFinished) {
      return onFinished.isFinished(unfinished)
    }
  },
  'isFinished(finished req)': {
    run(onFinished) {
      return onFinished.isFinished(finishedReq)
    }
  }
}

async function main() {
  // the same results first
  for (const msg of [unfinished, finishedReq, response(true), request(false)]) {
    if (fork.isFinished(msg) !== reference.isFinished(msg)) throw new Error('different isFinished()')
  }
  for (const lib of [fork, reference]) {
    const res = response(false)
    let count = 0
    lib(res, () => count++)
    res.emit('finish')
    if (count !== 1 || res.listenerCount('finish') !== 0 || res.socket.listenerCount('close') !== 0) {
      throw new Error('onFinished() did not run once and clean up')
    }
  }

  const rows = []
  for (const [name, call] of Object.entries(calls)) {
    const bench = new Bench({ time: Number(process.env.BENCH_TIME_MS) || 500 })
    if (call.async) {
      bench.add('2.4.2', async () => call.run(reference))
      bench.add('fork', async () => call.run(fork))
    } else {
      bench.add('2.4.2', () => call.run(reference))
      bench.add('fork', () => call.run(fork))
    }
    await bench.run()
    const [ref, fk] = bench.tasks.map((t) => t.result.throughput.mean)
    rows.push('| `' + name + '` | ' + fmt(ref) + ' | ' + fmt(fk) + ' | ' + (fk / ref).toFixed(2) + 'x |')
  }
  const table = ['| Call | 2.4.2 (ops/s) | fork (ops/s) | fork / 2.4.2 |', '|---|---:|---:|---:|']
    .concat(rows)
    .join('\n')
  console.log('Node.js ' + process.version + '\n\n' + table)
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      '### Benchmark, Node.js ' + process.version + '\n\n' + table + '\n'
    )
  }
}

function fmt(n) {
  return Math.round(n).toLocaleString('en-US')
}

main()
