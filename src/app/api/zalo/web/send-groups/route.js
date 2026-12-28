import { NextResponse } from 'next/server';
import connectDB from '@/config/connectDB';
import Logs from '@/models/log';
import ZaloAccount from '@/models/zalo';
import { authorize } from '@/utils/authorize';
import { getActiveZaloAccount, sendToGroup, sendResponseOk, sendResponseError } from '@/function/zalo-sender';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const accountId = body?.accountId ? String(body.accountId).trim() : '';
        const groups = Array.isArray(body?.groups)
            ? body.groups
                .filter(g => g && g.groupId)
                .map(g => ({
                    groupId: String(g.groupId).trim(),
                    name: String(g.name || `Nhóm ${g.groupId}`).trim(),
                }))
            : [];
        const text = String(body?.text || '').trim();
        const imageDataUrl = String(body?.imageDataUrl || '').trim();
        const imageName = String(body?.imageName || '').trim();

        if (groups.length === 0) {
            return NextResponse.json({ success: false, message: 'Vui lòng chọn ít nhất 1 nhóm Zalo.' }, { status: 400 });
        }
        if (!text && !imageDataUrl) {
            return NextResponse.json({ success: false, message: 'Vui lòng nhập nội dung tin nhắn hoặc đính kèm ảnh.' }, { status: 400 });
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

        let successCount = 0;
        let failedCount = 0;
        const errors = [];
        const results = [];

        for (const g of groups) {
            let ok = false;
            let errMsg = '';
            try {
                const resp = await sendToGroup(account._id, {
                    groupId: g.groupId,
                    text,
                    imageDataUrl,
                    imageName,
                    waitIfLimited: true,
                });
                ok = sendResponseOk(resp);
                errMsg = sendResponseError(resp);
            } catch (err) {
                ok = false;
                errMsg = err?.message || 'Lỗi gửi tin nhắn nhóm.';
            }

            if (ok) successCount++;
            else {
                failedCount++;
                if (errMsg) errors.push(`${g.name}: ${errMsg}`);
            }
            results.push({ groupId: g.groupId, name: g.name, ok, error: errMsg });

            try {
                await Logs.create({
                    status: {
                        status: ok,
                        message: ok
                            ? (imageDataUrl ? 'Gửi ảnh vào nhóm Zalo thành công' : 'Gửi tin nhắn nhóm Zalo thành công')
                            : (errMsg || 'Gửi tin nhắn nhóm Zalo thất bại'),
                        data: {
                            error_code: ok ? 0 : -1,
                            error_message: ok ? '' : errMsg,
                            message: text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : ''),
                            hasImage: Boolean(imageDataUrl),
                            targetType: 'group',
                            recipients: [g.groupId],
                            recipientNames: [g.name],
                        },
                    },
                    type: 'sendMessage',
                    createBy: auth.user.id || auth.user._id,
                    zalo: account._id,
                    schedule: null,
                });
            } catch (logErr) {
                console.error('[send-groups] log error:', logErr.message);
            }
        }

        return NextResponse.json({
            success: successCount > 0,
            message: failedCount === 0
                ? `Đã gửi thành công vào ${successCount}/${groups.length} nhóm Zalo.`
                : `Đã gửi ${successCount}/${groups.length} nhóm (${failedCount} lỗi). ${errors.slice(0, 2).join('; ')}`,
            data: { successCount, failedCount, results },
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi gửi tin nhắn nhóm.' }, { status: 500 });
    }
}
