import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { stripTypeScriptTypes } from '../../src/utils/sandboxHelpers.ts';

const execFileAsync = promisify(execFile);

export type SupportedCodingLanguage =
  | 'javascript'
  | 'typescript'
  | 'python'
  | 'c'
  | 'cpp'
  | 'sql'
  | 'java';

export interface CodingTestCase {
  name: string;
  hidden?: boolean;
  inputJson?: string;
  callArgsJson?: string;
  expectedJson?: string;
  expectedRowCount?: number;
  expectedFirstRowJson?: string;
  requiredColumns?: string[];
}

export interface CodingChallengeSpec {
  id: string;
  title: string;
  skillId: string;
  difficulty: 'foundational' | 'intermediate' | 'hard';
  prompt: string;
  supportedLanguages: SupportedCodingLanguage[];
  fnName?: string;
  schemaSummary?: string;
  seedSql?: string;
  starterByLang: Partial<Record<SupportedCodingLanguage, string>>;
  tests: CodingTestCase[];
}

export interface EvaluatedCaseResult {
  name: string;
  hidden: boolean;
  ok: boolean;
  detail: string;
}

export interface CodingEvaluationResult {
  challengeId: string;
  challengeTitle: string;
  skillId: string;
  language: SupportedCodingLanguage;
  runtimeStatus: 'executed' | 'runtime_unavailable' | 'compile_error' | 'timeout' | 'runtime_error';
  adapterMessage?: string;
  passedCount: number;
  totalCount: number;
  visiblePassed: number;
  visibleTotal: number;
  hiddenPassed: number;
  hiddenTotal: number;
  executionMs: number;
  timeComplexity: string;
  spaceComplexity: string;
  qualityNotes: string[];
  cases: EvaluatedCaseResult[];
  sqlPreview?: { columns: string[]; rows: Array<Array<string | number | null>> } | null;
}

export const CODING_CHALLENGES: CodingChallengeSpec[] = [
  {
    id: 'algo_two_sum',
    title: 'Two-Sum Target Pair Indices',
    skillId: 'sk_ds_algo',
    difficulty: 'foundational',
    prompt:
      'Given an array of integers nums and an integer target, return the 0-based indices [i, j] (i < j) of two distinct elements summing to target, or an empty array [] if no pair exists.',
    supportedLanguages: ['python', 'javascript', 'typescript', 'c', 'cpp', 'java'],
    fnName: 'twoSum',
    starterByLang: {
      python: `def twoSum(nums, target):
    seen = {}
    for i, val in enumerate(nums):
        need = target - val
        if need in seen:
            return [seen[need], i]
        seen[val] = i
    return []`,
      javascript: `function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) {
      return [seen.get(need), i];
    }
    seen.set(nums[i], i);
  }
  return [];
}`,
      typescript: `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) {
      return [seen.get(need)!, i];
    }
    seen.set(nums[i], i);
  }
  return [];
}`,
      c: `// Return length in *outLen (2 or 0) and write indices into out[0], out[1]
void twoSum(const int* nums, int n, int target, int* out, int* outLen) {
  for (int i = 0; i < n; i++) {
    for (int j = i + 1; j < n; j++) {
      if (nums[i] + nums[j] == target) {
        out[0] = i;
        out[1] = j;
        *outLen = 2;
        return;
      }
    }
  }
  *outLen = 0;
}`,
      cpp: `#include <vector>
#include <unordered_map>
std::vector<int> twoSum(const std::vector<int>& nums, int target) {
  std::unordered_map<int, int> seen;
  for (int i = 0; i < static_cast<int>(nums.size()); i++) {
    int need = target - nums[i];
    auto it = seen.find(need);
    if (it != seen.end()) {
      return {it->second, i};
    }
    seen[nums[i]] = i;
  }
  return {};
}`,
      java: `class Solution {
  public static int[] twoSum(int[] nums, int target) {
    java.util.Map<Integer, Integer> seen = new java.util.HashMap<>();
    for (int i = 0; i < nums.length; i++) {
      int need = target - nums[i];
      if (seen.containsKey(need)) return new int[]{seen.get(need), i};
      seen.put(nums[i], i);
    }
    return new int[]{};
  }
}`,
    },
    tests: [
      {
        name: 'Finds target pair in unsorted array',
        hidden: false,
        callArgsJson: JSON.stringify([[11, 2, 15, 7], 9]),
        expectedJson: JSON.stringify([1, 3]),
      },
      {
        name: 'Handles duplicate numbers without reusing index',
        hidden: false,
        callArgsJson: JSON.stringify([[3, 3], 6]),
        expectedJson: JSON.stringify([0, 1]),
      },
      {
        name: 'Negative values summing to zero (hidden)',
        hidden: true,
        callArgsJson: JSON.stringify([[-4, 2, 9, 4], 0]),
        expectedJson: JSON.stringify([0, 3]),
      },
      {
        name: 'Returns empty when no pair matches (hidden)',
        hidden: true,
        callArgsJson: JSON.stringify([[1, 5, 10], 99]),
        expectedJson: JSON.stringify([]),
      },
    ],
  },
  {
    id: 'algo_dedup_order',
    title: 'Deduplicate Integer Array Preserving First Order',
    skillId: 'sk_ds_algo',
    difficulty: 'foundational',
    prompt:
      'Implement deduplicateOrder(nums) returning a new array with duplicate integers removed while preserving first-seen order.',
    supportedLanguages: ['python', 'javascript', 'typescript', 'c', 'cpp', 'java'],
    fnName: 'deduplicateOrder',
    starterByLang: {
      python: `def deduplicateOrder(nums):
    seen = set()
    out = []
    for n in nums:
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out`,
      javascript: `function deduplicateOrder(nums) {
  const seen = new Set();
  const out = [];
  for (const n of nums) {
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}`,
      typescript: `function deduplicateOrder(nums: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const n of nums) {
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}`,
      c: `void deduplicateOrder(const int* nums, int n, int* out, int* outLen) {
  int count = 0;
  for (int i = 0; i < n; i++) {
    int exists = 0;
    for (int j = 0; j < count; j++) {
      if (out[j] == nums[i]) { exists = 1; break; }
    }
    if (!exists) out[count++] = nums[i];
  }
  *outLen = count;
}`,
      cpp: `#include <vector>
#include <unordered_set>
std::vector<int> deduplicateOrder(const std::vector<int>& nums) {
  std::unordered_set<int> seen;
  std::vector<int> out;
  for (int n : nums) {
    if (seen.insert(n).second) out.push_back(n);
  }
  return out;
}`,
      java: `class Solution {
  public static java.util.List<Integer> deduplicateOrder(int[] nums) {
    java.util.Set<Integer> seen = new java.util.HashSet<>();
    java.util.List<Integer> out = new java.util.ArrayList<>();
    for (int n : nums) if (seen.add(n)) out.add(n);
    return out;
  }
}`,
    },
    tests: [
      {
        name: 'Preserves first-seen order across duplicates',
        hidden: false,
        callArgsJson: JSON.stringify([[5, 3, 5, 2, 3, 9]]),
        expectedJson: JSON.stringify([5, 3, 2, 9]),
      },
      {
        name: 'Handles empty array cleanly',
        hidden: false,
        callArgsJson: JSON.stringify([[]]),
        expectedJson: JSON.stringify([]),
      },
      {
        name: 'All identical elements collapse to length 1 (hidden)',
        hidden: true,
        callArgsJson: JSON.stringify([[7, 7, 7, 7]]),
        expectedJson: JSON.stringify([7]),
      },
      {
        name: 'Handles negative and zero elements cleanly (hidden)',
        hidden: true,
        callArgsJson: JSON.stringify([[0, -1, 0, 2, -1]]),
        expectedJson: JSON.stringify([0, -1, 2]),
      },
    ],
  },
  {
    id: 'sys_max_subarray',
    title: 'Maximum Contiguous Subarray Sum (Kadane / C/C++ Systems)',
    skillId: 'sk_c_embedded',
    difficulty: 'intermediate',
    prompt:
      'Given a non-empty integer array nums, return the maximum sum of any contiguous non-empty subarray.',
    supportedLanguages: ['python', 'javascript', 'typescript', 'c', 'cpp', 'java'],
    fnName: 'maxSubarraySum',
    starterByLang: {
      python: `def maxSubarraySum(nums):
    best = cur = nums[0]
    for x in nums[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best`,
      javascript: `function maxSubarraySum(nums) {
  let best = nums[0];
  let cur = nums[0];
  for (let i = 1; i < nums.length; i++) {
    cur = Math.max(nums[i], cur + nums[i]);
    best = Math.max(best, cur);
  }
  return best;
}`,
      typescript: `function maxSubarraySum(nums: number[]): number {
  let best = nums[0];
  let cur = nums[0];
  for (let i = 1; i < nums.length; i++) {
    cur = Math.max(nums[i], cur + nums[i]);
    best = Math.max(best, cur);
  }
  return best;
}`,
      c: `int maxSubarraySum(const int* nums, int n) {
  int best = nums[0];
  int cur = nums[0];
  for (int i = 1; i < n; i++) {
    cur = (nums[i] > cur + nums[i]) ? nums[i] : (cur + nums[i]);
    if (cur > best) best = cur;
  }
  return best;
}`,
      cpp: `#include <vector>
#include <algorithm>
int maxSubarraySum(const std::vector<int>& nums) {
  int best = nums[0], cur = nums[0];
  for (size_t i = 1; i < nums.size(); i++) {
    cur = std::max(nums[i], cur + nums[i]);
    best = std::max(best, cur);
  }
  return best;
}`,
      java: `class Solution {
  public static int maxSubarraySum(int[] nums) {
    int best = nums[0], cur = nums[0];
    for (int i = 1; i < nums.length; i++) {
      cur = Math.max(nums[i], cur + nums[i]);
      best = Math.max(best, cur);
    }
    return best;
  }
}`,
    },
    tests: [
      {
        name: 'Standard mixed sign signal window',
        hidden: false,
        callArgsJson: JSON.stringify([[-2, 1, -3, 4, -1, 2, 1, -5, 4]]),
        expectedJson: JSON.stringify(6),
      },
      {
        name: 'Single positive element window',
        hidden: false,
        callArgsJson: JSON.stringify([[8]]),
        expectedJson: JSON.stringify(8),
      },
      {
        name: 'All negative numbers picks least negative element (hidden)',
        hidden: true,
        callArgsJson: JSON.stringify([[-9, -3, -7, -2, -5]]),
        expectedJson: JSON.stringify(-2),
      },
      {
        name: 'Whole positive array sums cleanly (hidden)',
        hidden: true,
        callArgsJson: JSON.stringify([[5, 4, -1, 7, 8]]),
        expectedJson: JSON.stringify(23),
      },
    ],
  },
  {
    id: 'sql_enterprise_revenue',
    title: 'SQL: Enterprise Revenue & Breach Analytics',
    skillId: 'sk_sql_modeling',
    difficulty: 'intermediate',
    prompt:
      'Write a single SELECT query returning company and total_spend for enterprise customers whose paid orders exceed 1000, ordered by total_spend DESC.',
    supportedLanguages: ['sql'],
    schemaSummary: 'customers(id, company, tier) · orders(id, customer_id, amount, status)',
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
    starterByLang: {
      sql: `SELECT c.company, SUM(o.amount) AS total_spend
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE c.tier = 'enterprise' AND o.status = 'paid'
GROUP BY c.id, c.company
HAVING SUM(o.amount) > 1000
ORDER BY total_spend DESC;`,
    },
    tests: [
      {
        name: 'Filters out starter tier, refunded & low-spend accounts',
        hidden: false,
        expectedRowCount: 2,
      },
      {
        name: 'Ranks highest net spend first (Kinetix Cloud: 2400)',
        hidden: false,
        expectedRowCount: 2,
        expectedFirstRowJson: JSON.stringify(['Kinetix Cloud', 2400]),
      },
      {
        name: 'Includes exact required projection columns (hidden)',
        hidden: true,
        expectedRowCount: 2,
        requiredColumns: ['company', 'total_spend'],
      },
    ],
  },
];

function stripTsForNode(code: string): string {
  return stripTypeScriptTypes(code);
}

function analyzeComplexityAndQuality(
  code: string,
  language: SupportedCodingLanguage
): { timeComplexity: string; spaceComplexity: string; qualityNotes: string[] } {
  const lines = code.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const loopCount = (code.match(/\b(for|while)\b/g) ?? []).length;
  const usesHash = /\b(Map|Set|dict|set\(|unordered_map|unordered_set|HashMap|HashSet|\{\})\b/.test(code);
  const usesSort = /\b(sort|sorted|std::sort|Arrays\.sort)\b/.test(code);
  const nestedLoop =
    /for\s*[\s\S]{0,140}\n\s{2,}(?:for|while)\b/.test(code) ||
    /while\s*[\s\S]{0,140}\n\s{2,}(?:for|while)\b/.test(code);

  let timeComplexity = 'O(n)';
  if (language === 'sql') {
    timeComplexity = /\bJOIN\b/i.test(code) ? 'O(n log n) join + group aggregation' : 'O(n) table scan + group';
  } else if (nestedLoop) {
    timeComplexity = 'O(n^2) nested iteration detected';
  } else if (usesSort) {
    timeComplexity = 'O(n log n) due to sorting';
  } else if (loopCount === 0) {
    timeComplexity = 'O(1)';
  } else if (usesHash) {
    timeComplexity = 'O(n) linear pass with hash lookup';
  }

  let spaceComplexity = 'O(1)';
  if (language === 'sql') {
    spaceComplexity = 'O(g) grouped aggregate buckets';
  } else if (usesHash || /\b(vector|ArrayList|new Array|out\s*=|out\s*\[\])/i.test(code)) {
    spaceComplexity = nestedLoop ? 'O(1) auxiliary or O(k) output' : 'O(n) auxiliary hash/output storage';
  }

  const qualityNotes: string[] = [];
  if (lines.length >= 4 && lines.length <= 45) {
    qualityNotes.push('Concise modular function footprint.');
  } else if (lines.length > 45) {
    qualityNotes.push('Consider decomposing longer logic into smaller helper functions.');
  }
  if (usesHash && !nestedLoop && language !== 'sql') {
    qualityNotes.push('Uses O(1) amortized lookup structure rather than quadratic nested loops.');
  }
  if (nestedLoop) {
    qualityNotes.push('Nested loop lowers scalability on large inputs; consider a hash index for O(n).');
  }
  if (/\breturn\s+\[\]|\breturn\s+0|\b\*outLen\s*=\s*0|\bHAVING\b/i.test(code)) {
    qualityNotes.push('Includes explicit boundary/empty-case handling.');
  }

  return { timeComplexity, spaceComplexity, qualityNotes };
}

function maskHiddenCases(cases: EvaluatedCaseResult[]): EvaluatedCaseResult[] {
  return cases.map((c, idx) =>
    c.hidden
      ? {
          name: `Hidden Edge-Case #${idx + 1}`,
          hidden: true,
          ok: c.ok,
          detail: c.ok
            ? 'Hidden edge-case assertion passed.'
            : 'Hidden edge-case assertion failed (inputs hidden to prevent test-fitting).',
        }
      : c
  );
}

export async function evaluateCodingSubmission(params: {
  challengeId: string;
  language: SupportedCodingLanguage;
  code: string;
}): Promise<CodingEvaluationResult> {
  const challenge = CODING_CHALLENGES.find((c) => c.id === params.challengeId);
  if (!challenge) {
    throw new Error(`Unknown coding challenge: ${params.challengeId}`);
  }
  if (!challenge.supportedLanguages.includes(params.language)) {
    throw new Error(
      `Language ${params.language} is not supported for challenge ${challenge.title}.`
    );
  }

  const trimmed = params.code.trim();
  if (!trimmed || trimmed.length > 20000) {
    throw new Error('Code submission must be between 1 and 20,000 characters.');
  }

  const { timeComplexity, spaceComplexity, qualityNotes } = analyzeComplexityAndQuality(
    trimmed,
    params.language
  );
  const start = Date.now();

  if (params.language === 'java') {
    const cases: EvaluatedCaseResult[] = challenge.tests.map((t, idx) => ({
      name: t.hidden ? `Hidden Edge-Case #${idx + 1}` : t.name,
      hidden: Boolean(t.hidden),
      ok: false,
      detail: 'Execution unavailable: JDK (javac/java) is not installed in this container.',
    }));
    return {
      challengeId: challenge.id,
      challengeTitle: challenge.title,
      skillId: challenge.skillId,
      language: 'java',
      runtimeStatus: 'runtime_unavailable',
      adapterMessage:
        'Java compiler/runtime (javac/java) is not installed in this container host. Static complexity analysis was performed; switch to Python, C, C++, JS, or TS to execute real test cases.',
      passedCount: 0,
      totalCount: challenge.tests.length,
      visiblePassed: 0,
      visibleTotal: challenge.tests.filter((t) => !t.hidden).length,
      hiddenPassed: 0,
      hiddenTotal: challenge.tests.filter((t) => t.hidden).length,
      executionMs: Date.now() - start,
      timeComplexity,
      spaceComplexity,
      qualityNotes,
      cases,
    };
  }

  if (params.language === 'sql') {
    const sdb = new DatabaseSync(':memory:');
    try {
      sdb.exec(challenge.seedSql || '');
      const cleanQuery = trimmed.replace(/;\s*$/, '');
      if (!/^(select|with)\b/i.test(cleanQuery)) {
        throw new Error('Only read-only SELECT / WITH queries are permitted in the SQL sandbox.');
      }
      const stmt = sdb.prepare(cleanQuery);
      const rawRows = stmt.all() as Array<Record<string, unknown>>;
      const columns = rawRows.length > 0 ? Object.keys(rawRows[0]) : [];
      const rowValues = rawRows.map((r) =>
        columns.map((c) => (r[c] === undefined ? null : (r[c] as string | number | null)))
      );

      const evaluated: EvaluatedCaseResult[] = challenge.tests.map((tc) => {
        let ok = true;
        let detail = `Returned ${rowValues.length} row(s).`;
        if (typeof tc.expectedRowCount === 'number' && rowValues.length !== tc.expectedRowCount) {
          ok = false;
          detail = `Expected ${tc.expectedRowCount} rows, got ${rowValues.length}.`;
        } else if (tc.expectedFirstRowJson) {
          const gotFirst = JSON.stringify(rowValues[0] ?? null);
          if (gotFirst !== tc.expectedFirstRowJson) {
            ok = false;
            detail = `Row 1 expected ${tc.expectedFirstRowJson}, got ${gotFirst}.`;
          } else {
            detail = `Row 1 matched ${gotFirst}.`;
          }
        } else if (tc.requiredColumns) {
          const lowerCols = columns.map((c) => c.toLowerCase());
          const missing = tc.requiredColumns.filter((rc) => !lowerCols.includes(rc.toLowerCase()));
          if (missing.length > 0) {
            ok = false;
            detail = `Missing required columns: ${missing.join(', ')}.`;
          } else {
            detail = `Verified columns: ${columns.join(', ')}.`;
          }
        }
        return { name: tc.name, hidden: Boolean(tc.hidden), ok, detail };
      });

      const visibleCases = evaluated.filter((c) => !c.hidden);
      const hiddenCases = evaluated.filter((c) => c.hidden);
      return {
        challengeId: challenge.id,
        challengeTitle: challenge.title,
        skillId: challenge.skillId,
        language: 'sql',
        runtimeStatus: 'executed',
        passedCount: evaluated.filter((c) => c.ok).length,
        totalCount: evaluated.length,
        visiblePassed: visibleCases.filter((c) => c.ok).length,
        visibleTotal: visibleCases.length,
        hiddenPassed: hiddenCases.filter((c) => c.ok).length,
        hiddenTotal: hiddenCases.length,
        executionMs: Date.now() - start,
        timeComplexity,
        spaceComplexity,
        qualityNotes,
        cases: maskHiddenCases(evaluated),
        sqlPreview: { columns, rows: rowValues.slice(0, 8) },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SQL execution failed.';
      return {
        challengeId: challenge.id,
        challengeTitle: challenge.title,
        skillId: challenge.skillId,
        language: 'sql',
        runtimeStatus: 'runtime_error',
        adapterMessage: msg,
        passedCount: 0,
        totalCount: challenge.tests.length,
        visiblePassed: 0,
        visibleTotal: challenge.tests.filter((t) => !t.hidden).length,
        hiddenPassed: 0,
        hiddenTotal: challenge.tests.filter((t) => t.hidden).length,
        executionMs: Date.now() - start,
        timeComplexity,
        spaceComplexity,
        qualityNotes,
        cases: challenge.tests.map((t, i) => ({
          name: t.hidden ? `Hidden Edge-Case #${i + 1}` : t.name,
          hidden: Boolean(t.hidden),
          ok: false,
          detail: msg,
        })),
      };
    } finally {
      sdb.close();
    }
  }

  // Ephemeral isolated workspace directory for real subprocess execution
  const sbxDir = fs.mkdtempSync(path.join(os.tmpdir(), `cm-sbx-${crypto.randomBytes(4).toString('hex')}-`));
  const cleanEnv = { PATH: '/usr/bin:/usr/local/bin', HOME: sbxDir };

  try {
    let rawCases: EvaluatedCaseResult[] = [];

    if (params.language === 'python') {
      const testsB64 = Buffer.from(JSON.stringify(challenge.tests)).toString('base64');
      const harness = `
import json, base64
${trimmed}

_tests = json.loads(base64.b64decode("${testsB64}").decode("utf-8"))
_fn = globals().get("${challenge.fnName}")
if not callable(_fn):
    print(json.dumps({"error": "Function ${challenge.fnName} is not defined."}))
else:
    _out = []
    for _tc in _tests:
        try:
            _args = json.loads(_tc["callArgsJson"])
            _actual = json.dumps(_fn(*_args), separators=(",", ":"))
            _expected = _tc["expectedJson"]
            _ok = (_actual == _expected)
            _out.append({"name": _tc["name"], "hidden": bool(_tc.get("hidden")), "ok": _ok, "detail": "Returned " + _actual if _ok else "Expected " + _expected + ", got " + _actual})
        except Exception as _ex:
            _out.append({"name": _tc["name"], "hidden": bool(_tc.get("hidden")), "ok": False, "detail": str(_ex)})
    print(json.dumps({"cases": _out}))
`;
      const scriptPath = path.join(sbxDir, 'solution.py');
      fs.writeFileSync(scriptPath, harness, 'utf8');
      const { stdout } = await execFileAsync('python3', [scriptPath], {
        cwd: sbxDir,
        env: cleanEnv,
        timeout: 2500,
        maxBuffer: 256 * 1024,
      });
      const parsed = JSON.parse(stdout.trim()) as { error?: string; cases?: EvaluatedCaseResult[] };
      if (parsed.error) throw new Error(parsed.error);
      rawCases = parsed.cases ?? [];
    } else if (params.language === 'javascript' || params.language === 'typescript') {
      const runnableCode = params.language === 'typescript' ? stripTsForNode(trimmed) : trimmed;
      const testsB64 = Buffer.from(JSON.stringify(challenge.tests)).toString('base64');
      const harness = `
"use strict";
${runnableCode}
const _tests = JSON.parse(Buffer.from("${testsB64}", "base64").toString("utf8"));
if (typeof ${challenge.fnName} !== "function") {
  console.log(JSON.stringify({ error: "Function ${challenge.fnName} is not defined." }));
} else {
  const _out = _tests.map((tc) => {
    try {
      const args = JSON.parse(tc.callArgsJson);
      const actual = JSON.stringify(${challenge.fnName}(...args));
      const ok = actual === tc.expectedJson;
      return { name: tc.name, hidden: Boolean(tc.hidden), ok, detail: ok ? "Returned " + actual : "Expected " + tc.expectedJson + ", got " + actual };
    } catch (e) {
      return { name: tc.name, hidden: Boolean(tc.hidden), ok: false, detail: e && e.message ? e.message : String(e) };
    }
  });
  console.log(JSON.stringify({ cases: _out }));
}
`;
      const scriptPath = path.join(sbxDir, 'solution.cjs');
      fs.writeFileSync(scriptPath, harness, 'utf8');
      const { stdout } = await execFileAsync('node', [scriptPath], {
        cwd: sbxDir,
        env: cleanEnv,
        timeout: 2500,
        maxBuffer: 256 * 1024,
      });
      const parsed = JSON.parse(stdout.trim()) as { error?: string; cases?: EvaluatedCaseResult[] };
      if (parsed.error) throw new Error(parsed.error);
      rawCases = parsed.cases ?? [];
    } else if (params.language === 'c') {
      const driverLines: string[] = [
        '#include <stdio.h>',
        '#include <stdlib.h>',
        trimmed,
        'int main(void) {',
      ];
      challenge.tests.forEach((tc, idx) => {
        const args = JSON.parse(tc.callArgsJson || '[]') as [number[], number?];
        const nums = args[0] ?? [];
        const arrInit = nums.length > 0 ? nums.join(', ') : '0';
        driverLines.push(`  {`);
        driverLines.push(`    int arr_${idx}[] = {${arrInit}};`);
        if (challenge.id === 'algo_two_sum') {
          driverLines.push(`    int out[4] = {0}; int outLen = 0;`);
          driverLines.push(`    twoSum(arr_${idx}, ${nums.length}, ${Number(args[1] ?? 0)}, out, &outLen);`);
          driverLines.push(`    if (outLen == 2) printf("[%d,%d]\\n", out[0], out[1]); else printf("[]\\n");`);
        } else if (challenge.id === 'algo_dedup_order') {
          driverLines.push(`    int out[64] = {0}; int outLen = 0;`);
          driverLines.push(`    deduplicateOrder(arr_${idx}, ${nums.length}, out, &outLen);`);
          driverLines.push(`    printf("["); for (int k=0;k<outLen;k++) printf("%s%d", k?",":"", out[k]); printf("]\\n");`);
        } else {
          driverLines.push(`    int ans = maxSubarraySum(arr_${idx}, ${nums.length});`);
          driverLines.push(`    printf("%d\\n", ans);`);
        }
        driverLines.push(`  }`);
      });
      driverLines.push('  return 0;\n}');

      const srcPath = path.join(sbxDir, 'main.c');
      const binPath = path.join(sbxDir, 'prog');
      fs.writeFileSync(srcPath, driverLines.join('\n'), 'utf8');
      await execFileAsync('gcc', ['-O2', '-std=c11', srcPath, '-o', binPath], {
        cwd: sbxDir,
        env: cleanEnv,
        timeout: 5000,
        maxBuffer: 256 * 1024,
      });
      const { stdout } = await execFileAsync(binPath, [], {
        cwd: sbxDir,
        env: cleanEnv,
        timeout: 2500,
        maxBuffer: 256 * 1024,
      });
      const outLines = stdout.trim().split(/\r?\n/);
      rawCases = challenge.tests.map((tc, idx) => {
        const actual = (outLines[idx] || '').trim();
        const ok = actual === tc.expectedJson;
        return {
          name: tc.name,
          hidden: Boolean(tc.hidden),
          ok,
          detail: ok ? `Returned ${actual}` : `Expected ${tc.expectedJson}, got ${actual || 'empty output'}`,
        };
      });
    } else if (params.language === 'cpp') {
      const driverLines: string[] = [
        '#include <iostream>',
        '#include <vector>',
        trimmed,
        'int main() {',
      ];
      challenge.tests.forEach((tc, idx) => {
        const args = JSON.parse(tc.callArgsJson || '[]') as [number[], number?];
        const nums = args[0] ?? [];
        const vecInit = nums.join(', ');
        driverLines.push(`  {`);
        driverLines.push(`    std::vector<int> v_${idx} = {${vecInit}};`);
        if (challenge.id === 'algo_two_sum') {
          driverLines.push(`    auto res = twoSum(v_${idx}, ${Number(args[1] ?? 0)});`);
          driverLines.push(`    std::cout << "["; for (size_t k=0;k<res.size();k++) std::cout << (k?",":"") << res[k]; std::cout << "]\\n";`);
        } else if (challenge.id === 'algo_dedup_order') {
          driverLines.push(`    auto res = deduplicateOrder(v_${idx});`);
          driverLines.push(`    std::cout << "["; for (size_t k=0;k<res.size();k++) std::cout << (k?",":"") << res[k]; std::cout << "]\\n";`);
        } else {
          driverLines.push(`    std::cout << maxSubarraySum(v_${idx}) << "\\n";`);
        }
        driverLines.push(`  }`);
      });
      driverLines.push('  return 0;\n}');

      const srcPath = path.join(sbxDir, 'main.cpp');
      const binPath = path.join(sbxDir, 'prog');
      fs.writeFileSync(srcPath, driverLines.join('\n'), 'utf8');
      await execFileAsync('g++', ['-O2', '-std=c++17', srcPath, '-o', binPath], {
        cwd: sbxDir,
        env: cleanEnv,
        timeout: 6000,
        maxBuffer: 256 * 1024,
      });
      const { stdout } = await execFileAsync(binPath, [], {
        cwd: sbxDir,
        env: cleanEnv,
        timeout: 2500,
        maxBuffer: 256 * 1024,
      });
      const outLines = stdout.trim().split(/\r?\n/);
      rawCases = challenge.tests.map((tc, idx) => {
        const actual = (outLines[idx] || '').trim();
        const ok = actual === tc.expectedJson;
        return {
          name: tc.name,
          hidden: Boolean(tc.hidden),
          ok,
          detail: ok ? `Returned ${actual}` : `Expected ${tc.expectedJson}, got ${actual || 'empty output'}`,
        };
      });
    }

    const visibleCases = rawCases.filter((c) => !c.hidden);
    const hiddenCases = rawCases.filter((c) => c.hidden);

    return {
      challengeId: challenge.id,
      challengeTitle: challenge.title,
      skillId: challenge.skillId,
      language: params.language,
      runtimeStatus: 'executed',
      passedCount: rawCases.filter((c) => c.ok).length,
      totalCount: rawCases.length,
      visiblePassed: visibleCases.filter((c) => c.ok).length,
      visibleTotal: visibleCases.length,
      hiddenPassed: hiddenCases.filter((c) => c.ok).length,
      hiddenTotal: hiddenCases.length,
      executionMs: Date.now() - start,
      timeComplexity,
      spaceComplexity,
      qualityNotes,
      cases: maskHiddenCases(rawCases),
    };
  } catch (err) {
    const anyErr = err as { killed?: boolean; stderr?: string; message?: string };
    const isTimeout = Boolean(anyErr.killed);
    const msg = isTimeout
      ? 'Execution aborted after 2500ms timeout limit.'
      : (anyErr.stderr || anyErr.message || 'Compilation or runtime error.').slice(0, 600);
    return {
      challengeId: challenge.id,
      challengeTitle: challenge.title,
      skillId: challenge.skillId,
      language: params.language,
      runtimeStatus: isTimeout ? 'timeout' : params.language === 'c' || params.language === 'cpp' ? 'compile_error' : 'runtime_error',
      adapterMessage: msg,
      passedCount: 0,
      totalCount: challenge.tests.length,
      visiblePassed: 0,
      visibleTotal: challenge.tests.filter((t) => !t.hidden).length,
      hiddenPassed: 0,
      hiddenTotal: challenge.tests.filter((t) => t.hidden).length,
      executionMs: Date.now() - start,
      timeComplexity,
      spaceComplexity,
      qualityNotes,
      cases: challenge.tests.map((t, i) => ({
        name: t.hidden ? `Hidden Edge-Case #${i + 1}` : t.name,
        hidden: Boolean(t.hidden),
        ok: false,
        detail: isTimeout ? 'Timed out (>2500ms)' : msg,
      })),
    };
  } finally {
    fs.rmSync(sbxDir, { recursive: true, force: true });
  }
}
