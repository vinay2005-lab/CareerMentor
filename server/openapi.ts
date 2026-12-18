export function buildOpenApiSpec() {
  const bearerSecurity = [{ bearerAuth: [] }];

  return {
    openapi: '3.0.3',
    info: {
      title: 'CareerMentor 2.0 API',
      version: '2.0.0',
      description:
        'Verified career intelligence, adaptive roadmaps, grounded resume optimization, multi-language coding sandbox, conversational mock interviews, mentor workflows, and multi-tenant placement analytics.',
    },
    servers: [{ url: '/api', description: 'Same-origin API base path' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'SessionToken',
        },
      },
    },
    paths: {
      '/live': {
        get: {
          summary: 'Liveness probe',
          responses: { '200': { description: 'Process is live with uptime metadata' } },
        },
      },
      '/health': {
        get: {
          summary: 'Health check with database connectivity verification',
          responses: { '200': { description: 'Service healthy' }, '503': { description: 'DB unavailable' } },
        },
      },
      '/ready': {
        get: {
          summary: 'Readiness probe for container orchestration',
          responses: { '200': { description: 'Ready to accept traffic' }, '503': { description: 'Not ready' } },
        },
      },
      '/observability': {
        get: {
          summary: 'Operational telemetry snapshot (staff/admin only)',
          security: bearerSecurity,
          responses: { '200': { description: 'SLOs, safe counts, WS count, AI 24h quota status' } },
        },
      },
      '/ai/quota': {
        get: {
          summary: 'Current user and global 24-hour AI quota summary',
          security: bearerSecurity,
          responses: { '200': { description: 'Quota metrics' } },
        },
      },
      '/auth/register': {
        post: {
          summary: 'Register candidate account',
          responses: { '201': { description: 'Registered and authenticated' } },
        },
      },
      '/auth/login': {
        post: {
          summary: 'Sign in with email & password',
          responses: { '200': { description: 'Authenticated' } },
        },
      },
      '/auth/me': {
        get: {
          summary: 'Get authenticated user profile, consents, journey state, and resume bundle',
          security: bearerSecurity,
          responses: { '200': { description: 'Candidate session snapshot' } },
        },
      },
      '/auth/claim-staff': {
        post: {
          summary: 'Claim or verify staff access (mentor, placement_officer, institution_admin)',
          security: bearerSecurity,
          responses: { '200': { description: 'Updated staff role' } },
        },
      },
      '/profile': {
        put: {
          summary: 'Save target role, company preferences, and optional JD text (Stage S2)',
          security: bearerSecurity,
          responses: { '200': { description: 'Profile saved' } },
        },
      },
      '/github/verify': {
        post: {
          summary: 'Verify GitHub public repository Proof-of-Work',
          security: bearerSecurity,
          responses: { '200': { description: 'GitHub languages and commit check recorded' } },
        },
      },
      '/resumes': {
        post: {
          summary: 'Upload & parse PDF/DOCX/TXT resume (Stage S3)',
          security: bearerSecurity,
          responses: { '201': { description: 'Parsed resume bundle and auto role-fit score' } },
        },
      },
      '/resumes/{id}/edit': {
        put: {
          summary: 'Create new versioned resume edit with optional changeSummary',
          security: bearerSecurity,
          responses: { '200': { description: 'New version saved' } },
        },
      },
      '/resumes/{id}/score': {
        post: {
          summary: 'Run deterministic + Gemini Role-Fit scorecard',
          security: bearerSecurity,
          responses: { '200': { description: 'Scored resume bundle' } },
        },
      },
      '/resumes/{id}/compare': {
        get: {
          summary: 'Compare any two resume versions side-by-side with field diffs',
          security: bearerSecurity,
          responses: { '200': { description: 'Version comparison diff payload' } },
        },
      },
      '/resumes/{id}/versions/{versionId}/restore': {
        post: {
          summary: 'Restore an earlier resume version cleanly as a new version',
          security: bearerSecurity,
          responses: { '200': { description: 'Restored resume bundle' } },
        },
      },
      '/resumes/{id}/export-docx': {
        get: {
          summary: 'Download active resume version as standards-compliant OOXML .docx',
          security: bearerSecurity,
          responses: { '200': { description: 'DOCX binary download' } },
        },
      },
      '/dashboard/overview': {
        get: {
          summary: 'Unified readiness dashboard separating Resume Quality vs Verified Technical Mastery',
          security: bearerSecurity,
          responses: { '200': { description: 'Dashboard summary payload' } },
        },
      },
      '/intelligence/profile': {
        get: {
          summary: 'Unified Career Intelligence graph with evidence sources & inconsistency detection',
          security: bearerSecurity,
          responses: { '200': { description: 'Career Intelligence profile' } },
        },
      },
      '/intelligence/explanations': {
        get: {
          summary: 'List recent explainable assessment scorecards',
          security: bearerSecurity,
          responses: { '200': { description: 'Assessment explanations' } },
        },
      },
      '/intelligence/disputes': {
        post: {
          summary: 'Submit candidate dispute / re-evaluation request on an assessment explanation',
          security: bearerSecurity,
          responses: { '201': { description: 'Dispute created' } },
        },
      },
      '/intelligence/disputes/{id}/resolve': {
        post: {
          summary: 'Resolve candidate assessment dispute (mentor/staff only)',
          security: bearerSecurity,
          responses: { '200': { description: 'Dispute resolved' } },
        },
      },
      '/roadmap': {
        get: {
          summary: 'Fetch personalized multi-week adaptive preparation roadmap',
          security: bearerSecurity,
          responses: { '200': { description: 'Adaptive roadmap and activities' } },
        },
      },
      '/roadmap/generate': {
        post: {
          summary: 'Generate or rebalance adaptive roadmap by hours/week & target weeks',
          security: bearerSecurity,
          responses: { '200': { description: 'Updated adaptive roadmap' } },
        },
      },
      '/roadmap/activities/{id}/complete': {
        post: {
          summary: 'Toggle roadmap activity completion',
          security: bearerSecurity,
          responses: { '200': { description: 'Activity status updated' } },
        },
      },
      '/roadmap/activities/{id}/submit': {
        post: {
          summary: 'Submit assignment notes for a roadmap activity',
          security: bearerSecurity,
          responses: { '200': { description: 'Submission recorded' } },
        },
      },
      '/company-intelligence': {
        get: {
          summary: 'Get company-specific interview blueprint & JD alignment matrix',
          security: bearerSecurity,
          responses: { '200': { description: 'Company intelligence matrix' } },
        },
      },
      '/company-intelligence/analyze': {
        post: {
          summary: 'Analyze target company & JD alignment profile',
          security: bearerSecurity,
          responses: { '200': { description: 'Generated matrix' } },
        },
      },
      '/coding/challenges': {
        get: {
          summary: 'List coding sandbox challenges and supported languages',
          security: bearerSecurity,
          responses: { '200': { description: 'Challenge catalog' } },
        },
      },
      '/coding/submit': {
        post: {
          summary: 'Execute and grade multi-language code submission (Python, JS, TS, C, C++, SQL, Java status)',
          security: bearerSecurity,
          responses: { '201': { description: 'Execution report with hidden test count & complexity' } },
        },
      },
      '/coding/submissions': {
        get: {
          summary: 'List user coding sandbox submissions',
          security: bearerSecurity,
          responses: { '200': { description: 'Submission history' } },
        },
      },
      '/sessions': {
        post: {
          summary: 'Create multi-round mock interview session with <2s Round 1 scheduling (Stage S8)',
          security: bearerSecurity,
          responses: { '201': { description: 'Created session and opening turn' } },
        },
      },
      '/sessions/{id}/turns/{turnId}/answer': {
        post: {
          summary: 'Submit spoken/text/coding turn answer for 6-dimension evaluation',
          security: bearerSecurity,
          responses: { '200': { description: 'Turn score and next turn or round completion' } },
        },
      },
      '/sessions/{id}/report': {
        post: {
          summary: 'Generate post-interview debrief report and improvement plan (Stage S10)',
          security: bearerSecurity,
          responses: { '201': { description: 'Report generated' } },
        },
      },
      '/portfolio': {
        get: {
          summary: 'Verified Career Portfolio combining skills, coding, GitHub PoW disclaimer, and milestones',
          security: bearerSecurity,
          responses: { '200': { description: 'Portfolio snapshot' } },
        },
      },
      '/institutions': {
        post: {
          summary: 'Create or configure tenant institution workspace',
          security: bearerSecurity,
          responses: { '201': { description: 'Institution workspace created' } },
        },
      },
      '/institutions/current': {
        get: {
          summary: 'Get current institution, departments, academic years, batches, and enrollments',
          security: bearerSecurity,
          responses: { '200': { description: 'Institution details' } },
        },
      },
      '/institutions/invitations': {
        post: {
          summary: 'Issue institution invite code for student, mentor, or staff',
          security: bearerSecurity,
          responses: { '201': { description: 'Invitation issued' } },
        },
      },
      '/institutions/accept-invite': {
        post: {
          summary: 'Accept an institution invitation code',
          security: bearerSecurity,
          responses: { '200': { description: 'Enrolled into institution' } },
        },
      },
      '/institutions/analytics/export': {
        get: {
          summary: 'Export institution cohort CSV report (formula-safe escaping)',
          security: bearerSecurity,
          responses: { '200': { description: 'CSV export' } },
        },
      },
      '/mentor/profile': {
        get: {
          summary: 'Get mentor profile',
          security: bearerSecurity,
          responses: { '200': { description: 'Mentor profile' } },
        },
        put: {
          summary: 'Update mentor profile, specialties, and availability',
          security: bearerSecurity,
          responses: { '200': { description: 'Updated profile' } },
        },
      },
      '/mentor/students': {
        get: {
          summary: 'List assigned mentees with readiness summary',
          security: bearerSecurity,
          responses: { '200': { description: 'Assigned students' } },
        },
      },
      '/mentor/students/{studentId}/brief': {
        get: {
          summary: 'View student preparation brief, skills, interviews, and mentor feedback history',
          security: bearerSecurity,
          responses: { '200': { description: 'Student preparation brief' } },
        },
      },
      '/mentor/sessions': {
        post: {
          summary: 'Schedule 1-on-1 mentor coaching session',
          security: bearerSecurity,
          responses: { '201': { description: 'Session scheduled' } },
        },
      },
      '/mentor/feedback': {
        post: {
          summary: 'Submit mentor feedback, competency calibration rating, optional private note, and roadmap task',
          security: bearerSecurity,
          responses: { '201': { description: 'Feedback recorded' } },
        },
      },
      '/mentor/my-feedback': {
        get: {
          summary: 'Candidate view of assigned mentor, sessions, and non-private feedback only',
          security: bearerSecurity,
          responses: { '200': { description: 'Public mentor feedback and sessions' } },
        },
      },
      '/notifications': {
        get: {
          summary: 'List in-app notifications and unread count',
          security: bearerSecurity,
          responses: { '200': { description: 'Notifications feed' } },
        },
      },
      '/notifications/preferences': {
        get: {
          summary: 'Get notification delivery preferences',
          security: bearerSecurity,
          responses: { '200': { description: 'Preferences' } },
        },
        put: {
          summary: 'Update in-app/email delivery and muted categories',
          security: bearerSecurity,
          responses: { '200': { description: 'Preferences saved' } },
        },
      },
      '/cohort/analytics': {
        get: {
          summary: 'Placement officer / institution admin cohort analytics and department benchmarks',
          security: bearerSecurity,
          responses: { '200': { description: 'Cohort analytics snapshot' } },
        },
      },
    },
  };
}
