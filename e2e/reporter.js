/** Human-readable QA summary written next to the Playwright HTML/JSON reports. */

import fs from 'node:fs';
import path from 'node:path';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export default class QaSummaryReporter {
  constructor() {
    this.rows = [];
    this.started = Date.now();
  }

  onTestEnd(test, result) {
    const title = test.titlePath().filter(Boolean).join(' › ');
    const status = result.status === 'passed' ? 'PASS' : 'FAIL';
    const errors = (result.errors || []).map((e) => e.message || String(e));
    this.rows.push({
      title,
      status,
      durationMs: result.duration,
      errors,
    });
    const mark = status === 'PASS' ? 'PASS' : 'FAIL';
    console.log(`[QA] ${mark}  ${title}  (${result.duration}ms)`);
    for (const err of errors) {
      console.log(`       ${String(err).split('\n')[0]}`);
    }
  }

  onEnd(result) {
    const outDir = path.resolve('e2e-report');
    ensureDir(outDir);
    const passed = this.rows.filter((r) => r.status === 'PASS').length;
    const failed = this.rows.filter((r) => r.status === 'FAIL').length;
    const lines = [
      'PoreiaGo Playwright QA crawl',
      `Mode: ${process.env.E2E_BASE_URL ? `live ${process.env.E2E_BASE_URL}` : 'mocked / CI'}`,
      `Result: ${result.status}  PASS ${passed}  FAIL ${failed}  (${Date.now() - this.started}ms)`,
      '',
      ...this.rows.map((row) => {
        const extra = row.errors.length ? ` — ${row.errors[0].split('\n')[0]}` : '';
        return `${row.status.padEnd(4)}  ${row.title}${extra}`;
      }),
      '',
    ];
    const text = lines.join('\n');
    fs.writeFileSync(path.join(outDir, 'qa-summary.txt'), text);
    fs.writeFileSync(
      path.join(outDir, 'qa-summary.json'),
      JSON.stringify(
        {
          mode: process.env.E2E_BASE_URL ? 'live' : 'mocked',
          baseUrl: process.env.E2E_BASE_URL || null,
          status: result.status,
          passed,
          failed,
          rows: this.rows,
        },
        null,
        2,
      ),
    );
    console.log('\n========== QA SUMMARY ==========');
    console.log(text);
    console.log('HTML report: e2e-report/html');
    console.log('JSON report: e2e-report/results.json');
    console.log('================================\n');
  }
}
