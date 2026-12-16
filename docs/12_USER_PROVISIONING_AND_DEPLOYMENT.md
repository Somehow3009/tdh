# Hướng dẫn triển khai ứng dụng với SQL Server

Tài liệu này dành cho người quản lý máy chủ. Hướng dẫn bao gồm cấu hình ứng dụng, kết nối SQL Server, chạy migration và kiểm tra sau triển khai. Cách cấu hình Azure VM, App Service, reverse proxy, TLS và trình quản lý tiến trình tùy thuộc vào hạ tầng thực tế; người quản lý máy chủ chọn phương án phù hợp.

## 1. Trạng thái source và database

- Ứng dụng gồm hai tiến trình Node.js: giao diện Next.js và API Express. Mặc định Next.js dùng cổng `3000`, API dùng cổng `4000`.
- Phiên bản ứng dụng hiển thị ở góc dưới bên phải thẻ đăng nhập. Trước mỗi lần phát hành source mới, cập nhật `APP_VERSION` trong `src/shared/appVersion.ts` theo dạng `yyyyMMddVxx.x`; ghi lại phiên bản cùng commit/ZIP đã bàn giao để có thể đối chiếu.
- Prisma schema hiện dùng SQL Server. Các cột ID/khóa ngoại đã chuyển sang `BIGINT`; API biểu diễn ID dưới dạng chuỗi để tránh sai số số nguyên trong JavaScript.
- Database `DTHPortal` đã được chuyển dữ liệu từ SQLite và kiểm tra đối chiếu trên môi trường thử nghiệm. Đây là database thử nghiệm cô lập, không mặc định là database production.
- Source ZIP chỉ chứa mã nguồn và migration, không chứa file SQLite hoặc dữ liệu production. Nếu cấu hình ứng dụng trỏ tới chính database đã chuyển đổi, ứng dụng sẽ đọc dữ liệu ở đó. Nếu trỏ tới database mới, database đó chưa có dữ liệu nghiệp vụ.
- Backup SQL Server đã tạo nhưng chưa xác minh được bằng thao tác restore. Trước khi dùng production, cần backup và thử khôi phục trong môi trường được cấp quyền.

## 2. Chuẩn bị trước khi cài đặt

Người quản lý máy chủ cần xác nhận:

1. Nền tảng chạy ứng dụng và cách giữ cho cả hai tiến trình luôn hoạt động sau khi khởi động lại.
2. Tên máy chủ, cổng, tên database SQL Server, tài khoản migration có quyền DDL cần thiết và tài khoản runtime của ứng dụng. Không dùng tài khoản `sa` hoặc tài khoản quản trị SQL Server cho ứng dụng.
3. Máy chạy ứng dụng có thể kết nối tới SQL Server qua mạng và firewall cho phép kết nối cần thiết.
4. Node.js 20 trở lên và npm được cài trên môi trường build/runtime.
5. Có phương án HTTPS, reverse proxy, log, giám sát, backup và khôi phục dữ liệu.

Không gửi mật khẩu SQL Server hoặc `JWT_SECRET` trong source ZIP, GitHub, email thông thường hoặc tài liệu này. Cấu hình giá trị thật qua kho secret/cấu hình bảo mật của máy chủ.

## 3. Chọn database đích và xử lý schema

### Nếu dùng database `DTHPortal` đã chuyển đổi

1. DBA xác nhận đây đúng là database được phép dùng cho môi trường cần triển khai.
2. Kiểm tra backup/khôi phục và quyền runtime của tài khoản ứng dụng.
3. Cấu hình `DATABASE_URL` trỏ đúng database đó.
4. Chạy `npx prisma migrate status` để kiểm tra lịch sử migration. Các migration đã được áp dụng trên database này. Nếu cần migration mới, chỉ chạy `npx prisma migrate deploy` sau khi được phê duyệt, có backup phù hợp và dùng tài khoản migration được cấp quyền cần thiết.

Không chạy importer lên database này: dữ liệu SQLite đã được nhập và đối chiếu.

### Nếu dùng một database SQL Server mới, đang trống

1. DBA tạo database, tài khoản riêng để áp dụng migration và tài khoản runtime riêng cho ứng dụng. Tài khoản runtime chỉ nên có quyền cần thiết để ứng dụng đọc/ghi dữ liệu.
2. Cấu hình kết nối và xác nhận ứng dụng truy cập được database.
3. DBA cấp tạm thời cấu hình kết nối migration có quyền DDL cần thiết; chạy `npx prisma migrate deploy` để áp dụng các migration trong source và tạo schema.
4. Sau khi migration thành công, cấu hình `DATABASE_URL` runtime bằng tài khoản ứng dụng có quyền hạn chế; không để ứng dụng chạy thường xuyên bằng tài khoản migration.

Migration chỉ tạo/cập nhật cấu trúc; nó không tự mang các đơn hàng hay tài khoản từ SQLite sang database mới. Nếu cần dữ liệu cũ, phải lập kế hoạch nhập dữ liệu riêng, sao lưu và kiểm tra trước trên môi trường thử nghiệm. Script importer trong dự án được bảo vệ để dùng với database thử nghiệm phù hợp; không tìm cách bỏ qua các kiểm tra đó hoặc chạy trực tiếp trên production.

Không dùng `prisma db push` thay cho migration đã được quản lý. Không chạy seed, importer hoặc lệnh xóa/làm mới dữ liệu tùy tiện trên database dùng chung.

## 4. Cấu hình biến môi trường

Tạo cấu hình môi trường riêng trên máy chủ dựa trên [.env.example](../.env.example). Không đưa file `.env` thật vào ZIP hoặc Git.

Các giá trị chính:

```env
DATABASE_URL="sqlserver://<SQL_HOST>:<SQL_PORT>;database=<DATABASE_NAME>;user=<APP_LOGIN>;password=<SECRET>;encrypt=true;trustServerCertificate=false"
API_PORT="4000"
API_ORIGIN="http://127.0.0.1:4000"
JWT_SECRET="<UNIQUE_HIGH_ENTROPY_SECRET>"
```

- Thay toàn bộ phần trong dấu `<...>` bằng cấu hình được DBA/administrator cấp; không dùng nguyên văn các placeholder.
- `DATABASE_URL` phải trỏ đúng database ứng dụng, không trỏ tới `master`. Khi chạy migration trên database mới, dùng riêng cấu hình/tài khoản migration được DBA cấp; cấu hình runtime sau đó phải dùng tài khoản ứng dụng có quyền hạn chế.
- `API_ORIGIN` là địa chỉ mà tiến trình Next.js dùng để gọi API. Giá trị `127.0.0.1` chỉ phù hợp khi cả hai tiến trình cùng máy/mạng namespace. Nếu chạy tách máy hoặc tách container, dùng địa chỉ nội bộ mà Next.js truy cập được.
- `JWT_SECRET` phải được tạo riêng cho môi trường này, giữ bí mật và không tái sử dụng secret local.
- `TDH_PDF_FONT_PATH` chỉ cần thiết nếu xuất PDF cần chỉ định font TTF có glyph tiếng Việt.
- Không cấu hình `TDH_SEED_PASSWORD` trong production. Không seed tài khoản mẫu vào database production.

## 5. Cài đặt và build source

Tải ZIP từ nhánh/commit đã được duyệt, giải nén trên máy build hoặc máy chủ, rồi chạy tại thư mục gốc dự án:

```powershell
npm ci
npx prisma generate
npx prisma migrate status
```

Sau khi xác nhận database đích và được phép áp dụng migration, chạy:

```powershell
npx prisma migrate deploy
npm run server:build
npm run build
```

`npm ci` dùng lockfile để cài đúng phiên bản dependency. Không chạy lệnh `npm run db:seed` trong quá trình deploy thông thường.

## 6. Khởi chạy hai tiến trình

Ứng dụng cần cả API và giao diện chạy đồng thời:

```powershell
npm run server:start
```

```powershell
npm run start
```

Lệnh đầu khởi chạy Express API (mặc định cổng `4000`); lệnh thứ hai khởi chạy Next.js (mặc định cổng `3000`). Trong production, cấu hình hệ thống quản lý dịch vụ/process phù hợp để tự khởi động lại khi lỗi hoặc khi máy chủ khởi động lại; không phụ thuộc vào hai cửa sổ terminal đăng nhập thủ công.

Reverse proxy/TLS cần được cấu hình theo hạ tầng. Chỉ mở các cổng thật sự cần thiết; không công khai cổng SQL Server ra Internet. `API_ORIGIN` phải khớp với địa chỉ API nhìn thấy từ tiến trình Next.js.

## 7. Kiểm tra sau khi triển khai

Trên staging trước, sau đó mới nghiệm thu production:

1. Xác nhận cả hai tiến trình khởi động và ghi log bình thường.
2. Xác nhận ứng dụng kết nối đúng SQL Server/database, không phải database local hoặc `master`.
3. Đăng nhập bằng tài khoản đã được cấp trong database đích.
4. Kiểm tra đọc dữ liệu hiện có; tạo một bản ghi thử chỉ trên môi trường được phép.
5. Kiểm tra các luồng cần dùng như xem RFQ/báo giá, phân quyền và xuất PDF nếu được bật.
6. Xác nhận có backup, quy trình khôi phục và người chịu trách nhiệm xử lý sự cố.

Nếu database mới chưa có tài khoản, thống nhất trước quy trình tạo System Admin ban đầu. Không dùng tài khoản mẫu hoặc mật khẩu dùng chung mà chưa được phê duyệt.

## 8. Cấp tài khoản người dùng

- System Admin có thể tạo từng tài khoản trong trang Admin hoặc nhập file `.xlsx` tối đa 500 dòng.
- Các cột mẫu: `username`, `fullName`, `role`, `departmentCode`, `positionLevel` và `managerUsername` (không bắt buộc).
- Hệ thống kiểm tra toàn bộ file trước khi tạo. Dòng sai hoặc username trùng sẽ khiến cả lô không được tạo.
- Hệ thống tạo mật khẩu tạm ngẫu nhiên và chỉ hiển thị một lần. Ở lần đăng nhập đầu, người dùng đặt mật khẩu riêng (tối thiểu 12 ký tự) và không phải nhập lại mật khẩu tạm.
- Người dùng có thể tự đổi mật khẩu từ menu hồ sơ; thao tác tự đổi yêu cầu mật khẩu hiện tại. Sau khi đổi, phiên mới được cấp cho thiết bị đang dùng và các phiên cũ bị vô hiệu hóa.
- Khi quên mật khẩu, Admin chỉ có thể cấp mật khẩu tạm mới, không xem hoặc khôi phục mật khẩu người dùng đã đặt. Việc cấp lại vô hiệu hóa phiên cũ; người dùng đăng nhập bằng mật khẩu tạm rồi đặt mật khẩu riêng.
- Gửi thông tin đăng nhập qua kênh riêng đáng tin cậy; không commit hoặc gửi file CSV chứa mật khẩu.
