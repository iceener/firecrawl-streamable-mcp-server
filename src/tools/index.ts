import type { McpServer } from '@modelcontextprotocol/server';
import { scrapeTool } from './scrape.tool.js';
import { searchTool } from './search.tool.js';

/** Register Firecrawl tools in their established discovery order. */
export function registerTools(server: McpServer): void {
  server.registerTool(
    scrapeTool.name,
    {
      description: scrapeTool.description,
      inputSchema: scrapeTool.inputSchema,
      outputSchema: scrapeTool.outputSchema,
    },
    scrapeTool.handler,
  );

  server.registerTool(
    searchTool.name,
    {
      description: searchTool.description,
      inputSchema: searchTool.inputSchema,
      outputSchema: searchTool.outputSchema,
    },
    searchTool.handler,
  );
}

export const tools = {
  scrape: scrapeTool,
  search: searchTool,
};
