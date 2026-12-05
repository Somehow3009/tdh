const internalErrorPattern = /(?:prisma|sql(?:ite| server)?|sqlstate|database|query engine|constraint failed|\bP\d{4}\b|stack trace|\bstack\b|\bEPERM\b|\bECONNRESET\b|\bECONNREFUSED\b|cannot find module|internal server error|request failed with status code|items\[\d+\].*no source workbook baseline)/i;

export function friendlyErrorMessage(error: unknown, fallback = "Chưa thể hoàn tất thao tác. Vui lòng kiểm tra dữ liệu và thử lại."): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (!raw.trim()) return fallback;
  if (/no source workbook baseline/i.test(raw)) {
    return "Chưa có dữ liệu giá cho mức hoàn thiện đã chọn. Hãy chọn phương án khác hoặc gửi yêu cầu để Phòng Kỹ thuật và Phòng Báo giá thẩm định.";
  }
  if (/unable to authenticate|invalid credentials|invalid password/i.test(raw)) {
    return "Không đăng nhập được. Hãy kiểm tra tên đăng nhập và mật khẩu.";
  }
  if (/ECONNRESET|ECONNREFUSED|fetch failed|network error/i.test(raw)) {
    return "Không kết nối được máy chủ. Hãy kiểm tra trạng thái máy chủ rồi thử lại.";
  }
  if (/is required|must be|must contain|must have|invalid (input|request|field)|positive number/i.test(raw)) {
    return "Thông tin nhập chưa hợp lệ hoặc còn thiếu. Hãy kiểm tra các trường bắt buộc rồi thử lại.";
  }
  if (internalErrorPattern.test(raw)) return fallback;
  return raw;
}
