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
    const [account, setAccount] = useState(() => zaloData.find(z => z.authType === 'zalo_web') || zaloData[0] || null);
    const [estimate, setEstimate] = useState(null);
    const [groups, setGroups] = useState(() => (zaloData.find(z => z.authType === 'zalo_web')?.knownGroups || []));
    const [checking, setChecking] = useState(false);
    const [refreshingGroups, setRefreshingGroups] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const [showQrModal, setShowQrModal] = useState(false);
    const [showTestModal, setShowTestModal] = useState(false);
    const [testInitialGroup, setTestInitialGroup] = useState(null);
    const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
    const [notification, setNotification] = useState({ open: false, status: true, mes: '' });

    const showNoti = useCallback((status, mes) => {
        setNotification({ open: true, status, mes });
    }, []);

    const fetchStatus = useCallback(async () => {
        try {
            const res = await fetch('/api/zalo/web/status');
            const json = await res.json();
            if (json.success) {
                setAccount(json.data || null);
                setEstimate(json.estimate || null);
                setGroups(Array.isArray(json.data?.knownGroups) ? json.data.knownGroups : []);
            }
        } catch {
            // ignore
        }
    }, []);

    useEffect(() => {
        fetchStatus();
    }, [fetchStatus]);

    const handleCheckSession = async () => {
        setChecking(true);
        try {
            const res = await fetch('/api/zalo/web/check-session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: account?._id }),
            });
            const json = await res.json();
            if (json.estimate) setEstimate(json.estimate);
            if (json.active) {
                showNoti(true, json.message || 'Phiên Zalo Web đang hoạt động bình thường.');
                if (Array.isArray(json.data?.knownGroups)) setGroups(json.data.knownGroups);
                await fetchStatus();
            } else {
                showNoti(false, json.message || 'Phiên Zalo Web chưa kích hoạt hoặc đã hết hạn.');
                await fetchStatus();
            }
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi kiểm tra phiên Zalo Web.');
        } finally {
            setChecking(false);
        }
    };

    const handleRefreshGroups = async () => {
        setRefreshingGroups(true);
        try {
            const q = account?._id ? `?accountId=${account._id}` : '';
            const res = await fetch(`/api/zalo/web/groups${q}`);
            const json = await res.json();
            if (json.success && Array.isArray(json.data)) {
                setGroups(json.data);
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
        if (!confirm('Bạn có chắc muốn đăng xuất phiên Zalo Web hiện tại?')) return;
        setLoggingOut(true);
        try {
            const res = await fetch('/api/zalo/web/logout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: account?._id }),
            });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || 'Đã đăng xuất.');
            if (json.success) {
                await fetchStatus();
                router.refresh();
            }
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi khi đăng xuất.');
        } finally {
            setLoggingOut(false);
        }
    };

    const isActive = account?.sessionStatus === 'active';

    return (
        <div className="flex flex-col gap-3 flex-1">
            {/* Sub-navigation */}
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex gap-1 bg-[var(--bg-primary)] rounded-lg border border-[var(--border-color)] p-1 overflow-x-auto shadow-xs">
                    <button
                        type="button"
                        onClick={() => setSubTab('account')}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border-none whitespace-nowrap ${subTab === 'account' ? 'bg-[var(--main_d)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] bg-transparent'}`}
                    >
                        Tài khoản &amp; Đăng nhập QR
                    </button>
                    <button
                        type="button"
                        onClick={() => setSubTab('groups')}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border-none whitespace-nowrap ${subTab === 'groups' ? 'bg-[var(--main_d)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] bg-transparent'}`}
                    >
                        Nhóm Zalo ({groups.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setSubTab('history')}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border-none whitespace-nowrap ${subTab === 'history' ? 'bg-[var(--main_d)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] bg-transparent'}`}
                    >
                        Lịch sử gửi tin
                    </button>
                </div>
            </div>

            {subTab === 'account' && (
                <div className="bg-[var(--bg-primary)] rounded-md border border-[var(--border-color)] p-4 flex flex-col gap-4">
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                        <strong>Lưu ý:</strong> Hệ thống sử dụng trực tiếp phiên <strong>Zalo Web</strong> (lưu mã hóa AES-256-GCM trong MongoDB). Khuyến nghị đăng nhập bằng <strong>tài khoản Zalo phụ</strong> để đảm bảo an toàn; tốc độ gửi được giới hạn tự động <strong>10 tin/phút</strong> (nghỉ tối thiểu 2 giây giữa 2 tin).
                    </div>

                    <div className="bg-white border border-gray-200 rounded-lg p-4 flex flex-col gap-4">
                        <div className="flex items-start justify-between flex-wrap gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <ZaloAvatar
                                    src={account?.avt}
                                    alt={account?.name || 'Zalo Web'}
                                    size={52}
                                    className="w-13 h-13 rounded-full object-cover border border-gray-200 shrink-0"
                                />
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h5 className="text-sm font-semibold text-gray-900">
                                            {account?.name || 'Chưa kết nối tài khoản Zalo Web'}
                                        </h5>
                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                            {isActive ? '● Đang hoạt động' : (account?.sessionStatus === 'expired' ? '● Phiên hết hạn' : '● Chưa đăng nhập')}
                                        </span>
                                    </div>
                                    <p className="text-xs text-gray-500 font-mono mt-0.5">
                                        {account?.uid ? `UID: ${account.uid}` : 'Chưa có UID'}
                                        {account?.phoneMasked ? ` • SĐT: ${account.phoneMasked}` : ''}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => setShowQrModal(true)}
                                    className="px-3.5 py-2 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-semibold border-none cursor-pointer"
                                >
                                    {isActive ? 'Đăng nhập lại QR' : 'Đăng nhập QR Zalo'}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCheckSession}
                                    disabled={checking || !account}
                                    className="px-3.5 py-2 rounded-lg bg-white hover:bg-gray-100 border border-gray-300 text-gray-700 text-xs font-medium cursor-pointer disabled:opacity-50"
                                >
                                    {checking ? 'Đang kiểm tra...' : 'Kiểm tra phiên'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setTestInitialGroup(null); setShowTestModal(true); }}
                                    disabled={!isActive}
                                    className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-medium border-none cursor-pointer disabled:opacity-50"
                                >
                                    Gửi thử
                                </button>
                                {isActive && (
                                    <button
                                        type="button"
                                        onClick={handleLogout}
                                        disabled={loggingOut}
                                        className="px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-medium cursor-pointer disabled:opacity-50"
                                    >
                                        {loggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-gray-100 text-xs">
                            <div className="bg-gray-50 rounded-lg p-3 border border-gray-100">
                                <p className="text-gray-500 font-medium">Mốc kích hoạt gần nhất</p>
                                <p className="text-gray-800 font-semibold mt-0.5">{estimate?.activatedText || 'Chưa ghi nhận'}</p>
                            </div>
                            <div className="bg-gray-50 rounded-lg p-3 border border-gray-100">
                                <p className="text-gray-500 font-medium">Ước tính thời hạn phiên</p>
                                <p className="text-gray-800 mt-0.5">{estimate?.summaryText || 'Khoảng 14 – 30 ngày kể từ lúc quét QR.'}</p>
                            </div>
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
                    if (payload?.groups) setGroups(payload.groups);
                    await fetchStatus();
                    router.refresh();
                }}
            />

            <TestSendModal
                open={showTestModal}
                onClose={() => setShowTestModal(false)}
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
