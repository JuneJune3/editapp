/** A shared sound's own id, or `b-` and a rhythm that's made on the device. */
export const soundId = (s: unknown): s is string => typeof s === 'string' && /^(b-[a-z-]{2,30}|[0-9a-f]{8}-[0-9a-f-]{27})$/.test(s)
