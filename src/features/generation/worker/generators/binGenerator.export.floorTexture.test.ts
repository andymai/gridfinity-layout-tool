// @vitest-environment node
import { beforeAll } from 'vitest';
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { floorTexture } from './scenarios/floorTexture';

beforeAll(initMeshEngine, 30_000);

runExportIntegrity(floorTexture);
