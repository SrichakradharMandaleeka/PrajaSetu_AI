import { supabase } from '../supabaseClient.js';

export const STORAGE_BUCKET = 'app-files';

export interface StoredFileRecord {
  id: string;
  userId: string;
  featureName: string;
  itemId: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  signedUrl: string | null;
}

export interface UploadedFileResult {
  path: string;
  signedUrl: string | null;
  recordId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

interface UploadedFileRow {
  id: string;
  user_id: string;
  feature_name: string;
  item_id: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

const missingMetaWarned = new Set<string>();

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: string }).code;
  const message = String((error as { message?: string }).message ?? '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('schema cache') ||
    message.includes('does not exist')
  );
}

function logMissingTableOnce(tableName: string): void {
  if (missingMetaWarned.has(tableName)) return;
  missingMetaWarned.add(tableName);
  console.info(
    `Supabase table "${tableName}" has not been created yet. Run supabase/schema.sql in your Supabase SQL Editor to persist file references.`
  );
}

function sanitizeSegment(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'item';
}

function getFileExtension(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (fromName && fromName.length <= 8) return fromName;

  const mimeMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
  };
  return mimeMap[file.type] ?? 'bin';
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

async function getAuthenticatedUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

/**
 * Generates a temporary signed URL for a file in the private "app-files" bucket.
 */
export async function getSignedFileUrl(
  filePath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  if (!filePath) return null;

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(filePath, expiresInSeconds);

  if (error) {
    console.warn('Could not create signed URL:', error.message);
    return null;
  }
  return data?.signedUrl ?? null;
}

/**
 * Uploads a file to Supabase Storage bucket "app-files" at:
 *   ${auth.uid()}/${featureName}/${itemId}/${uuid}.${extension}
 * and records its path in public.uploaded_files (when available).
 */
export async function uploadFileToStorage(params: {
  featureName: string;
  itemId: string;
  file: File;
  recordInTable?: boolean;
}): Promise<UploadedFileResult | null> {
  const userId = await getAuthenticatedUserId();
  if (!userId) return null;

  const safeFeature = sanitizeSegment(params.featureName);
  const safeItem = sanitizeSegment(params.itemId);
  const ext = getFileExtension(params.file);
  const filePath = `${userId}/${safeFeature}/${safeItem}/${createUuid()}.${ext}`;

  const { data: uploadData, error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, params.file, {
      upsert: false,
      contentType: params.file.type || undefined,
    });

  if (uploadError) {
    throw uploadError;
  }

  const storedPath = uploadData?.path ?? filePath;
  const signedUrl = await getSignedFileUrl(storedPath);
  let recordId: string | null = null;

  if (params.recordInTable !== false) {
    const { data: rowData, error: rowError } = await supabase
      .from('uploaded_files')
      .insert({
        user_id: userId,
        feature_name: safeFeature,
        item_id: safeItem,
        file_name: params.file.name,
        file_path: storedPath,
        mime_type: params.file.type || 'application/octet-stream',
        size_bytes: params.file.size,
      })
      .select('id')
      .single();

    if (rowError) {
      if (isMissingTableError(rowError)) {
        logMissingTableOnce('public.uploaded_files');
      } else {
        throw rowError;
      }
    } else {
      recordId = rowData?.id ?? null;
    }
  }

  return {
    path: storedPath,
    signedUrl,
    recordId,
    name: params.file.name,
    mimeType: params.file.type || 'application/octet-stream',
    sizeBytes: params.file.size,
  };
}

/**
 * Lists files saved by the current authenticated user in public.uploaded_files,
 * enriched with temporary signed URLs for display/download.
 */
export async function listStoredFiles(
  featureName: string,
  itemId?: string
): Promise<StoredFileRecord[]> {
  const userId = await getAuthenticatedUserId();
  if (!userId) return [];

  let query = supabase
    .from('uploaded_files')
    .select('*')
    .eq('user_id', userId)
    .eq('feature_name', sanitizeSegment(featureName))
    .order('created_at', { ascending: false });

  if (itemId) {
    query = query.eq('item_id', sanitizeSegment(itemId));
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.uploaded_files');
      return [];
    }
    throw error;
  }

  const rows = (data ?? []) as UploadedFileRow[];
  const enriched = await Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      userId: row.user_id,
      featureName: row.feature_name,
      itemId: row.item_id,
      fileName: row.file_name,
      filePath: row.file_path,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
      signedUrl: await getSignedFileUrl(row.file_path),
    }))
  );

  return enriched;
}

/**
 * Deletes a file from Supabase Storage ("app-files") and removes its reference
 * from public.uploaded_files.
 */
export async function deleteFileFromStorage(params: {
  path: string;
  recordId?: string | null;
}): Promise<void> {
  const userId = await getAuthenticatedUserId();
  if (!userId || !params.path) return;

  const { error: storageError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .remove([params.path]);

  if (storageError) {
    console.warn('Could not delete file from Storage:', storageError.message);
  }

  let deleteQuery = supabase.from('uploaded_files').delete().eq('user_id', userId);
  if (params.recordId) {
    deleteQuery = deleteQuery.eq('id', params.recordId);
  } else {
    deleteQuery = deleteQuery.eq('file_path', params.path);
  }

  const { error: dbError } = await deleteQuery;
  if (dbError && !isMissingTableError(dbError)) {
    throw dbError;
  }
}

/**
 * Converts a compressed data URL back into a File object so compressed images
 * can be uploaded cleanly to Supabase Storage.
 */
export function dataUrlToFile(dataUrl: string, fileName: string): File {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:(.*?);base64/);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType });
}
