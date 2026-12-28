'use client';

import React, { useState, useEffect, useCallback } from 'react';
import CenterPopup from '@/components/(features)/(popup)/popup_center';
import Title from '@/components/(features)/(popup)/title';

const TYPE_LABELS = {
    sendMessage: 'Gửi tin nhắn',
    addFriend: 'Kết bạn',
    findUid: 'Tìm UID',
    checkFriend: 'Kiểm tra bạn',
    sendReport: 'Báo cáo học vụ',
    sendCare: 'Chăm sóc / Báo nghỉ',
};

function fmtDateTime(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('vi-VN', { hour12: false });
}

export default function SendHistoryPanel({ refreshKey = 0 }) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState('');
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [actionType, setActionType] = useState('');
    const [page, setPage] = useState(1);
    const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
    const [detailItem, setDetailItem] = useState(null);

    const fetchLogs = useCallback(async () => {
        setLoading(true);
        setErrorMsg('');
        try {
            const params = new URLSearchParams({
                page: String(page),
                limit: '20',
            });
            if (search.trim()) params.set('search', search.trim());
            if (status) params.set('status', status);
            if (actionType) params.set('actionType', actionType);

            const res = await fetch(`/api/bot-logs?${params.toString()}`, { cache: 'no-store' });
            const json = await res.json();
            if (json.success) {
                setItems(Array.isArray(json.data) ? json.data : []);
                setPagination(json.pagination || { page: 1, totalPages: 1, total: 0 });
            } else {
                setErrorMsg(json.error || json.message || 'Không thể tải lịch sử gửi tin.');
            }
        } catch (err) {
            setErrorMsg(err?.message || 'Lỗi kết nối khi tải lịch sử gửi tin.');
        } finally {
            setLoading(false);
        }
    }, [page, search, status, actionType]);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs, refreshKey]);

    return (
        <div className="bg-[var(--bg-primary)] rounded-md border border-[var(--border-color)] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[var(--border-color)]">
                <div>
                    <h5 className="font-semibold text-sm text-[var(--text-primary)]">
                        Lịch sử gửi tin nhắn Zalo ({pagination.total || 0})
                    </h5>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        Theo dõi trạng thái, người nhận (SĐT / Nhóm Zalo), nội dung và lỗi gửi tin.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={fetchLogs}
                    disabled={loading}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 border border-gray-300 text-xs font-medium text-gray-700 cursor-pointer disabled:opacity-50"
                >
                    {loading ? 'Đang tải...' : 'Tải lại'}
                </button>
            </div>

            <div className="flex flex-wrap gap-2 items-center">
                <input
                    type="text"
                    value={search}
                    onChange={e => { setSearch(e.target.value); setPage(1); }}
                    placeholder="Tìm theo nội dung, SĐT, tên nhóm..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 border border-gray-300 rounded-lg bg-white text-xs outline-none focus:border-[var(--main_d)]"
                />
                <select
                    value={actionType}
                    onChange={e => { setActionType(e.target.value); setPage(1); }}
                    className="px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white text-xs outline-none"
                >
                    <option value="">Tất cả loại</option>
                    {Object.entries(TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                    ))}
                </select>
                <select
                    value={status}
                    onChange={e => { setStatus(e.target.value); setPage(1); }}
                    className="px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white text-xs outline-none"
                >
                    <option value="">Tất cả trạng thái</option>
                    <option value="success">Thành công</option>
                    <option value="failed">Thất bại</option>
                </select>
            </div>

            {errorMsg && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {errorMsg}
                </div>
            )}

            <div className="overflow-x-auto border border-gray-200 rounded-lg bg-white">
                <table className="w-full text-xs text-left">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-600">
                        <tr>
                            <th className="p-2.5 font-semibold whitespace-nowrap">Thời gian</th>
                            <th className="p-2.5 font-semibold whitespace-nowrap">Loại</th>
                            <th className="p-2.5 font-semibold">Người nhận / Nhóm</th>
                            <th className="p-2.5 font-semibold">Trạng thái</th>
                            <th className="p-2.5 font-semibold">Nội dung / Kết quả</th>
                            <th className="p-2.5 font-semibold text-center whitespace-nowrap">Chi tiết</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={6} className="p-6 text-center text-gray-400 italic">Đang tải lịch sử gửi tin...</td>
                            </tr>
                        ) : items.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="p-6 text-center text-gray-400 italic">Chưa có lịch sử gửi tin phù hợp.</td>
                            </tr>
                        ) : (
                            items.map(item => {
                                const ok = Boolean(item.status?.status);
                                const recipientLabel = (item.recipientNames && item.recipientNames[0])
                                    || item.student?.Name
                                    || item.customer?.Name
                                    || (item.recipients && item.recipients[0])
                                    || '—';
                                const recipientSub = (item.recipients && item.recipients[0])
                                    || item.student?.phone
                                    || item.customer?.phone
                                    || '';
                                return (
                                    <tr key={item._id} className="border-b border-gray-100 hover:bg-gray-50">
                                        <td className="p-2.5 whitespace-nowrap text-gray-600">{fmtDateTime(item.createdAt)}</td>
                                        <td className="p-2.5 whitespace-nowrap">
                                            <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-medium">
                                                {TYPE_LABELS[item.type] || item.type}
                                            </span>
                                        </td>
                                        <td className="p-2.5">
                                            <div className="font-medium text-gray-800 flex items-center gap-1">
                                                {item.targetType === 'group' && (
                                                    <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 text-[10px]">Nhóm</span>
                                                )}
                                                <span className="truncate max-w-[180px]">{recipientLabel}</span>
                                            </div>
                                            {recipientSub && recipientSub !== recipientLabel && (
                                                <div className="text-[11px] text-gray-400 font-mono">{recipientSub}</div>
                                            )}
                                        </td>
                                        <td className="p-2.5 whitespace-nowrap">
                                            <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                                {ok ? 'Thành công' : 'Thất bại'}
                                            </span>
                                        </td>
                                        <td className="p-2.5 max-w-[280px]">
                                            <p className="truncate text-gray-700">{item.content || item.message || '—'}</p>
                                            {!ok && item.errorMessage && (
                                                <p className="truncate text-[11px] text-rose-600">{item.errorMessage}</p>
                                            )}
                                        </td>
                                        <td className="p-2.5 text-center">
                                            <button
                                                type="button"
                                                onClick={() => setDetailItem(item)}
                                                className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[var(--main_d)] text-[11px] font-medium cursor-pointer"
                                            >
                                                Xem
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {pagination.totalPages > 1 && (
                <div className="flex items-center justify-end gap-2 text-xs">
                    <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage(p => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded border border-gray-300 bg-white disabled:opacity-40 cursor-pointer"
                    >
                        Trước
                    </button>
                    <span className="text-gray-600">Trang {page}/{pagination.totalPages}</span>
                    <button
                        type="button"
                        disabled={page >= pagination.totalPages}
                        onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
                        className="px-2.5 py-1 rounded border border-gray-300 bg-white disabled:opacity-40 cursor-pointer"
                    >
                        Sau
                    </button>
                </div>
            )}

            <CenterPopup open={!!detailItem} onClose={() => setDetailItem(null)} size="md">
                <Title content="Chi tiết tin nhắn đã gửi" click={() => setDetailItem(null)} />
                {detailItem && (
                    <div className="p-4 flex flex-col gap-3 text-xs">
                        <div className="grid grid-cols-2 gap-2 bg-gray-50 p-3 rounded-lg border border-gray-200">
                            <div><span className="text-gray-500">Thời gian:</span> <strong>{fmtDateTime(detailItem.createdAt)}</strong></div>
                            <div><span className="text-gray-500">Loại:</span> <strong>{TYPE_LABELS[detailItem.type] || detailItem.type}</strong></div>
                            <div><span className="text-gray-500">Trạng thái:</span> <strong className={detailItem.status?.status ? 'text-emerald-700' : 'text-rose-700'}>{detailItem.status?.status ? 'Thành công' : 'Thất bại'}</strong></div>
                            <div><span className="text-gray-500">Người gửi:</span> <strong>{detailItem.createBy?.name || 'Hệ thống'}</strong></div>
                            <div className="col-span-2"><span className="text-gray-500">Người nhận:</span> <strong>{(detailItem.recipientNames || []).join(', ') || (detailItem.recipients || []).join(', ') || '—'}</strong></div>
                        </div>
                        {detailItem.errorMessage && (
                            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                                <strong>Lỗi:</strong> {detailItem.errorMessage}
                            </div>
                        )}
                        <div>
                            <p className="font-semibold text-gray-700 mb-1">Nội dung tin nhắn:</p>
                            <pre className="p-3 rounded-lg bg-gray-50 border border-gray-200 whitespace-pre-wrap font-sans text-xs text-gray-800 max-h-64 overflow-y-auto">
                                {detailItem.content || detailItem.message || '(Không lưu nội dung)'}
                            </pre>
                        </div>
                    </div>
                )}
            </CenterPopup>
        </div>
    );
}
