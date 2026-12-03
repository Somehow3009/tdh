# Hướng dẫn chạy thử trên máy Windows

Tài liệu này hướng dẫn giải nén source ZIP và chạy thử ứng dụng trên một máy Windows. Đây không phải hướng dẫn triển khai production.

> **Trạng thái hiện tại:** schema và dữ liệu từ backup SQLite đã được chuyển sang database SQL Server thử nghiệm `DTHPortal`, và đã kiểm tra số dòng, checksum nội dung, CHECK constraints, quan hệ khóa ngoại. Đây vẫn là môi trường thử nghiệm, chưa phải production.

## 1. Chuẩn bị

- Giải nén ZIP tải từ GitHub vào một thư mục có quyền ghi.
- Cài Node.js phiên bản 20 trở lên. npm được cài kèm Node.js.
- Nếu cần dữ liệu có sẵn, sử dụng bản sao database đã được duyệt để chia sẻ. File `tdh_quotation.db` không nằm trong ZIP GitHub và có thể chứa thông tin khách hàng, báo giá, đơn giá hoặc tài khoản.
- Không gửi file `.env` đã điền secret hoặc mật khẩu cùng source ZIP.

## 2. Chuẩn bị database và file `.env`

Tạo `.env` từ `.env.example`, rồi cấu hình `DATABASE_URL` để kết nối tới database SQL Server thử nghiệm riêng. Không dùng `master`, không nhập thông tin kết nối vào `.env.example`, và không trỏ ứng dụng vào database đang được người khác sử dụng.

Nếu database nằm ở vị trí khác, chỉnh `DATABASE_URL` trong `.env` cho đúng vị trí. Không trỏ ứng dụng vào database đang được người khác sử dụng và không ghi đè database gốc.

Tạo `.env` từ file mẫu. Lệnh sau không ghi đè `.env` nếu file đã tồn tại:

```powershell
if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
} else {
  Write-Output ".env đã tồn tại; hãy kiểm tra file hiện có, không ghi đè."
}
```

Tạo một `JWT_SECRET` ngẫu nhiên ngay trên máy chạy thử:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Chép giá trị được in ở terminal vào trường `JWT_SECRET` trong `.env`, rồi lưu file. Không dùng chung secret giữa các máy và không gửi `.env` đã điền secret.

`TDH_SEED_PASSWORD` chỉ cần thiết nếu chủ động tạo một database dùng thử hoàn toàn mới và đã kiểm tra nội dung seed. Không dùng seed lên database có dữ liệu nghiệp vụ.

## 3. Cài thư viện và build

Mở PowerShell tại thư mục gốc dự án và chạy:

```powershell
npm ci
npx prisma generate
npm run server:build
npm run build
```

Hãy build chính ZIP sẽ bàn giao. Build thành công trên một working copy khác không xác nhận rằng ZIP này có cùng source hoặc build được.

## 4. Chạy ứng dụng ở chế độ phát triển

Mở hai cửa sổ PowerShell tại thư mục gốc dự án.

**Cửa sổ 1 — API Express:**

```powershell
npm run server:dev
```

**Cửa sổ 2 — giao diện Next.js:**

```powershell
npm run dev
```

Mở <http://localhost:3000> trên trình duyệt. API có health check tại <http://localhost:4000/api/health>. `API_ORIGIN=http://localhost:4000` giả định cả hai tiến trình đang chạy trên cùng máy.

## 5. Chạy bản đã build

Trước tiên hoàn tất các lệnh build ở mục 3. Sau đó mở hai cửa sổ PowerShell tại thư mục gốc dự án.

**Cửa sổ 1 — API đã build:**

```powershell
npm run server:start
```

**Cửa sổ 2 — giao diện đã build:**

```powershell
npm run start
```

Mở <http://localhost:3000>.

## 6. Tài khoản dùng thử

Không dùng tài khoản hoặc mật khẩu thật của nhân viên. Chỉ tạo tài khoản tạm trên database dùng thử.

Nếu ZIP cụ thể có tính năng quản lý người dùng, System Admin có thể tạo các tài khoản tạm trong trang Admin. Ứng dụng sinh mật khẩu tạm và chỉ hiển thị một lần; người dùng phải đổi mật khẩu ở lần đăng nhập đầu tiên. Gửi từng mật khẩu qua kênh bảo mật được công ty phê duyệt, tách riêng khỏi ZIP và tài liệu này.

Các vai trò có thể chọn để kiểm tra:

- `SALES_STAFF`: tạo và xem RFQ của mình.
- `SALES_MANAGER`: xem và xử lý RFQ thuộc Sales.
- `TECH_STAFF` / `TECH_MANAGER`: xử lý bước kỹ thuật và BOM.
- `PRICING_STAFF` / `PRICING_MANAGER`: xử lý giá và costing.
- `EXECUTIVE`: kiểm tra phê duyệt cấp điều hành và dashboard.
- `SYSTEM_ADMIN`: chỉ cần nếu muốn kiểm tra trang quản trị tài khoản.

Chỉ tạo các vai trò cần thiết cho buổi demo; thu hồi hoặc vô hiệu hóa tài khoản dùng thử sau đó theo quy định công ty. Kiểm tra ZIP thực tế có chức năng Admin trước khi dựa vào quy trình này.

Nếu ZIP có script seed, không mặc định chạy script này. Hãy xem script làm thay đổi những dữ liệu nào và chỉ chạy trên database dùng thử mới, tách biệt. Không chạy `npm run db:seed` lên database có dữ liệu nghiệp vụ.

## 7. Lưu ý an toàn và tương thích database

- Giữ nguyên database gốc; làm việc trên bản sao đã được duyệt và giữ backup có thể khôi phục.
- Không chạy `npx prisma db push` lên database được bàn giao nếu chưa có phê duyệt, backup đã xác minh và quy trình khôi phục.
- Database từ source mới hơn có thể không tương thích với schema trong ZIP. Nếu Prisma báo thiếu bảng hoặc cột, dừng lại để xác minh phiên bản; không thử sửa schema trên bản database duy nhất.
- Database lưu dữ liệu; schema nằm trong `prisma/schema.prisma`. Hai phiên bản phải tương thích với nhau.

## 8. Xử lý một số lỗi thường gặp

- **API báo thiếu cấu hình `JWT_SECRET`:** điền secret riêng vào `.env`, lưu file và khởi động lại API.
- **Giao diện không kết nối được API:** xác nhận API đang chạy ở cổng 4000 và `API_ORIGIN` trỏ đúng địa chỉ.
- **Lỗi Prisma hoặc database:** kiểm tra `DATABASE_URL`, quyền truy cập SQL Server, cổng TCP/firewall và trạng thái migration của database thử nghiệm. Không chạy lệnh thay đổi schema để thử khắc phục trên database dùng chung.
- **Cổng đang được sử dụng:** nhờ IT kiểm tra tiến trình đang dùng cổng đó trước khi đổi cấu hình. Nếu đổi cổng API, cập nhật `API_PORT` và `API_ORIGIN` cho khớp.

## 9. Danh sách trước khi bàn giao

1. Xác nhận ZIP là đúng phiên bản GitHub dự định dùng và build chính ZIP đó.
2. Gửi `.env.example`, không gửi `.env` đã điền giá trị thật.
3. Chỉ gửi database đã được duyệt; không kèm các file backup hoặc database local khác.
4. Gửi mật khẩu tạm qua kênh bảo mật riêng.
5. Nói rõ đây là bản chạy thử trên máy cá nhân, chưa phải môi trường production.
