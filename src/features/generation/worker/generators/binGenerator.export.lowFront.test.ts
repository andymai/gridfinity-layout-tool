// @vitest-environment node
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { lowFront } from './scenarios/lowFront';

runExportIntegrity(lowFront);
