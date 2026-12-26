import path from 'node:path';
import {
  app,
  BrowserWindow,
  ipcMain,
  nativeImage,
  type IpcMainInvokeEvent,
} from 'electron';
import type { DroppedFilePayload, MaskingMode } from '@shared/types';
import {
  MAX_FILE_BYTES,
  openAndScrubFileViaDialog,
  saveMaskedOutputViaDialog,
  scrubDroppedFileInMemory,
} from './files/memoryScrubber';
import { EasyVaultStore } from './security/easyVault';
import { installNetworkGuard, isTrustedIpcFrame } from './security/networkGuard';
import { HardModeRamStore } from './security/ramStore';
import { SessionController } from './security/sessionController';

let sessionController: SessionController | null = null;
let mainWindow: BrowserWindow | null = null;

const isDevRuntime = !app.isPackaged && process.env.NODE_ENV === 'development';

const devRendererUrl =
  isDevRuntime && process.env.ELECTRON_RENDERER_URL
    ? process.env.ELECTRON_RENDERER_URL
    : null;

const devServerOrigin = devRendererUrl ? new URL(devRendererUrl).origin : null;

function getController(): SessionController {
  if (!sessionController) {
    const vaultPath = path.join(app.getPath('userData'), 'vault.enc');
    sessionController = new SessionController(
      new HardModeRamStore(),
      new EasyVaultStore({ vaultPath }),
    );
  }
  return sessionController;
}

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

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${field} must be a non-empty string.`);
  }
}

function getActiveWindow(): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Main window is unavailable.');
  }
  return mainWindow;
}

function registerIpcHandlers(): void {
  const controller = getController();

  ipcMain.handle('session:getStats', (event) => {
    assertTrustedSender(event);
    return controller.getStats();
  });

  ipcMain.handle('session:startHard', (event) => {
    assertTrustedSender(event);
    return controller.startHardSession();
  });

  ipcMain.handle('session:nuke', (event) => {
    assertTrustedSender(event);
    return controller.nukeHardOrReset();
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

    return controller.scanAndCommit({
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
    return controller.unmask(text);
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
      controller,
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

    return scrubDroppedFileInMemory(controller, {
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

  // Phase 2: Easy Mode Vault & TOTP IPC handlers
  ipcMain.handle('easy:status', (event) => {
    assertTrustedSender(event);
    return controller.getEasyStatus();
  });

  ipcMain.handle('easy:beginSetup', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid setup payload.');
    }
    const { passcode, confirmPasscode } = payload as {
      passcode: unknown;
      confirmPasscode: unknown;
    };
    if (typeof passcode !== 'string' || typeof confirmPasscode !== 'string') {
      throw new Error('Passcode fields must be strings.');
    }
    return controller.beginEasySetup(passcode, confirmPasscode);
  });

  ipcMain.handle('easy:cancelSetup', (event) => {
    assertTrustedSender(event);
    return controller.cancelEasySetup();
  });

  ipcMain.handle('easy:completeSetup', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid setup verification payload.');
    }
    const { totpCode } = payload as { totpCode: unknown };
    if (typeof totpCode !== 'string') {
      throw new Error('totpCode must be a string.');
    }
    return controller.completeEasySetup(totpCode);
  });

  ipcMain.handle('easy:unlock', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid unlock payload.');
    }
    const { passcode, totpCode } = payload as {
      passcode: unknown;
      totpCode: unknown;
    };
    if (typeof passcode !== 'string' || typeof totpCode !== 'string') {
      throw new Error('Unlock credentials must be strings.');
    }
    return controller.unlockEasyVault(passcode, totpCode);
  });

  ipcMain.handle('easy:reset', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid vault reset payload.');
    }
    const { confirmationText } = payload as { confirmationText: unknown };
    if (typeof confirmationText !== 'string') {
      throw new Error('confirmationText must be a string.');
    }
    return controller.resetEasyVault(confirmationText);
  });

  ipcMain.handle('easy:lock', (event) => {
    assertTrustedSender(event);
    return controller.lockEasySession();
  });

  ipcMain.handle('vault:list', (event) => {
    assertTrustedSender(event);
    return controller.listVaultEntries();
  });

  ipcMain.handle('vault:reveal', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid reveal payload.');
    }
    const { id } = payload as { id: unknown };
    assertNonEmptyString(id, 'id');
    return controller.revealVaultEntry(id);
  });

  ipcMain.handle('vault:delete', (event, payload: unknown) => {
    assertTrustedSender(event);
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid delete payload.');
    }
    const { id } = payload as { id: unknown };
    assertNonEmptyString(id, 'id');
    return controller.deleteVaultEntry(id);
  });
}

async function createMainWindow(): Promise<void> {
  const iconPngPath = path.join(__dirname, '..', 'build', 'icon.png');
  const appIcon = nativeImage.createFromPath(iconPngPath);

  const win = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#090d14',
    title: 'PromptShield — Zero-Trust Local Secret Firewall',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#07090D',
      symbolColor: '#94A3B8',
      height: 36,
    },
    icon: !appIcon.isEmpty() ? appIcon : undefined,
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
  sessionController?.wipeAllMemory();
});

app.on('window-all-closed', () => {
  sessionController?.wipeAllMemory();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
