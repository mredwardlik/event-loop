// All examples. `expected` is the answer from the notes; the build checks it against a real
// Node.js run and the simulator. A trailing "…" means the output never ends (see capLogs).
// Titles and summaries are site content and stay in Russian.

const ladder = `<div class="scroll"><div class="lad">
<div></div><div class="h">раунд 1</div><div class="h">раунд 2</div><div class="h">раунд 3</div><div class="h">раунд 4</div>
<div class="rh">Цепочка 1</div>
<div class="lc"><span class="o">1</span><span class="n">1</span><small>log(1)</small></div>
<div class="lc"><span class="o">3</span><span class="n">2</span><small>log(2)</small></div>
<div class="lc skip"><span class="o">5</span><span class="n no">—</span><small>catch(3)</small></div>
<div class="lc hit"><span class="o">7</span><span class="n">4</span><small>log(4)</small></div>
<div class="rh">Цепочка 2</div>
<div class="lc skip"><span class="o">2</span><span class="n no">—</span><small>then(5)</small></div>
<div class="lc skip"><span class="o">4</span><span class="n no">—</span><small>then(6)</small></div>
<div class="lc hit"><span class="o">6</span><span class="n">7</span><small>log(7)</small></div>
<div class="lc"><span class="o">8</span><span class="n">8</span><small>log(8)</small></div>
</div></div>
<p class="note">Маленькие цифры — порядок выполнения микрозадач. Пунктир — пропуск: у звена нет подходящего обработчика, оно только передаёт значение или ошибку дальше.</p>`

export const groups = [
  { id: 'el', title: 'Задачи на Event Loop' },
  { id: 'int', title: '10 задач с JavaScript Promise для собеседования' },
  { id: 'node', title: 'Node.js Event Loop' },
]

export const examples = [
  {
    id: 'el-1',
    group: 'el',
    title: '1. Простой пример',
    code: `console.log('1')
setTimeout(() => console.log('2'), 0)
Promise.resolve()
  .then(() => console.log('3'))
  .then(() => setTimeout(() => console.log('4')))
console.log('5')`,
    expected: '1 5 3 2 4',
    summary: `<p>Синхронно выводятся <code>1</code> и <code>5</code>. Затем микрозадачи: <code>3</code>, а следующий <code>then</code> только ставит таймер для <code>4</code>. Таймер <code>2</code> был поставлен раньше, ещё в синхронном коде, поэтому из очереди задач сначала выходит <code>2</code>, потом <code>4</code>.</p>`,
  },
  {
    id: 'el-2',
    group: 'el',
    title: '2. Очередь макрозадач',
    code: `console.log('1')
setTimeout(() => console.log('2'), 0)
Promise.resolve()
  .then(() => console.log('3'))
  .then(() => setTimeout(() => console.log('4')))
console.log('5')

function foo1() {
  console.log('foo1')
  return setTimeout(() => {
    foo1()
  })
}

foo1()`,
    expected: '1 5 foo1 3 2 foo1 4 foo1 foo1 foo1 …',
    capLogs: 10,
    summary: `<p><code>foo1</code> при каждом вызове ставит новый <code>setTimeout</code> на саму себя. Задачи из очереди выполняются по одной, в порядке постановки, поэтому между вызовами <code>foo1</code> успевают выполниться <code>2</code> и <code>4</code>. Цикл бесконечный, но страница не зависает: между задачами браузер может рисовать и обрабатывать события.</p>`,
  },
  {
    id: 'el-3',
    group: 'el',
    title: '3. Очередь микрозадач',
    code: `console.log('1')
setTimeout(() => console.log('2'), 0)
Promise.resolve()
  .then(() => console.log('3'))
  .then(() => setTimeout(() => console.log('4')))
console.log('5')

function foo2() {
  console.log('foo2')
  Promise.resolve().then(() => {
    foo2()
  })
}

foo2()`,
    expected: '1 5 foo2 3 foo2 foo2 foo2 …',
    capLogs: 10,
    summary: `<p><code>foo2</code> каждый раз ставит себя в <b>очередь микрозадач</b>. Эта очередь разбирается до полного опустошения, а она никогда не пустеет. Поэтому таймер <code>2</code> и таймер с <code>4</code> так и не выполнятся: задачи ждут, пока закончатся микрозадачи. Сравни с примером 2, где та же рекурсия через <code>setTimeout</code> ничего не блокирует.</p>`,
  },
  {
    id: 'el-4',
    group: 'el',
    title: '4. Бесконечная рекурсия через микрозадачи',
    code: `function loop() {
  console.log('tick')
  Promise.resolve().then(loop)
}

loop()`,
    expected: 'tick tick tick …',
    capLogs: 6,
    summary: `<ul><li><b>Переполнения стека не будет.</b> <code>loop</code> не вызывает себя напрямую, а ставит следующий вызов в очередь микрозадач. Текущий вызов завершается, и стек очищается.</li><li><b>Event loop заблокирован.</b> Каждый <code>loop</code> добавляет новую микрозадачу, очередь никогда не пустеет, поэтому таймеры, события и отрисовка не выполнятся. Это тот же <code>while (true)</code>, только на промисах.</li><li><b>Как починить:</b> <code>setTimeout(loop, 0)</code>, тогда между вызовами успеют выполниться другие задачи.</li></ul>`,
  },
  {
    id: 'el-5',
    group: 'el',
    title: '5. Две цепочки then и catch',
    curated: 'chains',
    code: `Promise.resolve()
  .then(() => console.log(1))
  .then(() => console.log(2))
  .catch(() => console.log(3))
  .then(() => console.log(4))

Promise.reject()
  .then(() => console.log(5))
  .then(() => console.log(6))
  .catch(() => console.log(7))
  .then(() => console.log(8))`,
    expected: '1 2 7 4 8',
    summary: `<p>Обе цепочки идут в ногу: каждая микрозадача, завершаясь, ставит в конец очереди задачу следующего звена своей цепочки. Каждое звено стоит один «раунд», даже если оно ничего не делает.</p>${ladder}
<ol class="rules"><li><code>.then()</code> на <b>уже готовом</b> промисе сразу ставит микрозадачу, на <b>pending</b>-промисе только подписывается.</li><li>Каждый <code>.then</code>/<code>.catch</code> возвращает <b>новый</b> промис, и каждое звено — отдельная микрозадача. Ошибка протекает сквозь <code>then</code> без <code>onRejected</code>, значение — сквозь <code>catch</code>, по звену за раунд.</li><li>Цепочке 2 нужно 3 звена до <code>catch(7)</code>, цепочке 1 — 4 звена до <code>then(4)</code>. Поэтому 7 раньше 4.</li><li><code>catch</code>, который не бросил ошибку, возвращает fulfilled-промис, поэтому <code>then(8)</code> срабатывает. 3, 5 и 6 не печатаются.</li></ol>
<p><b>Проверь себя:</b> без <code>.catch(() =&gt; console.log(3))</code> вывод будет <code>1 2 4 7 8</code>.</p>`,
  },
  {
    id: 'el-6',
    group: 'el',
    title: '6. Микрозадачи внутри макрозадачи',
    curated: 'timers',
    code: `console.log('A')
setTimeout(() => {
  console.log('B')
  Promise.resolve().then(() => console.log('C'))
}, 0)
setTimeout(() => console.log('D'), 100)
Promise.resolve().then(() => console.log('E'))
queueMicrotask(() => console.log('F'))
console.log('G')`,
    expected: 'A G E F B C D',
    summary: `<p>Синхронно <code>A</code> и <code>G</code>. Затем все микрозадачи скрипта: <code>E</code> и <code>F</code>. Затем одна задача — колбэк первого таймера: <code>B</code>. После неё снова все микрозадачи, поэтому <code>C</code> выводится раньше, чем срабатывает таймер <code>D</code> через 100 мс.</p>`,
  },
  {
    id: 'el-7',
    group: 'el',
    title: '7. async/await и new Promise',
    code: `function sync() {
  console.log('A')
}

async function async1() {
  console.log('B')
  await async2()
  console.log('C')
}

async function async2() {
  console.log('D')
  await sync()
  console.log('E')
}

console.log('F')

async1()

new Promise(function (resolve) {
  console.log('H')
  resolve()
  console.log('I')
})
  .then(() => console.log('J'))
  .then(() => console.log('K'))

console.log('L')`,
    expected: 'F B D A H I L E J C K',
    summary: `<ol class="rules"><li><b>Синхронно: <code>F B D A H I L</code>.</b> Тело async-функции до первого <code>await</code> выполняется сразу, выражение после <code>await</code> тоже. Executor <code>new Promise</code> синхронный, а <code>resolve()</code> его не прерывает.</li><li><b><code>await x</code> ≈ <code>Promise.resolve(x).then(продолжение)</code>.</b> <code>sync()</code> вернула не промис, поэтому продолжение <code>async2</code> (E) сразу в очереди. Промис <code>async2()</code> pending, поэтому продолжение <code>async1</code> (C) только подписывается на него.</li><li><b>Очередь:</b> <code>[E, J]</code> → после E промис <code>async2</code> выполнен, в очередь встаёт C → <code>[J, C]</code> → после J встаёт K → <code>[C, K]</code>.</li></ol><p>В старых движках (до V8 7.2) <code>await</code> на промисе стоил два лишних шага, и вывод был бы <code>… E J K C</code>.</p>`,
  },
  {
    id: 'el-8',
    group: 'el',
    title: '8. setInterval, finally и повторный reject',
    code: `console.log(1)
const interval = setInterval(function () {
  console.log('interval')
}, 0)

const promise = new Promise((res, rej) => {
  console.log(2)
  setTimeout(() => {
    console.log(3)
    res()
  }, 0)
  setTimeout(() => {
    Promise.resolve(11).then(console.log)
    console.log(4)
    rej()
  }, 0)

  console.log(5)
})

promise
  .then(() => {
    console.log(6)
  })
  .finally(() => {
    console.log('finally')
    setTimeout(() => clearInterval(interval), 0)
  })
  .catch(() => {
    console.log(7)
  })
  .then(() => {
    console.log(8)
    Promise.resolve(9).then(console.log)
  })
console.log(10)`,
    expected: '1 2 5 10 interval 3 6 finally 8 9 4 11 interval',
    summary: `<ol class="rules"><li><b>Синхронно: <code>1 2 5 10</code>.</b> Промис pending, вся цепочка только подписана.</li><li>Три таймера с нулевой задержкой срабатывают в порядке регистрации: первым <code>setInterval</code> → <code>interval</code>.</li><li>Таймер с <code>3</code> вызывает <code>res()</code>, и до следующей задачи отрабатывает вся цепочка: <code>6</code>, <code>finally</code> (ставит таймер на <code>clearInterval</code>), пропуск <code>catch</code>, <code>8</code>, <code>9</code>.</li><li>Таймер с <code>4</code>: <code>4</code>, затем микрозадача <code>11</code>. <code>rej()</code> ничего не делает: промис меняет состояние только один раз, поэтому <code>7</code> не печатается никогда.</li><li>Интервал перезапустился раньше таймера из <code>finally</code> и успевает сработать ещё раз, потом его очищают.</li></ol>`,
  },
  {
    id: 'int-1',
    group: 'int',
    title: '№1. Конструктор Promise',
    code: `console.log('start')

const promise1 = new Promise((resolve, reject) => {
  console.log(1)
})

console.log('end')`,
    expected: 'start 1 end',
    summary: `<p>Колбэк, переданный в <code>new Promise(callback)</code>, выполняется <b>сразу</b>, синхронно. Поэтому <code>1</code> печатается между <code>start</code> и <code>end</code>.</p>`,
  },
  {
    id: 'int-2',
    group: 'int',
    title: '№2. .then()',
    code: `console.log('start')

const promise1 = new Promise((resolve, reject) => {
  console.log(1)
  resolve(2)
})

promise1.then((res) => {
  console.log(res)
})

console.log('end')`,
    expected: 'start 1 end 2',
    summary: `<p>Executor синхронный: <code>start</code>, <code>1</code>. Колбэк <code>.then</code> — микрозадача: даже на уже выполненном промисе он выполнится только после синхронного кода, поэтому <code>2</code> после <code>end</code>.</p>`,
  },
  {
    id: 'int-3',
    group: 'int',
    title: '№3. resolve()',
    code: `console.log('start')

const promise1 = new Promise((resolve, reject) => {
  console.log(1)
  resolve(2)
  console.log(3)
})

promise1.then((res) => {
  console.log(res)
})

console.log('end')`,
    expected: 'start 1 3 end 2',
    summary: `<p><code>resolve</code> <b>не прерывает</b> executor: он только меняет состояние промиса, и код после него выполняется. Поэтому <code>3</code> печатается сразу после <code>1</code>.</p>`,
  },
  {
    id: 'int-4',
    group: 'int',
    title: '№4. resolve() не вызывается',
    code: `console.log('start')

const promise1 = new Promise((resolve, reject) => {
  console.log(1)
})

promise1.then((res) => {
  console.log(2)
})

console.log('end')`,
    expected: 'start 1 end',
    summary: `<p><code>resolve</code> не вызывается, поэтому промис навсегда остаётся <b>pending</b>. Реакция <code>.then</code> записана в его список, но никогда не попадёт в очередь, и <code>2</code> не выводится. Загляни в инспектор промиса на последнем шаге.</p>`,
  },
  {
    id: 'int-5',
    group: 'int',
    title: '№5. Промис из функции',
    code: `console.log('start')

const fn = () =>
  new Promise((resolve, reject) => {
    console.log(1)
    resolve('success')
  })

console.log('middle')

fn().then((res) => {
  console.log(res)
})

console.log('end')`,
    expected: 'start middle 1 end success',
    summary: `<p>Функция <code>fn</code> только запутывает. Executor выполняется в момент вызова <code>fn()</code>, а не в момент объявления, поэтому <code>1</code> после <code>middle</code>. Сначала весь синхронный код, затем микрозадача с <code>success</code>.</p>`,
  },
  {
    id: 'int-6',
    group: 'int',
    title: '№6. Fulfilled Promise',
    code: `console.log('start')

Promise.resolve(1).then((res) => {
  console.log(res)
})

Promise.resolve(2).then((res) => {
  console.log(res)
})

console.log('end')`,
    expected: 'start end 1 2',
    summary: `<p><code>Promise.resolve(1)</code> синхронно создаёт уже выполненный промис, и его <code>.then</code> сразу встаёт в очередь микрозадач. Обе реакции ждут конца синхронного кода и выполняются в порядке постановки.</p>`,
  },
  {
    id: 'int-7',
    group: 'int',
    title: '№7. setTimeout vs Promise',
    code: `console.log('start')

setTimeout(() => {
  console.log('setTimeout')
})

Promise.resolve().then(() => {
  console.log('resolve')
})

console.log('end')`,
    expected: 'start end resolve setTimeout',
    summary: `<p>Хотя <code>setTimeout</code> стоит в коде раньше, его колбэк — <b>задача</b>, а колбэк промиса — <b>микрозадача</b>. После синхронного кода сначала разбираются все микрозадачи, и только потом берётся задача.</p>`,
  },
  {
    id: 'int-8',
    group: 'int',
    title: '№8. Микрозадачи смешиваются с макрозадачами',
    code: `const promise = new Promise((resolve, reject) => {
  console.log(1)
  setTimeout(() => {
    console.log('timerStart')
    resolve('success')
    console.log('timerEnd')
  }, 0)
  console.log(2)
})

promise.then((res) => {
  console.log(res)
})

console.log(4)`,
    expected: '1 2 4 timerStart timerEnd success',
    summary: `<p>Ловушка: после синхронного кода промис ещё <b>pending</b>, поэтому микрозадач нет. <code>resolve</code> вызывается только внутри таймера. Он ставит реакцию в очередь, но таймер сначала доделывает свою задачу (<code>timerEnd</code>), и только потом выполняется микрозадача <code>success</code>.</p>`,
  },
  {
    id: 'int-9',
    group: 'int',
    title: '№9. Задачи по одной, микрозадачи между ними',
    code: `const timer1 = setTimeout(() => {
  console.log('timer1')

  const promise1 = Promise.resolve().then(() => {
    console.log('promise1')
  })
}, 0)

const timer2 = setTimeout(() => {
  console.log('timer2')
}, 0)`,
    expected: 'timer1 promise1 timer2',
    summary: `<p>Цикл не выполняет все задачи подряд. Он берёт <b>одну</b> задачу, затем все появившиеся микрозадачи, затем следующую задачу. Поэтому <code>promise1</code> врезается между двумя таймерами.</p>`,
  },
  {
    id: 'int-10',
    group: 'int',
    title: '№10. Типичный вопрос с собеседования',
    code: `console.log('start')

const promise1 = Promise.resolve().then(() => {
  console.log('promise1')
  const timer2 = setTimeout(() => {
    console.log('timer2')
  }, 0)
})

const timer1 = setTimeout(() => {
  console.log('timer1')
  const promise2 = Promise.resolve().then(() => {
    console.log('promise2')
  })
}, 0)

console.log('end')`,
    expected: 'start end promise1 timer1 promise2 timer2',
    summary: `<ol class="rules"><li>Синхронный код: <code>start</code>, <code>end</code>.</li><li>Все микрозадачи: <code>promise1</code>. Она ставит <code>timer2</code>, но <code>timer1</code> уже стоит в очереди раньше.</li><li>Первая задача: <code>timer1</code>, она добавляет микрозадачу.</li><li>Все новые микрозадачи: <code>promise2</code>.</li><li>Следующая задача: <code>timer2</code>.</li></ol>`,
  },
  {
    id: 'node-1',
    group: 'node',
    title: 'nextTick, промис, setImmediate и setTimeout в колбэке I/O',
    mode: 'node',
    code: `const fs = require('node:fs')

fs.readFile(__filename, () => {
  setTimeout(() => console.log('timeout'), 0)
  setImmediate(() => console.log('immediate'))
  process.nextTick(() => console.log('nextTick'))
  Promise.resolve().then(() => console.log('promise'))
})`,
    expected: 'nextTick promise immediate timeout',
    summary: `<p>Модель Node.js: цикл проходит фазы <b>timers → poll → check</b>, а после <b>каждого</b> колбэка разбирает сначала очередь <code>process.nextTick</code>, затем очередь промисов.</p><ul><li>Колбэк <code>readFile</code> выполняется в фазе poll. Сразу после него — <code>nextTick</code>, затем <code>promise</code>.</li><li>После poll идёт check, поэтому <code>immediate</code> раньше, чем <code>timeout</code>: таймеры будут только на следующей итерации.</li><li>В основном модуле, вне колбэка I/O, порядок <code>setTimeout(…, 0)</code> и <code>setImmediate</code> не определён.</li></ul><p class="note">Симулятор упрощает Node.js: фазы pending, idle/prepare и close здесь не показаны.</p>`,
  },
]
