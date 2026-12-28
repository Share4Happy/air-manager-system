import { NextResponse } from 'next/server';
import connectDB from '@/config/connectDB';
import ZaloAccount from '@/models/zalo';
import { authorize } from '@/utils/authorize';
import { buildSessionExpiryEstimate } from '@/function/zalo-web/qr-service';
import { maskPhone } from '@/function/zalo-web/crypto';

export async function GET(req) {
    const auth = await authorize(req, ['Admin', 'Academic', 'Sale']);
    if (!auth.authorized) return auth.response;

    try {
        await connectDB();
        const rawAccounts = await ZaloAccount.find({})
            .sort({ sessionStatus: 1, sessionActivatedAt: -1, createdAt: 1 })
            .select('_id name uid phone phoneMasked avt authType sessionStatus sessionActivatedAt cookieExpiresAt knownGroups rateLimitPerMinute minDelayMs is_active')
            .lean();

        if (!rawAccounts || rawAccounts.length === 0) {
            return NextResponse.json({
                success: true,
                accounts: [],
                data: null,
                estimate: buildSessionExpiryEstimate(null, null),
            });
        }

        const accounts = rawAccounts.map(account => ({
            _id: String(account._id),
            name: account.name || '',
            uid: account.uid || '',
            phoneMasked: account.phoneMasked || (account.phone ? maskPhone(account.phone) : ''),
            avt: account.avt || '',
            authType: account.authType || 'zalo_web',
            sessionStatus: account.sessionStatus || 'logged_out',
            sessionActivatedAt: account.sessionActivatedAt,
            cookieExpiresAt: account.cookieExpiresAt,
            knownGroups: Array.isArray(account.knownGroups) ? account.knownGroups : [],
            rateLimitPerMinute: account.rateLimitPerMinute || 10,
            minDelayMs: account.minDelayMs || 2000,
            is_active: Boolean(account.is_active),
            estimate: buildSessionExpiryEstimate(account.sessionActivatedAt, account.cookieExpiresAt),
        }));

        const primary = accounts.find(a => a.sessionStatus === 'active') || accounts[0];
        return NextResponse.json({
            success: true,
            accounts,
            data: primary,
            estimate: primary.estimate,
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi tải trạng thái Zalo Web.' }, { status: 500 });
    }
}
