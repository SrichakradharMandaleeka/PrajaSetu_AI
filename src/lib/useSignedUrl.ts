import { useEffect, useState } from 'react';
import { getSignedFileUrl } from './supabaseStorage';

/**
 * Resolves a temporary signed URL for displaying a private Supabase Storage file.
 * Falls back to fallbackUrl (e.g., local data URL) when no storage path exists.
 */
export function useSignedUrl(
  storagePath: string | undefined | null,
  fallbackUrl?: string | null
): string | undefined {
  const [signedUrl, setSignedUrl] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!storagePath) {
      setSignedUrl(undefined);
      return;
    }

    let active = true;
    getSignedFileUrl(storagePath)
      .then((url) => {
        if (active && url) {
          setSignedUrl(url);
        }
      })
      .catch(() => {
        if (active) setSignedUrl(undefined);
      });

    return () => {
      active = false;
    };
  }, [storagePath]);

  return signedUrl ?? fallbackUrl ?? undefined;
}
