import {
	type Component,
	Container,
	type EditorComponent,
	type MarkdownTheme,
	Text,
	type TUI,
} from "@earendil-works/pi-tui";
import type { ToolDefinition } from "../../core/extensions/types.ts";
import { getFusionRunArtifactsForDisplay } from "../../core/fusion/run-artifacts.ts";
import type { FusionRunArtifact } from "../../core/fusion/run-details.ts";
import { DynamicBorder } from "./components/dynamic-border.ts";
import { FusionRunDetailsComponent } from "./components/fusion-run-details.ts";
import { theme } from "./theme/theme.ts";

export interface FusionRunDetailsHostOptions {
	tui: TUI;
	chatContainer: Container;
	editorContainer: Container;
	pendingMessagesContainer: Container;
	widgetContainerBelow: Container;
	getEditor: () => EditorComponent;
	getPersistedArtifacts: () => FusionRunArtifact[];
	getCwd: () => string;
	getMarkdownTheme: () => MarkdownTheme;
	getHideThinkingBlock: () => boolean;
	getHiddenThinkingLabel: () => string;
	getShowImages: () => boolean;
	getImageWidthCells: () => number;
	getToolDefinition: (toolName: string) => ToolDefinition | undefined;
	showWarning: (message: string) => void;
}

export class FusionRunDetailsHost {
	private readonly options: FusionRunDetailsHostOptions;
	private activeArtifact: FusionRunArtifact | undefined = undefined;
	private detailsComponent: FusionRunDetailsComponent | undefined = undefined;
	private detailsMainIndex: number | undefined = undefined;
	private footerContainer: Container | undefined = undefined;
	private editorIndex: number | undefined = undefined;

	constructor(options: FusionRunDetailsHostOptions) {
		this.options = options;
	}

	getActiveArtifact(): FusionRunArtifact | undefined {
		return this.activeArtifact;
	}

	setActiveArtifact(artifact: FusionRunArtifact | undefined): void {
		this.activeArtifact = artifact;
		this.refresh(artifact?.runId);
	}

	refresh(selectedRunId?: string): void {
		this.detailsComponent?.setArtifacts(this.getArtifacts(), selectedRunId);
	}

	toggle(): void {
		if (this.detailsComponent) {
			this.hide();
			return;
		}
		this.show();
	}

	private getArtifacts(): FusionRunArtifact[] {
		return getFusionRunArtifactsForDisplay(this.options.getPersistedArtifacts(), this.activeArtifact);
	}

	private updateFooter(lines: string[]): void {
		const container = this.footerContainer;
		if (!container) return;
		container.clear();
		container.addChild(new DynamicBorder((text) => theme.fg("muted", text)));
		for (const [index, line] of lines.entries()) {
			container.addChild(new Text(index === 0 ? theme.fg("accent", line) : theme.fg("muted", line), 1, 0));
		}
		container.addChild(new DynamicBorder((text) => theme.fg("muted", text)));
	}

	private hide(): void {
		const details = this.detailsComponent;
		if (!details) return;

		const detailsIndex = this.options.tui.children.indexOf(details);
		if (detailsIndex >= 0) {
			this.options.tui.children.splice(detailsIndex, 1, this.options.chatContainer);
		} else if (!this.options.tui.children.includes(this.options.chatContainer)) {
			const pendingIndex = this.options.tui.children.indexOf(this.options.pendingMessagesContainer);
			this.options.tui.children.splice(
				this.detailsMainIndex ?? (pendingIndex >= 0 ? pendingIndex : 1),
				0,
				this.options.chatContainer,
			);
		}
		this.detailsComponent = undefined;
		this.detailsMainIndex = undefined;

		const footer = this.footerContainer;
		if (footer) {
			const footerIndex = this.options.tui.children.indexOf(footer);
			if (footerIndex >= 0) {
				this.options.tui.children.splice(footerIndex, 1, this.options.editorContainer);
			} else if (!this.options.tui.children.includes(this.options.editorContainer)) {
				const widgetBelowIndex = this.options.tui.children.indexOf(this.options.widgetContainerBelow);
				this.options.tui.children.splice(
					this.editorIndex ?? (widgetBelowIndex >= 0 ? widgetBelowIndex : this.options.tui.children.length - 1),
					0,
					this.options.editorContainer,
				);
			}
		}
		this.footerContainer = undefined;
		this.editorIndex = undefined;

		this.options.tui.setFocus(this.options.getEditor() as Component);
		this.options.tui.requestRender();
	}

	private show(): void {
		const artifacts = this.getArtifacts();
		if (artifacts.length === 0) {
			this.options.showWarning("No Fusion Run Details available in this session.");
			return;
		}
		const selectedRunId = this.activeArtifact?.runId ?? artifacts[artifacts.length - 1]?.runId;
		const footerContainer = new Container();
		this.footerContainer = footerContainer;
		const component = new FusionRunDetailsComponent({
			artifacts,
			selectedRunId,
			tui: this.options.tui,
			cwd: this.options.getCwd(),
			markdownTheme: this.options.getMarkdownTheme(),
			hideThinkingBlock: this.options.getHideThinkingBlock(),
			hiddenThinkingLabel: this.options.getHiddenThinkingLabel(),
			showImages: this.options.getShowImages(),
			imageWidthCells: this.options.getImageWidthCells(),
			getToolDefinition: this.options.getToolDefinition,
			requestRender: () => this.options.tui.requestRender(),
			onClose: () => this.hide(),
			onFooterUpdate: (lines) => this.updateFooter(lines),
		});
		const chatIndex = this.options.tui.children.indexOf(this.options.chatContainer);
		const insertIndex =
			chatIndex >= 0
				? chatIndex
				: Math.max(1, this.options.tui.children.indexOf(this.options.pendingMessagesContainer));
		if (chatIndex >= 0) {
			this.options.tui.children.splice(chatIndex, 1, component);
		} else {
			this.options.tui.children.splice(insertIndex, 0, component);
		}
		this.detailsComponent = component;
		this.detailsMainIndex = insertIndex;

		const editorIndex = this.options.tui.children.indexOf(this.options.editorContainer);
		const footerIndex =
			editorIndex >= 0
				? editorIndex
				: Math.max(1, this.options.tui.children.indexOf(this.options.widgetContainerBelow));
		if (editorIndex >= 0) {
			this.options.tui.children.splice(editorIndex, 1, footerContainer);
		} else {
			this.options.tui.children.splice(footerIndex, 0, footerContainer);
		}
		this.editorIndex = footerIndex;
		this.options.tui.setFocus(component);
		this.options.tui.requestRender();
	}
}
