// @vitest-environment node
import { beforeAll } from 'vitest';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { wallTexture } from './scenarios/wallTexture';

beforeAll(initMeshEngine, 30_000);

runScenarios(wallTexture);
