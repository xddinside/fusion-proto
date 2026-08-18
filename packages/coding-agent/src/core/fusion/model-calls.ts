import { Agent, type AgentMessage, type ThinkingLevel as AgentThinkingLevel } from "@earendil-works/pi-agent-core";
import {
	type AssistantMessage,
	type Context,
	completeSimple,
	getEnvApiKey,
	type Message,
	type SimpleStreamOptions,
	streamSimple,
	type TextContent,
	type ThinkingLevel,
} from "@earendil-works/pi-ai";
import { formatNoApiKeyFoundMessage } from "../auth-guidance.ts";
import type { ModelRegistry } from "../model-registry.ts";
import type { SettingsManager } from "../settings-manager.ts";
import type { ResolvedFusionModel } from "./model-configuration.ts";
import type { FusionPipelineCall } from "./run-details.ts";
import { createResearchFusionTools, type ResearchFusionToolRole } from "./tool-policy.ts";
import { failPipelineCall, finishPipelineCall, startPipelineCall } from "./trace-collector.ts";

export interface FusionModelCallContext {
	cwd: string;
	modelRegistry: ModelRegistry;
	settingsManager: SettingsManager;
	signal?: AbortSignal;
}

interface ModelCallOptions extends FusionModelCallContext {
	model: ResolvedFusionModel;
	systemPrompt: string;
	prompt: string;
	call: FusionPipelineCall;
}

export async function runResearchAgent(
	context: FusionModelCallContext,
	role: ResearchFusionToolRole,
	model: ResolvedFusionModel,
	systemPrompt: string,
	prompt: string,
	call: FusionPipelineCall,
): Promise<string> {
	const userMessage = createUserMessage(prompt);
	startPipelineCall(call, systemPrompt, [userMessage]);
	try {
		const auth = await getModelAuth(model, context.modelRegistry);
		const providerRetrySettings = context.settingsManager.getProviderRetrySettings();
		const agent = new Agent({
			initialState: {
				systemPrompt,
				model: model.model,
				thinkingLevel: getAgentThinkingLevel(model),
				tools: createResearchFusionTools({
					cwd: context.cwd,
					settingsManager: context.settingsManager,
					role,
				}),
			},
			transport: context.settingsManager.getTransport(),
			maxRetryDelayMs: providerRetrySettings.maxRetryDelayMs,
			streamFn: (streamModel, streamContext, streamOptions) =>
				streamSimple(streamModel, streamContext, {
					...streamOptions,
					apiKey: auth.apiKey,
					headers: mergeHeaders(auth.headers, streamOptions?.headers),
					timeoutMs: streamOptions?.timeoutMs ?? providerRetrySettings.timeoutMs,
					maxRetries: streamOptions?.maxRetries ?? providerRetrySettings.maxRetries,
					maxRetryDelayMs: streamOptions?.maxRetryDelayMs ?? providerRetrySettings.maxRetryDelayMs,
					transport: streamOptions?.transport ?? context.settingsManager.getTransport(),
				}),
		});

		if (context.signal?.aborted) {
			throw new Error(`Fusion model "${formatModel(model)}" was aborted.`);
		}

		const abortAgent = () => {
			agent.abort();
		};
		context.signal?.addEventListener("abort", abortAgent, { once: true });
		try {
			await agent.prompt(userMessage);
		} finally {
			context.signal?.removeEventListener("abort", abortAgent);
		}

		const response = getFinalAssistantMessage(agent.state.messages, model);
		finishPipelineCall(call, agent.state.messages, response);
		if (response.stopReason === "aborted") {
			throw new Error(`Fusion model "${formatModel(model)}" was aborted.`);
		}
		if (response.stopReason === "error") {
			throw new Error(response.errorMessage || `Fusion model "${formatModel(model)}" failed.`);
		}
		return extractAssistantText(response);
	} catch (error) {
		if (call.status !== "failed" && call.status !== "aborted") {
			failPipelineCall(call, error);
		}
		throw error;
	}
}

export async function callModelForText(options: ModelCallOptions): Promise<string> {
	const response = await callModel(options);
	return extractAssistantText(response);
}

export async function callModel(options: ModelCallOptions): Promise<AssistantMessage> {
	const userMessage = createUserMessage(options.prompt);
	startPipelineCall(options.call, options.systemPrompt, [userMessage]);
	const context: Context = {
		systemPrompt: options.systemPrompt,
		messages: [userMessage],
	};
	try {
		const auth = await getModelAuth(options.model, options.modelRegistry);
		const requestOptions = createRequestOptions(options, auth);
		const response = await completeSimple(options.model.model, context, requestOptions);
		finishPipelineCall(options.call, [userMessage, response], response);
		if (response.stopReason === "aborted") {
			throw new Error(`Fusion model "${formatModel(options.model)}" was aborted.`);
		}
		if (response.stopReason === "error") {
			throw new Error(response.errorMessage || `Fusion model "${formatModel(options.model)}" failed.`);
		}
		return response;
	} catch (error) {
		if (options.call.status !== "failed" && options.call.status !== "aborted") {
			failPipelineCall(options.call, error);
		}
		throw error;
	}
}

async function getModelAuth(
	model: ResolvedFusionModel,
	modelRegistry: ModelRegistry,
): Promise<{ apiKey?: string; headers?: Record<string, string> }> {
	const result = await modelRegistry.getApiKeyAndHeaders(model.model);
	if (!result.ok) {
		if (result.error.startsWith("No API key found")) {
			throw new Error(formatNoApiKeyFoundMessage(model.model.provider));
		}
		throw new Error(result.error);
	}

	const envApiKey = getEnvApiKey(model.model.provider);
	if (!result.apiKey && !envApiKey) {
		if (modelRegistry.isUsingOAuth(model.model)) {
			throw new Error(
				`Authentication failed for "${model.model.provider}". Credentials may have expired or network is unavailable. Run '/login ${model.model.provider}' to re-authenticate.`,
			);
		}
		throw new Error(formatNoApiKeyFoundMessage(model.model.provider));
	}
	return { apiKey: result.apiKey ?? envApiKey, headers: result.headers };
}

function createRequestOptions(
	options: ModelCallOptions,
	auth: { apiKey?: string; headers?: Record<string, string> },
): SimpleStreamOptions {
	const providerRetrySettings = options.settingsManager.getProviderRetrySettings();
	const requestOptions: SimpleStreamOptions = {
		signal: options.signal,
		apiKey: auth.apiKey,
		headers: auth.headers,
		transport: options.settingsManager.getTransport(),
		timeoutMs: providerRetrySettings.timeoutMs,
		maxRetries: providerRetrySettings.maxRetries,
		maxRetryDelayMs: providerRetrySettings.maxRetryDelayMs,
	};
	if (options.model.model.reasoning && options.model.thinkingLevel && options.model.thinkingLevel !== "off") {
		requestOptions.reasoning = options.model.thinkingLevel as ThinkingLevel;
	}
	return requestOptions;
}

function getAgentThinkingLevel(model: ResolvedFusionModel): AgentThinkingLevel {
	if (!model.model.reasoning || !model.thinkingLevel || model.thinkingLevel === "off") {
		return "off";
	}
	return model.thinkingLevel as AgentThinkingLevel;
}

function getFinalAssistantMessage(messages: AgentMessage[], participant: ResolvedFusionModel): AssistantMessage {
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index];
		if (isMessage(message) && message.role === "assistant") {
			return message;
		}
	}
	throw new Error(`Fusion model "${formatModel(participant)}" returned no assistant message.`);
}

function mergeHeaders(
	first: Record<string, string> | undefined,
	second: Record<string, string> | undefined,
): Record<string, string> | undefined {
	const headers = { ...first, ...second };
	return Object.keys(headers).length > 0 ? headers : undefined;
}

function createUserMessage(text: string): Message {
	return {
		role: "user",
		content: [{ type: "text", text }],
		timestamp: Date.now(),
	};
}

function extractAssistantText(message: AssistantMessage): string {
	const text = extractAssistantTextMaybe(message);
	if (!text) {
		throw new Error(`Fusion model "${message.provider}/${message.model}" returned no text output.`);
	}
	return text;
}

function extractAssistantTextMaybe(message: AssistantMessage): string {
	return message.content
		.filter((content): content is TextContent => content.type === "text")
		.map((content) => content.text)
		.join("\n")
		.trim();
}

function isMessage(message: AgentMessage): message is Message {
	return (
		typeof message === "object" &&
		message !== null &&
		"role" in message &&
		(message.role === "user" || message.role === "assistant" || message.role === "toolResult")
	);
}

function formatModel(model: ResolvedFusionModel): string {
	return `${model.model.provider}/${model.model.id}`;
}
