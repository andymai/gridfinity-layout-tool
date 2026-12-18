// @vitest-environment node
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { raisedShapes } from './scenarios/raisedShapes';

runExportIntegrity(raisedShapes);
