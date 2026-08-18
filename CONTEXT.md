# Fusion Agent Harness

Fusion Agent Harness is a configurable agent environment where a user can route hard thinking, planning, research, and coding-agent work through a panel of selected models and synthesize their work into a final answer.

## Product promise

A Pi-powered agent harness where `/fusion` turns hard thinking tasks into multi-model deliberation, then returns one clean synthesized answer.

## Source strategy

Pi is used as a seed codebase for the first version rather than a dependency or upstream-tracked fork. Fusion-specific work should stay in clear modules so the inherited harness code remains replaceable infrastructure.

## Language

**Agent Harness**:
A configurable local environment that runs coding-agent sessions, tools, provider connections, and model orchestration.
_Avoid_: Agent app, wrapper, bot

**Pi-Derived Harness Core**:
The inherited Pi code used as starting infrastructure for the agent loop, configuration, provider access, CLI, TUI, tools, and sessions.
_Avoid_: Upstream Pi dependency, maintained fork

**Fusion Runtime**:
The Fusion-specific orchestration that runs participant models, judges outputs, synthesizes answers, and manages fusion scratchpad state.
_Avoid_: Pi core changes, agent loop

**Fusion Panel**:
A selected group of participant models that receive the same task in parallel before their outputs are judged and synthesized.
_Avoid_: Ensemble, committee, swarm

**Judge Model**:
The model that evaluates participant responses and extracts agreement, contradictions, blind spots, and useful unique contributions.
_Avoid_: Referee, grader, router

**Participant Output**:
The final response a participant model submits from its independent work during a fusion run.
_Avoid_: Structured report, tool trace, transcript, scratchpad

**Synthesizer Model**:
The model that turns judge analysis into the final user-facing response for a fusion run.
_Avoid_: Writer, final model, merger

**Fusion Mode**:
An explicit agent mode that routes user tasks through a Fusion Panel instead of a single model.
_Avoid_: Auto-fusion, default mode, always-on fusion

**Research Fusion Mode**:
A Fusion Mode for research, planning, debugging analysis, and technical decision-making where participants and judges may inspect read-only context but not modify the user's project.
_Avoid_: Plan mode, read-only mode

**Investigative Fusion Mode**:
A Fusion Mode for deep debugging, testing, and security investigation where participants may run isolated experiments before reporting evidence and trade-offs.
_Avoid_: Full-access fusion, write mode

**Shared Starting Context**:
The common task, context brief, skills, and available environment information given to every participant at the start of a fusion run.
_Avoid_: Seed prompt, base context

**Fusion Scratchpad**:
The temporary participant outputs, tool traces, and judge analysis produced during a fusion run but not stored in the durable conversation history.
_Avoid_: Hidden history, side chat

**Fusion Run Details**:
An inspectable view of every Fusion Pipeline Call, its model-visible outputs, tool traces, thinking blocks, and debugging metrics.
_Avoid_: Main answer, conversation history

**Fusion Trace Transcript**:
A read-only chat-shaped rendering of a Fusion Pipeline Call that shows the model input before the model response.
_Avoid_: Log table, raw JSON, metrics-only panel

**Fusion Details Entry Point**:
A configurable interface action that opens Fusion Run Details for the focused fusion run or, when no run is focused, the latest fusion run in the session.
_Avoid_: Per-run hotkey, hidden command, debug-only shortcut

**Fusion Pipeline Call**:
A single model invocation inside a fusion run, including context-brief creation, participant work, judge analysis, or synthesis.
_Avoid_: Model answer, subagent, phase

**Fusion Run Metrics**:
Timing, usage, retry, rate-limit, model, provider, and tool-count signals captured for debugging a fusion run.
_Avoid_: Analytics, telemetry, billing report

**Fusion Run Artifact**:
A persisted debug record for a fusion run that is attached to a session but excluded from future model context.
_Avoid_: Conversation message, hidden prompt, transcript

**Normalized Fusion Trace**:
A provider-independent record of fusion prompts, messages, thinking blocks, tool calls, tool results, errors, usage, timing, retry signals, and model identity.
_Avoid_: Raw provider payload, HTTP trace, wire dump

**Fusion Context Brief**:
A compact structured summary of conversation-derived context that participants need but cannot reliably rediscover from the environment.
_Avoid_: Full transcript, context dump, repo summary

**Brief Authority Level**:
The marker that distinguishes binding user decisions from preferences, assumptions, hypotheses, and unresolved tensions in a Fusion Context Brief.
_Avoid_: Importance score, priority, confidence

**Participant Challenge**:
A clearly marked objection from a participant model to a binding decision or assumption in the Fusion Context Brief.
_Avoid_: Disagreement, refusal, alternate answer

**Fusion Task**:
The specific user request being sent through a fusion run.
_Avoid_: Open question, prompt

**Synthesized Response**:
The final user-facing answer created from the judge analysis and stored as the assistant turn in the durable conversation history.
_Avoid_: Final summary, merged answer

**Primary Model**:
The model currently selected to run ordinary non-fusion agent turns in the active session.
_Avoid_: Main model, default model

**Fusion Model Configuration**:
The user's selected participant models and Judge Model for Fusion Mode.
_Avoid_: Default panel, preset

**Fusion Model Selector**:
The UI surface that lets a user choose participant models and the Judge Model by updating Pi's configuration.
_Avoid_: Separate config editor, manual-only setup

**Fusion Onboarding**:
The first-use guidance that explains how Fusion works and how to choose participant and judge models.
_Avoid_: Validation gate, warning system

**Fusion Side Session**:
A separate fusion conversation created from a Fusion Context Brief of the current session.
_Avoid_: Fork, fresh session, duplicate session

## Relationships

- An **Agent Harness** can run with or without a **Fusion Panel**
- The **Pi-Derived Harness Core** provides inherited agent infrastructure
- The **Fusion Runtime** contains Fusion-specific behavior and should remain separate from inherited harness infrastructure where practical
- A **Fusion Panel** contains two or more participant models
- A **Fusion Panel** uses exactly one **Judge Model** for a fusion run
- The **Judge Model** evaluates **Participant Outputs**, not participant tool traces or raw scratchpads
- **Participant Outputs** are not forced into a harness-specific structure
- A fusion run uses exactly one **Synthesizer Model**, which defaults to the **Primary Model**
- **Fusion Mode** is toggled explicitly by the user with `/fusion`
- **Fusion Mode** requires **Fusion Model Configuration** before use instead of relying on a universal default panel
- **Fusion Model Configuration** lives inside Pi's existing configuration system
- The first version supports one active **Fusion Model Configuration**, not multiple saved presets
- A **Fusion Model Selector** updates **Fusion Model Configuration** from the interface
- **Fusion Onboarding** guides users toward good model-role choices before configuration, such as cheaper diverse participant models with a stronger Judge Model
- **Fusion Onboarding** remains visible whenever `/fusion` is run until the active **Fusion Model Configuration** is complete
- **Research Fusion Mode** gives participant and judge models read-only research tools, including known-URL web fetch, but no project-write authority
- **Investigative Fusion Mode** gives participant models isolated experimental authority and is deferred beyond the first version
- Every participant in a fusion run receives the same **Shared Starting Context**
- For a fusion run inside an existing conversation, the **Shared Starting Context** includes a **Fusion Context Brief** rather than the raw full transcript
- A **Fusion Context Brief** captures user decisions, assumptions, preferences, rationale, and other conversation-only context, not facts that participants can easily rediscover with tools
- A **Fusion Context Brief** distinguishes binding decisions from softer context using optional **Brief Authority Levels**, though the exact brief schema is expected to evolve through prototyping and A/B testing
- Empty **Brief Authority Level** sections are omitted from the **Fusion Context Brief**
- A **Participant Challenge** may question a binding decision, but the participant must still answer within that decision unless it makes the task impossible or unsafe
- The **Primary Model** creates the first version of the **Fusion Context Brief**
- Participant research, participant outputs, and judge analysis live in the **Fusion Scratchpad**
- Only the **Synthesized Response** is stored in the durable conversation history
- **Fusion Run Artifacts** persist **Fusion Run Details** so users can inspect prior fusion runs after reopening a session
- **Fusion Run Artifacts** are never included in model context for future turns
- A **Fusion Run Artifact** is anchored to the **Synthesized Response** turn produced by its fusion run when one exists
- If a fusion run fails or is aborted before a **Synthesized Response** exists, its **Fusion Run Artifact** still persists and is anchored to a visible failed or aborted fusion run entry
- **Fusion Run Artifacts** store **Normalized Fusion Traces** by default rather than raw provider request or response payloads
- **Fusion Run Details** expose every **Fusion Pipeline Call** in the interface, but the primary user-facing result remains the **Synthesized Response**
- **Fusion Run Details** render each selected **Fusion Pipeline Call** as a **Fusion Trace Transcript** rather than as a log table
- **Fusion Trace Transcripts** reuse the normal chat rendering for prompts, responses, thinking blocks, tool calls, and tool results, but without an input box
- Normal chat controls and rendering behavior apply inside **Fusion Trace Transcripts** unless the view needs a fusion-specific navigation control
- **Fusion Run Details** can be opened during an active fusion run and update as **Normalized Fusion Traces** are captured
- A **Fusion Details Entry Point** opens the currently focused fusion run when available and otherwise opens the latest fusion run in the session
- Inside **Fusion Run Details**, up and down move between **Fusion Run Artifacts**, while left and right move between **Fusion Pipeline Calls** within the selected run
- **Fusion Pipeline Calls** appear in run order: context brief creation, each participant, judge analysis, then synthesis
- Participant **Fusion Pipeline Calls** appear in **Fusion Panel** configuration order, not completion order
- **Fusion Run Metrics** are shown at both run level for phase durations and aggregate usage, and call level for model/provider, status, duration, tokens, tool count, retry delay, and rate-limit delay
- A **Fusion Pipeline Call** records its model/provider, output, thinking blocks, tool calls, tool results, usage, duration, and retry or rate-limit delay when available
- **Fusion Run Metrics** include phase duration for context brief creation, participant execution, judge analysis, and synthesis
- A **Fusion Side Session** carries current-session context into a separate fusion conversation through a **Fusion Context Brief**

## Example dialogue

> **Dev:** "Can I run this task with a custom **Fusion Panel** but keep my normal coding-agent tools?"
> **Domain expert:** "Yes — the **Agent Harness** owns the tools and session, while the **Fusion Panel** changes how model reasoning is produced."
>
> **Dev:** "Do all participant outputs become part of the next turn's context?"
> **Domain expert:** "No — those stay in the **Fusion Scratchpad**. The next turn sees only the **Synthesized Response**."

## Flagged ambiguities

- "judge" can mean either benchmark scoring or runtime synthesis analysis — resolved: **Judge Model** means runtime analysis inside a fusion run.
- "fusion" can mean a product, a runtime workflow, or a model slug — resolved: **Fusion Mode** means the explicit `/fusion` agent mode.
- "full access" suggests direct authority over the user's worktree — resolved: **Investigative Fusion Mode** means isolated experimental authority, not uncontrolled shared writes.
- "open question for fusion" implied every fusion run is a decision question — resolved: **Fusion Task** is the user's concrete request, whether or not it is phrased as a question.
- "side" can imply either a fresh conversation or a context-carrying side thread — resolved: `/fusion side` creates a context-carrying **Fusion Side Session**.
