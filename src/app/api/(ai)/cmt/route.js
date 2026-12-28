import authenticate from '@/utils/authenticate';
import jsonRes from '@/utils/response';
import student from '@/models/student';
import Logs from '@/models/log';
import mongoose from 'mongoose';
import { sendByPhone, getActiveZaloAccount, extractSendUid, sendResponseOk, sendResponseError } from '@/function/zalo-sender';

export async function PATCH(request) {
    try {
        const { user, body } = await authenticate(request);
        const { _id, cmt } = body;
        if (!_id || !cmt) {
            return jsonRes(400, { status: false, message: "Thiếu thông tin cần thiết" });
        }
        const query = mongoose.Types.ObjectId.isValid(_id) ? { _id } : { ID: _id };
        let studentone = await student.findOne(query);
        if (!studentone) {
            return jsonRes(404, { status: false, message: "Không tìm thấy học sinh" });
        }
        if (!studentone.Phone) {
            return jsonRes(400, { status: false, message: "Học sinh không có số điện thoại" });
        }
        const zaloAccount = await getActiveZaloAccount();
        let sen = await sendByPhone(zaloAccount._id, { phone: studentone.Phone, text: cmt });
        const ok = sendResponseOk(sen);
        const errMsg = sendResponseError(sen);
        try {
            if (user?.id || user?._id) {
                await Logs.create({
                    status: {
                        status: ok,
                        message: ok ? 'Gửi nhận xét qua Zalo thành công' : (errMsg || 'Gửi nhận xét thất bại'),
                        data: {
                            error_code: ok ? 0 : -1,
                            error_message: ok ? '' : errMsg,
                            message: cmt,
                            targetType: 'phone',
                            recipients: [studentone.Phone],
                            recipientNames: [studentone.Name || studentone.ID || studentone.Phone],
                        },
                    },
                    type: 'sendMessage',
                    createBy: user.id || user._id,
                    student: studentone._id,
                    zalo: zaloAccount._id,
                    schedule: null,
                });
            }
        } catch (logErr) {
            console.error('[api/cmt] log error:', logErr.message);
        }
        if (ok) {
            const resolvedUid = extractSendUid(sen);
            if (resolvedUid) {
                await student.findByIdAndUpdate(studentone._id, { $set: { Uid: resolvedUid } });
            }
            return jsonRes(200, { status: true, message: "Cập nhật thành công" });
        }
        return jsonRes(400, { status: false, message: sendResponseError(sen) || "Gửi tin nhắn thất bại" });
    } catch (err) {
        console.error('API /api/cmt error:', err);
        return jsonRes(500, { status: false, message: err.message || "Lỗi máy chủ" });
    }
}
