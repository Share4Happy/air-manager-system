import { NextResponse } from 'next/server';
import connectDB from '@/config/connectDB';
import ZaloAccount from '@/models/zalo';
import { authorize } from '@/utils/authorize';
import { getZaloProfile } from '@/function/zalo-web/client';
import { buildSessionExpiryEstimate } from '@/function/zalo-web/qr-service';

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic', 'Sale']);
    if (!auth.authorized) return auth.response;

    try {
        await connectDB();
        const body = auth.body || await req.json().catch(() => ({}));
        const accountId = body?.accountId || null;
        const profile = await getZaloProfile(accountId);
        const doc = await ZaloAccount.findOne(accountId ? { _id: accountId } : { authType: 'zalo_web' })
            .sort({ sessionActivatedAt: -1, createdAt: 1 })
            .select('_id sessionActivatedAt cookieExpiresAt knownGroups sessionStatus name uid phoneMasked avt')
            .lean();
        const estimate = buildSessionExpiryEstimate(doc?.sessionActivatedAt, doc?.cookieExpiresAt);

        if (!profile.active) {
            return NextResponse.json({
                success: false,
                active: false,
                message: profile.message || 'Phiên Zalo Web chưa kích hoạt hoặc đã hết hạn.',
                estimate,
            });
        }

        return NextResponse.json({
            success: true,
            active: true,
            data: {
                ...profile,
                knownGroups: doc?.knownGroups || [],
                estimate,
            },
            message: profile.profileSupported
                ? 'Phiên Zalo Web đang hoạt động bình thường.'
                : `Phiên Zalo Web đang hoạt động (${profile.groupCount || 0} nhóm khả dụng).`,
        });
    } catch (err) {
        return NextResponse.json({
            success: false,
            active: false,
            message: err?.message || 'Phiên Zalo Web chưa được kích hoạt hoặc đã hết hạn.',
            estimate: buildSessionExpiryEstimate(null, null),
        });
    }
}
