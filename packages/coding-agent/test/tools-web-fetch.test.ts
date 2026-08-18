import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createWebFetchTool } from "../src/core/tools/web-fetch.ts";

const servers: Server[] = [];

function getTextOutput(result: { content: Array<{ type: string; text?: string }> }): string {
	return result.content
		.filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("\n");
}

async function startServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<string> {
	const server = createServer(handler);
	servers.push(server);
	return new Promise((resolve, reject) => {
		server.on("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (!address || typeof address === "string") {
				reject(new Error("Server did not bind to a TCP address"));
				return;
			}
			resolve(`http://127.0.0.1:${(address as AddressInfo).port}`);
		});
	});
}

async function closeServer(server: Server): Promise<void> {
	return new Promise((resolve, reject) => {
		server.close((error) => {
			if (error) {
				reject(error);
				return;
			}
			resolve();
		});
	});
}

afterEach(async () => {
	await Promise.all(servers.splice(0).map((server) => closeServer(server)));
});

describe("web_fetch tool", () => {
	it("fetches text from an HTTP URL", async () => {
		const baseUrl = await startServer((_request, response) => {
			response.writeHead(200, { "content-type": "text/plain" });
			response.end("hello from web");
		});
		const tool = createWebFetchTool();

		const result = await tool.execute("web-fetch-1", { url: `${baseUrl}/page` });
		const output = getTextOutput(result);

		expect(output).toContain(`URL: ${baseUrl}/page`);
		expect(output).toContain("Status: 200 OK");
		expect(output).toContain("Content-Type: text/plain");
		expect(output).toContain("hello from web");
		expect(result.details.status).toBe(200);
		expect(result.details.contentType).toBe("text/plain");
	});

	it("converts HTML to readable text", async () => {
		const baseUrl = await startServer((_request, response) => {
			response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
			response.end(
				"<html><head><style>.x{}</style></head><body><h1>Title</h1><script>bad()</script><p>A &amp; B</p></body></html>",
			);
		});
		const tool = createWebFetchTool();

		const result = await tool.execute("web-fetch-2", { url: baseUrl });
		const output = getTextOutput(result);

		expect(output).toContain("Title");
		expect(output).toContain("A & B");
		expect(output).not.toContain("bad()");
	});

	it("truncates large responses", async () => {
		const baseUrl = await startServer((_request, response) => {
			response.writeHead(200, { "content-type": "text/plain" });
			response.end("0123456789".repeat(100));
		});
		const tool = createWebFetchTool();

		const result = await tool.execute("web-fetch-3", { url: baseUrl, maxBytes: 25 });
		const output = getTextOutput(result);

		expect(output).toContain("[Response truncated at 25B. Use maxBytes to adjust.]");
		expect(result.details.truncation?.truncated).toBe(true);
	});

	it("rejects unsupported URL protocols", async () => {
		const tool = createWebFetchTool();

		await expect(tool.execute("web-fetch-4", { url: "file:///tmp/example.txt" })).rejects.toThrow(
			/Unsupported URL protocol/,
		);
	});
});
