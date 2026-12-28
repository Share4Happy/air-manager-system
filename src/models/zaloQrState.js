import { Schema, model, models } from 'mongoose';

const ZaloQrStateSchema = new Schema(
    {
        sessionId: { type: String, required: true, unique: true, index: true },
        userId: { type: String, required: true, index: true },
        encryptedState: { type: String, required: true },
        lockedUntil: { type: Date, default: null },
        expiresAt: { type: Date, required: true, index: { expires: 30 } },
    },
    { timestamps: true }
);

const ZaloQrState = models.zaloqrstate || model('zaloqrstate', ZaloQrStateSchema);

export default ZaloQrState;
