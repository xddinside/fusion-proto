import type { SettingsManager } from "../settings-manager.ts";
import { createReadOnlyTools, createWebFetchTool } from "../tools/index.ts";

export type ResearchFusionToolRole = "participant" | "judge";

export interface CreateResearchFusionToolsOptions {
	cwd: string;
	settingsManager: SettingsManager;
	role: ResearchFusionToolRole;
}

export function formatResearchFusionToolGuidance(role: ResearchFusionToolRole): string {
	const localTools =
		"You may inspect the codebase with read-only tools: read, grep, find, and ls. Use local tools only when the task asks about this local codebase, local files, or project-specific evidence.";
	const webFetch =
		"You may fetch known HTTP/HTTPS URLs with web_fetch. Use web_fetch only when the task includes URLs or clearly depends on known external pages; it does not search the web.";
	if (role === "participant") {
		return `${localTools}\n${webFetch}`;
	}
	return `${localTools}\n${webFetch}`;
}

export function createResearchFusionTools(options: CreateResearchFusionToolsOptions) {
	return [
		...createReadOnlyTools(options.cwd, {
			read: { autoResizeImages: options.settingsManager.getImageAutoResize() },
		}),
		createWebFetchTool(),
	];
}
