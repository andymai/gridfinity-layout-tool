// @vitest-environment node
import { runExportIntegrity } from './__kernel-tests__/exportIntegrityRunner';
import { cutoutCorners } from './scenarios/cutoutCorners';

runExportIntegrity(cutoutCorners);
