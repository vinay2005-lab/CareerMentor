# CareerMentor 3.0 — Advanced AI Interview Intelligence Architecture

## 1. Modular Intelligence Architecture
The interview intelligence subsystem is split into 10 decoupled, typed engines:
1. **Interview Session Manager**: Orchestrates session states, timer, round progression, and WebSocket telemetry.
2. **Speech Intelligence Engine**: Computes WPM, filler frequency (`um`, `uh`, `like`), pause distributions, and delivery pacing.
3. **Answer Intelligence Engine**: Evaluates relevance, technical correctness, explanation depth, and STAR behavior (Situation, Task, Action, Result) with transcript evidence grounding.
4. **Communication Analysis Engine**: Assesses clarity, structured reasoning, professional tone, ownership, adaptability, and collaboration.
5. **Visual Coaching Engine**: Provides local client-side camera framing, lighting, and screen-facing posture feedback without cloud video storage.
6. **Coding Assessment Engine**: Executes multi-language code submissions (JS, TS, Python, C, C++, SQL) against deterministic public and hidden test suites.
7. **Interview Integrity Monitor**: Logs transparent technical events (tab visibility loss, focus changes, reconnections) with zero cheating-accusation bias.
8. **Behavioral Competency Evaluator**: Aggregates STAR components and soft-skill signals.
9. **Evidence Aggregation Engine**: Reconciles observations into unified competency records under `ci-v1.0`.
10. **Interview Report Generator**: Synthesizes multi-round outputs into post-interview debriefs and personalized 7/14-day improvement plans.

## 2. Versioned Evaluation Rules
All LLM prompts and rubric scores are version-locked (`ci-v1.0`) with mandatory criteria and evidence excerpts. Hallucinations are prevented by requiring explicit transcript snippet references.
