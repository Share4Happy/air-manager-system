import { NextResponse } from 'next/server';
import { authorize } from '@/utils/authorize';
import { pollQrSession } from '@/function/zalo-web/qr-service';
import { getZaloGroups } from '@/function/zalo-web/client';
import { reloadZalo } from '@/data/actions/reload';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const qrSessionId = String(body?.qrSessionId || '').trim();
        const userId = auth.user?.id || auth.user?._id || 'system';

        const result = await pollQrSession(userId, qrSessionId);
        if (!result.success) {
            return NextResponse.json({
                success: false,
                status: result.status,
                message: result.message || 'Đăng nhập QR thất bại.',
            });
        }

        let groups = [];
        if (result.status === 'completed') {
            try {
                groups = await getZaloGroups(result.account?._id || null);
            } catch (err) {
                console.warn('[ZaloQR] auto-fetch groups warning:', err?.message);
            }
            try { reloadZalo(); } catch {}
        }

        return NextResponse.json({
            success: true,
            data: {
                ...result,
                groups,
            },
        });
    } catch (err) {
        return NextResponse.json({ success: false, status: 'error', message: err?.message || 'Lỗi poll QR Zalo.' }, { status: 500 });
    }
}
