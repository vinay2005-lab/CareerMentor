# CareerMentor — Caching Strategy

## 1. Caching Layers
- **In-Memory Cache**: Used for static catalogs (`roles`, `skills`, `coding_challenges`) with zero TTL invalidation overhead.
- **Content-Addressable Document Caching**: Resume parse results are cached by SHA-256 hash of raw text.
- **AI Run Content Caching**: Reuses deterministic evaluation outputs when prompt version and input hash match.
