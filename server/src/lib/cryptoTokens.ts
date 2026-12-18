import crypto from 'crypto';

const TOKEN_PREFIX = 'enc:v1:';
const TOKEN_SALT = 'kc-meta-binding-aes256gcm-v1';

function deriveAesKey(): Buffer {
  const secret =
    process.env.META_TOKEN_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'kashmir-curators-dev-fallback-key';
  return crypto.scryptSync(secret, TOKEN_SALT, 32);
}

export function encryptSecretToken(plainText?: string | null): string | null {
  const clean = String(plainText || '').trim();
  if (!clean) return null;
  if (clean.startsWith(TOKEN_PREFIX)) return clean;

  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${TOKEN_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecretToken(stored?: string | null): string | null {
  const clean = String(stored || '').trim();
  if (!clean) return null;
  if (!clean.startsWith(TOKEN_PREFIX)) {
    return clean;
  }
  const rest = clean.slice(TOKEN_PREFIX.length);
  const [ivHex, tagHex, dataHex] = rest.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Malformed encrypted token payload');
  }
  const key = deriveAesKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskSecretToken(stored?: string | null): string | null {
  if (!stored) return null;
  try {
    const plain = decryptSecretToken(stored);
    if (!plain) return null;
    if (plain.length <= 8) return '****';
    return `${plain.slice(0, 4)}****${plain.slice(-4)}`;
  } catch {
    return '****(encrypted)';
  }
}
