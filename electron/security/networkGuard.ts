import { app, type BrowserWindow, session } from 'electron';

function isDevRuntime(): boolean {
  return !app.isPackaged && process.env.NODE_ENV === 'development';
}

/**
 * Enforces 100% offline guarantees:
 * - In packaged builds, blocks ALL HTTP/HTTPS/WS/FTP traffic unconditionally (file:// only).
 * - In development only (`!app.isPackaged && NODE_ENV === 'development'`), permits Vite localhost HMR.
 * - Denies popups, external navigations, and webview attachments.
 */
export function installNetworkGuard(
  win: BrowserWindow,
  devServerOrigin: string | null,
): void {
  const ses = session.defaultSession;

  ses.webRequest.onBeforeRequest((details, callback) => {
    const url = details.url;

    // Always allow internal Electron/app asset schemes
    if (
      url.startsWith('file://') ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('devtools://')
    ) {
      callback({ cancel: false });
      return;
    }

    // Strictly gated to dev runtime only
    if (isDevRuntime() && devServerOrigin) {
      const wsOrigin = devServerOrigin.replace(/^http:/, 'ws:');
      if (url.startsWith(devServerOrigin) || url.startsWith(wsOrigin)) {
        callback({ cancel: false });
        return;
      }
    }

    // Block all other network traffic unconditionally
    callback({ cancel: true });
  });

  // Deny any popup / new-window requests
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Block webview tags
  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  // Block navigating away from the app shell
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedInDev =
      isDevRuntime() && devServerOrigin && targetUrl.startsWith(devServerOrigin);
    const allowedInProd = targetUrl.startsWith('file://');
    if (!allowedInDev && !allowedInProd) {
      event.preventDefault();
    }
  });
}

export function isTrustedIpcFrame(
  senderUrl: string,
  devServerOrigin: string | null,
): boolean {
  if (!senderUrl) return false;
  if (isDevRuntime() && devServerOrigin && senderUrl.startsWith(devServerOrigin)) {
    return true;
  }
  return senderUrl.startsWith('file://');
}
