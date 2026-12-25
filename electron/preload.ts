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
};

contextBridge.exposeInMainWorld('promptShield', api);
