import crypto from 'crypto';

export const ZCID_AES_KEY = '3FC4F0D2AB50057BCE0D90D9187A22B1';
export const DEFAULT_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const DEFAULT_API_TYPE = 30;
export const DEFAULT_API_VERSION = 699;
export const DEFAULT_LOGIN_VERSION = '2606161423';
export const SESSION_TTL_SECONDS = 180;
export const MAX_ACTIVE_SESSIONS = 15;
export const ALLOWED_ZALO_DOMAINS = [
    'zalo.me',
    'zaloapp.com',
    'zalo.vn',
    'zadn.vn',
    'zdn.vn',
    'zing.vn',
];

const ZERO_IV = Buffer.alloc(16, 0);

function getStateEncryptionKey() {
    const secret =
        process.env.ZALO_SESSION_SECRET ||
        process.env.JWT_SECRET ||
        process.env.NEXTAUTH_SECRET ||
        'air-manager-zalo-web-local-key';
    return crypto.createHash('sha256').update(`zalo_qr_state|${secret}`).digest();
}

export function encryptState(data) {
    const key = getStateEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return 'enc:gcm:' + Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptState(payload) {
    if (typeof payload !== 'string' || !payload.startsWith('enc:gcm:')) {
        return null;
    }
    try {
        const raw = Buffer.from(payload.slice('enc:gcm:'.length), 'base64');
        if (raw.length < 28) return null;
        const iv = raw.subarray(0, 12);
        const tag = raw.subarray(12, 28);
        const encrypted = raw.subarray(28);
        const key = getStateEncryptionKey();
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
        return JSON.parse(decrypted.toString('utf8'));
    } catch {
        return null;
    }
}

function cipherAlgorithmForKey(keyBuf) {
    if (keyBuf.length === 16) return 'aes-128-cbc';
    if (keyBuf.length === 24) return 'aes-192-cbc';
    if (keyBuf.length === 32) return 'aes-256-cbc';
    throw new Error(`Invalid AES key length: ${keyBuf.length}`);
}

export function aes256CbcEncryptHex(keyStr, plaintext) {
    const keyBuf = Buffer.from(keyStr, 'utf8');
    const algo = cipherAlgorithmForKey(keyBuf);
    const cipher = crypto.createCipheriv(algo, keyBuf, ZERO_IV);
    const out = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return out.toString('hex').toUpperCase();
}

export function aesCbcEncryptBase64(keyInput, plaintext) {
    const keyBuf = Buffer.isBuffer(keyInput) ? keyInput : Buffer.from(keyInput, 'utf8');
    const algo = cipherAlgorithmForKey(keyBuf);
    const cipher = crypto.createCipheriv(algo, keyBuf, ZERO_IV);
    const out = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return out.toString('base64');
}

export function aesCbcDecryptBase64(keyInput, base64Cipher) {
    if (!base64Cipher || typeof base64Cipher !== 'string') return null;
    try {
        const keyBuf = Buffer.isBuffer(keyInput) ? keyInput : Buffer.from(keyInput, 'utf8');
        const algo = cipherAlgorithmForKey(keyBuf);
        const decipher = crypto.createDecipheriv(algo, keyBuf, ZERO_IV);
        const out = Buffer.concat([decipher.update(Buffer.from(base64Cipher, 'base64')), decipher.final()]);
        return out.toString('utf8');
    } catch {
        return null;
    }
}

export function decodeZpwEnk(zpwEnk) {
    if (!zpwEnk || typeof zpwEnk !== 'string') {
        throw new Error('Thiếu khóa zpw_enk trong phiên Zalo.');
    }
    const buf = Buffer.from(zpwEnk, 'base64');
    if (buf.length === 16 || buf.length === 24 || buf.length === 32) {
        return buf;
    }
    const utf8 = Buffer.from(zpwEnk, 'utf8');
    if (utf8.length === 16 || utf8.length === 24 || utf8.length === 32) {
        return utf8;
    }
    throw new Error(`Độ dài khóa zpw_enk không hợp lệ (${buf.length} bytes).`);
}

export function deriveParamsEncryptKey(zcid, zcidExt) {
    const hashUpper = crypto.createHash('md5').update(zcidExt).digest('hex').toUpperCase();
    const hashEven = [];
    for (let i = 0; i < hashUpper.length; i += 2) hashEven.push(hashUpper[i]);

    const zcidUpper = String(zcid || '').toUpperCase();
    const zcidEven = [];
    const zcidOdd = [];
    for (let i = 0; i < zcidUpper.length; i++) {
        if (i % 2 === 0) zcidEven.push(zcidUpper[i]);
        else zcidOdd.push(zcidUpper[i]);
    }
    const part1 = hashEven.slice(0, 8).join('');
    const part2 = zcidEven.slice(0, 12).join('');
    const part3 = zcidOdd.reverse().slice(0, 12).join('');
    return part1 + part2 + part3;
}

export function computeSignKey(type, params) {
    const keys = Object.keys(params).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    let raw = `zsecure${type}`;
    for (const key of keys) {
        raw += String(params[key] ?? '');
    }
    return crypto.createHash('md5').update(raw).digest('hex');
}

export function generateZaloUUID(userAgent = DEFAULT_USER_AGENT) {
    const bytes = crypto.randomBytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    const uaHash = crypto.createHash('md5').update(userAgent).digest('hex');
    return `${uuid}-${uaHash}`;
}

export function sanitizeQrDataUri(rawImage) {
    if (!rawImage || typeof rawImage !== 'string') return '';
    let uri = rawImage.trim();
    if (!uri.startsWith('data:image/')) {
        uri = `data:image/png;base64,${uri}`;
    }
    uri = uri.replace(/\s+/g, '');
    if (!/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(uri)) {
        return '';
    }
    return uri;
}

function isPrivateHost(hostname) {
    const h = String(hostname || '').toLowerCase().trim();
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.localhost')) return true;
    if (h === '::1' || h === '0.0.0.0' || h === '[::1]') return true;
    if (/^127\./.test(h)) return true;
    if (/^10\./.test(h)) return true;
    if (/^192\.168\./.test(h)) return true;
    if (/^169\.254\./.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
    return false;
}

export function sanitizeAvatarUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return '';
        if (parsed.username || parsed.password) return '';
        if (isPrivateHost(parsed.hostname)) return '';
        return trimmed;
    } catch {
        return '';
    }
}

export function isAllowedZaloUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') return false;
        if (parsed.username || parsed.password) return false;
        const host = parsed.hostname.toLowerCase();
        return ALLOWED_ZALO_DOMAINS.some(d => host === d || host.endsWith(`.${d}`));
    } catch {
        return false;
    }
}

export function maskPhone(phone) {
    const raw = String(phone || '').trim();
    if (!raw) return '';
    const digits = raw.replace(/\D/g, '');
    if (digits.length <= 4) return '****';
    return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
}

export function normalizePhone(phone) {
    if (!phone) return '';
    let p = String(phone).trim().replace(/[^\d]/g, '');
    if (p.startsWith('84') && p.length > 10) p = p.slice(2);
    else if (p.startsWith('0')) p = p.slice(1);
    return p ? `84${p}` : '';
}

export function normalizeLocalPhone(phone) {
    if (!phone) return '';
    let p = String(phone).trim().replace(/[^\d]/g, '');
    if (p.startsWith('84') && p.length >= 10) p = `0${p.slice(2)}`;
    else if (p && !p.startsWith('0')) p = `0${p}`;
    return p;
}

export function looksLikeCaptchaOrChallenge(body) {
    if (!body) return false;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const lower = text.toLowerCase();
    if (
        lower.includes('cf-turnstile') ||
        lower.includes('g-recaptcha') ||
        lower.includes('hcaptcha')
    ) {
        return true;
    }
    try {
        const json = typeof body === 'string' ? JSON.parse(body) : body;
        const msg = String(json?.error_message || '').toLowerCase();
        if (msg.includes('captcha')) return true;
    } catch {
        // ignore non-JSON
    }
    return false;
}
