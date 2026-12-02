// @vitest-environment node
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { movedWalls } from './scenarios/movedWalls';

runScenarios(movedWalls);
