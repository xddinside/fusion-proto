import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Api, AssistantMessage, Model, ModelThinkingLevel } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "../model-registry.ts";
import type { SettingsManager } from "../settings-manager.ts";
import { callModel, callModelForText, type FusionModelCallContext, runResearchAgent } from "./model-calls.ts";
import {
	type ResolvedFusionConfiguration,
	type ResolvedFusionModel,
	resolveFusionConfiguration,
} from "./model-configuration.ts";
import {
	BRIEF_SYSTEM_PROMPT,
	createFusionContextBriefPrompt,
	createJudgePrompt,
	createParticipantPrompt,
	createSynthesizerPrompt,
	formatConversationExcerpt,
	JUDGE_SYSTEM_PROMPT,
	PARTICIPANT_SYSTEM_PROMPT,
	SYNTHESIZER_SYSTEM_PROMPT,
} from "./prompts.ts";
import type { FusionPipelineCall, FusionRunArtifact } from "./run-details.ts";
import { createFusionTraceCollector, isAbortError } from "./trace-collector.ts";

export {
	formatFusionConfigurationStatus,
	formatFusionOnboarding,
	type ResolvedFusionConfiguration,
	type ResolvedFusionModel,
	resolveFusionConfiguration,
} from "./model-configuration.ts";

export interface FusionParticipantOutput {
	participant: ResolvedFusionModel;
	output: string;
}

export interface FusionRunResult {
	brief: string | undefined;
	participantOutputs: FusionParticipantOutput[];
	judgeAnalysis: string;
	synthesizedMessage: AssistantMessage;
	artifact: FusionRunArtifact;
}

export interface RunResearchFusionOptions {
	task: string;
	conversation: AgentMessage[];
	cwd: string;
	primaryModel: Model<Api>;
	primaryThinkingLevel?: ModelThinkingLevel;
	modelRegistry: ModelRegistry;
	settingsManager: SettingsManager;
	signal?: AbortSignal;
	onStatus?: (message: string) => void;
	onArtifactUpdate?: (artifact: FusionRunArtifact) => void;
}

export class FusionRunExecutionError extends Error {
	readonly artifact: FusionRunArtifact;

	constructor(message: string, artifact: FusionRunArtifact) {
		super(message);
		this.name = "FusionRunExecutionError";
		this.artifact = artifact;
	}
}

export async function runResearchFusion(options: RunResearchFusionOptions): Promise<FusionRunResult> {
	const settings = options.settingsManager.getFusionSettings();
	const resolved = resolveFusionConfiguration(
		settings,
		options.modelRegistry,
		options.primaryModel,
		options.primaryThinkingLevel,
	);
	if (!resolved.ok) {
		throw new Error(resolved.message);
	}

	const configuration = resolved.configuration;
	const collector = createFusionTraceCollector(options, configuration);
	const modelCallContext: FusionModelCallContext = {
		cwd: options.cwd,
		modelRegistry: options.modelRegistry,
		settingsManager: options.settingsManager,
		signal: options.signal,
	};
	try {
		const conversationExcerpt = formatConversationExcerpt(options.conversation);
		let brief: string | undefined;
		if (conversationExcerpt) {
			options.onStatus?.("Fusion: creating context brief...");
			const briefCall = collector.addCall("brief", "Fusion Context Brief", configuration.brief);
			brief = await createFusionContextBrief(
				options.task,
				modelCallContext,
				configuration.brief,
				conversationExcerpt,
				briefCall,
			);
			collector.setPhaseDuration("brief", briefCall.metrics.durationMs ?? 0);
		}

		options.onStatus?.(`Fusion: running ${configuration.participants.length} participants...`);
		const participantCalls = configuration.participants.map((participant, index) =>
			collector.addCall("participant", `Participant ${index + 1}`, participant, index),
		);
		const participantPhaseStart = Date.now();
		const participantSettled = await Promise.allSettled(
			configuration.participants.map(async (participant, index) => {
				const call = participantCalls[index];
				if (!call) {
					throw new Error(`Missing Fusion Pipeline Call for participant ${index + 1}.`);
				}
				return {
					participant,
					output: await runParticipant(options.task, modelCallContext, participant, brief, call),
				};
			}),
		);
		collector.setPhaseDuration("participants", Date.now() - participantPhaseStart);
		const rejectedParticipant = participantSettled.find(
			(result): result is PromiseRejectedResult => result.status === "rejected",
		);
		if (rejectedParticipant) {
			throw rejectedParticipant.reason;
		}
		const participantResults = participantSettled.map((result) => {
			if (result.status === "fulfilled") {
				return result.value;
			}
			throw result.reason;
		});

		options.onStatus?.("Fusion: judging participant outputs...");
		const judgeCall = collector.addCall("judge", "Judge Analysis", configuration.judge);
		const judgeAnalysis = await runJudge(
			options.task,
			modelCallContext,
			configuration.judge,
			brief,
			participantResults,
			judgeCall,
		);
		collector.setPhaseDuration("judge", judgeCall.metrics.durationMs ?? 0);

		options.onStatus?.("Fusion: synthesizing final answer...");
		const synthesizerCall = collector.addCall("synthesizer", "Synthesis", configuration.synthesizer);
		const synthesizedMessage = await runSynthesizer(
			options.task,
			modelCallContext,
			configuration,
			brief,
			participantResults,
			judgeAnalysis,
			synthesizerCall,
		);
		collector.setPhaseDuration("synthesizer", synthesizerCall.metrics.durationMs ?? 0);

		collector.finalize("succeeded");
		return {
			brief,
			participantOutputs: participantResults,
			judgeAnalysis,
			synthesizedMessage,
			artifact: collector.artifact,
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		collector.finalize(isAbortError(error) ? "aborted" : "failed", message);
		throw new FusionRunExecutionError(message, collector.artifact);
	}
}

async function createFusionContextBrief(
	task: string,
	context: FusionModelCallContext,
	synthesizer: ResolvedFusionModel,
	conversation: string,
	call: FusionPipelineCall,
): Promise<string> {
	return callModelForText({
		...context,
		model: synthesizer,
		systemPrompt: BRIEF_SYSTEM_PROMPT,
		prompt: createFusionContextBriefPrompt(task, conversation),
		call,
	});
}

async function runParticipant(
	task: string,
	context: FusionModelCallContext,
	participant: ResolvedFusionModel,
	brief: string | undefined,
	call: FusionPipelineCall,
): Promise<string> {
	return runResearchAgent(
		context,
		"participant",
		participant,
		PARTICIPANT_SYSTEM_PROMPT,
		createParticipantPrompt(task, brief),
		call,
	);
}

async function runJudge(
	task: string,
	context: FusionModelCallContext,
	judge: ResolvedFusionModel,
	brief: string | undefined,
	participantOutputs: FusionParticipantOutput[],
	call: FusionPipelineCall,
): Promise<string> {
	return runResearchAgent(
		context,
		"judge",
		judge,
		JUDGE_SYSTEM_PROMPT,
		createJudgePrompt(task, brief, participantOutputs),
		call,
	);
}

async function runSynthesizer(
	task: string,
	context: FusionModelCallContext,
	configuration: ResolvedFusionConfiguration,
	brief: string | undefined,
	participantOutputs: FusionParticipantOutput[],
	judgeAnalysis: string,
	call: FusionPipelineCall,
): Promise<AssistantMessage> {
	return callModel({
		...context,
		model: configuration.synthesizer,
		systemPrompt: SYNTHESIZER_SYSTEM_PROMPT,
		prompt: createSynthesizerPrompt(task, brief, participantOutputs, judgeAnalysis),
		call,
	});
}
