import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Text } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import { VERSION } from "../../config.ts";
import type { Theme } from "../../modes/interactive/theme/theme.ts";
import { getPiUserAgent } from "../../utils/pi-user-agent.ts";
import type { ToolDefinition, ToolRenderResultOptions } from "../extensions/types.ts";
import { getTextOutput, invalidArgText, str } from "./render-utils.ts";
import { wrapToolDefinition } from "./tool-definition-wrapper.ts";
import { DEFAULT_MAX_BYTES, formatSize, type TruncationResult, truncateHead } from "./truncate.ts";

const DEFAULT_WEB_FETCH_TIMEOUT_MS = 20_000;
const WEB_FETCH_MAX_BYTES_CAP = 512 * 1024;

const webFetchSchema = Type.Object({
	url: Type.String({ description: "HTTP or HTTPS URL to fetch" }),
	maxBytes: Type.Optional(
		Type.Number({
			description: `Maximum response text bytes to return. Defaults to ${DEFAULT_MAX_BYTES}. Maximum ${WEB_FETCH_MAX_BYTES_CAP}.`,
		}),
	),
});

export type WebFetchToolInput = Static<typeof webFetchSchema>;

export interface WebFetchToolDetails {
	url: string;
	finalUrl: string;
	status: number;
	statusText: string;
	contentType?: string;
	truncation?: TruncationResult;
}

export interface WebFetchToolOptions {
	timeoutMs?: number;
	maxBytes?: number;
}

function normalizeMaxBytes(value: number | undefined, fallback: number): number {
	if (value === undefined || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.max(1, Math.min(WEB_FETCH_MAX_BYTES_CAP, Math.floor(value)));
}

function parseHttpUrl(rawUrl: string): URL {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid URL: ${rawUrl}`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new Error(`Unsupported URL protocol: ${parsed.protocol || "(none)"}`);
	}
	return parsed;
}

function createFetchSignal(
	parent: AbortSignal | undefined,
	timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
	const controller = new AbortController();
	const timeout = setTimeout(() => {
		controller.abort(new Error(`web_fetch timed out after ${timeoutMs}ms`));
	}, timeoutMs);
	const onAbort = () => {
		controller.abort(parent?.reason);
	};
	parent?.addEventListener("abort", onAbort, { once: true });
	if (parent?.aborted) {
		controller.abort(parent.reason);
	}
	return {
		signal: controller.signal,
		cleanup: () => {
			clearTimeout(timeout);
			parent?.removeEventListener("abort", onAbort);
		},
	};
}

function isTextLikeContent(contentType: string | undefined): boolean {
	if (!contentType) {
		return true;
	}
	const normalized = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
	return (
		normalized.startsWith("text/") ||
		normalized === "application/json" ||
		normalized === "application/xml" ||
		normalized === "application/xhtml+xml" ||
		normalized === "application/rss+xml" ||
		normalized.endsWith("+json") ||
		normalized.endsWith("+xml")
	);
}

function decodeHtmlEntities(text: string): string {
	return text
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/g, "'");
}

function htmlToReadableText(html: string): string {
	return decodeHtmlEntities(
		html
			.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
			.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
			.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
			.replace(/<br\s*\/?>/gi, "\n")
			.replace(/<\/(p|div|section|article|header|footer|main|li|h[1-6])>/gi, "\n")
			.replace(/<[^>]+>/g, " ")
			.replace(/[ \t\f\v]+/g, " ")
			.replace(/\n\s+/g, "\n")
			.replace(/\n{3,}/g, "\n\n"),
	).trim();
}

async function readResponseText(response: Response, maxBytes: number): Promise<string> {
	const reader = response.body?.getReader();
	if (!reader) {
		return response.text();
	}

	const chunks: Uint8Array[] = [];
	let bytes = 0;
	while (bytes <= maxBytes) {
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		if (!value) {
			continue;
		}
		const remaining = maxBytes + 1 - bytes;
		chunks.push(value.byteLength > remaining ? value.slice(0, remaining) : value);
		bytes += Math.min(value.byteLength, remaining);
		if (value.byteLength >= remaining) {
			await reader.cancel();
			break;
		}
	}

	return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf-8");
}

function formatWebFetchCall(args: { url?: string } | undefined, theme: Theme): string {
	const url = str(args?.url);
	return (
		theme.fg("toolTitle", theme.bold("web_fetch")) +
		" " +
		(url === null ? invalidArgText(theme) : theme.fg("accent", url || "..."))
	);
}

function formatWebFetchResult(
	result: {
		content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
		details?: WebFetchToolDetails;
	},
	options: ToolRenderResultOptions,
	theme: Theme,
	showImages: boolean,
): string {
	const output = getTextOutput(result, showImages).trim();
	let text = "";
	if (output) {
		const lines = output.split("\n");
		const maxLines = options.expanded ? lines.length : 15;
		const displayLines = lines.slice(0, maxLines);
		const remaining = lines.length - maxLines;
		text += `\n${displayLines.map((line) => theme.fg("toolOutput", line)).join("\n")}`;
		if (remaining > 0) {
			text += theme.fg("muted", `\n... (${remaining} more lines)`);
		}
	}
	if (result.details?.truncation?.truncated) {
		const maxBytes = result.details.truncation.maxBytes;
		text += `\n${theme.fg("warning", `[Truncated: ${formatSize(maxBytes)} limit]`)}`;
	}
	return text;
}

export function createWebFetchToolDefinition(
	options?: WebFetchToolOptions,
): ToolDefinition<typeof webFetchSchema, WebFetchToolDetails> {
	const defaultMaxBytes = normalizeMaxBytes(options?.maxBytes, DEFAULT_MAX_BYTES);
	const timeoutMs = Math.max(1, Math.floor(options?.timeoutMs ?? DEFAULT_WEB_FETCH_TIMEOUT_MS));
	return {
		name: "web_fetch",
		label: "web_fetch",
		description: `Fetch an HTTP or HTTPS URL and return readable text. Text output is truncated to ${formatSize(defaultMaxBytes)} by default.`,
		promptSnippet: "Fetch a known HTTP or HTTPS URL and return readable text",
		promptGuidelines: [
			"Use web_fetch only for known URLs relevant to the task; it does not search the web.",
			"Do not use web_fetch for local files or project inspection.",
		],
		parameters: webFetchSchema,
		async execute(_toolCallId, { url, maxBytes }: WebFetchToolInput, signal?: AbortSignal) {
			const parsed = parseHttpUrl(url);
			const fetchSignal = createFetchSignal(signal, timeoutMs);
			try {
				const response = await fetch(parsed, {
					headers: {
						Accept: "text/html,application/xhtml+xml,application/json,text/plain,application/xml;q=0.9,*/*;q=0.1",
						"User-Agent": getPiUserAgent(VERSION),
					},
					redirect: "follow",
					signal: fetchSignal.signal,
				});
				const contentType = response.headers.get("content-type") ?? undefined;
				if (!isTextLikeContent(contentType)) {
					throw new Error(`Unsupported content type: ${contentType}`);
				}

				const effectiveMaxBytes = normalizeMaxBytes(maxBytes, defaultMaxBytes);
				const rawText = await readResponseText(response, effectiveMaxBytes);
				const text =
					contentType?.toLowerCase().includes("html") === true ? htmlToReadableText(rawText) : rawText.trim();
				const truncation = truncateHead(text, { maxBytes: effectiveMaxBytes, maxLines: Number.MAX_SAFE_INTEGER });
				const header = [
					`URL: ${parsed.toString()}`,
					response.url && response.url !== parsed.toString() ? `Final URL: ${response.url}` : undefined,
					`Status: ${response.status} ${response.statusText}`.trim(),
					contentType ? `Content-Type: ${contentType}` : undefined,
				].filter((line): line is string => line !== undefined);
				const body = truncation.content || "[No response text]";
				const notice = truncation.truncated
					? `\n\n[Response truncated at ${formatSize(effectiveMaxBytes)}. Use maxBytes to adjust.]`
					: "";
				return {
					content: [{ type: "text", text: `${header.join("\n")}\n\n${body}${notice}` }],
					details: {
						url: parsed.toString(),
						finalUrl: response.url || parsed.toString(),
						status: response.status,
						statusText: response.statusText,
						contentType,
						truncation: truncation.truncated ? truncation : undefined,
					},
				};
			} catch (error) {
				if (signal?.aborted || fetchSignal.signal.aborted) {
					throw new Error("Operation aborted");
				}
				throw error;
			} finally {
				fetchSignal.cleanup();
			}
		},
		renderCall(args, theme, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			text.setText(formatWebFetchCall(args, theme));
			return text;
		},
		renderResult(result, options, theme, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			text.setText(formatWebFetchResult(result, options, theme, context.showImages));
			return text;
		},
	};
}

export function createWebFetchTool(
	options?: WebFetchToolOptions,
): AgentTool<typeof webFetchSchema, WebFetchToolDetails> {
	return wrapToolDefinition(createWebFetchToolDefinition(options));
}
