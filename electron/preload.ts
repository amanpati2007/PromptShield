import { contextBridge, ipcRenderer } from 'electron';
import type {
  DroppedFilePayload,
  MaskingMode,
  PromptShieldApi,
} from '@shared/types';

const api: PromptShieldApi = {
  getSessionStats: () => ipcRenderer.invoke('session:getStats'),
  startHardSession: () => ipcRenderer.invoke('session:startHard'),
  nukeSession: () => ipcRenderer.invoke('session:nuke'),
  scanAndMaskPrompt: (text: string, maskingMode: MaskingMode) =>
    ipcRenderer.invoke('scanner:scanAndMaskPrompt', { text, maskingMode }),
  openAndScrubFile: (maskingMode: MaskingMode) =>
    ipcRenderer.invoke('file:openAndScrub', { maskingMode }),
  scrubDroppedFile: (payload: DroppedFilePayload) =>
    ipcRenderer.invoke('file:scrubDroppedBytes', payload),
  saveMaskedOutput: (maskedText: string, suggestedName?: string) =>
    ipcRenderer.invoke('file:saveMasked', { maskedText, suggestedName }),
  unmaskText: (text: string) => ipcRenderer.invoke('scanner:unmask', { text }),

  // Phase 2: Easy Mode Encrypted Vault & TOTP 2FA
  getEasyVaultStatus: () => ipcRenderer.invoke('easy:status'),
  beginEasySetup: (passcode: string, confirmPasscode: string) =>
    ipcRenderer.invoke('easy:beginSetup', { passcode, confirmPasscode }),
  cancelEasySetup: () => ipcRenderer.invoke('easy:cancelSetup'),
  completeEasySetup: (totpCode: string) =>
    ipcRenderer.invoke('easy:completeSetup', { totpCode }),
  unlockEasyVault: (passcode: string, totpCode: string) =>
    ipcRenderer.invoke('easy:unlock', { passcode, totpCode }),
  resetEasyVault: (confirmationText: string) =>
    ipcRenderer.invoke('easy:reset', { confirmationText }),
  lockEasySession: () => ipcRenderer.invoke('easy:lock'),
  listVaultEntries: () => ipcRenderer.invoke('vault:list'),
  revealVaultEntry: (id: string) => ipcRenderer.invoke('vault:reveal', { id }),
  deleteVaultEntry: (id: string) => ipcRenderer.invoke('vault:delete', { id }),
};

contextBridge.exposeInMainWorld('promptShield', api);
