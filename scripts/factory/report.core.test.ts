import { describe, expect, it } from 'vitest';
import {
  REPORT_MIN_GAP_MS,
  renderReport,
  reportDue,
  revertedPrs,
  tierOf,
  type ReportData,
} from './report.core.ts';
import type { ChangedFile } from './risk.core.ts';

const NOW = new Date('2026-12-14T06:00:00Z');

function data(overrides: Partial<ReportData> = {}): ReportData {
  return {
    from: new Date('2026-12-07T06:00:00Z'),
    to: NOW,
    workerRuns: 4,
    reviewRuns: 2,
    opened: 3,
    merged: [],
    closedUnmerged: 0,
    fixRounds: 0,
    handoffs: 0,
    reverted: [],
    intake: { questions: 1, triaged: 3, noise: 2, tasksWritten: 2, tasksApproved: 1, stopped: 0 },
    needsYou: [],
    ...overrides,
  };
}

const files = (...paths: string[]): ChangedFile[] => paths.map((path) => ({ path, patch: '' }));

describe('tierOf', () => {
  it('puts docs and tests in the dark tier', () => {
    expect(tierOf(files('src/features/baseplate/utils/stackMeshRotation.test.ts'))).toBe('dark');
    expect(tierOf(files('docs/guide.md', 'e2e/layout.spec.ts'))).toBe('dark');
    expect(tierOf(files('api/_lib/mcp/__snapshots__/tools.test.ts.snap'))).toBe('dark');
  });

  it('puts feature, shell, and design-system code in the lit tier', () => {
    expect(
      tierOf(
        files('src/features/grid-editor/useDrag.ts', 'src/features/grid-editor/useDrag.test.ts')
      )
    ).toBe('lit');
    expect(tierOf(files('src/design-system/Button/Button.tsx'))).toBe('lit');
  });

  it('puts a PR with any file of the risk list in the risky tier', () => {
    expect(tierOf(files('src/features/grid-editor/a.ts', 'src/core/sync/engine.ts'))).toBe('risky');
    expect(tierOf(files('scripts/factory/queue.core.ts', 'src/features/a.test.ts'))).toBe('risky');
  });

  it('puts other code in the other tier', () => {
    expect(tierOf(files('scripts/doc-budget.json', 'src/features/a.test.ts'))).toBe('other');
  });
});

describe('reportDue', () => {
  it('is due with no report, or once the last one is old enough', () => {
    expect(reportDue(null, NOW)).toBe(true);
    const at = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
    expect(reportDue(at(REPORT_MIN_GAP_MS), NOW)).toBe(true);
    expect(reportDue(at(REPORT_MIN_GAP_MS - 60_000), NOW)).toBe(false);
  });
});

describe('revertedPrs', () => {
  it('finds an agent PR in the subject of a revert commit, once', () => {
    const subjects = [
      'Revert "test(plan): cover the cell tables in planCells.ts (#5686)" (#5700)',
      'revert: undo #5686 again (#5701)',
      'fix(grid-editor): keep the selection after undo (#5686)',
      'Revert "fix: a human change (#5600)" (#5702)',
    ];
    expect(revertedPrs(subjects, new Set([5686, 5696]))).toEqual([5686]);
  });

  it('leaves out the revert PR itself when the factory opened it', () => {
    const subjects = ['Revert "test(plan): cover the cell tables (#5686)" (#5700)'];
    expect(revertedPrs(subjects, new Set([5686, 5700]))).toEqual([5686]);
  });
});

describe('renderReport', () => {
  it('lists what waits for a maintainer, in a fixed order', () => {
    const { title, body } = renderReport(
      data({
        needsYou: [
          { number: 12, why: 'handoff' },
          { number: 5, why: 'decision' },
          { number: 7, why: 'stopped' },
        ],
        intake: {
          questions: 1,
          triaged: 3,
          noise: 2,
          tasksWritten: 2,
          tasksApproved: 1,
          stopped: 1,
        },
      })
    );
    expect(title).toBe('Factory report: 2026-12-07 to 2026-12-14');
    expect(body).toContain(
      '- [ ] #12: the factory handed this PR to you.\n- [ ] #5: intake asks for your decision.\n- [ ] #7: triage stopped with no result, so no task exists.'
    );
    expect(body).toContain('| Triage stopped with no result | 1 |');
    expect(body).not.toContain('@');
  });

  it('counts merged PRs by tier, outside commits, and the reports that went to a maintainer', () => {
    const { body } = renderReport(
      data({
        merged: [
          {
            number: 1,
            files: files('src/a.test.ts'),
            fixRounds: 0,
            handedOff: false,
            outsideCommit: true,
            changedLines: 20,
          },
          {
            number: 2,
            files: files('src/features/x/y.ts'),
            fixRounds: 1,
            handedOff: true,
            outsideCommit: false,
            changedLines: 500,
          },
        ],
      })
    );
    expect(body).toContain('| Merged with no fix round | 1 of 2 |');
    expect(body).toContain('| Merged with factory commits only | 1 of 2 |');
    expect(body).toContain('| Dark | 1 | 1 | 1 | 0 |');
    expect(body).toContain('| Lit | 1 | 0 | 0 | 1 |');
    expect(body).toContain('- #1: dark, 0 fix rounds, outside commit.');
    expect(body).toContain('- #2: lit, 1 fix round, handed off.');
    expect(body).toContain('| Reports triaged | 6 |');
    expect(body).toContain('| Errors closed as noise | 2 |');
    expect(body).toContain('| Reports sent to a maintainer | 1 |');
    expect(renderReport(data()).body).toContain('Nothing waits for you.');
  });

  it('gives the share of PRs with no fix round by size', () => {
    const pr = (number: number, changedLines: number, fixRounds: number) => ({
      number,
      files: [],
      fixRounds,
      handedOff: false,
      outsideCommit: number === 3,
      changedLines,
    });
    const { body } = renderReport(
      data({ merged: [pr(1, 1, 0), pr(2, 149, 1), pr(3, 149, 0), pr(4, 150, 1), pr(5, 400, 0)] })
    );
    expect(body).toContain(
      '| Below 150 | 3 | 2 | 67% | 1 |\n| 150 to 400 | 2 | 1 | 50% | 0 |\n| Above 400 | 0 | 0 | - | 0 |'
    );
    expect(renderReport(data({ merged: [pr(6, 401, 2)] })).body).toContain(
      '| Above 400 | 1 | 0 | 0% | 0 |'
    );
  });
});
