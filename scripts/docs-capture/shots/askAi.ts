import type { Locator, Page } from '@playwright/test';
import { ASK_AI_ON, standInForAskAi } from '../askAi';
import type { StandInReply, StandInRequest } from '../askAi';
import { WORKBENCH } from '../fixtures';
import { label } from '../labels';
import { DESKTOP } from '../session';
import type { DocsSession, Shot } from '../session';
import { openDesigner } from './apps';
import { gridArea, openLayouts } from './layoutEditor';

const panel = (page: Page): Locator => page.locator('#ask-ai-panel');
const question = (page: Page): Locator => panel(page).locator('textarea');

async function openAskAi(
  s: DocsSession,
  title: string,
  reply: (request: StandInRequest) => StandInReply | Promise<StandInReply>
): Promise<void> {
  await standInForAskAi(s.page, title, reply);
  await openLayouts(s, WORKBENCH);
  await openPanel(s);
}

async function openPanel(s: DocsSession): Promise<void> {
  await s.ui.preClick(
    s.page.getByRole('button', { name: label('askAi.title'), exact: true }).first()
  );
  await s.until(question(s.page));
  // The tool fits itself to the room that the column leaves.
  await s.page.waitForTimeout(600);
  await s.ui.warm(30);
}

async function ask(s: DocsSession, text: string, shown: Locator): Promise<void> {
  await question(s.page).fill(text);
  await question(s.page).press('Enter');
  await s.until(shown);
  await s.page.waitForTimeout(400);
  await s.ui.warm(30);
}

// Each window is as tall as its chat, so the column shows whole with no empty half.
const READ_VIEWPORT = { width: 1440, height: 700 };
const CHANGE_VIEWPORT = { width: 1440, height: 980 };
const PLAN_VIEWPORT = { width: 1440, height: 860 };
const DESIGNER_PANEL_EDGE = 320;

const askAiPanel: Shot = {
  id: 'getting-started-ask-ai-panel',
  kind: 'still',
  storage: ASK_AI_ON,
  async take(s) {
    await openAskAi(s, 'Workbench', () => ({ text: '' }));
    const button = await s.box(
      s.page.getByRole('button', { name: label('askAi.title'), exact: true }).first()
    );
    const column = await s.box(panel(s.page));
    // Beside the button and in the empty part of the column, so no marker hides a control.
    await s.markers([
      { n: 1, x: button.x + button.width + 17, y: button.y + button.height / 2 },
      { n: 2, x: column.x + column.width / 2, y: column.y + column.height * 0.72 },
    ]);
    await s.still({ x: 0, y: 0, ...DESKTOP });
  },
};

const askAiRead: Shot = {
  id: 'getting-started-ask-ai-read',
  kind: 'still',
  viewport: READ_VIEWPORT,
  storage: ASK_AI_ON,
  async take(s) {
    await openAskAi(s, 'The largest bin', () => ({
      calls: [{ id: 'read-layout', name: 'read_my_layout', input: {} }],
      steps: [
        {
          id: 'read-layout',
          kind: 'yours',
          state: 'waiting',
          label: label('askAi.step.readLayout'),
          key: 'readLayout',
        },
      ],
    }));
    await ask(
      s,
      'Which of my bins is the largest?',
      s.page.getByRole('button', { name: label('askAi.request.allowChat') })
    );
    await s.still(await s.box(panel(s.page)));
  },
};

const askAiChange: Shot = {
  id: 'getting-started-ask-ai-change',
  kind: 'still',
  viewport: CHANGE_VIEWPORT,
  storage: ASK_AI_ON,
  async take(s) {
    const layerId = (): Promise<string> =>
      s.page.evaluate(async () => {
        const { useLayoutStore } = (await import('/src/core/store/index.ts' satisfies string)) as {
          useLayoutStore: { getState(): { layout: { layers: { id: string }[] } } };
        };
        return useLayoutStore.getState().layout.layers[0].id;
      });
    await openAskAi(s, 'Bins for glue and pencils', async () => {
      const layer = { id: await layerId() };
      const bin = (ref: string, x: number, width: number, name: string) => ({
        op: 'addBin',
        ref,
        layer,
        x,
        y: 5,
        width,
        depth: 2,
        height: 6,
        label: name,
      });
      return {
        calls: [
          {
            id: 'add-bins',
            name: 'propose_changes',
            input: {
              summary: 'Add a glue bin and a pencil bin at the back right',
              ops: [bin('glue', 6, 2, 'Glue'), bin('pencils', 8, 1, 'Pencils')],
            },
          },
        ],
        steps: [
          {
            id: 'add-bins',
            kind: 'change',
            state: 'waiting',
            label: label('askAi.step.proposeChanges'),
            key: 'proposeChanges',
          },
        ],
      };
    });
    await ask(
      s,
      'Add a bin for glue and a bin for pencils in the free corner.',
      s.page.getByRole('button', { name: label('askAi.change.apply'), exact: true })
    );
    const column = await s.box(panel(s.page));
    const left = (await gridArea(s, WORKBENCH.width, WORKBENCH.depth)).x - 12;
    // From the top of the column down, so the crop holds no strip of the header.
    await s.still({
      x: left,
      y: column.y,
      width: column.x + column.width - left,
      height: column.height,
    });
  },
};

const askAiDesign: Shot = {
  id: 'getting-started-ask-ai-design',
  kind: 'still',
  storage: ASK_AI_ON,
  async take(s) {
    await standInForAskAi(s.page, 'A taller marker bin', () => ({
      calls: [
        {
          id: 'taller',
          name: 'propose_design_changes',
          input: {
            summary: 'Make the bin 9 units tall and add a label tab',
            target: 'open',
            set: [
              { path: 'height', value: 9 },
              { path: 'label.enabled', value: true },
            ],
          },
        },
      ],
      steps: [
        {
          id: 'taller',
          kind: 'change',
          state: 'waiting',
          label: label('askAi.step.proposeDesignChanges'),
          key: 'proposeDesignChanges',
        },
      ],
    }));
    await openDesigner(s, 'Marker bin', { width: 2, depth: 1, height: 6 });
    await openPanel(s);
    await ask(
      s,
      'Make this bin taller for markers, and add a label tab.',
      s.page.getByRole('button', { name: label('askAi.change.apply'), exact: true })
    );
    await s.ui.waitBuilt();
    await s.ui.warm(40);
    const column = await s.box(panel(s.page));
    await s.still({
      x: DESIGNER_PANEL_EDGE,
      y: column.y,
      width: column.x + column.width - DESIGNER_PANEL_EDGE,
      height: column.height,
    });
  },
};

const SPICE_PLAN = {
  title: 'Spice drawer',
  drawer: { width: 450, depth: 380, unit: 'mm' },
  categories: ['Everyday', 'Baking', 'Refills'],
  bins: [
    { label: 'Salt and pepper', width: 2, depth: 2, height: 6, category: 'Everyday' },
    { label: 'Everyday jars', width: 4, depth: 3, height: 6, category: 'Everyday', count: 2 },
    { label: 'Baking jars', width: 3, depth: 3, height: 6, category: 'Baking', count: 2 },
    { label: 'Vanilla', width: 2, depth: 3, height: 6, category: 'Baking' },
    { label: 'Refill bags', width: 5, depth: 3, height: 6, category: 'Refills', count: 2 },
  ],
};

const askAiPlan: Shot = {
  id: 'getting-started-ask-ai-plan',
  kind: 'still',
  viewport: PLAN_VIEWPORT,
  storage: ASK_AI_ON,
  async take(s) {
    await openAskAi(s, 'Spice drawer plan', async () => {
      // The app's own planner, as the server runs it, so the card shows a real plan.
      const plan = await s.page.evaluate(async (input) => {
        const tools = (await import('/src/agent/tools/planLayout.ts' satisfies string)) as {
          runPlanLayout(plan: unknown, context: { origin: string }): { plan: object | null };
        };
        const contract = (await import('/src/agent/contract/planLayout.ts' satisfies string)) as {
          planLayoutInput: { parse(value: unknown): unknown };
        };
        return tools.runPlanLayout(contract.planLayoutInput.parse(input), {
          origin: window.location.origin,
        }).plan;
      }, SPICE_PLAN);
      if (plan === null) throw new Error('the planner gave no plan');
      const { handle } = plan as { handle: string };
      return {
        plan,
        steps: [
          {
            id: 'plan',
            kind: 'plan',
            state: 'done',
            label: label('askAi.step.planNamed', { title: SPICE_PLAN.title }),
            key: 'planNamed',
            vars: { title: SPICE_PLAN.title },
          },
        ],
        text: `Your drawer fits a grid of 10 × 9 units. This plan gives the everyday jars, the baking jars and the refill bags a block each.\n\n[[plan:${handle}]]\n\nOpen it to move the bins, then save it as a new layout.`,
      };
    });
    await ask(
      s,
      '/plan 450x380 spices',
      s.page.getByRole('button', { name: label('askAi.plan.open') }).first()
    );
    await s.still(await s.box(panel(s.page)));
  },
};

const askAiCommands: Shot = {
  id: 'getting-started-ask-ai-commands',
  kind: 'still',
  storage: ASK_AI_ON,
  async take(s) {
    await openAskAi(s, 'Workbench', () => ({ text: '' }));
    await question(s.page).fill('/');
    const menu = s.page.getByRole('listbox', { name: label('askAi.command.menu') });
    await s.until(menu);
    await s.ui.warm(20);
    const column = await s.box(panel(s.page));
    const top = (await s.box(menu)).y - 8;
    await s.still({
      x: column.x,
      y: top,
      width: column.width,
      height: column.y + column.height - top,
    });
  },
};

export const ASK_AI: readonly Shot[] = [
  askAiPanel,
  askAiRead,
  askAiChange,
  askAiDesign,
  askAiPlan,
  askAiCommands,
];
