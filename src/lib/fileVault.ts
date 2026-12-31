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
