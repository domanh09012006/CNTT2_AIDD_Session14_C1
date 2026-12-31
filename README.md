# Giặt Là Cô Ba (`laundry-shop`)

Ứng dụng web quản lý phiếu giặt cho tiệm **Giặt Là Cô Ba** (React + Vite, Node.js HTTP server, SQLite).

## Yêu cầu môi trường

- **Node.js `>= 22.13.0`** (sử dụng `node:sqlite` và `node:test` tích hợp sẵn).

## Cài đặt & chạy

```bash
npm install
npm run build
npm start
```

Mở trình duyệt tại `http://localhost:4310`.

### Các lệnh khác

- `npm run dev` — Chạy Vite dev server ở cổng `4311` (proxy `/api` sang `http://localhost:4310`; cần chạy `npm start` song song).
- `npm run build` — Build giao diện React ra thư mục `dist/`.
- `npm test` — Chạy toàn bộ unit & integration test bằng `node --test`.

### Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `4310` | Cổng lắng nghe của máy chủ HTTP |
| `DB_PATH` | `./shop.db` | Đường dẫn tệp cơ sở dữ liệu SQLite |

## Bảng giá & quy tắc tính tiền

| Dịch vụ | Mã | Giá mỗi kg |
|---|---|---|
| Giặt | `wash` | 15.000 đ |
| Giặt sấy | `wash_dry` | 20.000 đ |
| Giặt ủi | `wash_iron` | 30.000 đ |

- **Giảm giá:** Đơn từ **5 kg trở lên** được giảm **10%**.
- **Giặt gấp (`express`):** Cộng thêm **30% sau khi** đã giảm giá (nếu đủ điều kiện giảm).
  - Ví dụ: 3 kg giặt sấy gấp = `78.000 đ`; 5 kg giặt sấy gấp = `117.000 đ`.
- **Hẹn trả:** Phiếu gấp hẹn trả **trong ngày**; phiếu thường hẹn trả **sau 2 ngày**.
- Logic tính tiền được dùng chung giữa giao diện và máy chủ tại `src/pricing.js` để số **Tạm tính** luôn bằng số tiền lưu vào phiếu.

## Vòng đời trạng thái phiếu

`received` (Mới nhận) → `washing` (Đang giặt) → `ready` (Chờ trả) → `delivered` (Đã trả)  
Phiếu ở trạng thái `received` cũng có thể chuyển sang `cancelled` (Đã huỷ).

## API hiện hành

| Method & Path | Mô tả |
|---|---|
| `GET /api/orders?q=&status=` | Lấy danh sách phiếu (mới nhất trước), hỗ trợ tìm theo tên/SĐT và lọc theo trạng thái. Mỗi phiếu có trường boolean `express`. |
| `POST /api/orders` | Tạo phiếu mới. Body JSON: `{ customer, phone, service, weight, express? }` (`express` là `true`/`false`, bỏ trống mặc định `false`). Trả về `201` kèm thông tin phiếu đã lưu (có `express`). |
| `POST /api/orders/:id/status` | Chuyển trạng thái phiếu (`{ status }`). Trả về `409` nếu chuyển trạng thái không hợp lệ. |
| `GET /api/report?date=YYYY-MM-DD` | Thống kê số phiếu đã trả (`delivered`) và tổng doanh thu trong ngày (mặc định: hôm nay). |

*Lưu ý:* Tính năng xuất CSV (`/api/export`) đã được loại bỏ ở phiên bản trước.

## Dữ liệu (SQLite)

- Dữ liệu lưu trong tệp SQLite **`shop.db`** (hoặc đường dẫn đặt qua `DB_PATH`).
- Khi khởi động trên bảng trống, máy chủ tự tạo bảng `orders` và 4 phiếu mẫu.
- Khi nâng cấp từ DB cũ (chưa có cột `express`), máy chủ tự chạy migration an toàn `ALTER TABLE orders ADD COLUMN express INTEGER NOT NULL DEFAULT 0` — dữ liệu và giá các phiếu cũ được giữ nguyên.
- **Sao lưu / đặt lại dữ liệu:** Dừng máy chủ, chép `shop.db` ra bản dự phòng (ví dụ `shop.db.bak`) trước khi thao tác lớn. Để tạo lại dữ liệu mẫu, dừng máy chủ và xóa `shop.db`.

## Tài liệu bàn giao

- [Tài liệu bàn giao](docs/handover.md)
- [Nhật ký giao việc](docs/delegation-log.md)
- [Kế hoạch yêu cầu đổi Giặt gấp](docs/plans/change-request-plan.md)
- Thư mục bằng chứng kiểm thử & ảnh chụp: `docs/evidence/`
