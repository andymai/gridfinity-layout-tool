// @vitest-environment node
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { trapezoidCutouts } from './scenarios/trapezoidCutouts';

runScenarios(trapezoidCutouts);
