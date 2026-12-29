'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Noti from '@/components/(features)/(noti)/noti';

const ACTION_LABELS = {
    sendMessage: 'Gửi tin nhắn',
    addFriend: 'Gửi kết bạn',
    findUid: 'Tìm UID',
    checkFriend: 'Kiểm tra bạn',
};

function fmtDateTime(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('vi-VN', { hour12: false });
}

export default function QueuePanel() {
    const [loading, setLoading] = useState(true);
    const [savingSettings, setSavingSettings] = useState(false);
    const [updatingJobId, setUpdatingJobId] = useState('');
    const [deletingJobId, setDeletingJobId] = useState('');
    const [sendingKey, setSendingKey] = useState('');
    const [jobs, setJobs] = useState([]);
    const [careQueues, setCareQueues] = useState([]);
    const [reportQueues, setReportQueues] = useState([]);
    const [jobDelays, setJobDelays] = useState({});
    const [settingsForm, setSettingsForm] = useState({
        staggerMinMin: 3,
        staggerMaxMin: 5,
        hourlyLimit: 30,
        rateLimitPerMinute: 10,
        minDelaySec: 2,
    });
    const [noti, setNoti] = useState({ open: false, status: true, mes: '' });
    const showNoti = (status, mes) => setNoti({ open: true, status, mes });

    const fetchQueue = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const res = await fetch('/api/zalo/queue', { cache: 'no-store' });
            const json = await res.json();
            if (json.success && json.data) {
                const { settings, jobs: jList = [], careQueues: cList = [], reportQueues: rList = [] } = json.data;
                setJobs(jList);
                setCareQueues(cList);
                setReportQueues(rList);
                if (!silent && settings) {
                    setSettingsForm(settings);
                }
                setJobDelays(prev => {
                    const next = { ...prev };
                    jList.forEach(j => {
                        if (next[j._id] === undefined) next[j._id] = j.delayMinutes || 2;
                    });
                    return next;
                });
            }
        } catch (err) {
            if (!silent) showNoti(false, err?.message || 'Lỗi tải hàng chờ gửi tin.');
        } finally {
            if (!silent) setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchQueue(false);
        const timer = setInterval(() => fetchQueue(true), 15000);
        return () => clearInterval(timer);
    }, [fetchQueue]);

    const handleSaveSettings = async (e) => {
        e.preventDefault();
        setSavingSettings(true);
        try {
            const res = await fetch('/api/zalo/queue', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(settingsForm),
            });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || (json.success ? 'Đã lưu cấu hình.' : 'Lưu thất bại.'));
            if (json.success && json.data) setSettingsForm(json.data);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi kết nối khi lưu cấu hình.');
        } finally {
            setSavingSettings(false);
        }
    };

    const handleUpdateJobDelay = async (jobId) => {
        const delayMinutes = Number(jobDelays[jobId]) || 2;
        setUpdatingJobId(jobId);
        try {
            const res = await fetch('/api/zalo/queue', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jobId, delayMinutes }),
            });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || (json.success ? 'Đã cập nhật thời gian chờ.' : 'Cập nhật thất bại.'));
            if (json.success) await fetchQueue(true);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi cập nhật thời gian chờ.');
        } finally {
            setUpdatingJobId('');
        }
    };

    const handleDeleteJob = async (job) => {
        if (!confirm(`Bạn có chắc muốn hủy lịch trình "${job.jobName}"?`)) return;
        setDeletingJobId(job._id);
        try {
            const res = await fetch(`/api/zalo/queue?jobId=${job._id}`, { method: 'DELETE' });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || (json.success ? 'Đã hủy lịch trình.' : 'Hủy thất bại.'));
            if (json.success) await fetchQueue(true);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi hủy lịch trình.');
        } finally {
            setDeletingJobId('');
        }
    };

    const handleSendNowCare = async (careQueueId, studentId = null) => {
        const key = `care:${careQueueId}:${studentId || 'next'}`;
        setSendingKey(key);
        try {
            const res = await fetch('/api/zalo/queue', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'care', careQueueId, studentId }),
            });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || (json.success ? 'Đã gửi ngay.' : 'Gửi thất bại.'));
            await fetchQueue(true);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi kết nối khi gửi ngay.');
        } finally {
            setSendingKey('');
        }
    };

    const handleSendNowJob = async (jobId, taskId = null) => {
        const key = `job:${jobId}:${taskId || 'next'}`;
        setSendingKey(key);
        try {
            const res = await fetch('/api/zalo/queue', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'job', jobId, taskId }),
            });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || (json.success ? 'Đã gửi ngay.' : 'Gửi thất bại.'));
            await fetchQueue(true);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi kết nối khi gửi ngay.');
        } finally {
            setSendingKey('');
        }
    };

    const handleDeleteCareQueue = async (c) => {
        if (!confirm(`Bạn có chắc muốn hủy hàng chờ thông báo nghỉ lớp "${c.courseCode}" (${c.pendingCount} tin)?`)) return;
        setDeletingJobId(c._id);
        try {
            const res = await fetch(`/api/zalo/queue?careQueueId=${c._id}`, { method: 'DELETE' });
            const json = await res.json();
            showNoti(Boolean(json.success), json.message || (json.success ? 'Đã hủy hàng chờ.' : 'Hủy thất bại.'));
            if (json.success) await fetchQueue(true);
        } catch (err) {
            showNoti(false, err?.message || 'Lỗi hủy hàng chờ.');
        } finally {
            setDeletingJobId('');
        }
    };

    const totalPendingMsgs =
        jobs.reduce((acc, j) => acc + (j.pendingCount || 0), 0) +
        careQueues.reduce((acc, c) => acc + (c.pendingCount || 0), 0) +
        reportQueues.reduce((acc, r) => acc + (r.pendingCount || 0), 0);

    const nextDates = [
        ...jobs.map(j => j.nextScheduledFor),
        ...careQueues.map(c => c.queueResumeAt),
        ...reportQueues.map(r => r.queueResumeAt),
    ].filter(Boolean).map(d => new Date(d).getTime()).filter(t => !Number.isNaN(t));
    const earliestNext = nextDates.length > 0 ? new Date(Math.min(...nextDates)) : null;

    return (
        <div className="flex flex-col gap-3 flex-1">
            {/* Persistent notice + KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-white rounded-xl border border-[var(--border-color)] p-4 shadow-2xs">
                    <p className="text-xs text-gray-500 font-medium">Lịch trình đang chạy</p>
                    <p className="text-2xl font-bold text-gray-900 mt-1">{jobs.length + careQueues.length + reportQueues.length}</p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">Lưu bền vững trên MongoDB (F5 không mất)</p>
                </div>
                <div className="bg-white rounded-xl border border-[var(--border-color)] p-4 shadow-2xs">
                    <p className="text-xs text-gray-500 font-medium">Tin nhắn đang chờ gửi</p>
                    <p className="text-2xl font-bold text-[var(--main_d)] mt-1">{totalPendingMsgs}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Tự động cập nhật mỗi 15 giây</p>
                </div>
                <div className="bg-white rounded-xl border border-[var(--border-color)] p-4 shadow-2xs">
                    <p className="text-xs text-gray-500 font-medium">Lần gửi kế tiếp dự kiến</p>
                    <p className="text-sm font-bold text-gray-900 mt-2">{earliestNext ? fmtDateTime(earliestNext) : 'Không có tin chờ'}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">Scheduler chạy nền mỗi 60 giây</p>
                </div>
            </div>

            {/* Global Delay Settings */}
            <form onSubmit={handleSaveSettings} className="bg-white rounded-xl border border-[var(--border-color)] p-4 shadow-2xs flex flex-col gap-3">
                <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-gray-100">
                    <div>
                        <h5 className="text-sm font-semibold text-gray-900">Cấu hình thời gian chờ mỗi tin nhắn</h5>
                        <p className="text-xs text-gray-500 mt-0.5">
                            Áp dụng chung cho Chăm sóc lớp học, Báo cáo học vụ và giới hạn bảo vệ Zalo Web.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => fetchQueue(false)}
                            className="px-3 py-1.5 rounded-lg bg-white hover:bg-gray-50 border border-gray-300 text-xs font-medium text-gray-700 cursor-pointer"
                        >
                            Tải lại
                        </button>
                        <button
                            type="submit"
                            disabled={savingSettings}
                            className="px-4 py-1.5 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-semibold border-none cursor-pointer disabled:opacity-50"
                        >
                            {savingSettings ? 'Đang lưu...' : 'Lưu cấu hình chờ'}
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                    <div className="flex flex-col gap-1">
                        <label className="text-gray-600 font-medium">Chờ tối thiểu (phút)</label>
                        <input
                            type="number"
                            min={1}
                            max={60}
                            value={settingsForm.staggerMinMin}
                            onChange={e => setSettingsForm(s => ({ ...s, staggerMinMin: Number(e.target.value) || 1 }))}
                            className="px-2.5 py-1.5 border border-gray-300 rounded-lg outline-none focus:border-[var(--main_d)]"
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-gray-600 font-medium">Chờ tối đa (phút)</label>
                        <input
                            type="number"
                            min={settingsForm.staggerMinMin}
                            max={120}
                            value={settingsForm.staggerMaxMin}
                            onChange={e => setSettingsForm(s => ({ ...s, staggerMaxMin: Number(e.target.value) || 1 }))}
                            className="px-2.5 py-1.5 border border-gray-300 rounded-lg outline-none focus:border-[var(--main_d)]"
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-gray-600 font-medium">Tối đa (tin / giờ)</label>
                        <input
                            type="number"
                            min={1}
                            max={60}
                            value={settingsForm.hourlyLimit}
                            onChange={e => setSettingsForm(s => ({ ...s, hourlyLimit: Number(e.target.value) || 1 }))}
                            className="px-2.5 py-1.5 border border-gray-300 rounded-lg outline-none focus:border-[var(--main_d)]"
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-gray-600 font-medium">Zalo Web (tin / phút)</label>
                        <input
                            type="number"
                            min={1}
                            max={30}
                            value={settingsForm.rateLimitPerMinute}
                            onChange={e => setSettingsForm(s => ({ ...s, rateLimitPerMinute: Number(e.target.value) || 1 }))}
                            className="px-2.5 py-1.5 border border-gray-300 rounded-lg outline-none focus:border-[var(--main_d)]"
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-gray-600 font-medium">Nghỉ tối thiểu (giây)</label>
                        <input
                            type="number"
                            min={1}
                            max={60}
                            value={settingsForm.minDelaySec}
                            onChange={e => setSettingsForm(s => ({ ...s, minDelaySec: Number(e.target.value) || 1 }))}
                            className="px-2.5 py-1.5 border border-gray-300 rounded-lg outline-none focus:border-[var(--main_d)]"
                        />
                    </div>
                </div>
            </form>

            {/* Running ScheduledJob Queue */}
            <div className="bg-white rounded-xl border border-[var(--border-color)] p-4 shadow-2xs flex flex-col gap-3">
                <h5 className="text-sm font-semibold text-gray-900 pb-2 border-b border-gray-100">
                    Chiến dịch &amp; lịch gửi đang chạy ({jobs.length})
                </h5>

                {loading ? (
                    <p className="text-xs text-gray-400 italic py-6 text-center">Đang tải danh sách hàng chờ...</p>
                ) : jobs.length === 0 ? (
                    <p className="text-xs text-gray-400 italic py-6 text-center">Hiện không có chiến dịch nào đang chờ gửi.</p>
                ) : (
                    <div className="flex flex-col gap-3">
                        {jobs.map(job => {
                            const { total = 0, completed = 0, failed = 0 } = job.statistics || {};
                            const done = completed + failed;
                            const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
                            return (
                                <div key={job._id} className="border border-gray-200 rounded-lg p-3.5 flex flex-col gap-2.5 bg-gray-50/50">
                                    <div className="flex items-start justify-between flex-wrap gap-2">
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h6 className="text-sm font-semibold text-gray-900">{job.jobName}</h6>
                                                <span className="px-2 py-0.5 rounded bg-blue-50 text-[var(--main_d)] text-[11px] font-medium">
                                                    {ACTION_LABELS[job.actionType] || job.actionType}
                                                </span>
                                                {job.hasImage && (
                                                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[11px] font-medium">Có ảnh</span>
                                                )}
                                            </div>
                                            <p className="text-xs text-gray-500 mt-0.5">
                                                Tài khoản: <strong>{job.zaloAccount?.name || '—'}</strong> • Người tạo: {job.createdBy?.name || '—'} • Kế tiếp: <strong>{fmtDateTime(job.nextScheduledFor)}</strong>
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap">
                                            <label className="flex items-center gap-1.5 text-xs text-gray-600 bg-white border border-gray-300 rounded-lg px-2 py-1">
                                                <span>Chờ:</span>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={120}
                                                    value={jobDelays[job._id] ?? job.delayMinutes}
                                                    onChange={e => setJobDelays(p => ({ ...p, [job._id]: Number(e.target.value) || 1 }))}
                                                    className="w-12 text-center border-none outline-none font-semibold text-gray-800"
                                                />
                                                <span>phút/tin</span>
                                            </label>
                                            <button
                                                type="button"
                                                disabled={updatingJobId === job._id}
                                                onClick={() => handleUpdateJobDelay(job._id)}
                                                className="px-2.5 py-1.5 rounded-lg bg-[var(--main_d)] hover:bg-[var(--main_b)] text-white text-xs font-medium border-none cursor-pointer disabled:opacity-50"
                                            >
                                                {updatingJobId === job._id ? 'Đang cập nhật...' : 'Áp dụng'}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={deletingJobId === job._id}
                                                onClick={() => handleDeleteJob(job)}
                                                className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-medium cursor-pointer disabled:opacity-50"
                                            >
                                                {deletingJobId === job._id ? 'Đang hủy...' : 'Hủy lịch'}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <div className="w-full h-2 rounded-full bg-gray-200 overflow-hidden flex">
                                            <div className="h-full bg-emerald-500" style={{ width: `${total > 0 ? (completed / total) * 100 : 0}%` }} />
                                            <div className="h-full bg-rose-500" style={{ width: `${total > 0 ? (failed / total) * 100 : 0}%` }} />
                                        </div>
                                        <div className="flex items-center justify-between text-[11px] text-gray-600">
                                            <span>Tiến độ: <strong>{done}/{total}</strong> ({pct}%) • Thành công: <strong className="text-emerald-700">{completed}</strong> • Lỗi: <strong className="text-rose-600">{failed}</strong></span>
                                            <span>Còn chờ: <strong>{job.pendingCount}</strong> tin</span>
                                        </div>
                                    </div>

                                    {Array.isArray(job.nextRecipients) && job.nextRecipients.length > 0 && (
                                        <div className="mt-1 border border-gray-200 rounded-lg bg-white overflow-hidden">
                                            <div className="px-2.5 py-1.5 bg-gray-50 border-b border-gray-200 text-[11px] font-medium text-gray-600 flex items-center justify-between">
                                                <span>Danh sách tin đang chờ ({job.nextRecipients.length}{job.pendingCount > job.nextRecipients.length ? `/${job.pendingCount}` : ''})</span>
                                                <span className="text-gray-400">Chủ động chọn tin để gửi ngay</span>
                                            </div>
                                            <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                                                {job.nextRecipients.map(r => {
                                                    const key = `job:${job._id}:${r._id}`;
                                                    const isSending = sendingKey === key;
                                                    return (
                                                        <div key={r._id} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs hover:bg-blue-50/40">
                                                            <div className="min-w-0 flex-1">
                                                                <span className="font-medium text-gray-800">{r.name || 'Không tên'}</span>
                                                                <span className="text-gray-500 ml-1.5">{r.phone}</span>
                                                            </div>
                                                            <span className="text-[11px] text-gray-400 shrink-0 hidden sm:inline">{fmtDateTime(r.scheduledFor)}</span>
                                                            <button
                                                                type="button"
                                                                disabled={!!sendingKey}
                                                                onClick={() => handleSendNowJob(job._id, r._id)}
                                                                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium border-none cursor-pointer disabled:opacity-50 shrink-0"
                                                            >
                                                                {isSending ? 'Đang gửi...' : 'Gửi ngay'}
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Care & Report Pending Queues */}
            <div className="bg-white rounded-xl border border-[var(--border-color)] p-4 shadow-2xs flex flex-col gap-3">
                <h5 className="text-sm font-semibold text-gray-900 pb-2 border-b border-gray-100">
                    Hàng chờ thông báo nghỉ &amp; báo cáo học vụ ({careQueues.length + reportQueues.length})
                </h5>
                {loading ? (
                    <p className="text-xs text-gray-400 italic py-4 text-center">Đang tải...</p>
                ) : careQueues.length === 0 && reportQueues.length === 0 ? (
                    <p className="text-xs text-gray-400 italic py-4 text-center">Hiện không có thông báo nghỉ hoặc báo cáo học vụ nào đang chờ gửi.</p>
                ) : (
                    <div className="flex flex-col gap-2.5 text-xs">
                        {careQueues.map(c => (
                            <div key={c._id} className="p-3 rounded-lg border border-amber-200 bg-amber-50/40 flex flex-col gap-2">
                                <div className="flex items-start justify-between gap-2 flex-wrap">
                                    <div>
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <p className="font-semibold text-gray-800">Thông báo nghỉ — {c.courseCode}</p>
                                            {c.hasImage && (
                                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-medium">Có ảnh</span>
                                            )}
                                        </div>
                                        <p className="text-gray-500 mt-0.5">Zalo: {c.zaloName || '—'} • Tiếp tục: <strong>{fmtDateTime(c.queueResumeAt)}</strong></p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-semibold">{c.pendingCount} tin</span>
                                        <button
                                            type="button"
                                            disabled={deletingJobId === c._id}
                                            onClick={() => handleDeleteCareQueue(c)}
                                            className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                                        >
                                            {deletingJobId === c._id ? 'Đang hủy...' : 'Hủy tất cả'}
                                        </button>
                                    </div>
                                </div>
                                {Array.isArray(c.nextRecipients) && c.nextRecipients.length > 0 && (
                                    <div className="border border-amber-200/80 rounded-lg bg-white overflow-hidden">
                                        <div className="px-2.5 py-1.5 bg-amber-50/60 border-b border-amber-100 text-[11px] font-medium text-amber-900 flex items-center justify-between">
                                            <span>Danh sách tin đang chờ ({c.nextRecipients.length}{c.pendingCount > c.nextRecipients.length ? `/${c.pendingCount}` : ''})</span>
                                            <span className="text-amber-700/70">Chủ động chọn tin để gửi ngay</span>
                                        </div>
                                        <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                                            {c.nextRecipients.map((r, idx) => {
                                                const key = `care:${c._id}:${r.ID || idx}`;
                                                const isSending = sendingKey === key;
                                                return (
                                                    <div key={`${r.ID || idx}`} className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-amber-50/40">
                                                        <div className="min-w-0 flex-1">
                                                            <span className="font-medium text-gray-800">{r.name || 'Không tên'}</span>
                                                            <span className="text-gray-500 ml-1.5">{r.phone}</span>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={!!sendingKey}
                                                            onClick={() => handleSendNowCare(c._id, r.ID || null)}
                                                            className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium border-none cursor-pointer disabled:opacity-50 shrink-0"
                                                        >
                                                            {isSending ? 'Đang gửi...' : 'Gửi ngay'}
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                        {reportQueues.map(r => (
                            <div key={r._id} className="p-3 rounded-lg border border-blue-200 bg-blue-50/50 flex items-center justify-between">
                                <div>
                                    <p className="font-semibold text-gray-800">Báo cáo — {r.name}</p>
                                    <p className="text-gray-500">Zalo: {r.zaloName || '—'} • Tiếp tục: <strong>{fmtDateTime(r.queueResumeAt)}</strong></p>
                                </div>
                                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-900 font-semibold">{r.pendingCount} tin</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <Noti open={noti.open} onClose={() => setNoti(p => ({ ...p, open: false }))} status={noti.status} mes={noti.mes} />
        </div>
    );
}
