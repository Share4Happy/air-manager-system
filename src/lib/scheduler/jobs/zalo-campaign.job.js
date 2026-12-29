import ScheduledJob from "@/models/schedule";
import ZaloAccount from "@/models/zalo";
import Customer from "@/models/customer";
import Student from "@/models/student";
import Variant from "@/models/variant";
import Logs from "@/models/log";
import { sendByPhone, sendFriendByPhone, sendResponseOk, sendResponseError, sendResponseErrorCode, extractSendUid } from '@/function/zalo-sender';

const BATCH_MAX = 10;
const GATEWAY_ACTIONS = ['sendMessage', 'addFriend'];

async function formatMessage(template, targetDoc, zaloAccountDoc) {
    if (!template) return "";
    let message = template;

    message = message.replace(/{name}/g, targetDoc.name || "");
    message = message.replace(/{nameparent}/g, targetDoc.nameparent || "");
    message = message.replace(/{namezalo}/g, targetDoc.zaloname || "");

    const variantPlaceholders = message.match(/{[^{}]+}/g) || [];
    for (const placeholder of variantPlaceholders) {
        const variantName = placeholder.slice(1, -1);
        const variant = await Variant.findOne({ name: variantName }).lean();
        if (variant && variant.phrases && variant.phrases.length > 0) {
            const randomPhrase = variant.phrases[Math.floor(Math.random() * variant.phrases.length)];
            message = message.replace(placeholder, randomPhrase);
        }
    }

    return message;
}

function getTargetPhone(targetDoc) {
    return targetDoc?.phone || targetDoc?.Phone || '';
}

function chunk(arr, size) {
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
}

async function writeBatchLog({ task, job, message, hasImage = false, success, errorMessage, errorCode = null }) {
    const isStudent = task.person.type === true;
    const logTargetField = isStudent ? { student: task.person._id, customer: null } : { customer: task.person._id, student: null };
    const newLog = await Logs.create({
        status: {
            status: success,
            message: success ? 'Gửi thành công' : (errorMessage || 'Gửi thất bại'),
            data: {
                error_code: success ? 0 : (typeof errorCode === 'number' ? errorCode : -1),
                error_message: success ? '' : (errorMessage || ''),
                message: message || '',
                hasImage: Boolean(hasImage),
                targetType: 'phone',
                recipients: [task.person?.phone || ''].filter(Boolean),
                recipientNames: [task.person?.name || ''].filter(Boolean),
            }
        },
        type: job.actionType,
        createBy: job.createdBy,
        ...logTargetField,
        zalo: job.zaloAccount,
        schedule: job._id,
    });
    return newLog._id;
}

async function markTaskDone({ job, task, logId, success }) {
    const updateOps = {
        $set: {
            'tasks.$.history': logId,
            'tasks.$.campaignId': '',
        },
        $inc: { [success ? 'statistics.completed' : 'statistics.failed']: 1 },
    };
    const updatedJob = await ScheduledJob.findOneAndUpdate(
        { _id: job._id, 'tasks._id': task._id },
        updateOps,
        { new: true }
    ).lean();
    if (updatedJob) {
        const { completed, failed, total } = updatedJob.statistics;
        if ((completed + failed) >= total) {
            await ZaloAccount.findByIdAndUpdate(
                job.zaloAccount,
                { $pull: { action: job._id } }
            );
        }
    }
}

async function updateResolvedUid(targetDoc, result, zaloAccountId, isStudent) {
    if (!result?.uid) return;
    if (isStudent) {
        if (!targetDoc.Uid) {
            await Student.findByIdAndUpdate(targetDoc._id, { $set: { Uid: result.uid } });
        }
        return;
    }
    const hasUidForAccount = (targetDoc.uid || []).some(u => String(u.zalo) === String(zaloAccountId));
    if (!hasUidForAccount) {
        await Customer.findByIdAndUpdate(
            targetDoc._id,
            { $push: { uid: { zalo: zaloAccountId, uid: result.uid, isFriend: 0, isReques: 0 } } }
        );
    }
}

async function sendBatchChunk({ job, zaloAccount, actionType, text, entries }) {
    const imageDataUrl = job.config?.imageDataUrl || '';
    const imageName = job.config?.imageName || '';
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const phone = getTargetPhone(e.targetDoc);
        const isStudent = e.task.person.type === true;
        let savedUid = e.task.person?.uid || '';
        if (!savedUid) {
            if (isStudent) {
                savedUid = e.targetDoc?.Uid || '';
            } else {
                const matchedUid = (e.targetDoc?.uid || []).find(u => String(u.zalo) === String(zaloAccount._id));
                savedUid = matchedUid?.uid || '';
            }
        }
        let success = false;
        let errorMessage = '';
        let errorCode = 0;
        let resolvedUid = null;
        try {
            const resp = actionType === 'sendMessage'
                ? await sendByPhone(zaloAccount._id, { phone, uid: savedUid || undefined, text, imageDataUrl, imageName, waitIfLimited: true })
                : await sendFriendByPhone(zaloAccount._id, { phone, uid: savedUid || undefined, message: text, waitIfLimited: true });
            success = sendResponseOk(resp);
            errorMessage = sendResponseError(resp);
            errorCode = success ? 0 : sendResponseErrorCode(resp);
            resolvedUid = extractSendUid(resp);
        } catch (err) {
            success = false;
            errorMessage = err?.message || 'Lỗi gửi qua Zalo Web';
            errorCode = typeof err?.errorCode === 'number' ? err.errorCode : -1;
        }
        const displayMsg = text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : '');
        const logId = await writeBatchLog({ task: e.task, job, message: displayMsg, hasImage: Boolean(imageDataUrl), success, errorMessage, errorCode });
        await markTaskDone({ job, task: e.task, logId, success });
        if (success && resolvedUid && resolvedUid !== e.task.person.uid) {
            updateResolvedUid(e.targetDoc, { uid: resolvedUid }, job.zaloAccount, e.task.person.type === true);
        }
        if (actionType === 'addFriend' && success) {
            await Customer.updateOne(
                { _id: e.task.person._id, 'uid.zalo': job.zaloAccount },
                { $set: { 'uid.$.isReques': 1 } },
            );
        }
    }
}

async function processBatchJob(job, zaloAccount, dueTasks) {
    const actionType = job.actionType;
    if (zaloAccount.sessionStatus !== 'active') {
        const errorMessage = `Tài khoản Zalo Web "${zaloAccount.name || ''}" chưa đăng nhập hoặc đã hết hạn.`;
        for (const task of dueTasks) {
            const logId = await writeBatchLog({ task, job, message: job.config?.messageTemplate || '', success: false, errorMessage });
            await markTaskDone({ job, task, logId, success: false });
        }
        return;
    }

    const entries = [];
    for (const task of dueTasks) {
        const isStudent = task.person.type === true;
        const TargetModel = isStudent ? Student : Customer;
        const targetDoc = await TargetModel.findById(task.person._id).lean();
        if (!targetDoc) {
            const errorMessage = `Không tìm thấy ${isStudent ? 'học sinh' : 'khách hàng'} với _id: ${task.person._id}`;
            const logId = await writeBatchLog({ task, job, message: job.config?.messageTemplate || '', success: false, errorMessage });
            await markTaskDone({ job, task, logId, success: false });
            continue;
        }
        let text = '';
        if (actionType === 'sendMessage') {
            text = await formatMessage(job.config?.messageTemplate, targetDoc, zaloAccount);
        } else {
            text = job.config?.messageTemplate || '';
        }
        entries.push({ task, targetDoc, text });
    }
    if (entries.length === 0) return;

    const groups = new Map();
    for (const e of entries) {
        const key = actionType === 'sendMessage' ? e.text : 'same';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(e);
    }

    for (const [text, groupEntries] of groups) {
        for (const chunkEntries of chunk(groupEntries, BATCH_MAX)) {
            await sendBatchChunk({ job, zaloAccount, actionType, text, entries: chunkEntries });
        }
    }
}

async function processSingleTask(taskDetail) {
    const { task, job, zaloAccount } = taskDetail;

    try {
        const isStudent = task.person.type === true;
        const logTargetField = isStudent ? { student: task.person._id, customer: null } : { customer: task.person._id, student: null };

        const actionType = job.actionType;
        const noticeMessage = actionType === 'findUid'
            ? 'Không cần lịch tìm UID riêng: Zalo Web tự resolve SĐT → UID khi gửi tin nhắn.'
            : 'Không cần lịch kiểm tra bạn bè riêng: Zalo Web tự xử lý khi gửi tin nhắn.';

        const newLog = await Logs.create({
            message: noticeMessage,
            status: { status: true, message: 'Không cần thực hiện (Gateway xử lý tự động)', data: { error_code: 0, error_message: '' } },
            type: actionType,
            createBy: job.createdBy,
            ...logTargetField,
            zalo: job.zaloAccount,
            schedule: job._id,
        });
        await ScheduledJob.updateOne(
            { _id: job._id, 'tasks._id': task._id },
            { $set: { 'tasks.$.history': newLog._id } }
        );

        const updatedJob = await ScheduledJob.findByIdAndUpdate(
            job._id,
            { $inc: { 'statistics.completed': 1 } },
            { new: true }
        ).lean();
        if (updatedJob) {
            const { completed, failed, total } = updatedJob.statistics;
            if ((completed + failed) >= total) {
                await ZaloAccount.findByIdAndUpdate(
                    job.zaloAccount,
                    { $pull: { action: job._id } }
                );
            }
        }
    } catch (error) {
        console.error(`[Scheduler][ZaloJob] Task ${task._id} from job ${job._id} error:`, error);
        await ScheduledJob.findByIdAndUpdate(job._id, { $inc: { 'statistics.failed': 1 } });
    }
}

export async function processZaloCampaignsJob() {
    const now = new Date();
    const oneMinuteLater = new Date(now.getTime() + 60 * 1000);
    const dueTasksDetails = await ScheduledJob.aggregate([
        { $match: { 'tasks.status': false, 'tasks.campaignId': { $in: [null, ''] }, 'tasks.scheduledFor': { $lte: oneMinuteLater } } },
        { $unwind: '$tasks' },
        { $match: { 'tasks.status': false, 'tasks.campaignId': { $in: [null, ''] }, 'tasks.scheduledFor': { $lte: oneMinuteLater } } },
        {
            $lookup: {
                from: 'zaloaccounts',
                localField: 'zaloAccount',
                foreignField: '_id',
                as: 'zaloAccountInfo'
            }
        },
        { $match: { 'zaloAccountInfo': { $ne: [] } } },
        { $sort: { 'tasks.scheduledFor': 1 } },
        {
            $project: {
                _id: 0,
                job: { _id: '$_id', jobName: '$jobName', actionType: '$actionType', zaloAccount: '$zaloAccount', config: '$config', createdBy: '$createdBy' },
                task: '$tasks',
                zaloAccount: { $arrayElemAt: ['$zaloAccountInfo', 0] }
            }
        }
    ]);

    if (dueTasksDetails.length === 0) {
        return { count: 0 };
    }

    const taskUpdateOperations = dueTasksDetails.map(detail => ({
        updateOne: {
            filter: { _id: detail.job._id, 'tasks._id': detail.task._id },
            update: { $set: { 'tasks.$.status': true } }
        }
    }));
    await ScheduledJob.bulkWrite(taskUpdateOperations);

    const byJob = new Map();
    for (const detail of dueTasksDetails) {
        const key = String(detail.job._id);
        if (!byJob.has(key)) byJob.set(key, []);
        byJob.get(key).push(detail);
    }

    for (const [jobId, details] of byJob) {
        const actionType = details[0].job.actionType;
        const zaloAccount = details[0].zaloAccount;
        if (GATEWAY_ACTIONS.includes(actionType)) {
            processBatchJob(details[0].job, zaloAccount, details.map(d => d.task)).catch(err => {
                console.error(`[Scheduler][ZaloJob] Batch job ${jobId} error:`, err);
            });
        } else {
            for (const detail of details) {
                processSingleTask(detail);
            }
        }
    }

    return { count: dueTasksDetails.length };
}

export async function sendScheduledTaskNow({ jobId, taskId = null }) {
    const job = await ScheduledJob.findById(jobId).lean();
    if (!job) return { status: false, message: 'Không tìm thấy lịch trình.' };

    const pendingTasks = (job.tasks || []).filter(t => !t.status);
    if (pendingTasks.length === 0) return { status: false, message: 'Lịch trình này không còn tin nhắn nào đang chờ.' };

    const targetTask = taskId
        ? pendingTasks.find(t => String(t._id) === String(taskId))
        : pendingTasks.sort((a, b) => new Date(a.scheduledFor || 0) - new Date(b.scheduledFor || 0))[0];
    if (!targetTask) return { status: false, message: 'Tin nhắn này đã được gửi hoặc không còn trong hàng chờ.' };

    const zaloAccount = job.zaloAccount ? await ZaloAccount.findById(job.zaloAccount).lean() : null;
    if (!zaloAccount || zaloAccount.sessionStatus !== 'active') {
        return { status: false, message: 'Tài khoản Zalo Web chưa đăng nhập hoặc đã hết hạn.' };
    }

    // Atomically mark task as claimed so background scheduler won't double-send
    const claimed = await ScheduledJob.findOneAndUpdate(
        { _id: job._id, tasks: { $elemMatch: { _id: targetTask._id, status: false } } },
        { $set: { 'tasks.$.status': true } },
        { new: false }
    ).lean();
    if (!claimed) {
        return { status: false, message: 'Tin nhắn này đang được xử lý bởi tiến trình khác.' };
    }

    const actionType = job.actionType;
    if (!GATEWAY_ACTIONS.includes(actionType)) {
        await processSingleTask({ task: targetTask, job, zaloAccount });
        return { status: true, message: `Đã xử lý ngay cho ${targetTask.person?.name || targetTask.person?.phone || 'người nhận'}.` };
    }

    const isStudent = targetTask.person.type === true;
    const TargetModel = isStudent ? Student : Customer;
    const targetDoc = await TargetModel.findById(targetTask.person._id).lean();
    if (!targetDoc) {
        const errMsg = `Không tìm thấy ${isStudent ? 'học sinh' : 'khách hàng'} với _id: ${targetTask.person._id}`;
        const logId = await writeBatchLog({ task: targetTask, job, message: job.config?.messageTemplate || '', success: false, errorMessage: errMsg });
        await markTaskDone({ job, task: targetTask, logId, success: false });
        return { status: false, message: errMsg };
    }

    const text = actionType === 'sendMessage'
        ? await formatMessage(job.config?.messageTemplate, targetDoc, zaloAccount)
        : (job.config?.messageTemplate || '');
    const phone = getTargetPhone(targetDoc);
    let savedUid = targetTask.person?.uid || '';
    if (!savedUid) {
        if (isStudent) {
            savedUid = targetDoc?.Uid || '';
        } else {
            const matchedUid = (targetDoc?.uid || []).find(u => String(u.zalo) === String(zaloAccount._id));
            savedUid = matchedUid?.uid || '';
        }
    }

    const imageDataUrl = job.config?.imageDataUrl || '';
    const imageName = job.config?.imageName || '';
    let success = false;
    let errorMessage = '';
    let errorCode = 0;
    let resolvedUid = null;
    try {
        const resp = actionType === 'sendMessage'
            ? await sendByPhone(zaloAccount._id, { phone, uid: savedUid || undefined, text, imageDataUrl, imageName, waitIfLimited: false })
            : await sendFriendByPhone(zaloAccount._id, { phone, uid: savedUid || undefined, message: text, waitIfLimited: false });
        success = sendResponseOk(resp);
        errorMessage = sendResponseError(resp);
        errorCode = success ? 0 : sendResponseErrorCode(resp);
        resolvedUid = extractSendUid(resp);
    } catch (err) {
        success = false;
        errorMessage = err?.message || 'Lỗi gửi qua Zalo Web';
        errorCode = typeof err?.errorCode === 'number' ? err.errorCode : -1;
    }

    const displayMsg = text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : '');
    const logId = await writeBatchLog({ task: targetTask, job, message: displayMsg, hasImage: Boolean(imageDataUrl), success, errorMessage, errorCode });
    await markTaskDone({ job, task: targetTask, logId, success });
    if (success && resolvedUid && resolvedUid !== targetTask.person.uid) {
        updateResolvedUid(targetDoc, { uid: resolvedUid }, job.zaloAccount, isStudent);
    }
    if (actionType === 'addFriend' && success) {
        await Customer.updateOne(
            { _id: targetTask.person._id, 'uid.zalo': job.zaloAccount },
            { $set: { 'uid.$.isReques': 1 } }
        );
    }

    const label = targetTask.person?.name ? `${targetTask.person.name} (${phone})` : phone;
    return {
        status: success,
        message: success
            ? `Đã gửi ngay cho ${label}.`
            : `Gửi ngay cho ${label} thất bại: ${errorMessage || 'Lỗi không xác định'}.`,
    };
}
