// @vitest-environment node
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { raisedShapeFloors } from './scenarios/raisedShapeFloors';

runExportIntegrity(raisedShapeFloors);
