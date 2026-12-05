import { isOk } from '@/core/result';
import {
  binDesignDefaults,
  binDesignSizeMm,
  prepareBinDesign,
  readDesignFile,
} from '@/features/bin-designer/domain';
import {
  DESIGN_HASH_PREFIX,
  DESIGN_LINK_MAX_CHARS,
  decodeDesignLink,
  designLinkUrl,
} from '@/shared/plan/designLink';
import { compactToolSets } from '@/shared/toolSets/linkedSets';
import { valueAt } from '../changes/settingsPatch';
import type { DesignBinData, DesignBinInput } from '../contract/designBin';
import type { ToolContext, ToolOutput } from '../contract/tool';

const UNITS =
  'width and depth are in grid units, and height in height units. Most other lengths are in mm, but walls.<side>.width and depth are percentages of the wall (widthMm and depthMm, when set, replace them in mm), handles.width is a percentage of the wall and handles.verticalPosition a fraction of its height, and label.width is a percentage of the compartment width.';

/** The settings beside a refused path, so the next call can name a real one. */
function siblings(settings: Record<string, unknown>, path: string): string {
  const parent = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '';
  const holder = parent === '' ? settings : valueAt(settings, parent);
  if (typeof holder !== 'object' || holder === null || Array.isArray(holder)) return '';
  const where = parent === '' ? 'The top-level settings are' : `The settings of ${parent} are`;
  return ` ${where}: ${Object.keys(holder).join(', ')}.`;
}

const refused = (content: string): ToolOutput<DesignBinData> => ({ isError: true, content });
const shown = (value: unknown): string =>
  value === undefined || value === null ? 'not set' : JSON.stringify(value);
const number = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const round = (value: number): number => Math.round(value * 100) / 100;

async function baseDesign(link: string): Promise<Record<string, unknown> | null> {
  const decoded = await decodeDesignLink(
    link.slice(link.indexOf(DESIGN_HASH_PREFIX) + DESIGN_HASH_PREFIX.length)
  );
  return isOk(decoded) ? (readDesignFile(decoded.value)?.params ?? null) : null;
}

/**
 * Designs a bin from setting changes with the bin designer's own checks, and
 * gives it back as a link. The server keeps nothing: a later call takes the
 * link as `base` to change the same design.
 */
export async function runDesignBin(
  input: DesignBinInput,
  context: ToolContext
): Promise<ToolOutput<DesignBinData>> {
  const base = input.base === undefined ? null : await baseDesign(input.base);
  if (input.base !== undefined && base === null) {
    return refused(
      'The base link does not hold a design that the bin designer opens. Give the link from an earlier design_bin result, whole.'
    );
  }
  const prepared = prepareBinDesign(base, {
    summary: input.name,
    target: base === null ? 'new' : 'open',
    ...(base === null ? { name: input.name } : {}),
    set: input.set,
  });
  if (prepared.kind === 'refused') {
    const { data } = prepared;
    if (data.outcome !== 'refused') return refused('The designer refused these settings.');
    if (data.path === null) return refused(data.reason);
    return refused(
      `${data.path}: ${data.reason}${siblings(base ?? binDesignDefaults(), data.path)}`
    );
  }
  const settings = prepared.params;
  const compact = compactToolSets(settings);
  const url = designLinkUrl(
    context.origin,
    compact === null
      ? { name: input.name, params: settings }
      : { name: input.name, params: compact.params, toolSets: compact.sets }
  );
  if (!isOk(url)) {
    return refused(
      `The design is too large for a link (${url.error.chars} of ${DESIGN_LINK_MAX_CHARS} characters).`
    );
  }
  const mm = binDesignSizeMm(settings);
  const size = {
    width: number(settings.width, 0),
    depth: number(settings.depth, 0),
    height: number(settings.height, 0),
    widthMm: round(mm.widthMm),
    depthMm: round(mm.depthMm),
    heightMm: round(mm.heightMm),
  };
  const changes = prepared.changes.map((change) => ({
    path: change.path,
    from: change.from ?? null,
    to: change.to ?? null,
  }));
  const lines = [
    `Bin design ${JSON.stringify(input.name)}: ${size.width} x ${size.depth} units, ${size.height}u tall (${size.widthMm} x ${size.depthMm} x ${size.heightMm} mm as it stands).`,
    changes.length === 0
      ? 'No setting moved: each one had that value.'
      : `Settings that moved: ${changes.map((c) => `${c.path} from ${shown(c.from)} to ${shown(c.to)}`).join('; ')}.`,
    `Open it in the bin designer as a new design: ${url.value}`,
    'To change this design again, call design_bin with this link as base.',
    `The full settings, as the bin designer stores them. ${UNITS}`,
    JSON.stringify(settings),
  ];
  return {
    isError: false,
    content: lines.join('\n'),
    data: { name: input.name, size, changes, settings, link: url.value },
  };
}
