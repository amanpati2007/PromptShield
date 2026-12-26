import path from 'node:path';
import type {
  DroppedFilePayload,
  FileOpenScrubResponse,
  MaskingMode,
  SupportedFileFormat,
} from '@shared/types';
import type { SessionScannerTarget } from '../security/sessionController';

export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB strict memory cap

const SUPPORTED_EXTENSIONS = new Set(['.env', '.txt', '.json', '.csv']);

export function resolveSupportedFormat(
  fileName: string,
): SupportedFileFormat | null {
  const base = path.basename(fileName).toLowerCase();
  if (base === '.env' || base.startsWith('.env.')) {
    return 'env';
  }
  const ext = path.extname(base);
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    return null;
  }
  return ext.slice(1) as SupportedFileFormat;
}

export function decodeAndValidateTextBytes(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error(
      `File exceeds the 5 MB in-memory safety limit (${(
        bytes.byteLength /
        (1024 * 1024)
      ).toFixed(2)} MB).`,
    );
  }
  const sampleLen = Math.min(bytes.byteLength, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) {
      throw new Error(
        'Binary file detected. PromptShield only scrubs plain-text .env, .txt, .json, and .csv files.',
      );
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export async function scrubBytesInMemory(
  session: SessionScannerTarget,
  fileName: string,
  bytes: Uint8Array,
  maskingMode: MaskingMode,
): Promise<FileOpenScrubResponse> {
  const safeName = path.basename(fileName || 'dropped-file');
  const format = resolveSupportedFormat(safeName);
  if (!format) {
    return {
      canceled: false,
      error: `Unsupported file "${safeName}". Allowed formats: .env, .txt, .json, .csv.`,
      stats: session.getStats(),
    };
  }

  try {
    const text = decodeAndValidateTextBytes(bytes);
    const { result, stats } = await session.scanAndCommit({
      text,
      maskingMode,
      sourceKind: 'file',
      fileName: safeName,
      fileFormat: format,
    });
    return {
      canceled: false,
      scanResult: result,
      stats,
    };
  } catch (err) {
    return {
      canceled: false,
      error: err instanceof Error ? err.message : 'Failed to scrub file in memory.',
      stats: session.getStats(),
    };
  }
}

export function scrubDroppedFileInMemory(
  session: SessionScannerTarget,
  payload: DroppedFilePayload,
): Promise<FileOpenScrubResponse> {
  return scrubBytesInMemory(
    session,
    payload.fileName,
    payload.bytes,
    payload.maskingMode,
  );
}
