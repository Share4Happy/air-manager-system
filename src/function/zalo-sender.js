import connectDB from '@/config/connectDB';
import ZaloAccount from '@/models/zalo';
import {
    sendMessageToUser,
    sendMessageToGroup,
    sendPhotoToUser,
    sendPhotoToGroup,
    sendFriendRequest,
} from '@/function/zalo-web/client';

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MIME_TO_EXT = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
};

export function parseImageDataUrl(dataUrl, fileName = '') {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (!match) {
        throw new Error('Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPG, PNG, WEBP, GIF).');
    }
    let mimeType = match[1].toLowerCase();
    if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
    if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
        throw new Error('Định dạng ảnh không được hỗ trợ.');
    }
    const base64Clean = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length === 0) throw new Error('Dữ liệu ảnh trống.');
    if (buffer.length > 5 * 1024 * 1024) {
        throw new Error('Ảnh vượt quá giới hạn tối đa 5 MB.');
    }
    const safeName = fileName ? String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_') : `image.${MIME_TO_EXT[mimeType] || 'jpg'}`;
    return { buffer, mimeType, fileName: safeName };
}

export async function getActiveZaloAccount() {
    await connectDB();
    let account = await ZaloAccount.findOne({ authType: 'zalo_web', is_active: true, sessionStatus: 'active' })
        .sort({ sessionActivatedAt: -1, createdAt: 1 })
        .lean();
    if (!account) {
        account = await ZaloAccount.findOne({ is_active: true })
            .sort({ sessionActivatedAt: -1, createdAt: 1 })
            .lean();
    }
    if (!account) {
        throw new Error('Chưa có tài khoản Zalo Web hoạt động (Chăm sóc khách hàng → Cấu hình Zalo).');
    }
    if (account.sessionStatus === 'logged_out' || account.sessionStatus === 'expired') {
        throw new Error(`Tài khoản Zalo "${account.name || ''}" chưa đăng nhập hoặc đã hết hạn. Vui lòng quét mã QR để kết nối lại.`);
    }
    return account;
}

export async function sendByPhone(accountIdOrNull, { phone, uid, text, image = null, imageDataUrl = '', imageName = '', waitIfLimited = true }) {
    try {
        const parsedImage = image || (imageDataUrl ? parseImageDataUrl(imageDataUrl, imageName) : null);
        const res = parsedImage
            ? await sendPhotoToUser(accountIdOrNull, {
                phone,
                uid,
                imageBuffer: parsedImage.buffer,
                fileName: parsedImage.fileName,
                mimeType: parsedImage.mimeType,
                caption: text,
                waitIfLimited,
            })
            : await sendMessageToUser(accountIdOrNull, { phone, uid, text, waitIfLimited });
        return {
            async: false,
            data: {
                success: res.ok,
                message: res.errorMessage,
                results: [
                    {
                        status: res.ok ? 'success' : 'failed',
                        uid: res.uid || null,
                        name: res.name || '',
                        msgId: res.msgId || '',
                        error_code: res.ok ? 0 : (res.raw?.error_code ?? -1),
                        error_message: res.errorMessage || '',
                    },
                ],
            },
        };
    } catch (err) {
        return {
            async: false,
            data: {
                success: false,
                message: err?.message || 'Lỗi gửi tin nhắn Zalo Web.',
                results: [
                    {
                        status: 'failed',
                        uid: null,
                        error_code: err?.errorCode ?? -1,
                        error_message: err?.message || 'Lỗi gửi tin nhắn Zalo Web.',
                    },
                ],
            },
        };
    }
}

export async function sendToGroup(accountIdOrNull, { groupId, text, image = null, imageDataUrl = '', imageName = '', waitIfLimited = true }) {
    try {
        const parsedImage = image || (imageDataUrl ? parseImageDataUrl(imageDataUrl, imageName) : null);
        const res = parsedImage
            ? await sendPhotoToGroup(accountIdOrNull, {
                groupId,
                imageBuffer: parsedImage.buffer,
                fileName: parsedImage.fileName,
                mimeType: parsedImage.mimeType,
                caption: text,
                waitIfLimited,
            })
            : await sendMessageToGroup(accountIdOrNull, { groupId, text, waitIfLimited });
        return {
            async: false,
            data: {
                success: res.ok,
                message: res.errorMessage,
                results: [
                    {
                        status: res.ok ? 'success' : 'failed',
                        groupId: res.groupId,
                        msgId: res.msgId || '',
                        error_code: res.ok ? 0 : (res.raw?.error_code ?? -1),
                        error_message: res.errorMessage || '',
                    },
                ],
            },
        };
    } catch (err) {
        return {
            async: false,
            data: {
                success: false,
                message: err?.message || 'Lỗi gửi tin nhắn nhóm Zalo Web.',
                results: [
                    {
                        status: 'failed',
                        groupId,
                        error_code: err?.errorCode ?? -1,
                        error_message: err?.message || 'Lỗi gửi tin nhắn nhóm Zalo Web.',
                    },
                ],
            },
        };
    }
}

export async function sendFriendByPhone(accountIdOrNull, { phone, uid, message, waitIfLimited = true }) {
    try {
        const res = await sendFriendRequest(accountIdOrNull, { phone, uid, message, waitIfLimited });
        return {
            async: false,
            data: {
                success: res.ok,
                message: res.errorMessage,
                results: [
                    {
                        status: res.ok ? 'success' : 'failed',
                        uid: res.uid || null,
                        name: res.name || '',
                        error_message: res.errorMessage || '',
                    },
                ],
            },
        };
    } catch (err) {
        return {
            async: false,
            data: {
                success: false,
                message: err?.message || 'Lỗi gửi lời mời kết bạn Zalo Web.',
                results: [
                    {
                        status: 'failed',
                        uid: null,
                        error_message: err?.message || 'Lỗi gửi lời mời kết bạn Zalo Web.',
                    },
                ],
            },
        };
    }
}

export function extractSendUid(resp) {
    if (!resp?.data) return null;
    const r = Array.isArray(resp.data.results) ? resp.data.results[0] : (resp.data.result || resp.data);
    return r?.uid || null;
}

export function sendResponseOk(resp) {
    if (!resp) return false;
    if (Array.isArray(resp.data?.results)) {
        const r = resp.data.results[0] || {};
        return r.status === 'success';
    }
    return resp.data?.success !== false;
}

export function sendResponseError(resp) {
    if (Array.isArray(resp?.data?.results)) {
        const r = resp.data.results[0] || {};
        return r.error_message || r.message || '';
    }
    return resp?.data?.error_message || resp?.data?.message || '';
}

export function sendResponseErrorCode(resp) {
    if (Array.isArray(resp?.data?.results)) {
        const r = resp.data.results[0] || {};
        if (typeof r.error_code === 'number') return r.error_code;
    }
    return typeof resp?.data?.error_code === 'number' ? resp.data.error_code : -1;
}
