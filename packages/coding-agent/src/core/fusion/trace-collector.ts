import { randomUUID } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Message } from "@earendil-works/pi-ai";
import type { ResolvedFusionConfiguration, ResolvedFusionModel } from "./model-configuration.ts";
import {
	addFusionUsageMetrics,
	createEmptyFusionRunMetrics,
	createEmptyFusionUsageMetrics,
	type FusionModelIdentity,
	type FusionPipelineCall,
	type FusionPipelineCallStatus,
	type FusionPipelinePhase,
	type FusionRunArtifact,
	type FusionRunStatus,
	type FusionUsageMetrics,
	usageToFusionMetrics,
} from "./run-details.ts";

export interface FusionTraceCollectorOptions {
	task: string;
	onArtifactUpdate?: (artifact: FusionRunArtifact) => void;
}

export interface FusionTraceCollector {
	artifact: FusionRunArtifact;
	addCall(
		phase: FusionPipelinePhase,
		label: string,
		model: ResolvedFusionModel,
		participantIndex?: number,
	): FusionPipelineCall;
	setPhaseDuration(phase: keyof FusionRunArtifact["metrics"]["phaseDurationsMs"], durationMs: number): void;
	finalize(status: FusionRunStatus, errorMessage?: string): void;
	emit(): void;
}

const fusionCallUpdateListeners = new WeakMap<FusionPipelineCall, () => void>();

export function createFusionTraceCollector(
	options: FusionTraceCollectorOptions,
	configuration: ResolvedFusionConfiguration,
): FusionTraceCollector {
	const runStartedAtMs = Date.now();
	const artifact: FusionRunArtifact = {
		version: 1,
		kind: "Fusion Run Artifact",
		runId: randomUUID(),
		task: options.task,
		status: "running",
		startedAt: new Date(runStartedAtMs).toISOString(),
		calls: [],
		metrics: createEmptyFusionRunMetrics(),
	};

	const emit = () => {
		recomputeRunMetrics(artifact);
		options.onArtifactUpdate?.(structuredClone(artifact));
	};

	const collector: FusionTraceCollector = {
		artifact,
		addCall(phase, label, model, participantIndex) {
			const call: FusionPipelineCall = {
				id: randomUUID(),
				phase,
				label,
				order: artifact.calls.length,
				participantIndex,
				model: toFusionModelIdentity(model),
				status: "pending",
				trace: {
					systemPrompt: "",
					inputMessages: [],
					transcript: [],
				},
				metrics: {
					...createEmptyFusionUsageMetrics(),
					status: "pending",
					toolCallCount: 0,
				},
			};
			artifact.calls.push(call);
			fusionCallUpdateListeners.set(call, emit);
			emit();
			return call;
		},
		setPhaseDuration(phase, durationMs) {
			artifact.metrics.phaseDurationsMs[phase] = durationMs;
			emit();
		},
		finalize(status, errorMessage) {
			artifact.status = status;
			artifact.completedAt = new Date().toISOString();
			artifact.metrics.durationMs = Math.max(0, new Date(artifact.completedAt).getTime() - runStartedAtMs);
			if (errorMessage) {
				artifact.errorMessage = errorMessage;
			}
			recomputeRunMetrics(artifact);
			options.onArtifactUpdate?.(structuredClone(artifact));
		},
		emit,
	};

	if (configuration.participants.length > 0) {
		artifact.metrics.phaseDurationsMs.participants = 0;
	}
	emit();
	return collector;
}

export function startPipelineCall(call: FusionPipelineCall, systemPrompt: string, inputMessages: Message[]): void {
	const timestamp = new Date().toISOString();
	call.status = "running";
	call.startedAt = timestamp;
	call.trace.systemPrompt = systemPrompt;
	call.trace.inputMessages = cloneMessages(inputMessages);
	call.trace.transcript = cloneAgentMessages(inputMessages);
	call.metrics.status = "running";
	emitFusionCallUpdate(call);
}

export function finishPipelineCall(
	call: FusionPipelineCall,
	transcript: AgentMessage[],
	outputMessage: AssistantMessage,
): void {
	const completedAt = new Date().toISOString();
	call.completedAt = completedAt;
	call.status = statusFromAssistantMessage(outputMessage);
	call.trace.transcript = cloneAgentMessages(transcript);
	call.trace.outputMessage = structuredClone(outputMessage);
	call.metrics = {
		...sumUsageFromTranscript(transcript),
		status: call.status,
		durationMs: getDurationMs(call.startedAt, completedAt),
		toolCallCount: countToolCalls(transcript),
		stopReason: outputMessage.stopReason,
		errorMessage: outputMessage.errorMessage,
	};
	emitFusionCallUpdate(call);
}

export function failPipelineCall(call: FusionPipelineCall, error: unknown, transcript?: AgentMessage[]): void {
	const completedAt = new Date().toISOString();
	call.completedAt = completedAt;
	call.status = isAbortError(error) ? "aborted" : "failed";
	if (transcript) {
		call.trace.transcript = cloneAgentMessages(transcript);
	}
	call.metrics = {
		...sumUsageFromTranscript(call.trace.transcript),
		status: call.status,
		durationMs: getDurationMs(call.startedAt, completedAt),
		toolCallCount: countToolCalls(call.trace.transcript),
		errorMessage: error instanceof Error ? error.message : String(error),
	};
	emitFusionCallUpdate(call);
}

export function isAbortError(error: unknown): boolean {
	return error instanceof Error && (error.name === "AbortError" || /aborted|abort/i.test(error.message));
}

function emitFusionCallUpdate(call: FusionPipelineCall): void {
	fusionCallUpdateListeners.get(call)?.();
}

function toFusionModelIdentity(model: ResolvedFusionModel): FusionModelIdentity {
	return {
		api: model.model.api,
		provider: model.model.provider,
		model: model.model.id,
		thinkingLevel: model.thinkingLevel,
	};
}

function recomputeRunMetrics(artifact: FusionRunArtifact): void {
	const next = createEmptyFusionRunMetrics();
	next.phaseDurationsMs = { ...artifact.metrics.phaseDurationsMs };
	next.durationMs = artifact.metrics.durationMs;
	for (const call of artifact.calls) {
		addFusionUsageMetrics(next, call.metrics);
		next.toolCallCount += call.metrics.toolCallCount;
		if (call.metrics.retryDelayMs !== undefined) {
			next.retryDelayMs = (next.retryDelayMs ?? 0) + call.metrics.retryDelayMs;
		}
		if (call.metrics.rateLimitDelayMs !== undefined) {
			next.rateLimitDelayMs = (next.rateLimitDelayMs ?? 0) + call.metrics.rateLimitDelayMs;
		}
	}
	artifact.metrics = next;
}

function sumUsageFromTranscript(messages: AgentMessage[]): FusionUsageMetrics {
	const total = createEmptyFusionUsageMetrics();
	for (const message of messages) {
		if (isMessage(message) && message.role === "assistant") {
			addFusionUsageMetrics(total, usageToFusionMetrics(message.usage));
		}
	}
	return total;
}

function countToolCalls(messages: AgentMessage[]): number {
	let count = 0;
	for (const message of messages) {
		if (isMessage(message) && message.role === "assistant") {
			count += message.content.filter((content) => content.type === "toolCall").length;
		}
	}
	return count;
}

function statusFromAssistantMessage(message: AssistantMessage): FusionPipelineCallStatus {
	if (message.stopReason === "aborted") {
		return "aborted";
	}
	if (message.stopReason === "error") {
		return "failed";
	}
	return "succeeded";
}

function getDurationMs(startedAt: string | undefined, completedAt: string): number | undefined {
	if (!startedAt) {
		return undefined;
	}
	return Math.max(0, new Date(completedAt).getTime() - new Date(startedAt).getTime());
}

function cloneMessages(messages: Message[]): Message[] {
	return structuredClone(messages);
}

function cloneAgentMessages(messages: AgentMessage[]): AgentMessage[] {
	return structuredClone(messages);
}

function isMessage(message: AgentMessage): message is Message {
	return (
		typeof message === "object" &&
		message !== null &&
		"role" in message &&
		(message.role === "user" || message.role === "assistant" || message.role === "toolResult")
	);
}
