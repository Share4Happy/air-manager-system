'use server';
import connectDB from '@/config/connectDB';
import mongoose from 'mongoose';
import Course from '@/models/course';
import Student from '@/models/student';
import User from '@/models/users';
import ZaloAccount from '@/models/zalo';
import LessonNotify from '@/models/lessonNotify';
import Logs from '@/models/log';
import checkAuthToken from '@/utils/checktoken';
import { user_data } from '@/data/actions/get';
import { getReportSendSettings, countHourlySent, sleep, fmtDate, computeResumeAt, fmtTime } from '@/function/report';
import { sendByPhone, sendToGroup, sendResponseOk, sendResponseError, sendResponseErrorCode, extractSendUid } from '@/function/zalo-sender';
import { normalizePhone } from '@/function/zalo-web/crypto';
import { getEportfolioUrl } from '@/utils/env';
import { srcImage } from '@/function/index';

function checkinText(code) {
    if (code === 1) return 'Có mặt';
    if (code === 2) return 'Xin nghỉ';
    if (code === 3) return 'Vắng mặt';
    return 'Chưa điểm danh';
}

function renderCareTemplate(content, vars) {
    return String(content).replace(/\{(\w+)\}/g, (m, key) => {
        const val = vars[key];
        return val === undefined || val === null ? m : String(val);
    });
}

async function requireAdminSale() {
    const user = await checkAuthToken();
    if (!user || !user.id) return { ok: false, message: 'Bạn cần đăng nhập.' };
    if (!user.role?.includes('Admin') && !user.role?.includes('Sale') && !user.role?.includes('Academic')) {
        return { ok: false, message: 'Bạn không có quyền thực hiện chức năng này.' };
    }
    return { ok: true, user };
}

async function sendOneCareRecipient({ courseId, detailId, r, message, imageDataUrl = '', imageName = '', zaloId, zalo, createBy, batchId }) {
    const text = renderCareTemplate(message, r.vars || {});
    let ok = false;
    let errMsg = '';
    let errCode = 0;
    let resolvedUid = null;
    try {
        const resp = await sendByPhone(zalo._id, {
            phone: r.phone,
            uid: r.uid || undefined,
            text,
            imageDataUrl,
            imageName,
        });
        ok = sendResponseOk(resp);
        errMsg = sendResponseError(resp);
        errCode = ok ? 0 : sendResponseErrorCode(resp);
        resolvedUid = extractSendUid(resp);
    } catch (err) {
        ok = false;
        errMsg = err?.message || 'Lỗi gửi tin nhắn';
        errCode = typeof err?.errorCode === 'number' ? err.errorCode : -1;
    }

    if (ok && resolvedUid && !r.uid && r._id) {
        Student.updateOne({ _id: r._id, $or: [{ Uid: null }, { Uid: '' }, { Uid: { $exists: false } }] }, { $set: { Uid: resolvedUid } }).catch(() => {});
    }

    const rec = await LessonNotify.findOne({ course: courseId, detailId });
    if (rec) {
        const idx = rec.students.findIndex(x => String(x.ID) === String(r.ID));
        const st = { ID: r.ID, status: 'pending', zaloStatus: ok ? 'sent' : 'failed', zaloAt: new Date() };
        if (idx >= 0) {
            rec.students[idx].zaloStatus = ok ? 'sent' : 'failed';
            rec.students[idx].zaloAt = new Date();
        } else {
            rec.students.push(st);
        }
        await rec.save();
    }

    try {
        await Logs.create({
            status: {
                status: ok,
                message: ok ? 'Đã gửi thông báo nghỉ' : (errMsg || 'Gửi thông báo nghỉ thất bại'),
                data: {
                    error_code: errCode,
                    error_message: ok ? '' : errMsg,
                    message: text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : ''),
                    hasImage: Boolean(imageDataUrl),
                    targetType: 'phone',
                    recipients: [r.phone],
                    recipientNames: [r.name || ''],
                    batchId,
                },
            },
            type: 'sendCare',
            createBy,
            student: r._id,
            zalo: zaloId,
            schedule: null,
        });
    } catch (e) {
        console.error('[sendCare] log error:', e.message);
    }
    return { ok, errMsg };
}

async function buildCareRecipients({ course, lesson, courseId, detailId }) {
    let teacherName = '';
    if (lesson.Teacher) {
        const t = await User.findById(lesson.Teacher).select('name').lean();
        teacherName = t?.name || '';
    }

    const Attendance = (await import('@/models/attendance')).default;
    const atts = await Attendance.find({
        $or: [
            { session: detailId },
            ...(mongoose.isValidObjectId(detailId) ? [{ session: new mongoose.Types.ObjectId(detailId) }] : []),
            { course: courseId }
        ]
    }).lean();
    const attMap = new Map();
    atts.forEach(a => {
        if (String(a.session) === String(detailId) && a.studentId) {
            attMap.set(String(a.studentId), a);
        }
    });

    const learnByID = new Map();
    (course.Student || []).forEach(s => {
        const learn = (s.Learn || []).find(x => x.Lesson && String(x.Lesson) === String(detailId));
        if (learn) learnByID.set(String(s.ID), learn);
    });

    const studentIds = (course.Student || []).map(s => s.ID).filter(Boolean);
    const students = studentIds.length
        ? await Student.find({ ID: { $in: studentIds } }).select('_id ID Name ParentName Phone Uid').lean()
        : [];
    const courseName = course.Name || course.ID;
    const lessonDay = lesson.Day ? fmtDate(lesson.Day) : '';
    return students
        .filter(s => s.Phone)
        .map(s => {
            const learn = learnByID.get(String(s.ID));
            const att = attMap.get(String(s.ID));
            const checkinVal = att ? (att.checkin || 0) : (learn?.Checkin || 0);
            const cmtVal = att?.cmtFn || learn?.CmtFn || '';
            const img = (att?.images && att.images[0]) || (learn?.Image || [])[0];
            const vars = {
                HoTen: s.Name || '',
                TenPH: s.ParentName || '',
                Lop: courseName,
                Ngay: lessonDay,
                GiaoVien: teacherName,
                DiemDanh: checkinText(checkinVal),
                HinhAnh: img?.id ? srcImage(img.id) : '',
                NhanXetGV: cmtVal,
                LinkEportfolio: `${getEportfolioUrl()}/e-portfolio/${s._id}`,
            };
            return { name: s.ParentName || s.Name, phone: s.Phone, uid: s.Uid || '', _id: s._id, ID: s.ID, vars };
        });
}

export async function sendCancelNotificationAction(formData) {
    const auth = await requireAdminSale();
    if (!auth.ok) return { status: false, message: auth.message };
    const courseId = (formData.get('courseId') || '').toString();
    const detailId = (formData.get('detailId') || '').toString();
    const message = (formData.get('message') || '').toString().trim();
    const imageDataUrl = (formData.get('imageDataUrl') || '').toString().trim();
    const imageName = (formData.get('imageName') || '').toString().trim();
    const selectedIds = formData.getAll('studentIds').map(v => v.toString().trim()).filter(Boolean);
    const dedupeByPhone = formData.get('dedupeByPhone') !== 'false';
    const rawGroups = formData.get('recipientGroups');
    let selectedGroups = [];
    if (rawGroups) {
        try {
            const parsed = JSON.parse(rawGroups.toString());
            if (Array.isArray(parsed)) {
                selectedGroups = parsed
                    .filter(g => g && g.groupId)
                    .map(g => ({ groupId: String(g.groupId).trim(), name: String(g.name || `Nhóm ${g.groupId}`).trim() }));
            }
        } catch {}
    }
    if (!courseId || !detailId) return { status: false, message: 'Thiếu thông tin buổi học.' };
    if (!message && !imageDataUrl) return { status: false, message: 'Vui lòng nhập nội dung tin nhắn hoặc chọn ảnh.' };
    if (selectedIds.length === 0 && selectedGroups.length === 0) {
        return { status: false, message: 'Vui lòng chọn ít nhất 1 nhóm Zalo hoặc 1 học sinh nhận tin.' };
    }

    try {
        await connectDB();
        const dbUser = (await user_data({ _id: auth.user.id }))[0] || {};
        let zaloId = dbUser?.zalo?._id;
        let zalo = zaloId ? await ZaloAccount.findById(zaloId).lean() : null;
        if (!zalo || zalo.sessionStatus !== 'active') {
            zalo = await ZaloAccount.findOne({ authType: 'zalo_web', is_active: true, sessionStatus: 'active' })
                .sort({ sessionActivatedAt: -1, createdAt: 1 })
                .lean();
            zaloId = zalo?._id;
        }
        if (!zalo || zalo.sessionStatus !== 'active') {
            return { status: false, message: 'Tài khoản Zalo Web chưa đăng nhập hoặc đã hết hạn. Vui lòng quét mã QR lại.' };
        }

        const course = await Course.findById(courseId).select('ID Name Detail Student').lean();
        let lesson = (course?.Detail || []).find(d => String(d._id) === String(detailId));
        if (!lesson) {
            const Session = (await import('@/models/session')).default;
            const sess = await Session.findById(detailId).lean();
            if (sess) {
                lesson = {
                    _id: sess._id,
                    Day: sess.day,
                    Note: sess.note,
                    Teacher: sess.teacher,
                    Room: sess.room,
                    Time: sess.time,
                };
            }
        }
        if (!course || !lesson) return { status: false, message: 'Không tìm thấy buổi học.' };

        let teacherName = '';
        if (lesson.Teacher) {
            const t = await User.findById(lesson.Teacher).select('name').lean();
            teacherName = t?.name || '';
        }
        const classVars = {
            HoTen: 'Quý phụ huynh',
            TenPH: 'Quý phụ huynh',
            Lop: course.Name || course.ID || '',
            Ngay: lesson.Day ? fmtDate(lesson.Day) : '',
            GiaoVien: teacherName,
            DiemDanh: '',
            HinhAnh: '',
            NhanXetGV: '',
            LinkEportfolio: '',
        };

        let recipients = [];
        if (selectedIds.length > 0) {
            const allRecipients = await buildCareRecipients({ course, lesson, courseId, detailId });
            const idSet = new Set(selectedIds);
            recipients = allRecipients.filter(r => idSet.has(String(r.ID)));
        }
        if (recipients.length === 0 && selectedGroups.length === 0) {
            return { status: false, message: 'Không có học sinh được chọn có số điện thoại.' };
        }

        let rec = await LessonNotify.findOne({ course: courseId, detailId });
        const batchId = (rec?.batchId && rec.pendingQueue?.length > 0) ? rec.batchId : new mongoose.Types.ObjectId().toString();

        // Send to selected Zalo groups first (lowest risk, instant)
        let groupSentOk = 0;
        let groupFailed = 0;
        const groupErrors = [];
        if (selectedGroups.length > 0) {
            const groupText = renderCareTemplate(message, classVars);
            for (const g of selectedGroups) {
                let ok = false;
                let errMsg = '';
                let errCode = 0;
                try {
                    const resp = await sendToGroup(zalo._id, { groupId: g.groupId, text: groupText, imageDataUrl, imageName });
                    ok = sendResponseOk(resp);
                    errMsg = sendResponseError(resp);
                    errCode = ok ? 0 : sendResponseErrorCode(resp);
                } catch (err) {
                    ok = false;
                    errMsg = err?.message || 'Lỗi gửi tin nhóm Zalo';
                    errCode = typeof err?.errorCode === 'number' ? err.errorCode : -1;
                }
                if (ok) groupSentOk++;
                else {
                    groupFailed++;
                    if (errMsg) groupErrors.push(`${g.name}: ${errMsg}`);
                }
                try {
                    await Logs.create({
                        status: {
                            status: ok,
                            message: ok ? 'Đã gửi thông báo nghỉ vào nhóm' : (errMsg || 'Gửi thông báo nghỉ vào nhóm thất bại'),
                            data: {
                                error_code: errCode,
                                error_message: ok ? '' : errMsg,
                                message: groupText || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : ''),
                                hasImage: Boolean(imageDataUrl),
                                targetType: 'group',
                                recipients: [g.groupId],
                                recipientNames: [g.name],
                                batchId,
                            },
                        },
                        type: 'sendCare',
                        createBy: auth.user.id,
                        zalo: zaloId,
                        schedule: null,
                    });
                } catch (e) {
                    console.error('[sendCare group] log error:', e.message);
                }
            }
        }

        await LessonNotify.findOneAndUpdate(
            { course: courseId, detailId },
            {
                $set: {
                    status: 'notified',
                    method: 'zalo',
                    notifiedAt: new Date(),
                    notifiedBy: auth.user.id,
                    day: lesson.Day || null,
                    reason: lesson.Note || '',
                    zalo: zaloId,
                    batchId,
                },
            },
            { upsert: true, new: true }
        );

        // If only sending to groups, return immediately
        if (recipients.length === 0) {
            return {
                status: groupSentOk > 0,
                message: groupFailed === 0
                    ? `Đã gửi thông báo nghỉ vào ${groupSentOk} nhóm Zalo thành công.`
                    : `Đã gửi ${groupSentOk}/${selectedGroups.length} nhóm Zalo. Lỗi: ${groupErrors.join('; ')}`,
            };
        }

        // Merge with existing pending queue (avoid duplicates by ID, and optionally by normalized phone)
        const existingQueue = Array.isArray(rec?.pendingQueue)
            ? rec.pendingQueue.map(t => ({ phone: t.phone, name: t.name || '', uid: t.uid || '', _id: t._id, ID: t.ID, vars: t.vars || {} }))
            : [];
        const existingIds = new Set(existingQueue.map(t => String(t.ID)));
        const existingPhones = new Set(existingQueue.map(t => normalizePhone(t.phone)).filter(Boolean));
        let skippedDuplicates = 0;
        const newItems = [];
        for (const r of recipients) {
            if (existingIds.has(String(r.ID))) continue;
            const phoneKey = normalizePhone(r.phone);
            if (dedupeByPhone && phoneKey) {
                if (existingPhones.has(phoneKey)) {
                    skippedDuplicates++;
                    continue;
                }
                existingPhones.add(phoneKey);
            }
            newItems.push({ phone: r.phone, name: r.name || '', uid: r.uid || '', _id: r._id, ID: r.ID, vars: r.vars || {} });
        }
        const combined = [...existingQueue, ...newItems];
        const dedupeNote = skippedDuplicates > 0 ? ` (đã gộp bỏ ${skippedDuplicates} tin trùng SĐT)` : '';

        const settings = await getReportSendSettings();
        const sentCount = await countHourlySent(zaloId);
        const hourlyBlocked = sentCount >= settings.hourlyLimit;
        const resumeAt = hourlyBlocked ? computeResumeAt() : new Date();

        await LessonNotify.findOneAndUpdate(
            { course: courseId, detailId },
            {
                $set: {
                    pendingQueue: combined,
                    pendingText: message,
                    pendingImageDataUrl: imageDataUrl || '',
                    pendingImageName: imageName || '',
                    queueResumeAt: resumeAt,
                    zalo: zaloId,
                    batchId,
                },
            },
            { upsert: true }
        );

        const groupPrefix = selectedGroups.length ? `Đã gửi ${groupSentOk}/${selectedGroups.length} nhóm Zalo. ` : '';
        if (hourlyBlocked) {
            return {
                status: true,
                queued: true,
                message: `${groupPrefix}Đã đạt giới hạn tin/giờ (${settings.hourlyLimit}). ${combined.length} tin cá nhân đã lưu vào hàng chờ${dedupeNote}, tiếp tục từ ${fmtTime(resumeAt)}.`,
            };
        }

        // Kick off sending the first due message immediately via persistent DB queue
        processPendingCareSends().catch(err => {
            console.error('[sendCare] immediate queue kick error:', err?.message);
        });

        return {
            status: true,
            queued: true,
            message: `${groupPrefix}Đã lưu ${combined.length} tin cá nhân vào hàng chờ${dedupeNote} (gửi giãn cách ${settings.staggerMinMin}–${settings.staggerMaxMin} phút/tin, xem tiến trình tại Cấu hình Zalo → Hàng chờ).`,
        };
    } catch (err) {
        console.error('Send Cancel Notification Error:', err);
        return { status: false, message: err.message || 'Lỗi hệ thống, không thể gửi.' };
    }
}

export async function sendTestCareNotificationAction(formData) {
    const auth = await requireAdminSale();
    if (!auth.ok) return { status: false, message: auth.message };
    const courseId = (formData.get('courseId') || '').toString();
    const detailId = (formData.get('detailId') || '').toString();
    const message = (formData.get('message') || '').toString().trim();
    const imageDataUrl = (formData.get('imageDataUrl') || '').toString().trim();
    const imageName = (formData.get('imageName') || '').toString().trim();
    const testTargetType = (formData.get('testTargetType') || 'phone').toString();
    const testPhone = (formData.get('testPhone') || '').toString().trim();
    const testGroupId = (formData.get('testGroupId') || '').toString().trim();
    const testGroupName = (formData.get('testGroupName') || '').toString().trim();

    if (testTargetType === 'group' && !testGroupId) return { status: false, message: 'Vui lòng chọn nhóm Zalo nhận tin thử nghiệm.' };
    if (testTargetType !== 'group' && !testPhone) return { status: false, message: 'Vui lòng nhập số điện thoại nhận tin thử nghiệm.' };
    if (!courseId || !detailId) return { status: false, message: 'Thiếu thông tin buổi học.' };
    if (!message && !imageDataUrl) return { status: false, message: 'Vui lòng nhập nội dung tin nhắn hoặc chọn ảnh.' };

    try {
        await connectDB();
        const dbUser = (await user_data({ _id: auth.user.id }))[0] || {};
        let zaloId = dbUser?.zalo?._id;
        let zalo = zaloId ? await ZaloAccount.findById(zaloId).lean() : null;
        if (!zalo || zalo.sessionStatus !== 'active') {
            zalo = await ZaloAccount.findOne({ authType: 'zalo_web', is_active: true, sessionStatus: 'active' })
                .sort({ sessionActivatedAt: -1, createdAt: 1 })
                .lean();
            zaloId = zalo?._id;
        }
        if (!zalo || zalo.sessionStatus !== 'active') {
            return { status: false, message: 'Tài khoản Zalo Web chưa đăng nhập hoặc đã hết hạn. Vui lòng quét mã QR lại.' };
        }

        const course = await Course.findById(courseId).select('ID Name Detail Student').lean();
        let lesson = (course?.Detail || []).find(d => String(d._id) === String(detailId));
        if (!lesson) {
            const Session = (await import('@/models/session')).default;
            const sess = await Session.findById(detailId).lean();
            if (sess) {
                lesson = {
                    _id: sess._id,
                    Day: sess.day,
                    Note: sess.note,
                    Teacher: sess.teacher,
                    Room: sess.room,
                    Time: sess.time,
                };
            }
        }
        if (!course || !lesson) return { status: false, message: 'Không tìm thấy buổi học.' };

        let teacherName = '';
        if (lesson.Teacher) {
            const t = await User.findById(lesson.Teacher).select('name').lean();
            teacherName = t?.name || '';
        }

        if (testTargetType === 'group') {
            const text = renderCareTemplate(message, {
                HoTen: 'Quý phụ huynh',
                TenPH: 'Quý phụ huynh',
                Lop: course.Name || course.ID || '',
                Ngay: lesson.Day ? fmtDate(lesson.Day) : '',
                GiaoVien: teacherName,
                DiemDanh: '',
                HinhAnh: '',
                NhanXetGV: '',
                LinkEportfolio: '',
            });
            const resp = await sendToGroup(zalo._id, { groupId: testGroupId, text, imageDataUrl, imageName, waitIfLimited: false });
            const ok = sendResponseOk(resp);
            const errMsg = sendResponseError(resp);
            const errCode = ok ? 0 : sendResponseErrorCode(resp);
            try {
                await Logs.create({
                    status: {
                        status: ok,
                        message: ok ? 'Gửi thử thông báo nghỉ vào nhóm thành công' : (errMsg || 'Gửi thử nhóm thất bại'),
                        data: {
                            error_code: errCode,
                            error_message: ok ? '' : errMsg,
                            message: text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : ''),
                            hasImage: Boolean(imageDataUrl),
                            targetType: 'group',
                            recipients: [testGroupId],
                            recipientNames: [testGroupName || `Nhóm ${testGroupId}`],
                        },
                    },
                    type: 'sendCare',
                    createBy: auth.user.id,
                    zalo: zaloId,
                    schedule: null,
                });
            } catch (logErr) {
                console.error('[sendTestCare group] log error:', logErr.message);
            }
            if (!ok) return { status: false, message: `Gửi thử nhóm thất bại: ${errMsg || 'Lỗi từ dịch vụ Zalo'}` };
            return { status: true, message: `Đã gửi tin thử nghiệm thành công vào nhóm "${testGroupName || testGroupId}".` };
        }

        const recipients = await buildCareRecipients({ course, lesson, courseId, detailId });
        if (recipients.length === 0) {
            return { status: false, message: 'Lớp học không có dữ liệu học sinh để lấy thông tin gửi thử.' };
        }

        const firstStudent = recipients[0];
        const text = renderCareTemplate(message, firstStudent.vars);

        const resp = await sendByPhone(zalo._id, { phone: testPhone, text, imageDataUrl, imageName, waitIfLimited: false });
        const ok = sendResponseOk(resp);
        const errMsg = sendResponseError(resp);
        const errCode = ok ? 0 : sendResponseErrorCode(resp);

        try {
            await Logs.create({
                status: {
                    status: ok,
                    message: ok ? 'Gửi thử thông báo nghỉ thành công' : (errMsg || 'Gửi thử thất bại'),
                    data: {
                        error_code: errCode,
                        error_message: ok ? '' : errMsg,
                        message: text || (imageDataUrl ? `[Ảnh đính kèm: ${imageName || 'image'}]` : ''),
                        hasImage: Boolean(imageDataUrl),
                        targetType: 'phone',
                        recipients: [testPhone],
                        recipientNames: [testPhone],
                    },
                },
                type: 'sendCare',
                createBy: auth.user.id,
                zalo: zaloId,
                schedule: null,
            });
        } catch (logErr) {
            console.error('[sendTestCare phone] log error:', logErr.message);
        }

        if (!ok) {
            return { status: false, message: `Gửi tin thử nghiệm thất bại: ${errMsg || 'Lỗi từ dịch vụ Zalo'}` };
        }

        return {
            status: true,
            message: `Đã gửi tin thử nghiệm thành công tới ${testPhone} (mẫu dữ liệu học sinh: ${firstStudent.vars.HoTen || firstStudent.name}).`
        };
    } catch (err) {
        console.error('[sendTestCare] error:', err?.message);
        return { status: false, message: err?.message || 'Lỗi gửi tin thử nghiệm.' };
    }
}

export async function processPendingCareSends() {
    if (globalThis.__care_queue_running) return;
    globalThis.__care_queue_running = true;
    try {
        await connectDB();
        const settings = await getReportSendSettings();
        const now = new Date();
        const recs = await LessonNotify.find({
            'pendingQueue.0': { $exists: true },
            queueResumeAt: { $lte: now },
        }).lean();

        for (const rec of recs) {
            const zalo = rec.zalo ? await ZaloAccount.findById(rec.zalo).lean() : null;
            if (!zalo || zalo.sessionStatus !== 'active') continue;

            const sentCount = await countHourlySent(rec.zalo);
            if (sentCount >= settings.hourlyLimit) {
                await LessonNotify.updateOne(
                    { _id: rec._id },
                    { $set: { queueResumeAt: computeResumeAt() } }
                );
                continue;
            }

            const queue = Array.isArray(rec.pendingQueue) ? rec.pendingQueue : [];
            if (queue.length === 0) continue;

            const first = queue[0];
            const delayMin = settings.staggerMinMin + Math.random() * (settings.staggerMaxMin - settings.staggerMinMin);
            const nextResumeAt = new Date(Date.now() + Math.round(delayMin * 60 * 1000));
            const pullMatch = first.ID ? { ID: first.ID } : { phone: first.phone };

            // Atomically pull the first recipient so concurrent ticks or "Send Now" never double-send or resurrect items
            const claimed = await LessonNotify.findOneAndUpdate(
                {
                    _id: rec._id,
                    'pendingQueue.0': { $exists: true },
                    queueResumeAt: { $lte: now },
                    pendingQueue: { $elemMatch: pullMatch },
                },
                {
                    $pull: { pendingQueue: pullMatch },
                    $set: { queueResumeAt: nextResumeAt },
                },
                { new: true }
            ).lean();
            if (!claimed) continue;

            if (!claimed.pendingQueue || claimed.pendingQueue.length === 0) {
                await LessonNotify.updateOne(
                    { _id: rec._id, 'pendingQueue.0': { $exists: false } },
                    { $set: { pendingText: '', pendingImageDataUrl: '', pendingImageName: '', queueResumeAt: null } }
                );
            }

            const r = {
                phone: first.phone,
                name: first.name || '',
                uid: first.uid || '',
                _id: first._id,
                ID: first.ID,
                vars: first.vars || {},
            };
            await sendOneCareRecipient({
                courseId: rec.course,
                detailId: rec.detailId,
                r,
                message: rec.pendingText || '',
                imageDataUrl: rec.pendingImageDataUrl || '',
                imageName: rec.pendingImageName || '',
                zaloId: rec.zalo,
                zalo,
                createBy: rec.notifiedBy || null,
                batchId: rec.batchId || '',
            });
        }
    } catch (err) {
        console.error('[sendCare] process pending error:', err?.message);
    } finally {
        globalThis.__care_queue_running = false;
    }
}

export async function sendCareQueueItemNow({ careQueueId, studentId = null }) {
    const auth = await requireAdminSale();
    if (!auth.ok) return { status: false, message: auth.message };

    await connectDB();
    const rec = await LessonNotify.findById(careQueueId).lean();
    if (!rec) return { status: false, message: 'Không tìm thấy hàng chờ thông báo nghỉ.' };

    const queue = Array.isArray(rec.pendingQueue) ? rec.pendingQueue : [];
    if (queue.length === 0) return { status: false, message: 'Hàng chờ này không còn tin nhắn nào.' };

    const targetIdx = studentId
        ? queue.findIndex(t => String(t.ID) === String(studentId))
        : 0;
    if (targetIdx < 0) return { status: false, message: 'Tin nhắn này đã được gửi hoặc không còn trong hàng chờ.' };

    const target = queue[targetIdx];
    const zalo = rec.zalo ? await ZaloAccount.findById(rec.zalo).lean() : null;
    if (!zalo || zalo.sessionStatus !== 'active') {
        return { status: false, message: 'Tài khoản Zalo Web chưa đăng nhập hoặc đã hết hạn.' };
    }

    const pullMatch = target.ID ? { ID: target.ID } : { phone: target.phone };
    const claimed = await LessonNotify.findOneAndUpdate(
        { _id: rec._id, pendingQueue: { $elemMatch: pullMatch } },
        { $pull: { pendingQueue: pullMatch } },
        { new: true }
    ).lean();
    if (!claimed) {
        return { status: false, message: 'Tin nhắn này đang được xử lý bởi tiến trình khác.' };
    }

    if (!claimed.pendingQueue || claimed.pendingQueue.length === 0) {
        await LessonNotify.updateOne(
            { _id: rec._id, 'pendingQueue.0': { $exists: false } },
            { $set: { pendingText: '', pendingImageDataUrl: '', pendingImageName: '', queueResumeAt: null } }
        );
    }

    const r = {
        phone: target.phone,
        name: target.name || '',
        uid: target.uid || '',
        _id: target._id,
        ID: target.ID,
        vars: target.vars || {},
    };
    const res = await sendOneCareRecipient({
        courseId: rec.course,
        detailId: rec.detailId,
        r,
        message: rec.pendingText || '',
        imageDataUrl: rec.pendingImageDataUrl || '',
        imageName: rec.pendingImageName || '',
        zaloId: rec.zalo,
        zalo,
        createBy: rec.notifiedBy || null,
        batchId: rec.batchId || '',
    });

    const label = target.name ? `${target.name} (${target.phone})` : target.phone;
    return {
        status: res.ok,
        message: res.ok
            ? `Đã gửi ngay cho ${label}.`
            : `Gửi ngay cho ${label} thất bại: ${res.errMsg || 'Lỗi không xác định'}.`,
    };
}
