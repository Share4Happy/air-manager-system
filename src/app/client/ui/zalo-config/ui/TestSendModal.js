'use client';

import React, { useState, useEffect } from 'react';
import CenterPopup from '@/components/(features)/(popup)/popup_center';
import Title from '@/components/(features)/(popup)/title';

export default function TestSendModal({ open, onClose, groups = [], initialGroup = null, showNoti, onSent }) {
    const [targetType, setTargetType] = useState(initialGroup ? 'group' : 'phone');
    const [phone, setPhone] = useState('');
    const [groupId, setGroupId] = useState(initialGroup?.groupId || '');
    const [text, setText] = useState('Tin nhắn thử nghiệm từ hệ thống AI Robotic.');
    const [sending, setSending] = useState(false);

    useEffect(() => {
        if (open) {
            if (initialGroup?.groupId) {
                setTargetType('group');
                setGroupId(initialGroup.groupId);
            } else if (!groupId && groups.length > 0) {
                setGroupId(groups[0].groupId);
            }
        }
    }, [open, initialGroup, groups]);

    const handleSend = async (e) => {
        e.preventDefault();
        setSending(true);
        try {
            const selectedGroup = groups.find(g => String(g.groupId) === String(groupId));
            const res = await fetch('/api/zalo/web/test-send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targetType,
                    phone: phone.trim(),
                    groupId,
                    groupName: selectedGroup?.name || '',
                    text: text.trim(),
                }),
            });
            const json = await res.json();
            showNoti?.(Boolean(json.success), json.message || (json.success ? 'Gửi thử thành công!' : 'Gửi thử thất bại.'));
            if (json.success) {
                onSent?.();
                onClose?.();
            }
        } catch (err) {
            showNoti?.(false, err?.message || 'Lỗi kết nối khi gửi thử.');
        } finally {
            setSending(false);
        }
    };

    return (
        <CenterPopup open={open} onClose={onClose} size="md">
            <Title content="Gửi thử tin nhắn Zalo Web" click={onClose} />
            <form onSubmit={handleSend} className="p-4 flex flex-col gap-3">
                <div className="flex gap-4">
                    <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                        <input
                            type="radio"
                            name="testTargetType"
                            checked={targetType === 'phone'}
                            onChange={() => setTargetType('phone')}
                        />
                        Gửi tới Số điện thoại
                    </label>
                    <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                        <input
                            type="radio"
                            name="testTargetType"
                            checked={targetType === 'group'}
                            onChange={() => setTargetType('group')}
                        />
                        Gửi tới Nhóm Zalo
                    </label>
                </div>

                {targetType === 'phone' ? (
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-semibold text-gray-700">Số điện thoại nhận</label>
                        <input
                            type="text"
                            value={phone}
                            onChange={e => setPhone(e.target.value)}
                            placeholder="VD: 0901234567"
                            required
                            className="px-3 py-2 border border-gray-300 rounded-lg text-xs outline-none focus:border-[var(--main_d)]"
                        />
                    </div>
                ) : (
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-semibold text-gray-700">Chọn nhóm Zalo</label>
                        <select
                            value={groupId}
                            onChange={e => setGroupId(e.target.value)}
                            required
                            className="px-3 py-2 border border-gray-300 rounded-lg text-xs outline-none focus:border-[var(--main_d)] bg-white"
                        >
                            <option value="">-- Chọn nhóm Zalo --</option>
                            {groups.map(g => (
                                <option key={g.groupId} value={g.groupId}>
                                    {g.name} ({g.totalMember || 0} thành viên)
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-gray-700">Nội dung tin nhắn</label>
                    <textarea
                        rows={4}
                        value={text}
                        onChange={e => setText(e.target.value)}
                        required
                        className="px-3 py-2 border border-gray-300 rounded-lg text-xs outline-none focus:border-[var(--main_d)] resize-y"
                    />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-3.5 py-1.5 rounded-lg bg-gray-100 text-xs text-gray-700 border border-gray-300 cursor-pointer"
                    >
                        Hủy
                    </button>
                    <button
                        type="submit"
                        disabled={sending}
                        className="px-4 py-1.5 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-semibold border-none cursor-pointer disabled:opacity-50"
                    >
                        {sending ? 'Đang gửi...' : 'Gửi thử ngay'}
                    </button>
                </div>
            </form>
        </CenterPopup>
    );
}
