import { NextResponse } from 'next/server';
import { authorize } from '@/utils/authorize';
import { activateManualSession } from '@/function/zalo-web/qr-service';
import { getZaloGroups } from '@/function/zalo-web/client';
import { reloadZalo } from '@/data/actions/reload';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const result = await activateManualSession(body?.loginInfo);
        if (!result.success) {
            return NextResponse.json({ success: false, message: result.error || 'Kích hoạt thất bại.' }, { status: 400 });
        }

        let groups = [];
        try {
            groups = await getZaloGroups(result.account?._id || null);
        } catch (err) {
            console.warn('[ZaloManual] auto-fetch groups warning:', err?.message);
        }
        try { reloadZalo(); } catch {}

        return NextResponse.json({
            success: true,
            message: result.message,
            data: {
                account: result.account,
                estimate: result.estimate,
                groups,
            },
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi kích hoạt phiên Zalo.' }, { status: 500 });
    }
}
