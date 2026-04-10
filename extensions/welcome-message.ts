import type {
  ExtensionAPI,
  ExtensionContext,
  Theme,
} from "@mariozechner/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@mariozechner/pi-tui";
import { applyExtensionDefaults } from "../src/themeMap";

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function buildLogo(theme: Theme): string[] {
  const left = (s: string) => theme.fg("thinkingHigh", s);
  const right = (s: string) => theme.fg("accent", s);
  const purple = (s: string) => theme.fg("thinkingMedium", s);

  return [
    ` ${left("██████")}${right("██████")}`,
    `   ${left("█")}${purple("█")}${left("█")}  ${right("█")}${purple("█")}${right("█")}`,
    `   ${left("█")}${purple("█")}${left("█")}  ${right("█")}${purple("█")}${right("█")}`,
    `   ${left("█")}${purple("█")}${left("█")}  ${right("█")}${purple("█")}${right("█")}`,
    `   ${left("█")}${purple("█")}${left("█")}  ${right("█")}${purple("█")}${right("█")}`,
    `   ${left("▀▀▀")}  ${right("▀▀▀")}`,
  ];
}

function padRight(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}

function makeLine(left: string, right: string, width: number): string {
  const inner = Math.max(0, width - 4);
  const gap = Math.max(1, inner - visibleWidth(left) - visibleWidth(right));
  return `│ ${truncateToWidth(left + " ".repeat(gap) + right, inner)} │`;
}

function getRecentSessionRows(ctx: ExtensionContext, theme: Theme): string[] {
  const sessions = ctx.sessionManager
    .getBranch()
    .filter((entry) => entry.type === "message")
    .slice(-3)
    .map((entry) => {
      if (entry.type !== "message") return "";
      const role = entry.message.role;
      if (role === "user") {
        return (
          theme.fg("accent", "• ") +
          theme.fg("text", "user message") +
          theme.fg("dim", ` (${entry.id.slice(0, 6)})`)
        );
      }
      if (role === "assistant") {
        return (
          theme.fg("accent", "• ") +
          theme.fg("text", "assistant reply") +
          theme.fg("dim", ` (${entry.id.slice(0, 6)})`)
        );
      }
      return (
        theme.fg("accent", "• ") +
        theme.fg("muted", role) +
        theme.fg("dim", ` (${entry.id.slice(0, 6)})`)
      );
    })
    .filter(Boolean)
    .reverse();

  if (sessions.length === 0) {
    return [theme.fg("dim", "• no previous messages yet")];
  }

  return sessions;
}

function panel(theme: Theme, width: number, ctx: ExtensionContext): string[] {
  const cwd = ctx.cwd;
  const model = ctx.model?.id ?? "no model selected";
  if (width < 48) {
    return [
      truncateToWidth(
        theme.fg("accent", theme.bold(`${getGreeting()}!`)),
        width,
      ),
      truncateToWidth(
        theme.fg("muted", "welcome to pi • / for commands • ! for bash"),
        width,
      ),
    ];
  }

  const inner = Math.max(0, width - 2);
  const top = theme.fg(
    "borderAccent",
    `┌${"─".repeat(Math.max(0, inner - 2))}┐`,
  );
  const bottom = theme.fg(
    "borderAccent",
    `└${"─".repeat(Math.max(0, inner - 2))}┘`,
  );
  const divider = theme.fg("border", " │ ");
  const logo = buildLogo(theme);

  const leftWidth = Math.max(22, Math.floor((inner - 3) * 0.34));
  const rightWidth = Math.max(18, inner - leftWidth - 3);

  const leftRows = [
    theme.fg("text", theme.bold(`${getGreeting()}!`)),
    "",
    ...logo,
    "",
    theme.fg("muted", "welcome to pi!"),
    "",
  ];

  const rightRows = [
    theme.fg("warning", theme.bold("Tips")),
    theme.fg("muted", "/ ") + theme.fg("text", "for commands"),
    theme.fg("muted", "! ") + theme.fg("text", "to run bash"),
    theme.fg("muted", "Shift+Tab ") + theme.fg("text", "cycle thinking"),
    "",
    theme.fg("success", "Loaded"),
    theme.fg("success", "✓ ") + theme.fg("text", `cwd: ${cwd}`),
    theme.fg("success", "✓ ") + theme.fg("text", `theme: ${theme.name}`),
    theme.fg("success", "✓ ") + theme.fg("text", `model: ${model}`),
    "",
    theme.fg("accent", theme.bold("Recent session")),
    ...getRecentSessionRows(ctx, theme),
  ];

  const rowCount = Math.max(leftRows.length, rightRows.length);
  const lines: string[] = [top];

  for (let i = 0; i < rowCount; i++) {
    const left = padRight(
      truncateToWidth(leftRows[i] ?? "", leftWidth, ""),
      leftWidth,
    );
    const right = truncateToWidth(rightRows[i] ?? "", rightWidth, "");
    lines.push(makeLine(left + divider + right, "", inner));
  }

  lines.push(bottom);
  return lines;
}

export default function (pi: ExtensionAPI) {
  const applyWelcomeHeader = (ctx: ExtensionContext) => {
    if (!ctx.hasUI) return;

    ctx.ui.setHeader((_tui: unknown, theme: Theme) => ({
      render(width: number): string[] {
        const targetWidth = Math.min(width, 100);
        return ["", ...panel(theme, targetWidth, ctx), ""];
      },
      invalidate() {},
    }));

    ctx.ui.setStatus("welcome", "✨ welcome-message active");
  };

  pi.on("session_start", async (_event, ctx) => {
    applyExtensionDefaults(import.meta.url, ctx);
    applyWelcomeHeader(ctx);
  });
}
