import { useEffect } from 'react';
import type { AppTool } from '@/core/store/settings.types';
import { recordLastTool } from '@/shell/defaultLanding';

interface ToolRoute {
  isDesignerRoute: boolean;
  isBaseplateRoute: boolean;
  /** True on the designer and baseplate routes too. */
  isNonLayoutRoute: boolean;
}

function routeTool({ isDesignerRoute, isBaseplateRoute, isNonLayoutRoute }: ToolRoute) {
  if (isDesignerRoute) return 'designer';
  if (isBaseplateRoute) return 'baseplate';
  return isNonLayoutRoute ? null : 'layout';
}

/** A page that is not a tool keeps the tool shown before it. */
export function useRecordLastTool(route: ToolRoute): void {
  const tool: AppTool | null = routeTool(route);
  useEffect(() => {
    if (tool !== null) recordLastTool(tool);
  }, [tool]);
}
