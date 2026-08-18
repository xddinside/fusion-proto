import { type FauxProviderRegistration, fauxAssistantMessage, registerFauxProvider } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { runResearchFusion } from "../src/core/fusion/research-fusion.ts";
import { ModelRegistry } from "../src/core/model-registry.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";

const registrations: FauxProviderRegistration[] = [];

function createModelRegistry(registration: FauxProviderRegistration): ModelRegistry {
	const model = registration.getModel();
	const authStorage = AuthStorage.inMemory();
	const modelRegistry = ModelRegistry.inMemory(authStorage);
	modelRegistry.registerProvider(model.provider, {
		baseUrl: model.baseUrl,
		apiKey: "faux-key",
		api: registration.api,
		models: registration.models.map((registeredModel) => ({
			id: registeredModel.id,
			name: registeredModel.name,
			api: registeredModel.api,
			reasoning: registeredModel.reasoning,
			input: registeredModel.input,
			cost: registeredModel.cost,
			contextWindow: registeredModel.contextWindow,
			maxTokens: registeredModel.maxTokens,
			baseUrl: registeredModel.baseUrl,
		})),
	});
	return modelRegistry;
}

afterEach(() => {
	for (const registration of registrations.splice(0)) {
		registration.unregister();
	}
});

describe("Research Fusion Mode", () => {
	it("gives web_fetch to participant and judge models", async () => {
		const registration = registerFauxProvider({
			models: [{ id: "participant-a" }, { id: "participant-b" }, { id: "judge" }, { id: "synthesizer" }],
		});
		registrations.push(registration);
		const participantA = registration.getModel("participant-a");
		const participantB = registration.getModel("participant-b");
		const judge = registration.getModel("judge");
		const synthesizer = registration.getModel("synthesizer");
		if (!participantA || !participantB || !judge || !synthesizer) {
			throw new Error("Missing faux model");
		}

		const toolNamesByModel = new Map<string, string[]>();
		registration.setResponses([
			(context, _options, _state, model) => {
				toolNamesByModel.set(model.id, (context.tools ?? []).map((tool) => tool.name).sort());
				return fauxAssistantMessage(`${model.id} participant output`);
			},
			(context, _options, _state, model) => {
				toolNamesByModel.set(model.id, (context.tools ?? []).map((tool) => tool.name).sort());
				return fauxAssistantMessage(`${model.id} participant output`);
			},
			(context, _options, _state, model) => {
				toolNamesByModel.set(model.id, (context.tools ?? []).map((tool) => tool.name).sort());
				return fauxAssistantMessage("judge analysis");
			},
			(context, _options, _state, model) => {
				toolNamesByModel.set(model.id, (context.tools ?? []).map((tool) => tool.name).sort());
				return fauxAssistantMessage("synthesized response");
			},
		]);

		const settingsManager = SettingsManager.inMemory({
			fusion: {
				participants: [
					{ provider: participantA.provider, model: participantA.id },
					{ provider: participantB.provider, model: participantB.id },
				],
				judge: { provider: judge.provider, model: judge.id },
				synthesizer: { provider: synthesizer.provider, model: synthesizer.id },
			},
		});

		const result = await runResearchFusion({
			task: "Compare https://example.test/a and https://example.test/b",
			conversation: [],
			cwd: process.cwd(),
			primaryModel: synthesizer,
			modelRegistry: createModelRegistry(registration),
			settingsManager,
		});

		for (const modelId of ["participant-a", "participant-b", "judge"]) {
			expect(toolNamesByModel.get(modelId)).toEqual(["find", "grep", "ls", "read", "web_fetch"]);
		}
		const participantPrompts = result.artifact.calls
			.filter((call) => call.phase === "participant")
			.map((call) => call.trace.systemPrompt);
		const judgePrompt = result.artifact.calls.find((call) => call.phase === "judge")?.trace.systemPrompt;
		expect(participantPrompts).toHaveLength(2);
		expect(participantPrompts.every((prompt) => !prompt.includes("https://r.jina.ai/"))).toBe(true);
		expect(judgePrompt).toContain("https://r.jina.ai/");
		expect(toolNamesByModel.get("synthesizer")).toEqual([]);
		expect(result.synthesizedMessage.content).toEqual([{ type: "text", text: "synthesized response" }]);
	});
});
