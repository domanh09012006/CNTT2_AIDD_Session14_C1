# Tài liệu bàn giao: Giặt Là Cô Ba

**Người bàn giao:** Đỗ Đức Mạnh - Lớp: HN_KS24_CNTT2  
**Ngày:** 31/12/2026  
**Repository:** `laundry-shop` (giữ nguyên lịch sử commit gốc của anh Tuấn: `450ca41`, `23a5bc9`, `e4b4927`)

## App làm gì

Ứng dụng web quản lý phiếu giặt cho tiệm **Giặt Là Cô Ba**, cho phép nhân viên quầy:
- Tạo phiếu giặt mới gồm tên khách, số điện thoại (10 chữ số bắt đầu bằng `0`), loại dịch vụ (`Giặt` 15.000 đ/kg, `Giặt sấy` 20.000 đ/kg, `Giặt ủi` 30.000 đ/kg), số kg (`> 0` và `<= 100`), và tùy chọn **Giặt gấp (+30%)**.
- Tự động tính **Tạm tính** khớp hoàn toàn với số tiền lưu vào cơ sở dữ liệu nhờ dùng chung module `src/pricing.js`.
- Giảm giá **10%** cho đơn từ **5 kg trở lên**; nếu chọn **Giặt gấp** thì cộng thêm **30% sau khi** đã giảm giá (nếu đủ điều kiện giảm).
- Hẹn trả **trong ngày** cho phiếu gấp và **sau 2 ngày** cho phiếu thường; danh sách phiếu hiển thị nhãn **GẤP** nổi bật.
- Tìm kiếm phiếu theo tên/số điện thoại, lọc theo trạng thái, chuyển trạng thái vòng đời phiếu giặt (hoặc huỷ từ `Mới nhận`).
- Xem thống kê nhanh số phiếu **đã trả** và tổng doanh thu trong ngày hiện tại (`/api/report`).

## Cách chạy và kiểm

Yêu cầu **Node.js `>= 22.13.0`** (dùng module `node:sqlite` và `node:test` có sẵn; đã kiểm thử trên Node `v26.13.1`).

```bash
npm install
npm run build
npm start
```

Mở trình duyệt tại `http://localhost:4310` (mặc định).

- **Chạy dev (Vite HMR + proxy `/api` về cổng `4310`):**
  ```bash
  # Terminal 1
  npm start
  # Terminal 2
  npm run dev
  ```
- **Chạy kiểm thử tự động:**
  ```bash
  npm test
  ```
- **Biến môi trường được giữ nguyên:**
  - `PORT` — cổng máy chủ HTTP (mặc định: `4310`).
  - `DB_PATH` — đường dẫn tệp SQLite (mặc định: `./shop.db` cạnh `server.js`).

## Sơ đồ

### 1. Kiến trúc tổng quan (Giao diện React ↔ Máy chủ Node API ↔ Cơ sở dữ liệu SQLite)

```mermaid
flowchart LR
  subgraph UI["Giao diện Web (React + Vite -> dist/)"]
    A["src/App.jsx\nForm nhập phiếu, tìm kiếm, lọc,\nchuyển trạng thái, nhãn GẤP"]
    P1["src/pricing.js\ncalculateOrderTotal()"]
    A --> P1
  end

  subgraph Server["Máy chủ Node.js (server.js, PORT=4310)"]
    HTTP["node:http\nStatic dist/ & REST /api/*"]
    P2["src/pricing.js\ncalculateOrderTotal()"]
    MIG["ensureExpressColumn()\nPRAGMA + ALTER TABLE"]
    HTTP --> P2
    HTTP --> MIG
  end

  subgraph DB["Cơ sở dữ liệu SQLite (DB_PATH=shop.db)"]
    T["Bảng orders (11 cột)\nid, customer, phone, service,\nweight, total, status,\nreceived_date, pickup_date,\ndelivered_date, express"]
  end

  A -- "GET /api/orders?q=&status=\nPOST /api/orders (+express)\nPOST /api/orders/:id/status\nGET /api/report" --> HTTP
  HTTP -- "JSON response (+express: boolean)" --> A
  HTTP -- "node:sqlite (DatabaseSync)" --> T
  MIG -- "Tự thêm cột express DEFAULT 0\nnếu thiếu (dữ liệu cũ giữ nguyên)" --> T
```

### 2. Vòng đời của một phiếu giặt

```mermaid
stateDiagram-v2
  [*] --> received : POST /api/orders\n(express=true -> hẹn trả trong ngày\nexpress=false -> hẹn trả +2 ngày)
  received --> washing : POST /api/orders/:id/status\n{status: "washing"}
  received --> cancelled : POST /api/orders/:id/status\n{status: "cancelled"}
  washing --> ready : POST /api/orders/:id/status\n{status: "ready"}
  ready --> delivered : POST /api/orders/:id/status\n{status: "delivered"}\n(ghi delivered_date = hôm nay)
  delivered --> [*]
  cancelled --> [*]
```

*Lưu ý:* Mọi chuyển trạng thái không nằm trong sơ đồ trên (ví dụ `received -> delivered`, `cancelled -> washing`, `delivered -> ready`) bị máy chủ từ chối với mã `409 Conflict`.

### Ba điều agent giải thích mà tôi đã tự đối chiếu

| Điều agent nói | Tôi kiểm bằng cách | Đúng hay sai |
|---|---|---|
| Máy chủ chạy cổng mặc định `4310` (không phải `3000`) và phục vụ giao diện đã build trong `dist/`. | Chạy `npm run build` rồi `npm start`, gửi `GET http://127.0.0.1:4310/` nhận `200 OK` có tiêu đề `Giặt Là Cô Ba`; kiểm tra `server.js:9`. | **Đúng** |
| Dữ liệu lưu trong SQLite `shop.db` (tự tạo bảng `orders` và 4 phiếu mẫu khi bảng rỗng, trong đó phiếu `#4 Chị Hạnh` là `wash_dry`, `5 kg`, `total = 100000`). | Chạy `npm start` lần đầu, kiểm tra tệp `shop.db` (12.288 bytes) xuất hiện và gọi `GET /api/orders` thấy đúng 4 phiếu mẫu gồm `#4 Chị Hạnh` (`total: 100000`, `status: "received"`). | **Đúng** |
| Tính năng xuất CSV (`/api/export`) đã bị bỏ, không còn hoạt động. | Gọi `GET http://127.0.0.1:4310/api/export` trả về `404 {"error":"Không tìm thấy"}`; kiểm tra `server.js:126-128` thấy handler đã bị comment bỏ. | **Đúng** |
| Thống kê `/api/report` chỉ cộng các phiếu đã chuyển sang `delivered` trong ngày hôm nay. | Gọi `GET /api/report` trên dữ liệu gốc trả về `{"date":"2026-12-31","count":1,"revenue":45000}` (khớp duy nhất phiếu `#1 Anh Dũng` đã trả). | **Đúng** |

## README cũ sai ở đâu

Đối chiếu `README.md` cũ (commit `450ca41`) với mã nguồn gốc (`e4b4927`) và ứng dụng chạy thực tế:

| # | `README.md` cũ ghi | Thực tế trong mã nguồn / ứng dụng | Bằng chứng |
|---|---|---|---|
| 1 | Lệnh chạy `npm run server` | Không có script `server`. Lệnh đúng là `npm start` (sau khi `npm run build`). | `package.json:6-8` |
| 2 | Mở `http://localhost:3000` | Cổng mặc định là **`4310`** (`process.env.PORT \|\| 4310`). | `server.js:9`, `vite.config.js:4` |
| 3 | Thiếu yêu cầu phiên bản Node.js | Bắt buộc Node **`>= 22.13.0`** do dùng `node:sqlite`. | `package.json:10-12`, `server.js:4` |
| 4 | Giảm 10% cho đơn từ **10 kg** | Quy định bảng giá và giao diện là từ **5 kg** (lỗi cũ ở server ghi `> 5`, đã sửa thành `>= 5`). | `docs/bug-ticket.md`, `src/App.jsx:28`, `server.js:55` |
| 5 | Trạng thái: `dang nhan -> dang giat -> da tra` (3 trạng thái) | Thực tế có **5 trạng thái**: `received` (Mới nhận) → `washing` (Đang giặt) → `ready` (Chờ trả) → `delivered` (Đã trả), và `cancelled` (Đã huỷ). | `server.js:91-93`, `src/App.jsx:4` |
| 6 | Có chức năng xuất file CSV doanh thu cuối tháng | Đã bị bỏ trong commit `e4b4927`; gọi `/api/export` trả `404`. | `server.js:126-128` |
| 7 | Dữ liệu lưu trong `data.json`, muốn xóa thì xóa file này | Lưu trong **SQLite `shop.db`** (biến `DB_PATH`). Không dùng `data.json`. | `server.js:10` |
| 8 | Thiếu hướng dẫn `npm run build`, `npm run dev`, `npm test`, `PORT`, `DB_PATH`, danh sách API và tính năng mới **Giặt gấp** | Ứng dụng phục vụ static từ `dist/`, có REST API đầy đủ và tính năng Giặt gấp (+30%, hẹn trả trong ngày). | `package.json`, `server.js`, `src/App.jsx` |

## Phiếu lỗi #7

- **Cách tái hiện:**
  1. Khởi chạy ứng dụng bản gốc (`npm run build && npm start`).
  2. Nhập tên khách `Chị Hạnh (tái hiện)`, SĐT `0901000999`, dịch vụ **Giặt sấy**, số kg **`5`**.
  3. Màn hình báo **Tạm tính: `90.000 đ`**.
  4. Bấm **Lưu phiếu** → thông báo hiện **`Đã lưu phiếu #5, thành tiền 100.000 đ`** và danh sách phiếu lưu `100.000 đ`.
  5. Ảnh bằng chứng tái hiện: `docs/evidence/01-bug-reproduce.png`.
- **Nguyên nhân (lời của tôi):**
  Logic tính tiền bị viết lặp ở cả hai nơi (giao diện `src/App.jsx` và máy chủ `server.js`). Trên giao diện dùng điều kiện `w >= 5` (đúng bảng giá "từ 5 kg giảm 10%", nên 5 × 20.000 × 0,9 = 90.000 đ), còn ở máy chủ viết nhầm thành `weight > 5` (chỉ giảm khi **lớn hơn hẳn** 5 kg), nên đơn đúng 5 kg không được giảm và lưu thành 100.000 đ.
- **Đã sửa gì (commit `3bcc55e`):**
  - Đổi điều kiện `if (weight > 5)` thành `if (weight >= 5)` tại `server.js`.
  - Thêm script `"test": "node --test"` vào `package.json` và bộ test `tests/orders.test.js` kiểm tra ranh giới 5 kg, < 5 kg, > 5 kg, validate, filter, vòng đời trạng thái và `/api/report`.
  - Chụp ảnh xác nhận sau sửa lỗi: `docs/evidence/04-bug-fixed.png` (Tạm tính `90.000 đ` khớp Đã lưu `90.000 đ`).
- **Test đỏ trước, xanh sau:**
  - **Trước khi sửa (`docs/evidence/02-bug-test-red.txt`):** `6 tests, 4 pass, 2 fail`
    - `applies 10% discount for 5 kg wash_dry (Bug #7 reproduction)` → **FAIL**: `100000 !== 90000`
    - `applies 10% discount at exact 5 kg boundary for wash and wash_iron` → **FAIL**: `75000 !== 67500`
  - **Sau khi sửa (`docs/evidence/03-bug-test-green.txt`):** `6 tests, 6 pass, 0 fail` (`duration_ms 3311.2084`).
- **Phiếu đã lưu sai trước đó (`#4 Chị Hạnh`, `100.000 đ`):**
  Không tự động sửa trực tiếp dữ liệu lịch sử trong `shop.db`. Phiếu `#4` vẫn được giữ nguyên `total = 100000` để **cô Ba (chủ tiệm)** quyết định: hoàn/bớt 10.000 đ khi chị Hạnh nhận đồ hoặc huỷ phiếu `#4` và lập lại phiếu mới đúng giá `90.000 đ`.

## Yêu cầu đổi: giặt gấp

Kế hoạch chi tiết được lập trước tại `docs/plans/change-request-plan.md`.

- **Đã đổi gì (commit `3695eea`):**
  - Tạo module dùng chung **`src/pricing.js`** chứa bảng giá, ngưỡng giảm 10% (`>= 5 kg`), phụ phí gấp (`+30%` sau giảm giá) và hàm `calculateOrderTotal(service, weight, express)`. Cả `server.js` lẫn `src/App.jsx` đều gọi chung hàm này nên **tạm tính luôn bằng số tiền lưu phiếu**.
  - Cập nhật **`server.js`**:
    - Thêm cột `express INTEGER NOT NULL DEFAULT 0` trong `CREATE TABLE` và hàm migration an toàn `ensureExpressColumn(db)` (kiểm tra `PRAGMA table_info(orders)` trước khi `ALTER TABLE`).
    - `POST /api/orders` nhận thêm `express` (`true`/`false`, bỏ trống/`null` hiểu là `false`; sai kiểu trả `400`).
    - Phiếu gấp hẹn trả **trong ngày** (`day(0)`), phiếu thường hẹn trả **sau 2 ngày** (`day(2)`).
    - `toJson()` bổ sung trường `express` (boolean) cho toàn bộ response API (`GET /api/orders`, `POST /api/orders`, `POST /api/orders/:id/status`).
  - Cập nhật **`src/App.jsx`** và **`src/style.css`**: thêm ô checkbox **Giặt gấp (+30%)** (tự reset sau khi lưu), gửi kèm header `content-type: application/json`, hiển thị nhãn **GẤP** (`.express-badge`) trên thẻ phiếu gấp.
  - Thêm bộ test **`tests/express-orders.test.js`** kiểm chứng công thức (3 kg gấp = `78.000`, 5 kg gấp = `117.000`), API, từ chối kiểu sai, và migration DB schema cũ 10 cột.
  - Kết quả kiểm thử (`docs/evidence/05-change-request-test.txt`): **12/12 tests PASS** (3 suites).
  - Ảnh giao diện xác nhận: `docs/evidence/06-change-request-ui.png`.
- **Dữ liệu cũ được giữ bằng cách nào, tôi đã thử ra sao:**
  - **Sao lưu trước khi chạy code mới:**
    ```powershell
    Copy-Item -Path "shop.db" -Destination "shop.db.bak" -Force
    ```
    Xác nhận tệp `shop.db.bak` (12.288 bytes) giống `shop.db` gốc và đã bị `.gitignore` loại trừ (`*.bak`).
  - **Migration tự động không phá hủy:** `ensureExpressColumn(db)` thêm cột `express` với `DEFAULT 0`, giữ nguyên toàn bộ 10 cột cũ.
  - **Kiểm chứng thực tế trên `shop.db` thật:** Khởi chạy `server.js` bản mới trên `shop.db` cũ và gọi `GET /api/orders` → cả 4 phiếu cũ (`#4 Chị Hạnh 100000`, `#3 Bác Tâm 126000`, `#2 Chị Mai 60000`, `#1 Anh Dũng 45000`) đều còn nguyên giá và ngày hẹn cũ, kèm `express: false`.
  - **Kiểm chứng tự động:** Test migration DB 10 cột trong `tests/express-orders.test.js` xác nhận đọc đúng phiếu cũ, tạo thêm phiếu gấp mới và chuyển trạng thái phiếu cũ không làm mất dữ liệu hay đổi giá.
- **Cách quay lại bản trước (Rollback):**
  1. Dừng máy chủ Node.
  2. Phục hồi tệp dữ liệu dự phòng:
     ```powershell
     Copy-Item -Path "shop.db.bak" -Destination "shop.db" -Force
     ```
  3. Quay lại commit trước tính năng Giặt gấp (`git checkout 3bcc55e`), chạy `npm run build` và `npm start`.

## Kết quả Review độc lập

Đã chạy một phiên sub-agent độc lập (chỉ đọc, không sửa file) để rà soát toàn bộ `git diff e4b4927..HEAD` (2 commit `3bcc55e` và `3695eea`). Báo cáo đầy đủ được lưu tại `docs/evidence/07-code-review-report.txt`.

- **CRITICAL / MUST FIX:** **Không phát hiện lỗi nghiêm trọng cần sửa ngay.** Toàn bộ yêu cầu của `bug-ticket.md` và `change-request.md` đạt, 60.000 tổ hợp trọng lượng không có sai số làm tròn, `shop.db` migrate nguyên vẹn. Do đó không cần tạo thêm commit sửa lỗi ngoài phạm vi.
- **RISKS & TECHNICAL DEBT:** Đã phân loại và ghi đầy đủ bên dưới.

## Rủi ro và nợ kỹ thuật (chưa làm)

### Rủi ro
1. **Lệch `received_date` và `pickup_date` khi qua nửa đêm (`server.js:97-99`):** gọi `day(0)` hai lần riêng biệt trong cùng một request có thể lệch 1 ngày nếu chạy đúng `23:59:59.999` → `00:00:00.000`.
2. **Quên chạy `npm run build` sau khi kéo code mới (`.gitignore:3`, `server.js:135-139`):** `dist/` không đưa lên Git nên nếu chạy thẳng `npm start` mà chưa build sẽ báo `"Chưa có giao diện"` hoặc phục vụ bundle cũ.
3. **Thứ tự sắp xếp chưa ưu tiên phiếu gấp lên đầu (`server.js:74`):** `GET /api/orders` vẫn sắp xếp `ORDER BY id DESC`. Cần hỏi cô Ba có muốn đưa các phiếu `GẤP` đang chờ xử lý lên đầu danh sách không.
4. **Edge case trong `calculateOrderTotal` (`src/pricing.js:12-14`):** tra cứu `SERVICE_PRICES[service]` chưa dùng `Object.hasOwn` và chưa chặn `Infinity` (hiện tại API và UI đã chặn sẵn, chỉ rủi ro nếu module khác gọi trực tiếp).
5. **Validation `express` chấp nhận `null` (`server.js:93`):** coi `null` như `false`, hơi lỏng hơn mô tả `"true hoặc false, bỏ trống là false"`.
6. **Migration chưa có khóa đồng thời và chưa tự backup (`server.js:20-27`):** an toàn khi chạy 1 tiến trình tiệm giặt, nhưng nếu mở 2 tiến trình cùng lúc vào DB chưa migrate có thể race `duplicate column`.
7. **Preview ở UI chưa phản ánh giới hạn `weight <= 100` (`src/App.jsx:25,58`):** gõ `> 100` kg vẫn hiển thị tạm tính, chỉ khi bấm lưu mới báo lỗi `400`.
8. **Khoảng trống kiểm thử:** chưa có test UI component React, test khởi động lại lần 2 trên DB đã migrate (idempotent), test phục vụ file tĩnh `dist/`, và test các giá trị `express` biên (`null`, `'true'`, `0`, `{}`, `[]`).

### Nợ kỹ thuật
1. Hàm `move()` trong `src/App.jsx:43` chưa gửi header `content-type: application/json` (khác với `save()`).
2. `load()`, `save()`, `move()` chưa bắt lỗi mạng (`try/catch`/`.catch()`) và nút **Lưu phiếu** chưa chống bấm đúp.
3. Phục vụ file tĩnh trong `server.js:133-141` kiểm tra `indexOf('..')` thô sơ, chưa kiểm tra `isFile()` (truy cập thư mục `/assets` có thể gây `EISDIR`), thiếu MIME cho `.svg`/`.png`/`.ico`/`.json`.
4. `body(req)` (`server.js:54-61`) chưa giới hạn kích thước request body và nuốt lỗi JSON parse thành `{}`.
5. `GET /api/orders` tải toàn bộ bảng rồi mới lọc bằng JavaScript (`server.js:74-82`), giả định `customer` không `NULL`.
6. Validation `phone` (`server.js:89`) ép kiểu ngầm thay vì kiểm tra `typeof b.phone === 'string'`.
7. Nhân bản các hàm helper (`getFreePort`, `startTestServer`, `createOrder`) giữa `tests/orders.test.js` và `tests/express-orders.test.js`.
8. Còn code chết comment `/* xuat csv - bo roi ... */` trong `server.js:126-128`.
9. `src/pricing.js` có thể siết chặt `Object.hasOwn(SERVICE_PRICES, service)`, `Number.isFinite(numericWeight)` và `express === true`.
10. Badge `GẤP` hiện cả trên phiếu đã trả/đã huỷ (đúng lịch sử, nhưng có thể làm mờ nhẹ để thợ tập trung đơn chưa xong).
11. Phụ thuộc `node:sqlite` (cảnh báo experimental trên Node 22.13 cũ; ổn định trên Node 26).

## Danh mục bằng chứng (`docs/evidence/`)

| Tệp | Nội dung |
|---|---|
| `docs/evidence/01-bug-reproduce.png` | Ảnh tái hiện lỗi #7 trên web: tạm tính `90.000 đ` nhưng lưu thành `100.000 đ` |
| `docs/evidence/02-bug-test-red.txt` | Kết quả `npm test` ĐỎ trước khi sửa lỗi (4 pass, 2 fail) |
| `docs/evidence/03-bug-test-green.txt` | Kết quả `npm test` XANH sau khi sửa lỗi (6 pass, 0 fail) |
| `docs/evidence/04-bug-fixed.png` | Ảnh xác nhận hết lỗi #7 trên web: tạm tính `90.000 đ` = đã lưu `90.000 đ` |
| `docs/evidence/05-change-request-test.txt` | Kết quả `npm test` sau yêu cầu đổi Giặt gấp (12 pass, 0 fail) |
| `docs/evidence/06-change-request-ui.png` | Ảnh giao diện Giặt gấp: checkbox `+30%`, nhãn `GẤP`, hẹn trả trong ngày, dữ liệu cũ giữ nguyên |
| `docs/evidence/07-code-review-report.txt` | Toàn bộ báo cáo review độc lập (chỉ đọc) từ phiên sub-agent |
