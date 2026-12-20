import type { VercelRequest, VercelResponse } from '@vercel/node'
import { originOf } from './_origin.js'

// RFC 9728 metadata, served at /.well-known/oauth-protected-resource (see vercel.json). It tells an MCP
// client that /api/mcp wants an OAuth token and that Supabase Auth issues them.
export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  if (!supabaseUrl) {
    res.status(500).json({ error: 'MISSING_CONFIG' })
    return
  }
  res.setHeader('Cache-Control', 'public, max-age=300')
  res.status(200).json({
    resource: `${originOf(req)}/api/mcp`,
    authorization_servers: [`${supabaseUrl.replace(/\/$/, '')}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Personal Dashboard',
  })
}
