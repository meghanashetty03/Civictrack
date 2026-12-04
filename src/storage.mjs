import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import crypto from 'node:crypto';

dotenv.config();

let supabaseClient = null;

export function getSupabaseClient() {
  if (!supabaseClient) {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return null;
    }

    supabaseClient = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false }
    });
  }
  return supabaseClient;
}

/**
 * Uploads a base64 encoded photo to Supabase Storage and returns the public URL.
 * @param {string} base64Data - Data URL string e.g. "data:image/jpeg;base64,..."
 * @param {string} folder - Subfolder name e.g. "reports" or "repairs"
 * @returns {Promise<string>} Public URL of the uploaded image
 */
export async function uploadPhoto(base64Data, folder = 'reports') {
  if (!base64Data || typeof base64Data !== 'string') {
    return null;
  }

  // If already a public HTTP/HTTPS URL, return as-is
  if (base64Data.startsWith('http://') || base64Data.startsWith('https://')) {
    return base64Data;
  }

  const match = base64Data.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
  if (!match) {
    // If not a data URL, return as-is
    return base64Data;
  }

  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[2], 'base64');
  const bucketName = process.env.SUPABASE_STORAGE_BUCKET || 'complaints';
  const fileName = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  const client = getSupabaseClient();
  if (!client) {
    // Fallback if Supabase credentials are not configured yet (e.g. initial localhost dev)
    console.warn('[storage] SUPABASE_URL or keys not configured; using placeholder storage URL.');
    return `https://placeholder.supabase.co/storage/v1/object/public/${bucketName}/${fileName}`;
  }

  const { error: uploadError } = await client.storage
    .from(bucketName)
    .upload(fileName, buffer, {
      contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}`,
      upsert: true
    });

  if (uploadError) {
    console.error('[storage] Upload error:', uploadError.message);
    throw new Error(`Failed to upload photo to Supabase Storage: ${uploadError.message}`);
  }

  const { data } = client.storage.from(bucketName).getPublicUrl(fileName);
  return data.publicUrl;
}

