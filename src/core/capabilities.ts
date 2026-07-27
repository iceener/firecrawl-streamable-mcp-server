import type { ProtocolEra, ServerCapabilities } from '@modelcontextprotocol/server';

/** Build capabilities appropriate for the connection's negotiated protocol era. */
export function buildCapabilities(era: ProtocolEra): ServerCapabilities {
  return {
    tools: {
      listChanged: era === 'modern',
    },
  };
}
