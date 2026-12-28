'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import CenterPopup from '@/components/(features)/(popup)/popup_center';
import Title from '@/components/(features)/(popup)/title';

function isSafeQrDataUri(uri) {
    return typeof uri === 'string' && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(uri);
}

function isSafeHttpsImage(url) {
    return typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(url);
}

export default function QrLoginModal({ open, onClose, onSuccess, showNoti }) {
    const [loadingStart, setLoadingStart] = useState(false);
    const [isPolling, setIsPolling] = useState(false);
    const [qrImage, setQrImage] = useState('');
    const [statusText, setStatusText] = useState('Bấm "Tạo mã QR Zalo" để bắt đầu đăng nhập.');
    const [statusTone, setStatusTone] = useState('neutral'); // neutral | info | warn | ok | err
    const [countdown, setCountdown] = useState(0);
    const [previewUser, setPreviewUser] = useState(null);
    const [showManual, setShowManual] = useState(false);
    const [manualJson, setManualJson] = useState('');
    const [activatingManual, setActivatingManual] = useState(false);

    const stateRef = useRef({ sessionId: '', active: false, pollTimer: null, countdownTimer: null, expiresAtMs: 0 });

    const stopTimers = useCallback((cancelOnServer = false) => {
        const sid = stateRef.current.sessionId;
        stateRef.current.active = false;
        stateRef.current.sessionId = '';
        setIsPolling(false);
        if (stateRef.current.pollTimer) {
            clearTimeout(stateRef.current.pollTimer);
            stateRef.current.pollTimer = null;
        }
        if (stateRef.current.countdownTimer) {
            clearInterval(stateRef.current.countdownTimer);
            stateRef.current.countdownTimer = null;
        }
        if (cancelOnServer && sid) {
            fetch('/api/zalo/web/qr/cancel', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ qrSessionId: sid }),
            }).catch(() => {});
        }
    }, []);

    useEffect(() => {
        if (!open) {
            stopTimers(true);
            setQrImage('');
            setPreviewUser(null);
            setCountdown(0);
            setStatusText('Bấm "Tạo mã QR Zalo" để bắt đầu đăng nhập.');
            setStatusTone('neutral');
        }
        return () => stopTimers(true);
    }, [open, stopTimers]);

    const runPollStep = useCallback(async () => {
        const currentSid = stateRef.current.sessionId;
        if (!stateRef.current.active || !currentSid) return;

        try {
            const res = await fetch('/api/zalo/web/qr/poll', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ qrSessionId: currentSid }),
            });
            const json = await res.json();

            if (!stateRef.current.active || stateRef.current.sessionId !== currentSid) return;

            if (!json.success) {
                stopTimers(false);
                setStatusTone('err');
                setStatusText(`✕ ${json.message || 'Đăng nhập QR thất bại.'}`);
                return;
            }

            const payload = json.data || {};
            if (payload.status === 'poll_busy') {
                stateRef.current.pollTimer = setTimeout(runPollStep, 1200);
                return;
            }
            if (payload.status === 'scanned' || payload.status === 'waiting_confirm') {
                setStatusTone('warn');
                setStatusText(payload.message || 'Đã quét mã QR, vui lòng bấm xác nhận trên điện thoại...');
                if (payload.displayName) {
                    setPreviewUser({
                        name: payload.displayName,
                        avatar: isSafeHttpsImage(payload.avatar) ? payload.avatar : '',
                    });
                }
                stateRef.current.pollTimer = setTimeout(runPollStep, 700);
                return;
            }
            if (payload.status === 'completed') {
                stopTimers(false);
                setCountdown(0);
                setStatusTone('ok');
                setStatusText(`✓ ${payload.message || 'Đăng nhập Zalo Web thành công!'}`);
                showNoti?.(true, payload.message || 'Đăng nhập Zalo Web thành công!');
                setTimeout(() => {
                    onSuccess?.(payload);
                    onClose?.();
                }, 900);
                return;
            }

            setStatusTone('info');
            setStatusText(payload.message || 'Đang chờ quét mã QR trên ứng dụng Zalo...');
            stateRef.current.pollTimer = setTimeout(runPollStep, 900);
        } catch {
            if (stateRef.current.active && stateRef.current.sessionId === currentSid) {
                stateRef.current.pollTimer = setTimeout(runPollStep, 1500);
            }
        }
    }, [onClose, onSuccess, showNoti, stopTimers]);

    const handleStartQr = async () => {
        stopTimers(true);
        setLoadingStart(true);
        setQrImage('');
        setPreviewUser(null);
        setCountdown(0);
        setStatusTone('info');
        setStatusText('Đang kết nối Zalo để tạo mã QR...');

        try {
            const res = await fetch('/api/zalo/web/qr/start', { method: 'POST' });
            const json = await res.json();
            if (!json.success || !json.data?.qrSessionId || !isSafeQrDataUri(json.data?.qrImage)) {
                setStatusTone('err');
                setStatusText(`✕ ${json.message || 'Không thể tạo mã QR Zalo.'}`);
                return;
            }

            const { qrSessionId, qrImage: img, expiresIn = 180 } = json.data;
            setQrImage(img);
            setCountdown(expiresIn);
            setStatusTone('info');
            setStatusText('Đang chờ bạn mở Zalo trên điện thoại để quét mã QR...');

            stateRef.current.sessionId = qrSessionId;
            stateRef.current.active = true;
            stateRef.current.expiresAtMs = Date.now() + expiresIn * 1000;
            setIsPolling(true);

            stateRef.current.countdownTimer = setInterval(() => {
                const left = Math.max(0, Math.ceil((stateRef.current.expiresAtMs - Date.now()) / 1000));
                setCountdown(left);
                if (left <= 0) {
                    stopTimers(true);
                    setStatusTone('err');
                    setStatusText('✕ Mã QR đã hết hạn. Bấm "Tạo lại mã QR" để thử lại.');
                }
            }, 1000);

            stateRef.current.pollTimer = setTimeout(runPollStep, 800);
        } catch (err) {
            setStatusTone('err');
            setStatusText(`✕ Lỗi kết nối máy chủ: ${err?.message || ''}`);
        } finally {
            setLoadingStart(false);
        }
    };

    const handleManualActivate = async () => {
        const raw = manualJson.trim();
        if (!raw) {
            showNoti?.(false, 'Vui lòng dán chuỗi JSON loginInfo.');
            return;
        }
        setActivatingManual(true);
        try {
            const res = await fetch('/api/zalo/web/manual-activate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ loginInfo: raw }),
            });
            const json = await res.json();
            if (!json.success) {
                showNoti?.(false, json.message || 'Kích hoạt từ JSON thất bại.');
                return;
            }
            showNoti?.(true, json.message || 'Đã kích hoạt phiên Zalo Web thành công!');
            setManualJson('');
            onSuccess?.(json.data);
            onClose?.();
        } catch (err) {
            showNoti?.(false, err?.message || 'Lỗi kết nối máy chủ.');
        } finally {
            setActivatingManual(false);
        }
    };

    const toneClass = {
        neutral: 'text-gray-600 bg-gray-50 border-gray-200',
        info: 'text-blue-700 bg-blue-50 border-blue-200',
        warn: 'text-amber-800 bg-amber-50 border-amber-200',
        ok: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        err: 'text-rose-700 bg-rose-50 border-rose-200',
    }[statusTone];

    return (
        <CenterPopup open={open} onClose={onClose} size="md">
            <Title content="Đăng nhập Zalo Web bằng mã QR" click={onClose} />
            <div className="p-4 flex flex-col gap-3 max-h-[80vh] overflow-y-auto">
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Khuyến nghị sử dụng <strong>tài khoản Zalo phụ</strong> chuyên dùng gửi thông báo, tránh dùng tài khoản cá nhân chính.
                </div>

                <div className={`p-2.5 rounded-lg border text-xs font-medium ${toneClass}`}>
                    {statusText}
                </div>

                {qrImage && (
                    <div className="flex flex-col items-center gap-2 py-2">
                        <div className="p-2 bg-white border border-gray-200 rounded-lg shadow-xs">
                            <img src={qrImage} alt="Mã QR đăng nhập Zalo" className="w-56 h-56 object-contain" />
                        </div>
                        {countdown > 0 && (
                            <p className="text-xs font-medium text-gray-600">
                                Mã QR còn hiệu lực: <strong className="text-[var(--main_d)]">{countdown}</strong> giây
                            </p>
                        )}
                    </div>
                )}

                {previewUser && (
                    <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-blue-50 border border-blue-200 self-center">
                        {previewUser.avatar ? (
                            <img src={previewUser.avatar} alt={previewUser.name} className="w-9 h-9 rounded-full object-cover border border-white" />
                        ) : (
                            <div className="w-9 h-9 rounded-full bg-blue-200 flex items-center justify-center text-xs font-bold text-blue-800">
                                {previewUser.name.slice(0, 1).toUpperCase()}
                            </div>
                        )}
                        <div className="text-xs">
                            <p className="font-semibold text-gray-800">{previewUser.name}</p>
                            <p className="text-gray-500">Bấm Xác nhận trên điện thoại</p>
                        </div>
                    </div>
                )}

                <div className="flex items-center justify-center gap-2">
                    <button
                        type="button"
                        onClick={handleStartQr}
                        disabled={loadingStart}
                        className="px-4 py-2 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-semibold cursor-pointer border-none disabled:opacity-50"
                    >
                        {loadingStart ? 'Đang tạo mã QR...' : (qrImage ? 'Tạo lại mã QR' : 'Tạo mã QR Zalo')}
                    </button>
                    {isPolling && (
                        <button
                            type="button"
                            onClick={() => {
                                stopTimers(true);
                                setQrImage('');
                                setCountdown(0);
                                setStatusTone('neutral');
                                setStatusText('Đã hủy phiên QR.');
                            }}
                            className="px-3.5 py-2 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium cursor-pointer border border-gray-300"
                        >
                            Hủy phiên QR
                        </button>
                    )}
                </div>

                {/* Manual JSON Fallback */}
                <div className="pt-2 border-t border-gray-200">
                    <button
                        type="button"
                        onClick={() => setShowManual(v => !v)}
                        className="text-xs font-medium text-gray-600 hover:text-[var(--main_d)] bg-transparent border-none cursor-pointer flex items-center gap-1"
                    >
                        <span>{showManual ? '▾' : '▸'}</span>
                        <span>Dự phòng: Dán JSON phiên đăng nhập thủ công (loginInfo)</span>
                    </button>
                    {showManual && (
                        <div className="mt-2 flex flex-col gap-2">
                            <textarea
                                rows={5}
                                value={manualJson}
                                onChange={e => setManualJson(e.target.value)}
                                placeholder='{"zpw_enk":"...","cookies":"zpw_sek=...; ...","imei":"...","data":{...}}'
                                className="w-full p-2.5 border border-gray-300 rounded-lg text-xs font-mono outline-none focus:border-[var(--main_d)] resize-y"
                            />
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={handleManualActivate}
                                    disabled={activatingManual || !manualJson.trim()}
                                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer border-none disabled:opacity-50"
                                >
                                    {activatingManual ? 'Đang kích hoạt...' : 'Kích hoạt từ JSON'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </CenterPopup>
    );
}
