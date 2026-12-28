import crypto from 'crypto';
import connectDB from '@/config/connectDB';
import ZaloAccount from '@/models/zalo';
import ZaloQrState from '@/models/zaloQrState';
import {
    ZCID_AES_KEY,
    DEFAULT_USER_AGENT,
    DEFAULT_API_TYPE,
    DEFAULT_API_VERSION,
    DEFAULT_LOGIN_VERSION,
    SESSION_TTL_SECONDS,
    MAX_ACTIVE_SESSIONS,
    encryptState,
    decryptState,
    aes256CbcEncryptHex,
    aesCbcEncryptBase64,
    aesCbcDecryptBase64,
    deriveParamsEncryptKey,
    computeSignKey,
    generateZaloUUID,
    sanitizeQrDataUri,
    sanitizeAvatarUrl,
    isAllowedZaloUrl,
    maskPhone,
    looksLikeCaptchaOrChallenge,
} from './crypto';
import {
    updateCookieJarFromHeaders,
    buildCookieHeaderForHost,
    extractSessionCookieExpiry,
} from './cookie-jar';

const FETCH_TIMEOUT_MS = 15000;
const POLL_TIMEOUT_MS = 8000;
const LOCK_TTL_MS = 20000;

function formatDateVN(tsSec) {
    const d = new Date(tsSec * 1000);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
}

function formatDateTimeVN(tsSec) {
    const d = new Date(tsSec * 1000);
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${formatDateVN(tsSec)} ${hh}:${min}`;
}

export function buildSessionExpiryEstimate(activatedAtInput, cookieExpiresAtInput) {
    const activatedAt = activatedAtInput
        ? (typeof activatedAtInput === 'number'
            ? (activatedAtInput > 1e12 ? Math.floor(activatedAtInput / 1000) : activatedAtInput)
            : Math.floor(new Date(activatedAtInput).getTime() / 1000))
        : 0;
    const cookieExpiresAt = cookieExpiresAtInput
        ? (typeof cookieExpiresAtInput === 'number'
            ? (cookieExpiresAtInput > 1e12 ? Math.floor(cookieExpiresAtInput / 1000) : cookieExpiresAtInput)
            : Math.floor(new Date(cookieExpiresAtInput).getTime() / 1000))
        : 0;

    const nowSec = Math.floor(Date.now() / 1000);
    if (!activatedAt || Number.isNaN(activatedAt) || activatedAt <= 0) {
        return {
            activatedText: 'Chưa ghi nhận mốc đăng nhập Zalo Web',
            daysElapsed: 0,
            estimatedRangeText: 'Khoảng 14 – 30 ngày kể từ lúc quét QR / kích hoạt',
            cookieExpiryText: '',
            summaryText: 'Phiên Zalo Web thường duy trì ổn định khoảng 14 – 30 ngày kể từ lúc quét QR / kích hoạt.',
        };
    }

    const daysElapsed = Math.max(0, Math.floor((nowSec - activatedAt) / 86400));
    const minEnd = activatedAt + 14 * 86400;
    const typEnd = activatedAt + 30 * 86400;
    const remainMin = Math.max(0, Math.ceil((minEnd - nowSec) / 86400));
    const remainTyp = Math.max(0, Math.ceil((typEnd - nowSec) / 86400));
    const rangeText = `${formatDateVN(minEnd)} – ${formatDateVN(typEnd)}`;
    const activatedText = `${formatDateTimeVN(activatedAt)} (${daysElapsed === 0 ? 'hôm nay' : `đã chạy ${daysElapsed} ngày`})`;

    let cookieExpiryText = '';
    if (cookieExpiresAt > activatedAt) {
        const cookieRemain = Math.max(0, Math.ceil((cookieExpiresAt - nowSec) / 86400));
        cookieExpiryText = `${formatDateTimeVN(cookieExpiresAt)} (còn ~${cookieRemain} ngày theo header cookie)`;
    }

    let summaryText = '';
    if (daysElapsed >= 30) {
        summaryText = `Đã chạy ${daysElapsed} ngày (vượt mốc 30 ngày thông thường). Nên kiểm tra phiên thường xuyên hoặc quét QR làm mới.`;
    } else {
        summaryText = `Dự kiến duy trì ổn định khoảng ${rangeText} (còn khoảng ${remainMin} – ${remainTyp} ngày).`;
    }
    if (cookieExpiryText) {
        summaryText += ` Hạn tối đa của cookie phiên (zpw_sek/zpsid): ${cookieExpiryText}.`;
    }

    return {
        activatedText,
        daysElapsed,
        estimatedRangeText: rangeText,
        cookieExpiryText,
        summaryText,
    };
}

async function zaloFetch(url, { method = 'GET', headers = {}, body, timeoutMs = FETCH_TIMEOUT_MS, jar = {} } = {}) {
    const host = new URL(url).hostname;
    const cookieHeader = buildCookieHeaderForHost(jar, host);
    const finalHeaders = { ...headers };
    if (cookieHeader && !finalHeaders.Cookie && !finalHeaders.cookie) {
        finalHeaders.Cookie = cookieHeader;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method,
            headers: finalHeaders,
            body,
            redirect: 'manual',
            cache: 'no-store',
            signal: controller.signal,
        });
        const nextJar = updateCookieJarFromHeaders(jar, res.headers, url);
        const text = await res.text();
        return { ok: res.ok, status: res.status, headers: res.headers, text, jar: nextJar, timedOut: false };
    } catch (err) {
        const isTimeout = err?.name === 'AbortError' || /timeout|timed out/i.test(String(err?.message || ''));
        return { ok: false, status: 0, headers: null, text: '', jar, timedOut: isTimeout, error: err?.message || String(err) };
    } finally {
        clearTimeout(timer);
    }
}

async function followRedirectsCollectingCookies(startUrl, headers, initialJar, maxHops = 10) {
    let currentUrl = startUrl;
    let jar = { ...(initialJar || {}) };

    for (let hop = 0; hop < maxHops; hop++) {
        if (!isAllowedZaloUrl(currentUrl)) {
            let host = currentUrl;
            try { host = new URL(currentUrl).hostname; } catch {}
            return { ok: false, error: `Chuyển hướng ngoài phạm vi tên miền Zalo cho phép (${host}).`, jar };
        }
        const res = await zaloFetch(currentUrl, { method: 'GET', headers, jar, timeoutMs: 12000 });
        jar = res.jar;
        if (res.timedOut) {
            return { ok: false, error: 'Hết thời gian chờ khi thiết lập phiên chat.zalo.me.', jar };
        }
        if (res.status >= 300 && res.status < 400) {
            const loc = res.headers?.get('location');
            if (!loc) return { ok: true, jar, text: res.text };
            if (loc.startsWith('//')) {
                currentUrl = `https:${loc}`;
            } else if (loc.startsWith('http://')) {
                currentUrl = `https://${loc.slice('http://'.length)}`;
            } else if (loc.startsWith('https://')) {
                currentUrl = loc;
            } else {
                currentUrl = new URL(loc, currentUrl).toString();
            }
            continue;
        }
        if (!res.ok) {
            return { ok: false, error: `HTTP ${res.status} khi thiết lập phiên chat.zalo.me.`, jar };
        }
        return { ok: true, jar, text: res.text };
    }
    return { ok: false, error: 'Quá nhiều lần chuyển hướng từ Zalo.', jar };
}

async function detectWebApiVersion(jar, userAgent) {
    let apiVersion = DEFAULT_API_VERSION;
    const res = await zaloFetch('https://chat.zalo.me/', {
        method: 'GET',
        headers: {
            'User-Agent': userAgent,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
        },
        jar,
        timeoutMs: 10000,
    });
    if (!res.ok || !res.text) {
        return { apiType: DEFAULT_API_TYPE, apiVersion };
    }

    const scriptRegex = /<script[^>]+src=["']([^"']+default-embed-render\.[0-9a-f]+\.js)["']/gi;
    let match;
    while ((match = scriptRegex.exec(res.text)) !== null) {
        let src = match[1];
        if (!src.startsWith('http')) {
            src = src.startsWith('/') ? `https://chat.zalo.me${src}` : `https://chat.zalo.me/${src}`;
        }
        if (!isAllowedZaloUrl(src)) continue;
        const jsRes = await zaloFetch(src, {
            method: 'GET',
            headers: { 'User-Agent': userAgent },
            jar: {},
            timeoutMs: 10000,
        });
        if (jsRes.ok && jsRes.text) {
            const vMatch = /\bapiVersion:(\d+)/.exec(jsRes.text);
            if (vMatch) {
                const parsed = parseInt(vMatch[1], 10);
                if (parsed > 0) {
                    apiVersion = parsed;
                    break;
                }
            }
        }
    }
    return { apiType: DEFAULT_API_TYPE, apiVersion };
}

async function fetchEncryptedLoginSession(jar, userAgent, imei, apiType, apiVersion) {
    const tsMs = Date.now();
    const zcidPlain = `${apiType},${imei},${tsMs}`;
    const zcid = aes256CbcEncryptHex(ZCID_AES_KEY, zcidPlain);
    const zcidExt = crypto.randomBytes(3).toString('hex');
    const encryptKey = deriveParamsEncryptKey(zcid, zcidExt);

    const innerPayload = JSON.stringify({
        computer_name: 'Web',
        imei,
        language: 'vi',
        ts: tsMs,
    });
    const params = aesCbcEncryptBase64(encryptKey, innerPayload);

    const signParams = {
        zcid,
        zcid_ext: zcidExt,
        enc_ver: 'v2',
        params,
        type: String(apiType),
        client_version: String(apiVersion),
    };
    const signKey = computeSignKey('getlogininfo', signParams);

    const query = new URLSearchParams({
        ...signParams,
        signkey: signKey,
        nretry: '0',
        zpw_ver: String(apiVersion),
        zpw_type: String(apiType),
    });

    const url = `https://wpa.chat.zalo.me/api/login/getLoginInfo?${query.toString()}`;
    const cookieHeader = buildCookieHeaderForHost(jar, 'chat.zalo.me');
    const res = await zaloFetch(url, {
        method: 'GET',
        headers: {
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
            Origin: 'https://chat.zalo.me',
            Referer: 'https://chat.zalo.me/',
            'User-Agent': userAgent,
            Cookie: cookieHeader,
        },
        jar: {},
        timeoutMs: 15000,
    });

    if (!res.ok) {
        return { success: false, error: `Không thể gọi API getLoginInfo của Zalo: HTTP ${res.status || res.error}.` };
    }

    let outer;
    try {
        outer = JSON.parse(res.text);
    } catch {
        return { success: false, error: 'Phản hồi getLoginInfo từ Zalo không phải JSON hợp lệ.' };
    }

    if (outer?.error_code && outer.error_code !== 0 && !outer.data) {
        return { success: false, error: `Zalo getLoginInfo từ chối: ${outer.error_message || outer.error_code}` };
    }
    if (!outer?.data) {
        return { success: false, error: 'Zalo getLoginInfo trả về dữ liệu trống.' };
    }

    let decodedBody = null;
    if (typeof outer.data === 'object') {
        decodedBody = outer.data;
    } else if (typeof outer.data === 'string') {
        const rawData = outer.data;
        let uriDecoded = rawData;
        try {
            uriDecoded = decodeURIComponent(rawData);
        } catch {
            uriDecoded = rawData;
        }
        let plain = aesCbcDecryptBase64(encryptKey, uriDecoded);
        if (!plain && rawData.includes('%')) {
            plain = aesCbcDecryptBase64(encryptKey, rawData);
        }
        if (!plain) {
            return { success: false, error: 'Giải mã dữ liệu phiên Zalo (getLoginInfo) thất bại.' };
        }
        try {
            decodedBody = JSON.parse(plain);
        } catch {
            return { success: false, error: 'Dữ liệu giải mã từ getLoginInfo không phải JSON hợp lệ.' };
        }
    }

    if (!decodedBody || decodedBody.error_code !== 0 || !decodedBody?.data?.zpw_enk) {
        return {
            success: false,
            error: decodedBody?.error_message || 'Giải mã dữ liệu phiên Zalo (zpw_enk) thất bại.',
        };
    }

    const innerData = decodedBody.data;
    const session = {
        client_version: String(apiVersion),
        type: String(apiType),
        zcid,
        zcid_ext: zcidExt,
        imei,
        cookies: cookieHeader,
        data: decodedBody,
        zpw_enk: innerData.zpw_enk,
    };

    return {
        success: true,
        uid: String(innerData.uid || ''),
        displayName: String(innerData.display_name || innerData.name || ''),
        phoneNumber: String(innerData.phone_number || ''),
        session,
    };
}

async function saveSingleZaloWebAccount({ uid, displayName, phoneNumber, avatar, session, cookieExpiresAt }) {
    await connectDB();
    const now = new Date();
    const safeAvatar = sanitizeAvatarUrl(avatar);
    const cookieExpDate = cookieExpiresAt > 0 ? new Date(cookieExpiresAt * 1000) : null;

    // Single-account mode: reuse existing zalo_web account (or any first account) so there is one clean active account.
    let existing = await ZaloAccount.findOne({ authType: 'zalo_web' }).sort({ createdAt: 1 });
    if (!existing) {
        existing = await ZaloAccount.findOne({}).sort({ createdAt: 1 });
    }

    const fields = {
        authType: 'zalo_web',
        botId: '',
        uid: uid || existing?.uid || '',
        name: displayName || existing?.name || 'Tài khoản Zalo Web',
        phone: phoneNumber || existing?.phone || '',
        phoneMasked: phoneNumber ? maskPhone(phoneNumber) : (existing?.phoneMasked || ''),
        avt: safeAvatar || existing?.avt || '',
        encryptedSession: encryptState(session),
        sessionStatus: 'active',
        sessionActivatedAt: now,
        cookieExpiresAt: cookieExpDate,
        is_active: true,
    };

    let saved;
    if (existing) {
        Object.assign(existing, fields);
        saved = await existing.save();
    } else {
        saved = await ZaloAccount.create(fields);
    }

    return saved.toObject();
}

export async function startQrSession(userId) {
    await connectDB();
    const uidStr = String(userId || 'system');

    await ZaloQrState.deleteMany({ expiresAt: { $lte: new Date() } });
    await ZaloQrState.deleteMany({ userId: uidStr });

    const count = await ZaloQrState.countDocuments();
    if (count >= MAX_ACTIVE_SESSIONS) {
        const oldest = await ZaloQrState.find().sort({ createdAt: 1 }).limit(count - MAX_ACTIVE_SESSIONS + 1).select('_id').lean();
        if (oldest.length) {
            await ZaloQrState.deleteMany({ _id: { $in: oldest.map(o => o._id) } });
        }
    }

    const userAgent = DEFAULT_USER_AGENT;
    const htmlRes = await zaloFetch('https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F', {
        method: 'GET',
        headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
            Referer: 'https://chat.zalo.me/',
            'User-Agent': userAgent,
        },
        jar: {},
        timeoutMs: 12000,
    });

    if (!htmlRes.ok) {
        return { success: false, error: `Không thể kết nối máy chủ đăng nhập Zalo: HTTP ${htmlRes.status || htmlRes.error}` };
    }
    if (looksLikeCaptchaOrChallenge(htmlRes.text)) {
        return { success: false, error: 'Zalo yêu cầu xác minh CAPTCHA/bảo mật. Vui lòng dùng phương thức dán JSON thủ công.' };
    }

    const verMatch = /https:\/\/stc-zlogin\.zdn\.vn\/main-([\d.]+)\.js/.exec(htmlRes.text);
    const loginVersion = verMatch ? verMatch[1] : DEFAULT_LOGIN_VERSION;
    let jar = htmlRes.jar;

    const formHeaders = {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://id.zalo.me',
        Referer: 'https://id.zalo.me/account?continue=https%3A%2F%2Fzalo.me%2Fpc',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
        'User-Agent': userAgent,
    };

    const loginInfoRes = await zaloFetch('https://id.zalo.me/account/logininfo', {
        method: 'POST',
        headers: formHeaders,
        body: new URLSearchParams({ continue: 'https://zalo.me/pc', v: loginVersion }).toString(),
        jar,
        timeoutMs: 10000,
    });
    jar = loginInfoRes.jar;

    const verifyRes = await zaloFetch('https://id.zalo.me/account/verify-client', {
        method: 'POST',
        headers: formHeaders,
        body: new URLSearchParams({ type: 'device', continue: 'https://zalo.me/pc', v: loginVersion }).toString(),
        jar,
        timeoutMs: 10000,
    });
    jar = verifyRes.jar;

    const qrRes = await zaloFetch('https://id.zalo.me/account/authen/qr/generate', {
        method: 'POST',
        headers: formHeaders,
        body: new URLSearchParams({ continue: 'https://zalo.me/pc', v: loginVersion }).toString(),
        jar,
        timeoutMs: 15000,
    });
    if (!qrRes.ok) {
        return { success: false, error: `Không thể tạo mã QR Zalo: HTTP ${qrRes.status || qrRes.error}` };
    }
    if (looksLikeCaptchaOrChallenge(qrRes.text)) {
        return { success: false, error: 'Zalo yêu cầu xác minh CAPTCHA khi tạo mã QR. Vui lòng dán JSON thủ công.' };
    }

    let qrJson;
    try {
        qrJson = JSON.parse(qrRes.text);
    } catch {
        return { success: false, error: 'Phản hồi tạo mã QR Zalo không phải JSON hợp lệ.' };
    }

    const qrCode = qrJson?.data?.code;
    const qrImage = sanitizeQrDataUri(qrJson?.data?.image);
    if (!qrCode || !qrImage) {
        return { success: false, error: qrJson?.error_message || 'Không thể lấy dữ liệu mã QR từ Zalo.' };
    }

    const qrSessionId = crypto.randomBytes(16).toString('hex');
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAtSec = nowSec + SESSION_TTL_SECONDS;

    const state = {
        userId: uidStr,
        createdAt: nowSec,
        expiresAt: expiresAtSec,
        step: 'waiting_scan',
        loginVersion,
        qrCode,
        userAgent,
        cookies: qrRes.jar,
        displayName: '',
        avatar: '',
    };

    await ZaloQrState.create({
        sessionId: qrSessionId,
        userId: uidStr,
        encryptedState: encryptState(state),
        expiresAt: new Date(expiresAtSec * 1000),
    });

    return {
        success: true,
        qrSessionId,
        qrImage,
        expiresIn: SESSION_TTL_SECONDS,
    };
}

export async function pollQrSession(userId, qrSessionId) {
    if (!qrSessionId || !/^[a-f0-9]{32}$/.test(String(qrSessionId))) {
        return { success: false, status: 'invalid', message: 'Mã phiên QR không hợp lệ.' };
    }

    await connectDB();
    const uidStr = String(userId || 'system');
    const now = new Date();

    const docCheck = await ZaloQrState.findOne({ sessionId: qrSessionId }).lean();
    if (!docCheck) {
        return { success: false, status: 'expired', message: 'Phiên QR đã hết hạn hoặc không tồn tại. Vui lòng tạo mã mới.' };
    }
    if (docCheck.userId !== uidStr) {
        return { success: false, status: 'forbidden', message: 'Bạn không có quyền truy cập phiên QR này.' };
    }
    if (new Date(docCheck.expiresAt) <= now) {
        await ZaloQrState.deleteOne({ sessionId: qrSessionId });
        return { success: false, status: 'expired', message: 'Phiên QR đã hết hạn. Vui lòng tạo mã mới.' };
    }

    const locked = await ZaloQrState.findOneAndUpdate(
        {
            sessionId: qrSessionId,
            userId: uidStr,
            $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
        },
        { $set: { lockedUntil: new Date(Date.now() + LOCK_TTL_MS) } },
        { new: true }
    );

    if (!locked) {
        return { success: true, status: 'poll_busy', message: 'Đang chờ quét mã QR trên ứng dụng Zalo...' };
    }

    let shouldKeepLock = false;
    try {
        const state = decryptState(locked.encryptedState);
        if (!state) {
            await ZaloQrState.deleteOne({ sessionId: qrSessionId });
            return { success: false, status: 'expired', message: 'Phiên QR không thể giải mã hoặc đã hết hạn.' };
        }
        if (Math.floor(Date.now() / 1000) > state.expiresAt) {
            await ZaloQrState.deleteOne({ sessionId: qrSessionId });
            return { success: false, status: 'expired', message: 'Phiên QR đã hết hạn. Vui lòng tạo mã mới.' };
        }

        const headers = {
            Accept: '*/*',
            'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
            'Content-Type': 'application/x-www-form-urlencoded',
            Origin: 'https://id.zalo.me',
            Referer: 'https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F',
            'User-Agent': state.userAgent || DEFAULT_USER_AGENT,
        };

        if (state.step === 'waiting_scan') {
            const res = await zaloFetch('https://id.zalo.me/account/authen/qr/waiting-scan', {
                method: 'POST',
                headers,
                body: new URLSearchParams({
                    code: state.qrCode,
                    continue: 'https://chat.zalo.me/',
                    v: state.loginVersion,
                }).toString(),
                jar: state.cookies,
                timeoutMs: POLL_TIMEOUT_MS,
            });
            state.cookies = res.jar;

            if (res.timedOut) {
                await ZaloQrState.updateOne({ sessionId: qrSessionId }, { $set: { encryptedState: encryptState(state) } });
                return { success: true, status: 'waiting_scan', message: 'Đang chờ bạn mở Zalo trên điện thoại để quét mã QR...' };
            }
            if (!res.ok) {
                await ZaloQrState.deleteOne({ sessionId: qrSessionId });
                return { success: false, status: 'error', message: `Lỗi kiểm tra quét QR: HTTP ${res.status || res.error}` };
            }
            if (looksLikeCaptchaOrChallenge(res.text)) {
                await ZaloQrState.deleteOne({ sessionId: qrSessionId });
                return { success: false, status: 'captcha', message: 'Zalo yêu cầu xác minh CAPTCHA/bảo mật. Vui lòng dán JSON thủ công.' };
            }

            let json = {};
            try { json = JSON.parse(res.text); } catch {}
            const code = json?.error_code;

            if (code === 0 && json?.data) {
                state.step = 'waiting_confirm';
                state.displayName = String(json.data.display_name || '');
                state.avatar = sanitizeAvatarUrl(json.data.avatar || '');
                await ZaloQrState.updateOne({ sessionId: qrSessionId }, { $set: { encryptedState: encryptState(state) } });
                return {
                    success: true,
                    status: 'scanned',
                    displayName: state.displayName,
                    avatar: state.avatar,
                    message: `Đã quét bởi ${state.displayName || 'tài khoản Zalo'}! Vui lòng bấm "Đăng nhập" xác nhận trên điện thoại...`,
                };
            }
            if (code === -13 || code === -14) {
                await ZaloQrState.deleteOne({ sessionId: qrSessionId });
                return { success: false, status: 'expired', message: 'Mã QR đã hết hạn hoặc bị hủy.' };
            }
            await ZaloQrState.updateOne({ sessionId: qrSessionId }, { $set: { encryptedState: encryptState(state) } });
            return { success: true, status: 'waiting_scan', message: 'Đang chờ quét mã QR trên ứng dụng Zalo...' };
        }

        // step === 'waiting_confirm'
        const confirmRes = await zaloFetch('https://id.zalo.me/account/authen/qr/waiting-confirm', {
            method: 'POST',
            headers,
            body: new URLSearchParams({
                code: state.qrCode,
                gToken: '',
                gAction: 'CONFIRM_QR',
                continue: 'https://chat.zalo.me/',
                v: state.loginVersion,
            }).toString(),
            jar: state.cookies,
            timeoutMs: POLL_TIMEOUT_MS,
        });
        state.cookies = confirmRes.jar;

        if (confirmRes.timedOut) {
            await ZaloQrState.updateOne({ sessionId: qrSessionId }, { $set: { encryptedState: encryptState(state) } });
            return {
                success: true,
                status: 'waiting_confirm',
                displayName: state.displayName,
                avatar: state.avatar,
                message: `Đã quét${state.displayName ? ` (${state.displayName})` : ''}. Đang chờ bấm Xác nhận trên điện thoại...`,
            };
        }
        if (!confirmRes.ok) {
            await ZaloQrState.deleteOne({ sessionId: qrSessionId });
            return { success: false, status: 'error', message: `Lỗi chờ xác nhận QR: HTTP ${confirmRes.status || confirmRes.error}` };
        }
        if (looksLikeCaptchaOrChallenge(confirmRes.text)) {
            await ZaloQrState.deleteOne({ sessionId: qrSessionId });
            return { success: false, status: 'captcha', message: 'Zalo yêu cầu xác minh CAPTCHA/bảo mật. Vui lòng dán JSON thủ công.' };
        }

        let confirmJson = {};
        try { confirmJson = JSON.parse(confirmRes.text); } catch {}
        const cCode = confirmJson?.error_code;

        if (cCode === 8) {
            await ZaloQrState.updateOne({ sessionId: qrSessionId }, { $set: { encryptedState: encryptState(state) } });
            return {
                success: true,
                status: 'waiting_confirm',
                displayName: state.displayName,
                avatar: state.avatar,
                message: `Đã quét${state.displayName ? ` (${state.displayName})` : ''}. Đang chờ bấm Xác nhận trên điện thoại...`,
            };
        }
        if (cCode === -13) {
            await ZaloQrState.deleteOne({ sessionId: qrSessionId });
            return { success: false, status: 'declined', message: 'Bạn đã từ chối đăng nhập trên điện thoại.' };
        }
        if (cCode !== 0) {
            await ZaloQrState.deleteOne({ sessionId: qrSessionId });
            return { success: false, status: 'error', message: confirmJson?.error_message || 'Xác nhận đăng nhập QR thất bại.' };
        }

        // Confirmed! Delete temporary QR state right away
        await ZaloQrState.deleteOne({ sessionId: qrSessionId });
        shouldKeepLock = true;

        const checkRes = await followRedirectsCollectingCookies(
            'https://id.zalo.me/account/checksession?continue=https%3A%2F%2Fchat.zalo.me%2Findex.html',
            {
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
                Referer: 'https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F',
                'User-Agent': state.userAgent || DEFAULT_USER_AGENT,
            },
            state.cookies,
            10
        );
        if (!checkRes.ok) {
            return { success: false, status: 'error', message: checkRes.error || 'Không thể thiết lập phiên chat.zalo.me.' };
        }

        const cookiesJar = checkRes.jar;
        const { apiType, apiVersion } = await detectWebApiVersion(cookiesJar, state.userAgent || DEFAULT_USER_AGENT);
        const chatCookieHeader = buildCookieHeaderForHost(cookiesJar, 'chat.zalo.me');
        if (!chatCookieHeader.includes('zpw_sek=')) {
            return {
                success: false,
                status: 'error',
                message: 'Đăng nhập đã xác nhận nhưng chưa nhận được cookie phiên Zalo (zpw_sek). Vui lòng thử lại.',
            };
        }

        const imei = generateZaloUUID(state.userAgent || DEFAULT_USER_AGENT);
        const loginResult = await fetchEncryptedLoginSession(cookiesJar, state.userAgent || DEFAULT_USER_AGENT, imei, apiType, apiVersion);
        if (!loginResult.success) {
            return { success: false, status: 'error', message: loginResult.error || 'Không thể lấy thông tin phiên Zalo Web.' };
        }

        const cookieExpiresAt = extractSessionCookieExpiry(cookiesJar);
        const displayName = loginResult.displayName || state.displayName || 'Tài khoản Zalo Web';
        const savedAccount = await saveSingleZaloWebAccount({
            uid: loginResult.uid,
            displayName,
            phoneNumber: loginResult.phoneNumber,
            avatar: state.avatar,
            session: loginResult.session,
            cookieExpiresAt,
        });

        const estimate = buildSessionExpiryEstimate(savedAccount.sessionActivatedAt, savedAccount.cookieExpiresAt);
        return {
            success: true,
            status: 'completed',
            message: `Đăng nhập Zalo Web thành công — Tài khoản: ${savedAccount.name}`,
            account: {
                _id: String(savedAccount._id),
                name: savedAccount.name,
                uid: savedAccount.uid,
                phoneMasked: savedAccount.phoneMasked,
                avt: savedAccount.avt,
                sessionStatus: savedAccount.sessionStatus,
                sessionActivatedAt: savedAccount.sessionActivatedAt,
                cookieExpiresAt: savedAccount.cookieExpiresAt,
            },
            displayName: savedAccount.name,
            userId: savedAccount.uid,
            phoneNumber: savedAccount.phoneMasked,
            avatar: savedAccount.avt,
            estimate,
        };
    } catch (err) {
        await ZaloQrState.deleteOne({ sessionId: qrSessionId }).catch(() => {});
        return { success: false, status: 'error', message: err?.message || 'Lỗi không xác định khi xử lý QR Zalo.' };
    } finally {
        if (!shouldKeepLock) {
            await ZaloQrState.updateOne({ sessionId: qrSessionId }, { $set: { lockedUntil: null } }).catch(() => {});
        }
    }
}

export async function cancelQrSession(userId, qrSessionId) {
    if (!qrSessionId || !/^[a-f0-9]{32}$/.test(String(qrSessionId))) {
        return { success: true };
    }
    await connectDB();
    await ZaloQrState.deleteOne({ sessionId: qrSessionId, userId: String(userId || 'system') });
    return { success: true };
}

export async function activateManualSession(loginInfoRaw) {
    if (!loginInfoRaw) {
        return { success: false, error: 'Vui lòng dán chuỗi JSON đăng nhập Zalo (loginInfo).' };
    }
    let parsed;
    if (typeof loginInfoRaw === 'object') {
        parsed = loginInfoRaw;
    } else {
        try {
            parsed = JSON.parse(String(loginInfoRaw).trim());
        } catch {
            return { success: false, error: 'Chuỗi loginInfo không phải JSON hợp lệ.' };
        }
    }

    if (!parsed || typeof parsed !== 'object') {
        return { success: false, error: 'Dữ liệu loginInfo không hợp lệ.' };
    }

    const inner = parsed?.data?.data || parsed?.data || parsed;
    const zpwEnk = parsed.zpw_enk || inner?.zpw_enk || '';
    const cookies = typeof parsed.cookies === 'string'
        ? parsed.cookies
        : Array.isArray(parsed.cookies)
            ? parsed.cookies.map(c => (typeof c === 'string' ? c : `${c.name}=${c.value}`)).join('; ')
            : '';

    if (!zpwEnk || !cookies) {
        return { success: false, error: 'JSON loginInfo thiếu trường bắt buộc (zpw_enk hoặc cookies).' };
    }

    const session = {
        client_version: String(parsed.client_version || DEFAULT_API_VERSION),
        type: String(parsed.type || DEFAULT_API_TYPE),
        zcid: parsed.zcid || '',
        zcid_ext: parsed.zcid_ext || '',
        imei: parsed.imei || generateZaloUUID(DEFAULT_USER_AGENT),
        cookies,
        data: parsed.data || { error_code: 0, data: inner },
        zpw_enk: zpwEnk,
    };

    const uid = String(inner?.uid || parsed.uid || '');
    const displayName = String(inner?.display_name || inner?.name || parsed.displayName || 'Tài khoản Zalo Web');
    const phoneNumber = String(inner?.phone_number || parsed.phoneNumber || '');
    const avatar = sanitizeAvatarUrl(inner?.avatar || parsed.avatar || '');

    const savedAccount = await saveSingleZaloWebAccount({
        uid,
        displayName,
        phoneNumber,
        avatar,
        session,
        cookieExpiresAt: 0,
    });

    const estimate = buildSessionExpiryEstimate(savedAccount.sessionActivatedAt, savedAccount.cookieExpiresAt);
    return {
        success: true,
        message: `Đã lưu và kích hoạt phiên Zalo Web từ JSON — Tài khoản: ${savedAccount.name}`,
        account: {
            _id: String(savedAccount._id),
            name: savedAccount.name,
            uid: savedAccount.uid,
            phoneMasked: savedAccount.phoneMasked,
            avt: savedAccount.avt,
            sessionStatus: savedAccount.sessionStatus,
            sessionActivatedAt: savedAccount.sessionActivatedAt,
            cookieExpiresAt: savedAccount.cookieExpiresAt,
        },
        estimate,
    };
}

export async function logoutZaloWeb(accountId) {
    await connectDB();
    const query = accountId ? { _id: accountId } : { authType: 'zalo_web' };
    const updated = await ZaloAccount.findOneAndUpdate(
        query,
        {
            $set: {
                encryptedSession: '',
                sessionStatus: 'logged_out',
                is_active: false,
            },
        },
        { new: true }
    ).lean();
    return updated;
}
