export async function pollPendingCampaignsJob() {
    // Zalo Web gửi trực tiếp và ghi log ngay lập tức, không còn chiến dịch bất đồng bộ qua ZaloLite.
    return { count: 0 };
}
