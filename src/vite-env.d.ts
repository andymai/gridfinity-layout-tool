/// <reference types="vite/client" />

// Type declarations for vite-plugin-pwa virtual modules
declare module 'virtual:pwa-register/react' {
  import type { Dispatch, SetStateAction } from 'react';

  export interface RegisterSWOptions {
    immediate?: boolean;
    onNeedRefresh?: () => void;
    onOfflineReady?: () => void;
    onRegistered?: (registration: ServiceWorkerRegistration | undefined) => void;
    onRegisteredSW?: (
      swScriptUrl: string,
      registration: ServiceWorkerRegistration | undefined
    ) => void;
    // Whatever the registration promise rejected with, which is not always an
    // Error and is sometimes nothing at all.
    onRegisterError?: (error: unknown) => void;
    /** Replaces the plugin's own `location.reload()` after an update. */
    onNeedReload?: () => void;
  }

  export function useRegisterSW(options?: RegisterSWOptions): {
    needRefresh: [boolean, Dispatch<SetStateAction<boolean>>];
    offlineReady: [boolean, Dispatch<SetStateAction<boolean>>];
    updateServiceWorker: (reloadPage?: boolean) => Promise<void>;
  };
}

// Global Privacy Control — experimental, not yet in lib.dom.d.ts
// https://developer.mozilla.org/en-US/docs/Web/API/Navigator/globalPrivacyControl
interface Navigator {
  readonly globalPrivacyControl?: boolean;
}

// Build-time defines injected by scripts/vite-plugin-version.ts.
declare const __APP_VERSION__: string;
declare const __GIT_SHA__: string;
declare const __BUILD_TIME__: string;
