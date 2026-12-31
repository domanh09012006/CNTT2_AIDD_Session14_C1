# Kế hoạch triển khai yêu cầu đổi: Giặt gấp (`change-request.md`)

**Người lập kế hoạch:** Đỗ Đức Mạnh - Lớp: HN_KS24_CNTT2  
**Tài liệu gốc:** `docs/change-request.md`

## 1. Phân tích yêu cầu
1. Form nhập phiếu có ô đánh dấu **Giặt gấp**.
2. Phiếu gấp tính thêm **30%**, cộng **sau khi** đã giảm 10% (nếu `weight >= 5`).
   - Ví dụ kiểm chứng:
     - 3 kg giặt sấy gấp: `3 × 20.000 = 60.000` → `+30%` = **78.000 đ**.
     - 5 kg giặt sấy gấp: `5 × 20.000 = 100.000` → `-10%` = `90.000` → `+30%` = **117.000 đ**.
3. Phiếu gấp hẹn trả **trong ngày** (`day(0)`). Phiếu thường vẫn hẹn trả sau 2 ngày (`day(2)`).
4. Danh sách phiếu hiện nhãn chữ **GẤP** nổi bật trên phiếu gấp để thợ làm trước.
5. Số tạm tính trên màn hình phải **bằng** số lưu vào phiếu → gom logic tính tiền vào một module dùng chung duy nhất (`src/pricing.js`) cho cả frontend React và backend Node.
6. Dữ liệu cũ giữ nguyên giá, không coi là gấp (`express = false`), không được mất dữ liệu đang có trong `shop.db`.
7. Hợp đồng API:
   - `POST /api/orders` nhận thêm trường `express` (`true` / `false`, bỏ trống hoặc `null` là `false`; sai kiểu trả `400`).
   - Mọi đối tượng phiếu trả về từ API (`GET /api/orders`, `POST /api/orders`, `POST /api/orders/:id/status`) đều có trường `express` (boolean).
   - Giữ nguyên toàn bộ đường dẫn API, tên trường cũ, `PORT`, `DB_PATH`, và `npm start`.

## 2. Các tệp tạo mới / chỉnh sửa
| Tệp | Thao tác | Mục đích |
|---|---|---|
| `src/pricing.js` | Tạo mới | Module tính tiền dùng chung (`SERVICE_PRICES`, `DISCOUNT_MIN_WEIGHT`, `DISCOUNT_RATE`, `EXPRESS_SURCHARGE_RATE`, `calculateOrderTotal`) |
| `server.js` | Sửa | Dùng `calculateOrderTotal`; thêm cột `express INTEGER NOT NULL DEFAULT 0` + migration an toàn `ensureExpressColumn`; nhận/kiểm tra `express` ở `POST /api/orders`; tính `pickup_date` theo `express`; trả `express` boolean ở `toJson` |
| `src/App.jsx` | Sửa | Dùng `calculateOrderTotal` cho tạm tính; thêm state `express: false` & checkbox "Giặt gấp (+30%)"; gửi `express` kèm header `content-type: application/json`; hiển thị nhãn `GẤP` trên thẻ phiếu |
| `src/style.css` | Sửa | Thêm style gọn cho `.express-option` và `.express-badge` |
| `tests/express-orders.test.js` | Tạo mới | Unit test công thức tính tiền, integration test API `express`, và test migration từ DB schema cũ 10 cột |

## 3. Chiến lược sao lưu & giữ dữ liệu cũ (`shop.db`)
1. **Trước khi chạy mã nguồn mới trên dữ liệu cũ**, sao lưu `shop.db`:
   ```powershell
   Copy-Item -Path "shop.db" -Destination "shop.db.bak" -Force
   ```
   Tệp `shop.db.bak` đã nằm trong `.gitignore` (`*.bak`), không đẩy lên GitHub.
2. **Migration không phá hủy, chạy lặp lại an toàn (idempotent):**
   - Trong `server.js`, sau `CREATE TABLE IF NOT EXISTS orders (...)`, gọi `ensureExpressColumn(db)`:
     - Kiểm tra danh sách cột qua `PRAGMA table_info(orders)`.
     - Nếu chưa có cột `express`, chạy `ALTER TABLE orders ADD COLUMN express INTEGER NOT NULL DEFAULT 0`.
   - Mọi phiếu cũ tự động nhận `express = 0` (`false`), giữ nguyên toàn bộ cột `id`, `customer`, `phone`, `service`, `weight`, `total`, `status`, `received_date`, `pickup_date`, `delivered_date`.
3. **Cách quay lại bản trước (rollback):**
   - Dừng máy chủ Node.
   - Phục hồi dữ liệu: `Copy-Item shop.db.bak shop.db -Force`.
   - Quay lại commit sửa lỗi trước đó, chạy `npm run build` và `npm start`.

## 4. Kịch bản kiểm thử & tiêu chí chấp nhận
- `calculateOrderTotal`: 3 kg `wash_dry` gấp = `78000`; 5 kg `wash_dry` gấp = `117000`; 5 kg `wash` gấp = `87750`; 5 kg `wash_iron` gấp = `175500`; 5 kg thường = `90000`; 3 kg thường = `60000`; trọng lượng không hợp lệ / dịch vụ lạ = `0`.
- `POST /api/orders`:
  - `express: true` (3 kg `wash_dry`) → `201`, `total: 78000`, `express: true`, `pickupDate === receivedDate`.
  - `express: true` (5 kg `wash_dry`) → `201`, `total: 117000`, `express: true`, `pickupDate === receivedDate`.
  - `express: false` hoặc bỏ trống → `201`, `express: false`, `pickupDate === day(+2)`.
  - `express: "false"` (sai kiểu) → `400`.
- `POST /api/orders/:id/status`: giữ nguyên `express: true` sau khi chuyển trạng thái.
- Migration DB cũ: tạo DB 10 cột chứa dữ liệu cũ (Chị Hạnh `100000`, Bác Tâm `126000`), khởi chạy `server.js` bản mới → đọc lại đúng giá & ngày hẹn cũ với `express: false`, tạo thêm phiếu gấp mới thành công, chuyển trạng thái phiếu cũ không mất giá.
- Kiểm chứng trực tiếp trên `shop.db` thật đã sao lưu & chụp ảnh giao diện `docs/evidence/06-change-request-ui.png`.
- Toàn bộ `npm test` và `npm run build` đều xanh (exit code `0`).
