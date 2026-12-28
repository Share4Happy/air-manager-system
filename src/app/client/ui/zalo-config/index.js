'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Noti from '@/components/(features)/(noti)/noti';
import { defaultAvatarUrl } from '@/function';
import QrLoginModal from './ui/QrLoginModal';
import GroupsPanel from './ui/GroupsPanel';
import SendHistoryPanel from './ui/SendHistoryPanel';
import TestSendModal from './ui/TestSendModal';

function ZaloAvatar({ src, alt, size = 52, className = '' }) {
    const [imgSrc, setImgSrc] = useState(src || defaultAvatarUrl());
    useEffect(() => { setImgSrc(src || defaultAvatarUrl()); }, [src]);
    return (
        <img
            src={imgSrc}
            alt={alt || 'Zalo Web'}
            width={size}
            height={size}
            onError={() => setImgSrc(defaultAvatarUrl())}
            className={className}
        />
    );
}

export default function ZaloConfig({ zaloData = [] }) {
    const router = useRouter();
    const [subTab, setSubTab] = useState('account'); // 'account' | 'groups' | 'history'
    const [accounts, setAccounts] = useState(() => Array.isArray(zaloData) ? zaloData : []);
    const [selectedAccountId, setSelectedAccountId] = useState(() => {
        const first = zaloData.find(z => z.sessionStatus === 'active') || zaloData[0];
        return first?._id || '';
    });
    const [checking, setChecking] = useState(false);
    const [refreshingGroups, setRefreshingGroups] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const [showQrModal, setShowQrModal] = useState(false);
    const [showTestModal, setShowTestModal] = useState(false);
    const [testInitialGroup, setTestInitialGroup] = useState(null);
    const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
    const [notification, setNotification] = useState({ open: false, status: true, mes: '' });

    const account = accounts.find(a => String(a._id) === String(selectedAccountId)) || accounts[0] || null;
    const estimate = account?.estimate || null;
    const groups = Array.isArray(account?.knownGroups) ? account.knownGroups : [];

    const showNoti = useCallback((status, mes) => {
        setNotification({ open: true, status, mes });
    }, []);

    const fetchStatus = useCallback(async (preferId = null) => {
        try {
            const res = await fetch('/api/zalo/web/status', { cache: 'no-store' });
            const json = await res.json();
            if (json.success) {
                const list = Array.isArray(json.accounts) ? json.accounts : (json.data ? [json.data] : []);
                setAccounts(list);
                if (preferId && list.some(a => String(a._id) === String(preferId))) {
                    setSelectedAccountId(String(preferId));
                } else if (list.length > 0) {
                    setSelectedAccountId(prev =>
                        (prev && list.some(a => String(a._id) === String(prev)))
                            ? prev
                            : String((list.find(a => a.sessionStatus === 'active') || list[0])._id)
                    );
                } else {
                    setSelectedAccountId('');
                }
            }
        } catch {
            // ignore
        }
    }, []);

    useEffect(() => {
        fetchStatus();
    }, [fetchStatus]);

    const handleCheckSession = async () => {
        if (!account?._id) return;
        setChecking(true);
        try {
            const res = await fetch('/api/zalo/web/check-session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: account._id }),
            });
            const json = await res.json();
            if (json.active) {
                showNoti(true, json.message || 'Phiên Zalo Web đang hoạt động bình thường.');
            } else {
                showNoti(false, json.message || 'Phiên Zalo Web chưa kích hoạt hoặc đã hết hạn.');
            }
            await fetchStatus(account._id);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi kiểm tra phiên Zalo Web.');
        } finally {
            setChecking(false);
        }
    };

    const handleRefreshGroups = async () => {
        if (!account?._id) return;
        setRefreshingGroups(true);
        try {
            const res = await fetch(`/api/zalo/web/groups?accountId=${account._id}`);
            const json = await res.json();
            if (json.success && Array.isArray(json.data)) {
                setAccounts(prev => prev.map(a =>
                    String(a._id) === String(account._id) ? { ...a, knownGroups: json.data } : a
                ));
                showNoti(true, `Đã quét được ${json.data.length} nhóm Zalo.`);
            } else {
                showNoti(false, json.message || 'Không thể quét danh sách nhóm Zalo.');
            }
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi kết nối khi quét nhóm.');
        } finally {
            setRefreshingGroups(false);
        }
    };

    const handleLogout = async () => {
        if (!account?._id) return;
        if (!confirm(`Bạn có chắc muốn đăng xuất phiên Zalo Web "${account.name}"?`)) return;
        setLoggingOut(true);
        try {
            const res = await fetch('/api/zalo/web/logout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: account._id }),
            });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || 'Đã đăng xuất.');
            if (json.success) {
                await fetchStatus(account._id);
                router.refresh();
            }
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi khi đăng xuất.');
        } finally {
            setLoggingOut(false);
        }
    };

    const isActive = account?.sessionStatus === 'active';
    const daysElapsed = Number(estimate?.daysElapsed || 0);
    const sessionProgressPct = Math.min(100, Math.round((daysElapsed / 30) * 100));
    const progressColor = daysElapsed >= 25 ? 'bg-rose-500' : (daysElapsed >= 14 ? 'bg-amber-500' : 'bg-emerald-500');

    const handleCopyUid = () => {
        if (!account?.uid) return;
        navigator.clipboard?.writeText(account.uid).then(() => {
            showNoti(true, 'Đã sao chép UID Zalo.');
        }).catch(() => {});
    };

    return (
        <div className="flex flex-col gap-3 flex-1">
            {/* Sub-navigation */}
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex gap-1 bg-[var(--bg-primary)] rounded-lg border border-[var(--border-color)] p-1 overflow-x-auto shadow-xs">
                    <button
                        type="button"
                        onClick={() => setSubTab('account')}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border-none whitespace-nowrap transition-all ${subTab === 'account' ? 'bg-[var(--main_d)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] bg-transparent'}`}
                    >
                        Tài khoản &amp; Đăng nhập QR
                    </button>
                    <button
                        type="button"
                        onClick={() => setSubTab('groups')}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border-none whitespace-nowrap transition-all ${subTab === 'groups' ? 'bg-[var(--main_d)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] bg-transparent'}`}
                    >
                        Nhóm Zalo ({groups.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setSubTab('history')}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border-none whitespace-nowrap transition-all ${subTab === 'history' ? 'bg-[var(--main_d)] text-white shadow-xs' : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] bg-transparent'}`}
                    >
                        Lịch sử gửi tin
                    </button>
                </div>

                <button
                    type="button"
                    onClick={() => setShowQrModal(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-semibold border-none cursor-pointer transition-colors shadow-xs whitespace-nowrap"
                >
                    + Thêm tài khoản QR
                </button>
            </div>

            {/* Multi-account switcher */}
            {accounts.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                    {accounts.map(acc => {
                        const isSelected = String(acc._id) === String(account?._id);
                        const accActive = acc.sessionStatus === 'active';
                        return (
                            <button
                                key={acc._id}
                                type="button"
                                onClick={() => setSelectedAccountId(String(acc._id))}
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-left cursor-pointer shrink-0 transition-all ${isSelected ? 'bg-blue-50 border-[var(--main_d)] shadow-xs' : 'bg-white border-gray-200 hover:bg-gray-50'}`}
                            >
                                <ZaloAvatar
                                    src={acc.avt}
                                    alt={acc.name}
                                    size={26}
                                    className="w-6.5 h-6.5 rounded-full object-cover border border-gray-200 shrink-0"
                                />
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-gray-800 max-w-[140px] truncate flex items-center gap-1.5">
                                        <span>{acc.name || 'Zalo Web'}</span>
                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accActive ? 'bg-emerald-500' : (acc.sessionStatus === 'expired' ? 'bg-rose-500' : 'bg-gray-400')}`} />
                                    </p>
                                    <p className="text-[10px] text-gray-500 font-mono leading-none mt-0.5">
                                        {acc.phoneMasked || (accActive ? 'Đang hoạt động' : 'Chưa đăng nhập')}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}

            {subTab === 'account' && (
                <div className="flex flex-col gap-3">
                    {/* Compact safety notice */}
                    <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-amber-50/90 border border-amber-200/80 text-xs text-amber-900">
                        <svg viewBox="0 0 24 24" className="w-4 h-4 text-amber-600 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                        </svg>
                        <span>
                            Khuyến nghị dùng <strong>tài khoản Zalo phụ</strong> để gửi thông báo. Hệ thống tự giới hạn tốc độ gửi <strong>{account?.rateLimitPerMinute || 10} tin/phút</strong> (nghỉ tối thiểu {Math.max(1, Math.round((account?.minDelayMs || 2000) / 1000))} giây/tin).
                        </span>
                    </div>

                    {/* Main 2-column dashboard */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
                        {/* Left: Account Profile + KPIs + Session Health */}
                        <div className="lg:col-span-8 bg-white border border-[var(--border-color)] rounded-xl p-5 flex flex-col justify-between gap-5 shadow-2xs">
                            {/* Profile header */}
                            <div className="flex items-center gap-4 min-w-0">
                                <div className="relative shrink-0">
                                    <ZaloAvatar
                                        src={account?.avt}
                                        alt={account?.name || 'Zalo Web'}
                                        size={60}
                                        className="w-15 h-15 rounded-full object-cover border-2 border-gray-100 shadow-xs bg-gray-50"
                                    />
                                    <span
                                        className={`absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${isActive ? 'bg-emerald-500' : (account?.sessionStatus === 'expired' ? 'bg-rose-500' : 'bg-gray-400')}`}
                                        title={isActive ? 'Đang hoạt động' : 'Ngưng hoạt động'}
                                    />
                                </div>

                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h5 className="text-base font-bold text-gray-900 truncate">
                                            {account?.name || 'Chưa kết nối tài khoản Zalo Web'}
                                        </h5>
                                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : (account?.sessionStatus === 'expired' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-gray-100 text-gray-600 border-gray-200')}`}>
                                            <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : (account?.sessionStatus === 'expired' ? 'bg-rose-500' : 'bg-gray-400')}`} />
                                            {isActive ? 'Đang hoạt động' : (account?.sessionStatus === 'expired' ? 'Phiên hết hạn' : 'Chưa đăng nhập')}
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-3 flex-wrap mt-1.5 text-xs text-gray-500">
                                        {account?.uid ? (
                                            <button
                                                type="button"
                                                onClick={handleCopyUid}
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 font-mono text-[11px] border-none cursor-pointer transition-colors"
                                                title="Nhấn để sao chép UID"
                                            >
                                                <span>UID: {account.uid}</span>
                                                <svg viewBox="0 0 24 24" className="w-3 h-3 text-gray-500" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                                </svg>
                                            </button>
                                        ) : (
                                            <span className="text-gray-400 italic">Chưa có UID</span>
                                        )}
                                        {account?.phoneMasked && (
                                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-gray-600">
                                                SĐT: <strong className="text-gray-800">{account.phoneMasked}</strong>
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* KPI strip */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setSubTab('groups')}
                                    className="text-left p-3 rounded-lg bg-slate-50 hover:bg-blue-50/70 border border-slate-200/80 hover:border-blue-200 transition-colors cursor-pointer"
                                >
                                    <p className="text-[11px] font-medium text-gray-500">Nhóm Zalo đã quét</p>
                                    <p className="text-lg font-bold text-gray-900 mt-0.5 leading-tight">{groups.length}</p>
                                    <p className="text-[11px] text-[var(--main_d)] font-medium mt-0.5">Xem danh sách →</p>
                                </button>

                                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                                    <p className="text-[11px] font-medium text-gray-500">Mốc kích hoạt</p>
                                    <p className="text-sm font-bold text-gray-900 mt-1 leading-tight truncate">
                                        {estimate?.activatedText ? estimate.activatedText.split(' (')[0] : 'Chưa ghi nhận'}
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-0.5">
                                        {isActive ? (daysElapsed === 0 ? 'Kích hoạt hôm nay' : `Đã chạy ${daysElapsed} ngày`) : 'Chưa có phiên'}
                                    </p>
                                </div>

                                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                                    <p className="text-[11px] font-medium text-gray-500">Tốc độ gửi an toàn</p>
                                    <p className="text-lg font-bold text-gray-900 mt-0.5 leading-tight">
                                        {account?.rateLimitPerMinute || 10} <span className="text-xs font-medium text-gray-500">tin/phút</span>
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-0.5">
                                        Nghỉ ≥ {Math.max(1, Math.round((account?.minDelayMs || 2000) / 1000))} giây giữa 2 tin
                                    </p>
                                </div>
                            </div>

                            {/* Session health bar */}
                            <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 flex flex-col gap-2">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="text-xs font-semibold text-gray-700">Ước tính độ ổn định phiên</span>
                                    <span className="text-[11px] font-medium text-gray-500">
                                        {isActive ? `${daysElapsed} / 30 ngày` : 'Chưa kích hoạt'}
                                    </span>
                                </div>

                                <div className="w-full h-2 rounded-full bg-gray-200 overflow-hidden">
                                    <div
                                        className={`h-full rounded-full transition-all duration-300 ${isActive ? progressColor : 'bg-gray-300'}`}
                                        style={{ width: `${isActive ? Math.max(4, sessionProgressPct) : 0}%` }}
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-gray-600 pt-0.5">
                                    <span>
                                        Duy trì ổn định: <strong className="text-gray-800">{estimate?.estimatedRangeText || '14 – 30 ngày'}</strong>
                                    </span>
                                    {estimate?.cookieExpiryText && (
                                        <span className="px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-700">
                                            Cookie tối đa: <strong>{estimate.cookieExpiryText.split(' (')[0]}</strong>
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Right: Quick Actions */}
                        <div className="lg:col-span-4 bg-white border border-[var(--border-color)] rounded-xl p-5 flex flex-col justify-between gap-3 shadow-2xs">
                            <div className="flex flex-col gap-2.5">
                                <div className="pb-2 border-b border-gray-100">
                                    <h6 className="text-sm font-semibold text-gray-900">Thao tác nhanh</h6>
                                    <p className="text-[11px] text-gray-500 mt-0.5">Quản lý phiên đăng nhập và kiểm tra gửi tin.</p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setShowQrModal(true)}
                                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-semibold border-none cursor-pointer transition-colors shadow-xs"
                                >
                                    <span className="flex items-center gap-2">
                                        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                                            <rect x="3" y="3" width="7" height="7" rx="1" />
                                            <rect x="14" y="3" width="7" height="7" rx="1" />
                                            <rect x="3" y="14" width="7" height="7" rx="1" />
                                            <path d="M14 14h3v3h-3zm4 4h3v3h-3zm0-4h3v1m-4 3v3" />
                                        </svg>
                                        {isActive ? 'Đăng nhập lại QR' : 'Đăng nhập QR Zalo'}
                                    </span>
                                    <span className="opacity-80">→</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={handleCheckSession}
                                    disabled={checking || !account}
                                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-white hover:bg-gray-50 border border-gray-300 text-gray-800 text-xs font-medium cursor-pointer transition-colors disabled:opacity-50"
                                >
                                    <span className="flex items-center gap-2">
                                        <svg viewBox="0 0 24 24" className="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2">
                                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                                            <polyline points="22 4 12 14.01 9 11.01" />
                                        </svg>
                                        {checking ? 'Đang kiểm tra...' : 'Kiểm tra phiên'}
                                    </span>
                                    <span className="text-[11px] text-gray-400">Live</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => { setTestInitialGroup(null); setShowTestModal(true); }}
                                    disabled={!isActive}
                                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                                >
                                    <span className="flex items-center gap-2">
                                        <svg viewBox="0 0 24 24" className="w-4 h-4 text-amber-600" fill="none" stroke="currentColor" strokeWidth="2">
                                            <line x1="22" y1="2" x2="11" y2="13" />
                                            <polygon points="22 2 15 22 11 13 2 9 22 2" />
                                        </svg>
                                        Gửi thử tin nhắn
                                    </span>
                                    <span className="text-[11px] text-amber-700/80">SĐT / Nhóm</span>
                                </button>
                            </div>

                            {isActive && (
                                <button
                                    type="button"
                                    onClick={handleLogout}
                                    disabled={loggingOut}
                                    className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 mt-1"
                                >
                                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                                        <polyline points="16 17 21 12 16 7" />
                                        <line x1="21" y1="12" x2="9" y2="12" />
                                    </svg>
                                    {loggingOut ? 'Đang đăng xuất...' : 'Đăng xuất phiên Zalo'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {subTab === 'groups' && (
                <GroupsPanel
                    account={account}
                    groups={groups}
                    refreshing={refreshingGroups}
                    onRefreshGroups={handleRefreshGroups}
                    onOpenTestGroup={(g) => {
                        setTestInitialGroup(g);
                        setShowTestModal(true);
                    }}
                />
            )}

            {subTab === 'history' && (
                <SendHistoryPanel refreshKey={historyRefreshKey} />
            )}

            <QrLoginModal
                open={showQrModal}
                onClose={() => setShowQrModal(false)}
                showNoti={showNoti}
                onSuccess={async (payload) => {
                    const newAccId = payload?.account?._id || null;
                    await fetchStatus(newAccId);
                    router.refresh();
                }}
            />

            <TestSendModal
                open={showTestModal}
                onClose={() => setShowTestModal(false)}
                accountId={account?._id || ''}
                accountName={account?.name || ''}
                groups={groups}
                initialGroup={testInitialGroup}
                showNoti={showNoti}
                onSent={() => {
                    setHistoryRefreshKey(k => k + 1);
                }}
            />

            <Noti
                open={notification.open}
                onClose={() => setNotification(p => ({ ...p, open: false }))}
                status={notification.status}
                mes={notification.mes}
            />
        </div>
    );
}
