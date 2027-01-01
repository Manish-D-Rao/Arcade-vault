import { detectLanguageFromFileName } from './codeFormatter';
import type { FileKind, LabLanguage } from '../types';

const DB_NAME = 'ArcadeVaultFilesDB';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open local file vault.'));
  });
}

export async function saveFileBlob(key: string, blob: Blob): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to store file on this device.'));
    };
  });
}

export async function getFileBlob(key: string): Promise<Blob | null> {
  if (!key) return null;
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as Blob | undefined) ?? null);
    };
    req.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to read file from this device.'));
    };
  });
}

export async function deleteFileBlob(key: string): Promise<void> {
  if (!key) return;
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to remove local file.'));
    };
  });
}

export type ClassifiedFile =
  | { route: 'code'; language: LabLanguage; kind: FileKind }
  | { route: 'text'; kind: FileKind }
  | { route: 'pdf'; kind: FileKind }
  | { route: 'word'; kind: FileKind }
  | { route: 'image'; kind: FileKind }
  | { route: 'other'; kind: FileKind };

export function classifyUploadedFile(file: File): ClassifiedFile {
  const name = file.name.toLowerCase();
  const ext = name.split('.').pop() ?? '';
  const mime = file.type.toLowerCase();

  const codeLang = detectLanguageFromFileName(file.name);
  if (codeLang) {
    return { route: 'code', language: codeLang, kind: 'Code' };
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return { route: 'pdf', kind: 'PDF' };
  }
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/msword' ||
    ext === 'docx' ||
    ext === 'doc'
  ) {
    return { route: 'word', kind: 'Word' };
  }
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) {
    return { route: 'image', kind: 'Image' };
  }
  if (mime.startsWith('text/') || ['txt', 'md', 'markdown', 'csv', 'json', 'log'].includes(ext)) {
    return { route: 'text', kind: 'Text' };
  }
  return { route: 'other', kind: 'Link' };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function makeStorageKey(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
}

export function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export const CLOUD_CHUNK_RAW_BYTES = 540_000; // divisible by 3 -> exact 720,000 Base64 chars per chunk
export const CLOUD_CHUNK_CHARS = 720_000;
export const MAX_CLOUD_CHUNKS = 220;
export const MAX_CLOUD_FILE_BYTES = 100 * 1024 * 1024; // 100 MB

function readBlobSliceAsBase64(slice: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const commaIdx = reader.result.indexOf(',');
        resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
      } else {
        reject(new Error('Could not encode file for cloud upload.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsDataURL(slice);
  });
}

export async function blobToBase64Chunks(blob: Blob): Promise<string[]> {
  if (blob.size <= 0) {
    throw new Error('Cannot upload an empty file.');
  }
  if (blob.size > MAX_CLOUD_FILE_BYTES) {
    throw new Error('File exceeds the 100 MB cloud DB limit. Compress it or attach a Google Drive link instead.');
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < blob.size; offset += CLOUD_CHUNK_RAW_BYTES) {
    const slice = blob.slice(offset, Math.min(blob.size, offset + CLOUD_CHUNK_RAW_BYTES));
    const b64 = await readBlobSliceAsBase64(slice);
    if (b64.length > 0) {
      chunks.push(b64);
    }
  }

  if (chunks.length === 0) {
    throw new Error('Cannot upload an empty file.');
  }
  if (chunks.length > MAX_CLOUD_CHUNKS) {
    throw new Error('File exceeds the 100 MB cloud DB limit. Compress it or attach a Google Drive link instead.');
  }
  return chunks;
}

function decodeBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(new ArrayBuffer(len));
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ChunksToBlob(chunks: string[], mimeType: string): Blob {
  const type = mimeType || 'application/octet-stream';
  if (chunks.length === 0) {
    return new Blob([], { type });
  }
  const allAligned = chunks.slice(0, -1).every((c) => c.length % 4 === 0);
  if (allAligned) {
    const parts: BlobPart[] = chunks.map((chunk) => decodeBase64ToBytes(chunk));
    return new Blob(parts, { type });
  }
  return new Blob([decodeBase64ToBytes(chunks.join(''))], { type });
}


