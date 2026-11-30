// @vitest-environment node
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { trapezoidCutouts } from './scenarios/trapezoidCutouts';

runExportIntegrity(trapezoidCutouts);
