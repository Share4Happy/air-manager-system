export function getSetCookieHeaders(headers) {
    if (!headers) return [];
    if (typeof headers.getSetCookie === 'function') {
        return headers.getSetCookie();
    }
    const raw = headers.get('set-cookie');
    if (!raw) return [];
    return raw.split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
}

export function updateCookieJarFromHeaders(jar, headers, requestUrl) {
    const next = { ...(jar || {}) };
    let defaultHost = '';
    try {
        defaultHost = new URL(requestUrl).hostname.toLowerCase();
    } catch {
        return next;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const setCookies = getSetCookieHeaders(headers);

    for (const line of setCookies) {
        const parts = String(line || '').split(';').map(s => s.trim()).filter(Boolean);
        if (parts.length === 0) continue;
        const eqIdx = parts[0].indexOf('=');
        if (eqIdx <= 0) continue;
        const name = parts[0].slice(0, eqIdx).trim();
        const value = parts[0].slice(eqIdx + 1).trim();
        if (!name) continue;

        let domain = defaultHost;
        let expiresAt = 0;
        let hasMaxAge = false;
        let expired = false;

        for (let i = 1; i < parts.length; i++) {
            const attr = parts[i];
            const aEq = attr.indexOf('=');
            const attrKey = (aEq >= 0 ? attr.slice(0, aEq) : attr).trim().toLowerCase();
            const attrVal = aEq >= 0 ? attr.slice(aEq + 1).trim() : '';

            if (attrKey === 'domain' && attrVal) {
                domain = attrVal.toLowerCase().replace(/^\.+/, '');
            } else if (attrKey === 'max-age' && attrVal !== '') {
                const ma = parseInt(attrVal, 10);
                if (!Number.isNaN(ma)) {
                    hasMaxAge = true;
                    if (ma <= 0) expired = true;
                    else expiresAt = nowSec + ma;
                }
            } else if (attrKey === 'expires' && attrVal && !hasMaxAge) {
                const ts = Date.parse(attrVal);
                if (!Number.isNaN(ts)) {
                    const sec = Math.floor(ts / 1000);
                    if (sec <= nowSec) expired = true;
                    else expiresAt = sec;
                }
            }
        }

        const key = `${domain}|${name}`;
        if (expired || value === 'deleted') {
            delete next[key];
        } else {
            next[key] = { domain, name, value, expiresAt };
        }
    }
    return next;
}

export function buildCookieHeaderForHost(jar, host) {
    const h = String(host || '').toLowerCase();
    const nowSec = Math.floor(Date.now() / 1000);
    const chosen = new Map();

    for (const cookie of Object.values(jar || {})) {
        if (!cookie?.name || !cookie?.domain) continue;
        if (cookie.expiresAt && cookie.expiresAt > 0 && cookie.expiresAt <= nowSec) continue;
        const d = cookie.domain.toLowerCase();
        if (h === d || h.endsWith(`.${d}`)) {
            chosen.set(cookie.name, cookie.value);
        }
    }
    return Array.from(chosen.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
}

export function extractSessionCookieExpiry(jar) {
    const nowSec = Math.floor(Date.now() / 1000);
    let minExp = 0;
    for (const cookie of Object.values(jar || {})) {
        if (!cookie?.name) continue;
        if (cookie.name !== 'zpw_sek' && cookie.name !== 'zpsid') continue;
        const exp = Number(cookie.expiresAt || 0);
        if (exp > nowSec && (minExp === 0 || exp < minExp)) {
            minExp = exp;
        }
    }
    return minExp;
}
