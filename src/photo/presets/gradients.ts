/** The built-in gradients. Each is written as hex colors, evenly spread unless one says where it sits (color@0.3). */
import type { Gradient, RGB } from '../types'

const rgb = (s: string): RGB => [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16) / 255) as RGB
function grad(name: string, list: string): Gradient {
  const c = list.split(' ').map(s => s.split('@'))
  const at = c.map(([, p], i) => (p === undefined ? i / (c.length - 1) : +p))
  return {
    name,
    stops: c.map(([h], i) => ({ at: at[i], c: rgb(h) })),
    alpha: [
      { at: 0, a: 1 },
      { at: 1, a: 1 },
    ],
  }
}
/** "Name: colors" one per line */
const group = (name: string, text: string) => ({
  group: name,
  items: text
    .trim()
    .split('\n')
    .map(l => {
      const [n, c] = l.split(':')
      return grad(n.trim(), c.trim())
    }),
})

export const GRADIENTS: { group: string; items: Gradient[] }[] = [
  group(
    'Basics',
    `
Foreground to Background: 000000 ffffff
Foreground to Transparent: 000000 000000
Black, White: 000000 ffffff`,
  ),
  group(
    'Reds',
    `
Cherry: 3b0208 b3121f ff5a4d
Ember: 14080a 7a1010 e8431a ffb347
Wine: 1f0510 6d0f35 c03a64
Coral: c2324a ff7a66 ffd0b8`,
  ),
  group(
    'Oranges',
    `
Tangerine: d9480f ff922b ffd8a8
Autumn: 4a1e0a 9c3d10 e8890c f6c945
Peach: ff8a5c ffc19e fff0e0
Amber Glass: 3d1c00 b45a00 ffae1a ffe29a`,
  ),
  group(
    'Golds and metals',
    `
Gold: 6b4300 d9a21b@.25 fff3a8@.45 b97e0a@.55 8a5a00@.7 f5ce4e@.88 fff7c2
Soft Gold: a9822f f7e3a1@.35 c9a14a@.65 fdf0bd
Silver: 6d7278 e9ecef@.25 9aa0a7@.45 ffffff@.62 7d838a@.8 d6dade
Chrome: ffffff 9fc3df@.3 3d5a78@.49 2b1c10@.51 a4743c@.7 f1d9ac@.88 ffffff
Steel: 2f353c 8b949e@.3 4a525b@.55 c3cad1@.8 59616a
Copper: 4a1d0c b8633a@.25 ffc8a0@.45 a04f2a@.62 6c2e14@.78 e09466
Rose Gold: 8c4a4a e8a598@.25 ffe1d6@.45 c97f74@.62 9d5a55@.8 f2b9ab
Bronze: 33200c 8c6233@.3 d9b47a@.5 6e4a22@.7 b98c52
Titanium: 3a3a40 75737c@.3 b9b4ba@.5 5c5a66@.72 8e8a92`,
  ),
  group(
    'Greens',
    `
Forest: 071a0f 1d5c2e 78a83b
Mint: 0f8f74 6fe0b8 e8fff4
Emerald: 012a20 05805a 37d99a c6ffe6
Lime Zest: 3f7d00 a5d800 f4ff9a
Olive Grove: 2e3318 6f7a32 c9c58a`,
  ),
  group(
    'Blues',
    `
Deep Sea: 010b1f 05365c 0e7c9c 7fe0d8
Sky: 2b6fd6 7db8f5 e6f4ff
Royal: 0a0f4a 1f35c4 6f8cff
Ice: e9fbff a8dcf5 5a9fd4 eefaff
Denim Fade: 16263f 3f5f8a a9bdd6
Teal Drift: 04363d 0b7a75 7ad9c2`,
  ),
  group(
    'Purples',
    `
Violet: 1b0536 5b1aa8 b57bff
Lavender: 6f5aa8 b7a2e6 f3edff
Plum: 2a0a2e 6e2163 c75b9b
Ultraviolet: 12002e 4700b3 b000e6 ff5ad0`,
  ),
  group(
    'Pinks',
    `
Rose: 8f0f45 e8447a ffc2d4
Blush: f2a0a8 fbd3d0 fff3ee
Fuchsia: 4d0040 c4008f ff6ec7 ffe0f4
Bubblegum: ff5fa2 ff9fcf b8e2ff`,
  ),
  group(
    'Rainbows',
    `
Spectrum: ff0000 ffff00 00ff00 00ffff 0000ff ff00ff ff0000
Rainbow: e8262a f7821b f9d923 3fae49 1f8fd6 4b3fb5 8e3aa8
Soft Rainbow: ff9aa2 ffcf9a fff3a0 b5ead7 a0d2ff cdb4ff
Iridescent: b9f3ff d7c3ff@.2 ffc4e6@.4 fff2b8@.6 c2ffd9@.8 bcd9ff
Oil Slick: 14121f 2a4d69@.18 2e8b76@.34 b8a23a@.5 a8437a@.68 46358f@.84 15131f`,
  ),
  group(
    'Pastels',
    `
Cotton Candy: ffc3e1 c9d6ff
Sherbet: ffd3a5 fd9bb0
Spring: d4fc79 96e6a1
Sea Glass: c2f0e8 bfdcff e3ccff
Vanilla: fff8e1 ffe3c4 f6c9c9`,
  ),
  group(
    'Sunsets',
    `
Golden Hour: 3b2a5a c2506a@.4 ff9a4d@.7 ffe08a
Dusk: 0b1033 3c2a6e c65a7c ffb48a
Tropical Evening: 2b0f54 ab1f65 ff4f69 ff8142 ffda45
Desert: 4a2545 a84448 e2894f f4d8a0
Twilight Sea: 0d1b3d 1f4e79 b56576 ffcb8e`,
  ),
  group(
    'Neon',
    `
Neon Pink: ff00aa ff66e5
Electric: 00f0ff 0066ff 7a00ff
Acid: c6ff00 00ffa3 00c8ff
Cyber Night: 0d0221 540d6e ee4266 0ee6e6
Laser: ff0054 ff5400 ffbd00 39ff14`,
  ),
  group(
    'Skin and sepia',
    `
Fair Skin: 8a5443 d79a7f f4c9ae fdebdc
Warm Skin: 4a2617 9c5c39 d4956a f5d0ac
Deep Skin: 1e0f0a 4d2a1b 86502f c48a60
Sepia: 1e1208 6b4a2b b8976b f3e6cc
Cocoa: 190d08 4e2f22 9a6e55 e9d3c0`,
  ),
  group(
    'Duotones',
    `
Navy and Cream: 0f1c3f f6ecd2
Ink and Coral: 1a1436 ff7f6a
Forest and Sand: 0f3b2c efd9a7
Plum and Gold: 34103f ffc857
Teal and Orange: 003f4f 2a7f86@.35 d98a4e@.65 ffd9a8
Crimson and Ice: 4a0418 d9f6ff
Indigo and Mint: 1d1a5e a8ffd8
Black and Amber: 0a0806 ffb000`,
  ),
]
// the second basic one fades out
GRADIENTS[0].items[1].alpha = [
  { at: 0, a: 1 },
  { at: 1, a: 0 },
]
