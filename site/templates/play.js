// Previews move while they're on screen, a few at a time. Nothing moves by itself for people who asked for less motion or less data.
(() => {
  const all = [...document.querySelectorAll('.tplgrid video')], on = [], calm = matchMedia('(prefers-reduced-motion:reduce)').matches || navigator.connection?.saveData
  const move = (v, go) => { const i = on.indexOf(v); if (i >= 0) on.splice(i, 1); if (!go) return v.pause(); on.push(v); while (on.length > (innerWidth < 700 ? 4 : 12)) on.shift().pause(); v.play().catch(() => {}) }
  if (calm) { for (const v of all) { v.addEventListener('pointerenter', () => v.play().catch(() => {})); v.addEventListener('pointerleave', () => v.pause()) } return }
  const io = new IntersectionObserver(es => { for (const e of es) move(e.target, e.isIntersecting) }, { threshold: .55 }); for (const v of all) io.observe(v)
})()
