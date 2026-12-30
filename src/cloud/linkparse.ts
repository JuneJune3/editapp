/** Links into the app: an invite to a lobby, a template, a creator, a friend's invite, or a text look (the whole look is in the link). */
export const SITE = 'https://editapp.pages.dev'
export type Go = { to: 'join' | 'template' | 'creator' | 'friend' | 'invite' | 'look' | 'clip'; id: string }
const WORDS: Record<string, Go['to']> = {
  join: 'join',
  t: 'template',
  c: 'creator',
  add: 'friend',
  hi: 'invite',
  look: 'look',
  post: 'clip',
}
const FIT: Record<Go['to'], RegExp> = {
  join: /^[A-Z0-9]{4,8}$/,
  template: /^(?:s-[a-z0-9]{2,20}|[0-9a-f-]{36})$/,
  creator: /^[a-z0-9_-]{3,40}$/,
  friend: /^[a-z0-9_]{3,20}$/,
  invite: /^[a-z0-9]{6,12}$/,
  look: /^[\w-]{20,1200}$/,
  clip: /^[a-z0-9]{4,40}$/,
}
const word = (to: Go['to']) => Object.keys(WORDS).find(k => WORDS[k] === to)!

/** Reads editapp://join/ABC123, https://editapp.pages.dev/join/ABC123 and #join=ABC123. Anything else is null. */
export function readLink(u: string): Go | null {
  const m = /^(?:editapp:\/\/|https:\/\/editapp\.pages\.dev\/)([a-z]+)\/([^/?#]+)/i.exec(u.trim()) ?? /^#([a-z]+)=([^&]+)/i.exec(u.trim())
  const to = m && WORDS[m[1].toLowerCase()]
  if (!to) return null
  let id: string
  try {
    id = decodeURIComponent(m![2])
  } catch {
    return null
  }
  id = to === 'look' ? id : to === 'join' ? id.toUpperCase().replace(/[^A-Z0-9]/g, '') : id.toLowerCase().replace(/^@/, '')
  return FIT[to].test(id) ? { to, id } : null
}
export const linkTo = (to: Go['to'], id: string) => `${SITE}/${word(to)}/${id}`
