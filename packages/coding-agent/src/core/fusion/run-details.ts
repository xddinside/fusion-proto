import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Api, AssistantMessage, Message, ModelThinkingLevel, Usage } from "@earendil-works/pi-ai";

export const FUSION_RUN_ARTIFACT_CUSTOM_TYPE = "fusion.runArtifact";

export type FusionPipelinePhase = "brief" | "participant" | "judge" | "synthesizer";
export type FusionPipelineCallStatus = "pending" | "running" | "succeeded" | "failed" | "aborted";
export type FusionRunStatus = "running" | "succeeded" | "failed" | "aborted";

export interface FusionModelIdentity {
	api: Api;
	provider: string;
	model: string;
	thinkingLevel?: ModelThinkingLevel;
}

export interface FusionUsageMetrics {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	totalTokens: number;
	cost: number;
}

export interface FusionPipelineCallMetrics extends FusionUsageMetrics {
	status: FusionPipelineCallStatus;
	durationMs?: number;
	toolCallCount: number;
	stopReason?: AssistantMessage["stopReason"];
	errorMessage?: string;
	retryDelayMs?: number;
	rateLimitDelayMs?: number;
}

export interface FusionRunMetrics extends FusionUsageMetrics {
	durationMs?: number;
	phaseDurationsMs: {
		brief?: number;
		participants?: number;
		judge?: number;
		synthesizer?: number;
	};
	toolCallCount: number;
	retryDelayMs?: number;
	rateLimitDelayMs?: number;
}

export interface NormalizedFusionTrace {
	systemPrompt: string;
	inputMessages: Message[];
	transcript: AgentMessage[];
	outputMessage?: AssistantMessage;
}

export interface FusionPipelineCall {
	id: string;
	phase: FusionPipelinePhase;
	label: string;
	order: number;
	participantIndex?: number;
	model: FusionModelIdentity;
	status: FusionPipelineCallStatus;
	startedAt?: string;
	completedAt?: string;
	trace: NormalizedFusionTrace;
	metrics: FusionPipelineCallMetrics;
}

export interface FusionRunArtifact {
	version: 1;
	kind: "Fusion Run Artifact";
	runId: string;
	task: string;
	status: FusionRunStatus;
	startedAt: string;
	completedAt?: string;
	anchorEntryId?: string;
	errorMessage?: string;
	calls: FusionPipelineCall[];
	metrics: FusionRunMetrics;
}

const ZERO_USAGE: FusionUsageMetrics = {
	inputTokens: 0,
	outputTokens: 0,
	cacheReadTokens: 0,
	cacheWriteTokens: 0,
	totalTokens: 0,
	cost: 0,
};

export function createEmptyFusionUsageMetrics(): FusionUsageMetrics {
	return { ...ZERO_USAGE };
}

export function createEmptyFusionRunMetrics(): FusionRunMetrics {
	return {
		...ZERO_USAGE,
		phaseDurationsMs: {},
		toolCallCount: 0,
	};
}

export function usageToFusionMetrics(usage: Usage): FusionUsageMetrics {
	return {
		inputTokens: usage.input,
		outputTokens: usage.output,
		cacheReadTokens: usage.cacheRead,
		cacheWriteTokens: usage.cacheWrite,
		totalTokens: usage.totalTokens,
		cost: usage.cost.total,
	};
}

export function addFusionUsageMetrics(target: FusionUsageMetrics, next: FusionUsageMetrics): void {
	target.inputTokens += next.inputTokens;
	target.outputTokens += next.outputTokens;
	target.cacheReadTokens += next.cacheReadTokens;
	target.cacheWriteTokens += next.cacheWriteTokens;
	target.totalTokens += next.totalTokens;
	target.cost += next.cost;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFusionRunArtifact(value: unknown): value is FusionRunArtifact {
	if (!isRecord(value)) {
		return false;
	}
	return (
		value.version === 1 &&
		value.kind === "Fusion Run Artifact" &&
		typeof value.runId === "string" &&
		typeof value.task === "string" &&
		typeof value.startedAt === "string" &&
		Array.isArray(value.calls)
	);
}
