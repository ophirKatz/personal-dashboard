import type { SupabaseClient } from '@supabase/supabase-js'
import { TOOLS } from './_mcpTools.js'

// A small, stateless MCP server over "Streamable HTTP": one JSON-RPC message in, one JSON message out.
// It offers tools only (no sessions, no streaming, no server-initiated messages), which is all a
// serverless function can do and all this needs.

export const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const SERVER_INFO = { name: 'personal-dashboard', version: '1.0.0' }

type Id = string | number | null
export type RpcResponse = { jsonrpc: '2.0'; id: Id; result: unknown } | { jsonrpc: '2.0'; id: Id; error: { code: number; message: string } }

const ok = (id: Id, result: unknown): RpcResponse => ({ jsonrpc: '2.0', id, result })
const err = (id: Id, code: number, message: string): RpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } })

export type Context = { db: SupabaseClient; userId: string }

/** Answers one JSON-RPC message. Returns null for notifications (and responses), which get no reply. */
export async function handleMessage(msg: unknown, ctx: Context): Promise<RpcResponse | null> {
  if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) return err(null, -32600, 'Invalid request')
  const { id, method, params } = msg as { id?: Id; method?: unknown; params?: unknown }
  if (typeof method !== 'string') {
    // A response to something we never sent: nothing to do.
    return 'result' in msg || 'error' in msg ? null : err(id ?? null, -32600, 'Invalid request')
  }
  if (id === undefined) return null // a notification, such as notifications/initialized
  const p = (typeof params === 'object' && params !== null ? params : {}) as Record<string, unknown>

  switch (method) {
    case 'initialize': {
      const asked = typeof p.protocolVersion === 'string' ? p.protocolVersion : ''
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: 'Manage the user\'s tasks and calendar events. Use YYYY-MM-DD dates and 24-hour HH:MM times. Ask before deleting anything the user did not clearly ask you to delete.',
      })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) })
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === p.name)
      if (!tool) return err(id, -32602, `Unknown tool: ${String(p.name)}`)
      const args = (typeof p.arguments === 'object' && p.arguments !== null && !Array.isArray(p.arguments) ? p.arguments : {}) as Record<string, unknown>
      try {
        const result = await tool.run(ctx.db, ctx.userId, args)
        if (result.ok) return ok(id, { content: [{ type: 'text', text: JSON.stringify(result.data) }], structuredContent: result.data })
        return ok(id, { isError: true, content: [{ type: 'text', text: result.message }] })
      } catch (e) {
        console.error('mcp: tool failed', tool.name, e)
        return ok(id, { isError: true, content: [{ type: 'text', text: 'Something went wrong; nothing was changed.' }] })
      }
    }
    default:
      return err(id, -32601, `Method not found: ${method}`)
  }
}
