import type { CustomMessageDraft } from "../messages.ts";
import type { SessionEntry } from "../session-manager.ts";
import { FUSION_RUN_ARTIFACT_CUSTOM_TYPE, type FusionRunArtifact, isFusionRunArtifact } from "./run-details.ts";

export type FusionRunArtifactMessage = CustomMessageDraft<FusionRunArtifact> & {
	details: FusionRunArtifact;
};

export function anchorFusionRunArtifact(artifact: FusionRunArtifact, anchorEntryId: string | null): FusionRunArtifact {
	return {
		...artifact,
		...(anchorEntryId ? { anchorEntryId } : {}),
	};
}

export function createFusionRunArtifactMessage(
	artifact: FusionRunArtifact,
	anchorEntryId: string | null,
	detailsKeyText: string,
): FusionRunArtifactMessage {
	const persistedArtifact = anchorFusionRunArtifact(artifact, anchorEntryId);
	return {
		customType: FUSION_RUN_ARTIFACT_CUSTOM_TYPE,
		content: `Fusion Run Details available. Press ${detailsKeyText} to inspect pipeline calls.`,
		display: true,
		details: persistedArtifact,
		excludeFromContext: true,
	};
}

export function getFusionRunArtifacts(entries: SessionEntry[]): FusionRunArtifact[] {
	return entries
		.map((entry) => {
			if (entry.type !== "custom_message") {
				return undefined;
			}
			if (entry.customType !== FUSION_RUN_ARTIFACT_CUSTOM_TYPE) {
				return undefined;
			}
			return isFusionRunArtifact(entry.details) ? entry.details : undefined;
		})
		.filter((artifact): artifact is FusionRunArtifact => artifact !== undefined);
}

export function getFusionRunArtifactsForDisplay(
	persistedArtifacts: FusionRunArtifact[],
	activeArtifact: FusionRunArtifact | undefined,
): FusionRunArtifact[] {
	if (!activeArtifact || persistedArtifacts.some((artifact) => artifact.runId === activeArtifact.runId)) {
		return persistedArtifacts;
	}
	return [...persistedArtifacts, activeArtifact];
}
