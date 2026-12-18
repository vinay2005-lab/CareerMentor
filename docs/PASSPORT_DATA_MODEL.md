# Verified Employability Passport (VEP) Data Model

## 1. Overview
The Verified Employability Passport (VEP) is CareerMentor's central data structure. It decouples static resumes from dynamic, evidence-backed capability records.

## 2. Core Entities & Schema

### A. Passports Table (`passports`)
- `id`: TEXT (UUID / Unique Handle)
- `user_id`: TEXT (Foreign Key to users)
- `headline`: TEXT
- `target_role`: TEXT
- `bio`: TEXT
- `visibility`: TEXT ('public', 'private', 'unlisted', 'token_restricted')
- `created_at`: INTEGER
- `updated_at`: INTEGER

### B. Passport Skills Table (`passport_skills`)
- `id`: TEXT (UUID)
- `passport_id`: TEXT (Foreign Key)
- `skill_name`: TEXT
- `category`: TEXT ('programming', 'framework', 'domain', 'communication', etc.)
- `status`: TEXT ('claimed', 'assessed', 'evidence_supported', 'independently_verified', 'expired')
- `confidence_score`: REAL
- `last_assessed_at`: INTEGER

### C. Assessment Evidence Table (`assessment_evidence`)
- `id`: TEXT (UUID)
- `passport_id`: TEXT
- `skill_id`: TEXT (Foreign Key to passport_skills)
- `assessment_type`: TEXT ('coding', 'interview', 'project_defence', 'system_design')
- `score`: REAL
- `rubric_breakdown`: TEXT (JSON)
- `evidence_artifacts`: TEXT (JSON - test results, transcripts, commit hashes)
- `verifier_type`: TEXT ('ai_rubric', 'test_runner', 'human_assessor')
- `created_at`: INTEGER

### D. Project Evidence Table (`project_evidence`)
- `id`: TEXT (UUID)
- `passport_id`: TEXT
- `repo_url`: TEXT
- `commit_count`: INTEGER
- `architecture_summary`: TEXT
- `defence_status`: TEXT ('untested', 'defended', 'flagged')
- `created_at`: INTEGER

### E. Access Control & Shares Table (`passport_shares`)
- `id`: TEXT (UUID)
- `passport_id`: TEXT
- `recipient_email`: TEXT
- `token`: TEXT
- `expires_at`: INTEGER
- `sections_visible`: TEXT (JSON array)
- `access_count`: INTEGER
