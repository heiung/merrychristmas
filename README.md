# 🎄 Cây Thông Lời Chúc Giáng Sinh

![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.185-000000?logo=threedotjs&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3FCF8E?logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)

Ứng dụng web 3D cho mùa Giáng sinh: một **Chủ cây** tạo **Cây** của riêng mình và gửi **Link mời** cho bạn bè. **Khách** mở Link mời, chọn một trong 6 **Mẫu giấy** và treo **Lời chúc** đã **Niêm phong** lên cành thông. Chỉ Chủ cây mới được mở đọc các Lời chúc — và chỉ từ đúng **Giờ mở** trở đi.

> Thuật ngữ miền của dự án được định nghĩa tại [`GLOSSARY.md`](GLOSSARY.md) và quyết định nhận diện Chủ cây không tài khoản tại [`docs/adr/0001-device-bound-ownership-no-accounts.md`](docs/adr/0001-device-bound-ownership-no-accounts.md).

---

## ✨ Luồng Sử Dụng & Tính Năng Chính

- **Chủ cây tạo Cây (`/`):**
  - Nhập tên Chủ cây (1–60 ký tự), **Lời nhắn** tùy chọn cho Khách (tối đa 300 ký tự) và chọn ngày mở (mặc định 25/12 sắp tới; hợp lệ từ ngày mai đến tối đa 1 năm). **Giờ mở** là `00:00` ngày đã chọn theo múi giờ lúc tạo và không đổi được sau khi tạo.
  - Tạo xong nhận một **Link mời** (`/cay/<slug>`) để gửi cho mọi người, và một **Link chủ cây** dự phòng (`/cay/<slug>#chu-cay=<ownerSecret>`) để tự lưu phòng khi đổi trình duyệt hoặc thiết bị.
  - Tự cảnh báo khi phát hiện trình duyệt trong app (Zalo, Messenger, Facebook, Instagram, TikTok…) để Chủ cây lưu lại Link chủ cây.
  - Trang chủ hiển thị danh sách **"Cây của tôi"** dựa trên cookie Chủ cây của thiết bị hiện tại (không dùng `localStorage`).
- **Khách treo Lời chúc (`/cay/<slug>`):**
  - Khách thấy Cây 3D cùng các phong bì Niêm phong và Lời nhắn của Chủ cây, chọn 1 trong 6 **Mẫu giấy** (`kraft`, `ivory-gold`, `snowfall`, `velvet-red`, `forest-green`, `parchment`), ký tên hoặc chọn ẩn danh (*"Một người bí mật"*), viết Lời chúc tối đa 5.000 ký tự.
  - Mỗi Cây treo tối đa **14 Lời chúc** ở các vị trí cành cố định (khi đủ 14 là **Cây đầy**); mỗi thiết bị gửi tối đa **2 Lời chúc** cho cùng một Cây.
  - Khách không bao giờ đọc được nội dung Lời chúc của bất kỳ ai (kể cả sau Giờ mở) và không sửa hay xóa được sau khi gửi.
- **Chủ cây đếm ngược & mở đọc (`/cay/<slug>`):**
  - Trước Giờ mở: thấy đồng hồ đếm ngược neo theo giờ máy chủ (`unlockAt - serverNow`) và câu chờ. Khi đếm ngược về 0, giao diện tự chuyển sang **"🎉 Cây đã mở"** mà không cần tải lại trang.
  - Từ Giờ mở trở đi: phong bì **Chưa đọc** nhấp nháy chậm trên Cây 3D (hoặc phát sáng tĩnh khi bật `prefers-reduced-motion`). Mở đọc sẽ lưu trạng thái đã đọc trên máy chủ để đồng bộ giữa mọi thiết bị của Chủ cây.
  - Mở **Link chủ cây** trên trình duyệt khác sẽ xác thực bí mật qua API, đặt cookie Chủ cây `HttpOnly` và tự xóa đoạn `#chu-cay=...` khỏi thanh địa chỉ.
- **3D, trợ năng & chế độ dự phòng 2D:**
  - Cảnh thông Giáng sinh & sân tuyết 3D dựng bằng Three.js + React Three Fiber, tự điều chỉnh cấu hình theo GPU, có nhạc hộp nhạc Web Audio và nút bật/tắt tự xoay.
  - Điều hướng phong bì hoàn toàn bằng bàn phím (`Tab` / `Enter` / `Escape`) cùng chế độ 2D dự phòng ([`NoWebGLFallback`](src/components/NoWebGLFallback.tsx)) khi thiết bị không hỗ trợ WebGL hoặc mất ngữ cảnh đồ họa.
  - Các đường dẫn `/thu/...` của phiên bản cũ tự động chuyển hướng về trang chủ `/`.

---

## 💻 Chạy Phát Triển Trên Máy (Local Dev)

Không cần cấu hình Supabase hay bật Docker. Khi chưa khai báo `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY`, plugin [`vite-plugins/localApiPlugin.ts`](vite-plugins/localApiPlugin.ts) dùng **cùng một lõi API** với production trên Vercel, kết nối Postgres nhúng (`@electric-sql/pglite`) và tự động chạy toàn bộ SQL migration trong `supabase/migrations/`.

```bash
npm install
npm run dev
```

Mở `http://localhost:5173/`.

- Dữ liệu dev mặc định được lưu bền vững tại thư mục `.pglite-dev/` (đã nằm trong `.gitignore`).
- Muốn chạy dữ liệu trong RAM (xóa sạch khi tắt server):
  - **macOS / Linux:** `LOCAL_DB_DIR=memory npm run dev`
  - **Windows PowerShell:** `$env:LOCAL_DB_DIR="memory"; npm run dev`
- Muốn nối trực tiếp tới dự án Supabase khi dev local, tạo tệp `.env` từ [`.env.example`](.env.example) và điền đủ biến môi trường rồi chạy `npm run dev` (hoặc `npx vercel dev`).

---

## 🧪 Kiểm Thử Tự Động (Unit, Integration & E2E)

Dự án có bộ kiểm thử ba mức, chạy trực tiếp trên Windows / macOS / Linux mà không cần Docker, và chạy tự động qua GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) cho mọi push lên `feature/tree-wishes` và mọi Pull Request.

| Lệnh | Phạm vi |
| --- | --- |
| `npm run test:unit` | Unit tests cho luật nghiệp vụ thuần trong `tests/unit/` (ngày mở, múi giờ, câu chờ, validate Cây & Lời chúc, xếp chỗ treo, cookie, route, fallback 2D…) |
| `npm run test:integration` | Integration tests gọi HTTP thật tới `/api/*`, kiểm thử `PgStore` & `SupabaseStore`, Vercel adapter và áp toàn bộ `supabase/migrations/001`–`005` lên Postgres nhúng tạo mới (`@electric-sql/pglite`) |
| `npm test` | Chạy toàn bộ **unit** + **integration** tests (Vitest) |
| `npm run test:e2e` | E2E bằng Playwright Chromium với WebGL phần mềm (SwiftShader), nhiều phiên cookie độc lập cho Chủ cây & Khách, dịch đồng hồ máy chủ và giả lập trình duyệt Zalo |
| `npm run typecheck` | Kiểm tra kiểu TypeScript (`tsc --noEmit`) |
| `npm run build` | Đóng gói bản production bằng Vite vào `dist/` |

Lần đầu chạy E2E trên máy mới, cài trình duyệt Chromium cho Playwright một lần:

```bash
npx playwright install chromium
npm run test:e2e
```

Kiểm tra nhanh toàn bộ trước khi commit:

```bash
npm run typecheck
npm run build
npm test
npm run test:e2e
```

---

## 📁 Cấu Trúc Dự Án

```text
christmas-tree/
├── .github/workflows/
│   └── ci.yml                          # CI: typecheck, build, unit, integration & E2E
├── api/
│   ├── me/trees.ts                     # GET /api/me/trees
│   ├── trees.ts                        # POST /api/trees
│   └── trees/
│       ├── [slug].ts                   # GET /api/trees/:slug
│       └── [slug]/
│           ├── claim.ts                # POST /api/trees/:slug/claim
│           ├── wishes.ts               # POST /api/trees/:slug/wishes
│           └── wishes/[id].ts          # GET /api/trees/:slug/wishes/:id
├── docs/adr/
│   └── 0001-device-bound-ownership-no-accounts.md
├── public/assets/letters/              # 12 ảnh nền giấy & phong bì (6 Mẫu giấy × 2 mặt)
├── server/
│   ├── adapters/                       # node.ts (Vite dev/preview) & vercel.ts (Vercel Functions)
│   ├── db/                             # ApiStore, migrations.ts, pgStore.ts, pgliteStore.ts, supabaseStore.ts
│   ├── handlers/                       # trees.ts, wishes.ts, readWish.ts, claimTree.ts, myTrees.ts, testClock.ts
│   ├── app.ts                          # Router API dùng chung cho dev và production
│   ├── clock.ts                        # Đồng hồ máy chủ (hỗ trợ dịch giờ chỉ khi chạy test)
│   ├── cookies.ts                      # Parse & serialize cookie HttpOnly; Secure; SameSite=Lax
│   ├── deviceCookies.ts                # Cookie thiết bị `ct_device` cho giới hạn 2 Lời chúc/Cây
│   ├── http.ts                         # Đọc JSON tối đa 32 KB & response mặc định Cache-Control: no-store
│   ├── ownerCookies.ts                 # Cookie đa Cây `ct_owners` cho Chủ cây
│   ├── rateLimit.ts                    # Giới hạn tốc độ theo IP băm muối
│   └── security.ts                     # Sinh token ngẫu nhiên, SHA-256, so sánh thời gian hằng số
├── shared/
│   ├── templates.ts                    # 6 Mẫu giấy hợp lệ & type guard
│   ├── treeDates.ts                    # Tính Giờ mở theo múi giờ IANA & kiểm tra ngày hợp lệ
│   ├── treePresentation.ts             # Câu chờ & bộ đếm ngược neo giờ máy chủ
│   └── treeValidation.ts               # Schema Zod & sanitizer Unicode NFC dùng chung client/server
├── src/
│   ├── components/                     # CreateTreeFlow, TreePage, WishComposerModal, WishReaderModal, MyTreesList, NoWebGLFallback...
│   ├── data/templates.ts               # Cấu hình 6 Mẫu giấy & phong bì
│   ├── hooks/                          # useReducedMotion.ts, useTreeEnvelopeFlow.ts
│   ├── lib/                            # appRoute.ts, treesApi.ts, ownerLinkHash.ts, inAppBrowser.ts, soundEngine.ts...
│   ├── three/                          # Cây thông 3D, sân tuyết, 14 cành treo cố định, phong bì 3D & hiệu ứng Chưa đọc
│   └── types/scene.ts                  # Kiểu dữ liệu hiển thị cho cảnh 3D
├── supabase/migrations/
│   ├── 001_create_letters.sql          # Bảng & RPC chống spam api_rate_limits (và schema cũ)
│   ├── 002_create_trees.sql            # Bảng public.trees & RLS
│   ├── 003_create_wishes.sql           # Bảng public.wishes, RLS & RPC public.insert_wish nguyên tử
│   └── 004_drop_legacy_letters.sql     # Xóa bảng thư cũ, hàm cũ & dữ liệu chống spam cũ
├── tests/                              # unit/, integration/, e2e/, helpers/
├── vite-plugins/localApiPlugin.ts      # Middleware gắn lõi API + PGlite vào Vite dev/preview
├── .env.example                        # Mẫu biến môi trường production
├── GLOSSARY.md                         # Từ điển thuật ngữ miền
└── vercel.json                         # SPA rewrite cho /cay/:slug & header bảo mật
```

---

## 🚀 Hướng Dẫn Deploy Production (Supabase + Vercel)

Ứng dụng cần backend để Khách và Chủ cây tương tác chéo thiết bị và khóa nội dung Lời chúc trước Giờ mở. Production chạy trên **Vercel** (Frontend + Serverless Functions trong `api/`) và **Supabase Postgres**.

### Bước 1: Tạo dự án Supabase & lấy khóa API
1. Đăng nhập [https://supabase.com](https://supabase.com) và tạo **New project** (khuyến nghị vùng **Southeast Asia (Singapore)**).
2. Vào **Project Settings → API** và sao chép:
   - **Project URL** → `SUPABASE_URL`
   - **`service_role` secret key** → `SUPABASE_SERVICE_ROLE_KEY`

> **⚠️ Bảo mật:** Tuyệt đối không gắn tiền tố `VITE_` cho bất kỳ khóa bí mật nào và không commit tệp `.env`. Mọi bảng đều bật **RLS** và thu hồi quyền trực tiếp từ `public`, `anon`, `authenticated`; chỉ API phía server dùng `service_role`.

### Bước 2: Chạy SQL Migrations (`001` → `005`)
Chạy lần lượt cả 5 tệp trong `supabase/migrations/` theo đúng thứ tự:

1. [`supabase/migrations/001_create_letters.sql`](supabase/migrations/001_create_letters.sql) — khởi tạo bảng `public.api_rate_limits` và hàm nguyên tử `public.check_and_increment_rate_limit`.
2. [`supabase/migrations/002_create_trees.sql`](supabase/migrations/002_create_trees.sql) — tạo bảng `public.trees`, ràng buộc toàn vẹn và bật RLS.
3. [`supabase/migrations/003_create_wishes.sql`](supabase/migrations/003_create_wishes.sql) — tạo bảng `public.wishes`, ràng buộc unique `(tree_id, slot)` và RPC `public.insert_wish` khóa dòng `FOR UPDATE` để cấp chỗ 0–13 nguyên tử.
4. [`supabase/migrations/004_drop_legacy_letters.sql`](supabase/migrations/004_drop_legacy_letters.sql) — **xóa vĩnh viễn** bảng `public.letters`, hàm `public.get_letter_by_slug` và dữ liệu cũ trong `public.api_rate_limits` (giữ nguyên bảng và hàm chống spam).
5. [`supabase/migrations/005_grant_service_role.sql`](supabase/migrations/005_grant_service_role.sql) — cấp rõ quyền bảng cho `service_role` (dự án Supabase mới không còn tự cấp; thiếu bước này mọi API đọc/ghi Cây đều lỗi 500).

**Cách A — Supabase SQL Editor:** Mở **SQL Editor → New query**, lần lượt dán và chạy từng tệp `001` → `005`.

**Cách B — Supabase CLI:**
```bash
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF>
npx supabase db push
```

### Bước 3: Sinh chuỗi muối `RATE_LIMIT_SALT` và `DEVICE_HASH_SALT`
Chạy lệnh sau **hai lần** để tạo hai chuỗi ngẫu nhiên 32 byte (64 ký tự hex) khác nhau:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Bước 4: Cấu hình biến môi trường & Deploy lên Vercel
1. Import repository vào [https://vercel.com/new](https://vercel.com/new) với Framework Preset **Vite** (`npm run build`, Output Directory: `dist`). Tệp [`vercel.json`](vercel.json) đã cấu hình sẵn SPA rewrite cho `/cay/:slug` và các header bảo mật (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).
2. Vào **Settings → Environment Variables** và thêm đủ 4 biến theo [`.env.example`](.env.example):

| Biến môi trường | Bắt buộc | Nơi dùng | Mô tả |
| --- | :---: | --- | --- |
| `SUPABASE_URL` | ✅ | Server (`api/`) | URL dự án Supabase (`https://<project-ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Server (`api/`) | Khóa `service_role` để API truy cập bảng đã khóa RLS |
| `RATE_LIMIT_SALT` | ✅ | Server (`api/`) | Muối 32 byte băm IP theo ngày UTC (không lưu IP thô) |
| `DEVICE_HASH_SALT` | ✅ | Server (`api/`) | Muối 32 byte băm mã thiết bị `ct_device` |

3. Bấm **Deploy** (hoặc **Redeploy** sau khi cập nhật biến môi trường).

### Bước 5 (Tùy chọn): Dọn bản ghi chống spam định kỳ
Nếu đã bật extension `pg_cron` trên Supabase, có thể lên lịch dọn bản ghi hết hạn trong `public.api_rate_limits`:

```sql
select cron.schedule(
  'cleanup-api-rate-limits',
  '0 3 * * *',
  $$delete from public.api_rate_limits where window_start < now() - interval '2 days';$$
);
```

---

## 📡 Tài Liệu API

Tất cả các endpoint nằm trong `api/` và dùng chung lõi xử lý trong `server/`:
- **Bảo mật & bộ nhớ đệm:** Mọi phản hồi đều đặt `Cache-Control: no-store` và `X-Content-Type-Options: nosniff`; các endpoint phụ thuộc cookie đặt thêm `Vary: Cookie`.
- **Giới hạn kích thước body:** Tối đa `32 KB` UTF-8 (`413 Payload Too Large` nếu vượt quá).
- **Cookie phía máy chủ:** `ct_owners` (lưu tối đa 64 Cây thuộc Chủ cây) và `ct_device` (định danh thiết bị Khách) đều đặt `HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000` (400 ngày) và thêm `Secure` trên HTTPS / production.
- **Lưu ý bảo mật:** Nội dung Lời chúc chỉ rời máy chủ ở `GET /api/trees/:slug/wishes/:id` khi **đồng thời** có cookie Chủ cây hợp lệ và `serverNow >= unlockAt`. `device_hash` và `owner_secret_hash` không bao giờ trả ra qua API.

### 1. `POST /api/trees` — Tạo Cây mới
- **Rate limit:** `10` lần / `15` phút / IP băm muối (`429`, `Retry-After: 900`).
- **Request body (JSON):**
  - `ownerName`: chuỗi bắt buộc, 1–60 ký tự (chuẩn hóa NFC, bỏ ký tự điều khiển và `<>`).
  - `greeting`: chuỗi tùy chọn, 0–300 ký tự.
  - `unlockDate`: chuỗi `YYYY-MM-DD`, phải sau hôm nay và không quá 1 năm theo múi giờ `timeZone`.
  - `timeZone`: tên múi giờ IANA hợp lệ (ví dụ `"Asia/Ho_Chi_Minh"`).
- **Phản hồi `201 Created`** (kèm `Set-Cookie: ct_owners=...`):
  ```json
  {
    "tree": {
      "slug": "xK9pQ2mR7nV4wL8z",
      "ownerName": "Bảo Khang",
      "greeting": "Viết cho mình vài dòng nhé!",
      "unlockDate": "2026-12-25",
      "ownerTimezone": "Asia/Ho_Chi_Minh",
      "unlockAt": "2026-12-24T17:00:00.000Z",
      "createdAt": "2026-12-20T08:00:00.000Z"
    },
    "ownerSecret": "returned-once-to-build-owner-link"
  }
  ```
- **Mã lỗi:** `400` (dữ liệu sai, kèm `fieldErrors`), `405`, `413`, `429`, `503`.

### 2. `GET /api/trees/:slug` — Lấy trạng thái Cây & danh sách phong bì
- **Mô tả:** Trả về thông tin công khai của Cây và metadata các phong bì đã treo — **không bao giờ** chứa nội dung Lời chúc (`body`) hay `device_hash`. Tự động gia hạn cookie `ct_owners` khi `viewer === "owner"`.
- **Phản hồi `200 OK`** (`Cache-Control: no-store`, `Vary: Cookie`):
  ```json
  {
    "tree": {
      "slug": "xK9pQ2mR7nV4wL8z",
      "ownerName": "Bảo Khang",
      "greeting": "Viết cho mình vài dòng nhé!",
      "unlockDate": "2026-12-25",
      "ownerTimezone": "Asia/Ho_Chi_Minh",
      "unlockAt": "2026-12-24T17:00:00.000Z",
      "createdAt": "2026-12-20T08:00:00.000Z"
    },
    "wishes": [
      {
        "id": "550e8400-e29b-41d4-a716-446655440000",
        "slot": 0,
        "guestName": "Minh Anh",
        "template": "velvet-red",
        "createdAt": "2026-12-20T08:15:00.000Z",
        "read": false
      }
    ],
    "capacity": 14,
    "viewer": "owner",
    "unlocked": true,
    "unlockAt": "2026-12-24T17:00:00.000Z",
    "serverNow": "2026-12-25T00:05:00.000Z"
  }
  ```
  - Trường `read` (`boolean`) chỉ xuất hiện khi `viewer === "owner"` **và** `unlocked === true`.
  - Trường `guestWishesUsed` (`number`) chỉ xuất hiện khi `viewer === "guest"`.
  - `guestName` là `null` đối với Lời chúc ẩn danh.
- **Mã lỗi:** `400` (slug sai định dạng `^[A-Za-z0-9_-]{12,32}$`), `404`, `405`, `503`.

### 3. `POST /api/trees/:slug/wishes` — Khách treo Lời chúc lên Cây
- **Rate limit:** `30` lần / `15` phút / IP băm muối (`429`, `Retry-After: 900`).
- **Request body (JSON):**
  - `guestName`: chuỗi 1–60 ký tự, hoặc `null` nếu ẩn danh.
  - `anonymous`: boolean tùy chọn (`true` sẽ lưu `guest_name = null`).
  - `body`: chuỗi bắt buộc, 1–5000 ký tự Unicode (chỉ chữ).
  - `template`: một trong 6 Mẫu giấy: `kraft`, `ivory-gold`, `snowfall`, `velvet-red`, `forest-green`, `parchment`.
- **Phản hồi `201 Created`** (kèm `Set-Cookie: ct_device=...`, không trả lại `body`):
  ```json
  {
    "wish": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "slot": 0,
      "guestName": "Minh Anh",
      "template": "velvet-red",
      "createdAt": "2026-12-20T08:15:00.000Z"
    },
    "guestWishesUsed": 1
  }
  ```
- **Mã lỗi:**
  - `400`: dữ liệu không hợp lệ (kèm `fieldErrors`)
  - `404`: không tìm thấy Cây (`code: "not_found"`)
  - `409`: Cây đầy (`code: "tree_full"`) hoặc thiết bị đã gửi đủ 2 Lời chúc cho Cây này (`code: "device_limit"`)
  - `405`, `413`, `429`, `503`.

### 4. `GET /api/trees/:slug/wishes/:id` — Chủ cây đọc nội dung Lời chúc
- **Điều kiện:** Request phải mang cookie `ct_owners` hợp lệ của đúng Cây này **và** giờ máy chủ `>= unlockAt`. Lần đọc đầu tiên ghi `read_at` nguyên tử vào cơ sở dữ liệu; các lần đọc sau giữ nguyên `read_at` ban đầu.
- **Phản hồi `200 OK`** (`Cache-Control: no-store`, `Vary: Cookie`):
  ```json
  {
    "wish": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "slot": 0,
      "guestName": "Minh Anh",
      "body": "Chúc bạn một mùa Giáng sinh thật ấm áp và an lành!",
      "template": "velvet-red",
      "createdAt": "2026-12-20T08:15:00.000Z",
      "readAt": "2026-12-25T00:05:12.000Z"
    }
  }
  ```
- **Mã lỗi:**
  - `400`: `slug` hoặc `id` (UUID) sai định dạng
  - `403`: không phải Chủ cây (`code: "not_owner"`) hoặc chưa tới Giờ mở (`code: "locked"`)
  - `404`: không tìm thấy Cây hoặc Lời chúc trên Cây đó (`code: "not_found"`)
  - `405`, `503`.

### 5. `POST /api/trees/:slug/claim` — Nhận lại quyền Chủ cây bằng Link chủ cây
- **Rate limit:** `10` lần / `15` phút / IP băm muối (`429`, `Retry-After: 900`).
- **Request body (JSON):** `{ "ownerSecret": "<bí mật sau #chu-cay=>" }`.
- **Phản hồi `204 No Content`** (kèm `Set-Cookie: ct_owners=...`, `Cache-Control: no-store`, `Vary: Cookie`).
- **Mã lỗi:** `400` (thiếu `ownerSecret` hoặc `slug` sai), `403` (`"Link chủ cây không đúng"`, không đặt cookie), `405`, `413`, `429`, `503`.

### 6. `GET /api/me/trees` — Lấy danh sách "Cây của tôi"
- **Mô tả:** Xác thực mọi mục trong cookie `ct_owners` với cơ sở dữ liệu và trả về danh sách các Cây hợp lệ, sắp xếp mới nhất trước. Nếu chưa có cookie thì trả `{ "trees": [] }`.
- **Phản hồi `200 OK`** (`Cache-Control: no-store`, `Vary: Cookie`):
  ```json
  {
    "trees": [
      {
        "slug": "xK9pQ2mR7nV4wL8z",
        "ownerName": "Bảo Khang",
        "greeting": "Viết cho mình vài dòng nhé!",
        "unlockDate": "2026-12-25",
        "ownerTimezone": "Asia/Ho_Chi_Minh",
        "unlockAt": "2026-12-24T17:00:00.000Z",
        "createdAt": "2026-12-20T08:00:00.000Z"
      }
    ]
  }
  ```
- **Mã lỗi:** `405`, `503`.

---

## 📜 Ghi Chú Quyền Riêng Tư

- Không yêu cầu tài khoản, email hay mật mã.
- Bí mật Chủ cây và mã thiết bị chỉ lưu dạng băm SHA-256; IP chống spam chỉ lưu dạng băm có muối theo ngày UTC.
- Lời chúc ẩn danh không lưu tên Khách nên không ai (kể cả Chủ cây) biết ai đã gửi.
