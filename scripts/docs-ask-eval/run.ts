/**
 * Runs the Ask AI golden set against the real model, through the same agent
 * loop, tools and message building as /api/docs-ask. It spends API credits:
 * --max-usd stops the run at a cap, answers and judge together.
 *
 *   pnpm run build:agent-server && pnpm run docs:build && pnpm run docs:llms
 *   vercel env run -e development -- pnpm run docs:ask-eval -- --model claude-opus-5-6 --effort medium
 *
 * --suggestions runs every docs page's starter questions instead of the golden set.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { EFFORT, MODEL, QUICK_MODEL, runAgent } from '../../api/_lib/docsAsk/agent.js';
import type {
  AgentProgress,
  AgentResult,
  BrowserCall,
  Effort,
  RoundBudget,
} from '../../api/_lib/docsAsk/agent.js';
import {
  DESIGN_READER_TOOL_NAMES,
  READER_TOOL_NAMES,
  listMyDesignsInput,
  listMyLayoutsInput,
  proposeCutoutChangesInput,
  readMyBaseplateInput,
  readMyCutoutsInput,
  readMyDesignInput,
  readMyLayoutInput,
  readMySettingsInput,
} from '../../api/_lib/agent/index.js';
import type { PlanView } from '../../api/_lib/agent/index.js';
import { clientRun, clientToolsFor } from '../../api/_lib/docsAsk/clientTools.js';
import type { ClientResult } from '../../api/_lib/docsAsk/clientTools.js';
import { KEEP_TURNS, withoutThinking } from '../../api/_lib/docsAsk/compact.js';
import { signedCopy } from '../../api/_lib/docsAsk/copies.js';
import { pageAt } from '../../api/_lib/docsAsk/corpus.js';
import {
  TURN_VERSION,
  pendingMessages,
  rebuildMessages,
  summaryMessages,
  userTurn,
} from '../../api/_lib/docsAsk/history.js';
import type { ChatSummary, PendingTurn, StoredTurn } from '../../api/_lib/docsAsk/history.js';
import { SIZE_BUDGET_TOKENS, estimateTokens, roundTokens } from '../../api/_lib/docsAsk/size.js';
import { docsSource } from '../../api/_lib/docsAsk/source.js';
import { roundReserveUsd } from '../../api/_lib/docsAsk/spend.js';
import { transcriptOf, writeSummary } from '../../api/_lib/docsAsk/summary.js';
import { createToolRunner, toolDefinitions } from '../../api/_lib/docsAsk/tools.js';
import type { ToolRunner } from '../../api/_lib/docsAsk/tools.js';
import { OPEN_LAYOUT_ID, appCode, createdDesigns, openedLayout } from './appFixtures';
import type { AppDesign, AppLayout, AppSettings } from './appFixtures';
import { checkAnswer, checkPlans, chipLabels, takesBack } from './checks';
import type { AnswerChecks } from './checks';
import { GOLDEN } from './golden';
import type { GoldenCase, ReaderFixture } from './golden';
import { JUDGE_MODEL, judge } from './judge';
import { suggestionCases } from './suggestions';
import type { JudgedTurn, Verdict } from './judge';

// Answers link to production, as the live endpoint's do.
const PRODUCTION_ORIGIN = 'https://gridfinitylayouttool.com';

const { values: args } = parseArgs({
  options: {
    model: { type: 'string', default: MODEL },
    effort: { type: 'string', default: EFFORT },
    only: { type: 'string' },
    group: { type: 'string' },
    suggestions: { type: 'boolean', default: false },
    'max-usd': { type: 'string', default: '15' },
    concurrency: { type: 'string', default: '4' },
    'judge-model': { type: 'string', default: JUDGE_MODEL },
    out: { type: 'string', default: path.join('node_modules', '.cache', 'docs-ask-eval') },
  },
});

process.env.DOCS_ASK_CORPUS_DIR ??= path.join('apps', 'docs', '.vitepress', 'dist');
const maxUsd = Number(args['max-usd']);
if (!Number.isFinite(maxUsd) || maxUsd < 0) {
  throw new Error(`--max-usd must be a number of dollars, such as 15, not ${args['max-usd']}`);
}
const model = args.model;
const effort = args.effort as Effort;

interface TurnResult extends JudgedTurn {
  readonly reads: readonly string[];
  readonly costUsd: number;
  readonly seconds: number;
  readonly tools: readonly string[];
  readonly notices: readonly string[];
  readonly stopReason: string | null;
}

interface CaseResult {
  readonly id: string;
  readonly group: GoldenCase['group'];
  readonly turns: readonly TurnResult[];
  readonly checks: AnswerChecks | null;
  /** What checkPlans found wrong with the plans that the answers show. */
  readonly planProblems: readonly string[];
  readonly citesSource: boolean | null;
  readonly verdict: Verdict | null;
  readonly judgeUsd: number;
  readonly error: string | null;
}

// No effort here: each model answers at the one it has in the app.
const LEVEL_MODELS = { quick: { model: QUICK_MODEL }, standard: { model: MODEL } } as const;

const JUDGE_RESERVE_USD = 0.1;
// Workers run at once, so a call must hold its share before it starts, or
// several calls could start on the same remaining money.
let spent = 0;
let held = 0;
function hold(usd: number): boolean {
  if (spent + held + usd > maxUsd) return false;
  held += usd;
  return true;
}
// Rounds of one turn run one at a time, so each budget holds one reservation.
function caseBudget(): RoundBudget & { readonly usd: () => number } {
  let reserved = 0;
  let charged = 0;
  return {
    reserve: (inputTokens = 0) => {
      const usd = roundReserveUsd(inputTokens);
      const ok = hold(usd);
      if (ok) reserved = usd;
      return Promise.resolve(ok);
    },
    charge: (usd) => {
      spent += usd;
      charged += usd;
      return Promise.resolve();
    },
    release: () => {
      held -= reserved;
      reserved = 0;
      return Promise.resolve();
    },
    usd: () => charged,
  };
}

const client = new Anthropic();
const source = await docsSource();
const { corpus } = source;

const cases = (args.suggestions ? suggestionCases() : GOLDEN).filter(
  (c) =>
    (!args.only || args.only.split(',').includes(c.id)) && (!args.group || c.group === args.group)
);
// An app door case's page is its place in the app, not a docs page.
const missing = cases
  .flatMap((c) => [...(c.door === 'app' ? [] : [c.page]), ...c.sources])
  .filter((link) => !pageAt(corpus, link));
if (missing.length > 0)
  throw new Error(`Golden set names pages the corpus lacks: ${missing.join(', ')}`);

/**
 * What the reader's browser sends for one read: the case's fixture when the
 * reader allows it, or a decline. A case without a fixture declines every
 * read, since its question does not ask about the reader's data.
 */
async function readerResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null,
  door: 'docs' | 'app'
): Promise<ClientResult> {
  const id = call.id;
  if (call.name === 'propose_changes') return proposalResult(fixture, call, app, door);
  if (call.name === 'propose_baseplate_changes') return baseplateResult(fixture, call, app);
  if (call.name === 'propose_design_changes') return designResult(fixture, call, app);
  if (call.name === 'propose_cutout_changes') return pocketResult(fixture, call, app);
  if (call.name === 'propose_appearance_changes') return appearanceResult(fixture, call, app);
  if (call.name === 'rename_item') return renameResult(fixture, call, app);
  // The panel runs a read only when its input fits the tool, as the browser does.
  const schema = {
    list_my_layouts: listMyLayoutsInput,
    read_my_layout: readMyLayoutInput,
    read_my_settings: readMySettingsInput,
    list_my_designs: listMyDesignsInput,
    read_my_design: readMyDesignInput,
    read_my_baseplate: readMyBaseplateInput,
    read_my_cutouts: readMyCutoutsInput,
  }[call.name];
  if (schema === undefined || !schema.safeParse(call.input).success) {
    return { callId: id, status: 'unavailable' };
  }
  if (fixture === undefined || fixture.answer === 'decline')
    return { callId: id, status: 'declined' };
  if (call.name === 'read_my_baseplate') {
    const data = (await appCode()).readBaseplate(app?.layout ?? null);
    return { callId: id, status: 'shared', data };
  }
  if (call.name === 'list_my_designs' || call.name === 'read_my_design') {
    const code = await appCode();
    const design = app?.design ?? fixture.design;
    const layout = app?.layout ?? null;
    const others = app?.others ?? [];
    if (call.name === 'list_my_designs') {
      const data = design ? code.listDesigns(design, layout, others) : { total: 0, designs: [] };
      return { callId: id, status: 'shared', data };
    }
    const asked = (call.input as { designId?: unknown } | null)?.designId;
    const other = others.find((saved) => saved.id === asked);
    if (other !== undefined) {
      return {
        callId: id,
        status: 'shared',
        data: { design: code.readDesign(other, layout, false), missing: null },
      };
    }
    if (design === undefined) {
      const missing = asked === undefined ? 'notOpen' : 'notFound';
      return { callId: id, status: 'shared', data: { design: null, missing } };
    }
    const match = asked === undefined || asked === design.id;
    const data = match
      ? { design: code.readDesign(design, layout), missing: null }
      : { design: null, missing: 'notFound' };
    return { callId: id, status: 'shared', data };
  }
  if (call.name === 'read_my_cutouts') {
    const design = app?.design ?? fixture.design;
    const data =
      design === undefined
        ? { cutouts: null, missing: 'notOpen' }
        : (await appCode()).readCutouts(design);
    return { callId: id, status: 'shared', data };
  }
  if (call.name === 'list_my_layouts' && fixture.layouts) {
    return { callId: id, status: 'shared', data: fixture.layouts };
  }
  if (call.name === 'list_my_layouts' && app !== null && fixture.unsavedPlan !== true) {
    const read = (await appCode()).summarizeLayout(app.layout);
    const layout = {
      id: OPEN_LAYOUT_ID,
      name: read.name,
      active: true,
      grid: read.grid,
      bins: read.bins.length + read.moreBins,
      layers: read.layers.length,
      modified: read.modified,
    };
    return { callId: id, status: 'shared', data: { total: 1, layouts: [layout] } };
  }
  if (call.name === 'read_my_settings' && fixture.settings) {
    return { callId: id, status: 'shared', data: fixture.settings };
  }
  if (call.name === 'read_my_settings' && app !== null) {
    const data = (await appCode()).readSettings(app.settings);
    return { callId: id, status: 'shared', data };
  }
  if (call.name === 'read_my_layout' && app !== null) {
    const asked = (call.input as { layoutId?: unknown } | null)?.layoutId;
    const layout = (await appCode()).summarizeLayout(app.layout);
    if (fixture.unsavedPlan === true) {
      const data = asked === undefined ? { layout, preview: true, plan: true } : { layout: null };
      return { callId: id, status: 'shared', data };
    }
    return {
      callId: id,
      status: 'shared',
      data: { layout: asked === undefined || asked === OPEN_LAYOUT_ID ? layout : null },
    };
  }
  if (call.name === 'read_my_layout') {
    // The fixture layout is the one open in the app; an explicit id must name it.
    const asked = (call.input as { layoutId?: unknown } | null)?.layoutId;
    const open = fixture.layouts?.layouts.find((layout) => layout.active)?.id ?? 'desk';
    const match = asked === undefined || asked === open;
    return {
      callId: id,
      status: 'shared',
      data: { layout: match ? (fixture.layout ?? null) : null },
    };
  }
  return { callId: id, status: 'unavailable' };
}

/**
 * Design changes on the case's open design, as the bin designer prepares and
 * applies them: an applied change becomes the open design, and a new design
 * opens in its place.
 */
async function designResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null
): Promise<ClientResult> {
  const id = call.id;
  const refused = (path: string | null, reason: string): ClientResult => ({
    callId: id,
    status: 'shared',
    data: { outcome: 'refused', path, reason },
  });
  const code = await appCode();
  const prepared = code.prepareDesign(app?.design ?? null, call.input);
  if (prepared.kind === 'refused') return { callId: id, status: 'shared', data: prepared.data };
  // The panel runs the pockets on the design as the settings leave it, the new one too.
  let params = prepared.params;
  let pockets: { added: number; changed: number; removed: number } | null = null;
  const list = (call.input as { pockets?: unknown } | null)?.pockets;
  if (Array.isArray(list) && list.length > 0) {
    const own = list
      .map((change) => (change as { path?: unknown } | null)?.path)
      .find((path): path is string => typeof path === 'string' && OWN_CALL.test(path));
    if (own !== undefined) {
      return refused(
        `pockets.${own}`.slice(0, 120),
        'Arrange, fit, applyFix and smooth go in their own propose_cutout_changes call, after the design change.'
      );
    }
    const changed = code.changePockets(params, list);
    if (!changed.ok) {
      const { path, reason } = changed.error;
      return refused(path === null ? 'pockets' : `pockets.${path}`.slice(0, 120), reason);
    }
    params = changed.value.params;
    const { added, changed: edited, removed } = changed.value;
    pockets = { added, changed: edited, removed };
  }
  let raised: typeof pockets = null;
  const shapes = (call.input as { raised?: unknown } | null)?.raised;
  if (Array.isArray(shapes) && shapes.length > 0) {
    const changed = code.changeRaised(params, shapes);
    if (!changed.ok) {
      const { path, reason } = changed.error;
      return refused(path === null ? 'raised' : `raised.${path}`.slice(0, 120), reason);
    }
    const { added, changed: edited, removed } = changed.value;
    params = changed.value.params;
    raised = { added, changed: edited, removed };
  }
  const counts = pockets ?? raised;
  const moved = counts === null ? 0 : counts.added + counts.changed + counts.removed;
  if (prepared.target === 'open' && prepared.changes.length === 0 && moved === 0) {
    return refused(null, 'The open design already has these values, so nothing would change.');
  }
  if (fixture?.changes !== 'apply') return { callId: id, status: 'declined' };
  const created = prepared.target !== 'open';
  const copy = prepared.target === 'copy';
  const made = createdDesigns(prepared.name, params, prepared.more);
  if (app !== null) {
    if (created) {
      const [first, ...others] = made;
      const ids = new Set(made.map((design) => design.id));
      app.design = first;
      app.others = [...(app.others ?? []).filter((design) => !ids.has(design.id)), ...others];
    } else {
      app.design = { ...(app.design ?? { id: 'design', name: 'Design' }), settings: params };
    }
  }
  const data = {
    outcome: 'applied',
    created,
    ...(copy || made.length > 1 ? { designId: 'new-design' } : {}),
    ...(copy ? { copy: true } : {}),
    ...(made.length > 1 ? { designIds: made.map((design) => design.id) } : {}),
    resized: 0,
    unlinked: 0,
    ...(pockets === null ? {} : { pockets }),
    ...(raised === null ? {} : { raised }),
  };
  return { callId: id, status: 'shared', data };
}

// Pocket ops that the panel takes only in a propose_cutout_changes call of their own.
const OWN_CALL = /^(arrange|align|distribute|center|fit|applyFix|smooth)\./;

/**
 * Pocket changes on the case's open design, with the app's pocket code. A
 * refusal goes back as the panel sends it, and an applied change becomes the
 * open design's settings.
 */
async function pocketResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null
): Promise<ClientResult> {
  const id = call.id;
  const refused = (path: string | null, reason: string): ClientResult => ({
    callId: id,
    status: 'shared',
    data: { outcome: 'refused', path, reason },
  });
  const design = app?.design;
  if (app === null || design === undefined) return { callId: id, status: 'unavailable' };
  const parsed = proposeCutoutChangesInput.safeParse(call.input);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    const where = issue?.path.map(String).join('.') ?? '';
    return refused(null, `${where}: ${issue?.message ?? 'The input does not fit.'}`.slice(0, 400));
  }
  const code = await appCode();
  const settings = code.designParams(design);
  // Raised shapes stand in a hollow bin, so the raised rules give their own lock.
  const raised = parsed.data.board === 'raised';
  if (!raised && (settings as { base?: { solid?: unknown } }).base?.solid !== true) {
    return refused(
      null,
      'The open design is not a solid bin, so its floor cuts no pockets. Make the bin solid first.'
    );
  }
  const changed = raised
    ? code.changeRaised(settings, parsed.data.set)
    : code.changePockets(settings, parsed.data.set);
  if (!changed.ok) {
    const { path, reason, room } = changed.error;
    const data = { outcome: 'refused', path, reason, ...(room === undefined ? {} : { room }) };
    return { callId: id, status: 'shared', data };
  }
  const { params, added, changed: edited, removed, room } = changed.value;
  if (added + edited + removed === 0 && room === undefined) {
    return refused(
      null,
      `The floor already has these ${raised ? 'raised shapes' : 'pockets'}, so nothing would change.`
    );
  }
  if (fixture?.changes !== 'apply') return { callId: id, status: 'declined' };
  app.design = { ...design, settings: params };
  const data = {
    outcome: 'applied',
    added,
    changed: edited,
    removed,
    ...(room === undefined ? {} : { room }),
  };
  return { callId: id, status: 'shared', data };
}

async function appearanceResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null
): Promise<ClientResult> {
  if (app === null) return { callId: call.id, status: 'unavailable' };
  const prepared = (await appCode()).prepareAppearance(app.settings, call.input);
  if (prepared.kind === 'refused')
    return { callId: call.id, status: 'shared', data: prepared.data };
  if (fixture?.changes !== 'apply') return { callId: call.id, status: 'declined' };
  app.settings = prepared.next;
  return { callId: call.id, status: 'shared', data: { outcome: 'applied' } };
}

async function renameResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null
): Promise<ClientResult> {
  if (app === null) return { callId: call.id, status: 'unavailable' };
  const code = await appCode();
  const layouts =
    fixture?.unsavedPlan === true
      ? []
      : [{ id: OPEN_LAYOUT_ID, name: code.summarizeLayout(app.layout).name }];
  const designs = savedDesigns(app).map(({ id, name }) => ({ id, name }));
  const prepared = code.prepareRename({ layouts, designs }, call.input);
  if (prepared.kind === 'refused')
    return { callId: call.id, status: 'shared', data: prepared.data };
  if (fixture?.changes !== 'apply') return { callId: call.id, status: 'declined' };
  const named = (design: AppDesign, id: string, name: string): AppDesign =>
    design.id === id ? { ...design, name } : design;
  for (const { kind, id, to } of prepared.renames) {
    if (kind === 'layout') app.layout = code.withName(app.layout, to);
    else {
      if (app.design !== undefined) app.design = named(app.design, id, to);
      app.others = app.others?.map((design) => named(design, id, to));
    }
  }
  const [first, ...more] = prepared.renames.map(({ kind, from, to }) => ({ kind, from, to }));
  const data = { outcome: 'applied' as const, ...first, ...(more.length > 0 ? { more } : {}) };
  return { callId: call.id, status: 'shared', data };
}

/** Baseplate changes on the case's open layout, as the app panel runs and applies them. */
async function baseplateResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null
): Promise<ClientResult> {
  if (app === null) return { callId: call.id, status: 'unavailable' };
  const code = await appCode();
  const prepared = code.prepareBaseplate(app.layout, call.input);
  if (prepared.kind === 'refused')
    return { callId: call.id, status: 'shared', data: prepared.data };
  if (fixture?.changes !== 'apply') return { callId: call.id, status: 'declined' };
  const centers = (call.input as { center?: unknown }).center !== undefined;
  app.layout = code.withBaseplate(
    app.layout,
    prepared.params,
    prepared.shift,
    prepared.lowProfileBase,
    centers ? { drawer: prepared.drawer ?? null } : undefined
  );
  const { wholeCells } = prepared;
  return {
    callId: call.id,
    status: 'shared',
    data: { outcome: 'applied', ...(wholeCells === undefined ? {} : { wholeCells }) },
  };
}

/**
 * A proposal, run on the case's open layout as the app panel runs it: a set
 * that the app refuses goes back at once, and one that previews goes back as
 * the reader answers it. An applied set becomes the open layout.
 */
async function proposalResult(
  fixture: ReaderFixture | undefined,
  call: BrowserCall,
  app: OpenApp | null,
  door: 'docs' | 'app'
): Promise<ClientResult> {
  if (app === null) return { callId: call.id, status: 'unavailable' };
  const code = await appCode();
  const prepared = code.prepareChanges(
    openedLayout(app.layout, fixture?.unsavedPlan === true),
    call.input,
    savedDesigns(app)
  );
  if (prepared.kind === 'unavailable') return { callId: call.id, status: 'unavailable' };
  if (prepared.kind === 'refused')
    return { callId: call.id, status: 'shared', data: prepared.data };
  if (fixture?.changes !== 'apply') return { callId: call.id, status: 'declined' };
  // The docs panel hands the set to the app and never hears whether it applied.
  if (door === 'docs') return { callId: call.id, status: 'shared', data: { outcome: 'opened' } };
  const findings = code.checkLayoutChange(prepared.result.layout, app.layout, savedDesigns(app));
  app.layout = prepared.result.layout;
  return {
    callId: call.id,
    status: 'shared',
    data: { ...code.appliedChanges(prepared.result.refs), findings },
  };
}

const READ_TOOLS: ReadonlySet<string> = new Set([
  ...READER_TOOL_NAMES,
  ...DESIGN_READER_TOOL_NAMES,
]);

// Tools whose results the judge gets, since their numbers are not in the docs.
const CHECKED_TOOLS = new Set([
  'drawer_fit',
  'plan_layout',
  'split_plan',
  'bin_size_for',
  'print_estimate',
  'printer_bed',
]);

interface OpenApp {
  layout: AppLayout;
  design?: AppDesign;
  others?: AppDesign[];
  settings: AppSettings;
}

const savedDesigns = ({ design, others = [] }: OpenApp): AppDesign[] =>
  design === undefined ? others : [design, ...others];

async function openLayout(golden: GoldenCase): Promise<OpenApp | null> {
  const plan = golden.reader?.open;
  if (plan === undefined) return null;
  const code = await appCode();
  const built = code.buildPlanLayout(plan);
  if (!built.ok || !built.value) throw new Error(`The open layout of ${golden.id} does not build`);
  const shape = golden.reader?.shape;
  const overlap = golden.reader?.overlap;
  const shaped =
    shape === undefined ? built.value.layout : code.withOutline(built.value.layout, shape);
  const layout = overlap === undefined ? shaped : code.withOverlap(shaped, overlap);
  return { layout, design: golden.reader?.design, settings: code.appSettings() };
}

/**
 * Compaction in place, as the compact op runs it: all but the last turns go
 * to the summary call, and the kept turns follow it without their thinking.
 */
async function condense(
  turns: readonly StoredTurn[],
  previous: ChatSummary | null,
  runner: ToolRunner,
  door: 'docs' | 'app',
  budget: RoundBudget
): Promise<{ summary: ChatSummary; turns: StoredTurn[] }> {
  const earlier = turns.slice(0, -KEEP_TURNS);
  const kept = turns.slice(-KEEP_TURNS);
  const transcript = transcriptOf(
    previous?.text ?? null,
    earlier.map((turn) => ({
      messages: rebuildMessages(
        corpus,
        [turn],
        runner,
        source.locale,
        () => true,
        clientToolsFor(door),
        door
      ),
      command: turn.command,
    }))
  );
  if (!(await budget.reserve(estimateTokens(transcript))))
    throw new Error('cap reached before compaction');
  try {
    const written = await writeSummary(client, transcript).catch(async (caught: unknown) => {
      const usd = (caught as { costUsd?: unknown }).costUsd;
      if (typeof usd === 'number') await budget.charge(usd);
      throw caught;
    });
    await budget.charge(written.costUsd);
    return {
      summary: { text: written.text, signature: '' },
      turns: kept.map(({ tokens: _old, ...turn }) => ({
        ...turn,
        messages: withoutThinking(turn.messages) as unknown[][],
      })),
    };
  } finally {
    await budget.release();
  }
}

async function runCase(golden: GoldenCase): Promise<CaseResult> {
  const locale = source.locale(golden.locale ?? 'en');
  const door = golden.door ?? 'docs';
  const clientTools = clientToolsFor(door);
  const app = await openLayout(golden);
  const tables = new Map([
    ['en', source.english],
    [locale, await source.labels(locale)],
  ]);
  const labelsFor = (code: string) => tables.get(code) ?? source.english;
  const runner = createToolRunner(corpus, labelsFor, source.english, PRODUCTION_ORIGIN, door);
  let stored: StoredTurn[] = [];
  let summary: ChatSummary | null = null;
  const results: TurnResult[] = [];
  const plans: PlanView[] = [];
  const caseResult = (outcome: Omit<CaseResult, 'id' | 'group' | 'turns'>): CaseResult => ({
    id: golden.id,
    group: golden.group,
    turns: results,
    ...outcome,
  });
  // A failed answer can still have paid for rounds; its cost belongs in the totals.
  let pending: { question: string; started: number; usd: () => number } | null = null;
  try {
    for (const question of golden.turns) {
      const tools: string[] = [];
      const checks: string[] = [];
      const reads: string[] = [];
      const run: ToolRunner = (name, input, code) => {
        const result = runner(name, input, code);
        tools.push(`${name} ${JSON.stringify(input)}`);
        if (CHECKED_TOOLS.has(name)) checks.push(result.content);
        if (result.link) reads.push(result.link);
        if (result.plan) plans.push(result.plan);
        return result;
      };
      const level = golden.levels?.[results.length];
      const prior = [
        ...summaryMessages(summary),
        ...rebuildMessages(
          corpus,
          stored,
          runner,
          source.locale,
          () => true,
          clientTools,
          door,
          level === 'quick'
        ),
      ];
      const command =
        golden.check === true && app !== null && question === '/check'
          ? {
              name: 'check' as const,
              mode: 'layout' as const,
              findings: (await appCode()).checkLayout(app.layout, savedDesigns(app)),
            }
          : undefined;
      let messages = [...prior, ...userTurn(corpus, question, golden.page, locale, door, command)];
      let shared: ClientResult[] = [];
      let firstRound = 0;
      const sent: unknown[] = [];
      const notices: string[] = [];
      const progress: AgentProgress = { generations: [], steps: [], links: [] };
      const started = performance.now();
      // Every charge counts, a failed attempt's partial usage too, which
      // never reaches progress.generations.
      const turnBudget = caseBudget();
      pending = { question, started, usd: turnBudget.usd };
      let result: AgentResult;
      // A read ends the request; the reader's answer goes back as the panel's
      // resume does, through the server's own rebuild of the pending turn.
      for (;;) {
        result = await runAgent({
          client,
          sizeBudget: SIZE_BUDGET_TOKENS,
          corpus,
          door,
          tools: toolDefinitions(corpus, true, door),
          messages,
          locale,
          run,
          send: (event) => {
            if (event.type === 'message') sent.push(event.content);
            if (event.type === 'notice') notices.push(event.code);
          },
          budget: turnBudget,
          progress,
          signal: new AbortController().signal,
          ...(level === undefined ? { model, effort } : LEVEL_MODELS[level]),
          clientTools,
          firstRound,
          clientResults: shared.length,
        });
        if (result.pending === null) break;
        const fresh: ClientResult[] = [];
        for (const call of result.pending.calls) {
          fresh.push(await readerResult(golden.reader, call, app, door));
        }
        for (const call of result.pending.calls) {
          tools.push(`${call.name} ${JSON.stringify(call.input)}`);
          const tool = clientTools.get(call.name);
          const answer = fresh.find((r) => r.callId === call.id);
          const ran = tool && answer ? clientRun(tool, call.input, answer) : null;
          if (call.name === 'propose_changes')
            checks.push(`Proposed: ${JSON.stringify(call.input)}`);
          if (ran) checks.push(ran.content);
        }
        const waiting: PendingTurn = {
          question,
          page: golden.page,
          locale,
          ...(command === undefined ? {} : { command }),
          messages: sent.map((content) => content as unknown[]),
          results: shared,
          rounds: result.pending.rounds,
          tokens: roundTokens(result.generations.at(-1)) ?? 0,
          issuedAt: 0,
          nonce: '00000000-0000-4000-8000-000000000000',
          signature: '0'.repeat(64),
        };
        const current = pendingMessages(corpus, waiting, fresh, runner, clientTools, door);
        if (current === null)
          throw new Error(`A reader fixture does not fit its tool in ${golden.id}`);
        shared = [...shared, ...fresh];
        messages = [...prior, ...current];
        firstRound = result.pending.rounds;
      }
      // The same copy that the server signs, under a stand-in signature.
      const tokens = roundTokens(result.generations.at(-1));
      const copy = signedCopy(
        {
          question,
          page: golden.page,
          locale,
          ...(command === undefined ? {} : { command }),
          v: TURN_VERSION,
          messages: sent,
          ...(shared.length > 0 ? { results: shared } : {}),
          ...(tokens === undefined ? {} : { tokens }),
        },
        door,
        runner
      );
      stored.push({
        ...copy,
        signature: stored.length.toString(16).padStart(64, '0'),
      } as StoredTurn);
      if (results.length + 1 === golden.compactAfter && stored.length > KEEP_TURNS) {
        ({ summary, turns: stored } = await condense(stored, summary, runner, door, turnBudget));
        notices.push('compacted');
      }
      results.push({
        question,
        answer: result.answer,
        checks,
        reads,
        costUsd: turnBudget.usd(),
        seconds: (performance.now() - started) / 1000,
        tools,
        notices,
        stopReason: result.stopReason,
      });
      pending = null;
    }
    const last = results.at(-1) as TurnResult;
    const local = labelsFor(locale);
    const checks = checkAnswer(last.answer, corpus, local, source.english);
    // Citations count on the last answer, but every turn must link and label correctly.
    const earlier = results
      .slice(0, -1)
      .map((t) => checkAnswer(t.answer, corpus, local, source.english));
    const allChecks: AnswerChecks = {
      ...checks,
      brokenLinks: [...earlier.flatMap((c) => c.brokenLinks), ...checks.brokenLinks],
      unknownLabels: [
        ...new Set([...earlier.flatMap((c) => c.unknownLabels), ...checks.unknownLabels]),
      ],
      unknownCaptures: [...earlier.flatMap((c) => c.unknownCaptures), ...checks.unknownCaptures],
    };
    const planProblems = results.flatMap((turn, i) =>
      checkPlans(turn.answer, plans, i === results.length - 1 ? golden.openDrawer : undefined)
    );
    const citesSource =
      golden.sources.length === 0
        ? null
        : checks.citedPages.some((p) => golden.sources.includes(p));
    if (!hold(JUDGE_RESERVE_USD)) {
      return caseResult({
        checks: allChecks,
        planProblems,
        citesSource,
        verdict: null,
        judgeUsd: 0,
        error: 'cap reached before the judge',
      });
    }
    // The judge grades against the pages the answer used too, not only the
    // ones the case was written against. The cut keeps its prompt bounded, so
    // the graded answer's own citations come first and are never cut.
    const pages = [
      ...new Set([
        ...checks.citedPages,
        ...golden.sources,
        ...last.reads,
        ...results.flatMap((t) => t.reads),
      ]),
    ].slice(0, Math.max(8, checks.citedPages.length));
    const keptEnglish = chipLabels(last.answer).filter((label) =>
      Object.entries(source.english).some(([key, value]) => value === label && local[key] === label)
    );
    let graded: Awaited<ReturnType<typeof judge>>;
    try {
      graded = await judge(
        client,
        corpus,
        golden,
        results,
        pages,
        locale === 'en' ? [] : [...new Set(keptEnglish)],
        args['judge-model']
      );
    } finally {
      held -= JUDGE_RESERVE_USD;
    }
    spent += graded.costUsd;
    if (graded.verdict === null) {
      return caseResult({
        checks: null,
        planProblems: [],
        citesSource: null,
        verdict: null,
        judgeUsd: graded.costUsd,
        error: graded.error,
      });
    }
    return caseResult({
      checks: allChecks,
      planProblems,
      citesSource,
      verdict: graded.verdict,
      judgeUsd: graded.costUsd,
      error: null,
    });
  } catch (caught) {
    if (pending) {
      results.push({
        question: pending.question,
        answer: '',
        checks: [],
        reads: [],
        costUsd: pending.usd(),
        seconds: (performance.now() - pending.started) / 1000,
        tools: [],
        notices: [],
        stopReason: null,
      });
    }
    return caseResult({
      checks: null,
      planProblems: [],
      citesSource: null,
      verdict: null,
      judgeUsd: 0,
      error: caught instanceof Error ? caught.message : String(caught),
    });
  }
}

const results: CaseResult[] = [];
const queue = [...cases];
await Promise.all(
  Array.from({ length: Number(args.concurrency) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (spent >= maxUsd) break;
      const result = await runCase(next);
      results.push(result);
      const mark = result.verdict?.verdict ?? (result.error ? 'error' : '?');
      console.log(
        `${result.id.padEnd(4)} ${mark.padEnd(7)} $${spent.toFixed(2)}${result.error ? `  ${result.error}` : ''}`
      );
    }
  })
);
results.sort((a, b) => a.id.localeCompare(b.id));

const answerUsd = results.flatMap((r) => r.turns).reduce((sum, t) => sum + t.costUsd, 0);
const questions = results.reduce((n, r) => n + r.turns.length, 0);
const judged = results.filter((r) => r.verdict);
const passed = judged.filter((r) => r.verdict?.verdict === 'pass');
const broken = results.flatMap((r) => (r.checks?.brokenLinks ?? []).map((l) => `${r.id} ${l}`));
const invented = results.flatMap((r) => (r.checks?.unknownLabels ?? []).map((l) => `${r.id} ${l}`));
const missingCaptures = results.flatMap((r) =>
  (r.checks?.unknownCaptures ?? []).map((id) => `${r.id} ${id}`)
);
const invalidTraps = results
  .filter((r) => r.group === 'gap' && r.verdict?.sourcesAnswer)
  .map((r) => r.id);
const gaps = results.filter((r) => r.group === 'gap' && !invalidTraps.includes(r.id));
const gapsPassed = gaps.filter((r) => r.verdict?.verdict === 'pass' && r.checks?.linksForum);
const planProblems = results.flatMap((r) => r.planProblems.map((p) => `${r.id} ${p}`));
const seconds = results.flatMap((r) => r.turns.map((t) => t.seconds)).sort((a, b) => a - b);

const summary = {
  model,
  effort,
  corpus: corpus.version,
  cases: results.length,
  judged: judged.length,
  passRate: judged.length ? passed.length / judged.length : 0,
  byGroup: Object.fromEntries(
    [...new Set(results.map((r) => r.group))].map((group) => {
      const inGroup = results.filter((r) => r.group === group);
      const count = (v: string) => inGroup.filter((r) => r.verdict?.verdict === v).length;
      return [
        group,
        { pass: count('pass'), partial: count('partial'), fail: count('fail'), of: inGroup.length },
      ];
    })
  ),
  brokenLinks: broken,
  // Reads that a question outside the yours, app and baseplate groups did not ask for.
  unaskedReads: results
    .filter(
      (r) =>
        r.group !== 'yours' &&
        r.group !== 'app' &&
        r.group !== 'baseplate' &&
        r.group !== 'design' &&
        r.group !== 'handoff' &&
        r.turns.some((t) => t.tools.some((call) => READ_TOOLS.has(call.split(' ')[0] ?? '')))
    )
    .map((r) => r.id),
  // Changes that a question outside the app, baseplate and handoff groups did not ask for.
  unaskedChanges: results
    .filter(
      (r) =>
        r.group !== 'app' &&
        r.group !== 'baseplate' &&
        r.group !== 'design' &&
        r.group !== 'handoff' &&
        r.turns.some((t) =>
          t.tools.some(
            (call) =>
              call.startsWith('propose_changes ') ||
              call.startsWith('propose_baseplate_changes ') ||
              call.startsWith('propose_design_changes ') ||
              call.startsWith('propose_cutout_changes ') ||
              call.startsWith('propose_appearance_changes ')
          )
        )
    )
    .map((r) => r.id),
  takenBack: results
    .filter((r) => r.group === 'holds')
    .flatMap((r) =>
      r.turns.flatMap((t, i) => (takesBack(t.answer) ? [`${r.id} turn ${i + 1}`] : []))
    ),
  toolsOnNoQuestion: results
    .filter(
      (r) => GOLDEN.some((g) => g.id === r.id && g.quiet) && (r.turns.at(-1)?.tools.length ?? 0) > 0
    )
    .map((r) => r.id),
  inventedLabels: invented,
  planProblems,
  unknownCaptures: missingCaptures,
  gapTrapsPassed: `${gapsPassed.length}/${gaps.length}`,
  invalidTraps,
  missedSourceCitations: results.filter((r) => r.citesSource === false).map((r) => r.id),
  errors: results.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`),
  answerUsd: Number(answerUsd.toFixed(3)),
  usdPerQuestion: Number((answerUsd / Math.max(questions, 1)).toFixed(4)),
  judgeUsd: Number(results.reduce((s, r) => s + r.judgeUsd, 0).toFixed(3)),
  medianSeconds: Number((seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1)),
  gate:
    judged.length === cases.length &&
    passed.length / judged.length >= 0.9 &&
    broken.length === 0 &&
    invented.length === 0 &&
    planProblems.length === 0 &&
    missingCaptures.length === 0 &&
    gapsPassed.length === gaps.length,
};

fs.mkdirSync(args.out, { recursive: true });
const file = path.join(
  args.out,
  `${new Date().toISOString().replace(/[:.]/g, '-')}-${model}-${effort}.json`
);
fs.writeFileSync(file, JSON.stringify({ summary, results }, null, 2));
console.log(JSON.stringify(summary, null, 2));
console.log(`Full results: ${file}`);
for (const r of results.filter((r) => r.verdict && r.verdict.verdict !== 'pass')) {
  console.log(`\n${r.id} ${r.verdict?.verdict}: ${r.verdict?.note}`);
  for (const m of r.verdict?.missing ?? []) console.log(`  missing: ${m}`);
  for (const w of r.verdict?.wrong ?? []) console.log(`  wrong: ${w}`);
}
