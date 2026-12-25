import path from 'node:path';
import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { DroppedFilePayload, MaskingMode } from '@shared/types';
import {
  MAX_FILE_BYTES,
  openAndScrubFileViaDialog,
  saveMaskedOutputViaDialog,
  scrubDroppedFileInMemory,
} from './files/memoryScrubber';
import { installNetworkGuard, isTrustedIpcFrame } from './security/networkGuard';
import { HardModeRamStore } from './security/ramStore';

const ramStore = new HardModeRamStore();
let mainWindow: BrowserWindow | null = null;

const devRendererUrl =
  !app.isPackaged && process.env.ELECTRON_RENDERER_URL
    ? process.env.ELECTRON_RENDERER_URL
    : null;

const devServerOrigin = devRendererUrl ? new URL(devRendererUrl).origin : null;

function assertValidMaskingMode(mode: unknown): asserts mode is MaskingMode {
  if (mode !== 'reversible' && mode !== 'redact') {
    throw new Error('Invalid maskingMode.');
  }
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url ?? '';
  if (!isTrustedIpcFrame(senderUrl, devServerOrigin)) {
    throw new Error('Blocked IPC call from untrusted origin.');
  }
}

function getActiveWindow(): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Main window is unavailable.');
  }
  return mainWindow;
}

function registerIpcHandlers(): void {
  ipcMain.handle('session:getStats', (event) => {
    assertTrustedSender(event);
    return ramStore.getStats();
  });

  ipcMain.handle('session:startHard', (event) => {
    assertTrustedSender(event);
    return ramStore.startHardSession();
  });

  ipcMain.handle('session:nuke', (event) => {
    assertTrustedSender(event);
    return ramStore.nuke();
  });

  ipcMain.handle('scanner:scanAndMaskPrompt', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid scan payload.');
    }
    const { text, maskingMode } = payload as {
      text: unknown;
      maskingMode: unknown;
    };
    if (typeof text !== 'string') {
      throw new Error('Prompt text must be a string.');
    }
    if (Buffer.byteLength(text, 'utf-8') > MAX_FILE_BYTES) {
      throw new Error('Prompt input exceeds 5 MB safety limit.');
    }
    assertValidMaskingMode(maskingMode);

    return ramStore.scanAndCommit({
      text,
      maskingMode,
      sourceKind: 'prompt',
    });
  });

  ipcMain.handle('scanner:unmask', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid unmask payload.');
    }
    const { text } = payload as { text: unknown };
    if (typeof text !== 'string') {
      throw new Error('Unmask text must be a string.');
    }
    if (Buffer.byteLength(text, 'utf-8') > MAX_FILE_BYTES) {
      throw new Error('Unmask input exceeds 5 MB safety limit.');
    }
    return ramStore.unmask(text);
  });

  ipcMain.handle('file:openAndScrub', async (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid file open payload.');
    }
    const { maskingMode } = payload as { maskingMode: unknown };
    assertValidMaskingMode(maskingMode);
    return openAndScrubFileViaDialog(
      getActiveWindow(),
      ramStore,
      maskingMode,
    );
  });

  ipcMain.handle('file:scrubDroppedBytes', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid dropped file payload.');
    }
    const raw = payload as Partial<DroppedFilePayload>;
    if (typeof raw.fileName !== 'string' || !raw.fileName.trim()) {
      throw new Error('Dropped file name is required.');
    }
    assertValidMaskingMode(raw.maskingMode);

    // Electron structured clone delivers Uint8Array across IPC cleanly
    const bytes =
      raw.bytes instanceof Uint8Array
        ? raw.bytes
        : ArrayBuffer.isView(raw.bytes)
          ? new Uint8Array(
              (raw.bytes as ArrayBufferView).buffer,
              (raw.bytes as ArrayBufferView).byteOffset,
              (raw.bytes as ArrayBufferView).byteLength,
            )
          : null;

    if (!bytes) {
      throw new Error('Dropped file bytes must be a Uint8Array.');
    }

    return scrubDroppedFileInMemory(ramStore, {
      fileName: raw.fileName,
      bytes,
      maskingMode: raw.maskingMode,
    });
  });

  ipcMain.handle('file:saveMasked', async (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid save payload.');
    }
    const { maskedText, suggestedName } = payload as {
      maskedText: unknown;
      suggestedName?: unknown;
    };
    if (typeof maskedText !== 'string') {
      throw new Error('maskedText must be a string.');
    }
    if (
      suggestedName !== undefined &&
      typeof suggestedName !== 'string'
    ) {
      throw new Error('suggestedName must be a string.');
    }
    return saveMaskedOutputViaDialog(
      getActiveWindow(),
      maskedText,
      suggestedName,
    );
  });
}

async function createMainWindow(): Promise<void> {
  const win = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#090d14',
    title: 'PromptShield — Zero-Trust Local Secret Firewall',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow = win;
  installNetworkGuard(win, devServerOrigin);

  if (devRendererUrl) {
    await win.loadURL(devRendererUrl);
  } else {
    await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  registerIpcHandlers();
  await createMainWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  ramStore.nuke();
});

app.on('window-all-closed', () => {
  ramStore.nuke();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
