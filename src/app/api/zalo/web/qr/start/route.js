import { NextResponse } from 'next/server';
import { authorize } from '@/utils/authorize';
import { startQrSession } from '@/function/zalo-web/qr-service';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const userId = auth.user?.id || auth.user?._id || 'system';
        const result = await startQrSession(userId);
        if (!result.success) {
            return NextResponse.json({ success: false, message: result.error || 'Không thể tạo mã QR Zalo.' }, { status: 400 });
        }
        return NextResponse.json({
            success: true,
            data: {
                qrSessionId: result.qrSessionId,
                qrImage: result.qrImage,
                expiresIn: result.expiresIn,
            },
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi tạo mã QR Zalo.' }, { status: 500 });
    }
}
