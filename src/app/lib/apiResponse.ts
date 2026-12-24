export async function readApiJson<T>(response: Response): Promise<T> {
  const body = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  if (!body.trim()) {
    throw new Error(`Máy chủ trả về nội dung rỗng (HTTP ${response.status}).`);
  }
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error(`Máy chủ trả về dữ liệu không phải JSON (HTTP ${response.status}).`);
  }
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`Máy chủ trả về JSON không hợp lệ (HTTP ${response.status}).`);
  }
}
