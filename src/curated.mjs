// Two examples with hand-written steps and narration (from the first version of the visualizer).
// The step format matches what simulate() in engine.mjs produces.
// Narration strings are site content and stay in Russian.

const F = (id, l) => ({ id, l, k: 'fn' })
const J = (id, l, k = 'run') => ({ id, l, k })
const clone = (x) => JSON.parse(JSON.stringify(x))

function makeSteps(init, defs) {
  const st = clone(init)
  return defs.map(([meta, fn]) => {
    if (fn) fn(st)
    const s = clone(st)
    return { t: meta.t, x: meta.x, phase: meta.phase, line: meta.line ?? null, act: meta.act || null, round: meta.round || null, stack: s.stack, web: s.web, q: { micro: s.micro, macro: s.macro }, out: s.out, pr: s.pr }
  })
}
const take = (s) => {
  s.stack = [s.micro.shift()]
}
const init = () => ({ stack: [], web: [], micro: [], macro: [{ id: 'script', l: '<script>', k: 'task' }], out: [], pr: {} })

export const chains = [
  [['P1', 'resolve()'], ['p1a', 'then 1'], ['p1b', 'then 2'], ['p1c', 'catch 3'], ['p1d', 'then 4']],
  [['P2', 'reject()'], ['p2a', 'then 5'], ['p2b', 'then 6'], ['p2c', 'catch 7'], ['p2d', 'then 8']],
]
export const handlers = { p1a: ['() => log(1)', null], p1b: ['() => log(2)', null], p1c: [null, '() => log(3)'], p1d: ['() => log(4)', null], p2a: ['() => log(5)', null], p2b: ['() => log(6)', null], p2c: [null, '() => log(7)'], p2d: ['() => log(8)', null] }

export const chainSteps = makeSteps(init(), [
  [{ phase: 'idle', t: 'Старт', x: 'Весь файл — это первая <b>задача</b> (macrotask). Она лежит в task queue и ждёт, пока освободится call stack.' }],
  [{ phase: 'task', t: 'Скрипт на стеке', x: 'Event loop берёт задачу и кладёт на стек глобальный контекст. Дальше код выполняется синхронно, строка за строкой. Пока стек не опустеет, очереди никто не трогает.' }, (s) => { s.macro.shift(); s.stack = [{ id: 'script', l: 'глобальный код', k: 'main' }] }],
  [{ phase: 'task', line: 1, act: 'P1', t: 'Promise.resolve()', x: 'Синхронно создаётся уже выполненный (fulfilled) промис P1. Асинхронности здесь пока нет.' }, (s) => { s.stack.push(F('f1', 'Promise.resolve()')); s.pr.P1 = 'f' }],
  [{ phase: 'task', line: 2, act: 'p1a', t: '.then(1) на готовом промисе', x: '.then() возвращает <b>новый</b> промис. P1 уже fulfilled, поэтому реакция сразу встаёт в очередь микрозадач. Но колбэк не вызывается: колбэки промисов никогда не выполняются синхронно.' }, (s) => { s.stack.pop(); s.stack.push(F('f2', '.then(() => log(1))')); s.pr.p1a = 'p'; s.micro.push(J('j1', 'log(1)')) }],
  [{ phase: 'task', line: 3, act: 'p1b', t: '.then(2) на pending-промисе', x: 'Этот .then вешается на промис из прошлого шага, а тот ещё pending. Запись появляется <b>в родителе</b>: в список реакций промиса then 1 кладутся колбэк и resolve/reject нового промиса (смотри инспектор под промисами). В очередь ничего не попадает.' }, (s) => { s.stack.pop(); s.stack.push(F('f3', '.then(() => log(2))')); s.pr.p1b = 'p' }],
  [{ phase: 'task', line: 4, act: 'p1c', t: '.catch(3)', x: '.catch(f) — это .then(undefined, f): обработчик есть только для ошибки. Промис-родитель pending, так что это снова просто подписка.' }, (s) => { s.stack.pop(); s.stack.push(F('f4', '.catch(() => log(3))')); s.pr.p1c = 'p' }],
  [{ phase: 'task', line: 5, act: 'p1d', t: '.then(4)', x: 'Последнее звено первой цепочки. В очереди одна микрозадача, три колбэка ждут, пока выполнится их звено-родитель.' }, (s) => { s.stack.pop(); s.stack.push(F('f5', '.then(() => log(4))')); s.pr.p1d = 'p' }],
  [{ phase: 'task', line: 7, act: 'P2', t: 'Promise.reject()', x: 'Синхронно создаётся отклонённый (rejected) промис P2.' }, (s) => { s.stack.pop(); s.stack.push(F('f6', 'Promise.reject()')); s.pr.P2 = 'r' }],
  [{ phase: 'task', line: 8, act: 'p2a', t: '.then(5) на отклонённом промисе', x: 'P2 уже rejected, значит реакция сразу идёт в очередь. Но у .then нет второго аргумента (onRejected): эта микрозадача ничего не выведет, а только передаст ошибку дальше. <b>Пропуск — тоже полноценная микрозадача.</b>' }, (s) => { s.stack.pop(); s.stack.push(F('f7', '.then(() => log(5))')); s.pr.p2a = 'p'; s.micro.push(J('j2', 'then(5) пропуск', 'skip')) }],
  [{ phase: 'task', line: 9, act: 'p2b', t: '.then(6)', x: 'Подписка на pending-промис. Очередь не меняется.' }, (s) => { s.stack.pop(); s.stack.push(F('f8', '.then(() => log(6))')); s.pr.p2b = 'p' }],
  [{ phase: 'task', line: 10, act: 'p2c', t: '.catch(7)', x: 'Подписка. У этого звена есть обработчик ошибки — до него ошибка и должна доползти.' }, (s) => { s.stack.pop(); s.stack.push(F('f9', '.catch(() => log(7))')); s.pr.p2c = 'p' }],
  [{ phase: 'task', line: 11, act: 'p2d', t: '.then(8)', x: 'Синхронный проход окончен: создано 10 промисов, а в очереди микрозадач ровно две задачи, по одной от каждой цепочки.' }, (s) => { s.stack.pop(); s.stack.push(F('f10', '.then(() => log(8))')); s.pr.p2d = 'p' }],
  [{ phase: 'micro', t: 'Стек пуст: microtask checkpoint', x: 'Глобальный код завершился. Прежде чем брать новую задачу, event loop разбирает очередь микрозадач <b>до полного опустошения</b>, включая те, что добавятся по ходу.' }, (s) => { s.stack = [] }],
  [{ phase: 'micro', line: 2, act: 'p1a', round: 1, t: 'Раунд 1: log(1)', x: 'Из головы очереди берётся первая микрозадача. Колбэк выполняется на стеке, в консоли 1.' }, (s) => { take(s); s.out.push('1') }],
  [{ phase: 'micro', act: 'p1b', round: 1, t: 'then(1) выполнен', x: 'Колбэк вернул undefined, и промис звена then(1) стал fulfilled. Его подписчик then(2) встаёт <b>в конец</b> очереди, за пропуском then(5).' }, (s) => { s.stack = []; s.pr.p1a = 'f'; s.micro.push(J('j3', 'log(2)')) }],
  [{ phase: 'micro', line: 8, act: 'p2a', round: 1, t: 'Раунд 1: пропуск then(5)', x: 'Обработчика ошибки у then(5) нет, поэтому срабатывает встроенный «проброс» <code>e => { throw e }</code>. 5 не печатается.' }, (s) => { take(s) }],
  [{ phase: 'micro', act: 'p2b', round: 1, t: 'then(5) отклонён', x: 'Промис звена then(5) отклонён той же ошибкой. Его подписчик then(6) встаёт в конец очереди, тоже как пропуск.' }, (s) => { s.stack = []; s.pr.p2a = 'r'; s.micro.push(J('j4', 'then(6) пропуск', 'skip')) }],
  [{ phase: 'micro', line: 3, act: 'p1b', round: 2, t: 'Раунд 2: log(2)', x: 'Выполняется log(2), в консоли 2.' }, (s) => { take(s); s.out.push('2') }],
  [{ phase: 'micro', act: 'p1c', round: 2, t: 'then(2) выполнен', x: 'Следующее звено — catch(3). Обработчика успеха у него нет, поэтому в очередь идёт пропуск: значение просто пройдёт насквозь.' }, (s) => { s.stack = []; s.pr.p1b = 'f'; s.micro.push(J('j5', 'catch(3) пропуск', 'skip')) }],
  [{ phase: 'micro', line: 9, act: 'p2b', round: 2, t: 'Раунд 2: пропуск then(6)', x: 'Ошибка снова пробрасывается дальше. 6 не печатается.' }, (s) => { take(s) }],
  [{ phase: 'micro', act: 'p2c', round: 2, t: 'Ошибка дошла до catch(7)', x: 'У catch(7) <b>есть</b> onRejected, и в очередь встаёт настоящий колбэк. Вторая цепочка дошла до обработчика на 3-м звене, а первая доберётся до then(4) только на 4-м.' }, (s) => { s.stack = []; s.pr.p2b = 'r'; s.micro.push(J('j6', 'log(7)')) }],
  [{ phase: 'micro', line: 4, act: 'p1c', round: 3, t: 'Раунд 3: пропуск catch(3)', x: 'Обработчика успеха нет, значение проходит насквозь. 3 не печатается: ошибки в этой цепочке не было.' }, (s) => { take(s) }],
  [{ phase: 'micro', act: 'p1d', round: 3, t: 'log(4) встаёт за log(7)', x: 'Звено catch(3) fulfilled тем же undefined. log(4) встаёт в очередь, но <b>после log(7)</b>. Вот здесь 7 и обгоняет 4.' }, (s) => { s.stack = []; s.pr.p1c = 'f'; s.micro.push(J('j7', 'log(4)')) }],
  [{ phase: 'micro', line: 10, act: 'p2c', round: 3, t: 'Раунд 3: log(7)', x: 'catch перехватил ошибку, в консоли 7.' }, (s) => { take(s); s.out.push('7') }],
  [{ phase: 'micro', act: 'p2d', round: 3, t: 'Цепочка «выздоровела»', x: 'Обработчик catch завершился без ошибки, поэтому промис catch(7) <b>fulfilled</b>. Значит then(8) выполнится.' }, (s) => { s.stack = []; s.pr.p2c = 'f'; s.micro.push(J('j8', 'log(8)')) }],
  [{ phase: 'micro', line: 5, act: 'p1d', round: 4, t: 'Раунд 4: log(4)', x: 'В консоли 4. Подписчиков у последнего промиса нет, в очередь ничего не добавится.' }, (s) => { take(s); s.out.push('4') }],
  [{ phase: 'micro', line: 11, act: 'p2d', round: 4, t: 'Раунд 4: log(8)', x: 'В консоли 8.' }, (s) => { s.pr.p1d = 'f'; take(s); s.out.push('8') }],
  [{ phase: 'render', t: 'Очереди пусты: 1 2 7 4 8', x: 'Микрозадач нет, task queue пуста. Браузер может отрисовать кадр и ждёт новых задач: клика, таймера, ответа сети.' }, (s) => { s.stack = []; s.pr.p2d = 'f' }],
])

export const timerSteps = makeSteps(init(), [
  [{ phase: 'idle', t: 'Старт', x: 'Скрипт — первая задача в task queue.' }],
  [{ phase: 'task', t: 'Скрипт на стеке', x: 'Глобальный код выполняется синхронно.' }, (s) => { s.macro.shift(); s.stack = [{ id: 'script', l: 'глобальный код', k: 'main' }] }],
  [{ phase: 'task', line: 1, t: "console.log('A')", x: 'Обычный синхронный вызов: кадр кладётся на стек, выполняется и снимается. В консоли A.' }, (s) => { s.stack.push(F('c1', "console.log('A')")); s.out.push('A') }],
  [{ phase: 'task', line: 2, t: 'setTimeout(cbB, 0)', x: 'setTimeout — не часть языка JavaScript, это <b>Web API</b> браузера. Движок передаёт браузеру колбэк и задержку и сразу идёт дальше. Отсчёт идёт вне JS-потока.' }, (s) => { s.stack.pop(); s.stack.push(F('c2', 'setTimeout(cbB, 0)')); s.web.push({ id: 'tB', l: 'cbB · 0 мс', k: 'timer' }) }],
  [{ phase: 'task', line: 6, t: 'setTimeout(cbD, 100)', x: 'Второй таймер, на 100 мс. Теперь в Web API тикают два таймера.' }, (s) => { s.stack.pop(); s.stack.push(F('c3', 'setTimeout(cbD, 100)')); s.web.push({ id: 'tD', l: 'cbD · 100 мс', k: 'timer' }) }],
  [{ phase: 'task', line: 6, t: 'Таймер B истёк', x: 'Пока выполнялся код, таймер B истёк. Браузер переложил cbB в task queue. Выполнить его нельзя: стек занят глобальным кодом.' }, (s) => { s.stack.pop(); s.web = s.web.filter((w) => w.id !== 'tB'); s.macro.push({ id: 'tB', l: 'cbB', k: 'timer' }) }],
  [{ phase: 'task', line: 7, t: '.then(cbE)', x: 'Промис уже fulfilled, поэтому колбэк E сразу встаёт в <b>очередь микрозадач</b>.' }, (s) => { s.stack.push(F('c4', 'Promise.resolve().then(cbE)')); s.micro.push(J('mE', 'log(E)')) }],
  [{ phase: 'task', line: 8, t: 'queueMicrotask(cbF)', x: 'queueMicrotask кладёт функцию прямо в очередь микрозадач. Это тот же механизм, что у промисов.' }, (s) => { s.stack.pop(); s.stack.push(F('c5', 'queueMicrotask(cbF)')); s.micro.push(J('mF', 'log(F)')) }],
  [{ phase: 'task', line: 9, t: "console.log('G')", x: 'Последняя строка, в консоли G.' }, (s) => { s.stack.pop(); s.stack.push(F('c6', "console.log('G')")); s.out.push('G') }],
  [{ phase: 'micro', t: 'Задача окончена', x: 'В очередях лежат микрозадачи E, F и задача cbB. Правило: после каждой задачи выполняются <b>все</b> микрозадачи, и только потом следующая задача.' }, (s) => { s.stack = [] }],
  [{ phase: 'micro', line: 7, t: 'Микрозадача E', x: 'В консоли E.' }, (s) => { take(s); s.out.push('E') }],
  [{ phase: 'micro', line: 8, t: 'Микрозадача F', x: 'В консоли F.' }, (s) => { take(s); s.out.push('F') }],
  [{ phase: 'render', t: 'Возможность отрисовки', x: 'Микрозадачи кончились, браузер может отрисовать кадр: rAF, style, layout, paint. Рендер бывает не на каждом обороте, а примерно раз в 16,7 мс при 60 Гц и только если что-то изменилось.' }, (s) => { s.stack = [] }],
  [{ phase: 'task', line: 3, t: 'Следующая задача: cbB', x: 'Event loop берёт <b>одну</b> задачу из task queue. В консоли B.' }, (s) => { s.stack = [s.macro.shift()]; s.out.push('B') }],
  [{ phase: 'task', line: 4, t: 'Микрозадача изнутри задачи', x: 'Внутри cbB создаётся промис, и колбэк C встаёт в очередь микрозадач.' }, (s) => { s.stack.push(F('c7', 'Promise.resolve().then(cbC)')); s.micro.push(J('mC', 'log(C)')) }],
  [{ phase: 'micro', t: 'cbB закончился', x: 'Перед следующей задачей снова опустошается очередь микрозадач.' }, (s) => { s.stack = [] }],
  [{ phase: 'micro', line: 4, t: 'Микрозадача C', x: 'В консоли C. Он обогнал D, хотя таймер D поставлен раньше: микрозадачи cbB выполняются сразу после него.' }, (s) => { take(s); s.out.push('C') }],
  [{ phase: 'idle', t: 'Все очереди пусты', x: 'Таймер D всё ещё тикает в Web API. Event loop спит и ждёт.' }, (s) => { s.stack = [] }],
  [{ phase: 'idle', t: 'Прошло 100 мс', x: 'Браузер кладёт cbD в task queue.' }, (s) => { s.web = []; s.macro.push({ id: 'tD', l: 'cbD', k: 'timer' }) }],
  [{ phase: 'task', line: 6, t: 'Задача cbD', x: 'В консоли D. Итог: A G E F B C D.' }, (s) => { s.stack = [s.macro.shift()]; s.out.push('D') }],
  [{ phase: 'idle', t: 'Готово: A G E F B C D', x: 'Синхронный код, затем все микрозадачи, затем по одной задаче, и после каждой снова все микрозадачи.' }, (s) => { s.stack = [] }],
])
