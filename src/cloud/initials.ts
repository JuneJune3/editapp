/** The first letters of a name. Fancy letters become plain ones, and an emoji stays whole instead of being cut in half. */
const cut = (w: string) => {
  const S = (Intl as any).Segmenter
  return S ? ([...new S().segment(w)][0]?.segment ?? '') : ([...w][0] ?? '')
}
export const initials = (n: string) => {
  const w = n.normalize('NFKC').trim().split(/\s+/).filter(Boolean),
    l = w.filter(x => /^[\p{L}\p{N}]/u.test(x))
  return (
    (l.length
      ? l
          .slice(0, 2)
          .map(x => cut(x).toUpperCase())
          .join('')
      : cut(w[0] ?? '')) || 'E'
  )
}
