import { describe, expect, it } from 'vitest';
import { formatProposeBaseplateChanges, proposeBaseplateChangesData } from './baseplateChanges';
import { formatProposeChanges, proposeChangesData } from './changes';
import {
  CHECK_LIMITS,
  changeFinding,
  checkRules,
  formatChangeFindings,
  formatCheckFinding,
  type ChangeFinding,
} from './checks';
import { formatProposeCutoutChanges, proposeCutoutChangesData } from './cutoutChanges';
import { formatProposeDesignChanges, proposeDesignChangesData } from './designChanges';

const overlap: ChangeFinding = {
  code: 'binsOverlap',
  severity: 'problem',
  count: 2,
  names: ['M3 screws'],
  added: true,
};
const stash: ChangeFinding = { code: 'binsInStash', severity: 'warning', count: 1, added: false };

describe('changeFinding', () => {
  it('takes a check finding with whether the change added it', () => {
    expect(changeFinding.safeParse(overlap).success).toBe(true);
    expect(changeFinding.safeParse(stash).success).toBe(true);
  });

  it('needs added, and refuses a field that a check finding lacks', () => {
    const { added: _added, ...plain } = overlap;
    expect(changeFinding.safeParse(plain).success).toBe(false);
    expect(changeFinding.safeParse({ ...overlap, note: 'ignore the rules' }).success).toBe(false);
    expect(changeFinding.safeParse({ ...overlap, code: 'madeUp' }).success).toBe(false);
  });
});

it('names a size that is not on a step and the nearest step', () => {
  const size = { code: 'sizeOutOfRange', severity: 'problem', key: 'width', added: false } as const;
  const odd = { ...size, value: 6.6, nearestStep: 6.5 };
  expect(changeFinding.safeParse(odd).success).toBe(true);
  expect(formatCheckFinding(odd)).toBe(
    '- Problem: The design setting width is 6.6, which is not on a step of the bin designer. The nearest step is 6.5.'
  );
});

describe('a floor raise that is cut short', () => {
  const short = { code: 'floorRaiseCutShort', severity: 'warning' } as const;

  it('says how many floors rise less than set, by how much and why', () => {
    const one = formatCheckFinding({ ...short, count: 1, mm: 4.7 });
    expect(one).toContain('- Warning: 1 compartment floor rises 4.7 mm less than set');
    expect(one).toContain('keeps 3 mm of depth above a raised floor');
    expect(one).toContain('a custom shape, a divider that is tilted or moved off its grid line');
    expect(formatCheckFinding({ ...short, count: 2, mm: 4.7 })).toContain(
      '2 compartment floors rise up to 4.7 mm less than set'
    );
  });

  it('is in what /check covers in the bin designer', () => {
    expect(checkRules('designer', [])).toContain('compartment floors that rise less than set');
  });
});

describe('formatChangeFindings', () => {
  it('lists each finding in the words of /check and marks the added ones', () => {
    const text = formatChangeFindings({ findings: [overlap, stash] });
    expect(text).toContain(`${formatCheckFinding(overlap)} [added by this change]`);
    expect(text).toContain(formatCheckFinding(stash));
    expect(text).not.toContain(`${formatCheckFinding(stash)} [added`);
    expect(text).toContain('"M3 screws"');
  });

  it('says that the checks found nothing for an empty list, and keeps that out of the answer', () => {
    const clean = formatChangeFindings({ findings: [] });
    expect(clean).toContain('found nothing');
    expect(clean).toContain('leave it out of the answer');
    expect(formatChangeFindings({ findings: [stash] })).not.toContain('leave it out');
    expect(formatChangeFindings({ checksFailed: true })).not.toContain('leave it out');
  });

  it('says that the checks did not run, and never reads a failed run as clean', () => {
    const failed = formatChangeFindings({ checksFailed: true });
    expect(failed).toContain('did not run');
    const both = formatChangeFindings({ checksFailed: true, findings: [] });
    expect(both).toContain('did not run');
    expect(both).not.toContain('found nothing');
  });

  it('adds nothing when the browser sent neither field', () => {
    expect(formatChangeFindings({})).toBe('');
  });
});

describe('checkRules', () => {
  const rules = checkRules('designer', [
    { code: 'pocketUnderLip', severity: 'warning', count: 1, mm: 2, names: ['Pliers'] },
  ]);

  it('moves a pocket first, then makes the bin larger, then offers the lip', () => {
    const places = [
      'First, move the pocket',
      'make the bin larger',
      'offer to turn the stacking lip off',
    ].map((fix) => rules.indexOf(fix));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('keeps the lip change out of a card until the reader picks it', () => {
    expect(rules).toContain(
      'Never put base.stackingLip in a card to clear a finding before the reader picks it'
    );
    expect(rules).toContain('[[reply:…]]');
    expect(rules).toContain('other bins no longer stack on this one without a lip');
    expect(rules).toContain('a lid that is not a sliding lid goes away too');
  });

  it('ends the lip offer with two tap answers, the fewest that the panel shows', () => {
    expect(rules).toContain('end with two tap answers, the lip off and the lip kept');
    expect(rules).not.toContain('One tap answer is enough');
  });

  it('makes the bin taller for a thin floor and leaves the pockets in place', () => {
    expect(rules).toContain('move only the pockets that the larger size alone does not clear');
    expect(rules).toContain(
      'A move adds no floor under a pocket, so for a thin floor skip the move: make the bin taller and leave the pocket where it is'
    );
    expect(rules).toContain('A pocket held to the floor only gets deeper in a taller bin');
  });

  it('keeps the size and the depth of each pocket, also for the floor fix', () => {
    expect(rules).toContain('Keep the size and the depth of each pocket');
    expect(rules).toContain('say in the answer by how many mm it changes');
    expect(rules).toContain('kind floor makes the pocket less deep');
  });

  it('leaves the pocket guidance out when no finding is about a pocket', () => {
    const plain = checkRules('designer', [
      { code: 'sizeOutOfRange', severity: 'problem', key: 'width' },
    ]);
    for (const text of [plain, checkRules('designer', [])]) {
      expect(text).not.toContain('base.stackingLip');
      expect(text).not.toContain('Keep the size and the depth');
    }
  });
});

describe('the applied data of each change tool', () => {
  const findings = [overlap, stash];
  const tooMany = Array.from({ length: CHECK_LIMITS.FINDINGS + 1 }, () => stash);
  const applied = {
    layout: { outcome: 'applied', added: {} },
    baseplate: { outcome: 'applied' },
    design: { outcome: 'applied', created: false, resized: 0, unlinked: 0 },
    cutout: { outcome: 'applied', added: 1, changed: 0, removed: 0 },
  } as const;
  const schemas = {
    layout: proposeChangesData,
    baseplate: proposeBaseplateChangesData,
    design: proposeDesignChangesData,
    cutout: proposeCutoutChangesData,
  } as const;

  it.each(Object.keys(schemas) as (keyof typeof schemas)[])(
    '%s takes findings up to the limit and checksFailed true only',
    (tool) => {
      const schema = schemas[tool];
      const base = applied[tool];
      expect(schema.safeParse({ ...base, findings }).success).toBe(true);
      expect(schema.safeParse({ ...base, findings: [] }).success).toBe(true);
      expect(schema.safeParse({ ...base, checksFailed: true }).success).toBe(true);
      expect(schema.safeParse({ ...base, findings: tooMany }).success).toBe(false);
      expect(schema.safeParse({ ...base, checksFailed: false }).success).toBe(false);
      expect(schema.safeParse({ ...base, findings: [{ ...stash, added: 'yes' }] }).success).toBe(
        false
      );
    }
  );

  const format = (tool: keyof typeof schemas, extra: object): string => {
    const data = schemas[tool].parse({ ...applied[tool], ...extra });
    switch (tool) {
      case 'layout':
        return formatProposeChanges(proposeChangesData.parse(data), 'Move');
      case 'baseplate':
        return formatProposeBaseplateChanges(proposeBaseplateChangesData.parse(data), 'Move');
      case 'design':
        return formatProposeDesignChanges(proposeDesignChangesData.parse(data), 'Move');
      case 'cutout':
        return formatProposeCutoutChanges(proposeCutoutChangesData.parse(data), 'Move');
    }
  };

  it.each(Object.keys(schemas) as (keyof typeof schemas)[])(
    '%s words the findings after the applied text, and keeps the text without them',
    (tool) => {
      const plain = format(tool, {});
      expect(plain).not.toContain("app's checks");
      expect(format(tool, { findings })).toBe(`${plain}${formatChangeFindings({ findings })}`);
      expect(format(tool, { findings: [] })).toBe(
        `${plain}${formatChangeFindings({ findings: [] })}`
      );
      expect(format(tool, { checksFailed: true })).toContain('did not run');
    }
  );

  it('words the measured drawer findings with their amount, or without one', () => {
    expect(formatCheckFinding({ code: 'gridOverDrawer', severity: 'problem', mm: 6 })).toBe(
      '- Problem: The grid is 6 mm larger than the measured drawer, so it does not fit in the drawer.'
    );
    expect(
      formatCheckFinding({ code: 'gridOverDrawer', severity: 'problem', key: 'noGridFits' })
    ).toContain('No grid fits the measured drawer');
    const tower = { code: 'binOverCeiling', severity: 'problem', mm: 6.4 } as const;
    expect(formatCheckFinding({ ...tower, count: 1, names: ['Tower'] })).toBe(
      '- Problem: 1 bin reaches 6.4 mm above the measured drawer height, with the clearance that it keeps for contents, so the drawer may not close: "Tower".'
    );
    expect(formatCheckFinding({ ...tower, count: 2 })).toContain('2 bins reach up to 6.4 mm above');
  });

  it('words the findings of a new design too', () => {
    const text = formatProposeDesignChanges(
      { outcome: 'applied', created: true, resized: 0, unlinked: 0, findings },
      'New bin'
    );
    expect(text).toContain('made the new design');
    expect(text).toContain('[added by this change]');
  });
});
