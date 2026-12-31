# Bộ demo luồng duyệt Director

## Mục đích và phạm vi

Bộ dữ liệu này dành riêng cho kiểm thử/demo trên database `DTHPortal`. Các báo giá và tài khoản mới đều có tiền tố `DEMO`; không sửa mật khẩu, vai trò hay người duyệt đã cấu hình của Director/Executive.

Migration `20261225000000_sales_team_roles` chỉ bổ sung `SALES_TEAM_LEAD` và `SALES_DIRECTOR` vào role constraint của SQL Server, đồng thời giữ các role cũ để tương thích. Full backup gần nhất đã xác minh trước khi ghi dữ liệu: 22/12/2026. Routing vẫn trỏ tới Director hiện hữu `salesmgr` và Executive `exec`.

## Tài khoản

| Username | Vai trò | Gán nhóm |
|---|---|---|
| `demo_sales_staff` | `SALES_STAFF` | `demo_sales_lead` |
| `demo_out011_staff` | `SALES_STAFF` | `demo_sales_lead`; tài khoản riêng để thử OUT_01.1 |
| `demo_sales_lead` | `SALES_TEAM_LEAD` | Không có quản lý trực tiếp |
| `salesmgr` | Director hiện hữu; role DB cũ `SALES_MANAGER` được ứng dụng chuẩn hóa khi đăng nhập | Không thay đổi |
| `exec` | Executive hiện hữu | Không thay đổi |

Mật khẩu của các tài khoản demo được cung cấp riêng trong phiên chat; đổi mật khẩu sau khi thử nghiệm. Không lưu mật khẩu vào tài liệu này.

## Sản phẩm mẫu có dữ liệu giá

Chọn cấu hình sàn trong nhà `INT_04.8` — Engineer Ash Thermo S, quy cách `18 × 145 × 1200 mm`, đơn vị `m²`, số lượng mẫu `10 m²`. Giá nguồn đã có cho cả phương án sơn và không sơn. Hệ thống đang dùng profile `WB-8BE6AA5950CCF700` cho phương án sơn trong các báo giá mẫu.

Để thử OUT_01.1, dùng profile sơn hoàn thiện `WB-CFF5D2693ED1B05B`, đơn vị `m²`, số lượng `10 m²`, hệ số `1.0`. Theo mapping đã được xác nhận, giá Thermo S áp dụng cho dải chiều dài nguồn 2–6 m (bước 1 m); giá đề xuất mẫu là `7.260.000 VND` trước VAT.

## Báo giá đã tạo

| RFQ | Khách hàng/dự án DEMO | Trạng thái hiện tại | Dùng để thử |
|---|---|---|---|
| `TDSW-2026-9643D3A8` | Staff to Team Lead walkthrough | `PENDING_SALES_MGR`, đang chờ Team Lead `demo_sales_lead` | Thực hiện bước Team Lead duyệt rồi chuyển tới Director |
| `TDSW-2026-172ADDC6` | Standard approval | `PENDING_SALES_MGR`, đang chờ Director `salesmgr` | Director phê duyệt bình thường |
| `TDSW-2026-8694BB3C` | Return and revise | `PENDING_SALES_MGR`, đang chờ Director | Director từ chối có lý do; Staff mở lại, sửa và gửi phiên bản mới |
| `TDSW-2026-58ECC286` | Discount adjustment | `PENDING_SALES_MGR`, đang chờ Director | Báo giá một profile, dùng để duyệt tiêu chuẩn; dùng RFQ `TDSW-2026-853FDA16` cho chỉnh hệ số |
| `TDSW-2026-3430423B` | 40 percent deposit | `PENDING_SALES_MGR`, đang chờ Director | Xem lý do tạm ứng 40% và quyết định |
| `TDSW-2026-D8095645` | Team Lead direct to Director | `PENDING_SALES_MGR`, đang chờ Director | Báo giá do Team Lead tạo, bỏ qua bước duyệt Team Lead |
| `TDSW-2026-853FDA16` | Multi-item discount adjustment | `PENDING_SALES_MGR`, đang chờ Director | Báo giá hai hạng mục; thử chỉnh hệ số từng hạng mục và hệ số toàn đơn |
| `TDSW-2026-09F2CB65` | Executive control - multiplier 0.94 | `PENDING_EXEC`, đang chờ Executive `exec` | Kiểm tra hệ số dưới 0.95 được chuyển tới Executive, không phải Director |
| `TDSW-2026-B6D7A8A5` | OUT_01.1 full approval workflow | `PENDING_SALES_MGR`, đang chờ Team Lead `demo_sales_lead` | Hạng mục OUT_01.1, Thermo S, bề mặt Tự nhiên, có sơn; dùng để thử đầy đủ từ Staff → Team Lead → Director |

`PENDING_SALES_MGR` là mã trạng thái API dùng cho bước duyệt Sales; người nhận thực tế được xác định theo người được gán. Hãy xem thông tin người duyệt/trạng thái trên giao diện thay vì chỉ dựa vào tên mã trạng thái.

## Cách chạy

1. Đảm bảo ứng dụng đang kết nối database demo đã xác nhận. Nếu chưa chạy, mở hai terminal trong thư mục dự án:
   - API: `npm run server:dev` (mặc định port 4000).
   - Web: `npm run dev` (mặc định port 3000).
2. Đăng nhập `demo_sales_staff` để kiểm tra các báo giá do Staff tạo. Mở `TDSW-2026-9643D3A8` và xác nhận đang chờ Team Lead.
3. Đăng nhập `demo_out011_staff`, mở `TDSW-2026-B6D7A8A5` và xác nhận cấu hình OUT_01.1 cùng trạng thái chờ Team Lead. Sau đó đăng nhập `demo_sales_lead` tại trang Sales, mở RFQ này và chọn phê duyệt; RFQ sẽ được chuyển tới Director `salesmgr`.
4. Đăng nhập tài khoản Director hiện hữu `salesmgr`, mở trang Sales Manager (`/sales-manager`) và làm lần lượt:
   - Phê duyệt `TDSW-2026-172ADDC6`.
   - Mở `TDSW-2026-3430423B`, xem điều khoản tạm ứng 40% và phê duyệt hoặc từ chối.
   - Mở `TDSW-2026-D8095645` để kiểm tra luồng Team Lead tạo trực tiếp.
   - Mở `TDSW-2026-853FDA16`, đổi hệ số của một hạng mục và/hoặc toàn đơn (ví dụ giảm 1%), nhập lý do rồi phê duyệt. Giữ hệ số hiệu lực từ 0.95 trở lên và tổng đơn dưới 500 triệu để không kích hoạt Executive.
   - Phê duyệt `TDSW-2026-B6D7A8A5` để hoàn tất luồng OUT_01.1.
5. Với `TDSW-2026-8694BB3C`, Director có thể từ chối kèm lý do. Sau đó đăng nhập Staff, mở báo giá bị từ chối và dùng chức năng sửa/gửi lại. Bản sửa sẽ đi qua bước Technical/Pricing theo workflow hiện tại trước khi quay lại Sales approval.
6. Đăng nhập Executive hiện hữu `exec`, mở `/executive` và kiểm tra `TDSW-2026-09F2CB65`. Báo giá này là đối chứng: hệ số 0.94 phải được giao Executive, không thể được Director duyệt.
7. Sau khi duyệt, quay lại Staff để kiểm tra kết quả cuối và các phiên bản/điều chỉnh đã lưu.

## Lưu ý khi kiểm thử

- UI hiện dùng thao tác **Từ chối** có lý do để kết thúc lượt duyệt; người tạo có thể sửa báo giá bị từ chối và gửi lại. Đây là cách kiểm thử luồng sửa lại hiện tại, không phải một nút riêng tên “Trả về chỉnh sửa”.
- Chỉ RFQ nhiều hạng mục `TDSW-2026-853FDA16` hỗ trợ Director điều chỉnh hệ số từng hạng mục/toàn đơn trong màn hình phê duyệt. RFQ một profile không có bộ điều chỉnh multi-item.
- Khi kiểm tra điều kiện Executive, hệ số dưới 0.95 được ưu tiên; đơn từ 500 triệu VND trở lên cũng có thể chuyển Executive theo cấu hình hiện tại.
- Không cần chạy lại seed tổng quát, `db:push`, migration hoặc thay đổi người duyệt để sử dụng bộ demo này.
