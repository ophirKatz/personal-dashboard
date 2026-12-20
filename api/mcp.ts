import type { VercelRequest, VercelResponse } from '@vercel/node'
import { authenticateRequest } from './_supabaseAuth.js'
import { handleMessage, type RpcResponse } from './_mcp.js'
import { originOf } from './_origin.js'
import { googleFor } from './_mcpGoogle.js'

// The MCP endpoint (POST /api/mcp). Callers sign in with OAuth: Supabase Auth is the authorization
// server (see api/oauth-protected-resource.ts) and its access token is the bearer token here.

function cors(res: VercelResponse) {
  // Bearer tokens only, no cookies, so any origin may call (browser-based MCP clients need this).
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate')
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(res)
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }
  if (req.method !== 'POST') {
    // No server-initiated stream (GET) and no session to end (DELETE).
    res.setHeader('Allow', 'POST, OPTIONS')
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' })
    return
  }

  const auth = await authenticateRequest(req)
  if (!auth.ok) {
    if (auth.status === 401) {
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${originOf(req)}/.well-known/oauth-protected-resource"`)
    }
    res.status(auth.status).json({ error: auth.error })
    return
  }

  const body: unknown = req.body
  if (body === undefined || body === null || typeof body !== 'object') {
    res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }

  const ctx = { db: auth.supabase, userId: auth.userId, google: googleFor(auth.supabase, auth.userId, auth.userEmail) }
  const messages = Array.isArray(body) ? body : [body]
  const replies = (await Promise.all(messages.map(m => handleMessage(m, ctx)))).filter((r): r is RpcResponse => r !== null)

  if (replies.length === 0) {
    res.status(202).end() // only notifications
    return
  }
  res.status(200).json(Array.isArray(body) ? replies : replies[0])
}
