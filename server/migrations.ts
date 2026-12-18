import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: '001_initial_schema',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          locale TEXT NOT NULL DEFAULT 'en-US',
          email_verified INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS user_sessions (
          token TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS roles (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          level TEXT NOT NULL,
          category TEXT NOT NULL,
          description TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS profiles (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          degree TEXT NOT NULL,
          branch TEXT NOT NULL,
          grad_year INTEGER NOT NULL,
          college TEXT NOT NULL,
          experience_level TEXT NOT NULL,
          target_role_id TEXT REFERENCES roles(id),
          target_company_type TEXT NOT NULL CHECK (target_company_type IN ('service','product','core')),
          target_company_name TEXT NOT NULL DEFAULT '',
          target_job_title TEXT NOT NULL DEFAULT '',
          target_job_description TEXT NOT NULL DEFAULT '',
          github_username TEXT NOT NULL DEFAULT '',
          github_repo_url TEXT NOT NULL DEFAULT '',
          github_verified_json TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS consents (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('camera','audio_storage','data_use')),
          granted INTEGER NOT NULL,
          granted_at TEXT,
          revoked_at TEXT
        );

        CREATE TABLE IF NOT EXISTS journey_progress (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          stage TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('locked','available','in_progress','done')),
          gate_passed INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, stage)
        );

        CREATE TABLE IF NOT EXISTS resumes (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          current_version_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS resume_versions (
          id TEXT PRIMARY KEY,
          resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
          version_no INTEGER NOT NULL,
          file_url TEXT,
          raw_text TEXT NOT NULL,
          parsed_json TEXT NOT NULL,
          parse_confidence REAL NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('upload','editor','wizard')),
          is_baseline INTEGER NOT NULL DEFAULT 0,
          truthfulness_confirmed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(resume_id, version_no)
        );

        CREATE TABLE IF NOT EXISTS resume_items (
          id TEXT PRIMARY KEY,
          version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('project','experience','education','certification','achievement')),
          title TEXT NOT NULL,
          org_or_context TEXT NOT NULL DEFAULT '',
          date_range TEXT NOT NULL DEFAULT '',
          text TEXT NOT NULL,
          skills_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS role_fit_reports (
          id TEXT PRIMARY KEY,
          version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
          role_id TEXT NOT NULL REFERENCES roles(id),
          score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
          breakdown_json TEXT NOT NULL,
          passed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS resume_issues (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL REFERENCES role_fit_reports(id) ON DELETE CASCADE,
          severity TEXT NOT NULL CHECK (severity IN ('blocker','major','minor')),
          category TEXT NOT NULL,
          item_id TEXT REFERENCES resume_items(id) ON DELETE SET NULL,
          line_excerpt TEXT NOT NULL DEFAULT '',
          why_it_matters TEXT NOT NULL DEFAULT '',
          message TEXT NOT NULL,
          suggestion TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fixed','dismissed_invalid')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS skills (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          freshness_date TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('core','rising','declining'))
        );

        CREATE TABLE IF NOT EXISTS skill_aliases (
          id TEXT PRIMARY KEY,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          alias TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS role_skills (
          role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          importance INTEGER NOT NULL CHECK (importance BETWEEN 1 AND 5),
          expected_depth TEXT NOT NULL CHECK (expected_depth IN ('aware','working','strong')),
          PRIMARY KEY (role_id, skill_id)
        );

        CREATE TABLE IF NOT EXISTS industry_signals (
          id TEXT PRIMARY KEY,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          source TEXT NOT NULL,
          signal_type TEXT NOT NULL,
          summary TEXT NOT NULL,
          observed_at TEXT NOT NULL,
          approved_by TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_skill_gaps (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          current_level INTEGER NOT NULL CHECK (current_level BETWEEN 0 AND 3),
          expected_level INTEGER NOT NULL CHECK (expected_level BETWEEN 1 AND 3),
          gap_score INTEGER NOT NULL,
          evidence_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, skill_id, role_id)
        );

        CREATE TABLE IF NOT EXISTS interview_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          resume_version_id TEXT NOT NULL REFERENCES resume_versions(id),
          role_id TEXT NOT NULL REFERENCES roles(id),
          company_type TEXT NOT NULL CHECK (company_type IN ('service','product','core')),
          difficulty TEXT NOT NULL,
          pressure_level TEXT NOT NULL,
          selected_rounds_json TEXT NOT NULL,
          device_check_json TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'in_progress',
          started_at TEXT NOT NULL DEFAULT (datetime('now')),
          ended_at TEXT
        );

        CREATE TABLE IF NOT EXISTS skill_gap_snapshots (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          session_id TEXT REFERENCES interview_sessions(id) ON DELETE CASCADE,
          cycle_label TEXT NOT NULL,
          total_gap_score REAL NOT NULL,
          closed_skills_count INTEGER NOT NULL DEFAULT 0,
          total_skills_count INTEGER NOT NULL DEFAULT 0,
          interview_score REAL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS user_mastery (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          score INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, skill_id)
        );

        CREATE TABLE IF NOT EXISTS lessons (
          id TEXT PRIMARY KEY,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          summary TEXT NOT NULL,
          body TEXT NOT NULL,
          level TEXT NOT NULL,
          duration_min INTEGER NOT NULL DEFAULT 10
        );

        CREATE TABLE IF NOT EXISTS quizzes (
          id TEXT PRIMARY KEY,
          lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
          question TEXT NOT NULL,
          options_json TEXT NOT NULL,
          answer_index INTEGER NOT NULL,
          explanation TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS quiz_attempts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          selected_index INTEGER NOT NULL,
          correct INTEGER NOT NULL,
          taken_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS scenarios (
          id TEXT PRIMARY KEY,
          role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          round_type TEXT NOT NULL CHECK (round_type IN ('R1','R2','R3','R4','R5')),
          type TEXT NOT NULL,
          title TEXT NOT NULL,
          text TEXT NOT NULL,
          rubric_json TEXT NOT NULL,
          pressure_type TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS interview_rounds (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
          round_type TEXT NOT NULL CHECK (round_type IN ('R1','R2','R3','R4','R5')),
          plan_json TEXT NOT NULL,
          score REAL,
          status TEXT NOT NULL DEFAULT 'pending',
          started_at TEXT,
          ended_at TEXT
        );

        CREATE TABLE IF NOT EXISTS turns (
          id TEXT PRIMARY KEY,
          round_id TEXT NOT NULL REFERENCES interview_rounds(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          question TEXT NOT NULL,
          skill_id TEXT REFERENCES skills(id),
          source_item_id TEXT REFERENCES resume_items(id) ON DELETE SET NULL,
          transcript TEXT,
          rubric_json TEXT NOT NULL DEFAULT '[]',
          duration_ms INTEGER NOT NULL DEFAULT 0,
          started_at TEXT NOT NULL DEFAULT (datetime('now')),
          ended_at TEXT,
          UNIQUE(round_id, seq)
        );

        CREATE TABLE IF NOT EXISTS turn_scores (
          id TEXT PRIMARY KEY,
          turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
          correctness REAL NOT NULL,
          depth REAL NOT NULL,
          structure REAL NOT NULL,
          specificity REAL NOT NULL,
          communication REAL NOT NULL,
          composure REAL NOT NULL,
          rubric_hits_json TEXT NOT NULL,
          feedback TEXT NOT NULL,
          sandbox_mode TEXT NOT NULL DEFAULT '',
          sandbox_passed INTEGER NOT NULL DEFAULT 0,
          sandbox_total INTEGER NOT NULL DEFAULT 0,
          sandbox_code TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS signal_events (
          id TEXT PRIMARY KEY,
          turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('pace','filler','silence','gaze','facial_engagement','posture','lighting')),
          value REAL NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pressure_events (
          id TEXT PRIMARY KEY,
          round_id TEXT NOT NULL REFERENCES interview_rounds(id) ON DELETE CASCADE,
          scenario_id TEXT REFERENCES scenarios(id),
          type TEXT NOT NULL,
          prompt_text TEXT NOT NULL,
          triggered_at TEXT NOT NULL DEFAULT (datetime('now')),
          response_score REAL
        );

        CREATE TABLE IF NOT EXISTS reports (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
          overall_score REAL NOT NULL,
          dimensions_json TEXT NOT NULL,
          summary TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS mistakes (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
          turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
          category TEXT NOT NULL,
          timestamp_ms INTEGER NOT NULL DEFAULT 0,
          description TEXT NOT NULL,
          better_answer TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS resume_change_lists (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
          version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
          change_type TEXT NOT NULL CHECK (change_type IN ('remove','add','rewrite','reorder')),
          before_text TEXT NOT NULL,
          after_text TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          evidence_turn_id TEXT REFERENCES turns(id) ON DELETE SET NULL,
          applied INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS improvement_plans (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
          days INTEGER NOT NULL CHECK (days IN (7, 14)),
          status TEXT NOT NULL DEFAULT 'recommended' CHECK (status IN ('recommended','accepted','completed')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS plan_tasks (
          id TEXT PRIMARY KEY,
          plan_id TEXT NOT NULL REFERENCES improvement_plans(id) ON DELETE CASCADE,
          day_no INTEGER NOT NULL,
          task_type TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          ref_id TEXT,
          due_on TEXT NOT NULL,
          completed_at TEXT,
          success_check TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ai_runs (
          id TEXT PRIMARY KEY,
          purpose TEXT NOT NULL,
          prompt_version TEXT NOT NULL,
          model TEXT NOT NULL,
          input_hash TEXT NOT NULL,
          output_json TEXT NOT NULL,
          latency_ms INTEGER NOT NULL,
          cost REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS prompt_versions (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          version TEXT NOT NULL,
          template TEXT NOT NULL,
          schema_json TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          action TEXT NOT NULL,
          entity TEXT NOT NULL,
          entity_id TEXT,
          at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      // Backward compatibility for legacy existing columns if upgrading an older DB
      for (const col of [
        ['target_company_name', "TEXT NOT NULL DEFAULT ''"],
        ['target_job_title', "TEXT NOT NULL DEFAULT ''"],
        ['target_job_description', "TEXT NOT NULL DEFAULT ''"],
        ['github_username', "TEXT NOT NULL DEFAULT ''"],
        ['github_repo_url', "TEXT NOT NULL DEFAULT ''"],
        ['github_verified_json', "TEXT NOT NULL DEFAULT ''"],
      ] as const) {
        if (!hasColumn(db, 'profiles', col[0])) {
          db.exec(`ALTER TABLE profiles ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['sandbox_mode', "TEXT NOT NULL DEFAULT ''"],
        ['sandbox_passed', 'INTEGER NOT NULL DEFAULT 0'],
        ['sandbox_total', 'INTEGER NOT NULL DEFAULT 0'],
        ['sandbox_code', "TEXT NOT NULL DEFAULT ''"],
      ] as const) {
        if (!hasColumn(db, 'turn_scores', col[0])) {
          db.exec(`ALTER TABLE turn_scores ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      const sigSqlRow = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'signal_events'")
        .get() as { sql?: string } | undefined;
      if (sigSqlRow?.sql && !sigSqlRow.sql.includes('facial_engagement')) {
        db.exec(`
          PRAGMA foreign_keys = OFF;
          CREATE TABLE signal_events_new (
            id TEXT PRIMARY KEY,
            turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
            kind TEXT NOT NULL CHECK (kind IN ('pace','filler','silence','gaze','facial_engagement','posture','lighting')),
            value REAL NOT NULL,
            label TEXT NOT NULL DEFAULT '',
            at_ms INTEGER NOT NULL
          );
          INSERT INTO signal_events_new SELECT id, turn_id, kind, value, label, at_ms FROM signal_events;
          DROP TABLE signal_events;
          ALTER TABLE signal_events_new RENAME TO signal_events;
          PRAGMA foreign_keys = ON;
        `);
      }
    },
  },
  {
    version: 2,
    name: '002_rbac_security_and_indexes',
    up: (db) => {
      if (!hasColumn(db, 'users', 'role')) {
        db.exec(
          "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'candidate' CHECK (role IN ('candidate','mentor','placement_officer','institution_admin','super_admin'));"
        );
      }
      if (!hasColumn(db, 'users', 'institution_id')) {
        db.exec('ALTER TABLE users ADD COLUMN institution_id TEXT;');
      }
      if (!hasColumn(db, 'users', 'failed_login_attempts')) {
        db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;');
      }
      if (!hasColumn(db, 'users', 'locked_until')) {
        db.exec('ALTER TABLE users ADD COLUMN locked_until TEXT;');
      }

      if (!hasColumn(db, 'scenarios', 'user_id')) {
        db.exec('ALTER TABLE scenarios ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;');
      }
      if (!hasColumn(db, 'scenarios', 'institution_id')) {
        db.exec('ALTER TABLE scenarios ADD COLUMN institution_id TEXT;');
      }

      if (!hasColumn(db, 'ai_runs', 'prompt_tokens')) {
        db.exec('ALTER TABLE ai_runs ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;');
      }
      if (!hasColumn(db, 'ai_runs', 'completion_tokens')) {
        db.exec('ALTER TABLE ai_runs ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0;');
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_user_sessions_user_exp ON user_sessions(user_id, expires_at);
        CREATE INDEX IF NOT EXISTS idx_users_role_inst ON users(role, institution_id);
        CREATE INDEX IF NOT EXISTS idx_resumes_user_id ON resumes(user_id);
        CREATE INDEX IF NOT EXISTS idx_resume_versions_resume ON resume_versions(resume_id, version_no);
        CREATE INDEX IF NOT EXISTS idx_resume_items_version ON resume_items(version_id);
        CREATE INDEX IF NOT EXISTS idx_role_fit_reports_version ON role_fit_reports(version_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_resume_issues_report ON resume_issues(report_id, status);
        CREATE INDEX IF NOT EXISTS idx_user_skill_gaps_user_role ON user_skill_gaps(user_id, role_id);
        CREATE INDEX IF NOT EXISTS idx_skill_gap_snapshots_user ON skill_gap_snapshots(user_id, role_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user ON quiz_attempts(user_id, quiz_id, taken_at);
        CREATE INDEX IF NOT EXISTS idx_interview_sessions_user ON interview_sessions(user_id, started_at);
        CREATE INDEX IF NOT EXISTS idx_interview_rounds_session ON interview_rounds(session_id);
        CREATE INDEX IF NOT EXISTS idx_turns_round ON turns(round_id, seq);
        CREATE INDEX IF NOT EXISTS idx_turn_scores_turn ON turn_scores(turn_id);
        CREATE INDEX IF NOT EXISTS idx_signal_events_turn ON signal_events(turn_id);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_at ON audit_logs(at, user_id);
        CREATE INDEX IF NOT EXISTS idx_ai_runs_created ON ai_runs(created_at, purpose);
        CREATE INDEX IF NOT EXISTS idx_scenarios_scope ON scenarios(role_id, round_type, user_id);
      `);
    },
  },
  {
    version: 3,
    name: '003_career_intelligence_and_explainability',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS competency_records (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          skill_category TEXT NOT NULL,
          evidence_source TEXT NOT NULL CHECK (evidence_source IN (
            'self_reported','resume_extracted','github_verified',
            'quiz_demonstrated','coding_assessment','interview_demonstrated','mentor_assessment'
          )),
          evidence_reference TEXT NOT NULL DEFAULT '',
          assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
          demonstrated_proficiency REAL NOT NULL CHECK (demonstrated_proficiency BETWEEN 0 AND 100),
          confidence_level TEXT NOT NULL CHECK (confidence_level IN ('low','medium','high')),
          assessment_version TEXT NOT NULL DEFAULT 'ci-v1.0',
          explanation TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, skill_id, evidence_source)
        );

        CREATE TABLE IF NOT EXISTS competency_history (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
          evidence_source TEXT NOT NULL,
          previous_proficiency REAL NOT NULL,
          new_proficiency REAL NOT NULL,
          delta REAL NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          assessment_version TEXT NOT NULL DEFAULT 'ci-v1.0',
          recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS assessment_explanations (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          assessment_type TEXT NOT NULL CHECK (assessment_type IN ('resume','interview_turn','interview_report','coding','quiz')),
          reference_id TEXT NOT NULL,
          score REAL NOT NULL,
          max_score REAL NOT NULL,
          criteria_json TEXT NOT NULL DEFAULT '[]',
          supporting_evidence_json TEXT NOT NULL DEFAULT '[]',
          missing_evidence_json TEXT NOT NULL DEFAULT '[]',
          explanation TEXT NOT NULL,
          confidence_level TEXT NOT NULL CHECK (confidence_level IN ('low','medium','high')),
          model_version TEXT NOT NULL,
          rubric_version TEXT NOT NULL,
          evaluated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS assessment_disputes (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          explanation_id TEXT NOT NULL REFERENCES assessment_explanations(id) ON DELETE CASCADE,
          reason TEXT NOT NULL,
          requested_correction TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','corrected','rejected')),
          reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          reviewer_notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          resolved_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_comp_records_user ON competency_records(user_id, skill_id);
        CREATE INDEX IF NOT EXISTS idx_comp_history_user ON competency_history(user_id, skill_id, recorded_at);
        CREATE INDEX IF NOT EXISTS idx_assess_expl_user ON assessment_explanations(user_id, assessment_type, evaluated_at);
        CREATE INDEX IF NOT EXISTS idx_assess_disputes_user ON assessment_disputes(user_id, status);
      `);
    },
  },
  {
    version: 4,
    name: '004_roadmaps_and_job_intelligence',
    up: (db) => {
      if (!hasColumn(db, 'scenarios', 'source_label')) {
        db.exec("ALTER TABLE scenarios ADD COLUMN source_label TEXT NOT NULL DEFAULT 'Curated Engineering Bank';");
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS career_roadmaps (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role_id TEXT REFERENCES roles(id),
          target_company_name TEXT NOT NULL DEFAULT '',
          target_job_title TEXT NOT NULL DEFAULT '',
          hours_per_week INTEGER NOT NULL DEFAULT 10,
          target_weeks INTEGER NOT NULL DEFAULT 4,
          adaptive_version INTEGER NOT NULL DEFAULT 1,
          last_adapted_reason TEXT NOT NULL DEFAULT 'Initial personalized plan from baseline skill gaps.',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS roadmap_activities (
          id TEXT PRIMARY KEY,
          roadmap_id TEXT NOT NULL REFERENCES career_roadmaps(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          week_no INTEGER NOT NULL DEFAULT 1,
          day_no INTEGER NOT NULL DEFAULT 1,
          skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL,
          activity_type TEXT NOT NULL CHECK (activity_type IN ('lesson','coding','interview','revision','assignment')),
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          priority_reason TEXT NOT NULL DEFAULT '',
          estimated_mins INTEGER NOT NULL DEFAULT 25,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','skipped')),
          submission_notes TEXT NOT NULL DEFAULT '',
          score REAL,
          completed_at TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS job_intelligence_profiles (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          role_id TEXT REFERENCES roles(id),
          company_name TEXT NOT NULL DEFAULT '',
          company_type TEXT NOT NULL DEFAULT 'core',
          job_title TEXT NOT NULL DEFAULT '',
          experience_level TEXT NOT NULL DEFAULT 'Fresher / Final Year',
          interview_type TEXT NOT NULL DEFAULT 'Technical + Behavioral',
          jd_hash TEXT NOT NULL DEFAULT '',
          matrix_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_career_roadmaps_user ON career_roadmaps(user_id, updated_at);
        CREATE INDEX IF NOT EXISTS idx_roadmap_activities_map ON roadmap_activities(roadmap_id, week_no, day_no);
        CREATE INDEX IF NOT EXISTS idx_roadmap_activities_user ON roadmap_activities(user_id, status);
      `);
    },
  },
  {
    version: 5,
    name: '005_institutions_and_analytics',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS institutions (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          domain TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT '',
          code TEXT NOT NULL UNIQUE,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS departments (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          code TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(institution_id, code)
        );

        CREATE TABLE IF NOT EXISTS academic_years (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(institution_id, label)
        );

        CREATE TABLE IF NOT EXISTS batches (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
          department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
          academic_year_id TEXT REFERENCES academic_years(id) ON DELETE SET NULL,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS enrollments (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
          department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
          batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
          roll_number TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','placed','inactive')),
          enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, institution_id)
        );

        CREATE TABLE IF NOT EXISTS institution_invitations (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'candidate' CHECK (role IN ('candidate','mentor','placement_officer','institution_admin')),
          department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
          batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
          invite_code TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked')),
          invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          accepted_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_enrollments_inst ON enrollments(institution_id, status);
        CREATE INDEX IF NOT EXISTS idx_invitations_inst ON institution_invitations(institution_id, status);
      `);
    },
  },
  {
    version: 6,
    name: '006_mentor_workspace',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS mentor_profiles (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          headline TEXT NOT NULL DEFAULT '',
          specialties_json TEXT NOT NULL DEFAULT '[]',
          years_experience INTEGER NOT NULL DEFAULT 0,
          availability_json TEXT NOT NULL DEFAULT '[]',
          bio TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS mentor_assignments (
          id TEXT PRIMARY KEY,
          mentor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          institution_id TEXT REFERENCES institutions(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','paused')),
          assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(mentor_id, student_id)
        );

        CREATE TABLE IF NOT EXISTS mentor_sessions (
          id TEXT PRIMARY KEY,
          mentor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          scheduled_for TEXT NOT NULL,
          duration_mins INTEGER NOT NULL DEFAULT 30,
          topic TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','cancelled')),
          meeting_notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS mentor_feedback (
          id TEXT PRIMARY KEY,
          mentor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          target_type TEXT NOT NULL CHECK (target_type IN ('resume','interview','competency','general')),
          target_ref_id TEXT NOT NULL DEFAULT '',
          rating INTEGER,
          decision TEXT NOT NULL DEFAULT 'noted' CHECK (decision IN ('approved','changes_requested','noted','overridden')),
          comment TEXT NOT NULL,
          is_private INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_mentor_assign_mentor ON mentor_assignments(mentor_id, status);
        CREATE INDEX IF NOT EXISTS idx_mentor_assign_student ON mentor_assignments(student_id, status);
        CREATE INDEX IF NOT EXISTS idx_mentor_sessions_pair ON mentor_sessions(mentor_id, student_id, scheduled_for);
        CREATE INDEX IF NOT EXISTS idx_mentor_feedback_student ON mentor_feedback(student_id, created_at);
      `);
    },
  },
  {
    version: 7,
    name: '007_coding_portfolio_and_notifications',
    up: (db) => {
      if (!hasColumn(db, 'resume_versions', 'change_summary')) {
        db.exec("ALTER TABLE resume_versions ADD COLUMN change_summary TEXT NOT NULL DEFAULT '';");
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS coding_submissions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          session_id TEXT REFERENCES interview_sessions(id) ON DELETE SET NULL,
          challenge_id TEXT NOT NULL,
          language TEXT NOT NULL,
          code TEXT NOT NULL,
          passed_count INTEGER NOT NULL DEFAULT 0,
          total_count INTEGER NOT NULL DEFAULT 0,
          hidden_passed INTEGER NOT NULL DEFAULT 0,
          hidden_total INTEGER NOT NULL DEFAULT 0,
          execution_ms INTEGER NOT NULL DEFAULT 0,
          time_complexity TEXT NOT NULL DEFAULT '',
          space_complexity TEXT NOT NULL DEFAULT '',
          quality_notes_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'evaluated',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          category TEXT NOT NULL CHECK (category IN ('learning','assessment','mentor','interview','roadmap','placement')),
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          action_url TEXT NOT NULL DEFAULT '',
          dedupe_key TEXT NOT NULL DEFAULT '',
          channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app','email_queued','email_sent','email_failed')),
          is_read INTEGER NOT NULL DEFAULT 0,
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          read_at TEXT
        );

        CREATE TABLE IF NOT EXISTS notification_preferences (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          in_app_enabled INTEGER NOT NULL DEFAULT 1,
          email_enabled INTEGER NOT NULL DEFAULT 0,
          muted_categories_json TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_coding_sub_user ON coding_submissions(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);
        CREATE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(user_id, dedupe_key);
      `);
    },
  },
  {
    version: 8,
    name: '008_ai_runs_user_quota',
    up: (db) => {
      if (!hasColumn(db, 'ai_runs', 'user_id')) {
        db.exec('ALTER TABLE ai_runs ADD COLUMN user_id TEXT;');
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_ai_runs_user_created ON ai_runs(user_id, created_at);');
    },
  },
  {
    version: 9,
    name: '009_verified_employability_passport',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS passports (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          handle TEXT NOT NULL UNIQUE,
          headline TEXT NOT NULL DEFAULT '',
          target_role TEXT NOT NULL DEFAULT '',
          bio TEXT NOT NULL DEFAULT '',
          visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private','unlisted')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS passport_skills (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          skill_name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'technical',
          status TEXT NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed','assessed','evidence_supported','independently_verified','expired')),
          confidence_score REAL NOT NULL DEFAULT 0.0,
          last_assessed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS passport_evidence (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          skill_id TEXT REFERENCES passport_skills(id) ON DELETE SET NULL,
          assessment_type TEXT NOT NULL,
          score REAL NOT NULL DEFAULT 0.0,
          rubric_json TEXT NOT NULL DEFAULT '{}',
          evidence_artifacts_json TEXT NOT NULL DEFAULT '[]',
          verifier_type TEXT NOT NULL DEFAULT 'ai_rubric',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS passport_projects (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          repo_url TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          commit_count INTEGER NOT NULL DEFAULT 0,
          tech_stack_json TEXT NOT NULL DEFAULT '[]',
          defence_status TEXT NOT NULL DEFAULT 'untested' CHECK (defence_status IN ('untested','defended','flagged')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS passport_shares (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          recipient_email TEXT NOT NULL DEFAULT '',
          token TEXT NOT NULL UNIQUE,
          expires_at TEXT,
          sections_visible_json TEXT NOT NULL DEFAULT '["identity","skills","projects","assessments"]',
          access_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_passports_handle ON passports(handle);
        CREATE INDEX IF NOT EXISTS idx_passport_skills_pid ON passport_skills(passport_id);
        CREATE INDEX IF NOT EXISTS idx_passport_evidence_pid ON passport_evidence(passport_id);
        CREATE INDEX IF NOT EXISTS idx_passport_projects_pid ON passport_projects(passport_id);
        CREATE INDEX IF NOT EXISTS idx_passport_shares_token ON passport_shares(token);
      `);
    },
  },
  {
    version: 10,
    name: '010_passport_provenance_and_sync',
    up: (db) => {
      for (const col of [
        ['profile_customized', 'INTEGER NOT NULL DEFAULT 0'],
        [
          'sections_visibility_json',
          'TEXT NOT NULL DEFAULT \'["identity","skills","projects","assessments","experience"]\'',
        ],
      ] as const) {
        if (!hasColumn(db, 'passports', col[0])) {
          db.exec(`ALTER TABLE passports ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['source_key', 'TEXT'],
        ['skill_id', 'TEXT'],
        ['evidence_method', "TEXT NOT NULL DEFAULT 'manual'"],
        ['source_ref', "TEXT NOT NULL DEFAULT ''"],
        ['verifier_source', "TEXT NOT NULL DEFAULT ''"],
        ['evidence_summary', "TEXT NOT NULL DEFAULT ''"],
      ] as const) {
        if (!hasColumn(db, 'passport_skills', col[0])) {
          db.exec(`ALTER TABLE passport_skills ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['source_key', 'TEXT'],
        ['source_type', "TEXT NOT NULL DEFAULT 'manual'"],
        ['source_ref', "TEXT NOT NULL DEFAULT ''"],
        ['date_range', "TEXT NOT NULL DEFAULT ''"],
        ['verified_github', 'INTEGER NOT NULL DEFAULT 0'],
        ['github_metadata_json', "TEXT NOT NULL DEFAULT '{}'"],
      ] as const) {
        if (!hasColumn(db, 'passport_projects', col[0])) {
          db.exec(`ALTER TABLE passport_projects ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['source_key', 'TEXT'],
        ['title', "TEXT NOT NULL DEFAULT ''"],
        ['max_score', 'REAL NOT NULL DEFAULT 100.0'],
        ['status', "TEXT NOT NULL DEFAULT 'completed'"],
        ['source_table', "TEXT NOT NULL DEFAULT ''"],
        ['source_ref', "TEXT NOT NULL DEFAULT ''"],
        ['assessment_method', "TEXT NOT NULL DEFAULT ''"],
        ['confidence_level', "TEXT NOT NULL DEFAULT 'medium'"],
        ['assessed_at', 'TEXT'],
      ] as const) {
        if (!hasColumn(db, 'passport_evidence', col[0])) {
          db.exec(`ALTER TABLE passport_evidence ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      if (!hasColumn(db, 'passport_shares', 'revoked_at')) {
        db.exec('ALTER TABLE passport_shares ADD COLUMN revoked_at TEXT;');
      }

      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_passport_skills_source
          ON passport_skills(passport_id, source_key) WHERE source_key IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_passport_projects_source
          ON passport_projects(passport_id, source_key) WHERE source_key IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_passport_evidence_source
          ON passport_evidence(passport_id, source_key) WHERE source_key IS NOT NULL;
      `);
    },
  },
  {
    version: 11,
    name: '011_vep_3_role_credentials_and_verification',
    up: (db) => {
      for (const col of [
        ['specialization', "TEXT NOT NULL DEFAULT ''"],
        ['photo_data_url', "TEXT NOT NULL DEFAULT ''"],
        ['primary_role_id', 'TEXT'],
        ['credential_id', 'TEXT'],
        ['credential_status', "TEXT NOT NULL DEFAULT 'active'"],
        ['issued_at', "TEXT NOT NULL DEFAULT ''"],
        ['expires_at', 'TEXT'],
        ['revoked_at', 'TEXT'],
        ['revocation_reason', "TEXT NOT NULL DEFAULT ''"],
        ['version_no', 'INTEGER NOT NULL DEFAULT 1'],
      ] as const) {
        if (!hasColumn(db, 'passports', col[0])) {
          db.exec(`ALTER TABLE passports ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['token_hash', 'TEXT'],
        ['label', "TEXT NOT NULL DEFAULT ''"],
      ] as const) {
        if (!hasColumn(db, 'passport_shares', col[0])) {
          db.exec(`ALTER TABLE passport_shares ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['institution_id', 'TEXT'],
        ['is_custom', 'INTEGER NOT NULL DEFAULT 0'],
      ] as const) {
        if (!hasColumn(db, 'roles', col[0])) {
          db.exec(`ALTER TABLE roles ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS passport_role_profiles (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          credential_id TEXT NOT NULL UNIQUE,
          role_title TEXT NOT NULL,
          specialization TEXT NOT NULL DEFAULT '',
          is_primary INTEGER NOT NULL DEFAULT 0,
          readiness_score REAL,
          evidence_coverage_pct INTEGER NOT NULL DEFAULT 0,
          confidence_band TEXT NOT NULL DEFAULT 'insufficient',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','updated','expired','revoked')),
          issued_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_assessed_at TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(passport_id, role_id)
        );

        CREATE TABLE IF NOT EXISTS passport_credential_versions (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          role_profile_id TEXT REFERENCES passport_role_profiles(id) ON DELETE CASCADE,
          credential_id TEXT NOT NULL,
          version_no INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('active','updated','expired','revoked')),
          readiness_score REAL,
          verified_skills_count INTEGER NOT NULL DEFAULT 0,
          evidence_count INTEGER NOT NULL DEFAULT 0,
          summary_note TEXT NOT NULL DEFAULT '',
          snapshot_hash TEXT NOT NULL DEFAULT '',
          issued_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS passport_access_logs (
          id TEXT PRIMARY KEY,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          credential_id TEXT NOT NULL DEFAULT '',
          share_id TEXT REFERENCES passport_shares(id) ON DELETE SET NULL,
          access_channel TEXT NOT NULL CHECK (access_channel IN ('public_handle','credential_verify','share_token','employer_portal')),
          viewer_org TEXT NOT NULL DEFAULT '',
          viewer_ip_hash TEXT NOT NULL DEFAULT '',
          outcome TEXT NOT NULL CHECK (outcome IN ('granted','denied_private','denied_unlisted','denied_revoked','denied_expired','not_found')),
          accessed_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS employer_invitations (
          id TEXT PRIMARY KEY,
          employer_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          employer_org TEXT NOT NULL,
          candidate_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
          role_id TEXT REFERENCES roles(id) ON DELETE SET NULL,
          role_title TEXT NOT NULL DEFAULT '',
          message TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_passports_credential_id
          ON passports(credential_id) WHERE credential_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_passport_shares_hash ON passport_shares(token_hash);
        CREATE INDEX IF NOT EXISTS idx_roles_inst ON roles(institution_id);
        CREATE INDEX IF NOT EXISTS idx_prp_passport ON passport_role_profiles(passport_id, is_primary);
        CREATE INDEX IF NOT EXISTS idx_prp_user ON passport_role_profiles(user_id);
        CREATE INDEX IF NOT EXISTS idx_pcv_passport ON passport_credential_versions(passport_id, issued_at);
        CREATE INDEX IF NOT EXISTS idx_pal_passport ON passport_access_logs(passport_id, accessed_at);
        CREATE INDEX IF NOT EXISTS idx_emp_inv_cand ON employer_invitations(candidate_user_id, status);
      `);
    },
  },
  {
    version: 12,
    name: '012_interview_intelligence_2',
    up: (db) => {
      for (const col of [
        ['interviewer_personality', "TEXT NOT NULL DEFAULT 'friendly'"],
        ['telemetry_consent_json', "TEXT NOT NULL DEFAULT '{}'"],
        ['privacy_mode', "TEXT NOT NULL DEFAULT 'standard'"],
        ['calibration_summary_json', "TEXT NOT NULL DEFAULT '{}'"],
      ] as const) {
        if (!hasColumn(db, 'interview_sessions', col[0])) {
          db.exec(`ALTER TABLE interview_sessions ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      for (const col of [
        ['interviewer_ack', "TEXT NOT NULL DEFAULT ''"],
        ['delivery_metrics_json', "TEXT NOT NULL DEFAULT '{}'"],
        ['visual_summary_json', "TEXT NOT NULL DEFAULT '{}'"],
      ] as const) {
        if (!hasColumn(db, 'turns', col[0])) {
          db.exec(`ALTER TABLE turns ADD COLUMN ${col[0]} ${col[1]};`);
        }
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS interview_visual_observations (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
          turn_id TEXT REFERENCES turns(id) ON DELETE CASCADE,
          timestamp_ms INTEGER NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          category TEXT NOT NULL,
          pattern_label TEXT NOT NULL DEFAULT '',
          confidence REAL NOT NULL DEFAULT 0,
          head_yaw REAL,
          head_pitch REAL,
          head_roll REAL,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS interview_integrity_events (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
          turn_id TEXT REFERENCES turns(id) ON DELETE CASCADE,
          event_type TEXT NOT NULL,
          severity TEXT NOT NULL DEFAULT 'info',
          label TEXT NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          occurred_at_ms INTEGER NOT NULL DEFAULT 0,
          details_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS interview_telemetry_summary (
          session_id TEXT PRIMARY KEY REFERENCES interview_sessions(id) ON DELETE CASCADE,
          calibration_json TEXT NOT NULL DEFAULT '{}',
          visual_summary_json TEXT NOT NULL DEFAULT '{}',
          speech_summary_json TEXT NOT NULL DEFAULT '{}',
          integrity_summary_json TEXT NOT NULL DEFAULT '{}',
          privacy_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_ivo_session ON interview_visual_observations(session_id, timestamp_ms);
        CREATE INDEX IF NOT EXISTS idx_iie_session ON interview_integrity_events(session_id, occurred_at_ms);
      `);
    },
  },
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    (
      db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>
    ).map((r) => r.version)
  );

  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    db.exec('BEGIN');
    try {
      m.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        m.version,
        m.name
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
