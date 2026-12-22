// @vitest-environment node
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { cutoutCorners } from './scenarios/cutoutCorners';

runScenarios(cutoutCorners);
