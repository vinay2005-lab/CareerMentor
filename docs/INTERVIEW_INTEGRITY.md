# CareerMentor 3.0 — Interview Integrity Monitor Specification

## 1. Purpose & Principles
The Interview Integrity Monitor records observable technical events during assessment sessions to ensure transparent review without automatically accusing candidates of academic dishonesty.

## 2. Tracked Signals
- **Browser Activity**: Tab visibility changes (`visibilitychange`), window blur/focus loss, unexpected page navigation, fullscreen exits.
- **Assessment Activity**: Unusual timing anomalies, rapid multiple submissions.
- **Session Integrity**: Session token validation, reconnections, concurrency checks.

## 3. Human Review & Context
Integrity events are timestamped and displayed in the intelligence report with candidate context and human review status.
