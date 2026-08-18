# Research Fusion Mode Prototype

## Question

Can Fusion's first vertical slice live as a narrow layer around the Pi-derived harness: `/fusion <task>` reads one active Fusion Model Configuration, creates a conversation brief only when prior conversation context exists, runs participant models with read-only local and known-URL web-fetch tools, asks a Judge Model for tool-capable synthesis guidance, and records only the final synthesized answer as normal conversation history?

## Current Answer

Yes. The prototype keeps Fusion-specific orchestration in `packages/coding-agent/src/core/fusion/research-fusion.ts`, stores model selection under the existing settings system as `fusion.participants`, `fusion.judge`, and optional `fusion.synthesizer`, and uses `AgentSession.recordSyntheticTurn()` to persist the user task plus final synthesized assistant response. Participant and judge agents run through Pi's research tools (`read`, `grep`, `find`, `ls`, `web_fetch`) without write or shell authority. The Judge Model prefers Jina Reader (`https://r.jina.ai/`) for readable Markdown from HTML articles, docs, and blog pages, with direct-fetch fallback when Jina is rate-limited or exact response fidelity matters. Fusion Run Details persist as excluded-from-context custom messages with a Fusion Run Artifact containing normalized traces for the context brief, participants, judge, and synthesizer.

## Run Command

```bash
./pi-test.sh
```

Then use `/fusion` for onboarding/config status or `/fusion <task>` to run Research Fusion Mode.

Use the configured Fusion Run Details keybinding to inspect captured pipeline calls for the active or latest fusion run.

## Deferred

- Fusion Model Selector UI
- Web search tools
- Investigative Fusion Mode
- Saved Fusion presets
