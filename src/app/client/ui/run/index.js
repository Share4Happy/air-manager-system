'use client';

// Import thêm các hook và action mới
import React, { useState, useEffect, useMemo, useRef, useActionState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { createScheduleAction } from '@/app/actions/schedule.actions';
import { updateCustomerStatusAction, assignRoleToCustomersAction } from '@/app/actions/customer.actions'; // THAY ĐỔI: Import action mới
import FlexiblePopup from '@/components/(features)/(popup)/popup_right';
import Noti from '@/components/(features)/(noti)/noti';
import AlertPopup from '@/components/(features)/(noti)/alert';
import Menu from '@/components/(ui)/(button)/menu';
import Loading from '@/components/(ui)/(loading)/loading';
import { Svg_Send } from '@/components/(icon)/svg';
// Component SubmitButton không đổi
function SubmitButton({ text = 'Xác nhận', disabled = false }) {
    const { pending } = useFormStatus();
    return (
        <button type="submit" disabled={pending || disabled} className='px-3 py-2 rounded bg-[var(--main_d)] text-white flex items-center gap-2 justify-center whitespace-nowrap border-none cursor-pointer transition-all duration-200 hover:bg-[var(--main_b)]'>
            <h5>{text}</h5>
        </button>
    );
}

// Component ProgressPopup không đổi
function ProgressPopup({ open, progress, onBackdropClick }) {
    if (!open) return null;
    const successPercent = progress.total > 0 ? (progress.success / progress.total) * 100 : 0;
    const failedPercent = progress.total > 0 ? (progress.failed / progress.total) * 100 : 0;
    return (
        <div className={'fixed inset-0 bg-black/40 flex justify-center items-center z-[1001]'} onClick={onBackdropClick}>
            <div className={'bg-white p-6 rounded-lg w-[90%] max-w-[450px] shadow-[0_4px_15px_rgba(0,0,0,0.1)] flex flex-col gap-3'} onClick={(e) => e.stopPropagation()}>
                <h5>Đang xử lý hàng loạt...</h5>
                <div className={'flex justify-between'}>
                    <h6>Hoàn thành: {progress.success + progress.failed}/{progress.total}</h6>
                    <h6>Thành công: <span className='text-[var(--green)]'>{progress.success}</span> - Thất bại: <span className='text-[var(--red)]'>{progress.failed}</span></h6>
                </div>
                <div className={'w-full h-3 bg-[#eee] rounded-full flex overflow-hidden'}>
                    <div className='h-full bg-green-500 transition-all duration-300' style={{ width: `${successPercent}%` }}></div>
                    <div className='h-full bg-red-500 transition-all duration-300' style={{ width: `${failedPercent}%` }}></div>
                </div>
                <h6>Vui lòng không tắt trang trong khi tiến trình đang chạy.</h6>
            </div>
        </div>
    );
}


// Component MessageEditor không đổi
function MessageEditor({ value, onChange, variants }) {
    const [suggestions, setSuggestions] = useState([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const textareaRef = useRef(null);
    const triggerIndexRef = useRef(0);
    const allVariants = useMemo(() => {
        const staticVariants = [
            { _id: 'static_student', name: 'namestudent', description: 'Tên của học sinh/khách hàng.' },
            { _id: 'static_parent', name: 'nameparents', description: 'Tên phụ huynh.' }
        ];
        return [...staticVariants, ...variants];
    }, [variants]);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (textareaRef.current && !textareaRef.current.contains(event.target)) {
                setShowSuggestions(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleTextChange = (e) => {
        const text = e.target.value;
        onChange(text);
        const cursorPosition = e.target.selectionStart;
        const lastBraceIndex = text.lastIndexOf('{', cursorPosition - 1);
        if (lastBraceIndex !== -1 && !text.substring(lastBraceIndex + 1, cursorPosition).includes('}') && !text.substring(lastBraceIndex + 1, cursorPosition).includes(' ')) {
            const query = text.substring(lastBraceIndex + 1, cursorPosition);
            setSuggestions(allVariants.filter(v => v.name.toLowerCase().startsWith(query.toLowerCase())));
            setShowSuggestions(true);
            triggerIndexRef.current = lastBraceIndex;
        } else {
            setShowSuggestions(false);
        }
    };

    const handleSuggestionClick = (variantName) => {
        const text = value;
        const cursorPosition = textareaRef.current.selectionStart;
        const textBefore = text.substring(0, triggerIndexRef.current);
        const textAfter = text.substring(cursorPosition);
        const newText = `${textBefore}{${variantName}}${textAfter}`;
        onChange(newText);
        setShowSuggestions(false);
        setTimeout(() => {
            const newCursorPos = textBefore.length + variantName.length + 2;
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
        }, 0);
    };

    return (
        <div className={'relative w-full'}>
            <textarea name="messageTemplate" className='input scroll w-[calc(100%-24px)]' rows="8" placeholder="Nhập nội dung tin nhắn..." value={value} onChange={handleTextChange} ref={textareaRef} />
            {showSuggestions && suggestions.length > 0 && (
                <div className={'absolute bg-white border border-[#ddd] rounded-md shadow-[0_4px_12px_rgba(0,0,0,0.1)] max-h-[200px] overflow-y-auto z-10 w-full mt-1'}>
                    {suggestions.map(variant => (
                        <div key={variant._id} className={'p-[8px_12px] cursor-pointer border-b border-[#f0f0f0] last:border-b-0 hover:bg-[#f8f9fa]'} onMouseDown={(e) => e.preventDefault()} onClick={() => handleSuggestionClick(variant.name)}>
                            <h6>{variant.name}</h6>
                            <p>{variant.description}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// THAY ĐỔI: Thêm prop `users`
function ActionForm({ onSubmitAction, selectedCustomers, onClose, currentType, labels, variants, users }) {
    const [actionType, setActionType] = useState('sendMessage');
    const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
    const [isLabelMenuOpen, setIsLabelMenuOpen] = useState(false);
    const [isUserMenuOpen, setIsUserMenuOpen] = useState(false); // THAY ĐỔI: State cho menu user
    const [actionsPerHour, setActionsPerHour] = useState(30);
    const [estimatedTime, setEstimatedTime] = useState('');
    const [messageContent, setMessageContent] = useState('');
    const [imageDataUrl, setImageDataUrl] = useState('');
    const [imageName, setImageName] = useState('');
    const [selectedLabelTitle, setSelectedLabelTitle] = useState('Chọn chiến dịch có sẵn');
    const [selectedUserId, setSelectedUserId] = useState(''); // THAY ĐỔI: State cho userId được chọn
    const [selectedUserName, setSelectedUserName] = useState('Chọn người phụ trách'); // THAY ĐỔI: State cho tên user được chọn
    const totalCustomers = selectedCustomers.size;

    const actionOptions = useMemo(() => {
        const baseActions = [
            { value: 'sendMessage', name: 'Gửi tin nhắn Zalo' },
            { value: 'assignRole', name: 'Gán người phụ trách' },
            { value: 'addFriend', name: 'Gửi kết bạn' },
        ];
        const customerActions = [
            { value: 4, name: 'Chuyển trạng thái: Đang chăm sóc' },
            { value: 2, name: 'Chuyển trạng thái: Không quan tâm' },
            { value: 3, name: 'Chuyển trạng thái: Chăm sóc sau' }
        ];
        return !currentType ? [...baseActions, ...customerActions] : baseActions;
    }, [currentType]);

    const isScheduleAction = useMemo(() => ['sendMessage', 'addFriend'].includes(actionType), [actionType]);
    const isAssignAction = useMemo(() => actionType === 'assignRole', [actionType]); // THAY ĐỔI: check action mới
    const selectedActionName = useMemo(() => actionOptions.find(opt => opt.value === actionType)?.name, [actionType, actionOptions]);
    const customersArray = useMemo(() => Array.from(selectedCustomers.values()).map(c => ({ _id: c._id, name: c.name, phone: c.phone, uid: c.uid })), [selectedCustomers]);

    // formatDuration không đổi
    function formatDuration(ms) {
        if (ms <= 0) return '~ 0 phút';
        const totalMinutes = Math.ceil(ms / 60000);
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        let result = '~ ';
        if (hours > 0) result += `${hours} giờ `;
        if (minutes > 0) result += `${minutes} phút`;
        return result.trim();
    }

    useEffect(() => {
        if (isScheduleAction && totalCustomers > 0 && actionsPerHour > 0) {
            const durationMs = (totalCustomers / actionsPerHour) * 3600 * 1000;
            setEstimatedTime(formatDuration(durationMs));
        }
    }, [totalCustomers, actionsPerHour, isScheduleAction]);

    const handleSelectLabel = (label) => {
        setMessageContent(label.content);
        setSelectedLabelTitle(label.title);
        setIsLabelMenuOpen(false);
    };

    // THAY ĐỔI: Hàm xử lý chọn user
    const handleSelectUser = (user) => {
        setSelectedUserId(user._id);
        setSelectedUserName(user.name);
        setIsUserMenuOpen(false);
    };

    const handlePickImage = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
            alert('Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            alert('Kích thước ảnh tối đa là 5 MB.');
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

    const handleSubmit = (event) => {
        event.preventDefault();
        // THAY ĐỔI: Validation cho hành động gán
        if (isAssignAction && !selectedUserId) {
            alert('Vui lòng chọn một người để gán.');
            return;
        }
        if (actionType === 'sendMessage' && !messageContent.trim() && !imageDataUrl) {
            alert('Vui lòng nhập nội dung tin nhắn hoặc đính kèm ảnh.');
            return;
        }
        const formData = new FormData(event.target);
        if (actionType === 'sendMessage' && imageDataUrl) {
            formData.set('imageDataUrl', imageDataUrl);
            formData.set('imageName', imageName);
        }
        onSubmitAction(formData);
    };

    // THAY ĐỔI: check disable nút submit
    const isSubmitDisabled = isAssignAction && !selectedUserId;

    return (
        <form onSubmit={handleSubmit} className={'flex flex-col gap-4 p-4 h-[calc(100%-32px)] overflow-y-auto'}>
            <input type="hidden" name="actionType" value={actionType} />
            <input type="hidden" name="selectedCustomersJSON" value={JSON.stringify(customersArray)} />
            {/* THAY ĐỔI: Thêm input ẩn cho userId */}
            {isAssignAction && <input type="hidden" name="userId" value={selectedUserId} />}

            <div className={'flex flex-col gap-1.5'}><label>Hành động</label><Menu isOpen={isActionMenuOpen} onOpenChange={setIsActionMenuOpen} customButton={<div className='input text-sm font-normal text-[var(--text-primary)]'>{selectedActionName}</div>} menuItems={<div className={`${'p-2 mt-1 rounded-md bg-[var(--bg-primary)] border border-[var(--border-color)] flex flex-col max-h-[200px]'} scroll`}>{actionOptions.map(opt => <p key={opt.value} className='text-sm font-normal text-[var(--text-primary)]' onClick={() => { setActionType(opt.value); setIsActionMenuOpen(false); }}>{opt.name}</p>)}</div>} menuPosition="bottom" /></div>

            {/* THAY ĐỔI: Hiển thị Menu chọn user */}
            {isAssignAction && (
                <div className={'flex flex-col gap-1.5'}>
                    <label>Chọn người phụ trách</label>
                    <Menu
                        isOpen={isUserMenuOpen}
                        onOpenChange={setIsUserMenuOpen}
                        customButton={<div className='input text-sm font-normal text-[var(--text-primary)]'>{selectedUserName}</div>}
                        menuItems={
                            <div className={`${'p-2 mt-1 rounded-md bg-[var(--bg-primary)] border border-[var(--border-color)] flex flex-col max-h-[200px]'} scroll`}>
                                {users.map(user => (
                                    <p key={user._id} className='text-sm font-normal text-[var(--text-primary)]' onClick={() => handleSelectUser(user)}>
                                        {user.name} ({user.email})
                                    </p>
                                ))}
                            </div>
                        }
                        menuPosition="bottom"
                    />
                </div>
            )}

            {isScheduleAction && (
                <>
                    <div className={'flex flex-col gap-1.5'}><label>Tên lịch trình</label><input name="jobName" className='px-3 py-2.5 border border-gray-200 rounded bg-white text-sm outline-none text-gray-700 resize-none' placeholder={`Ví dụ: Gửi tin tháng ${new Date().getMonth() + 1}`} required /></div>
                    {['sendMessage', 'addFriend'].includes(actionType) && (
                        <>
                            <div className={'flex flex-col gap-1.5'}><label>Chọn chiến dịch (Tùy chọn)</label><Menu isOpen={isLabelMenuOpen} onOpenChange={setIsLabelMenuOpen} customButton={<div className='input text-sm font-normal text-[var(--text-primary)]'>{selectedLabelTitle}</div>} menuItems={<div className={`${'p-2 mt-1 rounded-md bg-[var(--bg-primary)] border border-[var(--border-color)] flex flex-col max-h-[200px]'} scroll`}>{labels.map(l => <p key={l._id} className='text-sm font-normal text-[var(--text-primary)]' onClick={() => handleSelectLabel(l)}>{l.title}</p>)}</div>} menuPosition="bottom" /></div>
                            <div className={'flex flex-col gap-1.5'}><label>Nội dung tin nhắn {imageDataUrl && <span className='text-xs text-gray-400 font-normal'>(chú thích ảnh, tùy chọn)</span>}</label><MessageEditor value={messageContent} onChange={setMessageContent} variants={variants} /></div>
                            {actionType === 'sendMessage' && (
                                <div className='flex flex-col gap-1.5'>
                                    <div className='flex items-center justify-between gap-2'>
                                        <label className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-300 text-xs font-medium text-gray-700 cursor-pointer w-max'>
                                            <svg viewBox='0 0 24 24' className='w-3.5 h-3.5' fill='none' stroke='currentColor' strokeWidth='2'>
                                                <rect x='3' y='3' width='18' height='18' rx='2' ry='2' />
                                                <circle cx='8.5' cy='8.5' r='1.5' />
                                                <polyline points='21 15 16 10 5 21' />
                                            </svg>
                                            <span>Đính kèm ảnh</span>
                                            <input type='file' accept='image/jpeg,image/png,image/webp,image/gif' onChange={handlePickImage} className='hidden' />
                                        </label>
                                        <span className='text-[11px] text-gray-400'>JPG, PNG, WEBP, GIF (≤ 5 MB)</span>
                                    </div>
                                    {imageDataUrl && (
                                        <div className='flex items-center gap-2.5 p-2 rounded-lg border border-gray-200 bg-gray-50'>
                                            <img src={imageDataUrl} alt={imageName} className='w-12 h-12 rounded object-cover border border-gray-200 shrink-0' />
                                            <span className='text-xs text-gray-700 truncate flex-1'>{imageName}</span>
                                            <button
                                                type='button'
                                                onClick={() => { setImageDataUrl(''); setImageName(''); }}
                                                className='px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs border border-rose-200 cursor-pointer'
                                            >
                                                Xóa
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                    <div className={'flex flex-col gap-1.5'}><label>Số lượng gửi / giờ (tối đa 30)</label>
                        <div className={'p-3 bg-[var(--bg-secondary)] rounded-md border border-[var(--border-color)] flex justify-between items-center gap-3'}>
                            <div className={''}><h5 className='font-medium'>Ước tính</h5><h6>Sẽ thực hiện cho <b>{totalCustomers}</b> người, hoàn thành trong <b>{estimatedTime}</b>.</h6><p className='text-[11px] text-gray-500 mt-0.5'>Đồng nhất giới hạn an toàn: tối đa 30 tin/giờ, Zalo Web 10 tin/phút (nghỉ ≥ 2s).</p></div>
                            <div className={'flex items-center gap-1'}><button type="button" className='w-7 h-7 rounded border border-gray-300 bg-white cursor-pointer' onClick={() => setActionsPerHour(p => Math.max(1, p - 5))}><h5>-</h5></button><input type="number" min={1} max={30} className='w-16 text-center px-2 py-1.5 border border-gray-200 rounded bg-white text-sm outline-none text-gray-700' name="actionsPerHour" value={actionsPerHour} onChange={(e) => setActionsPerHour(Math.min(30, Math.max(1, Number(e.target.value) || 1)))} /><button type="button" className='w-7 h-7 rounded border border-gray-300 bg-white cursor-pointer' onClick={() => setActionsPerHour(p => Math.min(30, p + 5))}><h5>+</h5></button></div>
                        </div>
                    </div>
                </>
            )}
            <div className={'flex justify-end gap-2 pt-4 border-t border-[var(--border-color)]'}>
                <button type="button" className='px-3 py-2 rounded bg-gray-200 flex items-center gap-2 justify-center cursor-pointer border-none transition-all duration-200 hover:bg-gray-100' onClick={onClose}><h5>Hủy</h5></button>
                <SubmitButton disabled={isSubmitDisabled} />
            </div>
        </form>
    );
}

// THAY ĐỔI: Thêm prop `users`
export default function BulkActions({ selectedCustomers, onActionComplete, labels = [], variants = [], users = [] }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const currentType = searchParams.get('type');
    const [isPopupOpen, setIsPopupOpen] = useState(false);
    const [notification, setNotification] = useState({ open: false, status: true, mes: '' });
    const [isProcessing, setIsProcessing] = useState(false);
    const [progress, setProgress] = useState({ success: 0, failed: 0, total: 0 });
    const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
    const stopSignal = useRef(false);

    const [isTransitionPending, startTransition] = useTransition();

    // Action state cho Lịch trình
    const [scheduleState, scheduleAction] = useActionState(createScheduleAction, { success: null, message: null, error: null });
    // THAY ĐỔI: Action state cho Gán người phụ trách
    const [assignState, assignAction] = useActionState(assignRoleToCustomersAction, { success: null, message: null, error: null });

    // Gộp trạng thái pending từ các action
    const isAnyActionPending = isTransitionPending || (scheduleState.success === null && isTransitionPending) || (assignState.success === null && isTransitionPending);


    const onActionCompleteRef = useRef(onActionComplete);
    useEffect(() => {
        onActionCompleteRef.current = onActionComplete;
    }, [onActionComplete]);

    // Effect cho Lịch trình
    useEffect(() => {
        if (scheduleState.success !== null) {
            setNotification({ open: true, status: scheduleState.success, mes: scheduleState.message || scheduleState.error });
            if (scheduleState.success) {
                onActionCompleteRef.current();
                setIsPopupOpen(false);
                router.refresh();
            }
        }
    }, [scheduleState, router]);

    // THAY ĐỔI: Effect cho Gán người phụ trách
    useEffect(() => {
        if (assignState.success !== null) {
            setNotification({ open: true, status: assignState.success, mes: assignState.message || assignState.error });
            if (assignState.success) {
                onActionCompleteRef.current();
                setIsPopupOpen(false);
                router.refresh();
            }
        }
    }, [assignState, router]);

    const startProcessing = async (formData) => {
        // ... (hàm này không đổi)
        const customersArray = JSON.parse(formData.get('selectedCustomersJSON'));
        const actionType = formData.get('actionType');
        setIsPopupOpen(false);
        setIsProcessing(true);
        stopSignal.current = false;
        let successCount = 0, failedCount = 0;
        setProgress({ success: 0, failed: 0, total: customersArray.length });
        for (let i = 0; i < customersArray.length; i++) {
            if (stopSignal.current) break;
            const customer = customersArray[i];
            const singleFormData = new FormData();
            singleFormData.append('customerId', customer._id);
            singleFormData.append('status', actionType);
            const result = await updateCustomerStatusAction(null, singleFormData);
            if (result.success) successCount++; else failedCount++;
            setProgress({ success: successCount, failed: failedCount, total: customersArray.length });
        }
        setIsProcessing(false);
        setNotification({ open: true, status: true, mes: `Hoàn tất! Thành công: ${successCount}, Thất bại: ${failedCount}.` });
        onActionCompleteRef.current();
        router.refresh();
    };

    const handleFormSubmit = (formData) => {
        const actionType = formData.get('actionType');
        startTransition(() => {
            if (['sendMessage', 'addFriend'].includes(actionType)) {
                scheduleAction(formData);
            } else if (actionType === 'assignRole') {
                // THAY ĐỔI: Gọi action mới
                assignAction(formData);
            } else {
                // Hủy transition nếu không phải action server
                startTransition(() => startProcessing(formData));
            }
        });
    };


    const handleStopProcess = () => {
        stopSignal.current = true;
        setIsCancelConfirmOpen(false);
    };

    return (
        <>
            <button
                className="h-9 px-3 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-300 flex items-center gap-2 justify-center cursor-pointer text-xs font-medium text-[var(--text-primary)] transition-all whitespace-nowrap shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => setIsPopupOpen(true)}
                disabled={selectedCustomers.size === 0}
            >
                <Svg_Send w={'var(--font-size-xs)'} h={'var(--font-size-xs)'} c={'var(--text-primary)'} />
                <span>Hành động ({selectedCustomers.size})</span>
            </button>
            <FlexiblePopup
                open={isPopupOpen}
                onClose={() => setIsPopupOpen(false)}
                title="Hành động hàng loạt"
                width="600px"
                renderItemList={() => (
                    <ActionForm
                        onSubmitAction={handleFormSubmit}
                        selectedCustomers={selectedCustomers}
                        onClose={() => setIsPopupOpen(false)}
                        currentType={currentType}
                        labels={labels}
                        variants={variants}
                        users={users} // THAY ĐỔI: Truyền prop users
                    />
                )}
            />
            <ProgressPopup open={isProcessing} progress={progress} onBackdropClick={() => setIsCancelConfirmOpen(true)} />
            <AlertPopup
                open={isCancelConfirmOpen}
                onClose={() => setIsCancelConfirmOpen(false)}
                title="Dừng xử lý hàng loạt?"
                type="warning"
                content={<h5>Bạn có chắc chắn muốn dừng tiến trình? Các hành động đã thực hiện sẽ không được hoàn tác.</h5>}
                actions={
                    <div className='flex gap-2'>
                        <button type="button" onClick={() => setIsCancelConfirmOpen(false)} className='px-3 py-2 rounded bg-gray-200 flex items-center gap-2 justify-center cursor-pointer border-none transition-all duration-200 hover:bg-gray-100'><h5>Tiếp tục chạy</h5></button>
                        <button type="button" onClick={handleStopProcess} className='px-3 py-2 rounded bg-[var(--main_d)] text-white flex items-center gap-2 justify-center whitespace-nowrap border-none cursor-pointer transition-all duration-200 hover:bg-[var(--main_b)]'><h5>Xác nhận Dừng</h5></button>
                    </div>
                }
            />
            {isAnyActionPending && ( // THAY ĐỔI: Dùng biến gộp
                <div className='loadingOverlay'>
                    <Loading content={<h5>Đang gửi yêu cầu...</h5>} />
                </div>
            )}
            <Noti open={notification.open} onClose={() => setNotification(p => ({ ...p, open: false }))} status={notification.status} mes={notification.mes} />
        </>
    );
}