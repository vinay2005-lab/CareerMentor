# CareerMentor — Interview Intelligence Validation

## 1. Module Validation Scope
The interview intelligence subsystem was audited for empirical rigor, separating deterministic metrics from AI-assisted evaluations.

## 2. Validation Results

| Module / Engine | Implemented? | Empirical Basis | Limitations / Constraints |
|---|---|---|---|
| **Streaming Transcription** | **Yes** | Web Speech API dictation / manual text input | Browser speech API availability varies by client. |
| **Voice Activity Detection** | **Yes** | Audio chunk analysis & pause duration tracking | Relies on client audio stream permissions. |
| **Speaking Pace (WPM)** | **Yes** | Word count / duration calculation | Excludes non-verbal utterances. |
| **Filler-Word Detection** | **Yes** | Regex matching (`um`, `uh`, `like`, etc.) | Context-independent word matching. |
| **Technical Answer Evaluation** | **Yes** | Gemini AI prompt evaluation + rubric criteria | Dependent on LLM response latency. |
| **STAR Behavioral Assessment** | **Yes** | Structured rubric parsing (Situation, Task, Action, Result) | Relies on explicit candidate articulation. |
| **Visual Coaching** | **Yes** | Local browser canvas frame comparison | Client-side only; no cloud video retention. |
| **Interview Integrity Monitor** | **Yes** | Tab visibility and window focus tracking | Cannot detect off-screen physical aids. |

## 3. Ethical Safeguards
- **Zero Emotion Detection**: CareerMentor explicitly does **not** perform facial emotion recognition or infer honesty, personality, or psychological confidence from facial expressions.
- **Observable Presentation Coaching**: Feedback focuses exclusively on measurable presentation indicators (speech pace, filler frequency, framing).
