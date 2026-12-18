import React, { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { sql as sqlLang } from '@codemirror/lang-sql';
import { type QueryExecResult } from 'sql.js';
import { CheckCircle2, Code2, Cpu, Database, Play, RotateCcw, Terminal, XCircle } from 'lucide-react';
import { apiFetch } from '../api';
import type {
  CodingChallengeMeta,
  CodingLanguage,
  CodingSubmissionResult,
  RoundType,
  SandboxResultPayload,
} from '../types';
import type { ThemeId } from '../theme';
import { stripTypeScriptTypes } from '../utils/sandboxHelpers';

interface LiveCodingSandboxProps {
  roleCategory?: string;
  roundType: RoundType;
  currentTurnId: string;
  sessionId?: string;
  questionText?: string;
  questionType?: string;
  theme: ThemeId;
  onResultChange: (result: SandboxResultPayload | null) => void;
}

interface JsTestCase {
  name: string;
  callExpr: string;
  expectedJson: string;
}

interface JsChallenge {
  id: string;
  mode: 'javascript';
  title: string;
  prompt: string;
  fnName: string;
  starterCode: string;
  tests: JsTestCase[];
}

interface SqlTestCase {
  name: string;
  checkDescription: string;
  expectedRowCount: number;
  expectedFirstRowValues?: Array<string | number>;
  requiredColumns?: string[];
}

interface SqlChallenge {
  id: string;
  mode: 'sql';
  title: string;
  prompt: string;
  schemaSummary: string;
  seedSql: string;
  starterCode: string;
  tests: SqlTestCase[];
}

type ChallengeSpec = JsChallenge | SqlChallenge;

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'js_dedup_preserve',
    mode: 'javascript',
    title: 'Deduplicate IDs Preserving First-Seen Order',
    prompt:
      'Implement deduplicatePreserveOrder(ids) returning a new array with duplicate values removed while preserving the exact first-seen order in O(n) time.',
    fnName: 'deduplicatePreserveOrder',
    starterCode: `function deduplicatePreserveOrder(ids) {
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}`,
    tests: [
      {
        name: 'Preserves first-seen ordering across duplicates',
        callExpr: 'deduplicatePreserveOrder(["u2", "u1", "u2", "u3", "u1"])',
        expectedJson: JSON.stringify(['u2', 'u1', 'u3']),
      },
      {
        name: 'Handles numeric IDs cleanly',
        callExpr: 'deduplicatePreserveOrder([5, 3, 5, 2, 3, 9])',
        expectedJson: JSON.stringify([5, 3, 2, 9]),
      },
      {
        name: 'Handles empty array',
        callExpr: 'deduplicatePreserveOrder([])',
        expectedJson: JSON.stringify([]),
      },
    ],
  },
  {
    id: 'js_two_sum',
    mode: 'javascript',
    title: 'Two-Sum Target Pair Indices (Linear Hash Map)',
    prompt:
      'Implement twoSum(nums, target) returning the two distinct 0-based indices [i, j] (i < j) whose values add up to target, or [] if no pair exists.',
    fnName: 'twoSum',
    starterCode: `function twoSum(nums, target) {
  const indexByVal = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (indexByVal.has(need)) {
      return [indexByVal.get(need), i];
    }
    indexByVal.set(nums[i], i);
  }
  return [];
}`,
    tests: [
      {
        name: 'Finds target pair in unsorted array',
        callExpr: 'twoSum([11, 2, 15, 7], 9)',
        expectedJson: JSON.stringify([1, 3]),
      },
      {
        name: 'Handles duplicate numbers without reusing same index',
        callExpr: 'twoSum([3, 3], 6)',
        expectedJson: JSON.stringify([0, 1]),
      },
      {
        name: 'Returns empty array when no pair sums to target',
        callExpr: 'twoSum([1, 4, 9], 20)',
        expectedJson: JSON.stringify([]),
      },
    ],
  },
  {
    id: 'js_rate_limiter',
    mode: 'javascript',
    title: 'Sliding-Window API Rate Limiter',
    prompt:
      'Implement allowRequests(timestamps, limit, windowSec) returning an array of booleans for each sorted timestamp (seconds). Allow at most `limit` requests within `[t - windowSec + 1, t]`; rejected requests do not enter the accepted window.',
    fnName: 'allowRequests',
    starterCode: `function allowRequests(timestamps, limit, windowSec) {
  const accepted = [];
  const results = [];
  for (const t of timestamps) {
    // Evict timestamps outside [t - windowSec + 1, t]
    while (accepted.length > 0 && accepted[0] <= t - windowSec) {
      accepted.shift();
    }
    if (accepted.length < limit) {
      accepted.push(t);
      results.push(true);
    } else {
      results.push(false);
    }
  }
  return results;
}`,
    tests: [
      {
        name: 'Standard burst within 10s window',
        callExpr: 'allowRequests([1, 2, 3, 4], 2, 10)',
        expectedJson: JSON.stringify([true, true, false, false]),
      },
      {
        name: 'Window boundary rollover allows 11th second',
        callExpr: 'allowRequests([1, 2, 11, 12], 2, 10)',
        expectedJson: JSON.stringify([true, true, true, true]),
      },
      {
        name: 'Rejected hits must not block future valid slots',
        callExpr: 'allowRequests([0, 0, 0, 5, 10], 2, 10)',
        expectedJson: JSON.stringify([true, true, false, false, true]),
      },
      {
        name: 'Empty input returns empty array',
        callExpr: 'allowRequests([], 3, 5)',
        expectedJson: JSON.stringify([]),
      },
    ],
  },
  {
    id: 'js_log_aggregator',
    mode: 'javascript',
    title: 'Production Error-Spike Root Cause Aggregator',
    prompt:
      'Implement topErrorServices(logs, minLatencyMs) receiving `{ service, status, latencyMs }[]`. Filter rows where `status >= 500 && latencyMs >= minLatencyMs`, count occurrences per service, and return top 2 sorted by descending count then alphabetically by service name: `[{ service, count }]`.',
    fnName: 'topErrorServices',
    starterCode: `function topErrorServices(logs, minLatencyMs) {
  const counts = new Map();
  for (const entry of logs) {
    if (entry.status >= 500 && entry.latencyMs >= minLatencyMs) {
      counts.set(entry.service, (counts.get(entry.service) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([service, count]) => ({ service, count }))
    .sort((a, b) => (b.count - a.count) || a.service.localeCompare(b.service))
    .slice(0, 2);
}`,
    tests: [
      {
        name: 'Aggregates 5xx slow requests above threshold',
        callExpr:
          'topErrorServices([{service:"auth",status:503,latencyMs:420},{service:"billing",status:500,latencyMs:510},{service:"auth",status:502,latencyMs:600},{service:"auth",status:200,latencyMs:900}], 300)',
        expectedJson: JSON.stringify([
          { service: 'auth', count: 2 },
          { service: 'billing', count: 1 },
        ]),
      },
      {
        name: 'Tie-breaks alphabetically by service name',
        callExpr:
          'topErrorServices([{service:"zeta",status:500,latencyMs:200},{service:"alpha",status:504,latencyMs:250}], 100)',
        expectedJson: JSON.stringify([
          { service: 'alpha', count: 1 },
          { service: 'zeta', count: 1 },
        ]),
      },
      {
        name: 'Caps output at top 2 services',
        callExpr:
          'topErrorServices([{service:"s1",status:500,latencyMs:300},{service:"s2",status:500,latencyMs:300},{service:"s3",status:500,latencyMs:300},{service:"s2",status:500,latencyMs:300}], 200)',
        expectedJson: JSON.stringify([
          { service: 's2', count: 2 },
          { service: 's1', count: 1 },
        ]),
      },
      {
        name: 'Ignores 4xx client errors and fast 5xx',
        callExpr:
          'topErrorServices([{service:"edge",status:404,latencyMs:800},{service:"edge",status:500,latencyMs:50}], 200)',
        expectedJson: JSON.stringify([]),
      },
    ],
  },
  {
    id: 'sql_revenue_cohort',
    mode: 'sql',
    title: 'SQL: Top Active Enterprise Accounts by Net Revenue',
    prompt:
      'Write a single SELECT query returning `company, total_spend` for customers with `tier = "enterprise"` whose COMPLETED orders (`status = "paid"`) exceed 1000, ordered by `total_spend` descending.',
    schemaSummary:
      'customers(id, company, tier) · orders(id, customer_id, amount, status)',
    seedSql: `
      CREATE TABLE customers (id INTEGER PRIMARY KEY, company TEXT, tier TEXT);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER, amount INTEGER, status TEXT);
      INSERT INTO customers VALUES
        (1, 'Apex Systems', 'enterprise'),
        (2, 'Orbit Labs', 'starter'),
        (3, 'Kinetix Cloud', 'enterprise'),
        (4, 'Nova Retail', 'enterprise');
      INSERT INTO orders VALUES
        (101, 1, 900, 'paid'),
        (102, 1, 750, 'paid'),
        (103, 1, 400, 'refunded'),
        (104, 2, 3000, 'paid'),
        (105, 3, 2400, 'paid'),
        (106, 4, 800, 'paid');
    `,
    starterCode: `SELECT c.company, SUM(o.amount) AS total_spend
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE c.tier = 'enterprise' AND o.status = 'paid'
GROUP BY c.id, c.company
HAVING SUM(o.amount) > 1000
ORDER BY total_spend DESC;`,
    tests: [
      {
        name: 'Excludes starter tier & refunded/low-spend rows',
        checkDescription: 'Returns exactly 2 qualifying enterprise accounts',
        expectedRowCount: 2,
      },
      {
        name: 'Highest spend first (Kinetix Cloud: 2400)',
        checkDescription: 'Row 1 matches ["Kinetix Cloud", 2400]',
        expectedRowCount: 2,
        expectedFirstRowValues: ['Kinetix Cloud', 2400],
      },
      {
        name: 'Correct output column projection',
        checkDescription: 'Includes company and total_spend columns',
        expectedRowCount: 2,
        requiredColumns: ['company', 'total_spend'],
      },
    ],
  },
  {
    id: 'sql_slo_latency',
    mode: 'sql',
    title: 'SQL: Service Error & Latency SLO Breach Audit',
    prompt:
      'Query `api_metrics(service, status, latency_ms)` to return `service, breach_count` for services with at least 2 slow/failing requests (`status >= 500 OR latency_ms > 500`), ordered by `breach_count` DESC, `service` ASC.',
    schemaSummary: 'api_metrics(id, service, status, latency_ms)',
    seedSql: `
      CREATE TABLE api_metrics (id INTEGER PRIMARY KEY, service TEXT, status INTEGER, latency_ms INTEGER);
      INSERT INTO api_metrics VALUES
        (1, 'payments', 502, 410),
        (2, 'payments', 200, 680),
        (3, 'payments', 200, 120),
        (4, 'checkout', 500, 900),
        (5, 'checkout', 503, 720),
        (6, 'checkout', 504, 810),
        (7, 'search', 200, 550),
        (8, 'search', 200, 140);
    `,
    starterCode: `SELECT service, COUNT(*) AS breach_count
FROM api_metrics
WHERE status >= 500 OR latency_ms > 500
GROUP BY service
HAVING COUNT(*) >= 2
ORDER BY breach_count DESC, service ASC;`,
    tests: [
      {
        name: 'Filters out single-breach services like search',
        checkDescription: 'Returns 2 breaching services (checkout & payments)',
        expectedRowCount: 2,
      },
      {
        name: 'Orders checkout (3 breaches) ahead of payments',
        checkDescription: 'Row 1 matches ["checkout", 3]',
        expectedRowCount: 2,
        expectedFirstRowValues: ['checkout', 3],
      },
      {
        name: 'Includes expected columns',
        checkDescription: 'Includes service and breach_count columns',
        expectedRowCount: 2,
        requiredColumns: ['service', 'breach_count'],
      },
    ],
  },
];

interface TestRunDisplay {
  passed: number;
  total: number;
  elapsedMs: number;
  error?: string;
  sqlPreview?: QueryExecResult | null;
  cases: Array<{ name: string; ok: boolean; detail: string }>;
}

export const LiveCodingSandbox: React.FC<LiveCodingSandboxProps> = ({
  roleCategory,
  roundType,
  currentTurnId,
  sessionId,
  questionText,
  questionType,
  theme,
  onResultChange,
}) => {
  const defaultChallengeId = useMemo(() => {
    const q = (questionText ?? '').toLowerCase();
    if (questionType === 'sql' || /\b(sql|select|group by|having|join|customers|orders|query)\b/.test(q)) {
      return q.includes('breach') || q.includes('latency') || roundType === 'R3'
        ? 'sql_slo_latency'
        : 'sql_revenue_cohort';
    }
    if (q.includes('duplicate') || q.includes('dedup')) return 'js_dedup_preserve';
    if (q.includes('two') && (q.includes('sum') || q.includes('target') || q.includes('indic'))) {
      return 'js_two_sum';
    }
    if (q.includes('rate limit') || q.includes('throttle') || q.includes('window')) {
      return 'js_rate_limiter';
    }
    const cat = (roleCategory ?? '').toLowerCase();
    if (cat.includes('data') || cat.includes('ai')) {
      return roundType === 'R3' ? 'sql_slo_latency' : 'sql_revenue_cohort';
    }
    return roundType === 'R3' ? 'js_log_aggregator' : 'js_dedup_preserve';
  }, [roleCategory, roundType, questionText, questionType]);

  const [sandboxEngine, setSandboxEngine] = useState<'local_worker' | 'server_judge'>('local_worker');
  const [selectedId, setSelectedId] = useState<string>(defaultChallengeId);
  const challenge = useMemo(
    () => CHALLENGES.find((c) => c.id === selectedId) ?? CHALLENGES[0],
    [selectedId]
  );

  const [code, setCode] = useState<string>(challenge.starterCode);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<TestRunDisplay | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const sqlWorkerRef = useRef<Worker | null>(null);

  // Server Multi-Language Evaluated Judge state
  const [serverChallenges, setServerChallenges] = useState<CodingChallengeMeta[]>([]);
  const [serverChallengeId, setServerChallengeId] = useState<string>('');
  const [serverLang, setServerLang] = useState<CodingLanguage>('python');
  const [serverCode, setServerCode] = useState<string>('');
  const [serverSubmitting, setServerSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverResult, setServerResult] = useState<CodingSubmissionResult | null>(null);

  const activeServerChallenge = useMemo(
    () => serverChallenges.find((c) => c.id === serverChallengeId) ?? serverChallenges[0] ?? null,
    [serverChallenges, serverChallengeId]
  );

  useEffect(() => {
    if (sandboxEngine === 'server_judge' && serverChallenges.length === 0) {
      apiFetch<{ challenges: CodingChallengeMeta[] }>('/coding/challenges')
        .then((res) => {
          setServerChallenges(res.challenges);
          if (res.challenges.length > 0) {
            const first = res.challenges[0];
            setServerChallengeId(first.id);
            const firstLang = first.supportedLanguages[0] || 'python';
            setServerLang(firstLang);
            setServerCode(first.starterByLang[firstLang] ?? '');
          }
        })
        .catch((err) => {
          setServerError(err instanceof Error ? err.message : 'Unable to load multi-language lab.');
        });
    }
  }, [sandboxEngine, serverChallenges.length]);

  const handleSelectServerChallenge = (id: string) => {
    setServerChallengeId(id);
    setServerResult(null);
    setServerError(null);
    const next = serverChallenges.find((c) => c.id === id);
    if (next) {
      const nextLang = next.supportedLanguages.includes(serverLang)
        ? serverLang
        : next.supportedLanguages[0] || 'python';
      setServerLang(nextLang);
      setServerCode(next.starterByLang[nextLang] ?? '');
    }
  };

  const handleSelectServerLang = (lang: CodingLanguage) => {
    setServerLang(lang);
    setServerResult(null);
    setServerError(null);
    if (activeServerChallenge) {
      setServerCode(activeServerChallenge.starterByLang[lang] ?? '');
    }
  };

  const handleRunServerJudge = async () => {
    if (!activeServerChallenge || !serverCode.trim()) return;
    setServerSubmitting(true);
    setServerError(null);
    setServerResult(null);
    try {
      const res = await apiFetch<{ submissionId: string; result: CodingSubmissionResult }>(
        '/coding/submit',
        {
          method: 'POST',
          body: JSON.stringify({
            challengeId: activeServerChallenge.id,
            language: serverLang,
            code: serverCode,
            sessionId,
          }),
        }
      );
      setServerResult(res.result);
      if (res.result.runtimeStatus === 'executed') {
        onResultChange({
          mode: serverLang === 'sql' ? 'sql' : 'javascript',
          challengeTitle: `${activeServerChallenge.title} (${serverLang.toUpperCase()})`,
          passed: res.result.passedCount,
          total: res.result.totalCount,
          code: serverCode,
        });
      }
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setServerSubmitting(false);
    }
  };

  useEffect(() => {
    setSelectedId(defaultChallengeId);
  }, [defaultChallengeId, currentTurnId]);

  useEffect(() => {
    setCode(challenge.starterCode);
    setRunResult(null);
    onResultChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenge.id, currentTurnId]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      sqlWorkerRef.current?.terminate();
      sqlWorkerRef.current = null;
    };
  }, []);

  const runJsInWorker = (spec: JsChallenge, sourceCode: string) => {
    setRunning(true);
    setRunResult(null);
    const start = performance.now();

    workerRef.current?.terminate();

    const transpiledCode = stripTypeScriptTypes(sourceCode);

    const workerScript = `
      self.onmessage = function(e) {
        const { code, fnName, tests } = e.data;
        try {
          // Strip common TypeScript parameter/return annotations if a candidate types TS syntax
          const runnable = new Function(code + '\\nreturn typeof ' + fnName + ' === "function" ? ' + fnName + ' : null;');
          const fn = runnable();
          if (typeof fn !== 'function') {
            self.postMessage({ error: 'Define function ' + fnName + '(...) cleanly to run test cases.' });
            return;
          }
          const out = tests.map((tc) => {
            try {
              const callFn = new Function(fnName, 'return JSON.stringify(' + tc.callExpr + ');');
              const actualJson = callFn(fn);
              const ok = actualJson === tc.expectedJson;
              return {
                name: tc.name,
                ok,
                detail: ok ? 'Returned ' + actualJson : 'Expected ' + tc.expectedJson + ', got ' + actualJson
              };
            } catch (err) {
              return { name: tc.name, ok: false, detail: err && err.message ? err.message : String(err) };
            }
          });
          self.postMessage({ cases: out });
        } catch (err) {
          self.postMessage({ error: err && err.message ? err.message : 'Syntax error' });
        }
      };
    `;

    const blob = new Blob([workerScript], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    workerRef.current = worker;

    const timeoutGuard = window.setTimeout(() => {
      worker.terminate();
      workerRef.current = null;
      URL.revokeObjectURL(url);
      const elapsedMs = Math.round(performance.now() - start);
      const timedOut: TestRunDisplay = {
        passed: 0,
        total: spec.tests.length,
        elapsedMs,
        error: 'Execution aborted after 2000ms timeout guard (check for infinite loops).',
        cases: spec.tests.map((t) => ({ name: t.name, ok: false, detail: 'Timed out (>2000ms)' })),
      };
      setRunResult(timedOut);
      setRunning(false);
      onResultChange({
        mode: 'javascript',
        challengeTitle: spec.title,
        passed: 0,
        total: spec.tests.length,
        code: sourceCode,
      });
    }, 2000);

    worker.onmessage = (ev) => {
      window.clearTimeout(timeoutGuard);
      worker.terminate();
      workerRef.current = null;
      URL.revokeObjectURL(url);
      const elapsedMs = Math.round(performance.now() - start);
      const data = ev.data as {
        error?: string;
        cases?: Array<{ name: string; ok: boolean; detail: string }>;
      };

      if (data.error) {
        const failed: TestRunDisplay = {
          passed: 0,
          total: spec.tests.length,
          elapsedMs,
          error: data.error,
          cases: [],
        };
        setRunResult(failed);
        setRunning(false);
        onResultChange({
          mode: 'javascript',
          challengeTitle: spec.title,
          passed: 0,
          total: spec.tests.length,
          code: sourceCode,
        });
        return;
      }

      const cases = data.cases ?? [];
      const passed = cases.filter((c) => c.ok).length;
      const result: TestRunDisplay = {
        passed,
        total: spec.tests.length,
        elapsedMs,
        cases,
      };
      setRunResult(result);
      setRunning(false);
      onResultChange({
        mode: 'javascript',
        challengeTitle: spec.title,
        passed,
        total: spec.tests.length,
        code: sourceCode,
      });
    };

    worker.onerror = (err) => {
      window.clearTimeout(timeoutGuard);
      worker.terminate();
      workerRef.current = null;
      URL.revokeObjectURL(url);
      setRunResult({
        passed: 0,
        total: spec.tests.length,
        elapsedMs: Math.round(performance.now() - start),
        error: err.message || 'Worker runtime error.',
        cases: [],
      });
      setRunning(false);
    };

    worker.postMessage({
      code: transpiledCode,
      fnName: spec.fnName,
      tests: spec.tests,
    });
  };

  const runSqlInWasm = (spec: SqlChallenge, queryText: string) => {
    setRunning(true);
    setRunResult(null);
    const start = performance.now();

    sqlWorkerRef.current?.terminate();
    const worker = new Worker(new URL('../workers/sqlSandbox.worker.ts', import.meta.url), {
      type: 'module',
    });
    sqlWorkerRef.current = worker;

    const timeoutGuard = window.setTimeout(() => {
      worker.terminate();
      sqlWorkerRef.current = null;
      const elapsedMs = Math.round(performance.now() - start);
      const timedOut: TestRunDisplay = {
        passed: 0,
        total: spec.tests.length,
        elapsedMs,
        error: 'SQL execution aborted after 2000ms timeout guard (check for expensive recursive CTEs).',
        cases: spec.tests.map((t) => ({ name: t.name, ok: false, detail: 'Timed out (>2000ms)' })),
      };
      setRunResult(timedOut);
      setRunning(false);
      onResultChange({
        mode: 'sql',
        challengeTitle: spec.title,
        passed: 0,
        total: spec.tests.length,
        code: queryText,
      });
    }, 2000);

    worker.onmessage = (ev) => {
      window.clearTimeout(timeoutGuard);
      worker.terminate();
      sqlWorkerRef.current = null;
      const payload = ev.data as TestRunDisplay;
      setRunResult(payload);
      setRunning(false);
      onResultChange({
        mode: 'sql',
        challengeTitle: spec.title,
        passed: payload.passed,
        total: payload.total,
        code: queryText,
      });
    };

    worker.onerror = (err) => {
      window.clearTimeout(timeoutGuard);
      worker.terminate();
      sqlWorkerRef.current = null;
      setRunResult({
        passed: 0,
        total: spec.tests.length,
        elapsedMs: Math.round(performance.now() - start),
        error: err.message || 'SQL Web Worker failed to start.',
        cases: [],
      });
      setRunning(false);
    };

    worker.postMessage({
      queryText,
      seedSql: spec.seedSql,
      wasmUrl: `${window.location.origin}/sql-wasm.wasm`,
      tests: spec.tests,
    });
  };

  const handleRun = () => {
    if (challenge.mode === 'javascript') {
      runJsInWorker(challenge, code);
    } else {
      runSqlInWasm(challenge, code);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          {sandboxEngine === 'server_judge' ? (
            <Cpu className="h-4 w-4 text-blue-700" />
          ) : challenge.mode === 'sql' ? (
            <Database className="h-4 w-4 text-blue-700" />
          ) : (
            <Code2 className="h-4 w-4 text-blue-700" />
          )}
          <div>
            <div className="text-xs font-semibold text-slate-900">
              {sandboxEngine === 'server_judge'
                ? 'Multi-Language Server Judge (Python · JS · TS · C · C++ · SQL · Java)'
                : `Hands-On Execution Sandbox (${challenge.mode === 'sql' ? 'Isolated SQLite Wasm Worker · 2s Guard' : 'Isolated JS/TS Web Worker · 2s Guard'})`}
            </div>
            <div className="text-[11px] text-slate-500">
              {sandboxEngine === 'server_judge'
                ? 'Evaluates visible + hidden test suites, execution time, complexity hints, and updates Career Intelligence.'
                : 'Passing deterministic unit tests boosts your verified turn score & Skill Gap accuracy.'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setSandboxEngine('local_worker')}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              sandboxEngine === 'local_worker'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Instant Browser Worker
          </button>
          <button
            type="button"
            onClick={() => setSandboxEngine('server_judge')}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              sandboxEngine === 'server_judge'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Multi-Lang Lab (Py/C/C++/SQL)
          </button>
        </div>
      </div>

      {sandboxEngine === 'server_judge' ? (
        <div className="space-y-3.5">
          {serverError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {serverError}
            </div>
          )}

          {activeServerChallenge ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Select multi-language challenge"
                  value={activeServerChallenge.id}
                  onChange={(e) => handleSelectServerChallenge(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  {serverChallenges.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{c.difficulty.toUpperCase()}] {c.title}
                    </option>
                  ))}
                </select>

                <div className="flex flex-wrap items-center gap-1.5">
                  {activeServerChallenge.supportedLanguages.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => handleSelectServerLang(lang)}
                      className={`rounded-md border px-2 py-1 font-mono text-[11px] uppercase transition-colors ${
                        serverLang === lang
                          ? 'border-blue-700 bg-blue-700 text-white font-semibold'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{activeServerChallenge.title}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {activeServerChallenge.visibleTests.length} visible · {activeServerChallenge.hiddenCount} hidden cases
                  </span>
                </div>
                <p className="leading-relaxed">{activeServerChallenge.prompt}</p>
                {activeServerChallenge.schemaSummary && (
                  <div className="font-mono text-[11px] text-slate-500 pt-1">
                    Schema: {activeServerChallenge.schemaSummary}
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-300 bg-white">
                <CodeMirror
                  value={serverCode}
                  height="220px"
                  theme={theme === 'midnight-ink' ? 'dark' : 'light'}
                  extensions={[
                    serverLang === 'sql' ? sqlLang() : javascript({ typescript: true }),
                  ]}
                  onChange={(val) => setServerCode(val)}
                  basicSetup={{
                    lineNumbers: true,
                    foldGutter: false,
                    autocompletion: true,
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setServerCode(activeServerChallenge.starterByLang[serverLang] ?? '');
                    setServerResult(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset Starter
                </button>

                <button
                  type="button"
                  disabled={serverSubmitting}
                  onClick={() => void handleRunServerJudge()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <Play className="h-3.5 w-3.5" />
                  {serverSubmitting ? `Evaluating (${serverLang.toUpperCase()})...` : `Submit & Grade (${serverLang.toUpperCase()})`}
                </button>
              </div>

              {serverResult && (
                <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3 text-xs">
                  {serverResult.runtimeStatus === 'runtime_unavailable' ? (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 space-y-1">
                      <div className="font-semibold">
                        Runtime Adapter Unavailable ({serverResult.language.toUpperCase()})
                      </div>
                      <p className="text-[11px]">{serverResult.adapterMessage}</p>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          Passed {serverResult.passedCount}/{serverResult.totalCount} (Visible{' '}
                          {serverResult.visiblePassed}/{serverResult.visibleTotal} · Hidden{' '}
                          {serverResult.hiddenPassed}/{serverResult.hiddenTotal})
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {serverResult.executionMs} ms · {serverResult.runtimeStatus}
                        </div>
                      </div>

                      {serverResult.adapterMessage && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 font-mono text-[11px] text-red-800">
                          {serverResult.adapterMessage}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                        <div>
                          <span className="text-slate-500">Estimated Time: </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {serverResult.timeComplexity}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Estimated Space: </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {serverResult.spaceComplexity}
                          </span>
                        </div>
                      </div>

                      {serverResult.qualityNotes.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] text-slate-600 space-y-0.5">
                          {serverResult.qualityNotes.map((note, idx) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      )}

                      {serverResult.cases.length > 0 && (
                        <div className="space-y-1.5">
                          {serverResult.cases.map((c, idx) => (
                            <div
                              key={idx}
                              className={`flex items-start gap-2 rounded-md border px-2.5 py-2 ${
                                c.ok
                                  ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                                  : 'border-red-200 bg-red-50/60 text-red-900'
                              }`}
                            >
                              {c.ok ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0 mt-0.5" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5 text-red-700 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold">
                                  {c.name} {c.hidden ? '(Hidden)' : ''}
                                </div>
                                <div className="font-mono text-[11px] opacity-90 break-all">
                                  {c.detail}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="py-6 text-center text-xs text-slate-500">
              Loading multi-language coding challenges...
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600">Select Quick Worker Problem:</span>
            <select
              aria-label="Select coding or SQL challenge"
              value={challenge.id}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {CHALLENGES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.mode === 'sql' ? '[SQL] ' : '[JS] '}
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 space-y-1">
            <div className="font-semibold text-slate-900">{challenge.title}</div>
            <p className="leading-relaxed">{challenge.prompt}</p>
            {challenge.mode === 'sql' && (
              <div className="font-mono text-[11px] text-slate-500 pt-1">
                Schema: {challenge.schemaSummary}
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-300 bg-white">
            <CodeMirror
              value={code}
              height="210px"
              theme={theme === 'midnight-ink' ? 'dark' : 'light'}
              extensions={[
                challenge.mode === 'sql' ? sqlLang() : javascript({ typescript: true }),
              ]}
              onChange={(val) => setCode(val)}
              basicSetup={{
                lineNumbers: true,
                foldGutter: false,
                autocompletion: true,
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setCode(challenge.starterCode);
                setRunResult(null);
                onResultChange(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Code
            </button>

            <button
              type="button"
              disabled={running}
              onClick={handleRun}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              {running
                ? 'Executing...'
                : challenge.mode === 'sql'
                ? 'Run SQL Query & Verify'
                : 'Run Unit Tests in Worker'}
            </button>
          </div>

          {runResult && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Terminal className="h-3.5 w-3.5 text-slate-500" />
                  <span className="font-mono tabular-nums">
                    {runResult.passed} / {runResult.total} Tests Passed
                  </span>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {runResult.elapsedMs} ms
                </span>
              </div>

              {runResult.error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 font-mono text-[11px] text-red-800">
                  {runResult.error}
                </div>
              )}

              {runResult.cases.length > 0 && (
                <div className="space-y-1.5">
                  {runResult.cases.map((c, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 rounded-md border px-2.5 py-2 ${
                        c.ok
                          ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                          : 'border-red-200 bg-red-50/60 text-red-900'
                      }`}
                    >
                      {c.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-red-700 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">{c.name}</div>
                        <div className="font-mono text-[11px] opacity-90 break-all">{c.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {runResult.sqlPreview && runResult.sqlPreview.columns.length > 0 && (
                <div className="overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-[11px] font-mono">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        {runResult.sqlPreview.columns.map((col) => (
                          <th key={col} className="px-2.5 py-1.5 font-semibold">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {runResult.sqlPreview.values.slice(0, 8).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-2.5 py-1.5 text-slate-800 tabular-nums">
                              {cell === null ? 'NULL' : String(cell)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
