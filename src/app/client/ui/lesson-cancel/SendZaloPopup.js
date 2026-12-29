'use client';

import { useState, useEffect } from 'react';
import FlexiblePopup from '@/components/(features)/(popup)/popup_right';
import VariableChips from './VariableChips';
import { inputCls, labelCls } from './constants';
import { sendCancelNotificationAction, sendTestCareNotificationAction } from '@/app/actions/lessonCancel.actions';

export default function SendZaloPopup({
    open,
    onClose,
    target,
    initialSelectedIds,
    templates = [],
    selectedZalo,
    onSuccess,
    showNoti,
}) {
    const [sendMode, setSendMode] = useState('group'); // 'group' | 'phone' | 'both'
    const [sendSelectedIds, setSendSelectedIds] = useState([]);
    const [dedupeByPhone, setDedupeByPhone] = useState(true);
    const [selectedGroups, setSelectedGroups] = useState([]);
    const [availableGroups, setAvailableGroups] = useState([]);
    const [groupSearch, setGroupSearch] = useState('');
    const [loadingGroups, setLoadingGroups] = useState(false);
    const [message, setMessage] = useState('');
    const [imageDataUrl, setImageDataUrl] = useState('');
    const [imageName, setImageName] = useState('');
    const [sending, setSending] = useState(false);
    const [testTargetType, setTestTargetType] = useState('group'); // 'group' | 'phone'
    const [testPhone, setTestPhone] = useState('');
    const [testGroupId, setTestGroupId] = useState('');
    const [testOpen, setTestOpen] = useState(false);
    const [sendingTest, setSendingTest] = useState(false);

    useEffect(() => {
        if (!target) return;
        const withPhone = (target.students || []).filter(s => s.Phone);
        if (initialSelectedIds && initialSelectedIds.length > 0) {
            setSendSelectedIds(withPhone.filter(s => initialSelectedIds.includes(s.ID)).map(s => s.ID));
            setSendMode('phone');
        } else {
            setSendSelectedIds(withPhone.map(s => s.ID));
            setSendMode('group');
        }
        setSelectedGroups([]);
        setGroupSearch('');
        setMessage('Kính gửi quý phụ huynh,\nBuổi học lớp {Lop} ngày {Ngay} được thông báo nghỉ. Xin cảm ơn!');
        setImageDataUrl('');
        setImageName('');
        setTestOpen(false);
        setTestPhone('');
    }, [target, initialSelectedIds]);

    useEffect(() => {
        if (!open) return;
        fetch('/api/zalo/web/status')
            .then(r => r.json())
            .then(json => {
                const list = Array.isArray(json?.data?.knownGroups) ? json.data.knownGroups : [];
                setAvailableGroups(list);
                if (list.length > 0 && !testGroupId) setTestGroupId(list[0].groupId);
            })
            .catch(() => {});
    }, [open]);

    const handleRefreshGroups = async () => {
        setLoadingGroups(true);
        try {
            const res = await fetch('/api/zalo/web/groups');
            const json = await res.json();
            if (json.success && Array.isArray(json.data)) {
                setAvailableGroups(json.data);
                if (json.data.length > 0 && !testGroupId) setTestGroupId(json.data[0].groupId);
                showNoti?.(true, `Đã quét được ${json.data.length} nhóm Zalo.`);
            } else {
                showNoti?.(false, json.message || 'Không thể quét danh sách nhóm Zalo.');
            }
        } catch {
            showNoti?.(false, 'Lỗi kết nối khi quét nhóm Zalo.');
        } finally {
            setLoadingGroups(false);
        }
    };

    const toggleGroup = (g) => {
        setSelectedGroups(prev => {
            const exists = prev.some(x => String(x.groupId) === String(g.groupId));
            return exists
                ? prev.filter(x => String(x.groupId) !== String(g.groupId))
                : [...prev, { groupId: String(g.groupId), name: g.name || `Nhóm ${g.groupId}` }];
        });
    };

    if (!target) return null;

    const normalizePhoneKey = (phone) => {
        let p = String(phone || '').trim().replace(/[^\d]/g, '');
        if (p.startsWith('84') && p.length > 10) p = p.slice(2);
        else if (p.startsWith('0')) p = p.slice(1);
        return p ? `84${p}` : '';
    };

    const withPhone = (target.students || []).filter(s => s.Phone);
    const phoneCounts = withPhone.reduce((acc, s) => {
        const key = normalizePhoneKey(s.Phone);
        if (key) acc[key] = (acc[key] || 0) + 1;
        return acc;
    }, {});
    const selectedStudents = withPhone.filter(s => sendSelectedIds.includes(s.ID));
    const uniqueSelectedPhoneCount = new Set(selectedStudents.map(s => normalizePhoneKey(s.Phone)).filter(Boolean)).size;
    const duplicateSelectedCount = Math.max(0, selectedStudents.length - uniqueSelectedPhoneCount);

    const showGroups = sendMode === 'group' || sendMode === 'both';
    const showPhones = sendMode === 'phone' || sendMode === 'both';
    const activeGroupCount = showGroups ? selectedGroups.length : 0;
    const activePhoneCount = showPhones ? (dedupeByPhone ? uniqueSelectedPhoneCount : selectedStudents.length) : 0;

    const filteredGroups = availableGroups.filter(g => {
        const q = groupSearch.trim().toLowerCase();
        if (!q) return true;
        return String(g.name || '').toLowerCase().includes(q) || String(g.groupId || '').includes(q);
    });

    const applyTemplate = (id) => {
        const t = templates.find(x => x._id === id);
        if (t) {
            setMessage(t.content || '');
            setImageDataUrl(t.imageDataUrl || '');
            setImageName(t.imageName || '');
        }
    };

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

    const handleSendTest = async () => {
        if (testTargetType === 'group' && !testGroupId) {
            showNoti(false, 'Vui lòng chọn nhóm Zalo nhận tin thử nghiệm.');
            return;
        }
        if (testTargetType === 'phone' && !testPhone.trim()) {
            showNoti(false, 'Vui lòng nhập số điện thoại nhận tin thử nghiệm.');
            return;
        }
        if (!message.trim() && !imageDataUrl) {
            showNoti(false, 'Vui lòng nhập nội dung tin nhắn hoặc chọn ảnh.');
            return;
        }
        setSendingTest(true);
        try {
            const grp = availableGroups.find(g => String(g.groupId) === String(testGroupId));
            const fd = new FormData();
            fd.append('courseId', target.courseId);
            fd.append('detailId', target.detailId);
            fd.append('message', message);
            if (imageDataUrl) {
                fd.append('imageDataUrl', imageDataUrl);
                fd.append('imageName', imageName);
            }
            fd.append('testTargetType', testTargetType);
            fd.append('testPhone', testPhone.trim());
            fd.append('testGroupId', testGroupId);
            fd.append('testGroupName', grp?.name || '');
            const res = await sendTestCareNotificationAction(fd);
            showNoti(res.status, res.message);
        } catch (err) {
            console.error(err);
            showNoti(false, err.message || 'Lỗi gửi tin thử nghiệm.');
        } finally {
            setSendingTest(false);
        }
    };

    const handleSend = async () => {
        if (!message.trim() && !imageDataUrl) {
            showNoti(false, 'Vui lòng nhập nội dung tin nhắn hoặc chọn ảnh.');
            return;
        }
        if (activeGroupCount === 0 && activePhoneCount === 0) {
            showNoti(false, 'Vui lòng chọn ít nhất 1 nhóm Zalo hoặc 1 học sinh nhận tin.');
            return;
        }
        setSending(true);
        try {
            const fd = new FormData();
            fd.append('courseId', target.courseId);
            fd.append('detailId', target.detailId);
            fd.append('message', message);
            if (imageDataUrl) {
                fd.append('imageDataUrl', imageDataUrl);
                fd.append('imageName', imageName);
            }
            if (showGroups) {
                fd.append('recipientGroups', JSON.stringify(selectedGroups));
            }
            if (showPhones) {
                sendSelectedIds.forEach(id => fd.append('studentIds', id));
                fd.append('dedupeByPhone', dedupeByPhone ? 'true' : 'false');
            }
            const res = await sendCancelNotificationAction(fd);
            showNoti(res.status, res.message);
            if (res.status) {
                onClose();
                if (onSuccess) onSuccess();
            }
        } catch (err) {
            console.error(err);
            showNoti(false, err.message || 'Lỗi hệ thống.');
        } finally {
            setSending(false);
        }
    };

    const sendLabelParts = [];
    if (activeGroupCount > 0) sendLabelParts.push(`${activeGroupCount} nhóm`);
    if (activePhoneCount > 0) sendLabelParts.push(dedupeByPhone ? `${activePhoneCount} SĐT` : `${activePhoneCount} HS`);

    return (
        <FlexiblePopup
            open={open}
            onClose={onClose}
            title={`Gửi Zalo chăm sóc - ${target.courseID}`}
            width="600px"
            renderItemList={() => (
                <div className="flex flex-col gap-3 p-4">
                    {/* Chọn chế độ gửi */}
                    <div>
                        <label className={labelCls}>Hình thức gửi</label>
                        <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-lg">
                            {[
                                { id: 'group', label: 'Nhóm Zalo (An toàn)' },
                                { id: 'phone', label: 'Cá nhân (PH)' },
                                { id: 'both', label: 'Cả 2' },
                            ].map(opt => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setSendMode(opt.id)}
                                    className={`py-1.5 px-2 rounded-md text-xs font-semibold border-none cursor-pointer transition-all ${sendMode === opt.id ? 'bg-[var(--main_d)] text-white shadow-xs' : 'bg-transparent text-gray-600 hover:text-gray-900'}`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className={labelCls}>Mẫu tin nhắn</label>
                        <select className={inputCls} defaultValue="" onChange={e => applyTemplate(e.target.value)}>
                            <option value="">Chọn mẫu...</option>
                            {templates.map(t => (
                                <option key={t._id} value={t._id}>{t.name}</option>
                            ))}
                        </select>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">Quản lý mẫu qua nút "Mẫu tin nhắn" trên thanh công cụ.</p>
                    </div>

                    {/* Chọn Nhóm Zalo */}
                    {showGroups && (
                        <div className="border border-blue-200 bg-blue-50/40 rounded-lg p-3 flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <label className="text-xs font-semibold text-gray-800">
                                    Nhóm Zalo nhận tin ({selectedGroups.length}/{availableGroups.length})
                                </label>
                                <button
                                    type="button"
                                    onClick={handleRefreshGroups}
                                    disabled={loadingGroups}
                                    className="px-2.5 py-1 rounded bg-white border border-gray-300 text-xs text-gray-700 hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                                >
                                    {loadingGroups ? 'Đang quét...' : 'Quét lại nhóm'}
                                </button>
                            </div>
                            <input
                                type="text"
                                value={groupSearch}
                                onChange={e => setGroupSearch(e.target.value)}
                                placeholder="Tìm nhóm Zalo theo tên lớp hoặc ID..."
                                className="px-2.5 py-1.5 border border-gray-300 rounded bg-white text-xs outline-none focus:border-[var(--main_d)]"
                            />
                            <div className="max-h-40 overflow-y-auto flex flex-col gap-1">
                                {filteredGroups.length === 0 ? (
                                    <p className="text-xs italic text-[var(--text-secondary)] py-2 text-center">
                                        Chưa có nhóm Zalo. Bấm "Quét lại nhóm" để tải danh sách từ tài khoản Zalo Web.
                                    </p>
                                ) : (
                                    filteredGroups.map(g => {
                                        const checked = selectedGroups.some(x => String(x.groupId) === String(g.groupId));
                                        return (
                                            <label
                                                key={g.groupId}
                                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border text-xs cursor-pointer ${checked ? 'bg-blue-100/70 border-[var(--main_d)] text-gray-900' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                                            >
                                                <span className="flex items-center gap-2 min-w-0">
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleGroup(g)}
                                                    />
                                                    <span className="truncate font-medium">{g.name}</span>
                                                </span>
                                                <span className="text-[10px] text-gray-500 shrink-0">{g.totalMember || 0} TV</span>
                                            </label>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    )}

                    {/* Chọn Cá nhân phụ huynh */}
                    {showPhones && (
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label className={labelCls} style={{ marginBottom: 0 }}>
                                    Người nhận cá nhân ({selectedStudents.length}/{withPhone.length} HS
                                    {duplicateSelectedCount > 0 && dedupeByPhone ? ` → ${uniqueSelectedPhoneCount} SĐT` : ''})
                                </label>
                                <div className="flex items-center gap-2 text-xs text-[var(--main_d)]">
                                    <button
                                        type="button"
                                        onClick={() => setSendSelectedIds(withPhone.map(s => s.ID))}
                                        className="cursor-pointer border-none bg-transparent hover:underline"
                                    >
                                        Chọn tất cả
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSendSelectedIds([])}
                                        className="cursor-pointer border-none bg-transparent hover:underline"
                                    >
                                        Bỏ chọn
                                    </button>
                                </div>
                            </div>
                            <label className="flex items-center gap-2 mb-1.5 px-2.5 py-1.5 rounded bg-blue-50/70 border border-blue-200 text-xs text-gray-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={dedupeByPhone}
                                    onChange={e => setDedupeByPhone(e.target.checked)}
                                    className="cursor-pointer"
                                />
                                <span>
                                    Gộp trùng SĐT (mỗi SĐT phụ huynh chỉ gửi 1 tin)
                                    {duplicateSelectedCount > 0 && (
                                        <span className="ml-1 font-semibold text-amber-700">
                                            — đang phát hiện {duplicateSelectedCount} HS trùng SĐT
                                        </span>
                                    )}
                                </span>
                            </label>
                            <div className="max-h-48 overflow-y-auto border border-gray-200 rounded bg-white">
                                {withPhone.length === 0 ? (
                                    <p className="p-3 text-xs italic text-[var(--text-secondary)]">Lớp không có học sinh nào có số điện thoại.</p>
                                ) : (
                                    withPhone.map(s => {
                                        const pKey = normalizePhoneKey(s.Phone);
                                        const dupCount = phoneCounts[pKey] || 0;
                                        return (
                                            <label
                                                key={s.ID}
                                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-gray-100 last:border-b-0 cursor-pointer hover:bg-blue-50 text-sm"
                                            >
                                                <span className="flex items-center gap-2 min-w-0">
                                                    <input
                                                        type="checkbox"
                                                        checked={sendSelectedIds.includes(s.ID)}
                                                        onChange={() =>
                                                            setSendSelectedIds(prev =>
                                                                prev.includes(s.ID) ? prev.filter(x => x !== s.ID) : [...prev, s.ID]
                                                            )
                                                        }
                                                        className="cursor-pointer shrink-0"
                                                    />
                                                    <span className="text-[var(--text-primary)] truncate">{s.Name}</span>
                                                    <span className="text-[var(--text-secondary)] text-xs shrink-0">({s.Phone})</span>
                                                </span>
                                                {dupCount > 1 && (
                                                    <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-medium shrink-0">
                                                        Trùng SĐT ({dupCount})
                                                    </span>
                                                )}
                                            </label>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    )}

                    <div>
                        <label className={labelCls}>Nội dung tin nhắn</label>
                        <textarea
                            rows="5"
                            className={`${inputCls} resize-y`}
                            value={message}
                            onChange={e => setMessage(e.target.value)}
                            placeholder="Nhập nội dung tin nhắn..."
                        />
                        <p className="text-xs text-[var(--text-secondary)] mt-1 mb-1">Chèn biến (với nhóm nên dùng {'{Lop}'}, {'{Ngay}'}, {'{GiaoVien}'}):</p>
                        <VariableChips onInsert={tok => setMessage(m => m + tok)} />
                    </div>

                    {/* Đính kèm ảnh */}
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-300 text-xs font-medium text-gray-700 cursor-pointer w-max">
                                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                                    <circle cx="8.5" cy="8.5" r="1.5" />
                                    <polyline points="21 15 16 10 5 21" />
                                </svg>
                                <span>Đính kèm ảnh</span>
                                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handlePickImage} className="hidden" />
                            </label>
                            <span className="text-[11px] text-gray-400">JPG, PNG, WEBP, GIF (≤ 5 MB)</span>
                        </div>
                        {imageDataUrl && (
                            <div className="flex items-center gap-2.5 p-2 rounded-lg border border-gray-200 bg-gray-50">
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
                    </div>

                    <p className="text-xs text-[var(--text-secondary)]">
                        {showGroups && 'Tin vào Nhóm Zalo sẽ gửi ngay (1 tin/nhóm, rủi ro thấp nhất). '}
                        {showPhones && 'Tin cá nhân gửi giãn cách 3–5 phút/tin và tự vào hàng chờ nếu đạt giới hạn giờ.'}
                    </p>

                    <div className="flex flex-col gap-2 pt-3 border-t border-[var(--border-color)]">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <button
                                type="button"
                                onClick={() => setTestOpen(prev => !prev)}
                                className="px-3 py-1.5 rounded border border-gray-300 bg-gray-50 text-gray-700 text-xs font-medium cursor-pointer hover:bg-gray-100 transition-colors"
                            >
                                {testOpen ? '▲ Đóng gửi test' : 'Gửi test (thử nghiệm)'}
                            </button>
                            <button
                                onClick={handleSend}
                                disabled={sending || sendLabelParts.length === 0}
                                className="px-4 py-2 rounded bg-[var(--main_d)] text-white text-sm font-medium cursor-pointer border-none hover:bg-[var(--main_b)] disabled:opacity-50 transition-colors shadow-xs"
                            >
                                {sending ? 'Đang gửi...' : `Gửi thông báo${sendLabelParts.length ? ` (${sendLabelParts.join(', ')})` : ''}`}
                            </button>
                        </div>
                        {testOpen && (
                            <div className="flex flex-col gap-2 p-3 rounded-lg bg-amber-50/80 border border-amber-200 mt-1">
                                <div className="flex items-center gap-4 text-xs font-medium text-amber-900">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="radio" name="careTestType" checked={testTargetType === 'group'} onChange={() => setTestTargetType('group')} />
                                        Thử vào Nhóm Zalo
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="radio" name="careTestType" checked={testTargetType === 'phone'} onChange={() => setTestTargetType('phone')} />
                                        Thử tới SĐT
                                    </label>
                                </div>
                                <div className="flex items-center gap-2">
                                    {testTargetType === 'group' ? (
                                        <select
                                            className="flex-1 px-2.5 py-1.5 border border-amber-300 rounded bg-white text-xs text-gray-800 outline-none"
                                            value={testGroupId}
                                            onChange={e => setTestGroupId(e.target.value)}
                                        >
                                            <option value="">-- Chọn nhóm Zalo --</option>
                                            {availableGroups.map(g => (
                                                <option key={g.groupId} value={g.groupId}>{g.name} ({g.totalMember || 0} TV)</option>
                                            ))}
                                        </select>
                                    ) : (
                                        <input
                                            type="tel"
                                            placeholder="Nhập số điện thoại nhận tin thử (VD: 0912345678)..."
                                            className="flex-1 px-3 py-1.5 border border-amber-300 rounded bg-white text-xs text-gray-800 outline-none focus:border-amber-500"
                                            value={testPhone}
                                            onChange={e => setTestPhone(e.target.value)}
                                        />
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleSendTest}
                                        disabled={sendingTest || (testTargetType === 'group' ? !testGroupId : !testPhone.trim())}
                                        className="px-3.5 py-1.5 rounded bg-amber-600 text-white text-xs font-medium cursor-pointer border-none hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap"
                                    >
                                        {sendingTest ? 'Đang gửi...' : 'Gửi test ngay'}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        />
    );
}
