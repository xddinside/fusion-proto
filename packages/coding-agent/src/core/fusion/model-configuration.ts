import type { Api, Model, ModelThinkingLevel } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "../model-registry.ts";
import type { FusionModelReference, FusionSettings } from "../settings-manager.ts";

export interface ResolvedFusionModel {
	reference: FusionModelReference;
	model: Model<Api>;
	thinkingLevel?: ModelThinkingLevel;
}

export interface ResolvedFusionConfiguration {
	participants: ResolvedFusionModel[];
	judge: ResolvedFusionModel;
	synthesizer: ResolvedFusionModel;
	brief: ResolvedFusionModel;
	briefIsExplicit: boolean;
}

export type FusionConfigurationResolution =
	| { ok: true; configuration: ResolvedFusionConfiguration }
	| { ok: false; message: string };

export function formatFusionOnboarding(settingsPath = "~/.pi/agent/settings.json"): string {
	return [
		"Fusion Model Configuration is not complete.",
		"",
		"Add a `fusion` block to Pi's settings before running `/fusion <task>`:",
		"",
		"```json",
		"{",
		'  "fusion": {',
		'    "participants": [',
		'      { "provider": "openai", "model": "gpt-5-mini" },',
		'      { "provider": "anthropic", "model": "claude-sonnet-4-5" }',
		"    ],",
		'    "judge": { "provider": "anthropic", "model": "claude-opus-4-5" }',
		"  }",
		"}",
		"```",
		"",
		`Settings path: \`${settingsPath}\``,
		"",
		"Use at least two diverse participant models and a stronger Judge Model. If `fusion.synthesizer` is omitted, Fusion uses the active Primary Model and active thinking level. If `fusion.brief` is omitted, Fusion uses the Synthesizer Model for the context brief.",
	].join("\n");
}

export function formatFusionConfigurationStatus(
	configuration: ResolvedFusionConfiguration,
	detailsKeyText: string,
): string {
	const participants = configuration.participants
		.map((participant, index) => `${index + 1}. ${participant.model.provider}/${participant.model.id}`)
		.join("\n");
	const synthesizerThinking =
		configuration.synthesizer.thinkingLevel && configuration.synthesizer.thinkingLevel !== "off"
			? ` (thinking: ${configuration.synthesizer.thinkingLevel})`
			: "";
	const lines: string[] = [
		"Research Fusion Mode is configured.",
		"",
		"## Participants",
		participants,
		"",
		"## Judge Model",
		`${configuration.judge.model.provider}/${configuration.judge.model.id}`,
		"",
		"## Synthesizer Model",
		`${configuration.synthesizer.model.provider}/${configuration.synthesizer.model.id}${synthesizerThinking}`,
	];
	if (configuration.briefIsExplicit) {
		const briefThinking =
			configuration.brief.thinkingLevel && configuration.brief.thinkingLevel !== "off"
				? ` (thinking: ${configuration.brief.thinkingLevel})`
				: "";
		lines.push(
			"",
			"## Brief Model",
			`${configuration.brief.model.provider}/${configuration.brief.model.id}${briefThinking}`,
		);
	}
	lines.push(
		"",
		"Run `/fusion <task>` to send a task through this panel.",
		`Open Fusion Run Details with ${detailsKeyText}.`,
	);
	return lines.join("\n");
}

export function resolveFusionConfiguration(
	settings: FusionSettings,
	modelRegistry: ModelRegistry,
	primaryModel: Model<Api> | undefined,
	primaryThinkingLevel?: ModelThinkingLevel,
): FusionConfigurationResolution {
	const participants = settings.participants ?? [];
	const errors: string[] = [];

	if (participants.length < 2) {
		errors.push("`fusion.participants` must contain at least two models.");
	}
	if (!settings.judge) {
		errors.push("`fusion.judge` is required.");
	}
	if (!primaryModel && !settings.synthesizer) {
		errors.push("No active Primary Model is selected, so `fusion.synthesizer` is required.");
	}

	const resolvedParticipants: ResolvedFusionModel[] = [];
	for (const [index, reference] of participants.entries()) {
		const resolved = resolveModelReference(reference, modelRegistry, `fusion.participants[${index}]`);
		if (typeof resolved === "string") {
			errors.push(resolved);
		} else {
			resolvedParticipants.push(resolved);
		}
	}

	let judge: ResolvedFusionModel | undefined;
	if (settings.judge) {
		const resolvedJudge = resolveModelReference(settings.judge, modelRegistry, "fusion.judge");
		if (typeof resolvedJudge === "string") {
			errors.push(resolvedJudge);
		} else {
			judge = resolvedJudge;
		}
	}

	let synthesizer: ResolvedFusionModel | undefined;
	if (settings.synthesizer) {
		const resolvedSynthesizer = resolveModelReference(settings.synthesizer, modelRegistry, "fusion.synthesizer");
		if (typeof resolvedSynthesizer === "string") {
			errors.push(resolvedSynthesizer);
		} else {
			synthesizer = resolvedSynthesizer;
		}
	} else if (primaryModel) {
		synthesizer = {
			reference: {
				provider: primaryModel.provider,
				model: primaryModel.id,
				thinkingLevel: primaryThinkingLevel,
			},
			model: primaryModel,
			thinkingLevel: primaryThinkingLevel,
		};
	}

	if (errors.length > 0 || !judge || !synthesizer) {
		return { ok: false, message: errors.join("\n") };
	}

	let brief: ResolvedFusionModel | undefined;
	let briefIsExplicit = false;
	if (settings.brief) {
		const resolvedBrief = resolveModelReference(settings.brief, modelRegistry, "fusion.brief");
		if (typeof resolvedBrief === "string") {
			return { ok: false, message: resolvedBrief };
		}
		brief = resolvedBrief;
		briefIsExplicit = true;
	} else {
		brief = synthesizer;
	}

	return {
		ok: true,
		configuration: {
			participants: resolvedParticipants,
			judge,
			synthesizer,
			brief,
			briefIsExplicit,
		},
	};
}

function resolveModelReference(
	reference: FusionModelReference,
	modelRegistry: ModelRegistry,
	location: string,
): ResolvedFusionModel | string {
	if (!reference.provider?.trim()) {
		return `${location}.provider is required.`;
	}
	if (!reference.model?.trim()) {
		return `${location}.model is required.`;
	}
	const model = modelRegistry.find(reference.provider, reference.model);
	if (!model) {
		return `${location} references unknown model "${reference.provider}/${reference.model}". Use /model or --list-models to inspect available models.`;
	}
	return {
		reference,
		model,
		thinkingLevel: reference.thinkingLevel,
	};
}
