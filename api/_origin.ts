import type { VercelRequest } from '@vercel/node'

/** The public origin the request came in on, e.g. https://dashboard.example.com. */
export function originOf(req: VercelRequest): string {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim()
  const host = first(req.headers['x-forwarded-host']) ?? first(req.headers.host) ?? ''
  const proto = first(req.headers['x-forwarded-proto']) ?? 'https'
  return `${proto}://${host}`
}
