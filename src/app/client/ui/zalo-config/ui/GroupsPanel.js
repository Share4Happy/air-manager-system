'use client';

import React, { useState, useMemo } from 'react';

export default function GroupsPanel({ account, groups = [], onRefreshGroups, refreshing, onOpenTestGroup }) {
    const [search, setSearch] = useState('');

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return groups;
        return groups.filter(g =>
            String(g.name || '').toLowerCase().includes(q) ||
            String(g.groupId || '').includes(q)
        );
    }, [groups, search]);

    return (
        <div className="bg-[var(--bg-primary)] rounded-md border border-[var(--border-color)] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[var(--border-color)]">
                <div>
                    <h5 className="font-semibold text-sm text-[var(--text-primary)]">
                        Danh sách nhóm Zalo ({filtered.length}/{groups.length})
                    </h5>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        Các nhóm được quét tự động từ tài khoản Zalo Web đang đăng nhập. Có thể chọn trực tiếp nhóm nhận tin trong Báo cáo học vụ.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onRefreshGroups}
                    disabled={refreshing || !account || account.sessionStatus !== 'active'}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-medium cursor-pointer border-none disabled:opacity-50"
                >
                    {refreshing ? 'Đang quét...' : 'Quét lại nhóm'}
                </button>
            </div>

            <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Tìm nhóm theo tên hoặc groupId..."
                className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs outline-none text-gray-700 focus:border-[var(--main_d)] max-w-md"
            />

            {filtered.length === 0 ? (
                <div className="text-center py-8 text-xs text-[var(--text-secondary)] italic">
                    {!account || account.sessionStatus !== 'active'
                        ? 'Vui lòng đăng nhập Zalo Web bằng mã QR trước khi quét danh sách nhóm.'
                        : 'Chưa có nhóm Zalo nào. Bấm "Quét lại nhóm" để tải danh sách.'}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto">
                    {filtered.map(g => (
                        <div
                            key={g.groupId}
                            className="bg-white border border-gray-200 rounded-lg p-3 flex items-center justify-between gap-2 hover:border-gray-300"
                        >
                            <div className="min-w-0">
                                <p className="text-xs font-semibold text-gray-800 truncate">{g.name || `Nhóm ${g.groupId}`}</p>
                                <p className="text-[11px] text-gray-500 font-mono truncate">ID: {g.groupId}</p>
                                <p className="text-[11px] text-gray-500">{g.totalMember || 0} thành viên</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => onOpenTestGroup?.(g)}
                                className="px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[var(--main_d)] text-[11px] font-medium cursor-pointer shrink-0"
                            >
                                Gửi thử
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
