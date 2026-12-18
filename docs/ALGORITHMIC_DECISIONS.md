# CareerMentor — Algorithmic Decisions & Trade-Off Analysis

## 1. Overview
This document details the core algorithmic choices made across CareerMentor's engines, evaluating time complexity, space complexity, expected input sizes, and trade-offs.

## 2. Core Algorithms & Data Structures

### A. Resume Parsing & Keyword Extraction
- **Problem**: Extracting structured sections, contact info, and skills from candidate resumes (PDF, DOCX, TXT).
- **Approach**: Hybrid deterministic regex extraction for email, phone, URLs, and dates, combined with semantic NLP entity extraction via Gemini.
- **Time Complexity**: $O(N)$ where $N$ is document text length.
- **Space Complexity**: $O(N)$ for token storage.
- **Trade-Off**: Deterministic extraction is near-instantaneous and cost-free, while LLM parsing handles unstructured layouts at higher latency ($1.5$–$3.0\text{s}$).

### B. Skill-Gap & Competency Graph Recomputation
- **Problem**: Recomputing skill deficits and dependency graphs for candidates against target role requirements.
- **Approach**: Indexed relational lookups in SQLite with hash-mapped skill aliases and topological assessment scoring.
- **Time Complexity**: $O(V + E)$ where $V$ is role skills count and $E$ is evidence edges.
- **Space Complexity**: $O(V)$ in memory.
- **Trade-Off**: Incremental updates avoid full graph re-scans after individual quiz attempts or turns.

### C. Multi-Language Coding Judge
- **Problem**: Evaluating candidate code submissions across JS, TS, Python, C, C++, and SQL against public and hidden test suites.
- **Approach**: Isolated execution via Node child processes / Web Workers with strict 2-second timeout and regex-based security static analysis.
- **Time Complexity**: $O(T \times M)$ where $T$ is test case count and $M$ is execution complexity.
- **Space Complexity**: $O(M)$ memory sandbox limits.
- **Trade-Off**: Server-side sandboxing provides secure execution at the cost of container resource boundaries.
