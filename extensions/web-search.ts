/**
 * Web Search Extension
 *
 * Provides tools and commands for multi-engine web search and article fetching.
 *
 * Features:
 * - Multi-engine search (bing, duckduckgo, exa, brave, baidu, csdn, juejin, startpage)
 * - Article fetching (GitHub README, CSDN, Juejin, Linux.do)
 * - Generic web content fetching
 * - Auto-start daemon on first use
 * - Fallback to CLI mode if daemon unavailable
 */

import type {
  ExtensionAPI,
  ExtensionContext,
} from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";

// ============================================================================
// Configuration
// ============================================================================

const DAEMON_PORT = process.env.WEBSEARCH_PORT || "3000";
const DAEMON_URL = `http://127.0.0.1:${DAEMON_PORT}`;
const DAEMON_START_TIMEOUT = 15000;

// ============================================================================
// Types
// ============================================================================

interface SearchResult {
  title: string;
  url: string;
  description: string;
  source: string;
  engine: string;
}

interface SearchResponse {
  results?: SearchResult[];
  data?: {
    results?: SearchResult[];
    totalResults?: number;
  };
}

interface WebFetchResult {
  url: string;
  finalUrl: string;
  contentType: string;
  title: string;
  truncated: boolean;
  content: string;
}

// ============================================================================
// Daemon Management
// ============================================================================

let daemonStarted = false;

async function isDaemonRunning(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);
    const response = await fetch(`${DAEMON_URL}/health`, {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return response.ok;
  } catch {
    return false;
  }
}

async function startDaemon(): Promise<boolean> {
  if (daemonStarted) return true;

  try {
    const env = process.env as Record<string, string>;
    const proc = Bun.spawn(
      ["npx", "-y", "open-websearch@latest", "serve", "--port", DAEMON_PORT],
      {
        env: {
          ...env,
          MODE: "both",
          ENABLE_CORS: "true",
          CORS_ORIGIN: "*",
          DEFAULT_SEARCH_ENGINE: "duckduckgo",
          USE_PROXY: "false",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );

    const startTime = Date.now();
    while (Date.now() - startTime < DAEMON_START_TIMEOUT) {
      if (await isDaemonRunning()) {
        daemonStarted = true;
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    return false;
  } catch {
    return false;
  }
}

async function ensureDaemon(): Promise<boolean> {
  if (await isDaemonRunning()) return true;
  return await startDaemon();
}

async function callDaemonApi<T>(
  endpoint: string,
  body: object,
): Promise<T | null> {
  if (!(await ensureDaemon())) {
    return null;
  }

  try {
    const response = await fetch(`${DAEMON_URL}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      return null;
    }

    interface ApiResponse<T> {
      status: string;
      data?: T;
      error?: { message?: string };
    }

    const data = (await response.json()) as ApiResponse<T>;

    if (data.status === "error" || !data.data) {
      return null;
    }

    return data.data;
  } catch {
    return null;
  }
}

// ============================================================================
// CLI Fallback
// ============================================================================

async function runCliCommand(args: string[]): Promise<string | null> {
  try {
    const proc = Bun.spawn(["npx", "-y", "open-websearch@latest", ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });

    const stdout = await new Response(proc.stdout).text();
    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;

    if (exitCode === 0) {
      return stdout.trim();
    }
    return null;
  } catch {
    return null;
  }
}

async function cliSearch(
  query: string,
  limit: number,
  engines?: string[],
): Promise<SearchResult[]> {
  const args = ["search", query, "--limit", limit.toString(), "--json"];
  if (engines && engines.length > 0) {
    args.push("--engines", engines.join(","));
  } else {
    args.push("--engine", "duckduckgo");
  }

  const output = await runCliCommand(args);
  if (!output) return [];

  try {
    interface CliSearchResponse {
      status?: string;
      data?: {
        results?: SearchResult[];
        totalResults?: number;
      };
      results?: SearchResult[];
    }
    const parsed = JSON.parse(output) as CliSearchResponse;
    return parsed.data?.results || parsed.results || [];
  } catch {
    const lines = output.split("\n");
    const jsonLine = lines.find((line) => line.startsWith("{"));
    if (jsonLine) {
      interface CliSearchResponse {
        status?: string;
        data?: {
          results?: SearchResult[];
          totalResults?: number;
        };
        results?: SearchResult[];
      }
      const parsed = JSON.parse(jsonLine) as CliSearchResponse;
      return parsed.data?.results || parsed.results || [];
    }
    return [];
  }
}

async function cliFetch(fetchType: string, url: string): Promise<string> {
  const args = [`fetch-${fetchType}`, url, "--json"];
  const output = await runCliCommand(args);
  if (!output) return "";

  try {
    interface CliFetchResponse {
      data?: { content?: string };
      content?: string;
    }
    const parsed = JSON.parse(output) as CliFetchResponse;
    return parsed.data?.content || parsed.content || "";
  } catch {
    const lines = output.split("\n");
    const jsonLine = lines.find((line) => line.startsWith("{"));
    if (jsonLine) {
      interface CliFetchResponse {
        data?: { content?: string };
        content?: string;
      }
      const parsed = JSON.parse(jsonLine) as CliFetchResponse;
      return parsed.data?.content || parsed.content || "";
    }
    return "";
  }
}

async function cliFetchWeb(
  url: string,
  maxChars: number,
): Promise<WebFetchResult> {
  const args = ["fetch-web", url, "--max-chars", maxChars.toString(), "--json"];
  const output = await runCliCommand(args);
  if (!output) {
    return {
      url,
      finalUrl: url,
      contentType: "",
      title: "",
      truncated: false,
      content: "",
    };
  }

  try {
    interface CliWebResponse {
      data?: WebFetchResult;
      url?: string;
      finalUrl?: string;
      contentType?: string;
      title?: string;
      truncated?: boolean;
      content?: string;
    }
    const parsed = JSON.parse(output) as CliWebResponse;
    if (parsed.data) {
      return parsed.data;
    }
    return {
      url: parsed.url || url,
      finalUrl: parsed.finalUrl || url,
      contentType: parsed.contentType || "",
      title: parsed.title || "",
      truncated: parsed.truncated || false,
      content: parsed.content || "",
    };
  } catch {
    const lines = output.split("\n");
    const jsonLine = lines.find((line) => line.startsWith("{"));
    if (jsonLine) {
      interface CliWebResponse {
        data?: WebFetchResult;
        url?: string;
        finalUrl?: string;
        contentType?: string;
        title?: string;
        truncated?: boolean;
        content?: string;
      }
      const parsed = JSON.parse(jsonLine) as CliWebResponse;
      if (parsed.data) {
        return parsed.data;
      }
      return {
        url: parsed.url || url,
        finalUrl: parsed.finalUrl || url,
        contentType: parsed.contentType || "",
        title: parsed.title || "",
        truncated: parsed.truncated || false,
        content: parsed.content || "",
      };
    }
    return {
      url,
      finalUrl: url,
      contentType: "",
      title: "",
      truncated: false,
      content: "",
    };
  }
}

// ============================================================================
// Formatting
// ============================================================================

function formatSearchResults(
  results: SearchResult[] | SearchResponse,
  query: string,
  limit: number,
): string {
  let resultsArray: SearchResult[];

  if (Array.isArray(results)) {
    resultsArray = results;
  } else if (results && typeof results === "object") {
    const response = results as SearchResponse;
    if (response.data?.results) {
      resultsArray = response.data.results;
    } else if (response.results) {
      resultsArray = response.results;
    } else {
      resultsArray = [];
    }
  } else {
    resultsArray = [];
  }

  if (!resultsArray || resultsArray.length === 0) {
    return `🔍 Search results for "${query}"\n\nNo results found.`;
  }

  const lines = [`🔍 Search results for "${query}"`, ""];

  resultsArray.forEach((result, index) => {
    lines.push(`${index + 1}. ${result.title}`);
    lines.push(`   ${result.url}`);
    if (result.description) {
      const desc =
        result.description.length > 200
          ? result.description.slice(0, 200) + "..."
          : result.description;
      lines.push(`   ${desc}`);
    }
    lines.push("");
  });

  lines.push(`Found ${resultsArray.length} results (limit: ${limit})`);

  return lines.join("\n");
}

function formatWebFetch(result: WebFetchResult): string {
  const lines = ["🌐 Web Content Fetched", "", `URL: ${result.url}`];

  if (result.title) {
    lines.push(`Title: ${result.title}`);
  }

  if (result.contentType) {
    lines.push(`Type: ${result.contentType}`);
  }

  lines.push("");

  if (result.truncated) {
    lines.push(`⚠️ Content truncated`);
    lines.push("");
  }

  lines.push("--- Content ---");
  lines.push(result.content || "(No content)");
  lines.push("--- End ---");

  return lines.join("\n");
}

function formatContent(content: string, url: string): string {
  const lines = ["📄 Content Fetched", "", `Source: ${url}`, ""];

  if (!content) {
    return lines.join("\n") + "(No content available)";
  }

  lines.push("--- Content ---");
  lines.push(content);
  lines.push("--- End ---");

  return lines.join("\n");
}

// ============================================================================
// Tool Schemas
// ============================================================================

const WebSearchParams = Type.Object({
  operation: Type.Union([
    Type.Literal("search"),
    Type.Literal("fetchWeb"),
    Type.Literal("fetchGithubReadme"),
    Type.Literal("fetchCsdnArticle"),
    Type.Literal("fetchJuejinArticle"),
    Type.Literal("fetchLinuxDoArticle"),
  ]),
  query: Type.Optional(
    Type.String({
      description: "Search query (required for search operation)",
    }),
  ),
  limit: Type.Optional(
    Type.Number({ description: "Number of results (default: 10, max: 50)" }),
  ),
  engines: Type.Optional(
    Type.Array(Type.String(), { description: "Search engines to use" }),
  ),
  url: Type.Optional(
    Type.String({
      description: "URL to fetch (required for fetch operations)",
    }),
  ),
  maxChars: Type.Optional(
    Type.Number({
      description: "Max characters for web fetch (default: 30000)",
    }),
  ),
  searchMode: Type.Optional(
    Type.Union([
      Type.Literal("request"),
      Type.Literal("auto"),
      Type.Literal("playwright"),
    ]),
  ),
});

const SearchParams = Type.Object({
  query: Type.String({ description: "Search query" }),
  limit: Type.Optional(
    Type.Number({ description: "Number of results (default: 10)" }),
  ),
  engines: Type.Optional(
    Type.Array(Type.String(), {
      description: "Search engines (default: duckduckgo)",
    }),
  ),
});

const FetchParams = Type.Object({
  url: Type.String({ description: "URL to fetch" }),
  maxChars: Type.Optional(
    Type.Number({ description: "Max characters (default: 30000)" }),
  ),
});

const FetchGithubReadmeParams = Type.Object({
  url: Type.String({ description: "GitHub repository URL" }),
});

const FetchArticleParams = Type.Object({
  url: Type.String({ description: "Article URL" }),
});

// ============================================================================
// Extension
// ============================================================================

export default function (pi: ExtensionAPI) {
  // -----------------------------------------------------------------------
  // Main web-search Tool
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "web-search",
    label: "Web Search",
    description:
      "Multi-engine web search and article fetching. Supports bing, duckduckgo, exa, brave, baidu, csdn, juejin, startpage. Operations: search, fetchWeb, fetchGithubReadme, fetchCsdnArticle, fetchJuejinArticle, fetchLinuxDoArticle",
    parameters: WebSearchParams,

    async execute(
      _toolCallId,
      params,
      _signal,
      _onUpdate,
      _ctx: ExtensionContext,
    ) {
      let result: string;
      let error: string | undefined;

      switch (params.operation) {
        case "search": {
          if (!params.query) {
            return {
              content: [
                {
                  type: "text",
                  text: "❌ Error: query is required for search operation",
                },
              ],
              details: { success: false, error: "query required" },
            };
          }

          const limit = Math.min(Math.max(params.limit || 10, 1), 50);

          // Try daemon first
          const daemonResults = await callDaemonApi<SearchResponse>("/search", {
            query: params.query,
            limit,
            engines: params.engines,
            searchMode: params.searchMode || "request",
          });

          if (daemonResults) {
            result = formatSearchResults(daemonResults, params.query, limit);
          } else {
            // Fallback to CLI
            const cliResults = await cliSearch(
              params.query,
              limit,
              params.engines,
            );
            result = formatSearchResults(cliResults, params.query, limit);
          }
          break;
        }

        case "fetchWeb": {
          if (!params.url) {
            return {
              content: [
                {
                  type: "text",
                  text: "❌ Error: url is required for fetchWeb operation",
                },
              ],
              details: { success: false, error: "url required" },
            };
          }

          const maxChars = Math.min(
            Math.max(params.maxChars || 30000, 1000),
            200000,
          );

          // Try daemon first
          const daemonResult = await callDaemonApi<WebFetchResult>(
            "/fetch-web",
            {
              url: params.url,
              maxChars,
            },
          );

          if (daemonResult) {
            result = formatWebFetch(daemonResult);
          } else {
            // Fallback to CLI
            const cliResult = await cliFetchWeb(params.url, maxChars);
            result = formatWebFetch(cliResult);
          }
          break;
        }

        case "fetchGithubReadme": {
          if (!params.url) {
            return {
              content: [{ type: "text", text: "❌ Error: url is required" }],
              details: { success: false, error: "url required" },
            };
          }

          const daemonResult = await callDaemonApi<{ content: string }>(
            "/fetch-github-readme",
            {
              url: params.url,
            },
          );

          result = daemonResult
            ? formatContent(daemonResult.content, params.url)
            : formatContent(
                await cliFetch("github-readme", params.url),
                params.url,
              );
          break;
        }

        case "fetchCsdnArticle": {
          if (!params.url) {
            return {
              content: [{ type: "text", text: "❌ Error: url is required" }],
              details: { success: false, error: "url required" },
            };
          }

          const daemonResult = await callDaemonApi<{ content: string }>(
            "/fetch-csdn",
            {
              url: params.url,
            },
          );

          result = daemonResult
            ? formatContent(daemonResult.content, params.url)
            : formatContent(await cliFetch("csdn", params.url), params.url);
          break;
        }

        case "fetchJuejinArticle": {
          if (!params.url) {
            return {
              content: [{ type: "text", text: "❌ Error: url is required" }],
              details: { success: false, error: "url required" },
            };
          }

          const daemonResult = await callDaemonApi<{ content: string }>(
            "/fetch-juejin",
            {
              url: params.url,
            },
          );

          result = daemonResult
            ? formatContent(daemonResult.content, params.url)
            : formatContent(await cliFetch("juejin", params.url), params.url);
          break;
        }

        case "fetchLinuxDoArticle": {
          if (!params.url) {
            return {
              content: [{ type: "text", text: "❌ Error: url is required" }],
              details: { success: false, error: "url required" },
            };
          }

          const daemonResult = await callDaemonApi<{ content: string }>(
            "/fetch-linuxdo",
            {
              url: params.url,
            },
          );

          result = daemonResult
            ? formatContent(daemonResult.content, params.url)
            : formatContent(await cliFetch("linuxdo", params.url), params.url);
          break;
        }

        default:
          result = `❌ Error: Unknown operation "${params.operation}"`;
          error = `Unknown operation: ${params.operation}`;
      }

      return {
        content: [{ type: "text", text: result }],
        details: { success: !error, error },
      };
    },

    renderCall(args, theme, _context) {
      let text = theme.fg("toolTitle", theme.bold("web-search "));
      if (args.operation === "search") {
        text += theme.fg("dim", `"${args.query}"`);
      } else {
        text += theme.fg("dim", args.operation);
      }
      return new Text(text, 0, 0);
    },

    renderResult(result, expanded, theme, _context) {
      const details = result.details as
        | { success: boolean; error?: string }
        | undefined;
      if (details?.error) {
        return new Text(
          theme.fg("error", "❌ ") + theme.fg("muted", details.error),
          0,
          0,
        );
      }

      const text = result.content[0];
      const content = text?.type === "text" ? text.text : "";

      // Extract first line for preview
      const firstLine = content.split("\n")[0];
      if (!expanded && firstLine) {
        return new Text(
          theme.fg("success", "✅ ") + theme.fg("muted", firstLine),
          0,
          0,
        );
      }

      return new Text(content, 0, 0);
    },
  });

  // -----------------------------------------------------------------------
  // Convenience Tools
  // -----------------------------------------------------------------------

  pi.registerTool({
    name: "search",
    label: "Search",
    description:
      "Search the web using multiple engines (duckduckgo by default)",
    parameters: SearchParams,

    async execute(
      _toolCallId,
      params,
      _signal,
      _onUpdate,
      _ctx: ExtensionContext,
    ) {
      const limit = Math.min(Math.max(params.limit || 10, 1), 50);

      const daemonResults = await callDaemonApi<SearchResponse>("/search", {
        query: params.query,
        limit,
        engines: params.engines,
      });

      const result = daemonResults
        ? formatSearchResults(daemonResults, params.query, limit)
        : formatSearchResults(
            await cliSearch(params.query, limit, params.engines),
            params.query,
            limit,
          );

      return {
        content: [{ type: "text", text: result }],
        details: { query: params.query, limit },
      };
    },

    renderCall(args, theme, _context) {
      return new Text(
        theme.fg("toolTitle", theme.bold("search ")) +
          theme.fg("dim", `"${args.query}"`),
        0,
        0,
      );
    },

    renderResult(result, _expanded, theme, _context) {
      const text = result.content[0];
      const content = text?.type === "text" ? text.text : "";
      const firstLine = content.split("\n")[0];
      return new Text(
        theme.fg("success", "🔍 ") +
          theme.fg("muted", firstLine || "Search complete"),
        0,
        0,
      );
    },
  });

  pi.registerTool({
    name: "fetch-url",
    label: "Fetch URL",
    description: "Fetch content from any URL",
    parameters: FetchParams,

    async execute(
      _toolCallId,
      params,
      _signal,
      _onUpdate,
      _ctx: ExtensionContext,
    ) {
      const maxChars = Math.min(
        Math.max(params.maxChars || 30000, 1000),
        200000,
      );

      const daemonResult = await callDaemonApi<WebFetchResult>("/fetch-web", {
        url: params.url,
        maxChars,
      });

      const result = daemonResult
        ? formatWebFetch(daemonResult)
        : formatWebFetch(await cliFetchWeb(params.url, maxChars));

      return {
        content: [{ type: "text", text: result }],
        details: { url: params.url },
      };
    },

    renderCall(args, theme, _context) {
      return new Text(
        theme.fg("toolTitle", theme.bold("fetch-url ")) +
          theme.fg("dim", args.url),
        0,
        0,
      );
    },

    renderResult(result, _expanded, theme, _context) {
      const text = result.content[0];
      const content = text?.type === "text" ? text.text : "";
      const match = content.match(/Title: (.+)/);
      const title = match ? match[1] : "Content fetched";
      return new Text(
        theme.fg("success", "🌐 ") + theme.fg("muted", title),
        0,
        0,
      );
    },
  });

  // -----------------------------------------------------------------------
  // Commands
  // -----------------------------------------------------------------------

  pi.registerCommand("search", {
    description: "Search the web",
    handler: async (args, ctx: ExtensionContext) => {
      if (!args || args.length === 0) {
        ctx.ui.notify("Usage: /search <query> [--limit 10]", "error");
        return;
      }

      const query = args.join(" ");
      const limit = 10;

      ctx.ui.notify("🔍 Searching...", "info");

      const daemonResults = await callDaemonApi<SearchResponse>("/search", {
        query,
        limit,
      });

      const result = daemonResults
        ? formatSearchResults(daemonResults, query, limit)
        : formatSearchResults(await cliSearch(query, limit), query, limit);

      ctx.ui.notify(result, "info");
    },
  });

  pi.registerCommand("fetch", {
    description: "Fetch content from a URL",
    handler: async (args, ctx: ExtensionContext) => {
      if (!args || args.length === 0) {
        ctx.ui.notify("Usage: /fetch <url>", "error");
        return;
      }

      const url = args[0];
      const maxChars = 30000;

      ctx.ui.notify("🌐 Fetching...", "info");

      const daemonResult = await callDaemonApi<WebFetchResult>("/fetch-web", {
        url,
        maxChars,
      });

      const result = daemonResult
        ? formatWebFetch(daemonResult)
        : formatWebFetch(await cliFetchWeb(url, maxChars));

      ctx.ui.notify(result, "info");
    },
  });

  pi.registerCommand("github", {
    description: "Fetch a GitHub repository README",
    handler: async (args, ctx: ExtensionContext) => {
      if (!args || args.length === 0) {
        ctx.ui.notify("Usage: /github <repo-url>", "error");
        return;
      }

      const url = args[0];

      ctx.ui.notify("📄 Fetching README...", "info");

      const daemonResult = await callDaemonApi<{ content: string }>(
        "/fetch-github-readme",
        {
          url,
        },
      );

      const result = daemonResult
        ? formatContent(daemonResult.content, url)
        : formatContent(await cliFetch("github-readme", url), url);

      ctx.ui.notify(result, "info");
    },
  });
}
