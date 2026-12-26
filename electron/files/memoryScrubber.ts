import fs from 'node:fs/promises';
import path from 'node:path';
import { dialog, type BrowserWindow } from 'electron';
import type {
  DroppedFilePayload,
  FileOpenScrubResponse,
  MaskingMode,
  SaveMaskedResponse,
} from '@shared/types';
import type { SessionScannerTarget } from '../security/sessionController';
import {
  MAX_FILE_BYTES,
  resolveSupportedFormat,
  scrubBytesInMemory,
  scrubDroppedFileInMemory,
} from './scrubberCore';

export { MAX_FILE_BYTES, resolveSupportedFormat, scrubDroppedFileInMemory };

export async function openAndScrubFileViaDialog(
  win: BrowserWindow,
  session: SessionScannerTarget,
  maskingMode: MaskingMode,
): Promise<FileOpenScrubResponse> {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Select File to Scrub in Memory',
    properties: ['openFile'],
    filters: [
      {
        name: 'Supported Text & Config Files',
        extensions: ['env', 'txt', 'json', 'csv'],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  });

  if (picked.canceled || picked.filePaths.length === 0) {
    return { canceled: true, stats: session.getStats() };
  }

  const filePath = picked.filePaths[0];
  const fileName = path.basename(filePath);
  const format = resolveSupportedFormat(fileName);
  if (!format) {
    return {
      canceled: false,
      error: `Unsupported file "${fileName}". Allowed formats: .env, .txt, .json, .csv.`,
      stats: session.getStats(),
    };
  }

  try {
    const stat = await fs.stat(filePath);
    if (stat.size > MAX_FILE_BYTES) {
      return {
        canceled: false,
        error: `File "${fileName}" exceeds the 5 MB limit (${(
          stat.size /
          (1024 * 1024)
        ).toFixed(2)} MB).`,
        stats: session.getStats(),
      };
    }

    // Read straight into Node Buffer in RAM — zero temp copies written to disk
    let rawBuffer: Buffer | null = await fs.readFile(filePath);
    try {
      return await scrubBytesInMemory(session, fileName, rawBuffer, maskingMode);
    } finally {
      rawBuffer.fill(0);
      rawBuffer = null;
    }
  } catch (err) {
    return {
      canceled: false,
      error: err instanceof Error ? err.message : 'Failed to scrub file in memory.',
      stats: session.getStats(),
    };
  }
}

export async function saveMaskedOutputViaDialog(
  win: BrowserWindow,
  maskedText: string,
  suggestedName?: string,
): Promise<SaveMaskedResponse> {
  const safeBase = suggestedName
    ? `masked-${path.basename(suggestedName)}`
    : 'masked-output.txt';

  const result = await dialog.showSaveDialog(win, {
    title: 'Save Sanitized Output',
    defaultPath: safeBase,
    filters: [
      {
        name: 'Text & Config Files',
        extensions: ['txt', 'env', 'json', 'csv'],
      },
    ],
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  await fs.writeFile(result.filePath, maskedText, 'utf-8');
  return {
    canceled: false,
    savedFileName: path.basename(result.filePath),
  };
}

export type { DroppedFilePayload };
