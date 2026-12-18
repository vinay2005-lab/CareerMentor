import initSqlJs, { type QueryExecResult, type SqlJsStatic } from 'sql.js';
import { validateSqlReadOnly } from '../utils/sandboxHelpers';

export interface SqlWorkerTestCase {
  name: string;
  checkDescription: string;
  expectedRowCount: number;
  expectedFirstRowValues?: Array<string | number>;
  requiredColumns?: string[];
}

interface SqlWorkerRequest {
  queryText: string;
  seedSql: string;
  wasmUrl: string;
  tests: SqlWorkerTestCase[];
}

let sqlModulePromise: Promise<SqlJsStatic> | null = null;

function getSqlModule(wasmUrl: string): Promise<SqlJsStatic> {
  if (!sqlModulePromise) {
    sqlModulePromise = initSqlJs({
      locateFile: () => wasmUrl,
    });
  }
  return sqlModulePromise;
}

self.onmessage = async (event: MessageEvent<SqlWorkerRequest>) => {
  const { queryText, seedSql, wasmUrl, tests } = event.data;
  const start = performance.now();

  try {
    const normalized = validateSqlReadOnly(queryText);
    const SQL = await getSqlModule(wasmUrl);
    const db = new SQL.Database();
    try {
      db.run(seedSql);
      const execResults = db.exec(normalized);
      const table: QueryExecResult | null = execResults[0] ?? null;

      const cases = tests.map((tc) => {
        if (!table) {
          return { name: tc.name, ok: false, detail: 'Query returned 0 result sets.' };
        }
        if (tc.requiredColumns) {
          const lowerCols = table.columns.map((c) => c.toLowerCase());
          const missing = tc.requiredColumns.filter((rc) => !lowerCols.includes(rc.toLowerCase()));
          const ok = missing.length === 0;
          return {
            name: tc.name,
            ok,
            detail: ok
              ? `Columns [${table.columns.join(', ')}] match`
              : `Missing column(s): ${missing.join(', ')}`,
          };
        }
        if (tc.expectedFirstRowValues) {
          const row0 = table.values[0] ?? [];
          const ok = tc.expectedFirstRowValues.every(
            (v, idx) => String(row0[idx] ?? '') === String(v)
          );
          return {
            name: tc.name,
            ok,
            detail: ok
              ? `Row 1 matched ${JSON.stringify(row0)}`
              : `Expected ${JSON.stringify(tc.expectedFirstRowValues)}, got ${JSON.stringify(row0)}`,
          };
        }
        const ok = table.values.length === tc.expectedRowCount;
        return {
          name: tc.name,
          ok,
          detail: ok
            ? `Returned ${table.values.length} row(s)`
            : `Expected ${tc.expectedRowCount} row(s), got ${table.values.length}`,
        };
      });

      const passed = cases.filter((c) => c.ok).length;
      self.postMessage({
        passed,
        total: tests.length,
        elapsedMs: Math.round(performance.now() - start),
        sqlPreview: table,
        cases,
      });
    } finally {
      db.close();
    }
  } catch (err) {
    self.postMessage({
      passed: 0,
      total: tests.length,
      elapsedMs: Math.round(performance.now() - start),
      error: err instanceof Error ? err.message : 'SQL execution failed.',
      cases: [],
    });
  }
};
