'use client';

import { useState } from 'react';
import FlexiblePopup from '@/components/(features)/(popup)/popup_right';
import VariableChips from './VariableChips';
import { MESSAGE_TYPE_LABELS, inputCls, labelCls } from './constants';
import { saveCareTemplateAction, deleteCareTemplateAction } from '@/app/actions/careTemplate.actions';

export default function TemplatesPopup({
    listOpen,
    onCloseList,
    templates = [],
    onSelectTemplate,
    onRefreshTemplates,
    showNoti,
}) {
    const [editOpen, setEditOpen] = useState(false);
    const [form, setForm] = useState({ _id: '', name: '', content: '', messageType: 'notice', imageDataUrl: '', imageName: '' });

    const openCreate = () => {
        setForm({ _id: '', name: '', content: '', messageType: 'notice', imageDataUrl: '', imageName: '' });
        onCloseList();
        setEditOpen(true);
    };

    const openEdit = (t) => {
        setForm({
            _id: t._id,
            name: t.name,
            content: t.content || '',
            messageType: t.messageType || 'notice',
            imageDataUrl: t.imageDataUrl || '',
            imageName: t.imageName || '',
        });
        onCloseList();
        setEditOpen(true);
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
            setForm(prev => ({
                ...prev,
                imageDataUrl: String(reader.result || ''),
                imageName: file.name || 'image.jpg',
            }));
        };
        reader.readAsDataURL(file);
        e.target.value = '';
    };

    const handleSave = async () => {
        const fd = new FormData();
        if (form._id) fd.append('_id', form._id);
        fd.append('name', form.name);
        fd.append('content', form.content);
        fd.append('messageType', form.messageType);
        fd.append('imageDataUrl', form.imageDataUrl || '');
        fd.append('imageName', form.imageName || '');
        const res = await saveCareTemplateAction(null, fd);
        showNoti(res.status, res.message);
        if (res.status) {
            setEditOpen(false);
            setForm({ _id: '', name: '', content: '', messageType: 'notice', imageDataUrl: '', imageName: '' });
            if (onRefreshTemplates) onRefreshTemplates();
        }
    };

    const handleDelete = async (id) => {
        if (!confirm('Xóa mẫu này?')) return;
        const fd = new FormData();
        fd.append('_id', id);
        const res = await deleteCareTemplateAction(null, fd);
        showNoti(res.status, res.message);
        if (res.status) {
            if (editOpen) setEditOpen(false);
            if (onRefreshTemplates) onRefreshTemplates();
        }
    };

    return (
        <>
            {/* POPUP DANH SÁCH MẪU */}
            <FlexiblePopup
                open={listOpen}
                onClose={onCloseList}
                title="Mẫu tin nhắn"
                width="820px"
                renderItemList={() => (
                    <div className="flex flex-col gap-3 p-4">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <p className="text-xs text-[var(--text-secondary)]">Chọn mẫu để sử dụng / sửa, hoặc tạo mẫu mới.</p>
                            <button
                                onClick={openCreate}
                                className="px-4 py-2 rounded bg-[var(--main_d)] text-white text-sm font-medium cursor-pointer transition-colors hover:bg-[var(--main_b)]"
                            >
                                + Tạo mẫu
                            </button>
                        </div>
                        {templates.length === 0 ? (
                            <p className="text-sm text-[var(--text-secondary)] italic">Chưa có mẫu nào.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm min-w-max">
                                    <thead>
                                        <tr className="bg-[var(--main_d)] text-white">
                                            <th className="p-2 font-medium text-left">Tên</th>
                                            <th className="p-2 font-medium text-left">Loại tin nhắn</th>
                                            <th className="p-2 font-medium text-left">Nội dung</th>
                                            <th className="p-2 font-medium text-center">Thao tác</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {templates.map(t => (
                                            <tr key={t._id} className="border-b border-[var(--border-color)] hover:bg-blue-50 align-top">
                                                <td className="p-2 font-medium whitespace-nowrap">{t.name}</td>
                                                <td className="p-2 whitespace-nowrap">
                                                    <span className="px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-700">
                                                        {MESSAGE_TYPE_LABELS[t.messageType] || 'Khác'}
                                                    </span>
                                                </td>
                                                <td className="p-2 text-xs text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-2 max-w-md">
                                                    <div className="flex items-start gap-2">
                                                        {t.imageDataUrl && (
                                                            <img src={t.imageDataUrl} alt={t.imageName || t.name} className="w-10 h-10 rounded object-cover border border-gray-200 shrink-0" />
                                                        )}
                                                        <span className="line-clamp-2">{t.content || (t.imageDataUrl ? '[Chỉ có ảnh]' : '—')}</span>
                                                    </div>
                                                </td>
                                                <td className="p-2">
                                                    <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                                                        <button
                                                            onClick={() => {
                                                                if (onSelectTemplate) onSelectTemplate(t.content);
                                                                onCloseList();
                                                            }}
                                                            className="px-2 py-1 rounded bg-blue-600 text-white text-xs cursor-pointer border-none hover:bg-blue-700"
                                                        >
                                                            Dùng
                                                        </button>
                                                        <button
                                                            onClick={() => openEdit(t)}
                                                            className="px-2 py-1 rounded bg-gray-200 text-xs cursor-pointer border-none hover:bg-gray-300"
                                                        >
                                                            Sửa
                                                        </button>
                                                        <button
                                                            onClick={() => handleDelete(t._id)}
                                                            className="px-2 py-1 rounded bg-red-600 text-white text-xs cursor-pointer border-none hover:bg-red-700"
                                                        >
                                                            Xóa
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            />

            {/* POPUP TẠO / SỬA MẪU */}
            <FlexiblePopup
                open={editOpen}
                onClose={() => setEditOpen(false)}
                title={form._id ? 'Cập nhật mẫu tin nhắn' : 'Tạo mẫu tin nhắn'}
                width="520px"
                globalZIndex={1100}
                renderItemList={() => (
                    <div className="flex flex-col gap-3 p-4">
                        <div>
                            <label className={labelCls}>Tên mẫu</label>
                            <input
                                className={inputCls}
                                value={form.name}
                                onChange={e => setForm(t => ({ ...t, name: e.target.value }))}
                                placeholder="VD: Mẫu thông báo nghỉ buổi học"
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Loại tin nhắn</label>
                            <select
                                className={inputCls}
                                value={form.messageType}
                                onChange={e => setForm(t => ({ ...t, messageType: e.target.value }))}
                            >
                                {Object.entries(MESSAGE_TYPE_LABELS).map(([v, l]) => (
                                    <option key={v} value={v}>{l}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Nội dung mẫu</label>
                            <textarea
                                rows="5"
                                className={`${inputCls} resize-y`}
                                value={form.content}
                                onChange={e => setForm(t => ({ ...t, content: e.target.value }))}
                                placeholder="Nội dung tin nhắn..."
                            />
                            <p className="text-xs text-[var(--text-secondary)] mt-1 mb-1">Chèn biến động — sẽ được thay bằng dữ liệu riêng của từng học sinh khi gửi:</p>
                            <VariableChips onInsert={tok => setForm(t => ({ ...t, content: (t.content || '') + tok }))} />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-300 text-xs font-medium text-gray-700 cursor-pointer w-max">
                                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                                        <circle cx="8.5" cy="8.5" r="1.5" />
                                        <polyline points="21 15 16 10 5 21" />
                                    </svg>
                                    <span>Đính kèm ảnh mẫu</span>
                                    <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handlePickImage} className="hidden" />
                                </label>
                                <span className="text-[11px] text-gray-400">JPG, PNG, WEBP, GIF (≤ 5 MB)</span>
                            </div>
                            {form.imageDataUrl && (
                                <div className="flex items-center gap-2.5 p-2 rounded-lg border border-gray-200 bg-gray-50">
                                    <img src={form.imageDataUrl} alt={form.imageName} className="w-14 h-14 rounded object-cover border border-gray-200 shrink-0" />
                                    <span className="text-xs text-gray-700 truncate flex-1">{form.imageName || 'image.jpg'}</span>
                                    <button
                                        type="button"
                                        onClick={() => setForm(prev => ({ ...prev, imageDataUrl: '', imageName: '' }))}
                                        className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs border border-rose-200 cursor-pointer"
                                    >
                                        Xóa
                                    </button>
                                </div>
                            )}
                        </div>
                        <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
                            {form._id && (
                                <button
                                    type="button"
                                    onClick={() => handleDelete(form._id)}
                                    className="px-4 py-2 rounded bg-red-600 text-white text-sm cursor-pointer border-none hover:bg-red-700"
                                >
                                    Xóa
                                </button>
                            )}
                            <button
                                onClick={handleSave}
                                className="px-4 py-2 rounded bg-[var(--main_d)] text-white text-sm font-medium cursor-pointer border-none hover:bg-[var(--main_b)]"
                            >
                                Lưu mẫu
                            </button>
                        </div>
                    </div>
                )}
            />
        </>
    );
}
