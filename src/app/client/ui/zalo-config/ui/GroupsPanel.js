'use client';

import React, { useState, useMemo, useEffect } from 'react';

export default function GroupsPanel({
    account,
    groups = [],
    onRefreshGroups,
    refreshing,
    onOpenTestGroup,
    showNoti,
    onSent,
}) {
    const [search, setSearch] = useState('');
    const [selectedIds, setSelectedIds] = useState([]);
    const [composerOpen, setComposerOpen] = useState(false);
    const [text, setText] = useState('');
    const [imageDataUrl, setImageDataUrl] = useState('');
    const [imageName, setImageName] = useState('');
    const [sending, setSending] = useState(false);

    useEffect(() => {
        setSelectedIds([]);
        setComposerOpen(false);
    }, [account?._id]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return groups;
        return groups.filter(g =>
            String(g.name || '').toLowerCase().includes(q) ||
            String(g.groupId || '').includes(q)
        );
    }, [groups, search]);

    const toggleGroup = (gid) => {
        const id = String(gid);
        setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
    };

    const handleSelectAllFiltered = () => {
        const ids = filtered.map(g => String(g.groupId));
        setSelectedIds(prev => [...new Set([...prev, ...ids])]);
    };

    const handleClearSelection = () => setSelectedIds([]);

    const handlePickImage = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
            showNoti?.(false, 'Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            showNoti?.(false, 'Kích thước ảnh tối đa là 5 MB.');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            setImageDataUrl(String(reader.result || ''));
            setImageName(file.name || 'image.jpg');
        };
        reader.readAsDataURL(file);
        e.target.value = '';
    };

    const handleSendGroups = async (e) => {
        e.preventDefault();
        if (!account?._id) return;
        if (selectedIds.length === 0) {
            showNoti?.(false, 'Vui lòng tick chọn ít nhất 1 nhóm Zalo.');
            return;
        }
        if (!text.trim() && !imageDataUrl) {
            showNoti?.(false, 'Vui lòng nhập nội dung tin nhắn hoặc đính kèm ảnh.');
            return;
        }
        const targetGroups = groups
            .filter(g => selectedIds.includes(String(g.groupId)))
            .map(g => ({ groupId: String(g.groupId), name: g.name || `Nhóm ${g.groupId}` }));

        setSending(true);
        try {
            const res = await fetch('/api/zalo/web/send-groups', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId: account._id,
                    groups: targetGroups,
                    text: text.trim(),
                    imageDataUrl,
                    imageName,
                }),
            });
            const json = await res.json();
            showNoti?.(Boolean(json.success), json.message || (json.success ? 'Gửi nhóm thành công.' : 'Gửi nhóm thất bại.'));
            if (json.success) {
                setText('');
                setImageDataUrl('');
                setImageName('');
                setSelectedIds([]);
                setComposerOpen(false);
                onSent?.();
            }
        } catch (err) {
            showNoti?.(false, err?.message || 'Lỗi kết nối khi gửi tin nhóm.');
        } finally {
            setSending(false);
        }
    };

    const isActive = account?.sessionStatus === 'active';

    return (
        <div id="zalo-groups-section" className="bg-white rounded-xl border border-[var(--border-color)] p-5 flex flex-col gap-3 shadow-2xs">
            <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-gray-100">
                <div>
                    <h5 className="font-semibold text-sm text-gray-900 flex items-center gap-2">
                        <span>Nhóm Zalo &amp; Gửi tin nhóm</span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[var(--main_d)] text-[11px] font-semibold">
                            {groups.length} nhóm
                        </span>
                    </h5>
                    <p className="text-xs text-gray-500 mt-0.5">
                        Tick chọn 1 hoặc nhiều nhóm để gửi thông báo/ảnh trực tiếp bằng tài khoản <strong>{account?.name || 'Zalo Web'}</strong>.
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setComposerOpen(v => !v)}
                        disabled={!isActive || groups.length === 0}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer border-none disabled:opacity-50"
                    >
                        {composerOpen ? 'Đóng khung gửi nhóm' : `Gửi tin nhóm${selectedIds.length ? ` (${selectedIds.length})` : ''}`}
                    </button>
                    <button
                        type="button"
                        onClick={onRefreshGroups}
                        disabled={refreshing || !isActive}
                        className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-xs font-medium cursor-pointer disabled:opacity-50"
                    >
                        {refreshing ? 'Đang quét...' : 'Quét lại nhóm'}
                    </button>
                </div>
            </div>

            {/* Quick group message composer */}
            {composerOpen && (
                <form onSubmit={handleSendGroups} className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/40 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-emerald-900">
                            Gửi tới {selectedIds.length} nhóm đã chọn
                        </span>
                        <div className="flex items-center gap-2 text-xs text-[var(--main_d)]">
                            <button type="button" onClick={handleSelectAllFiltered} className="bg-transparent border-none cursor-pointer hover:underline">
                                Chọn tất cả đang lọc
                            </button>
                            <button type="button" onClick={handleClearSelection} className="bg-transparent border-none cursor-pointer hover:underline text-gray-500">
                                Bỏ chọn
                            </button>
                        </div>
                    </div>

                    <textarea
                        rows={4}
                        value={text}
                        onChange={e => setText(e.target.value)}
                        placeholder="Nhập nội dung thông báo gửi vào các nhóm đã chọn..."
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs outline-none focus:border-[var(--main_d)] resize-y"
                    />

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-gray-50 border border-gray-300 text-xs font-medium text-gray-700 cursor-pointer">
                                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                                    <circle cx="8.5" cy="8.5" r="1.5" />
                                    <polyline points="21 15 16 10 5 21" />
                                </svg>
                                <span>Đính kèm ảnh</span>
                                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handlePickImage} className="hidden" />
                            </label>
                            <span className="text-[11px] text-gray-500">JPG, PNG, WEBP, GIF (≤ 5 MB)</span>
                        </div>

                        <button
                            type="submit"
                            disabled={sending || selectedIds.length === 0 || (!text.trim() && !imageDataUrl)}
                            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold border-none cursor-pointer disabled:opacity-50"
                        >
                            {sending ? 'Đang gửi...' : `Gửi ngay (${selectedIds.length} nhóm)`}
                        </button>
                    </div>

                    {imageDataUrl && (
                        <div className="flex items-center gap-2.5 p-2 rounded-lg border border-gray-200 bg-white">
                            <img src={imageDataUrl} alt={imageName} className="w-12 h-12 rounded object-cover border border-gray-200 shrink-0" />
                            <span className="text-xs text-gray-700 truncate flex-1">{imageName}</span>
                            <button
                                type="button"
                                onClick={() => { setImageDataUrl(''); setImageName(''); }}
                                className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs border border-rose-200 cursor-pointer"
                            >
                                Xóa
                            </button>
                        </div>
                    )}
                </form>
            )}

            {/* Search + Selection shortcuts */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Tìm nhóm theo tên hoặc groupId..."
                    className="px-3 py-1.5 border border-gray-300 rounded-lg bg-white text-xs outline-none text-gray-700 focus:border-[var(--main_d)] flex-1 min-w-[200px] max-w-md"
                />
                {filtered.length > 0 && (
                    <div className="flex items-center gap-2 text-xs text-[var(--main_d)]">
                        <button type="button" onClick={handleSelectAllFiltered} className="bg-transparent border-none cursor-pointer hover:underline">
                            Chọn tất cả ({filtered.length})
                        </button>
                        {selectedIds.length > 0 && (
                            <button type="button" onClick={handleClearSelection} className="bg-transparent border-none cursor-pointer hover:underline text-gray-500">
                                Bỏ chọn ({selectedIds.length})
                            </button>
                        )}
                    </div>
                )}
            </div>

            {filtered.length === 0 ? (
                <div className="text-center py-8 text-xs text-gray-400 italic">
                    {!isActive
                        ? 'Vui lòng đăng nhập Zalo Web bằng mã QR trước khi quét danh sách nhóm.'
                        : 'Chưa có nhóm Zalo nào. Bấm "Quét lại nhóm" để tải danh sách.'}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto">
                    {filtered.map(g => {
                        const checked = selectedIds.includes(String(g.groupId));
                        return (
                            <div
                                key={g.groupId}
                                onClick={() => toggleGroup(g.groupId)}
                                className={`border rounded-lg p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors ${checked ? 'bg-blue-50 border-[var(--main_d)]' : 'bg-white border-gray-200 hover:border-gray-300'}`}
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {}}
                                        className="cursor-pointer shrink-0"
                                    />
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-gray-800 truncate">{g.name || `Nhóm ${g.groupId}`}</p>
                                        <p className="text-[11px] text-gray-500 font-mono truncate">ID: {g.groupId}</p>
                                        <p className="text-[11px] text-gray-500">{g.totalMember || 0} thành viên</p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); onOpenTestGroup?.(g); }}
                                    className="px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[var(--main_d)] text-[11px] font-medium cursor-pointer shrink-0"
                                >
                                    Gửi thử
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
