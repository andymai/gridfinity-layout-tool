/**
 * Analytics utilities for tracking layout metrics via Posthog.
 * Derives all metrics from the existing Layout type - no parallel tracking needed.
 * Posthog is lazy-loaded to avoid impacting initial bundle size.
 *
 * Features:
 * - Event tracking with layout context
 * - Error tracking with automatic exception capture
 * - Person properties for user identification
 * - Session replay integration (configured via PostHog dashboard)
 */

export { pruneAnalyticsData } from './identity';

// Init
export { initAnalytics, isAnalyticsActive, optOutAnalytics, optInAnalytics } from './init';
export { clearEmailContact } from './emailContact';
export { setEmailConsentUserId, useEmailConsentUserId } from './emailConsent';

// Privacy signal detection (separate module to avoid circular deps with settings store)
export { isTrackingOptOut } from './privacy';

export type { LabsMetrics, LayoutMetrics } from './metrics';
export { computeLabsMetrics, computeLayoutMetrics } from './metrics';

// Events
export type {
  AnalyticsTrigger,
  BinCreatedProperties,
  DrawerMeasuredCommittedProperties,
  DrawerShapeAppliedProperties,
  DrawerShapeEditor,
  PwaInstallPlacement,
} from './events';
export type { BinExportProperties } from './binExportEvents';
export { trackBinExportSucceeded, trackBinExportFailure } from './binExportEvents';
export type { ToolSurface, ToolConvertedProperties } from './conversionEvents';
export {
  trackExportOpened,
  trackPlanLinkSaved,
  trackToolActivated,
  trackToolConverted,
} from '@/shared/analytics/posthog/conversionEvents';
export {
  getDeviceType,
  trackLayoutSnapshot,
  trackEvent,
  trackLayoutAction,
  trackFillOperation,
  trackPaintMode,
  trackBinCreated,
  trackDrawerShapeEditorOpened,
  trackDrawerShapeApplied,
  trackDrawerShapeReset,
  trackDrawerMeasuredCommitted,
  trackDrawerHalfFitSuggestion,
  trackDrawerMeasurementCleared,
  trackDrawerSizePrompt,
  markFeatureUsed,
  captureException,
  trackLayoutSaveFailure,
  trackTemplateLoadError,
  trackGalleryOpened,
  trackGalleryClosed,
  listenForPwaInstall,
  listenForPwaInstallAvailability,
  trackPwaInstallOfferClosed,
  trackPwaInstallPromptResult,
  trackPwaInstallPromptShown,
  captureUtmParameters,
  trackDesignCreated,
} from './events';
export { listenForCspViolations } from './cspViolations';
