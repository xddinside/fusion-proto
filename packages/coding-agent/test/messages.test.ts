import { describe, expect, it } from "vitest";
import { convertToLlm, createCustomMessage } from "../src/core/messages.ts";

describe("convertToLlm", () => {
	it("excludes custom messages marked excludeFromContext", () => {
		const visibleArtifact = createCustomMessage(
			"fusion.runArtifact",
			"Fusion Run Details available.",
			true,
			{ runId: "run-1" },
			"2026-01-01T00:00:00.000Z",
			true,
		);
		const normalCustom = createCustomMessage(
			"example.context",
			"Include me",
			false,
			undefined,
			"2026-01-01T00:00:01.000Z",
		);

		const messages = convertToLlm([visibleArtifact, normalCustom]);

		expect(messages).toHaveLength(1);
		expect(messages[0]).toMatchObject({
			role: "user",
			content: [{ type: "text", text: "Include me" }],
		});
	});
});
