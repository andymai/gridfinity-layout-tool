import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';
import { READER_TOOL_NAMES } from '../agent/index.js';
import { PLAN_APP_META } from './planApp.js';
import { createMcpServer, MCP_TOOL_NAMES } from './server.js';

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

async function listTools() {
  const client = await connect();
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

interface SchemaNode {
  readonly type?: string;
  readonly description?: string;
  readonly properties?: Record<string, SchemaNode>;
  readonly items?: SchemaNode;
  readonly anyOf?: readonly SchemaNode[];
  readonly oneOf?: readonly SchemaNode[];
}

/** Number fields that neither they nor their parent property describe. */
function bareNumbers(node: SchemaNode, path: string, parentDescribed: boolean): string[] {
  const fields = Object.entries(node.properties ?? {}).flatMap(([key, child]) => {
    const described = Boolean(child.description);
    const bare =
      (child.type === 'number' || child.type === 'integer') && !described && !parentDescribed;
    return [
      ...(bare ? [`${path}.${key}`] : []),
      ...bareNumbers(child, `${path}.${key}`, described),
    ];
  });
  const items = node.items ? bareNumbers(node.items, `${path}[]`, parentDescribed) : [];
  // A nullable object is an `anyOf` of the object and null.
  const branches = [...(node.anyOf ?? []), ...(node.oneOf ?? [])].flatMap((branch) =>
    bareNumbers(branch, path, parentDescribed)
  );
  return [...fields, ...items, ...branches];
}

describe('createMcpServer', () => {
  it('lists exactly the named tools, each with a title', async () => {
    const tools = await listTools();
    expect(new Set(tools.map((tool) => tool.name))).toEqual(MCP_TOOL_NAMES);
    for (const tool of tools) expect(tool.title, tool.name).toBeTruthy();
  });

  // The plugin directory reads the title from the annotations for its listing.
  it('repeats the title of each tool in its annotations', async () => {
    for (const tool of await listTools()) {
      expect(tool.annotations?.title, tool.name).toBe(tool.title);
    }
  });

  // An MCP client sees only the schema: a bare number invites millimetres
  // where the tool wants grid units.
  it('gives every number field its unit, on itself or its parent', async () => {
    const bare = (await listTools()).flatMap((tool) =>
      bareNumbers(tool.inputSchema as SchemaNode, tool.name, false)
    );
    expect(bare).toEqual([]);
  });

  // Descriptions are shared with Ask AI, whose browser tools and panel an
  // outside agent does not have.
  it('names no Ask AI tool or panel in what an outside agent reads', async () => {
    for (const tool of await listTools()) {
      const text = JSON.stringify([tool.description, tool.inputSchema]);
      expect(text, tool.name).not.toMatch(/panel/i);
      for (const name of READER_TOOL_NAMES) expect(text, tool.name).not.toContain(name);
    }
  });

  // The schemas are the public contract of the tools: a change here reaches
  // every client, so it shows up in review.
  it('keeps the input and output schema of each tool', async () => {
    const schemas = (await listTools()).map(({ name, inputSchema, outputSchema }) => ({
      name,
      inputSchema,
      outputSchema,
    }));
    expect(schemas).toMatchSnapshot();
  });

  it('finds a number with no unit inside a nullable object', () => {
    const nullable: SchemaNode = {
      type: 'object',
      properties: {
        grid: {
          anyOf: [{ type: 'object', properties: { width: { type: 'number' } } }, { type: 'null' }],
        },
      },
    };
    expect(bareNumbers(nullable, 'tool', false)).toEqual(['tool.grid.width']);
  });

  it('gives every number in a result its unit, on itself or its parent', async () => {
    const tools = await listTools();
    for (const tool of tools) expect(tool.outputSchema?.type, tool.name).toBe('object');
    const bare = tools.flatMap((tool) =>
      bareNumbers(tool.outputSchema as SchemaNode, tool.name, false)
    );
    expect(bare).toEqual([]);
  });

  it('returns each result as text and as structured content that agree', async () => {
    const client = await connect();
    const split = await client.callTool({
      name: 'split_plan',
      arguments: { grid: { width: 6, depth: 5 }, bed: { width: 18, unit: 'cm' } },
    });
    expect(split.structuredContent).toMatchObject({
      plateMm: { width: 252, depth: 210 },
      bedMm: { width: 180, depth: 180 },
      outcome: 'split',
      columns: 2,
      rows: 2,
    });
    expect((split.structuredContent as { pieces: unknown[] }).pieces).toHaveLength(4);
    expect(JSON.stringify(split.content)).toContain('It splits into 4 pieces');

    const plan = await client.callTool({
      name: 'plan_layout',
      arguments: {
        grid: { width: 3, depth: 2 },
        bins: [{ label: 'M3', width: 1, depth: 1, height: 3 }],
      },
    });
    const data = plan.structuredContent as { link: string; bins: { label: string }[] };
    expect(data.bins.map((bin) => bin.label)).toEqual(['M3']);
    const link = (plan.content as { type: string; uri?: string }[]).find(
      (part) => part.type === 'resource_link'
    );
    expect(data.link).toBe(link?.uri);
    const picture = (plan.content as { type: string; mimeType?: string; data?: string }[]).find(
      (part) => part.type === 'image'
    );
    expect(picture?.mimeType).toBe('image/png');
    expect(
      Buffer.from(picture?.data ?? '', 'base64')
        .subarray(1, 4)
        .toString()
    ).toBe('PNG');
    const view = (plan._meta as Record<string, { svg: string; width: number }>)[PLAN_APP_META];
    expect(view.svg).toContain('>M3<');
    expect(view.width).toBeGreaterThan(0);
    const empty = await client.callTool({
      name: 'plan_layout',
      arguments: { grid: { width: 3, depth: 2 }, bins: [] },
    });
    expect(empty._meta?.[PLAN_APP_META]).toBeUndefined();
    expect((empty.content as { type: string }[]).map((part) => part.type)).toEqual([
      'text',
      'resource_link',
    ]);

    const onBed = await client.callTool({
      name: 'plan_layout',
      arguments: {
        grid: { width: 6, depth: 2 },
        bins: [{ label: 'Tray', width: 6, depth: 2, height: 3 }],
        bed: { width: 180, unit: 'mm' },
      },
    });
    expect(onBed.structuredContent).toMatchObject({
      bedMm: { width: 180, depth: 180 },
      printInPieces: [{ label: 'Tray', count: 1, pieces: 2, pieceSize: { width: 3, depth: 2 } }],
    });
    const offBed = await client.callTool({
      name: 'plan_layout',
      arguments: { grid: { width: 6, depth: 2 }, bins: [], bed: { width: 30, unit: 'mm' } },
    });
    expect(offBed.isError).toBe(true);
    expect(JSON.stringify(offBed.content)).toContain(
      'A print bed side must be from 42 to 3000 mm.'
    );

    const fit = await client.callTool({
      name: 'drawer_fit',
      arguments: { widthMm: 400, depthMm: 300, heightMm: 80 },
    });
    expect(fit.structuredContent).toMatchObject({
      drawerMm: { width: 400, depth: 300, height: 80 },
      grid: { width: 9, depth: 7 },
      link: 'https://example.test/?drawer=400x300x80',
    });

    const sizes = await client.callTool({
      name: 'bin_size_for',
      arguments: { labels: ['zzqx no such thing'] },
    });
    expect(sizes.structuredContent).toEqual({
      sizes: [{ label: 'zzqx no such thing', common: null }],
    });
    expect(JSON.stringify(sizes.content)).toContain('no common size');

    const estimate = await client.callTool({
      name: 'print_estimate',
      arguments: { bins: [{ label: 'M3', width: 1, depth: 1, height: 3, count: 4 }] },
    });
    const { bins, total } = estimate.structuredContent as {
      bins: { count: number; gramsEach: number }[];
      total: { bins: number; grams: number; meters: number };
    };
    expect(bins).toHaveLength(1);
    expect(total.bins).toBe(4);
    expect(JSON.stringify(estimate.content)).toContain(
      `Total for 4 bins: ${total.grams} g, ${total.meters} m`
    );
    await client.close();
  });

  it('designs a bin, and changes it again through its link', async () => {
    const client = await connect();
    const first = await client.callTool({
      name: 'design_bin',
      arguments: {
        name: 'Screw tray',
        set: [
          { path: 'width', value: 3 },
          { path: 'height', value: 4 },
          { path: 'compartments.cols', value: 3 },
          { path: 'compartments.rows', value: 2 },
          { path: 'label.enabled', value: true },
          { path: 'scoop.enabled', value: true },
          { path: 'base.stackingLip', value: false },
        ],
      },
    });
    expect(first.isError).toBeFalsy();
    const data = first.structuredContent as {
      link: string;
      size: Record<string, number>;
      settings: { label: { enabled: boolean }; base: { stackingLip: boolean } };
    };
    expect(data.size).toMatchObject({
      width: 3,
      depth: 2,
      height: 4,
      widthMm: 126,
      heightMm: 28,
    });
    expect(data.settings.label.enabled).toBe(true);
    expect(data.settings.base.stackingLip).toBe(false);
    expect(data.link).toMatch(/^https:\/\/example\.test\/designer#design=v1\./);
    const link = (first.content as { type: string; uri?: string }[]).find(
      (part) => part.type === 'resource_link'
    );
    expect(link?.uri).toBe(data.link);
    const drawing = (first.content as { type: string; mimeType?: string; data?: string }[]).find(
      (part) => part.type === 'image'
    );
    expect(drawing?.mimeType).toBe('image/png');
    expect(
      Buffer.from(drawing?.data ?? '', 'base64')
        .subarray(1, 4)
        .toString()
    ).toBe('PNG');

    const second = await client.callTool({
      name: 'design_bin',
      arguments: { name: 'Tall tray', set: [{ path: 'height', value: 6 }], base: data.link },
    });
    expect(second.structuredContent).toMatchObject({
      name: 'Tall tray',
      size: { width: 3, height: 6 },
      changes: [{ path: 'height', from: 4, to: 6 }],
    });

    const plate = await client.callTool({
      name: 'baseplate_setup',
      arguments: {
        name: 'Bench',
        drawer: { width: 414, depth: 318, unit: 'mm' },
        bed: { width: 220, depth: 180, unit: 'mm' },
        set: [{ path: 'magnetHoles', value: true }],
      },
    });
    expect(plate.isError).toBeFalsy();
    expect(plate.structuredContent).toMatchObject({
      grid: { width: 9, depth: 7 },
      outcome: 'split',
      changes: [{ path: 'magnetHoles', from: false, to: true }],
    });
    const plateLink = (plate.structuredContent as { link: string }).link;
    expect(plateLink).toContain('/baseplate?drawer=414x318&name=Bench&bed=220x180&plate=');
    expect(plate.content).toContainEqual(
      expect.objectContaining({ type: 'resource_link', uri: plateLink })
    );
    const badPlate = await client.callTool({
      name: 'baseplate_setup',
      arguments: { grid: { width: 6, depth: 4 }, set: [{ path: 'paddingLeft', value: 500 }] },
    });
    expect(badPlate.isError).toBe(true);
    expect(badPlate.structuredContent).toBeUndefined();

    const wrenches = await client.callTool({
      name: 'design_bin',
      arguments: {
        name: 'Wrench tray',
        toolSet: { family: 'combinationWrench', units: 'metric', sizes: ['8', '10', '13'] },
      },
    });
    expect(wrenches.isError).toBeFalsy();
    expect(wrenches.structuredContent).toMatchObject({
      toolSet: { id: 'toolset-1', pockets: 3, fingerChannel: true },
      settings: { style: 'solid' },
    });
    expect((wrenches.structuredContent as { link: string }).link).toContain('#design=v2.');

    const bad = await client.callTool({
      name: 'design_bin',
      arguments: { name: 'Bad', set: [{ path: 'base.magnets', value: true }] },
    });
    await client.close();
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent).toBeUndefined();
    expect(JSON.stringify(bad.content)).toContain('base.magnets');
    expect(JSON.stringify(bad.content)).toContain('The settings of base are: style, ');
  });

  it('returns a refusal as text with no structured content', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'split_plan',
      arguments: { grid: { width: 6, depth: 5 }, bed: { width: 10, unit: 'mm' } },
    });
    await client.close();
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.stringify(result.content)).toContain('at least 42 mm');
  });

  it('ends the drawer_fit text with the drawer link', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'drawer_fit',
      arguments: { widthMm: 400, depthMm: 300, heightMm: 80 },
    });
    await client.close();
    const [part] = result.content as { type: string; text?: string }[];
    expect(part.text).toMatch(
      /\nPlan this drawer in the app: https:\/\/example\.test\/\?drawer=400x300x80$/
    );
  });

  // A drawer link opens whole units only, so a drawer under one unit gets the
  // plan that opens its half-unit grid.
  it('plans several drawers, with a picture and a link for each one', async () => {
    const client = await connect();
    const planned = await client.callTool({
      name: 'plan_drawers',
      arguments: {
        drawers: [
          { name: 'Top', grid: { width: 3, depth: 2, height: 6 } },
          { name: 'Deep', grid: { width: 3, depth: 2, height: 12 } },
        ],
        bins: [
          { label: 'PH2', width: 1, depth: 1, height: 3 },
          { label: 'Drill', width: 3, depth: 2, height: 10 },
        ],
      },
    });
    const data = planned.structuredContent as { drawers: { link: string }[] };
    const parts = planned.content as { type: string; uri?: string }[];
    expect(parts.filter((part) => part.type === 'image')).toHaveLength(2);
    expect(parts.filter((part) => part.type === 'resource_link').map((part) => part.uri)).toEqual(
      data.drawers.map((drawer) => drawer.link)
    );
  });

  it('designs several bins, with a drawing and a link for each one that it made', async () => {
    const client = await connect();
    const made = await client.callTool({
      name: 'design_bins',
      arguments: {
        designs: [
          { name: 'Screws', set: [{ path: 'width', value: 3 }] },
          { name: 'Broken', set: [{ path: 'width', value: 999 }] },
          { name: 'Tall', set: [{ path: 'height', value: 6 }] },
        ],
      },
    });
    const data = made.structuredContent as {
      results: { design: { link: string } | null; refusal: string | null }[];
    };
    expect(data.results.map((result) => result.design === null)).toEqual([false, true, false]);
    expect(data.results[1].refusal).toBeTruthy();
    const parts = made.content as { type: string; uri?: string }[];
    expect(parts.filter((part) => part.type === 'image')).toHaveLength(2);
    expect(parts.filter((part) => part.type === 'resource_link').map((part) => part.uri)).toEqual([
      data.results[0].design?.link,
      data.results[2].design?.link,
    ]);
  });

  it('checks a layout file, and gives its picture and a link to it', async () => {
    const client = await connect();
    const layout = {
      version: '1.0',
      name: 'Bit drawer',
      drawer: { width: 3, depth: 2, height: 6 },
      gridUnitMm: 42,
      heightUnitMm: 7,
      categories: [{ id: 'cat', name: 'Bits', color: '#3b82f6' }],
      layers: [{ id: 'base', name: 'Base', height: 6 }],
      bins: [
        {
          id: 'a',
          layerId: 'base',
          x: 0,
          y: 0,
          width: 2,
          depth: 1,
          height: 3,
          category: 'cat',
          label: 'PH2',
        },
      ],
    };
    const checked = await client.callTool({ name: 'check_layout', arguments: { layout } });
    const data = checked.structuredContent as { link: string; findings: unknown[] };
    expect(data.findings).toEqual([]);
    const parts = checked.content as { type: string; uri?: string; mimeType?: string }[];
    expect(parts.find((part) => part.type === 'resource_link')?.uri).toBe(data.link);
    expect(data.link).toContain('/#layout=v1.');
    expect(parts.find((part) => part.type === 'image')?.mimeType).toBe('image/png');

    const refused = await client.callTool({
      name: 'check_layout',
      arguments: { layout: { ...layout, bins: [{ ...layout.bins[0], x: 2 }] } },
    });
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent).toBeUndefined();
    expect(JSON.stringify(refused.content)).toContain('Bin 0 ');
  });

  it('sends a drawer under one grid unit to plan_layout with halfGrid', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'drawer_fit',
      arguments: { widthMm: 30, depthMm: 30 },
    });
    await client.close();
    const [part] = result.content as { type: string; text?: string }[];
    expect(result.isError).toBeFalsy();
    expect(part.text).not.toContain('?drawer=');
    expect(part.text).toMatch(
      /\nTo plan this drawer in the app, call plan_layout with it and halfGrid: true\.$/
    );
  });
});

describe('a server that makes print files on this computer', () => {
  const FILE_TOOLS = ['design_bin', 'design_bins', 'baseplate_setup', 'check_layout'];

  async function connectLocal(): Promise<Client> {
    const server = createMcpServer('https://example.test', 'test', undefined, false, '', () =>
      Promise.resolve('/home/me/My prints/bin.stl')
    );
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(clientSide);
    return client;
  }

  it('says which tools write, and serves no photo scan', async () => {
    vi.stubEnv('MCP_PHOTO_TRACE_ENABLED', 'true');
    try {
      const { tools } = await (await connectLocal()).listTools();
      const writes = tools.filter((tool) => tool.annotations?.readOnlyHint === false);
      expect(writes.map((tool) => tool.name).sort()).toEqual([...FILE_TOOLS].sort());
      expect(writes.map((tool) => tool.annotations?.idempotentHint)).toEqual(
        writes.map(() => false)
      );
      expect(tools.filter((tool) => tool.name.includes('photo'))).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('gives the path in the text and a file URI in the resource link', async () => {
    const result = await (
      await connectLocal()
    ).callTool({
      name: 'design_bin',
      arguments: { name: 'Cup', set: [{ path: 'width', value: 1 }], exportFormat: 'stl' },
    });
    expect(result.structuredContent).toMatchObject({ fileLink: '/home/me/My prints/bin.stl' });
    expect(JSON.stringify(result.content)).toContain('is on this computer');
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: 'resource_link', uri: 'file:///home/me/My%20prints/bin.stl' })
    );
  });
});
