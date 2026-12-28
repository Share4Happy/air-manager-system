import { Schema, model, models } from "mongoose";

const ZaloGroupSchema = new Schema(
    {
        groupId: { type: String, required: true, trim: true },
        name: { type: String, default: '', trim: true },
        totalMember: { type: Number, default: 0 },
    },
    { _id: false }
);

const ZaloAccountSchema = new Schema(
    {
        botId: { type: String, trim: true },
        uid: { type: String, trim: true },
        name: { type: String, required: true, trim: true },
        phone: { type: String },
        phoneMasked: { type: String, default: '' },
        avt: { type: String },
        authType: { type: String, enum: ['zalo_web', 'zalolite'], default: 'zalo_web' },
        encryptedSession: { type: String, default: '', select: false },
        sessionStatus: { type: String, enum: ['active', 'expired', 'logged_out'], default: 'logged_out' },
        sessionActivatedAt: { type: Date, default: null },
        cookieExpiresAt: { type: Date, default: null },
        knownGroups: { type: [ZaloGroupSchema], default: [] },
        rateLimitPerMinute: { type: Number, default: 10 },
        minDelayMs: { type: Number, default: 2000 },
        rateLimitPerHour: { type: Number, required: true, default: 30 },
        is_active: { type: Boolean, default: true },
        action: { type: [{ type: Schema.Types.ObjectId, ref: 'scheduledjob' }], default: [] },
        roles: {
            type: [{ type: Schema.Types.ObjectId, ref: 'user' }],
            default: []
        },
        proxy: { type: String, default: '' },
    },
    { timestamps: true },
);

const ZaloAccount =
    models.zaloaccount || model("zaloaccount", ZaloAccountSchema);

export default ZaloAccount;
