// @vitest-environment node
import { beforeAll } from 'vitest';
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { wallTexture } from './scenarios/wallTexture';

beforeAll(initMeshEngine, 30_000);

runExportIntegrity(wallTexture);
