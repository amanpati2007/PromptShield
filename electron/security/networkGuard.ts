import { app, type BrowserWindow, session } from 'electron';

/**
 * Enforces 100% offline guarantees:
 * - Blocks all outbound HTTP/HTTPS/WS/FTP requests (only dev Vite localhost in dev mode).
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

    // In development only, permit Vite local dev server & HMR websocket on 127.0.0.1
    if (!app.isPackaged && devServerOrigin) {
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
      !app.isPackaged && devServerOrigin && targetUrl.startsWith(devServerOrigin);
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
  if (!app.isPackaged && devServerOrigin && senderUrl.startsWith(devServerOrigin)) {
    return true;
  }
  return senderUrl.startsWith('file://');
}
