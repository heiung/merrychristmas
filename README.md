# 🎄 Merry Christmas — Cây Thông Thư Giáng Sinh 3D

![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.185-000000?logo=threedotjs&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3FCF8E?logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)

Ứng dụng web tương tác 3D cho phép người dùng **viết thư Giáng sinh tiếng Việt**, chọn **6 mẫu giấy & phong bì thủ công**, gửi lên **cây thông tuyết 3D** với hiệu ứng phong bì bay mượt mà và chia sẻ cho người thương qua một đường dẫn riêng (`/thu/<slug>`).

---

## ✨ Xem Demo Trực Tiếp

### 1. Live Demo trên GitHub Pages (chế độ tĩnh — không cần backend)
- **Trang chủ cây thông 3D:** https://heiung.github.io/merrychristmas/
- **Mở nhanh thư mẫu:**
  - [Mẫu Nhung Đỏ — gửi Minh Anh](https://heiung.github.io/merrychristmas/thu/sample-velvet-01)
  - [Mẫu Họa Tiết Tuyết — gửi Hoàng Nam](https://heiung.github.io/merrychristmas/thu/sample-snow-03)
  - [Mẫu Giấy Giả Da Cổ — gửi Chính mình của năm sau](https://heiung.github.io/merrychristmas/thu/sample-parchment-06)

> **Kích hoạt Live Demo sau khi push lần đầu:** Vào **Repository → Settings → Pages → Build and deployment → Source**, chọn **GitHub Actions**. Workflow [`.github/workflows/deploy-demo.yml`](.github/workflows/deploy-demo.yml) sẽ tự động build bản tĩnh (`VITE_BASE_PATH=/merrychristmas/` + `VITE_DEMO_STATIC=true`) và xuất bản mỗi khi có commit mới lên nhánh `main`.

| Chế độ | Tính năng khả dụng |
| --- | --- |
| **Demo tĩnh (GitHub Pages)** | Đầy đủ cảnh cây thông 3D, sân tuyết, nhạc hộp nhạc, 6 thư mẫu, trình soạn thư, hiệu ứng phong bì bay & mở thư. Thư mới được lưu trong `localStorage` trên trình duyệt hiện tại. |
| **Production đầy đủ (Vercel + Supabase)** | Toàn bộ tính năng trên **+ lưu thư vĩnh viễn trên Postgres**, mở liên kết `/thu/<slug>` **chéo thiết bị**, giới hạn tốc độ gửi phía server (băm IP có muối) và bảo mật RLS. |

### 2. Deploy 1-click lên Vercel (chế độ Production đầy đủ)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/heiung/merrychristmas&env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,RATE_LIMIT_SALT)

### 3. Chạy thử ngay trên máy (không cần cấu hình Supabase)
```bash
git clone https://github.com/heiung/merrychristmas.git
cd merrychristmas
npm install
npm run dev
```
Mở `http://localhost:5173/`. Khi chưa khai báo `SUPABASE_URL`, plugin [`vite-plugins/localLettersApi.ts`](vite-plugins/localLettersApi.ts) tự động cung cấp API giả lập cục bộ và lưu thư vào tệp `.local-letters.json` (đã nằm trong `.gitignore`).

### Ảnh minh họa giao diện
> *Lưu ý: Bộ ảnh dưới đây được chụp từ bản kiểm thử tự động trước vòng tinh chỉnh logo `Merry Christmas`, thanh tab kính trong suốt và bối cảnh sân tuyết mới (hãy mở link Live Demo hoặc chạy local để xem giao diện mới nhất).*

| Cây thông 3D toàn màn hình | Đọc thư không viền — Nhung Đỏ |
| :---: | :---: |
| ![Cây thông 3D toàn màn hình](docs/screenshots/hero-tree.png) | ![Thư Nhung Đỏ không viền](docs/screenshots/letter-velvet.png) |
| **Đọc thư không viền — Giấy Giả Da Cổ** | **Giao diện đọc thư trên Mobile (390×844)** |
| ![Thư Giấy Giả Da Cổ không viền](docs/screenshots/letter-parchment.png) | ![Giao diện đọc thư trên di động](docs/screenshots/mobile-reader.png) |

---

## 🌟 Tính Năng Chính

- **Cây thông & sân tuyết 3D sắc nét (Three.js + React Three Fiber):**
  - Cây thông dựng procedural nhiều tầng cành, lá kim `InstancedMesh`, tuyết phủ theo pháp tuyến + ụ tuyết đầu cành, dây đèn fairy nhấp nháy bất đồng bộ, bóng cầu thủy tinh/kim loại phản chiếu, kẹo gậy, nơ nhung, quả thông và ngôi sao đỉnh phát sáng.
  - Sân tuyết với texture `512×512`, lối đi lát đá phủ sương uốn lượn, 7 hộp quà quanh tán thông, 3 đèn lồng sắt thắp nến ấm, hàng rào gỗ phủ tuyết và rừng thông xa ôm chân trời.
  - Điều khiển camera mượt: xoay có damping, tự xoay nhẹ khi nhàn rỗi, **zoom theo vị trí con trỏ chuột (desktop)** và **chụm/lia 2 ngón (mobile)**.
  - Tự động điều chỉnh cấu hình theo GPU (`high` / `medium` / `low`), giới hạn `DPR ≤ 2`, tắt chuyển động thừa theo `prefers-reduced-motion` và có giao diện dự phòng [`NoWebGLFallback`](src/components/NoWebGLFallback.tsx) khi không có WebGL.
- **6 mẫu thư & phong bì 3D đồng bộ:**
  - `Kraft Vintage`, `Trắng Viền Vàng`, `Họa Tiết Tuyết`, `Nhung Đỏ`, `Xanh Rừng`, `Giấy Giả Da Cổ` (đủ dấu tiếng Việt với các font `Be Vietnam Pro`, `Cormorant Garamond`, `Dancing Script`, `Space Grotesk`).
  - Phong bì 3D cấu trúc rỗng có dây ruy băng/dây gai, nơ, dấu sáp hoặc charm bông tuyết/quả thông, thẻ tên người gửi đung đưa; mở nắp liền mạch để lá thư trượt lên.
  - Giao diện đọc thư **không viền (frameless)** nổi trực tiếp trên nền cây mờ ảo.
- **Giao diện tối giản kiểu kính trong suốt:**
  - Logo **Merry Christmas** có trang trí nhánh lá nhựa ruồi, ngôi sao vàng và bông tuyết; thanh 4 tab kính trong suốt (`Cây thông 3D`, `Danh sách thư`, `Mẫu thư`, `Cách gửi`) — trên điện thoại tự đưa xuống cạnh dưới để dễ bấm bằng ngón cái.
  - Nhạc hộp nhạc Giáng sinh tạo bằng Web Audio (mặc định tắt đến khi người dùng bật).

---

## 🧰 Công Nghệ Sử Dụng

- **Frontend:** React 19, Vite 6, TypeScript 5.9, Tailwind CSS v4, Lucide Icons
- **3D & Hiệu ứng:** `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` (Bloom chặt trên đèn/sao, ACES Filmic, Vignette — không dùng DOF/film grain)
- **Kiểm tra dữ liệu:** `zod` (dùng chung cho cả client và server tại [`shared/letterValidation.ts`](shared/letterValidation.ts))
- **Backend Production:** Vercel Serverless Functions (`api/`) + Supabase Postgres (Row Level Security + RPC chống truy vấn trực tiếp bảng)

---

## 📁 Cấu Trúc Dự Án

```text
merrychristmas/
├── .github/workflows/
│   └── deploy-demo.yml              # Tự động build & deploy bản demo lên GitHub Pages
├── api/
│   ├── letters.ts                   # POST /api/letters (validate, rate-limit, insert slug)
│   └── letters/[slug].ts            # GET /api/letters/:slug (đọc 1 lá thư theo slug)
├── docs/screenshots/                # Ảnh minh họa hiển thị trong README
├── public/assets/letters/           # 12 ảnh nền thiệp & phong bì (6 mẫu × 2 mặt)
├── shared/
│   └── letterValidation.ts          # Schema Zod, sanitizer Unicode NFC & hằng giới hạn
├── src/
│   ├── components/                  # HudOverlay, TabPanels, Composer, LetterReader, ShareLink...
│   ├── data/                        # templates.ts (6 mẫu), sampleLetters.ts (6 thư mẫu)
│   ├── hooks/                       # useReducedMotion.ts
│   ├── lib/                         # lettersApi.ts, soundEngine.ts, fontLoader.ts
│   └── three/                       # Cây thông, sân tuyết, phong bì 3D, camera, postprocessing
├── supabase/migrations/
│   └── 001_create_letters.sql       # Schema bảng letters, api_rate_limits, RLS & RPC
├── vite-plugins/
│   └── localLettersApi.ts           # API giả lập cục bộ cho npm run dev / preview
├── .env.example                     # Mẫu biến môi trường
├── vercel.json                      # Rewrite SPA & header bảo mật
└── vite.config.ts                   # Hỗ trợ VITE_BASE_PATH cho subpath demo
```

---

## 🛠️ Hướng Dẫn Hoàn Thiện Backend Để Chạy Production

Phần frontend, API serverless, validate dữ liệu và file SQL migration **đã sẵn sàng trong repo**. Bạn chỉ cần thực hiện 5 bước dưới đây để hệ thống hoạt động đầy đủ trên môi trường thật (lưu thư bền vững, chia sẻ link chéo thiết bị, chống spam).

### Bước 1: Tạo dự án Supabase & lấy API Keys
1. Truy cập [https://supabase.com](https://supabase.com), đăng nhập và bấm **New project**.
2. Chọn vùng máy chủ gần người dùng (ví dụ: **Southeast Asia (Singapore)**) và đặt mật khẩu database mạnh.
3. Sau khi dự án khởi tạo xong, vào **Project Settings → API** và sao chép 2 giá trị sau:
   - **Project URL** → dùng cho `SUPABASE_URL`
   - **`service_role` secret key** → dùng cho `SUPABASE_SERVICE_ROLE_KEY`

> **⚠️ Cảnh báo bảo mật:** Tuyệt đối **không** thêm tiền tố `VITE_` vào `SUPABASE_SERVICE_ROLE_KEY` hay `RATE_LIMIT_SALT`, và **không** commit tệp `.env` lên GitHub. Hai biến này chỉ được sử dụng phía server trong thư mục `api/`.

### Bước 2: Chạy SQL Migration tạo bảng, RLS và RPC
Tệp migration nằm tại [`supabase/migrations/001_create_letters.sql`](supabase/migrations/001_create_letters.sql).

**Cách A — Dùng Supabase SQL Editor (nhanh nhất):**
1. Trong bảng điều khiển Supabase, mở mục **SQL Editor → New query**.
2. Sao chép toàn bộ nội dung tệp [`supabase/migrations/001_create_letters.sql`](supabase/migrations/001_create_letters.sql) dán vào khung soạn thảo.
3. Bấm **Run** và xác nhận chạy thành công (`Success. No rows returned`).

**Cách B — Dùng Supabase CLI:**
```bash
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF>
npx supabase db push
```

Migration sẽ thiết lập:
- Bảng `public.letters` (`id`, `slug` unique 12–32 ký tự base64url, `sender` ≤ 60, `recipient` ≤ 60, `body` ≤ 1000, `template` ∈ 6 mẫu hợp lệ, `created_at`).
- Bật **Row Level Security (RLS)** và thu hồi toàn bộ quyền truy cập trực tiếp bảng từ `public`, `anon`, `authenticated`.
- RPC `public.get_letter_by_slug(p_slug text)` (`SECURITY DEFINER`) chỉ trả về đúng 1 lá thư khớp `slug`.
- Bảng `public.api_rate_limits` chỉ lưu mã băm SHA-256 có muối (`key_hash`), **không lưu IP thô**.
- RPC `public.check_and_increment_rate_limit(p_key_hash, p_limit, p_window_seconds)` dùng kiểm đếm nguyên tử (chỉ cấp quyền thực thi cho `service_role`).

### Bước 3: Tạo khóa bí mật `RATE_LIMIT_SALT`
Chạy một trong hai lệnh sau để sinh chuỗi ngẫu nhiên 32 byte (64 ký tự hex):

- **Node.js (đa nền tảng):**
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- **Windows PowerShell:**
  ```powershell
  $bytes = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); ($bytes | ForEach-Object { $_.ToString("x2") }) -join ""
  ```

### Bước 4: Cấu hình biến môi trường & Deploy lên Vercel
1. Truy cập [https://vercel.com/new](https://vercel.com/new) và import repository `https://github.com/heiung/merrychristmas`.
2. Giữ nguyên cấu hình Framework Preset là **Vite** (Build Command: `npm run build`, Output Directory: `dist`). Tệp [`vercel.json`](vercel.json) đã cấu hình sẵn SPA rewrite cho `/thu/:slug` và các header bảo mật (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).
3. Vào **Settings → Environment Variables** và thêm các biến theo mẫu [`.env.example`](.env.example):

| Biến môi trường | Bắt buộc | Nơi dùng | Mô tả |
| --- | :---: | --- | --- |
| `SUPABASE_URL` | ✅ | Server (`api/`) | URL dự án Supabase (`https://<project-ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Server (`api/`) | Khóa bí mật `service_role` để API ghi/đọc bảng đã khóa RLS |
| `RATE_LIMIT_SALT` | ✅ | Server (`api/`) | Chuỗi ngẫu nhiên 32 byte dùng băm IP theo ngày |
| `VITE_SUPABASE_URL` | ⚪ | Client (tùy chọn) | Chỉ cần nếu sau này bạn muốn gọi RPC đọc trực tiếp ở phía client |
| `VITE_SUPABASE_ANON_KEY` | ⚪ | Client (tùy chọn) | Chỉ cần đi kèm `VITE_SUPABASE_URL` |

4. Bấm **Deploy** (hoặc **Redeploy** nếu bạn vừa thêm biến môi trường).

> **Chạy thử Production API ngay trên máy (tùy chọn):** Tạo tệp `.env` từ `.env.example`, điền 3 biến bắt buộc rồi chạy `npx vercel dev`.

### Bước 5: Kiểm thử API & luồng đầu-cuối trên Production
Thay `<DOMAIN>` bằng tên miền Vercel của bạn (ví dụ: `merrychristmas.vercel.app`):

**Kiểm tra tạo thư (`POST /api/letters` → kỳ vọng `201 Created`):**
```bash
curl -i -X POST "https://<DOMAIN>/api/letters" \
  -H "Content-Type: application/json" \
  -d '{
    "recipient": "Minh Anh",
    "sender": "Bảo Khang",
    "template": "velvet-red",
    "body": "Chúc bạn mùa Giáng sinh an lành và ấm áp!"
  }'
```

**PowerShell (`Invoke-RestMethod`):**
```powershell
$res = Invoke-RestMethod -Method Post -Uri "https://<DOMAIN>/api/letters" -ContentType "application/json; charset=utf-8" -Body '{"recipient":"Minh Anh","sender":"Bảo Khang","template":"velvet-red","body":"Chúc bạn mùa Giáng sinh an lành!"}'
$slug = $res.letter.slug
Invoke-RestMethod -Method Get -Uri "https://<DOMAIN>/api/letters/$slug"
```

**Danh sách kiểm tra nhanh:**
- `POST /api/letters` hợp lệ → trả về `201` kèm `letter.slug`.
- `GET /api/letters/<slug>` → trả về `200` kèm nội dung lá thư.
- `GET /api/letters/khong-ton-tai-123` → trả về `404`.
- `POST /api/letters` thiếu trường / sai mẫu → trả về `400`.
- Gửi quá **10 lần / 15 phút / IP** → trả về `429` kèm header `Retry-After: 900`.
- Mở `https://<DOMAIN>/thu/<slug>` trên **cửa sổ ẩn danh hoặc điện thoại khác** → cây thông tự xoay đến đúng phong bì và hiện thẻ chào tên người gửi/nhận.

### Bước 6 (Tùy chọn): Bảo trì & Xử lý lỗi thường gặp

- **Tự động dọn bản ghi rate-limit cũ** (nếu đã bật extension `pg_cron` trong Supabase):
  ```sql
  select cron.schedule(
    'cleanup-api-rate-limits',
    '0 3 * * *',
    $$delete from public.api_rate_limits where window_start < now() - interval '2 days';$$
  );
  ```
- **Gắn tên miền riêng:** Vào **Vercel → Project Settings → Domains** để trỏ domain cá nhân; `buildShareUrl()` tự động lấy `window.location.origin`.
- **Xử lý lỗi nhanh:**
  - `503 Service Unavailable`: Thiếu `SUPABASE_URL` hoặc `SUPABASE_SERVICE_ROLE_KEY` trên Vercel (nhớ Redeploy sau khi thêm biến).
  - `500 Internal Server Error` khi gửi thư: Chưa chạy file `001_create_letters.sql` nên thiếu bảng `api_rate_limits` hoặc hàm `check_and_increment_rate_limit`.
  - `429 Too Many Requests`: Đã chạm ngưỡng 10 thư / 15 phút / IP (chờ 15 phút hoặc xóa dòng tương ứng trong `public.api_rate_limits` khi test).

---

## 📡 Tham Khảo API

### `POST /api/letters`
Tạo mới một lá thư và trả về `slug` ngẫu nhiên 12 byte base64url (16 ký tự).

- **Giới hạn payload:** Tối đa `16 KB` (vượt quá trả về `413`).
- **Giới hạn tốc độ:** `10` yêu cầu / `15` phút / địa chỉ IP băm muối (`429`).
- **Ràng buộc dữ liệu** (kiểm tra & lọc HTML/ký tự điều khiển qua Zod, giữ nguyên Unicode NFC tiếng Việt):
  - `recipient`: bắt buộc, 1–60 ký tự
  - `sender`: bắt buộc, 1–60 ký tự
  - `body`: bắt buộc, 1–1000 ký tự
  - `template`: `kraft` | `ivory-gold` | `snowfall` | `velvet-red` | `forest-green` | `parchment`

**Phản hồi `201 Created`:**
```json
{
  "letter": {
    "slug": "xK9pQ2mR7nV4wL8z",
    "sender": "Bảo Khang",
    "recipient": "Minh Anh",
    "body": "Chúc bạn mùa Giáng sinh an lành và ấm áp!",
    "template": "velvet-red",
    "created_at": "2026-12-19T10:30:00.000Z"
  }
}
```

### `GET /api/letters/:slug`
Truy vấn đúng một lá thư theo `slug` (`^[A-Za-z0-9_-]{12,32}$`). Header phản hồi khi tìm thấy: `Cache-Control: public, max-age=60, s-maxage=300`.

- **`200 OK`:** `{ "letter": { ... } }`
- **`400 Bad Request`:** `slug` sai định dạng
- **`404 Not Found`:** không tồn tại lá thư khớp `slug`

---

## 🧪 Kiểm Thử Tự Động (Unit, Integration & E2E)

Dự án có bộ test tự động ở ba mức, chạy được trực tiếp trên máy dev (Windows/macOS/Linux) mà **không cần bật Docker**, và chạy tự động trên GitHub Actions (`.github/workflows/ci.yml`) cho mọi push lên `feature/tree-wishes` và mọi PR.

| Lệnh | Phạm vi |
| --- | --- |
| `npm test` | Chạy toàn bộ **unit** + **integration** tests (Vitest) |
| `npm run test:unit` | Chỉ chạy unit tests (luật nghiệp vụ thuần trong `tests/unit/`) |
| `npm run test:integration` | Chỉ chạy integration tests: gọi HTTP thật tới `/api/*` và áp toàn bộ `supabase/migrations/*.sql` lên Postgres nhúng tạo mới (`@electric-sql/pglite`) |
| `npm run test:e2e` | Chạy E2E bằng Playwright Chromium với WebGL phần mềm (SwiftShader) trên bản dev |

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

## 📜 Bản Quyền & Ghi Chú
Dự án được xây dựng cho mục đích học tập & lan tỏa lời chúc mùa Giáng sinh. Không thu thập dữ liệu cá nhân thừa của người dùng (chỉ lưu nội dung thư người dùng chủ động gửi và hash IP tạm thời để chống spam).
