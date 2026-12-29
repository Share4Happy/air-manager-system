import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/config/connectDB';
import ScheduledJob from '@/models/schedule';
import LessonNotify from '@/models/lessonNotify';
import ReportConfig from '@/models/reportConfig';
import ReportSetting from '@/models/reportSetting';
import ZaloAccount from '@/models/zalo';
import '@/models/users';
import '@/models/course';
import { authorize } from '@/utils/authorize';
import { reloadRunningSchedules } from '@/data/actions/reload';
import { sendCareQueueItemNow } from '@/app/actions/lessonCancel.actions';
import { sendScheduledTaskNow } from '@/lib/scheduler/jobs/zalo-campaign.job';

export const dynamic = 'force-dynamic';

export async function GET(req) {
    const auth = await authorize(req, ['Admin', 'Academic', 'Sale']);
    if (!auth.authorized) return auth.response;

    try {
        await connectDB();
        const [settingDoc, zaloWebDoc, jobsRaw, careRaw, reportRaw] = await Promise.all([
            ReportSetting.findOne().lean(),
            ZaloAccount.findOne({ authType: 'zalo_web' })
                .sort({ sessionActivatedAt: -1, createdAt: 1 })
                .select('rateLimitPerMinute minDelayMs')
                .lean(),
            ScheduledJob.find({
                $expr: { $lt: [{ $add: ['$statistics.completed', '$statistics.failed'] }, '$statistics.total'] },
            })
                .populate('zaloAccount', 'name avt phoneMasked sessionStatus')
                .populate('createdBy', 'name')
                .sort({ createdAt: -1 })
                .lean(),
            LessonNotify.find({ 'pendingQueue.0': { $exists: true } })
                .populate('course', 'ID Name')
                .populate('zalo', 'name avt')
                .sort({ queueResumeAt: 1 })
                .lean(),
            ReportConfig.find({ 'pendingQueue.0': { $exists: true } })
                .populate('zaloAccountId', 'name avt')
                .sort({ queueResumeAt: 1 })
                .lean(),
        ]);

        const settings = {
            staggerMinMin: Math.max(1, Number(settingDoc?.staggerMinMin) || 3),
            staggerMaxMin: Math.max(1, Number(settingDoc?.staggerMaxMin) || 5),
            hourlyLimit: Math.max(1, Number(settingDoc?.hourlyLimit) || 30),
            rateLimitPerMinute: Math.max(1, Number(zaloWebDoc?.rateLimitPerMinute) || 10),
            minDelaySec: Math.max(1, Math.round((Number(zaloWebDoc?.minDelayMs) || 2000) / 1000)),
        };

        const jobs = (jobsRaw || []).map(job => {
            const pendingTasks = (job.tasks || []).filter(t => !t.status);
            pendingTasks.sort((a, b) => new Date(a.scheduledFor || 0) - new Date(b.scheduledFor || 0));
            const nextScheduledFor = pendingTasks[0]?.scheduledFor || null;
            const actionsPerHour = Math.max(1, Number(job.config?.actionsPerHour) || 30);
            return {
                _id: String(job._id),
                jobName: job.jobName || 'Chiến dịch',
                actionType: job.actionType,
                actionsPerHour,
                delayMinutes: Math.max(1, Math.round(60 / actionsPerHour)),
                hasImage: Boolean(job.config?.imageDataUrl),
                statistics: job.statistics || { total: 0, completed: 0, failed: 0 },
                pendingCount: pendingTasks.length,
                nextScheduledFor,
                createdAt: job.createdAt,
                zaloAccount: job.zaloAccount ? {
                    _id: String(job.zaloAccount._id),
                    name: job.zaloAccount.name,
                    avt: job.zaloAccount.avt,
                    phoneMasked: job.zaloAccount.phoneMasked,
                    sessionStatus: job.zaloAccount.sessionStatus,
                } : null,
                createdBy: job.createdBy ? { name: job.createdBy.name } : null,
                nextRecipients: pendingTasks.slice(0, 20).map(t => ({
                    _id: String(t._id),
                    name: t.person?.name || '',
                    phone: t.person?.phone || '',
                    scheduledFor: t.scheduledFor,
                })),
            };
        });

        const careQueues = (careRaw || []).map(c => ({
            _id: String(c._id),
            courseCode: c.course?.ID || c.course?.Name || 'Lớp học',
            pendingCount: Array.isArray(c.pendingQueue) ? c.pendingQueue.length : 0,
            hasImage: Boolean(c.pendingImageDataUrl),
            queueResumeAt: c.queueResumeAt,
            zaloName: c.zalo?.name || '',
            nextRecipients: (c.pendingQueue || []).slice(0, 20).map(t => ({
                ID: String(t.ID || ''),
                name: t.name || '',
                phone: t.phone || '',
            })),
        }));

        const reportQueues = (reportRaw || []).map(r => ({
            _id: String(r._id),
            name: r.name || 'Báo cáo học vụ',
            reportType: r.reportType,
            pendingCount: Array.isArray(r.pendingQueue) ? r.pendingQueue.length : 0,
            queueResumeAt: r.queueResumeAt,
            zaloName: r.zaloAccountId?.name || '',
        }));

        return NextResponse.json({
            success: true,
            data: { settings, jobs, careQueues, reportQueues },
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi tải hàng chờ gửi tin.' }, { status: 500 });
    }
}

export async function PUT(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const staggerMinMin = Math.max(1, parseInt(body?.staggerMinMin, 10) || 1);
        const staggerMaxMin = Math.max(staggerMinMin, parseInt(body?.staggerMaxMin, 10) || staggerMinMin);
        const hourlyLimit = Math.min(60, Math.max(1, parseInt(body?.hourlyLimit, 10) || 30));
        const rateLimitPerMinute = Math.min(30, Math.max(1, parseInt(body?.rateLimitPerMinute, 10) || 10));
        const minDelaySec = Math.min(60, Math.max(1, parseInt(body?.minDelaySec, 10) || 2));

        await connectDB();
        await Promise.all([
            ReportSetting.findOneAndUpdate(
                {},
                {
                    $set: {
                        staggerMinMin,
                        staggerMaxMin,
                        hourlyLimit,
                        updatedBy: auth.user.id || auth.user._id,
                    },
                },
                { upsert: true, new: true }
            ),
            ZaloAccount.updateMany(
                {},
                {
                    $set: {
                        rateLimitPerMinute,
                        minDelayMs: minDelaySec * 1000,
                    },
                }
            ),
        ]);

        return NextResponse.json({
            success: true,
            message: 'Đã lưu cấu hình thời gian chờ mỗi tin nhắn.',
            data: { staggerMinMin, staggerMaxMin, hourlyLimit, rateLimitPerMinute, minDelaySec },
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi lưu cấu hình.' }, { status: 500 });
    }
}

export async function PATCH(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const jobId = String(body?.jobId || '').trim();
        const delayMinutes = Math.min(120, Math.max(1, Number(body?.delayMinutes) || 2));

        if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
            return NextResponse.json({ success: false, message: 'ID lịch trình không hợp lệ.' }, { status: 400 });
        }

        await connectDB();
        const job = await ScheduledJob.findById(jobId);
        if (!job) {
            return NextResponse.json({ success: false, message: 'Không tìm thấy lịch trình.' }, { status: 404 });
        }

        const nowMs = Date.now();
        const delayMs = delayMinutes * 60 * 1000;
        let pendingIdx = 0;

        for (const task of job.tasks) {
            if (!task.status) {
                task.scheduledFor = new Date(nowMs + pendingIdx * delayMs);
                pendingIdx++;
            }
        }

        if (pendingIdx === 0) {
            return NextResponse.json({ success: false, message: 'Lịch trình không còn tin nhắn nào đang chờ.' }, { status: 400 });
        }

        const newActionsPerHour = Math.max(1, Math.min(60, Math.round(60 / delayMinutes)));
        job.config.actionsPerHour = newActionsPerHour;
        job.estimatedCompletionTime = new Date(nowMs + (pendingIdx - 1) * delayMs);
        await job.save();
        try { reloadRunningSchedules(); } catch {}

        return NextResponse.json({
            success: true,
            message: `Đã cập nhật thời gian chờ ${delayMinutes} phút/tin cho ${pendingIdx} tin còn lại.`,
        });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi cập nhật thời gian chờ.' }, { status: 500 });
    }
}

export async function DELETE(req) {
    const auth = await authorize(req, ['Admin', 'Academic']);
    if (!auth.authorized) return auth.response;

    try {
        const { searchParams } = new URL(req.url);
        const careQueueId = String(searchParams.get('careQueueId') || '').trim();
        if (careQueueId) {
            if (!mongoose.Types.ObjectId.isValid(careQueueId)) {
                return NextResponse.json({ success: false, message: 'ID hàng chờ không hợp lệ.' }, { status: 400 });
            }
            await connectDB();
            const updated = await LessonNotify.findByIdAndUpdate(
                careQueueId,
                { $set: { pendingQueue: [], pendingText: '', pendingImageDataUrl: '', pendingImageName: '', queueResumeAt: null } },
                { new: true }
            ).lean();
            if (!updated) {
                return NextResponse.json({ success: false, message: 'Không tìm thấy hàng chờ thông báo nghỉ.' }, { status: 404 });
            }
            return NextResponse.json({ success: true, message: 'Đã hủy hàng chờ thông báo nghỉ.' });
        }

        const jobId = String(searchParams.get('jobId') || '').trim();
        if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
            return NextResponse.json({ success: false, message: 'ID lịch trình không hợp lệ.' }, { status: 400 });
        }

        await connectDB();
        const deleted = await ScheduledJob.findByIdAndDelete(jobId).lean();
        if (!deleted) {
            return NextResponse.json({ success: false, message: 'Không tìm thấy lịch trình.' }, { status: 404 });
        }
        if (deleted.zaloAccount) {
            await ZaloAccount.findByIdAndUpdate(deleted.zaloAccount, { $pull: { action: deleted._id } });
        }
        try { reloadRunningSchedules(); } catch {}

        return NextResponse.json({ success: true, message: `Đã hủy lịch trình "${deleted.jobName}".` });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi hủy lịch trình.' }, { status: 500 });
    }
}

export async function POST(req) {
    const auth = await authorize(req, ['Admin', 'Academic', 'Sale']);
    if (!auth.authorized) return auth.response;

    try {
        const body = auth.body || await req.json().catch(() => ({}));
        const type = String(body?.type || '').trim();

        await connectDB();
        if (type === 'care') {
            const careQueueId = String(body?.careQueueId || '').trim();
            const studentId = body?.studentId ? String(body.studentId).trim() : null;
            if (!careQueueId || !mongoose.Types.ObjectId.isValid(careQueueId)) {
                return NextResponse.json({ success: false, message: 'ID hàng chờ không hợp lệ.' }, { status: 400 });
            }
            const res = await sendCareQueueItemNow({ careQueueId, studentId });
            return NextResponse.json({ success: res.status, message: res.message });
        }

        if (type === 'job') {
            const jobId = String(body?.jobId || '').trim();
            const taskId = body?.taskId ? String(body.taskId).trim() : null;
            if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
                return NextResponse.json({ success: false, message: 'ID lịch trình không hợp lệ.' }, { status: 400 });
            }
            const res = await sendScheduledTaskNow({ jobId, taskId });
            return NextResponse.json({ success: res.status, message: res.message });
        }

        return NextResponse.json({ success: false, message: 'Loại yêu cầu gửi ngay không hợp lệ.' }, { status: 400 });
    } catch (err) {
        return NextResponse.json({ success: false, message: err?.message || 'Lỗi gửi ngay.' }, { status: 500 });
    }
}
