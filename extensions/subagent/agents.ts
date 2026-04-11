/**
 * Agent discovery and configuration
 */

import { parseFrontmatter } from "@mariozechner/pi-coding-agent";
import * as fs from "node:fs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";
import { basename, join } from "node:path";
export type AgentScope = "user" | "project" | "both";
export type AgentMode = "all" | "subagent" | "primary";

export interface AgentConfig {
  name: string;
  description: string;
  tools?: string[];
  model?: string;
  systemPrompt: string;
  mode?: AgentMode;
  source: "user" | "project";
  filePath: string;
}

export interface AgentDiscoveryResult {
  agents: AgentConfig[];
  projectAgentsDir: string | null;
}

function scanAgents(dir: string, source: string): AgentConfig[] {
  if (!existsSync(dir)) return [];
  const agents: AgentConfig[] = [];
  try {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".md")) continue;
      const raw = readFileSync(join(dir, file), "utf-8");
      const { frontmatter, body } = parseFrontmatter(raw);
      agents.push({
        name: frontmatter.name || basename(file, ".md"),
        description: frontmatter.description || "",
        mode: (frontmatter.mode as AgentMode) || "subagent",
        tools: frontmatter.tools
          ? frontmatter.tools.split(",").map((t) => t.trim())
          : [],
        systemPrompt: body.trim(),
        source,
        filePath: join(dir, file),
      });
    }
  } catch {}
  return agents.filter((a) => a.mode === "all" || a.mode === "primary");
}

function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function findNearestProjectAgentsDir(cwd: string): string | null {
  let currentDir = cwd;
  while (true) {
    const candidate = path.join(currentDir, ".pi", "agents");
    if (isDirectory(candidate)) return candidate;

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) return null;
    currentDir = parentDir;
  }
}

export function discoverAgents(cwd: string): AgentDiscoveryResult {
  const projectAgentsDir = findNearestProjectAgentsDir(cwd);
  const home = homedir();
  const dirs: [string, string][] = [
    [join(home, ".pi", "agent", "agents"), "~/.pi"],
    [join(cwd, ".pi", "agents"), ".pi"],
  ];
  const agentMap = new Map<string, AgentConfig>();
  for (const [dir, source] of dirs) {
    const agents = scanAgents(dir, source);
    for (const agent of agents) {
      const key = agent.name.toLowerCase();
      if (agentMap.has(key)) continue;
      agentMap.set(key, agent);
    }
  }

  return { agents: Array.from(agentMap.values()), projectAgentsDir };
}

export function formatAgentList(
  agents: AgentConfig[],
  maxItems: number,
): { text: string; remaining: number } {
  if (agents.length === 0) return { text: "none", remaining: 0 };
  const listed = agents.slice(0, maxItems);
  const remaining = agents.length - listed.length;
  return {
    text: listed
      .map((a) => `${a.name} (${a.source}): ${a.description}`)
      .join("; "),
    remaining,
  };
}
