import { useEffect } from 'react';
import { trackDesignOrigin } from '@/core/store/designOrigin';
import { useDesignerStore } from '../store/designer';

/** Ends the trip back to the bin when the designer opens another design. */
export function useDesignOriginTracking(): void {
  const currentDesignId = useDesignerStore((s) => s.currentDesignId);
  useEffect(() => trackDesignOrigin(currentDesignId), [currentDesignId]);
}
