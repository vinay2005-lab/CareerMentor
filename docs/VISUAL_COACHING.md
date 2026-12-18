# CareerMentor 3.0 — Visual Coaching & Presentation Specification

## 1. Privacy-First Local Processing
- Camera frames are analyzed locally in the browser using lightweight canvas/video checks.
- Raw video is **never** uploaded or stored on backend disks.
- No facial recognition, facial embeddings, emotion recognition, or identity inference is performed.

## 2. Observable Presentation Coaching
Provides actionable, non-judgmental guidance:
- **Camera Framing**: Detects face position, distance, and angle.
- **Lighting**: Evaluates scene illumination and underexposure.
- **Screen-Facing Consistency**: Observes face orientation toward the screen without monitoring gaze direction as a lie detector.
