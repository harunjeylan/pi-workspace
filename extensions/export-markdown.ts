/**
 * Export Markdown Extension
 *
 * Provides tools and commands to convert Markdown files to DOCX and PDF formats.
 *
 * Tools:
 * - mdtodocx: Convert Markdown to Word documents
 * - mdtopdf: Convert Markdown to PDF documents
 *
 * Commands:
 * - /mdtodocx <file> [options]
 * - /mdtopdf <file> [options]
 * - /export <file>   (exports to both formats)
 */

import fs from "node:fs";
import path from "node:path";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";
import {
  convertMarkdownToDocx,
  type Options as DocxOptions,
} from "@mohtasham/md-to-docx";
import { mdToPdf } from "md-to-pdf";

// ============================================================================
// Type Definitions
// ============================================================================

const PAGE_SIZES = ["A4", "Letter", "Legal", "A3", "A5"] as const;

interface ExportResult {
  input: string;
  output: string;
  sizeKB: number;
  format: "docx" | "pdf";
}

// ============================================================================
// Tool Schemas
// ============================================================================

const MdtodocxParams = Type.Object({
  input: Type.String({
    description: "Markdown file path (relative or absolute)",
  }),
  output: Type.Optional(
    Type.String({
      description: "Output DOCX path (defaults to input with .docx)",
    }),
  ),
  documentType: Type.Optional(
    Type.Union([Type.Literal("document"), Type.Literal("report")], {
      description: "Document type (default: document)",
    }),
  ),
  fontFamily: Type.Optional(
    Type.String({
      description: "Font family (default: Calibri)",
    }),
  ),
  fontSize: Type.Optional(
    Type.Number({
      description: "Base font size in half-points (default: 22 = 11pt)",
    }),
  ),
  alignment: Type.Optional(
    Type.Union(
      [
        Type.Literal("LEFT"),
        Type.Literal("CENTER"),
        Type.Literal("RIGHT"),
        Type.Literal("JUSTIFIED"),
      ],
      { description: "Paragraph alignment (default: LEFT)" },
    ),
  ),
  direction: Type.Optional(
    Type.Union([Type.Literal("LTR"), Type.Literal("RTL")], {
      description: "Text direction (default: LTR)",
    }),
  ),
});

const MdtopdfParams = Type.Object({
  input: Type.String({
    description: "Markdown file path (relative or absolute)",
  }),
  output: Type.Optional(
    Type.String({
      description: "Output PDF path (defaults to input with .pdf)",
    }),
  ),
  pageSize: Type.Optional(
    Type.Union(
      [
        Type.Literal("A4"),
        Type.Literal("Letter"),
        Type.Literal("Legal"),
        Type.Literal("A3"),
        Type.Literal("A5"),
      ],
      { description: "Page size (default: A4)" },
    ),
  ),
  landscape: Type.Optional(
    Type.Boolean({
      description: "Landscape orientation (default: false)",
    }),
  ),
  margin: Type.Optional(
    Type.String({
      description: "Margins (e.g., '20mm', '1in')",
    }),
  ),
  css: Type.Optional(
    Type.String({
      description: "Custom CSS styles",
    }),
  ),
  highlightStyle: Type.Optional(
    Type.String({
      description: "Code highlight style (default: github)",
    }),
  ),
});

// ============================================================================
// Helper Functions
// ============================================================================

function resolvePath(inputPath: string, ctx: ExtensionContext): string {
  return path.isAbsolute(inputPath) ? inputPath : path.join(ctx.cwd, inputPath);
}

function getOutputPath(
  inputPath: string,
  ext: string,
  outputArg?: string,
  ctx?: ExtensionContext,
): string {
  if (outputArg) {
    return path.isAbsolute(outputArg)
      ? outputArg
      : path.join(ctx!.cwd, outputArg);
  }
  return inputPath.replace(/\.md$/i, ext);
}

function formatFileSize(sizeKB: number): string {
  if (sizeKB >= 1024) {
    return `${(sizeKB / 1024).toFixed(1)} MB`;
  }
  return `${sizeKB.toFixed(1)} KB`;
}

// ============================================================================
// Tool Implementations
// ============================================================================

async function convertToDocx(
  inputPath: string,
  options?: {
    output?: string;
    documentType?: "document" | "report";
    fontFamily?: string;
    fontSize?: number;
    alignment?: "LEFT" | "CENTER" | "RIGHT" | "JUSTIFIED";
    direction?: "LTR" | "RTL";
  },
  ctx?: ExtensionContext,
): Promise<{ success: boolean; result?: ExportResult; error?: string }> {
  try {
    if (!fs.existsSync(inputPath)) {
      return { success: false, error: `Markdown file not found: ${inputPath}` };
    }

    const outputPath = options?.output
      ? path.isAbsolute(options.output)
        ? options.output
        : path.join(ctx!.cwd, options.output)
      : inputPath.replace(/\.md$/i, ".docx");

    const markdownContent = fs.readFileSync(inputPath, "utf-8");

    const docxOptions: DocxOptions = {};
    if (
      options?.documentType ||
      options?.fontFamily ||
      options?.fontSize ||
      options?.alignment ||
      options?.direction
    ) {
      docxOptions.documentType = options.documentType || "document";
      docxOptions.style = {};

      if (options.fontFamily) docxOptions.style.fontFamily = options.fontFamily;
      if (options.fontSize) docxOptions.style.paragraphSize = options.fontSize;
      if (options.alignment)
        docxOptions.style.paragraphAlignment = options.alignment;
      if (options.direction) docxOptions.style.direction = options.direction;
    }

    const blob = await convertMarkdownToDocx(markdownContent, docxOptions);
    const buffer = Buffer.from(await blob.arrayBuffer());
    fs.writeFileSync(outputPath, buffer);

    const stats = fs.statSync(outputPath);
    return {
      success: true,
      result: {
        input: inputPath,
        output: outputPath,
        sizeKB: stats.size / 1024,
        format: "docx",
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, error: message };
  }
}

async function convertToPdf(
  inputPath: string,
  options?: {
    output?: string;
    pageSize?: "A4" | "Letter" | "Legal" | "A3" | "A5";
    landscape?: boolean;
    margin?: string;
    css?: string;
    highlightStyle?: string;
  },
  ctx?: ExtensionContext,
): Promise<{ success: boolean; result?: ExportResult; error?: string }> {
  try {
    if (!fs.existsSync(inputPath)) {
      return { success: false, error: `Markdown file not found: ${inputPath}` };
    }

    const outputPath = options?.output
      ? path.isAbsolute(options.output)
        ? options.output
        : path.join(ctx!.cwd, options.output)
      : inputPath.replace(/\.md$/i, ".pdf");

    const pdfOptions: Record<string, unknown> = {
      format: options?.pageSize || "A4",
    };

    if (options?.landscape) pdfOptions.landscape = true;
    if (options?.margin) pdfOptions.margin = options.margin;
    if (options?.pageSize || options?.landscape || options?.margin) {
      pdfOptions.printBackground = true;
    }

    const config: Record<string, unknown> = {
      pdf_options: pdfOptions,
      launch_options: {
        executablePath: "/usr/bin/google-chrome",
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
      },
    };

    if (options?.css) config.css = options.css;
    if (options?.highlightStyle)
      config.highlight_style = options.highlightStyle;

    const pdf = await mdToPdf(
      { path: inputPath },
      config as Parameters<typeof mdToPdf>[1],
    );
    if (!pdf) {
      return { success: false, error: "Failed to generate PDF" };
    }

    fs.writeFileSync(outputPath, pdf.content);

    const stats = fs.statSync(outputPath);
    return {
      success: true,
      result: {
        input: inputPath,
        output: outputPath,
        sizeKB: stats.size / 1024,
        format: "pdf",
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, error: message };
  }
}

// ============================================================================
// Extension
// ============================================================================

export default function (pi: ExtensionAPI) {
  // -----------------------------------------------------------------------
  // mdtodocx Tool
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "mdtodocx",
    label: "MD to DOCX",
    description:
      "Convert Markdown files to Word documents (DOCX). Supports headings, lists, tables, code blocks, images, TOC, and page breaks.",
    parameters: MdtodocxParams,

    async execute(
      _toolCallId,
      params,
      _signal,
      _onUpdate,
      ctx: ExtensionContext,
    ) {
      const inputPath = resolvePath(params.input, ctx);
      const result = await convertToDocx(
        inputPath,
        {
          output: params.output,
          documentType: params.documentType,
          fontFamily: params.fontFamily,
          fontSize: params.fontSize,
          alignment: params.alignment,
          direction: params.direction,
        },
        ctx,
      );

      if (!result.success) {
        return {
          content: [{ type: "text", text: `❌ Error: ${result.error}` }],
          details: { success: false, error: result.error },
        };
      }

      const r = result.result!;
      const response = [
        "✅ DOCX created successfully!",
        "",
        `📄 Input:  ${r.input}`,
        `📁 Output: ${r.output}`,
        `📊 Size:   ${formatFileSize(r.sizeKB)}`,
        "",
        "Features: headings, lists, tables, code blocks, images, TOC, page breaks",
      ].join("\n");

      return {
        content: [{ type: "text", text: response }],
        details: { success: true, result: r },
      };
    },

    renderCall(args, theme, _context) {
      const text =
        theme.fg("toolTitle", theme.bold("mdtodocx ")) +
        theme.fg("dim", args.input);
      return new Text(text, 0, 0);
    },

    renderResult(result, _expanded, theme, _context) {
      const details = result.details as
        | { success: boolean; result?: ExportResult; error?: string }
        | undefined;
      if (!details?.success) {
        return new Text(
          theme.fg("error", "❌ ") +
            theme.fg("muted", details?.error || "Unknown error"),
          0,
          0,
        );
      }

      const r = details.result!;
      return new Text(
        theme.fg("success", "✅ DOCX ") +
          theme.fg("muted", `${r.output} (${formatFileSize(r.sizeKB)})`),
        0,
        0,
      );
    },
  });

  // -----------------------------------------------------------------------
  // mdtopdf Tool
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "mdtopdf",
    label: "MD to PDF",
    description:
      "Convert Markdown files to PDF using Puppeteer. Supports custom page size, margins, CSS styling, and syntax highlighting.",
    parameters: MdtopdfParams,

    async execute(
      _toolCallId,
      params,
      _signal,
      _onUpdate,
      ctx: ExtensionContext,
    ) {
      const inputPath = resolvePath(params.input, ctx);
      const result = await convertToPdf(
        inputPath,
        {
          output: params.output,
          pageSize: params.pageSize,
          landscape: params.landscape,
          margin: params.margin,
          css: params.css,
          highlightStyle: params.highlightStyle,
        },
        ctx,
      );

      if (!result.success) {
        return {
          content: [{ type: "text", text: `❌ Error: ${result.error}` }],
          details: { success: false, error: result.error },
        };
      }

      const r = result.result!;
      const response = [
        "✅ PDF created successfully!",
        "",
        `📄 Input:  ${r.input}`,
        `📁 Output: ${r.output}`,
        `📊 Size:   ${formatFileSize(r.sizeKB)}`,
        `📐 Page:   ${params.pageSize || "A4"}${params.landscape ? " (landscape)" : ""}`,
        "",
        "💡 Uses Puppeteer for accurate rendering",
      ].join("\n");

      return {
        content: [{ type: "text", text: response }],
        details: { success: true, result: r },
      };
    },

    renderCall(args, theme, _context) {
      const text =
        theme.fg("toolTitle", theme.bold("mdtopdf ")) +
        theme.fg("dim", args.input);
      return new Text(text, 0, 0);
    },

    renderResult(result, _expanded, theme, _context) {
      const details = result.details as
        | { success: boolean; result?: ExportResult; error?: string }
        | undefined;
      if (!details?.success) {
        return new Text(
          theme.fg("error", "❌ ") +
            theme.fg("muted", details?.error || "Unknown error"),
          0,
          0,
        );
      }

      const r = details.result!;
      return new Text(
        theme.fg("success", "✅ PDF ") +
          theme.fg("muted", `${r.output} (${formatFileSize(r.sizeKB)})`),
        0,
        0,
      );
    },
  });

  // -----------------------------------------------------------------------
  // Commands
  // -----------------------------------------------------------------------

  pi.registerCommand("mdtodocx", {
    description: "Convert Markdown to DOCX",
    handler: async (args, ctx: ExtensionContext) => {
      if (!args || args.length === 0) {
        ctx.ui.notify(
          "Usage: /mdtodocx <file.md> [options]\nOptions: --output, --documentType, --fontFamily, --fontSize, --alignment, --direction",
          "error",
        );
        return;
      }

      const inputPath = resolvePath(args[0], ctx);
      const result = await convertToDocx(inputPath, {}, ctx);

      if (result.success) {
        const r = result.result!;
        ctx.ui.notify(
          `✅ DOCX created: ${r.output} (${formatFileSize(r.sizeKB)})`,
          "success",
        );
      } else {
        ctx.ui.notify(`❌ Error: ${result.error}`, "error");
      }
    },
  });

  pi.registerCommand("mdtopdf", {
    description: "Convert Markdown to PDF",
    handler: async (args, ctx: ExtensionContext) => {
      if (!args || args.length === 0) {
        ctx.ui.notify(
          "Usage: /mdtopdf <file.md> [options]\nOptions: --output, --pageSize, --landscape, --margin, --css, --highlightStyle",
          "error",
        );
        return;
      }

      const inputPath = resolvePath(args[0], ctx);
      const result = await convertToPdf(inputPath, {}, ctx);

      if (result.success) {
        const r = result.result!;
        ctx.ui.notify(
          `✅ PDF created: ${r.output} (${formatFileSize(r.sizeKB)})`,
          "success",
        );
      } else {
        ctx.ui.notify(`❌ Error: ${result.error}`, "error");
      }
    },
  });

  pi.registerCommand("exportmd", {
    description: "Export Markdown to both DOCX and PDF",
    handler: async (args, ctx: ExtensionContext) => {
      if (!args || args.length === 0) {
        ctx.ui.notify("Usage: /export <file.md>", "error");
        return;
      }

      const inputPath = resolvePath(args[0], ctx);

      ctx.ui.notify("📦 Exporting to DOCX...", "info");
      const docxResult = await convertToDocx(inputPath, {}, ctx);

      ctx.ui.notify("📦 Exporting to PDF...", "info");
      const pdfResult = await convertToPdf(inputPath, {}, ctx);

      const results: string[] = [];

      if (docxResult.success) {
        const r = docxResult.result!;
        results.push(`✅ DOCX: ${r.output} (${formatFileSize(r.sizeKB)})`);
      } else {
        results.push(`❌ DOCX failed: ${docxResult.error}`);
      }

      if (pdfResult.success) {
        const r = pdfResult.result!;
        results.push(`✅ PDF: ${r.output} (${formatFileSize(r.sizeKB)})`);
      } else {
        results.push(`❌ PDF failed: ${pdfResult.error}`);
      }

      ctx.ui.notify(
        results.join("\n"),
        docxResult.success && pdfResult.success ? "success" : "warning",
      );
    },
  });
}
