import { NextResponse } from 'next/server';
import { authorize } from '@/utils/authorize';
import { cancelQrSession } from '@/function/zalo-web/qr-service';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const qrSessionId = String(body?.qrSessionId || '').trim();
        const userId = auth.user?.id || auth.user?._id || 'system';
        await cancelQrSession(userId, qrSessionId);
        return NextResponse.json({ success: true, message: 'Đã hủy phiên đăng nhập QR.' });
    } catch {
        return NextResponse.json({ success: true, message: 'Đã hủy phiên đăng nhập QR.' });
    }
}
