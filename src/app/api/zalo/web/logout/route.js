import { NextResponse } from 'next/server';
import { authorize } from '@/utils/authorize';
import { logoutZaloWeb } from '@/function/zalo-web/qr-service';
import { reloadZalo } from '@/data/actions/reload';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        await logoutZaloWeb(body?.accountId || null);
        try { reloadZalo(); } catch {}
        return NextResponse.json({ success: true, message: 'Đã đăng xuất phiên Zalo Web.' });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi đăng xuất Zalo Web.' }, { status: 500 });
    }
}
