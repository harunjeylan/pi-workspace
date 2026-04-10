/**
 * Markitdown Extension
 *
 * Universal document converter - converts various file formats to Markdown.
 *
 * Features:
 * - PDF, DOCX, XLSX, HTML support
 * - Images and audio file processing
 * - Text files, CSV, XML support
 * - Jupyter Notebooks (.ipynb)
 * - URLs and YouTube transcripts
 * - ZIP file extraction
 *
 * Uses specialized converters:
 * - DOCX: @aidalinfo/office-to-markdown (advanced: math, tables, styles)
 * - Others: markitdown-ts (PDF, XLSX, HTML, URLs, etc.)
 *
 * Note: PowerPoint (.pptx) is not yet supported.
 */

import fs from "node:fs";
import path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";
import { MarkItDown } from "markitdown-ts";
import { OfficeToMarkdown } from "@aidalinfo/office-to-markdown";

// ============================================================================
// Types
// ============================================================================

type ConversionResult = { success: true; markdown: string } | { success: false; error: string };

interface MarkitdownDetails {
	input: string;
	output: string;
	sizeKB: number;
	lines: number;
	format: string;
}

// ============================================================================
// Constants
// ============================================================================

const SUPPORTED_FORMATS = [
	"PDF",
	"DOCX",
	"XLSX",
	"HTML",
	"Images",
	"Audio",
	"Text files",
	"CSV",
	"XML",
	"Jupyter Notebooks (.ipynb)",
	"URLs",
	"YouTube (transcripts)",
	"ZIP files",
];

// ============================================================================
// Helper Functions
// ============================================================================

function isDocx(filePath: string): boolean {
	const ext = path.extname(filePath).toLowerCase();
	return ext === ".docx";
}

function isUrl(input: string): boolean {
	return input.startsWith("http://") || input.startsWith("https://");
}

function getFormatFromExtension(filePath: string): string {
	const ext = path.extname(filePath).toLowerCase();
	const formatMap: Record<string, string> = {
		".pdf": "PDF",
		".docx": "DOCX",
		".xlsx": "XLSX",
		".html": "HTML",
		".htm": "HTML",
		".txt": "Text",
		".csv": "CSV",
		".xml": "XML",
		".ipynb": "Jupyter Notebook",
		".json": "JSON",
		".md": "Markdown",
		".png": "Image",
		".jpg": "Image",
		".jpeg": "Image",
		".gif": "Image",
		".webp": "Image",
		".mp3": "Audio",
		".wav": "Audio",
		".zip": "ZIP",
	};
	return formatMap[ext] || ext.replace(".", "").toUpperCase() || "Unknown";
}

function resolvePath(inputPath: string, ctx: ExtensionContext): string {
	if (path.isAbsolute(inputPath)) return inputPath;
	return path.join(ctx.cwd, inputPath);
}

function getOutputPath(input: string, outputArg: string | undefined, ctx: ExtensionContext): string {
	if (outputArg) {
		return path.isAbsolute(outputArg) ? outputArg : path.join(ctx.cwd, outputArg);
	}

	if (isUrl(input)) {
		const urlObj = new URL(input);
		const hostname = urlObj.hostname.replace(/\./g, "_");
		return path.join(ctx.cwd, `${hostname}_content.md`);
	}

	return input.replace(/\.[^.]+$/, ".md");
}

function formatFileSize(sizeKB: number): string {
	if (sizeKB >= 1024) {
		return `${(sizeKB / 1024).toFixed(1)} MB`;
	}
	return `${sizeKB.toFixed(1)} KB`;
}

// ============================================================================
// Conversion Functions
// ============================================================================

async function convertDocx(filePath: string): Promise<ConversionResult> {
	try {
		const converter = new OfficeToMarkdown({
			headingStyle: "atx",
			preserveTables: true,
			convertMath: true,
		});

		const result = await converter.convert(filePath);

		if (!result.markdown || result.markdown.trim() === "") {
			return { success: false, error: "DOCX conversion returned empty content" };
		}

		return { success: true, markdown: result.markdown };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return { success: false, error: message };
	}
}

async function convertWithMarkitdown(inputPath: string): Promise<ConversionResult> {
	try {
		const markitdown = new MarkItDown();
		const result = await markitdown.convert(inputPath);

		if (!result || !result.markdown) {
			return { success: false, error: "Conversion returned empty result" };
		}

		return { success: true, markdown: result.markdown };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return { success: false, error: message };
	}
}

async function convertFile(
	inputPath: string,
	outputPath: string,
	isUrlPath: boolean,
	ctx: ExtensionContext,
): Promise<{ success: boolean; result?: MarkitdownDetails; error?: string }> {
	try {
		let result: ConversionResult;

		if (isDocx(inputPath)) {
			result = await convertDocx(inputPath);
		} else {
			result = await convertWithMarkitdown(inputPath);
		}

		if (!result.success) {
			return { success: false, error: result.error };
		}

		// Write markdown to output file
		fs.writeFileSync(outputPath, result.markdown, "utf-8");

		// Get file stats
		const stats = fs.statSync(outputPath);
		const format = isUrlPath ? "URL" : getFormatFromExtension(inputPath);

		return {
			success: true,
			result: {
				input: isUrlPath ? inputPath : path.relative(ctx.cwd, inputPath),
				output: path.relative(ctx.cwd, outputPath),
				sizeKB: stats.size / 1024,
				lines: result.markdown.split("\n").length,
				format,
			},
		};
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return { success: false, error: message };
	}
}

// ============================================================================
// Tool Schema
// ============================================================================

const MarkitdownParams = Type.Object({
	input: Type.String({
		description: "Input file path or URL (relative to working directory or absolute)",
	}),
	output: Type.Optional(
		Type.String({
			description: "Output markdown file path (defaults to input filename with .md extension)",
		}),
	),
});

// ============================================================================
// Extension
// ============================================================================

export default function (pi: ExtensionAPI) {
	// -----------------------------------------------------------------------
	// Main markitdown Tool
	// -----------------------------------------------------------------------
	pi.registerTool({
		name: "markitdown",
		label: "Markitdown",
		description:
			"Universal document converter - converts PDF, DOCX, XLSX, HTML, images, text, URLs to Markdown. Note: PPTX not yet supported.",
		parameters: MarkitdownParams,

		async execute(_toolCallId, params, _signal, _onUpdate, ctx: ExtensionContext) {
			const { input, output } = params;
			const inputPath = resolvePath(input, ctx);
			const outputPath = getOutputPath(input, output, ctx);
			const isUrlPath = isUrl(input);

			// Validate file exists
			if (!isUrlPath && !fs.existsSync(inputPath)) {
				return {
					content: [{ type: "text", text: `❌ Error: File not found: ${inputPath}` }],
					details: { success: false, error: "File not found" },
				};
			}

			const conversionResult = await convertFile(inputPath, outputPath, isUrlPath, ctx);

			if (!conversionResult.success) {
				return {
					content: [
						{
							type: "text",
							text: [
								"❌ Conversion failed",
								`Error: ${conversionResult.error}`,
								"",
								"Make sure the file format is supported.",
								"Note: PPTX (.pptx) is not yet supported.",
							].join("\n"),
						},
					],
					details: { success: false, error: conversionResult.error },
				};
			}

			const r = conversionResult.result!;
			const response = [
				"✅ Conversion completed!",
				"",
				`📄 Input:  ${r.input}`,
				`📁 Output: ${r.output}`,
				`📊 Size:   ${formatFileSize(r.sizeKB)}`,
				`📝 Lines:  ${r.lines}`,
				"",
				"Open the markdown file to review.",
			].join("\n");

			return {
				content: [{ type: "text", text: response }],
				details: { success: true, ...r },
			};
		},

		renderCall(args, theme, _context) {
			const format = getFormatFromExtension(args.input);
			const text =
				theme.fg("toolTitle", theme.bold("markitdown ")) +
				theme.fg("accent", format) +
				" " +
				theme.fg("dim", args.input);
			return new Text(text, 0, 0);
		},

		renderResult(result, _expanded, theme, _context) {
			const details = result.details as { success: boolean; error?: string; output?: string; lines?: number; sizeKB?: number } | undefined;

			if (!details?.success) {
				return new Text(
					theme.fg("error", "❌ ") + theme.fg("muted", details?.error || "Conversion failed"),
					0,
					0,
				);
			}

			const size = details.sizeKB ? formatFileSize(details.sizeKB) : "";
			const lines = details.lines ? `${details.lines} lines` : "";
			const output = details.output || "";

			return new Text(
				theme.fg("success", "✅ ") +
					theme.fg("muted", output) +
					(size ? " " + theme.fg("dim", `(${size})`) : "") +
					(lines ? " " + theme.fg("dim", `(${lines})`) : ""),
				0,
				0,
			);
		},
	});

	// -----------------------------------------------------------------------
	// Convenience Tools for Specific Formats
	// -----------------------------------------------------------------------

	pi.registerTool({
		name: "convert-pdf",
		label: "Convert PDF",
		description: "Convert a PDF file to Markdown",
		parameters: MarkitdownParams,

		async execute(_toolCallId, params, _signal, _onUpdate, ctx: ExtensionContext) {
			const inputPath = resolvePath(params.input, ctx);
			const outputPath = getOutputPath(params.input, params.output, ctx);

			if (!fs.existsSync(inputPath)) {
				return {
					content: [{ type: "text", text: `❌ Error: File not found: ${inputPath}` }],
					details: { success: false, error: "File not found" },
				};
			}

			const result = await convertFile(inputPath, outputPath, false, ctx);

			if (!result.success) {
				return {
					content: [{ type: "text", text: `❌ Error: ${result.error}` }],
					details: { success: false, error: result.error },
				};
			}

			const r = result.result!;
			return {
				content: [{ type: "text", text: `✅ PDF converted: ${r.output} (${formatFileSize(r.sizeKB)}, ${r.lines} lines)` }],
				details: { success: true, ...r },
			};
		},

		renderCall(args, theme, _context) {
			return new Text(
				theme.fg("toolTitle", theme.bold("convert-pdf ")) + theme.fg("dim", args.input),
				0,
				0,
			);
		},

		renderResult(result, _expanded, theme, _context) {
			const text = result.content[0];
			return new Text(
				theme.fg("success", "✅ ") + theme.fg("muted", text?.type === "text" ? text.text : ""),
				0,
				0,
			);
		},
	});

	pi.registerTool({
		name: "convert-docx",
		label: "Convert DOCX",
		description: "Convert a DOCX file to Markdown (preserves math, tables, styles)",
		parameters: MarkitdownParams,

		async execute(_toolCallId, params, _signal, _onUpdate, ctx: ExtensionContext) {
			const inputPath = resolvePath(params.input, ctx);
			const outputPath = getOutputPath(params.input, params.output, ctx);

			if (!fs.existsSync(inputPath)) {
				return {
					content: [{ type: "text", text: `❌ Error: File not found: ${inputPath}` }],
					details: { success: false, error: "File not found" },
				};
			}

			const result = await convertFile(inputPath, outputPath, false, ctx);

			if (!result.success) {
				return {
					content: [{ type: "text", text: `❌ Error: ${result.error}` }],
					details: { success: false, error: result.error },
				};
			}

			const r = result.result!;
			return {
				content: [{ type: "text", text: `✅ DOCX converted: ${r.output} (${formatFileSize(r.sizeKB)}, ${r.lines} lines)` }],
				details: { success: true, ...r },
			};
		},

		renderCall(args, theme, _context) {
			return new Text(
				theme.fg("toolTitle", theme.bold("convert-docx ")) + theme.fg("dim", args.input),
				0,
				0,
			);
		},

		renderResult(result, _expanded, theme, _context) {
			const text = result.content[0];
			return new Text(
				theme.fg("success", "✅ ") + theme.fg("muted", text?.type === "text" ? text.text : ""),
				0,
				0,
			);
		},
	});

	// -----------------------------------------------------------------------
	// Commands
	// -----------------------------------------------------------------------

	pi.registerCommand("markitdown", {
		description: "Convert a document to Markdown",
		handler: async (args, ctx: ExtensionContext) => {
			if (!args || args.length === 0) {
				ctx.ui.notify(
					"Usage: /markitdown <file>\nSupported formats:\n" + SUPPORTED_FORMATS.join(", "),
					"error",
				);
				return;
			}

			const inputPath = resolvePath(args[0], ctx);
			const outputPath = getOutputPath(args[0], undefined, ctx);
			const isUrlPath = isUrl(args[0]);

			if (!isUrlPath && !fs.existsSync(inputPath)) {
				ctx.ui.notify(`❌ Error: File not found: ${inputPath}`, "error");
				return;
			}

			ctx.ui.notify("📄 Converting...", "info");

			const result = await convertFile(inputPath, outputPath, isUrlPath, ctx);

			if (result.success) {
				const r = result.result!;
				ctx.ui.notify(
					`✅ Converted: ${r.output}\n${formatFileSize(r.sizeKB)}, ${r.lines} lines`,
					"success",
				);
			} else {
				ctx.ui.notify(`❌ Error: ${result.error}`, "error");
			}
		},
	});

	pi.registerCommand("md", {
		description: "Quick convert to Markdown",
		aliases: ["convert", "to-md"],
		handler: async (args, ctx: ExtensionContext) => {
			if (!args || args.length === 0) {
				ctx.ui.notify("Usage: /md <file>", "error");
				return;
			}

			const inputPath = resolvePath(args[0], ctx);
			const outputPath = getOutputPath(args[0], undefined, ctx);

			if (!fs.existsSync(inputPath)) {
				ctx.ui.notify(`❌ Error: File not found: ${inputPath}`, "error");
				return;
			}

			ctx.ui.notify("📄 Converting...", "info");

			const result = await convertFile(inputPath, outputPath, false, ctx);

			if (result.success) {
				const r = result.result!;
				ctx.ui.notify(`✅ Done: ${r.output}`, "success");
			} else {
				ctx.ui.notify(`❌ Error: ${result.error}`, "error");
			}
		},
	});

	pi.registerCommand("formats", {
		description: "Show supported document formats",
		handler: async (args, ctx: ExtensionContext) => {
			const message = [
				"📄 Supported Formats:",
				"",
				...SUPPORTED_FORMATS.map((f) => `  • ${f}`),
				"",
				"❌ Not supported:",
				"  • PowerPoint (.pptx)",
			].join("\n");

			ctx.ui.notify(message, "info");
		},
	});
}
