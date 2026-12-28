import { NextResponse } from 'next/server';
import connectDB from '@/config/connectDB';
import Logs from '@/models/log';
import ZaloAccount from '@/models/zalo';
import { authorize } from '@/utils/authorize';
import { getActiveZaloAccount, sendByPhone, sendToGroup, sendResponseOk, sendResponseError } from '@/function/zalo-sender';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const targetType = body?.targetType === 'group' ? 'group' : 'phone';
        const phone = String(body?.phone || '').trim();
        const groupId = String(body?.groupId || '').trim();
        const groupName = String(body?.groupName || '').trim();
        const text = String(body?.text || '').trim();
        const imageDataUrl = String(body?.imageDataUrl || '').trim();
        const imageName = String(body?.imageName || '').trim();
        const accountId = body?.accountId ? String(body.accountId).trim() : '';

        if (!text && !imageDataUrl) {
            return NextResponse.json({ success: false, message: 'Vui lòng nhập nội dung tin nhắn hoặc chọn ảnh.' }, { status: 400 });
        }
        if (targetType === 'group' && !groupId) {
            return NextResponse.json({ success: false, message: 'Vui lòng chọn nhóm Zalo nhận tin.' }, { status: 400 });
        }
        if (targetType === 'phone' && !phone) {
            return NextResponse.json({ success: false, message: 'Vui lòng nhập số điện thoại nhận tin.' }, { status: 400 });
        }

        await connectDB();
        const account = accountId
            ? await ZaloAccount.findById(accountId).lean()
            : await getActiveZaloAccount();
        if (!account) {
            return NextResponse.json({ success: false, message: 'Không tìm thấy tài khoản Zalo đã chọn.' }, { status: 404 });
        }
        if (account.sessionStatus !== 'active') {
            return NextResponse.json({ success: false, message: `Tài khoản Zalo "${account.name || ''}" chưa đăng nhập hoặc đã hết hạn.` }, { status: 400 });
        }

        const resp = targetType === 'group'
            ? await sendToGroup(account._id, { groupId, text, imageDataUrl, imageName, waitIfLimited: false })
            : await sendByPhone(account._id, { phone, text, imageDataUrl, imageName, waitIfLimited: false });

        const ok = sendResponseOk(resp);
        const errMsg = sendResponseError(resp);

        await Logs.create({
            status: {
                status: ok,
                message: ok ? (imageDataUrl ? 'Gửi thử ảnh Zalo thành công' : 'Gửi thử tin nhắn Zalo thành công') : (errMsg || 'Gửi thử thất bại'),
                data: {
                    error_code: ok ? 0 : -1,
                    error_message: ok ? '' : errMsg,
                    message: text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : ''),
                    hasImage: Boolean(imageDataUrl),
                    targetType,
                    recipients: [targetType === 'group' ? groupId : phone],
                    recipientNames: [targetType === 'group' ? (groupName || `Nhóm ${groupId}`) : phone],
                },
            },
            type: 'sendMessage',
            createBy: auth.user.id || auth.user._id,
            zalo: account._id,
            schedule: null,
        });

        if (!ok) {
            return NextResponse.json({ success: false, message: errMsg || 'Gửi thử thất bại.' }, { status: 400 });
        }

        return NextResponse.json({
            success: true,
            message: targetType === 'group'
                ? `Đã gửi thử thành công tới nhóm "${groupName || groupId}".`
                : `Đã gửi thử thành công tới ${phone}.`,
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi gửi tin nhắn thử nghiệm.' }, { status: 500 });
    }
}
