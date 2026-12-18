# CareerMentor — AI Model Routing & Cost Optimization

## 1. Routing Strategy
CareerMentor implements a tiered AI model routing architecture via `@google/genai`:
- **Fast / Lightweight Tasks (`gemini-2.5-flash`)**: Used for classification, structured skill extraction, summarization, speech evaluation, and rapid question generation.
- **Reasoning / Complex Tasks (`gemini-2.5-pro`)**: Used for nuanced post-interview debrief report synthesis, system design grading, and STAR behavioral evaluation.

## 2. Caching & Quotas
- Per-user 24-hour token/run quotas (`ai_runs` tracking) prevent abuse.
- Content hashes and prompt version keys prevent redundant LLM invocations for unchanged inputs.
