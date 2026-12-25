/// <reference types="vite/client" />
import type { PromptShieldApi } from '@shared/types';

declare global {
  interface Window {
    promptShield: PromptShieldApi;
  }
}
