import path from 'path';
import fs from 'fs';

export const ALLOWED_VAULT_CATEGORIES = new Set([
  'AGENT_LICENSE',
  'DRIVER_COMPLIANCE',
  'HOTEL_VOUCHER',
] as const);

export type VaultCategory = 'AGENT_LICENSE' | 'DRIVER_COMPLIANCE' | 'HOTEL_VOUCHER';

export interface DocumentUploadResult {
  fileUrl: string;
  filename: string;
  storageProvider: 'NEON_OBJECT_STORAGE' | 'LOCAL_SECURE_VAULT';
  sizeBytes: number;
  uploadedAt: string;
}

export const vaultStorageService = {
  async saveDocument(
    category: VaultCategory,
    filename: string,
    buffer: Buffer,
    mimeType: string
  ): Promise<DocumentUploadResult> {
    if (!ALLOWED_VAULT_CATEGORIES.has(category)) {
      throw new Error('Invalid vault document category');
    }

    const s3Endpoint = process.env.NEON_STORAGE_ENDPOINT;
    const bucketName = process.env.NEON_STORAGE_BUCKET || 'kashmir-connect-vault';
    const accessKey = process.env.NEON_STORAGE_ACCESS_KEY;
    const secretKey = process.env.NEON_STORAGE_SECRET_KEY;

    const baseName = path.basename(String(filename || 'document')).replace(/[^a-zA-Z0-9._-]/g, '_');
    const cleanFilename = `${Date.now()}-${baseName.slice(0, 100) || 'file'}`;

    // If Neon Object Storage S3 credentials are configured, upload to S3/Neon Bucket
    if (s3Endpoint && accessKey && secretKey) {
      try {
        const endpointUrl = new URL(s3Endpoint);
        if (endpointUrl.protocol !== 'https:' && process.env.NODE_ENV === 'production') {
          throw new Error('Object storage endpoint must use HTTPS');
        }
        const safeBucket = encodeURIComponent(bucketName);
        const safeCategory = encodeURIComponent(category);
        const safeFile = encodeURIComponent(cleanFilename);
        const targetUrl = `${endpointUrl.origin}${endpointUrl.pathname.replace(/\/$/, '')}/${safeBucket}/${safeCategory}/${safeFile}`;

        const uploadRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': mimeType,
            'Authorization': `Bearer ${accessKey}`
          },
          body: new Uint8Array(buffer)
        });

        if (uploadRes.ok) {
          return {
            fileUrl: targetUrl,
            filename: cleanFilename,
            storageProvider: 'NEON_OBJECT_STORAGE',
            sizeBytes: buffer.length,
            uploadedAt: new Date().toISOString()
          };
        }
      } catch (err) {
        console.warn('Neon Object Storage upload failed, falling back to local secure vault:', err);
      }
    }

    // High-Security Local Vault Fallback with canonical path-traversal containment
    const vaultRoot = path.resolve(process.cwd(), 'uploads', 'vault');
    const uploadDir = path.resolve(vaultRoot, category);
    if (!uploadDir.startsWith(vaultRoot + path.sep)) {
      throw new Error('Invalid vault storage directory');
    }
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const filePath = path.resolve(uploadDir, cleanFilename);
    if (!filePath.startsWith(uploadDir + path.sep)) {
      throw new Error('Path traversal attempt rejected');
    }
    fs.writeFileSync(filePath, buffer);

    return {
      fileUrl: `/api/vault/file/${category}/${cleanFilename}`,
      filename: cleanFilename,
      storageProvider: 'LOCAL_SECURE_VAULT',
      sizeBytes: buffer.length,
      uploadedAt: new Date().toISOString()
    };
  }
};
