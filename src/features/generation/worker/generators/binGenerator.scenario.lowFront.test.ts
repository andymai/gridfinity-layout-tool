// @vitest-environment node
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { lowFront } from './scenarios/lowFront';

runScenarios(lowFront);
