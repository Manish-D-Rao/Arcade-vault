import { clearDriveAccessToken } from './firebase';

export const DRIVE_STORAGE_PREFIX = 'gdrive:';
export const MAX_DRIVE_FILE_BYTES = 500_000_000; // Matches firestore.rules sizeBytes <= 500,000,000
const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_ENDPOINT = 'https://www.googleapis.com/upload/drive/v3/files';
const VAULT_FOLDER_NAME = 'ArcadeVault';
const MULTIPART_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MiB single-request multipart upload
const DRIVE_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB (exact multiple of 256 KiB required by Drive API)
const DRIVE_PUT_TIMEOUT_MS = 90_000;

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Reconnect Google Drive to continue.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class DriveNotFoundError extends Error {
  constructor(message = 'File not found in Google Drive.') {
    super(message);
    this.name = 'DriveNotFoundError';
  }
}

export interface DriveUploadedFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink: string;
}

export function parseDriveFileId(storageKey?: string | null): string | null {
  if (!storageKey || !storageKey.startsWith(DRIVE_STORAGE_PREFIX)) return null;
  const id = storageKey.slice(DRIVE_STORAGE_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

export function extractDriveFileIdFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  const matchPath = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i.exec(trimmed);
  if (matchPath?.[1]) return matchPath[1];
  const matchOpen = /drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i.exec(trimmed);
  if (matchOpen?.[1]) return matchOpen[1];
  return null;
}

export function makeDriveStorageKey(driveFileId: string): string {
  return `${DRIVE_STORAGE_PREFIX}${driveFileId}`.slice(0, 140);
}

export function makeDriveViewUrl(driveFileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(driveFileId)}/view`;
}

let cachedFolderToken = '';
let cachedVaultFolderId: string | null = null;

export function clearVaultFolderCache(): void {
  cachedFolderToken = '';
  cachedVaultFolderId = null;
}

async function handleDriveHttpError(res: Response, fallbackMsg: string): Promise<never> {
  if (res.status === 401) {
    clearDriveAccessToken();
    clearVaultFolderCache();
    throw new DriveAuthError('Google Drive authorization expired. Click "Connect Google Drive" to continue.');
  }
  let detail = fallbackMsg;
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    if (json?.error?.message) detail = json.error.message;
  } catch {
    // ignore non-JSON body
  }
  if (res.status === 404) {
    throw new DriveNotFoundError(detail);
  }
  if (res.status === 403 && /insufficient|scope|permission/i.test(detail)) {
    clearDriveAccessToken();
    throw new DriveAuthError('Google Drive permission is missing. Click "Connect Google Drive" to grant file access.');
  }
  throw new Error(detail);
}

function parseDriveXhrError(xhr: XMLHttpRequest, fallbackMsg: string): Error {
  if (xhr.status === 401) {
    clearDriveAccessToken();
    clearVaultFolderCache();
    return new DriveAuthError('Google Drive authorization expired. Click "Connect Google Drive" to try again.');
  }
  let msg = fallbackMsg;
  try {
    const errJson = JSON.parse(xhr.responseText) as { error?: { message?: string } };
    if (errJson?.error?.message) msg = errJson.error.message;
  } catch {
    // ignore non-JSON response
  }
  if (xhr.status === 404) {
    return new DriveNotFoundError(msg);
  }
  if (xhr.status === 403 && /insufficient|scope|permission/i.test(msg)) {
    clearDriveAccessToken();
    return new DriveAuthError('Google Drive permission is missing. Click "Connect Google Drive" to grant file access.');
  }
  return new Error(msg);
}

export async function ensureArcadeVaultDriveFolder(accessToken: string): Promise<string> {
  if (cachedVaultFolderId && cachedFolderToken === accessToken) {
    return cachedVaultFolderId;
  }

  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and name = '${VAULT_FOLDER_NAME}' and trashed = false`
  );
  const searchRes = await fetch(
    `${DRIVE_FILES_ENDPOINT}?q=${q}&fields=files(id,name)&pageSize=1&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!searchRes.ok) {
    await handleDriveHttpError(searchRes, 'Could not access ArcadeVault folder in Google Drive.');
  }
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string }> };
  const existingId = searchData.files?.[0]?.id;
  if (existingId) {
    cachedFolderToken = accessToken;
    cachedVaultFolderId = existingId;
    return existingId;
  }

  const createRes = await fetch(`${DRIVE_FILES_ENDPOINT}?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: VAULT_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    await handleDriveHttpError(createRes, 'Could not create ArcadeVault folder in Google Drive.');
  }
  const created = (await createRes.json()) as { id: string };
  cachedFolderToken = accessToken;
  cachedVaultFolderId = created.id;
  return created.id;
}

function uploadMultipartViaXhr(
  url: string,
  method: 'POST' | 'PATCH',
  accessToken: string,
  metadata: Record<string, unknown>,
  file: Blob,
  mimeType: string,
  onProgress?: (percent: number) => void
): Promise<DriveUploadedFile> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' }));
    form.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = DRIVE_PUT_TIMEOUT_MS;
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(95, Math.max(2, Math.round((evt.loaded / evt.total) * 100)));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            id: string;
            name?: string;
            mimeType?: string;
            size?: string | number;
            webViewLink?: string;
          };
          onProgress?.(100);
          resolve({
            id: parsed.id,
            name: parsed.name || 'file',
            mimeType: parsed.mimeType || mimeType || 'application/octet-stream',
            size:
              typeof parsed.size === 'string'
                ? parseInt(parsed.size, 10) || file.size
                : (parsed.size ?? file.size),
            webViewLink: parsed.webViewLink || makeDriveViewUrl(parsed.id),
          });
        } catch {
          reject(new Error('Unexpected response from Google Drive upload.'));
        }
      } else {
        reject(parseDriveXhrError(xhr, `Google Drive upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during Google Drive upload. Check your connection.'));
    xhr.ontimeout = () => reject(new Error('Google Drive upload timed out. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Google Drive upload was cancelled.'));
    xhr.send(form);
  });
}

function sendDriveChunkXhr(
  uploadUrl: string,
  chunk: Blob,
  mimeType: string,
  contentRange: string | null,
  onChunkProgress: (loadedBytes: number) => void
): Promise<{ done: true; file: DriveUploadedFile } | { done: false }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.timeout = DRIVE_PUT_TIMEOUT_MS;
    xhr.setRequestHeader('Content-Type', mimeType || 'application/octet-stream');
    if (contentRange) {
      xhr.setRequestHeader('Content-Range', contentRange);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const clamped = Math.min(chunk.size * 0.95, evt.loaded);
        onChunkProgress(clamped);
      }
    };

    xhr.onload = () => {
      if (xhr.status === 308) {
        onChunkProgress(chunk.size);
        resolve({ done: false });
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            id: string;
            name?: string;
            mimeType?: string;
            size?: string | number;
            webViewLink?: string;
          };
          onChunkProgress(chunk.size);
          resolve({
            done: true,
            file: {
              id: parsed.id,
              name: parsed.name || 'file',
              mimeType: parsed.mimeType || mimeType || 'application/octet-stream',
              size:
                typeof parsed.size === 'string'
                  ? parseInt(parsed.size, 10) || chunk.size
                  : (parsed.size ?? chunk.size),
              webViewLink: parsed.webViewLink || makeDriveViewUrl(parsed.id),
            },
          });
        } catch {
          reject(new Error('Unexpected response from Google Drive upload.'));
        }
      } else {
        reject(parseDriveXhrError(xhr, `Google Drive upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during Google Drive upload. Check your connection.'));
    xhr.ontimeout = () => reject(new Error('Google Drive upload timed out. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Google Drive upload was cancelled.'));
    xhr.send(chunk);
  });
}

async function uploadViaResumableXhr(
  uploadUrl: string,
  file: Blob,
  mimeType: string,
  onProgress?: (percent: number) => void
): Promise<DriveUploadedFile> {
  const totalSize = file.size;
  if (totalSize <= DRIVE_CHUNK_SIZE) {
    const res = await sendDriveChunkXhr(uploadUrl, file, mimeType, null, (loaded) => {
      const pct = Math.min(95, Math.max(2, Math.round((loaded / totalSize) * 100)));
      onProgress?.(pct);
    });
    if (!res.done) {
      throw new Error('Google Drive upload ended unexpectedly before completion.');
    }
    onProgress?.(100);
    return { ...res.file, size: res.file.size || totalSize };
  }

  let offset = 0;
  while (offset < totalSize) {
    const endExclusive = Math.min(totalSize, offset + DRIVE_CHUNK_SIZE);
    const slice = file.slice(offset, endExclusive);
    const contentRange = `bytes ${offset}-${endExclusive - 1}/${totalSize}`;
    const res = await sendDriveChunkXhr(uploadUrl, slice, mimeType, contentRange, (loadedInChunk) => {
      const overall = offset + loadedInChunk;
      const pct = Math.min(98, Math.max(2, Math.round((overall / totalSize) * 100)));
      onProgress?.(pct);
    });
    if (res.done) {
      onProgress?.(100);
      return { ...res.file, size: res.file.size || totalSize };
    }
    offset = endExclusive;
  }

  throw new Error('Google Drive upload did not return a completed file record.');
}

async function performDriveCreateUpload(
  accessToken: string,
  file: File,
  mimeType: string,
  folderId: string | null,
  onProgress?: (percent: number) => void
): Promise<DriveUploadedFile> {
  const metadata: Record<string, unknown> = {
    name: file.name,
    mimeType,
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  if (file.size <= MULTIPART_THRESHOLD_BYTES) {
    return uploadMultipartViaXhr(
      `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=id,name,mimeType,size,webViewLink`,
      'POST',
      accessToken,
      metadata,
      file,
      mimeType,
      onProgress
    );
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD_ENDPOINT}?uploadType=resumable&fields=id,name,mimeType,size,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify(metadata),
    }
  );

  if (!initRes.ok) {
    await handleDriveHttpError(initRes, `Could not start Google Drive upload for ${file.name}.`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return a resumable upload session URL.');
  }

  return uploadViaResumableXhr(uploadUrl, file, mimeType, onProgress);
}

export async function uploadFileToDrive(
  accessToken: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<DriveUploadedFile> {
  if (file.size <= 0) {
    throw new Error('Cannot upload an empty file.');
  }
  if (file.size > MAX_DRIVE_FILE_BYTES) {
    throw new Error('File exceeds the 500 MB upload limit.');
  }

  onProgress?.(2);
  const mimeType = file.type || 'application/octet-stream';

  let folderId: string | null = null;
  try {
    folderId = await ensureArcadeVaultDriveFolder(accessToken);
  } catch (err) {
    if (err instanceof DriveAuthError) throw err;
    folderId = null;
  }

  try {
    return await performDriveCreateUpload(accessToken, file, mimeType, folderId, onProgress);
  } catch (err) {
    if (err instanceof DriveNotFoundError) {
      clearVaultFolderCache();
      let freshFolderId: string | null = null;
      try {
        freshFolderId = await ensureArcadeVaultDriveFolder(accessToken);
      } catch {
        freshFolderId = null;
      }
      try {
        return await performDriveCreateUpload(accessToken, file, mimeType, freshFolderId, onProgress);
      } catch (retryErr) {
        if (retryErr instanceof DriveNotFoundError && freshFolderId) {
          return performDriveCreateUpload(accessToken, file, mimeType, null, onProgress);
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export async function replaceFileInDrive(
  accessToken: string,
  existingDriveFileId: string | null,
  replacement: File,
  onProgress?: (percent: number) => void
): Promise<DriveUploadedFile> {
  if (!existingDriveFileId) {
    return uploadFileToDrive(accessToken, replacement, onProgress);
  }
  if (replacement.size <= 0) {
    throw new Error('Cannot upload an empty file.');
  }
  if (replacement.size > MAX_DRIVE_FILE_BYTES) {
    throw new Error('File exceeds the 500 MB upload limit.');
  }

  onProgress?.(2);
  const mimeType = replacement.type || 'application/octet-stream';

  if (replacement.size <= MULTIPART_THRESHOLD_BYTES) {
    try {
      return await uploadMultipartViaXhr(
        `${DRIVE_UPLOAD_ENDPOINT}/${encodeURIComponent(existingDriveFileId)}?uploadType=multipart&fields=id,name,mimeType,size,webViewLink`,
        'PATCH',
        accessToken,
        {
          name: replacement.name,
          mimeType,
        },
        replacement,
        mimeType,
        onProgress
      );
    } catch (err) {
      if (err instanceof DriveNotFoundError) {
        return uploadFileToDrive(accessToken, replacement, onProgress);
      }
      throw err;
    }
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD_ENDPOINT}/${encodeURIComponent(existingDriveFileId)}?uploadType=resumable&fields=id,name,mimeType,size,webViewLink`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(replacement.size),
      },
      body: JSON.stringify({
        name: replacement.name,
        mimeType,
      }),
    }
  );

  if (initRes.status === 404) {
    return uploadFileToDrive(accessToken, replacement, onProgress);
  }
  if (!initRes.ok) {
    await handleDriveHttpError(initRes, `Could not update ${replacement.name} in Google Drive.`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return an update upload URL.');
  }

  try {
    return await uploadViaResumableXhr(uploadUrl, replacement, mimeType, onProgress);
  } catch (err) {
    if (err instanceof DriveNotFoundError) {
      return uploadFileToDrive(accessToken, replacement, onProgress);
    }
    throw err;
  }
}

export async function downloadDriveFileBlob(
  accessToken: string,
  driveFileId: string,
  fallbackMimeType: string
): Promise<Blob> {
  const res = await fetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(driveFileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) {
    throw new DriveNotFoundError(
      'File not found in the connected Google Drive. It may have been deleted from Drive or uploaded under a different Google account. Use Replace File below to re-upload it.'
    );
  }
  if (!res.ok) {
    await handleDriveHttpError(res, 'Could not load file from Google Drive.');
  }
  const rawBlob = await res.blob();
  const desiredType = fallbackMimeType || rawBlob.type || 'application/octet-stream';
  if (rawBlob.type === desiredType) return rawBlob;
  return new Blob([rawBlob], { type: desiredType });
}

export async function deleteDriveFile(accessToken: string, driveFileId: string): Promise<void> {
  const res = await fetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(driveFileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return;
  if (!res.ok) {
    await handleDriveHttpError(res, 'Could not permanently delete file from Google Drive.');
  }
}

export interface DriveFileEntry {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink: string;
}

const INTERNAL_VAULT_JSON_RE = /^arcadevault-(?:data|mcq-[a-z0-9_-]+)\.json$/i;

export async function listAppDriveFiles(accessToken: string): Promise<DriveFileEntry[]> {
  const entries: DriveFileEntry[] = [];
  let pageToken: string | undefined;

  do {
    const q = encodeURIComponent(
      `trashed = false and mimeType != 'application/vnd.google-apps.folder'`
    );
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name,mimeType,size,webViewLink)',
      pageSize: '1000',
      spaces: 'drive',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`${DRIVE_FILES_ENDPOINT}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      await handleDriveHttpError(res, 'Could not check existing files in Google Drive.');
    }

    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: Array<{
        id?: string;
        name?: string;
        mimeType?: string;
        size?: string | number;
        webViewLink?: string;
      }>;
    };

    for (const item of data.files ?? []) {
      const id = item.id?.trim();
      const name = item.name?.trim();
      if (!id || !name || INTERNAL_VAULT_JSON_RE.test(name)) continue;
      entries.push({
        id,
        name,
        mimeType: item.mimeType || 'application/octet-stream',
        size:
          typeof item.size === 'string'
            ? parseInt(item.size, 10) || 0
            : (item.size ?? 0),
        webViewLink: item.webViewLink || makeDriveViewUrl(id),
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken && entries.length < 5000);

  return entries;
}

export async function findDriveFileInVaultFolder(
  accessToken: string,
  fileName: string
): Promise<string | null> {
  const folderId = await ensureArcadeVaultDriveFolder(accessToken);
  const safeName = fileName.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${safeName}' and '${folderId}' in parents and trashed = false`
  );
  const res = await fetch(
    `${DRIVE_FILES_ENDPOINT}?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=1&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (res.status === 404) {
    clearVaultFolderCache();
    return null;
  }
  if (!res.ok) {
    await handleDriveHttpError(res, `Could not look up ${fileName} in Google Drive.`);
  }
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function readDriveJsonFile<T>(accessToken: string, driveFileId: string): Promise<T> {
  const res = await fetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(driveFileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    await handleDriveHttpError(res, 'Could not read vault data from Google Drive.');
  }
  return (await res.json()) as T;
}

export async function writeDriveJsonFile(
  accessToken: string,
  fileName: string,
  existingDriveFileId: string | null,
  payload: unknown
): Promise<string> {
  const jsonText = JSON.stringify(payload);
  const jsonBlob = new Blob([jsonText], { type: 'application/json' });

  const sendMultipart = async (
    url: string,
    method: 'POST' | 'PATCH',
    metadata: Record<string, unknown>
  ): Promise<string> => {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' }));
    form.append('file', jsonBlob, fileName);
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!res.ok) {
      await handleDriveHttpError(res, `Could not save ${fileName} to Google Drive.`);
    }
    const parsed = (await res.json()) as { id: string };
    return parsed.id;
  };

  if (existingDriveFileId) {
    try {
      return await sendMultipart(
        `${DRIVE_UPLOAD_ENDPOINT}/${encodeURIComponent(existingDriveFileId)}?uploadType=multipart&fields=id`,
        'PATCH',
        { name: fileName, mimeType: 'application/json' }
      );
    } catch (err) {
      if (!(err instanceof DriveNotFoundError)) {
        throw err;
      }
    }
  }

  let folderId = await ensureArcadeVaultDriveFolder(accessToken);
  try {
    return await sendMultipart(
      `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=id`,
      'POST',
      { name: fileName, mimeType: 'application/json', parents: [folderId] }
    );
  } catch (err) {
    if (err instanceof DriveNotFoundError) {
      clearVaultFolderCache();
      folderId = await ensureArcadeVaultDriveFolder(accessToken);
      return await sendMultipart(
        `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=id`,
        'POST',
        { name: fileName, mimeType: 'application/json', parents: [folderId] }
      );
    }
    throw err;
  }
}
