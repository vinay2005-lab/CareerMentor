# CareerMentor 3.0 — Speech Intelligence Engine Specification

## 1. Metrics & Analysis
- **Speaking Pace (WPM)**: Calculated via word count divided by spoken duration in minutes. Flags paces > 175 WPM (elevated) or < 95 WPM (slow).
- **Filler Word Detection**: Identifies regex boundaries for `um`, `uh`, `like`, `basically`, `actually`, `you know`. Computes frequency relative to total words.
- **Pause Analysis**: Measures initial response latency and mid-answer pauses, distinguishing thoughtful pauses from dead silence.
- **Voice Delivery**: Evaluates volume consistency and pace variation without inferring psychological confidence, personality, or emotional state.
