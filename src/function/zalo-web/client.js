import connectDB from '@/config/connectDB';
import ZaloAccount from '@/models/zalo';
import {
    DEFAULT_USER_AGENT,
    DEFAULT_API_TYPE,
    DEFAULT_API_VERSION,
    decryptState,
    aesCbcEncryptBase64,
    aesCbcDecryptBase64,
    decodeZpwEnk,
    normalizePhone,
    normalizeLocalPhone,
    sanitizeAvatarUrl,
    maskPhone,
} from './crypto';

const DEFAULT_RATE_LIMIT_PER_MINUTE = 10;
const DEFAULT_MIN_DELAY_MS = 2000;

const sendWindows = globalThis.__zalo_web_send_windows || new Map();
globalThis.__zalo_web_send_windows = sendWindows;

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function acquireSendSlot(accountKey, { maxPerMinute = DEFAULT_RATE_LIMIT_PER_MINUTE, minDelayMs = DEFAULT_MIN_DELAY_MS, waitIfLimited = true } = {}) {
    const key = String(accountKey || 'default');
    const maxPer = Math.max(1, Number(maxPerMinute) || DEFAULT_RATE_LIMIT_PER_MINUTE);
    const minDelay = Math.max(500, Number(minDelayMs) || DEFAULT_MIN_DELAY_MS);

    while (true) {
        const now = Date.now();
        const history = (sendWindows.get(key) || []).filter(ts => now - ts < 60000);
        const lastTs = history.length ? history[history.length - 1] : 0;

        let waitMs = 0;
        if (history.length >= maxPer) {
            waitMs = Math.max(waitMs, 60000 - (now - history[0]) + 100);
        }
        if (lastTs && now - lastTs < minDelay) {
            waitMs = Math.max(waitMs, minDelay - (now - lastTs));
        }

        if (waitMs <= 0) {
            history.push(now);
            sendWindows.set(key, history);
            return;
        }

        if (!waitIfLimited) {
            const waitSec = Math.ceil(waitMs / 1000);
            const err = new Error(`Đang vượt giới hạn gửi (${maxPer} tin/phút). Vui lòng chờ khoảng ${waitSec} giây.`);
            err.rateLimited = true;
            err.retryAfterSec = waitSec;
            throw err;
        }

        await sleep(waitMs);
    }
}

function getServiceBaseUrl(session, serviceName, fallback) {
    const map = session?.data?.data?.zpw_service_map_v3 || session?.data?.zpw_service_map_v3 || {};
    const entry = map?.[serviceName];
    if (Array.isArray(entry) && entry.length > 0 && typeof entry[0] === 'string') {
        return entry[0].replace(/\/+$/, '');
    }
    if (typeof entry === 'string' && entry) {
        return entry.replace(/\/+$/, '');
    }
    return fallback;
}

function buildApiHeaders(session) {
    return {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
        Origin: 'https://chat.zalo.me',
        Referer: 'https://chat.zalo.me/',
        'User-Agent': DEFAULT_USER_AGENT,
        Cookie: session.cookies || '',
    };
}

function decryptApiResponse(keyBuf, json) {
    if (!json) return null;
    if (json.error_code && json.error_code !== 0 && !json.data) {
        return json;
    }
    if (typeof json.data === 'string' && json.data) {
        let raw = json.data;
        try { raw = decodeURIComponent(raw); } catch {}
        let plain = aesCbcDecryptBase64(keyBuf, raw);
        if (!plain && json.data.includes('%')) {
            plain = aesCbcDecryptBase64(keyBuf, json.data);
        }
        if (plain) {
            try {
                return JSON.parse(plain);
            } catch {
                return { error_code: -1, error_message: 'Phản hồi giải mã từ Zalo không phải JSON.' };
            }
        }
    }
    return json;
}

function isAuthExpiredError(decoded) {
    const code = Number(decoded?.error_code);
    const msg = String(decoded?.error_message || '').toLowerCase();
    if ([-1, -2, -3, 102, 114, 115, 2001, 401].includes(code) && /login|session|auth|expire|cookie|token/i.test(msg)) {
        return true;
    }
    return /session.*expir|not logged in|hết hạn đăng nhập|chưa đăng nhập/i.test(msg);
}

export async function loadActiveZaloWebAccount(accountId = null) {
    await connectDB();
    let doc = null;
    if (accountId) {
        doc = await ZaloAccount.findById(accountId).select('+encryptedSession').lean();
    }
    if (!doc) {
        doc = await ZaloAccount.findOne({ authType: 'zalo_web', is_active: true })
            .select('+encryptedSession')
            .sort({ sessionActivatedAt: -1, createdAt: 1 })
            .lean();
    }
    if (!doc) {
        doc = await ZaloAccount.findOne({ is_active: true })
            .select('+encryptedSession')
            .sort({ sessionActivatedAt: -1, createdAt: 1 })
            .lean();
    }
    if (!doc) {
        throw new Error('Chưa có tài khoản Zalo Web nào được đăng nhập (Cài đặt → Cấu hình Zalo).');
    }
    if (!doc.encryptedSession) {
        throw new Error(`Tài khoản Zalo "${doc.name || ''}" chưa có phiên đăng nhập. Vui lòng quét mã QR để đăng nhập lại.`);
    }
    const session = decryptState(doc.encryptedSession);
    if (!session || !session.zpw_enk || !session.cookies) {
        throw new Error('Phiên Zalo Web lưu trong MongoDB không hợp lệ hoặc đã hết hạn. Vui lòng quét mã QR lại.');
    }
    const keyBuf = decodeZpwEnk(session.zpw_enk);
    const apiVersion = String(session.client_version || DEFAULT_API_VERSION);
    const apiType = String(session.type || DEFAULT_API_TYPE);
    return { account: doc, session, keyBuf, apiVersion, apiType };
}

async function markSessionExpired(accountId) {
    if (!accountId) return;
    await ZaloAccount.updateOne({ _id: accountId }, { $set: { sessionStatus: 'expired' } }).catch(() => {});
}

async function zaloWebGet(ctx, baseUrl, path, payloadObj = {}) {
    const encryptedParams = aesCbcEncryptBase64(ctx.keyBuf, JSON.stringify(payloadObj));
    const qs = new URLSearchParams({
        zpw_ver: ctx.apiVersion,
        zpw_type: ctx.apiType,
        params: encryptedParams,
    });
    const url = `${baseUrl}${path}?${qs.toString()}`;
    const res = await fetch(url, {
        method: 'GET',
        headers: buildApiHeaders(ctx.session),
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) {
        throw new Error(`Zalo API lỗi HTTP ${res.status} (${path}).`);
    }
    const decoded = decryptApiResponse(ctx.keyBuf, json);
    if (isAuthExpiredError(decoded)) {
        await markSessionExpired(ctx.account._id);
    }
    return decoded;
}

async function zaloWebPost(ctx, baseUrl, path, payloadObj = {}) {
    const encryptedParams = aesCbcEncryptBase64(ctx.keyBuf, JSON.stringify(payloadObj));
    const qs = new URLSearchParams({
        zpw_ver: ctx.apiVersion,
        zpw_type: ctx.apiType,
    });
    const url = `${baseUrl}${path}?${qs.toString()}`;
    const body = new URLSearchParams({ params: encryptedParams }).toString();
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            ...buildApiHeaders(ctx.session),
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) {
        throw new Error(`Zalo API lỗi HTTP ${res.status} (${path}).`);
    }
    const decoded = decryptApiResponse(ctx.keyBuf, json);
    if (isAuthExpiredError(decoded)) {
        await markSessionExpired(ctx.account._id);
    }
    return decoded;
}

export async function getZaloProfile(accountId = null) {
    const ctx = await loadActiveZaloWebAccount(accountId);
    const profileBase = getServiceBaseUrl(ctx.session, 'profile', 'https://tt-profile-wpa.chat.zalo.me');
    const decoded = await zaloWebGet(ctx, profileBase, '/api/social/profile/me', {
        avatar_size: 120,
        imei: ctx.session.imei || '',
    });

    if (decoded && decoded.error_code === 0 && decoded.data) {
        const p = decoded.data.profile || decoded.data;
        const displayName = String(p.displayName || p.display_name || p.zaloName || ctx.account.name || '');
        const userId = String(p.userId || p.uid || ctx.account.uid || '');
        const phoneRaw = String(p.phoneNumber || p.phone_number || ctx.account.phone || '');
        const avatar = sanitizeAvatarUrl(p.avatar || ctx.account.avt || '');

        await ZaloAccount.updateOne(
            { _id: ctx.account._id },
            {
                $set: {
                    name: displayName || ctx.account.name,
                    uid: userId || ctx.account.uid,
                    ...(phoneRaw ? { phone: phoneRaw, phoneMasked: maskPhone(phoneRaw) } : {}),
                    ...(avatar ? { avt: avatar } : {}),
                    sessionStatus: 'active',
                    is_active: true,
                },
            }
        );

        return {
            active: true,
            profileSupported: true,
            displayName,
            userId,
            phoneNumber: phoneRaw ? maskPhone(phoneRaw) : (ctx.account.phoneMasked || ''),
            avatar,
            accountId: String(ctx.account._id),
        };
    }

    // Fallback to getGroups to confirm session liveness
    try {
        const groups = await getZaloGroups(ctx.account._id);
        return {
            active: true,
            profileSupported: false,
            displayName: ctx.account.name || '',
            userId: ctx.account.uid || '',
            phoneNumber: ctx.account.phoneMasked || '',
            avatar: ctx.account.avt || '',
            groupCount: groups.length,
            accountId: String(ctx.account._id),
        };
    } catch (err) {
        await markSessionExpired(ctx.account._id);
        return {
            active: false,
            profileSupported: false,
            message: decoded?.error_message || err?.message || 'Phiên Zalo Web đã hết hạn hoặc không thể xác minh.',
        };
    }
}

export async function getZaloGroups(accountId = null) {
    const ctx = await loadActiveZaloWebAccount(accountId);
    const groupBase = getServiceBaseUrl(ctx.session, 'group', 'https://tt-group-wpa.chat.zalo.me');

    const listRes = await zaloWebGet(ctx, groupBase, '/api/group/getlg/v4', {});
    if (!listRes || listRes.error_code !== 0) {
        if (isAuthExpiredError(listRes)) await markSessionExpired(ctx.account._id);
        throw new Error(listRes?.error_message || 'Không thể lấy danh sách nhóm Zalo.');
    }

    const gridVerMap = listRes?.data?.gridVerMap || {};
    const groupIds = Object.keys(gridVerMap);
    if (groupIds.length === 0) {
        await ZaloAccount.updateOne({ _id: ctx.account._id }, { $set: { knownGroups: [] } });
        return [];
    }

    // Must set all versions to 0 so Zalo returns full group metadata instead of unchangedsGroup
    const zeroVerMap = {};
    for (const gid of groupIds) {
        zeroVerMap[gid] = 0;
    }

    const groups = [];
    const CHUNK_SIZE = 50;
    for (let i = 0; i < groupIds.length; i += CHUNK_SIZE) {
        const chunkIds = groupIds.slice(i, i + CHUNK_SIZE);
        const chunkMap = {};
        for (const gid of chunkIds) chunkMap[gid] = zeroVerMap[gid];

        const infoRes = await zaloWebPost(ctx, groupBase, '/api/group/getmg-v2', {
            gridVerMap: JSON.stringify(chunkMap),
        });
        const gridInfoMap = infoRes?.data?.gridInfoMap || {};
        for (const [gid, info] of Object.entries(gridInfoMap)) {
            groups.push({
                groupId: String(info?.groupId || gid),
                name: String(info?.name || `Nhóm ${gid}`),
                totalMember: Number(info?.totalMember || info?.memVerList?.length || 0),
            });
        }
    }

    groups.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    await ZaloAccount.updateOne({ _id: ctx.account._id }, { $set: { knownGroups: groups } });
    return groups;
}

export async function findUserByPhone(accountId, phone) {
    const ctx = await loadActiveZaloWebAccount(accountId);
    const friendBase = getServiceBaseUrl(ctx.session, 'friend', 'https://tt-friend-wpa.chat.zalo.me');
    const normalized = normalizePhone(phone);
    if (!normalized) throw new Error('Số điện thoại không hợp lệ.');

    const res = await zaloWebGet(ctx, friendBase, '/api/friend/profile/get', {
        phone: normalized,
        avatar_size: 120,
        language: 'vi',
        imei: ctx.session.imei || '',
        reqSrc: 40,
    });

    if (res && res.error_code === 0 && res.data) {
        const data = res.data;
        const uid = String(data.uid || data.userId || '');
        if (uid) {
            return {
                uid,
                name: String(data.display_name || data.zalo_name || data.displayName || ''),
                avatar: sanitizeAvatarUrl(data.avatar || ''),
                phone: normalizeLocalPhone(phone),
            };
        }
    }
    throw new Error(res?.error_message || `Không tìm thấy tài khoản Zalo cho SĐT ${phone}.`);
}

export async function sendMessageToUser(accountId, { phone, uid, text, waitIfLimited = true }) {
    const ctx = await loadActiveZaloWebAccount(accountId);
    await acquireSendSlot(ctx.account._id, {
        maxPerMinute: ctx.account.rateLimitPerMinute,
        minDelayMs: ctx.account.minDelayMs,
        waitIfLimited,
    });

    let targetUid = uid ? String(uid).trim() : '';
    let targetName = '';
    if (!targetUid) {
        if (!phone) throw new Error('Thiếu số điện thoại hoặc UID người nhận.');
        const found = await findUserByPhone(ctx.account._id, phone);
        targetUid = found.uid;
        targetName = found.name;
    }

    const chatBase = getServiceBaseUrl(ctx.session, 'chat', 'https://tt-chat1-wpa.chat.zalo.me');
    const clientId = String(Date.now());
    const res = await zaloWebPost(ctx, chatBase, '/api/message/sms', {
        message: String(text || ''),
        clientId,
        toid: targetUid,
        ttl: 0,
        imei: ctx.session.imei || '',
    });

    const ok = res?.error_code === 0;
    return {
        ok,
        uid: targetUid,
        name: targetName,
        msgId: res?.data?.msgId || '',
        errorMessage: ok ? '' : (res?.error_message || `Zalo trả về lỗi (${res?.error_code ?? 'unknown'})`),
        raw: res,
    };
}

export async function sendMessageToGroup(accountId, { groupId, text, waitIfLimited = true }) {
    const ctx = await loadActiveZaloWebAccount(accountId);
    if (!groupId) throw new Error('Thiếu groupId nhóm Zalo.');

    await acquireSendSlot(ctx.account._id, {
        maxPerMinute: ctx.account.rateLimitPerMinute,
        minDelayMs: ctx.account.minDelayMs,
        waitIfLimited,
    });

    const groupBase = getServiceBaseUrl(ctx.session, 'group', 'https://tt-group-wpa.chat.zalo.me');
    const clientId = String(Date.now());
    const res = await zaloWebPost(ctx, groupBase, '/api/group/sendmsg', {
        message: String(text || ''),
        clientId,
        grid: String(groupId),
        visibility: 0,
        ttl: 0,
        imei: ctx.session.imei || '',
    });

    const ok = res?.error_code === 0;
    return {
        ok,
        groupId: String(groupId),
        msgId: res?.data?.msgId || '',
        errorMessage: ok ? '' : (res?.error_message || `Zalo trả về lỗi (${res?.error_code ?? 'unknown'})`),
        raw: res,
    };
}

export async function sendFriendRequest(accountId, { phone, uid, message = '', waitIfLimited = true }) {
    const ctx = await loadActiveZaloWebAccount(accountId);
    await acquireSendSlot(ctx.account._id, {
        maxPerMinute: ctx.account.rateLimitPerMinute,
        minDelayMs: ctx.account.minDelayMs,
        waitIfLimited,
    });

    let targetUid = uid ? String(uid).trim() : '';
    let targetName = '';
    if (!targetUid) {
        if (!phone) throw new Error('Thiếu số điện thoại hoặc UID người nhận.');
        const found = await findUserByPhone(ctx.account._id, phone);
        targetUid = found.uid;
        targetName = found.name;
    }

    const friendBase = getServiceBaseUrl(ctx.session, 'friend', 'https://tt-friend-wpa.chat.zalo.me');
    const res = await zaloWebPost(ctx, friendBase, '/api/friend/sendreq', {
        toid: targetUid,
        msg: String(message || 'Xin chào!'),
        reqsrc: 30,
        imei: ctx.session.imei || '',
        language: 'vi',
        srcParams: JSON.stringify({ uidTo: targetUid }),
    });

    const ok = res?.error_code === 0;
    return {
        ok,
        uid: targetUid,
        name: targetName,
        errorMessage: ok ? '' : (res?.error_message || `Zalo trả về lỗi (${res?.error_code ?? 'unknown'})`),
        raw: res,
    };
}
