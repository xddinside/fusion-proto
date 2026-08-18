import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Message, TextContent, ToolResultMessage } from "@earendil-works/pi-ai";
import {
	Container,
	type Focusable,
	getKeybindings,
	Markdown,
	type MarkdownTheme,
	Spacer,
	Text,
	type TUI,
	truncateToWidth,
} from "@earendil-works/pi-tui";
import type { ToolDefinition } from "../../../core/extensions/types.ts";
import type { FusionPipelineCall, FusionRunArtifact, FusionUsageMetrics } from "../../../core/fusion/run-details.ts";
import { theme } from "../theme/theme.ts";
import { AssistantMessageComponent } from "./assistant-message.ts";
import { DynamicBorder } from "./dynamic-border.ts";
import { keyText } from "./keybinding-hints.ts";
import { ToolExecutionComponent } from "./tool-execution.ts";
import { UserMessageComponent } from "./user-message.ts";

export interface FusionRunDetailsOptions {
	artifacts: FusionRunArtifact[];
	selectedRunId?: string;
	tui: TUI;
	cwd: string;
	markdownTheme: MarkdownTheme;
	hideThinkingBlock: boolean;
	hiddenThinkingLabel: string;
	showImages: boolean;
	imageWidthCells: number;
	getToolDefinition: (toolName: string) => ToolDefinition | undefined;
	requestRender: () => void;
	onClose: () => void;
	onFooterUpdate?: (lines: string[]) => void;
}

export class FusionRunDetailsComponent extends Container implements Focusable {
	private artifacts: FusionRunArtifact[];
	private selectedRunIndex = 0;
	private selectedCallIndex = 0;
	private readonly tui: TUI;
	private readonly cwd: string;
	private readonly markdownTheme: MarkdownTheme;
	private readonly hideThinkingBlock: boolean;
	private readonly hiddenThinkingLabel: string;
	private readonly showImages: boolean;
	private readonly imageWidthCells: number;
	private readonly getToolDefinition: (toolName: string) => ToolDefinition | undefined;
	private readonly requestRender: () => void;
	private readonly onClose: () => void;
	private readonly onFooterUpdate: ((lines: string[]) => void) | undefined;
	private _focused = false;

	get focused(): boolean {
		return this._focused;
	}

	set focused(value: boolean) {
		this._focused = value;
	}

	constructor(options: FusionRunDetailsOptions) {
		super();
		this.artifacts = options.artifacts;
		this.tui = options.tui;
		this.cwd = options.cwd;
		this.markdownTheme = options.markdownTheme;
		this.hideThinkingBlock = options.hideThinkingBlock;
		this.hiddenThinkingLabel = options.hiddenThinkingLabel;
		this.showImages = options.showImages;
		this.imageWidthCells = options.imageWidthCells;
		this.getToolDefinition = options.getToolDefinition;
		this.requestRender = options.requestRender;
		this.onClose = options.onClose;
		this.onFooterUpdate = options.onFooterUpdate;
		this.selectRun(options.selectedRunId);
		this.rebuildAndUpdateFooter();
	}

	setArtifacts(artifacts: FusionRunArtifact[], selectedRunId?: string): void {
		const previousRunId = selectedRunId ?? this.currentArtifact()?.runId;
		const previousCallId = this.currentCall()?.id;
		this.artifacts = artifacts;
		this.selectRun(previousRunId);
		const callIndex = this.currentArtifact()?.calls.findIndex((call) => call.id === previousCallId) ?? -1;
		this.selectedCallIndex = callIndex >= 0 ? callIndex : Math.min(this.selectedCallIndex, this.maxCallIndex());
		this.rebuildAndUpdateFooter();
		this.requestRender();
	}

	handleInput(data: string): void {
		const keybindings = getKeybindings();
		if (keybindings.matches(data, "tui.select.cancel") || keybindings.matches(data, "app.fusion.details")) {
			this.onClose();
			return;
		}
		if (keybindings.matches(data, "tui.select.up")) {
			this.moveRun(-1);
			return;
		}
		if (keybindings.matches(data, "tui.select.down")) {
			this.moveRun(1);
			return;
		}
		if (keybindings.matches(data, "tui.editor.cursorLeft")) {
			this.moveCall(-1);
			return;
		}
		if (keybindings.matches(data, "tui.editor.cursorRight")) {
			this.moveCall(1);
		}
	}

	private selectRun(runId: string | undefined): void {
		if (this.artifacts.length === 0) {
			this.selectedRunIndex = 0;
			this.selectedCallIndex = 0;
			return;
		}
		const index = runId ? this.artifacts.findIndex((artifact) => artifact.runId === runId) : -1;
		this.selectedRunIndex = index >= 0 ? index : this.artifacts.length - 1;
		this.selectedCallIndex = Math.min(this.selectedCallIndex, this.maxCallIndex());
	}

	private moveRun(delta: number): void {
		if (this.artifacts.length === 0) return;
		this.selectedRunIndex = clamp(this.selectedRunIndex + delta, 0, this.artifacts.length - 1);
		this.selectedCallIndex = Math.min(this.selectedCallIndex, this.maxCallIndex());
		this.rebuildAndUpdateFooter();
		this.requestRender();
	}

	private moveCall(delta: number): void {
		const artifact = this.currentArtifact();
		if (!artifact || artifact.calls.length === 0) return;
		this.selectedCallIndex = clamp(this.selectedCallIndex + delta, 0, artifact.calls.length - 1);
		this.rebuildAndUpdateFooter();
		this.requestRender();
	}

	private maxCallIndex(): number {
		return Math.max(0, (this.currentArtifact()?.calls.length ?? 1) - 1);
	}

	private currentArtifact(): FusionRunArtifact | undefined {
		return this.artifacts[this.selectedRunIndex];
	}

	private currentCall(): FusionPipelineCall | undefined {
		return this.currentArtifact()?.calls[this.selectedCallIndex];
	}

	private rebuildAndUpdateFooter(): void {
		this.rebuild();
		this.onFooterUpdate?.(this.formatFooterLines());
	}

	private rebuild(): void {
		this.clear();
		this.addChild(new DynamicBorder((text) => theme.fg("accent", text)));
		this.addChild(new Text(theme.bold(theme.fg("accent", "Fusion Run Details")), 1, 0));
		this.addChild(new DynamicBorder((text) => theme.fg("accent", text)));

		const artifact = this.currentArtifact();
		if (!artifact) {
			this.addChild(new Spacer(1));
			this.addChild(new Text(theme.fg("muted", "No Fusion Run Artifacts in this session."), 1, 0));
			this.addChild(new DynamicBorder((text) => theme.fg("accent", text)));
			return;
		}

		this.addChild(new Spacer(1));
		this.addChild(new Text(this.formatCallStrip(artifact), 1, 0));

		const call = this.currentCall();
		if (!call) {
			this.addChild(new Spacer(1));
			this.addChild(new Text(theme.fg("muted", "No Fusion Pipeline Calls captured yet."), 1, 0));
			this.addChild(new DynamicBorder((text) => theme.fg("accent", text)));
			return;
		}

		this.addChild(new Spacer(1));
		this.addChild(new Text(theme.bold(`${this.selectedCallIndex + 1}/${artifact.calls.length} ${call.label}`), 1, 0));
		this.addChild(new Spacer(1));
		this.addSystemPrompt(call);
		this.addTranscript(call);
		this.addChild(new DynamicBorder((text) => theme.fg("accent", text)));
	}

	private formatCallStrip(artifact: FusionRunArtifact): string {
		const parts = artifact.calls.map((call, index) => {
			const marker = index === this.selectedCallIndex ? ">" : " ";
			const status = call.status === "succeeded" ? "ok" : call.status;
			return `${marker}${index + 1}:${call.phase}:${status}`;
		});
		return theme.fg("muted", parts.join("  "));
	}

	private formatFooterLines(): string[] {
		const artifact = this.currentArtifact();
		if (!artifact) {
			return [`${keyText("app.fusion.details")}/${keyText("tui.select.cancel")} chat`];
		}
		const call = this.currentCall();
		const runError = artifact.errorMessage ? ` · error: ${artifact.errorMessage}` : "";
		const runLine = [
			`total ${formatDuration(artifact.metrics.durationMs)}`,
			formatUsage(artifact.metrics),
			`${artifact.metrics.toolCallCount} tools${runError}`,
		].join(" · ");
		const hintLine = [
			`${keyText("tui.editor.cursorLeft")}/${keyText("tui.editor.cursorRight")} calls`,
			`${keyText("tui.select.up")}/${keyText("tui.select.down")} runs`,
			`${keyText("app.fusion.details")}/${keyText("tui.select.cancel")} chat`,
		].join(" · ");
		if (!call) {
			return [runLine, hintLine];
		}
		const model = `${call.model.provider}/${call.model.model}`;
		const callError = call.metrics.errorMessage ? ` · error: ${call.metrics.errorMessage}` : "";
		const callLine = [
			`call ${this.selectedCallIndex + 1}/${artifact.calls.length}`,
			call.phase,
			formatStatus(call.status),
			model,
			formatDuration(call.metrics.durationMs),
			formatUsage(call.metrics),
			`${call.metrics.toolCallCount} tools${callError}`,
		].join(" · ");
		return [callLine, runLine, hintLine];
	}

	private addSystemPrompt(call: FusionPipelineCall): void {
		if (!call.trace.systemPrompt.trim()) {
			return;
		}
		this.addChild(new Markdown("**System Prompt**", 1, 0, this.markdownTheme));
		this.addChild(new Markdown(call.trace.systemPrompt.trim(), 1, 0, this.markdownTheme));
		this.addChild(new Spacer(1));
	}

	private addTranscript(call: FusionPipelineCall): void {
		const renderedPendingTools = new Map<string, ToolExecutionComponent>();
		for (const message of call.trace.transcript) {
			if (isUserMessage(message)) {
				this.addChild(new UserMessageComponent(getUserMessageText(message), this.markdownTheme));
			} else if (isAssistantMessage(message)) {
				this.addChild(
					new AssistantMessageComponent(
						message,
						this.hideThinkingBlock,
						this.markdownTheme,
						this.hiddenThinkingLabel,
					),
				);
				for (const content of message.content) {
					if (content.type !== "toolCall") continue;
					const component = new ToolExecutionComponent(
						content.name,
						content.id,
						content.arguments,
						{
							showImages: this.showImages,
							imageWidthCells: this.imageWidthCells,
						},
						this.getToolDefinition(content.name),
						this.tui,
						this.cwd,
					);
					component.setExpanded(true);
					this.addChild(component);
					renderedPendingTools.set(content.id, component);
				}
			} else if (isToolResultMessage(message)) {
				const component = renderedPendingTools.get(message.toolCallId);
				if (component) {
					component.updateResult(message);
					renderedPendingTools.delete(message.toolCallId);
				}
			}
		}
	}

	override render(width: number): string[] {
		return super.render(Math.max(20, width)).map((line) => truncateToWidth(line, width));
	}
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function formatDuration(durationMs: number | undefined): string {
	if (durationMs === undefined) {
		return "pending";
	}
	if (durationMs < 1000) {
		return `${durationMs}ms`;
	}
	return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatUsage(metrics: FusionUsageMetrics): string {
	return `${metrics.inputTokens}/${metrics.outputTokens} in/out`;
}

function formatStatus(status: FusionPipelineCall["status"]): string {
	return status === "succeeded" ? "ok" : status;
}

function isUserMessage(message: AgentMessage): message is Message & { role: "user" } {
	return message.role === "user";
}

function isAssistantMessage(message: AgentMessage): message is AssistantMessage {
	return message.role === "assistant";
}

function isToolResultMessage(message: AgentMessage): message is ToolResultMessage {
	return message.role === "toolResult";
}

function getUserMessageText(message: Message & { role: "user" }): string {
	if (typeof message.content === "string") {
		return message.content;
	}
	return message.content
		.filter((content): content is TextContent => content.type === "text")
		.map((content) => content.text)
		.join("\n");
}
