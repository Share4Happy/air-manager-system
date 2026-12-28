import { Schema, model, models } from "mongoose";

const TaskSchema = new Schema({
    person: {
        name: { type: String, required: true },
        phone: { type: String },
        uid: { type: Array, default: [] },
        type: { type: Boolean },
        _id: { type: String }
    },
    history: { type: Schema.Types.ObjectId, ref: "logmes" },
    status: { type: Boolean, default: false },
    campaignId: { type: String, default: '' },
    scheduledFor: { type: Date, required: true },
});

const ScheduledJobSchema = new Schema(
    {
        jobName: {
            type: String,
            required: [true, "Vui lòng nhập tên lịch trình."],
            trim: true,
        },
        actionType: {
            type: String,
            enum: ["sendMessage", "addFriend", "findUid", "checkFriend"],
            required: true,
        },
        zaloAccount: {
            type: Schema.Types.ObjectId,
            ref: "zaloaccount",
            required: true,
        },

        config: {
            messageTemplate: String,
            imageDataUrl: { type: String, default: '' },
            imageName: { type: String, default: '' },
            actionsPerHour: {
                type: Number,
                required: true,
                min: 1,
                max: 30,
            },
        },
        estimatedCompletionTime: { type: Date, default: null },

        tasks: [TaskSchema],

        statistics: {
            total: { type: Number, default: 0 },
            completed: { type: Number, default: 0 },
            failed: { type: Number, default: 0 },
        },
        campaignId: { type: String, default: '' },
        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "user",
            required: true,
        },
    },
    {
        timestamps: true,
    },
);

const ScheduledJob =
    models.scheduledjob || model("scheduledjob", ScheduledJobSchema);

export default ScheduledJob;
