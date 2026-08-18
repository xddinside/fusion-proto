import { describe, expect, it } from "vitest";
import {
	createFusionRunArtifactMessage,
	getFusionRunArtifacts,
	getFusionRunArtifactsForDisplay,
} from "../src/core/fusion/run-artifacts.ts";
import { createEmptyFusionRunMetrics, type FusionRunArtifact } from "../src/core/fusion/run-details.ts";
import type { SessionEntry } from "../src/core/session-manager.ts";

function createArtifact(runId: string): FusionRunArtifact {
	return {
		version: 1,
		kind: "Fusion Run Artifact",
		runId,
		task: "Inspect architecture",
		status: "succeeded",
		startedAt: "2026-01-01T00:00:00.000Z",
		completedAt: "2026-01-01T00:00:01.000Z",
		calls: [],
		metrics: createEmptyFusionRunMetrics(),
	};
}

describe("Fusion Run Artifact lifecycle", () => {
	it("creates excluded custom messages with anchored artifact details", () => {
		const message = createFusionRunArtifactMessage(createArtifact("run-1"), "entry-1", "Ctrl+X");

		expect(message).toMatchObject({
			customType: "fusion.runArtifact",
			content: "Fusion Run Details available. Press Ctrl+X to inspect pipeline calls.",
			display: true,
			excludeFromContext: true,
			details: {
				runId: "run-1",
				anchorEntryId: "entry-1",
			},
		});
	});

	it("loads persisted artifact details from custom message entries", () => {
		const message = createFusionRunArtifactMessage(createArtifact("run-1"), "entry-1", "Ctrl+X");
		const entries: SessionEntry[] = [
			{
				type: "custom_message",
				customType: message.customType,
				content: message.content,
				display: message.display,
				details: message.details,
				excludeFromContext: message.excludeFromContext,
				id: "artifact-entry",
				parentId: "entry-1",
				timestamp: "2026-01-01T00:00:02.000Z",
			},
		];

		expect(getFusionRunArtifacts(entries)).toEqual([message.details]);
	});

	it("adds the active artifact for display without duplicating persisted runs", () => {
		const persisted = createArtifact("run-1");
		const active = createArtifact("run-2");

		expect(getFusionRunArtifactsForDisplay([persisted], active).map((artifact) => artifact.runId)).toEqual([
			"run-1",
			"run-2",
		]);
		expect(getFusionRunArtifactsForDisplay([persisted], persisted)).toEqual([persisted]);
	});
});
