'use strict';

const crypto = require('node:crypto');

const PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/**
 * Load 32-byte AES-256-GCM key strictly from process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY.
 * Accepts 64-char hex or base64 encoding of 32 bytes. Fails closed if missing or invalid.
 */
function getEncryptionKey() {
    const raw = typeof process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY === 'string'
        ? process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY.trim()
        : '';

    if (!raw) {
        throw new Error('ACCOUNT_PASSWORD_ENCRYPTION_KEY is not configured.');
    }

    let keyBuf;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        keyBuf = Buffer.from(raw, 'hex');
    } else {
        keyBuf = Buffer.from(raw, 'base64');
    }

    if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== KEY_BYTES) {
        throw new Error('ACCOUNT_PASSWORD_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 32-byte base64).');
    }

    return keyBuf;
}

function isEncryptedSecret(value) {
    return typeof value === 'string' && value.startsWith(PREFIX);
}

/**
 * Encrypt a plaintext secret using AES-256-GCM.
 * Returns null for null/undefined/empty string. Idempotent if already enc:v1: prefixed.
 */
function encryptSecret(plaintext) {
    if (plaintext === null || plaintext === undefined) return null;
    const str = String(plaintext);
    if (str.length === 0) return null;
    if (isEncryptedSecret(str)) return str;

    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

/**
 * Decrypt an enc:v1: secret using AES-256-GCM.
 * Backward-compatible: returns legacy non-prefixed plaintext values as-is.
 * Fails closed (throws) on wrong key, tampered auth tag, or malformed enc:v1: payload.
 */
function decryptSecret(value) {
    if (value === null || value === undefined) return null;
    const str = String(value);
    if (str.length === 0) return null;

    if (!isEncryptedSecret(str)) {
        return str;
    }

    const body = str.slice(PREFIX.length);
    const parts = body.split(':');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
        throw new Error('Malformed encrypted secret payload.');
    }

    const [ivB64, tagB64, ctB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const ciphertext = Buffer.from(ctB64, 'base64');

    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) {
        throw new Error('Invalid encrypted secret component lengths.');
    }

    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
}

module.exports = {
    PREFIX,
    isEncryptedSecret,
    encryptSecret,
    decryptSecret
};
