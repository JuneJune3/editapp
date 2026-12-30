// Editing together: the changes one person makes land on everyone else's timeline,
// undo stays personal, and nobody can read a shared project without being invited.
import { open } from './browser'
// The rules that keep strangers out live in the database; they are checked with SQL,
// because this machine can't reach the internet.
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}

const { page: A, close: closeA } = await open('index.html', { width: 1400, height: 900 })
const { page: B, close: closeB } = await open('index.html', { width: 1400, height: 900 })
const run = <T>(p: typeof A, f: (e: any) => T) => p.evaluate(`(${f})(window.ea)`) as Promise<T>
const start = async (p: typeof A) => {
  await p.click('text=Pro style')
  await p.waitForSelector('.home')
  await p.click('button:has-text("16:9")')
  await p.click('button:has-text("Create")')
  await p.waitForSelector('.tl')
}
await Promise.all([start(A), start(B)])

// Both start from the same project, as they would after one of them shared it.
await run(A, e => {
  e.edit('Set up', (p: any) => {
    p.name = 'Together'
  })
})
const doc = await run(A, e => JSON.parse(JSON.stringify(e.get().project)))
await B.evaluate(`window.ea.loadProject(${JSON.stringify(doc)}, null)`)
ok('both start from the same project', (await run(B, e => e.get().project.name)) === 'Together')

// From here on, A's changes are collected the way the shared project sends them.
await run(A, e => {
  ;(window as any).__p = []
  e.watchEdits((patches: unknown) => (window as any).__p.push(patches))
})
const flush = async () => {
  const sent = await run(A, () => {
    const q = (window as any).__p
    ;(window as any).__p = []
    return q
  })
  for (const patches of sent as unknown[]) await B.evaluate(`window.ea.takeOps(${JSON.stringify(patches)})`)
  return (sent as unknown[]).length
}
const same = async () => {
  const [a, b] = await Promise.all([run(A, e => JSON.stringify(e.get().project)), run(B, e => JSON.stringify(e.get().project))])
  return a === b
}

await run(A, e => {
  e.newLayer('solid')
  e.newLayer('text')
})
await A.waitForTimeout(400)
ok('two layers made on A', (await run(A, e => e.comp().layers.length)) === 2)
ok('changes were sent', (await flush()) >= 2)
ok('B has the same two layers', (await run(B, e => e.comp().layers.length)) === 2)
ok('both projects match', await same())

// A moves the new layer; B should follow exactly.
await run(A, e => {
  const l = e.comp().layers[0]
  e.editLayers('Move', [l.id], (x: any) => {
    x.p.pos = { v: [700, 400, 0] }
  })
})
await flush()
ok('B sees the move', JSON.stringify(await run(B, e => e.comp().layers[0].p.pos.v)) === '[700,400,0]')

// B's own undo steps back over B's work, not over what A just sent.
await run(B, e => {
  const l = e.comp().layers[1]
  e.editLayers('Rename', [l.id], (x: any) => {
    x.name = 'B was here'
  })
})
await run(A, e => {
  const l = e.comp().layers[0]
  e.editLayers('Opacity', [l.id], (x: any) => {
    x.p.opacity = { v: 40 }
  })
})
await flush()
await run(B, e => e.undo())
ok('B’s undo takes back B’s own change', (await run(B, e => e.comp().layers[1].name)) !== 'B was here')
ok('B’s undo keeps what A sent', (await run(B, e => e.comp().layers[0].p.opacity.v)) === 40)

// A deletes a layer that B has selected: B must not be left pointing at nothing.
await run(B, e => e.set({ sel: [e.comp().layers[0].id] }))
await run(A, e => {
  e.set({ sel: [e.comp().layers[0].id] })
  e.deleteSel()
})
await flush()
ok('B loses the deleted layer', (await run(B, e => e.comp().layers.length)) === 1)
ok('B’s selection is still valid', await run(B, e => e.get().sel.every((i: string) => e.comp().layers.some((l: any) => l.id === i))))
ok('still matching after a delete', await same())

// A nonsense change from the network must not take the editor down.
await B.evaluate(`window.ea.takeOps([{o:'set',p:['comps','nope','layers','#x','name'],v:'x'}])`)
ok('a change for something that isn’t there is ignored', (await run(B, e => e.comp().layers.length)) === 1)

await Promise.all([closeA(), closeB()])
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
