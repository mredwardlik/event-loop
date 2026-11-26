// Event loop simulator. Runs the original source of an example in node:vm with fake
// Promise, setTimeout, console etc. and records a snapshot of the state at every step.
// Build time only (Node.js): the browser just plays back the recorded steps.
// Narration strings are site content and stay in Russian.
import vm from 'node:vm'

const MAX_STEPS = 240

const compact = (s, n = 34) => {
  s = String(s).replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

const fmt = (v) => {
  if (v === undefined) return 'undefined'
  if (v === null) return 'null'
  if (typeof v === 'string') return `'${v}'`
  if (v && v.__sp) return `промис «${v.name}»`
  if (v instanceof Error || (v && v.name && v.message !== undefined)) return `${v.name}`
  return String(v)
}

const show = (v) => (typeof v === 'string' ? v : fmt(v))

const stateRu = (s) => ({ pending: 'pending', fulfilled: 'fulfilled', rejected: 'rejected' })[s]

// Finds the matching closing brace, skipping string literals.
function matchBrace(code, open) {
  let depth = 0
  for (let i = open; i < code.length; i++) {
    const ch = code[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      for (i++; i < code.length && code[i] !== ch; i++) if (code[i] === '\\') i++
      continue
    }
    if (ch === '{') depth++
    if (ch === '}' && --depth === 0) return i
  }
  throw new Error('unbalanced braces')
}

// function f() {…}       -> var f = __fn("f", function f() {…})
// async function f() {…} -> var f = __async("f", function* f() {…}), await -> yield
// The line count does not change, so line numbers still match the original source.
export function transform(code) {
  const re = /(async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g
  let out = ''
  let i = 0
  let m
  while ((m = re.exec(code))) {
    const lineStart = code.lastIndexOf('\n', m.index - 1) + 1
    if (code.slice(lineStart, m.index).trim() !== '') continue
    const bodyStart = code.indexOf('{', re.lastIndex)
    const end = matchBrace(code, bodyStart)
    const isAsync = !!m[1]
    const name = m[2]
    out +=
      code.slice(i, m.index) +
      `var ${name} = ${isAsync ? '__async' : '__fn'}(${JSON.stringify(name)}, function${isAsync ? '*' : ''} ${name}(` +
      code.slice(re.lastIndex, end + 1) +
      ')'
    i = end + 1
    re.lastIndex = end + 1
  }
  out += code.slice(i)
  return out.replace(/\bawait\b/g, 'yield')
}

export function simulate(code, opts = {}) {
  const mode = opts.mode || 'browser'
  const capLogs = opts.capLogs || Infinity
  const qKeys = mode === 'node' ? ['tick', 'micro', 'timers', 'poll', 'check'] : ['micro', 'macro']
  const S = { stack: [], web: [], q: Object.fromEntries(qKeys.map((k) => [k, []])), out: [] }
  const steps = []
  const promises = []
  let notes = []
  let seq = 0
  let now = 0
  let phase = 'idle'
  let lastLine = null
  const uid = (p) => p + ++seq
  const src = transform(code)

  class Stop extends Error {}
  const prevLimit = Error.stackTraceLimit
  Error.stackTraceLimit = 200

  function callerLine() {
    const st = new Error().stack.split('\n')
    for (const l of st) {
      const mm = l.match(/example\.js:(\d+):\d+/)
      if (mm) return (lastLine = +mm[1])
    }
    return null
  }

  function lineOfFn(fn) {
    if (!fn) return null
    const f = fn.__orig || fn
    let s
    try {
      s = Function.prototype.toString.call(f)
    } catch {
      return null
    }
    const k = src.indexOf(s)
    return k < 0 ? null : src.slice(0, k).split('\n').length
  }

  function labelOf(fn) {
    if (typeof fn !== 'function') return null
    if (fn.__label) return fn.__label
    try {
      return compact(Function.prototype.toString.call(fn))
    } catch {
      return 'function'
    }
  }

  const chip = (it) => ({ id: it.id, l: it.l, k: it.k })
  const rx = (r, which) => {
    const h = which === 'f' ? r.hlF : r.hlR
    return { h: h || (which === 'f' ? 'empty → передать значение' : 'empty → пробросить ошибку'), c: r.cap ? r.cap.name : r.awaitOf ? `продолжение ${r.awaitOf} (await)` : '—' }
  }

  function snap(t, x, o = {}) {
    if (!o.force && steps.length >= MAX_STEPS) throw new Stop('max steps')
    steps.push({
      t,
      x,
      phase: o.phase || phase,
      line: o.line ?? null,
      act: o.act || null,
      stack: S.stack.map(chip),
      web: S.web.map(chip),
      q: Object.fromEntries(qKeys.map((k) => [k, S.q[k].map(chip)])),
      out: [...S.out],
      ps: promises
        .filter((p) => !p.internal)
        .map((p) => ({ id: p.id, n: p.name, s: p.state[0], r: p.state === 'pending' ? null : fmt(p.result), fr: p.fr ? p.fr.map((r) => rx(r, 'f')) : null, rr: p.rr ? p.rr.map((r) => rx(r, 'r')) : null })),
    })
  }

  function flush(t, x, o = {}) {
    const extra = notes.length ? ' ' + notes.join(' ') : ''
    notes = []
    snap(t, x + extra, o)
  }

  const withFrame = (label, k, fn) => {
    S.stack.push({ id: uid('f'), l: label, k })
    try {
      return fn()
    } finally {
      S.stack.pop()
    }
  }

  // ---------- promises (spec-like: reactions, adoption jobs, finally) ----------
  function settle(p, state, v) {
    p.state = state
    p.result = v
    const list = state === 'fulfilled' ? p.fr : p.rr
    p.fr = p.rr = null
    const jobs = list.map((r) => reactionJob(r, state, v))
    jobs.forEach((j) => S.q.micro.push(j))
    if (!p.internal || jobs.length) {
      const who = p.internal ? 'Служебный промис' : `Промис «${p.name}»`
      notes.push(`${who} → <b>${stateRu(state)}</b>${jobs.length ? `, в очередь микрозадач: ${jobs.map((j) => j.l).join(', ')}.` : ', подписчиков нет.'}`)
    }
    return jobs.length
  }

  function doResolve(p, v) {
    if (p.state !== 'pending') return
    if (v === p) return settle(p, 'rejected', new TypeError('Chaining cycle'))
    if (v && v.__sp) {
      const job = {
        id: uid('j'),
        l: `усыновить «${compact(v.name, 18)}»`,
        k: 'adopt',
        run: () => performThen(v, (x) => doResolve(p, x), (e) => doReject(p, e), null, { hlF: `resolve «${p.name}»`, hlR: `reject «${p.name}»`, internal: true }),
      }
      S.q.micro.push(job)
      notes.push(`Значение — промис, поэтому в очередь встаёт отдельная микрозадача, которая подпишется на него (${job.l}).`)
      return
    }
    settle(p, 'fulfilled', v)
  }

  function doReject(p, e) {
    if (p.state !== 'pending') return
    settle(p, 'rejected', e)
  }

  function reactionJob(r, state, v) {
    const h = state === 'fulfilled' ? r.onF : r.onR
    let k = h ? 'run' : 'skip'
    let l = h ? (state === 'fulfilled' ? r.hlF : r.hlR) : `пропуск ${r.method}`
    if (r.awaitOf) {
      k = 'run'
      l = `продолжение ${r.awaitOf}`
    }
    if (r.internal) k = 'adopt'
    return {
      id: uid('j'),
      l,
      k,
      kind: r.awaitOf ? 'await' : r.internal ? 'adopt-then' : h ? 'run' : 'skip',
      state,
      line: r.awaitOf ? r.awaitLine : lineOfFn(h),
      run: () => {
        if (!h) return state === 'fulfilled' ? doResolve(r.cap, v) : doReject(r.cap, v)
        let res
        try {
          res = h(v)
        } catch (e) {
          if (e instanceof Stop) throw e
          if (r.cap) doReject(r.cap, e)
          return
        }
        if (r.cap) doResolve(r.cap, res)
      },
    }
  }

  function performThen(p, onF, onR, cap, meta) {
    const r = { onF: typeof onF === 'function' ? onF : null, onR: typeof onR === 'function' ? onR : null, cap, ...meta }
    if (p.state === 'pending') {
      p.fr.push(r)
      p.rr.push(r)
      return false
    }
    S.q.micro.push(reactionJob(r, p.state, p.result))
    return true
  }

  function userResolvers(p) {
    let done = false
    const make = (kind) => {
      const f = function (v) {
        const line = callerLine()
        if (done) {
          snap(`Повторный ${kind}()`, `Промис уже ${p.state === 'pending' ? 'связан с другим значением' : stateRu(p.state)}: <b>вызов игнорируется</b>. Состояние промиса меняется только один раз.`, { line, act: p.id })
          return
        }
        done = true
        if (kind === 'resolve') doResolve(p, v)
        else doReject(p, v)
        flush(`${kind}(${v === undefined ? '' : fmt(v)})`, kind === 'resolve' ? 'Промис получает значение.' : 'Промис отклоняется.', { line, act: p.id })
      }
      f.__label = kind
      return f
    }
    return { resolve: make('resolve'), reject: make('reject') }
  }

  class SP {
    constructor(executor, meta) {
      this.__sp = true
      this.id = uid('p')
      this.state = 'pending'
      this.result = undefined
      this.fr = []
      this.rr = []
      this.name = (meta && meta.name) || 'new Promise(…)'
      this.internal = !!(meta && meta.internal)
      promises.push(this)
      if (meta && meta.noExec) return
      const { resolve, reject } = userResolvers(this)
      const line = callerLine()
      withFrame('new Promise(executor)', 'fn', () => {
        snap('new Promise(executor)', 'Executor <b>выполняется сразу</b>, синхронно, прямо внутри конструктора. Промис пока pending.', { line, act: this.id })
        try {
          executor(resolve, reject)
        } catch (e) {
          if (e instanceof Stop) throw e
          reject(e)
        }
      })
      lastLine = line
    }

    _then(onF, onR, method, quiet) {
      const line = quiet ? null : callerLine()
      const lab = labelOf(method === 'catch' ? onR : onF)
      const child = new SP(null, { noExec: true, internal: quiet, name: `.${method}(${lab ? compact(lab, 22) : ''})` })
      const queued = performThen(this, onF, onR, child, { hlF: labelOf(onF), hlR: labelOf(onR), method: `${method}(${lab ? compact(lab, 16) : ''})` })
      if (!quiet) {
        const has = this.state === 'fulfilled' ? typeof onF === 'function' : typeof onR === 'function'
        withFrame(`.${method}(…)`, 'fn', () =>
          snap(
            `.${method}()`,
            (queued
              ? `Промис «${this.name}» уже ${stateRu(this.state)}, поэтому реакция <b>сразу встаёт</b> в очередь микрозадач.` + (has ? '' : ' Подходящего обработчика у этого звена нет: это будет пропуск.')
              : `Промис «${this.name}» ещё pending: реакция <b>записывается в его список</b>, в очередь ничего не попадает.`) +
              (method === 'catch' ? ' catch(f) — это then(undefined, f).' : '') +
              ` Возвращается новый промис «${child.name}».`,
            { line, act: this.id }
          )
        )
        lastLine = line
      }
      return child
    }

    then(onF, onR) {
      return this._then(onF, onR, 'then', false)
    }

    catch(onR) {
      return this._then(undefined, onR, 'catch', false)
    }

    finally(onFin) {
      const lab = labelOf(onFin)
      const thenFinally = (value) => {
        const res = onFin()
        const p = res && res.__sp ? res : SP._resolved(res, true)
        return p._then(() => value, undefined, 'then', true)
      }
      const catchFinally = (reason) => {
        const res = onFin()
        const p = res && res.__sp ? res : SP._resolved(res, true)
        return p._then(() => {
          throw reason
        }, undefined, 'then', true)
      }
      thenFinally.__label = catchFinally.__label = lab
      thenFinally.__orig = catchFinally.__orig = onFin
      const line = callerLine()
      const child = new SP(null, { noExec: true, name: `.finally(${compact(lab, 22)})` })
      const queued = performThen(this, thenFinally, catchFinally, child, { hlF: lab, hlR: lab, method: 'finally' })
      withFrame('.finally(…)', 'fn', () =>
        snap(
          '.finally()',
          (queued ? `Промис «${this.name}» уже готов: реакция сразу в очереди.` : `Промис «${this.name}» pending: реакция записывается в его список.`) +
            ' finally вызывает обработчик без аргументов и пропускает исходное значение или ошибку дальше. Внутри он делает ещё один then, поэтому тратит лишние шаги очереди.',
          { line, act: this.id }
        )
      )
      lastLine = line
      return child
    }

    static _resolved(v, internal, name) {
      const p = new SP(null, { noExec: true, internal, name: name || `Promise.resolve(${v === undefined ? '' : fmt(v)})` })
      p.state = 'fulfilled'
      p.result = v
      p.fr = p.rr = null
      return p
    }

    static resolve(v) {
      if (v && v.__sp) return v
      const line = callerLine()
      const p = SP._resolved(v, false)
      withFrame(p.name, 'fn', () => snap(p.name, 'Синхронно создаётся <b>уже выполненный</b> (fulfilled) промис. Асинхронности здесь ещё нет.', { line, act: p.id }))
      lastLine = line
      return p
    }

    static reject(e) {
      const line = callerLine()
      const p = new SP(null, { noExec: true, name: `Promise.reject(${e === undefined ? '' : fmt(e)})` })
      p.state = 'rejected'
      p.result = e
      p.fr = p.rr = null
      withFrame(p.name, 'fn', () => snap(p.name, 'Синхронно создаётся <b>уже отклонённый</b> (rejected) промис.', { line, act: p.id }))
      lastLine = line
      return p
    }
  }

  // ---------- user functions: call frames, async functions as generators ----------
  function __fn(name, f) {
    const w = function (...args) {
      const line = callerLine()
      S.stack.push({ id: uid('f'), l: `${name}()`, k: 'call' })
      try {
        snap(`Вызов ${name}()`, `Новый кадр <b>${name}</b> кладётся на стек вызовов. Пока функция не вернётся, код после вызова ждёт.`, { line })
        return f.apply(this, args)
      } finally {
        S.stack.pop()
        lastLine = line
      }
    }
    w.__label = name
    w.__orig = f
    return w
  }

  function __async(name, genFn) {
    const w = function (...args) {
      const line = callerLine()
      const P = new SP(null, { noExec: true, name: `${name}()` })
      const gen = genFn.apply(this, args)
      S.stack.push({ id: uid('f'), l: `${name}()`, k: 'call' })
      snap(`Вызов async ${name}()`, `async-функция начинает выполняться <b>синхронно</b>, как обычная, и идёт до первого await. Она сразу создаёт свой промис-результат «${name}()».`, { line, act: P.id })
      resume(gen, 'next', undefined, P, name, line)
      lastLine = line
      return P
    }
    w.__label = name
    w.__orig = genFn
    return w
  }

  function resume(gen, method, arg, P, name, callLine) {
    let r
    try {
      r = gen[method](arg)
    } catch (e) {
      if (e instanceof Stop) throw e
      S.stack.pop()
      doReject(P, e)
      flush(`${name} бросила ошибку`, `Ошибка внутри async-функции отклоняет её промис.`, { act: P.id })
      return
    }
    if (r.done) {
      S.stack.pop()
      doResolve(P, r.value)
      flush(`${name} завершилась`, `Тело дошло до конца, кадр снят со стека.`, { act: P.id })
      return
    }
    const awaitLine = lastLine
    const v = r.value
    const p = v && v.__sp ? v : SP._resolved(v, true)
    const queued = performThen(p, (x) => reenter(gen, 'next', x, P, name), (e) => reenter(gen, 'throw', e, P, name), null, { awaitOf: name, awaitLine, hlF: `продолжение ${name}`, hlR: `продолжение ${name} (throw)` })
    S.stack.pop()
    snap(
      `await в ${name}`,
      queued
        ? `${v && v.__sp ? 'Промис уже выполнен' : `Значение ${fmt(v)} — не промис, его оборачивают в выполненный промис`}. ${name} <b>приостанавливается</b>, кадр снимается со стека, а продолжение <b>сразу встаёт</b> в очередь микрозадач.`
        : `Ждём промис «${p.name}», он ещё pending. ${name} <b>приостанавливается</b>, кадр снимается со стека, а продолжение подписывается на этот промис.`,
      { line: awaitLine, act: p.internal ? P.id : p.id }
    )
    lastLine = callLine ?? awaitLine
  }

  function reenter(gen, method, arg, P, name) {
    S.stack.push({ id: uid('f'), l: `${name}()`, k: 'call' })
    resume(gen, method, arg, P, name)
  }

  // ---------- host APIs: console, timers, queueMicrotask, nextTick, setImmediate, fs ----------
  const fakeLog = function (...args) {
    const line = callerLine()
    const text = args.map(show).join(' ')
    withFrame(`console.log(${compact(args.map(fmt).join(', '), 20)})`, 'fn', () => {
      S.out.push(text)
      snap(`console.log → ${text}`, `Синхронный вызов: кадр на стек, в консоли <b>${text}</b>, кадр снят.`, { line })
    })
    lastLine = line
    if (S.out.length >= capLogs) throw new Stop('cap')
  }
  fakeLog.__label = 'console.log'

  function addTimer(fn, d, interval, args) {
    const line = callerLine()
    const delay = Math.max(0, d | 0)
    const t = { id: uid('t'), l: `${labelOf(fn)} · ${delay} мс`, k: 'timer', fn, args, delay, interval, due: now + delay, seq: ++seq, cleared: false }
    S.web.push(t)
    const api = mode === 'node' ? 'libuv' : 'Web API'
    withFrame(`${interval ? 'setInterval' : 'setTimeout'}(…, ${delay})`, 'fn', () =>
      snap(
        `${interval ? 'setInterval' : 'setTimeout'}(…, ${delay})`,
        `${interval ? 'Повторяющийся таймер' : 'Таймер'} на ${delay} мс уходит в ${api}. Движок сразу идёт дальше. Колбэк попадёт в очередь ${mode === 'node' ? 'фазы timers' : 'задач'}, когда время истечёт, и не раньше, чем освободится стек.`,
        { line }
      )
    )
    lastLine = line
    timers.set(t.id, t)
    return t.id
  }
  const timers = new Map()

  function clearTimer(id) {
    const line = callerLine()
    const t = timers.get(id)
    if (!t) return
    t.cleared = true
    S.web = S.web.filter((w) => w.id !== id)
    for (const k of qKeys) S.q[k] = S.q[k].filter((j) => j.id !== id)
    withFrame('clearInterval(…)', 'fn', () => snap('clearInterval / clearTimeout', 'Таймер удалён: его колбэк больше не попадёт в очередь.', { line }))
    lastLine = line
  }

  function fakeQueueMicrotask(fn) {
    const line = callerLine()
    S.q.micro.push({ id: uid('j'), l: labelOf(fn), k: 'run', kind: 'run', line: lineOfFn(fn), run: () => fn() })
    withFrame('queueMicrotask(…)', 'fn', () => snap('queueMicrotask()', 'Функция кладётся <b>прямо в очередь микрозадач</b>. Тот же механизм, что у промисов.', { line }))
    lastLine = line
  }

  function fakeNextTick(fn, ...args) {
    const line = callerLine()
    S.q.tick.push({ id: uid('n'), l: labelOf(fn), k: 'run', kind: 'tick', line: lineOfFn(fn), run: () => fn(...args) })
    withFrame('process.nextTick(…)', 'fn', () => snap('process.nextTick()', 'Колбэк встаёт в очередь <b>nextTick</b>. Node.js разбирает её раньше очереди промисов.', { line }))
    lastLine = line
  }

  function fakeSetImmediate(fn, ...args) {
    const line = callerLine()
    S.q.check.push({ id: uid('i'), l: labelOf(fn), k: 'task', kind: 'task', line: lineOfFn(fn), run: () => fn(...args) })
    withFrame('setImmediate(…)', 'fn', () => snap('setImmediate()', 'Колбэк встаёт в очередь фазы <b>check</b>. Она идёт сразу после фазы poll.', { line }))
    lastLine = line
  }

  const ios = []
  const fakeFs = {
    readFile(path, cb) {
      const line = callerLine()
      const io = { id: uid('io'), l: 'readFile · пул потоков', k: 'io', due: now + 3, cb }
      ios.push(io)
      S.web.push(io)
      withFrame('fs.readFile(…)', 'fn', () => snap('fs.readFile()', 'Чтение файла уходит в <b>libuv</b>: его выполнит пул потоков, а JS сразу идёт дальше. Колбэк попадёт в фазу <b>poll</b>, когда файл прочитан.', { line }))
      lastLine = line
    },
  }

  // ---------- the loop ----------
  function runJob(key) {
    const job = S.q[key].shift()
    S.stack.push({ id: job.id, l: job.l, k: job.k })
    if (key === 'tick' || key === 'micro') phase = 'micro'
    const texts = {
      run: ['Микрозадача: ' + job.l, 'Берём задачу из <b>головы</b> очереди микрозадач и выполняем на стеке.'],
      skip: ['Пропуск: ' + job.l, `У звена нет обработчика для ${stateRu(job.state)}. Микрозадача ничего не выведет: она передаст ${job.state === 'fulfilled' ? 'значение' : 'ошибку'} следующему промису. Но место в очереди она занимает.`],
      adopt: ['Усыновление промиса', 'Результатом оказался промис. Отдельная микрозадача подписывается на него — это лишний шаг очереди.'],
      'adopt-then': ['Передача результата', 'Промис, на который подписались при усыновлении, готов: его результат передаётся дальше.'],
      await: [job.l, 'Промис, которого ждал await, готов: функция <b>продолжается с места остановки</b>.'],
      tick: ['process.nextTick: ' + job.l, 'Очередь nextTick разбирается раньше очереди промисов.'],
      task: ['Задача: ' + job.l, mode === 'node' ? `Фаза <b>${key}</b>: выполняем колбэк из её очереди.` : 'Event loop берёт <b>одну</b> задачу из очереди задач.'],
    }
    const [t, x] = texts[job.kind || (job.k === 'adopt' ? 'adopt' : 'run')] || texts.run
    snap(t, x, { line: job.line })
    job.run()
    S.stack.pop()
    if (notes.length) {
      const end = { skip: `Пропуск передал ${job.state === 'fulfilled' ? 'значение' : 'ошибку'} дальше.`, adopt: 'Подписка на промис оформлена.', 'adopt-then': 'Результат передан дальше.' }[job.kind] || 'Колбэк закончил работу.'
      flush(job.kind === 'task' ? 'Задача завершилась' : 'Микрозадача завершилась', end, { line: null })
    }
  }

  function drain() {
    let ran = false
    if (mode === 'node') {
      do {
        while (S.q.tick.length) (runJob('tick'), (ran = true))
        while (S.q.micro.length) (runJob('micro'), (ran = true))
      } while (S.q.tick.length)
    } else {
      while (S.q.micro.length) (runJob('micro'), (ran = true))
    }
    return ran
  }

  function afterCallback(final) {
    const pending = S.q.micro.length + (S.q.tick ? S.q.tick.length : 0)
    if (pending) {
      phase = 'micro'
      snap('Стек пуст: microtask checkpoint', mode === 'node' ? 'Колбэк закончился. Node.js разбирает очередь nextTick, затем очередь промисов, до полного опустошения.' : 'Синхронная часть задачи закончилась. Event loop разбирает очередь микрозадач <b>до конца</b>, включая микрозадачи, добавленные по ходу.')
    }
    const ran = drain()
    if (mode === 'browser' && ran && !final()) {
      phase = 'render'
      snap('Микрозадачи кончились', 'Очередь микрозадач пуста. Браузер может отрисовать кадр, если пора, и затем возьмёт следующую задачу.')
    }
  }

  function taskFromTimer(t) {
    return {
      id: t.id,
      l: labelOf(t.fn),
      k: 'timer',
      kind: 'task',
      line: lineOfFn(t.fn),
      run: () => {
        t.fn(...(t.args || []))
      },
      timer: t,
    }
  }

  function moveExpired(key) {
    const due = S.web.filter((w) => w.k === 'timer' && w.due <= now).sort((a, b) => a.due - b.due || a.seq - b.seq)
    if (!due.length) return false
    for (const t of due) {
      S.web = S.web.filter((w) => w !== t)
      S.q[key].push(taskFromTimer(t))
    }
    phase = mode === 'node' ? 'timers' : 'idle'
    snap(due.length > 1 ? 'Таймеры истекли' : 'Таймер истёк', `${mode === 'node' ? 'libuv' : 'Web API'} кладёт ${due.length > 1 ? 'колбэки' : 'колбэк'} в очередь ${mode === 'node' ? 'фазы timers' : 'задач'}. Таймеры с одинаковым временем идут в порядке регистрации.`)
    return true
  }

  function runTask(key) {
    const job = S.q[key][0]
    runJob(key)
    const t = job.timer
    if (t && t.interval && !t.cleared) {
      t.due = now + t.delay
      t.seq = ++seq
      S.web.push(t)
    }
  }

  const sandbox = {
    console: { log: fakeLog },
    setTimeout: (fn, d, ...a) => addTimer(fn, d, false, a),
    setInterval: (fn, d, ...a) => addTimer(fn, d, true, a),
    clearTimeout: clearTimer,
    clearInterval: clearTimer,
    queueMicrotask: fakeQueueMicrotask,
    Promise: SP,
    __fn,
    __async,
  }
  if (mode === 'node') {
    Object.assign(sandbox, {
      process: { nextTick: fakeNextTick },
      setImmediate: fakeSetImmediate,
      require: (m) => {
        if (m === 'node:fs' || m === 'fs') return fakeFs
        throw new Error('module ' + m)
      },
      __filename: 'example.js',
    })
  }

  let infinite = false
  try {
    const scriptChip = { id: 'script', l: mode === 'node' ? 'main.js' : '<script>', k: 'task' }
    if (mode === 'browser') {
      S.q.macro.push(scriptChip)
      snap('Старт', 'Весь скрипт — первая <b>задача</b> (macrotask). Она ждёт, пока освободится стек вызовов.', { phase: 'idle' })
      S.q.macro.shift()
    } else {
      snap('Старт', 'Node.js выполняет основной модуль целиком, и только потом запускает event loop.', { phase: 'idle' })
    }
    phase = mode === 'node' ? 'main' : 'task'
    S.stack.push({ id: 'script', l: 'глобальный код', k: 'main' })
    snap('Скрипт на стеке', 'Глобальный код выполняется синхронно, строка за строкой. Пока стек не опустеет, очереди не разбираются.')
    vm.runInNewContext(src, sandbox, { filename: 'example.js' })
    S.stack.pop()
    if (notes.length) flush('Глобальный код закончился', '')

    if (mode === 'browser') {
      const idle = () => !S.q.macro.length && !S.web.length
      afterCallback(idle)
      for (;;) {
        moveExpired('macro')
        if (!S.q.macro.length) {
          const next = S.web.filter((w) => w.k === 'timer').sort((a, b) => a.due - b.due)[0]
          if (!next) break
          const dt = next.due - now
          now = next.due
          phase = 'idle'
          snap(`Ждём ${dt} мс`, 'Стек и очереди пусты. Event loop спит, пока не сработает ближайший таймер в Web API.')
          continue
        }
        phase = 'task'
        runTask('macro')
        afterCallback(idle)
      }
    } else {
      afterCallback(() => true)
      for (let iter = 0; iter < 50; iter++) {
        // timers
        if (moveExpired('timers')) {
          phase = 'timers'
          while (S.q.timers.length) {
            runTask('timers')
            afterCallback(() => true)
          }
        }
        // poll
        phase = 'poll'
        let doneIo = ios.filter((io) => io.due <= now)
        if (!doneIo.length && !S.q.check.length && !S.web.some((w) => w.k === 'timer' && w.due <= now)) {
          const nextIo = ios.slice().sort((a, b) => a.due - b.due)[0]
          const nextT = S.web.filter((w) => w.k === 'timer').sort((a, b) => a.due - b.due)[0]
          const target = Math.min(nextIo ? nextIo.due : Infinity, nextT ? nextT.due : Infinity)
          if (target === Infinity) break
          now = target
          snap('Фаза poll: ждём', 'Очереди пусты. Node.js ждёт в фазе poll новые события ввода-вывода, но не дольше, чем до ближайшего таймера.')
          doneIo = ios.filter((io) => io.due <= now)
        }
        for (const io of doneIo) {
          ios.splice(ios.indexOf(io), 1)
          S.web = S.web.filter((w) => w !== io)
          S.q.poll.push({ id: io.id, l: 'колбэк readFile', k: 'io', kind: 'task', line: lineOfFn(io.cb), run: () => io.cb(null, '…') })
        }
        if (doneIo.length) snap('Файл прочитан', 'libuv закончил чтение: колбэк встаёт в очередь фазы <b>poll</b>.')
        while (S.q.poll.length) {
          runTask('poll')
          afterCallback(() => true)
        }
        // check
        if (S.q.check.length) {
          phase = 'check'
          snap('Фаза check', 'После poll идёт фаза check: здесь выполняются колбэки setImmediate.')
          const n = S.q.check.length
          for (let i = 0; i < n; i++) {
            runTask('check')
            afterCallback(() => true)
          }
        }
        if (!S.web.length && !qKeys.some((k) => S.q[k].length)) break
        phase = 'timers'
        snap('Новая итерация цикла', 'Цикл возвращается к фазе timers.')
      }
    }
    phase = 'idle'
    snap('Готово', `Все очереди пусты, работы больше нет. Итог: <b>${S.out.join(' ') || 'ничего не выведено'}</b>.`, { force: true })
  } catch (e) {
    if (!(e instanceof Stop)) throw e
    infinite = true
    snap('…и так бесконечно', `Дальше всё повторяется без конца, поэтому симуляция остановлена. Вывод на этот момент: <b>${S.out.join(' ')}</b> …`, { force: true })
  } finally {
    Error.stackTraceLimit = prevLimit
  }
  return { steps, out: S.out, infinite, queues: qKeys }
}
