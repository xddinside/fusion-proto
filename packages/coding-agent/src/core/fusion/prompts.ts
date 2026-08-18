import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ImageContent, Message, TextContent } from "@earendil-works/pi-ai";
import type { ResolvedFusionModel } from "./model-configuration.ts";
import { formatResearchFusionToolGuidance } from "./tool-policy.ts";

export const BRIEF_MAX_MESSAGES = 24;

export const BRIEF_SYSTEM_PROMPT = `You create Fusion Context Briefs for Research Fusion Mode.
Capture only conversation-derived alignment that another model cannot reliably rediscover from the local environment: user decisions, rationale, preferences, assumptions, constraints, and unresolved tensions.
Do not summarize the repository or rewrite obvious facts from the task.
Use concise markdown. Omit empty sections.`;

export const PARTICIPANT_SYSTEM_PROMPT = [
	"You are a participant model in Research Fusion Mode.",
	"You receive the same Shared Starting Context as the other participants.",
	"Give your best independent answer to the Fusion Task. Surface important uncertainties, objections, or trade-offs.",
	formatResearchFusionToolGuidance("participant"),
	"Do not claim to have changed files. You cannot write files, edit files, or run shell commands.",
].join("\n");

export const JUDGE_SYSTEM_PROMPT = [
	"You are the Judge Model in Research Fusion Mode.",
	"Evaluate participant outputs. Extract agreement, contradictions, blind spots, and uniquely useful contributions.",
	formatResearchFusionToolGuidance("judge"),
	"For HTML articles, documentation, or blog pages, prefer fetching the Jina Reader URL by prepending https://r.jina.ai/ to the target URL so the fetched content is readable Markdown. Fall back to direct URL fetch if Jina is rate-limited, returns poor or missing extraction, or if raw HTML, API output, or exact response fidelity matters.",
	"Do not pick a winner. Produce concise analysis for a synthesizer, not a final user answer.",
].join("\n");

export const SYNTHESIZER_SYSTEM_PROMPT = `You are the Synthesizer Model in Research Fusion Mode.
Use the Judge Model analysis and participant outputs to produce one clean user-facing answer.
Do not mention scratchpads, hidden deliberation, or internal run mechanics unless the user explicitly asks.`;

export interface FusionParticipantOutputForPrompt {
	participant: ResolvedFusionModel;
	output: string;
}

export function createFusionContextBriefPrompt(task: string, conversation: string): string {
	return [
		"<conversation>",
		conversation,
		"</conversation>",
		"",
		"<fusion_task>",
		task,
		"</fusion_task>",
		"",
		"Create the Fusion Context Brief for this task.",
	].join("\n");
}

export function createParticipantPrompt(task: string, brief: string | undefined): string {
	return [
		"# Shared Starting Context",
		"",
		...(brief ? ["## Fusion Context Brief", brief, ""] : []),
		"## Fusion Task",
		task,
		"",
		"Return your final participant output.",
	].join("\n");
}

export function createJudgePrompt(
	task: string,
	brief: string | undefined,
	participantOutputs: FusionParticipantOutputForPrompt[],
): string {
	return [
		...(brief ? ["# Fusion Context Brief", brief, ""] : []),
		"# Fusion Task",
		task,
		"",
		"# Participant Outputs",
		formatParticipantOutputs(participantOutputs),
		"",
		"Analyze the participant outputs for the synthesizer.",
	].join("\n");
}

export function createSynthesizerPrompt(
	task: string,
	brief: string | undefined,
	participantOutputs: FusionParticipantOutputForPrompt[],
	judgeAnalysis: string,
): string {
	return [
		...(brief ? ["# Fusion Context Brief", brief, ""] : []),
		"# Fusion Task",
		task,
		"",
		"# Judge Analysis",
		judgeAnalysis,
		"",
		"# Participant Outputs",
		formatParticipantOutputs(participantOutputs),
		"",
		"Write the final synthesized response for the user.",
	].join("\n");
}

export function formatConversationExcerpt(messages: AgentMessage[]): string {
	const formatted = messages
		.map(formatConversationMessage)
		.filter((message): message is string => message !== undefined)
		.slice(-BRIEF_MAX_MESSAGES);
	return formatted.join("\n\n");
}

function formatParticipantOutputs(participantOutputs: FusionParticipantOutputForPrompt[]): string {
	return participantOutputs
		.map((participantOutput, index) =>
			[
				`## Participant ${index + 1}: ${formatModel(participantOutput.participant)}`,
				"",
				participantOutput.output,
			].join("\n"),
		)
		.join("\n\n");
}

function formatConversationMessage(message: AgentMessage): string | undefined {
	if (!isMessage(message)) {
		return undefined;
	}
	if (message.role === "toolResult") {
		return undefined;
	}
	const label =
		message.role === "user"
			? "User"
			: message.role === "assistant"
				? `Assistant (${message.provider}/${message.model})`
				: "Message";
	const text = extractMessageText(message);
	if (!text) {
		return undefined;
	}
	return `## ${label}\n${text}`;
}

function isMessage(message: AgentMessage): message is Message {
	return (
		typeof message === "object" &&
		message !== null &&
		"role" in message &&
		(message.role === "user" || message.role === "assistant" || message.role === "toolResult")
	);
}

function extractMessageText(message: Message): string {
	if (message.role === "user") {
		return extractInputText(message.content);
	}
	if (message.role === "assistant") {
		return extractAssistantTextMaybe(message);
	}
	return extractInputText(message.content);
}

function extractInputText(content: string | (TextContent | ImageContent)[]): string {
	if (typeof content === "string") {
		return content.trim();
	}
	return content
		.map((part) => (part.type === "text" ? part.text : `[${part.type}]`))
		.join("\n")
		.trim();
}

function extractAssistantTextMaybe(message: Message): string {
	if (message.role !== "assistant") {
		return "";
	}
	return message.content
		.filter((content): content is TextContent => content.type === "text")
		.map((content) => content.text)
		.join("\n")
		.trim();
}

function formatModel(model: ResolvedFusionModel): string {
	return `${model.model.provider}/${model.model.id}`;
}
