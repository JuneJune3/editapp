import { expect, it } from 'vitest'
import { initials } from '../src/cloud/initials'
it('names turn into whole letters, whatever they are written with', () => {
  for (const [n, w] of [
    ['June Lee', 'JL'],
    ['kai', 'K'],
    ['𝓙𝓾𝓷𝓮 𝓛𝓮𝓮', 'JL'],
    ['🔥 June', 'J'],
    ['👨‍👩‍👧', '👨‍👩‍👧'],
    ['🇺🇸', '🇺🇸'],
    ['élan vital', 'ÉV'],
    ['李 雷', '李雷'],
    ['', 'E'],
    ['   ', 'E'],
  ]) {
    expect(initials(n), n).toBe(w)
    expect(initials(n)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/)
  }
})
