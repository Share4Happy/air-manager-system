import { NextResponse } from 'next/server';
import connectDB from '@/config/connectDB';
import { isValidObjectId } from 'mongoose';
import PostCourse from '@/models/course';
import PostStudent from '@/models/student';
import authenticate from '@/utils/authenticate';
import { reloadStudent, reloadCourse } from '@/data/actions/reload';
import jsonRes from '@/utils/response';
import { course_data } from '@/data/actions/get';

export async function POST(request, { params }) {
    try {
        const { id } = await params;
        const { user, body } = await authenticate(request);
        if (!user) {
            return jsonRes(401, { status: false, mes: 'Xác thực không thành công.' });
        }
        const courseone = await course_data(id);
        const isAdminOrAcademic = user.role.includes('Admin') || user.role.includes('Academic') || courseone.TeacherHR == user.id
        if (!isAdminOrAcademic) { return jsonRes(403, { status: false, mes: 'Bạn không có quyền thực hiện chức năng này.' }); }
        const { students } = body;
        if (!id || !Array.isArray(students) || students.length === 0) {
            return jsonRes(400, { status: false, mes: 'Thiếu ID khóa học hoặc danh sách học sinh trống.' });
        }
        if (!isValidObjectId(id)) {
            return jsonRes(400, { status: false, mes: 'ID khóa học không hợp lệ.' });
        }
        await connectDB();
        const course = await PostCourse.findById(id, { Detail: 1, ID: 1, Student: 1 }).lean();
        if (!course) {
            return jsonRes(404, { status: false, mes: 'Không tìm thấy khóa học.' });
        }
        const Session = (await import('@/models/session')).default;
        const Attendance = (await import('@/models/attendance')).default;

        const sessions = await Session.find({ $or: [{ course: id }, { courseCode: course.ID }] }).lean();
        const existingStudentIDsInCourse = new Set((course.Student || []).map(s => s.ID));
        const newStudentIDsToAdd = students.filter(studentIdString => !existingStudentIDsInCourse.has(studentIdString));
        if (newStudentIDsToAdd.length === 0) {
            return jsonRes(200, { status: true, mes: 'Tất cả học sinh đã có trong khóa học.' });
        }

        // Khởi tạo mảng Learn cho các buổi học chính thức (không tự thêm vào buổi học bù cũ)
        const officialDetails = (course.Detail || []).filter(d => d.Type !== 'Học bù' && d.Type !== 'makeup');
        const initialLearn = officialDetails.map(d => ({
            Lesson: d._id,
            Checkin: 0,
            Cmt: [],
            CmtFn: '',
            Note: '',
            Image: [],
            absenceReason: '',
            makeupStatus: 'NOT_REQUIRED'
        }));

        const newStudentDocs = newStudentIDsToAdd.map(studentId => ({
            ID: studentId,
            Learn: initialLearn
        }));

        const studentBulkUpdateOps = newStudentIDsToAdd.map(studentId => {
            const newCourseEntry = { course: id, tuition: null, status: 0 };
            const newLearningStatus = { status: 2, act: 'học', note: `Tham gia khóa học ${course.ID}`, date: new Date() };
            return { updateOne: { filter: { ID: studentId }, update: { $push: { Course: newCourseEntry, Status: newLearningStatus } } } };
        });

        // Insert Attendances into LMS collection (loại trừ các buổi học bù cũ)
        const officialSessions = sessions.filter(s => s.type !== 'Học bù' && s.type !== 'makeup');
        const sessionList = officialSessions.length > 0
            ? officialSessions
            : officialDetails.map((d, i) => ({ _id: d._id, buoi: i + 1 }));

        const attDocs = [];
        newStudentIDsToAdd.forEach(studentId => {
            sessionList.forEach(ses => {
                attDocs.push({
                    session: ses._id,
                    course: id,
                    courseCode: course.ID,
                    studentId: studentId,
                    checkin: 0,
                    cmt: [],
                    cmtFn: '',
                    note: '',
                    images: [],
                    absenceReason: '',
                    makeupStatus: 'NOT_REQUIRED'
                });
            });
        });

        await Promise.all([
            PostStudent.bulkWrite(studentBulkUpdateOps),
            PostCourse.findByIdAndUpdate(id, { $push: { Student: { $each: newStudentDocs } } }),
            attDocs.length > 0 ? Attendance.insertMany(attDocs, { ordered: false }).catch(err => console.error('Attendance.insertMany error in add student to course:', err.message)) : Promise.resolve()
        ]);
        await reloadStudent();
        await reloadCourse(id, course.ID);
        (course.Detail || []).forEach(d => {
            if (d._id) {
                const { revalidateTag } = require('next/cache');
                try { revalidateTag(`data_lesson${d._id}`, 'max'); } catch {}
            }
        });
        return jsonRes(200, { status: true, mes: `Thêm thành công ${newStudentDocs.length} học sinh.` });
    } catch (err) {
        console.error('[API_COURSE_ADD_STUDENT_ERROR]', err);
        return jsonRes(500, { status: false, mes: err.message || 'Lỗi máy chủ' });
    }
}

export async function PUT(req, { params }) {
    try {
        const { id: courseId } = await params;
        const { studentId, action, note } = await req.json();
        if (!courseId || !studentId || !action || !note) {
            return NextResponse.json({ status: false, mes: 'Thiếu thông tin (courseId, studentId, action, note).' }, { status: 400 });
        }
        if (!isValidObjectId(courseId)) {
            return NextResponse.json({ status: false, mes: 'ID khóa học không hợp lệ.' }, { status: 400 });
        }
        await connectDB();
        const [student, course] = await Promise.all([
            PostStudent.findOne({ ID: studentId }),
            PostCourse.findById(courseId, { ID: 1, Detail: 1 }).lean()
        ]);
        if (!student) {
            return NextResponse.json({ status: false, mes: 'Không tìm thấy học sinh.' }, { status: 404 });
        }
        if (!course) {
            return NextResponse.json({ status: false, mes: 'Không tìm thấy khóa học.' }, { status: 404 });
        }

        const Attendance = (await import('@/models/attendance')).default;
        const otherCourses = (student.Course || []).filter(c => c.course?.toString() !== courseId);
        const isStillLearning = otherCourses.some(c => c.status === 0);
        const newStatus = {
            status: isStillLearning ? 2 : 1,
            act: 'chờ',
            date: new Date(),
            note: note,
        };
        let updateCoursePromise, updateStudentPromise, updateAttendancePromise, successMessage;

        const courseFilter = course.ID 
            ? { $or: [{ course: courseId }, { courseCode: course.ID }], studentId }
            : { course: courseId, studentId };

        switch (action) {
            case 'remove':
                updateCoursePromise = PostCourse.updateOne(
                    { _id: courseId },
                    { $pull: { Student: { ID: studentId } } }
                );
                updateStudentPromise = PostStudent.updateOne(
                    { ID: studentId },
                    {
                        $pull: { Course: { course: courseId } },
                        $push: { Status: newStatus }
                    }
                );
                // Xóa toàn bộ bản ghi điểm danh của học sinh trong khóa này
                updateAttendancePromise = Attendance.deleteMany(courseFilter);
                successMessage = `Đã xóa học sinh ${studentId} khỏi khóa học.`;
                break;

            case 'reserve':
                updateCoursePromise = PostCourse.updateOne(
                    { _id: courseId, 'Student.ID': studentId },
                    { $pull: { 'Student.$.Learn': { Checkin: 0 } } }
                );
                updateStudentPromise = PostStudent.updateOne(
                    { ID: studentId, 'Course.course': courseId },
                    {
                        $set: { 'Course.$.status': 1 },
                        $push: { Status: newStatus }
                    }
                );
                // Xóa các bản ghi điểm danh chưa học (checkin = 0), bảo toàn các buổi đã học
                updateAttendancePromise = Attendance.deleteMany({
                    ...courseFilter,
                    checkin: 0
                });
                successMessage = `Đã bảo lưu kết quả cho học sinh ${studentId}.`;
                break;
            default:
                return NextResponse.json({ status: false, mes: 'Hành động không hợp lệ.' }, { status: 400 });
        }
        const [courseResult, studentResult] = await Promise.all([
            updateCoursePromise,
            updateStudentPromise,
            updateAttendancePromise.catch(err => console.error('Attendance.deleteMany error in course student PUT:', err.message))
        ]);
        if (courseResult.modifiedCount === 0 && studentResult.modifiedCount === 0) {
            return NextResponse.json({ status: false, mes: 'Không có gì thay đổi.' }, { status: 404 });
        }

        // Revalidate cache toàn bộ buổi học của khóa
        const { revalidateTag } = require('next/cache');
        (course.Detail || []).forEach(d => {
            if (d._id) {
                try { revalidateTag(`data_lesson${d._id}`, 'max'); } catch {}
            }
        });

        await reloadCourse(courseId, course.ID);
        await reloadStudent();
        return NextResponse.json({ status: true, mes: successMessage }, { status: 200 });
    } catch (err) {
        console.error('[API_COURSE_UPDATE_STUDENT_ERROR]', err);
        return NextResponse.json({ status: false, mes: err.message || 'Lỗi máy chủ' }, { status: 500 });
    }
}