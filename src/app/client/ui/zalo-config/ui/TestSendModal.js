'use client';

import React, { useState, useEffect } from 'react';
import CenterPopup from '@/components/(features)/(popup)/popup_center';
import Title from '@/components/(features)/(popup)/title';

export default function TestSendModal({ open, onClose, accountId = '', accountName = '', groups = [], initialGroup = null, showNoti, onSent }) {
    const [targetType, setTargetType] = useState(initialGroup ? 'group' : 'phone');
    const [phone, setPhone] = useState('');
    const [groupId, setGroupId] = useState(initialGroup?.groupId || '');
    const [text, setText] = useState('Tin nhắn thử nghiệm từ hệ thống AI Robotic.');
    const [imageDataUrl, setImageDataUrl] = useState('');
    const [imageName, setImageName] = useState('');
    const [sending, setSending] = useState(false);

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

    const clearImage = () => {
        setImageDataUrl('');
        setImageName('');
    };

    useEffect(() => {
        if (open) {
            if (initialGroup?.groupId) {
                setTargetType('group');
                setGroupId(initialGroup.groupId);
            } else {
                const stillValid = groups.some(g => String(g.groupId) === String(groupId));
                if (!stillValid) {
                    setGroupId(groups.length > 0 ? groups[0].groupId : '');
                }
            }
        }
    }, [open, initialGroup, groups, accountId]);

    const handleSend = async (e) => {
        e.preventDefault();
        setSending(true);
        try {
            const selectedGroup = groups.find(g => String(g.groupId) === String(groupId));
            const res = await fetch('/api/zalo/web/test-send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    accountId,
                    targetType,
                    phone: phone.trim(),
                    groupId,
                    groupName: selectedGroup?.name || '',
                    text: text.trim(),
                    imageDataUrl,
                    imageName,
                }),
            });
            const json = await res.json();
            showNoti?.(Boolean(json.success), json.message || (json.success ? 'Gửi thử thành công!' : 'Gửi thử thất bại.'));
            if (json.success) {
                clearImage();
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
            <Title content={`Gửi thử tin nhắn Zalo Web${accountName ? ` - ${accountName}` : ''}`} click={onClose} />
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
                    <label className="text-xs font-semibold text-gray-700">Nội dung tin nhắn {imageDataUrl && <span className="font-normal text-gray-400">(chú thích ảnh, tùy chọn)</span>}</label>
                    <textarea
                        rows={4}
                        value={text}
                        onChange={e => setText(e.target.value)}
                        required={!imageDataUrl}
                        className="px-3 py-2 border border-gray-300 rounded-lg text-xs outline-none focus:border-[var(--main_d)] resize-y"
                    />
                </div>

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
                                onClick={clearImage}
                                className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs border border-rose-200 cursor-pointer"
                            >
                                Xóa
                            </button>
                        </div>
                    )}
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
