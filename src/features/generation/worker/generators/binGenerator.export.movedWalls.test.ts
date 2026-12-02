// @vitest-environment node
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { movedWalls } from './scenarios/movedWalls';

runExportIntegrity(movedWalls);
