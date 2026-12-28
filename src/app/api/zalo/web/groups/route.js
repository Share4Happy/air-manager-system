import { NextResponse } from 'next/server';
import { authorize } from '@/utils/authorize';
import { getZaloGroups } from '@/function/zalo-web/client';

export async function GET(req) {
    const auth = await authorize(req, ['Admin', 'Academic', 'Sale']);
    if (!auth.authorized) return auth.response;

    try {
        const { searchParams } = new URL(req.url);
        const accountId = searchParams.get('accountId') || null;
        const groups = await getZaloGroups(accountId);
        return NextResponse.json({ success: true, data: groups });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Không thể tải danh sách nhóm Zalo.' }, { status: 500 });
    }
}
