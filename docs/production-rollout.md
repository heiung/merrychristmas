# Đưa "Cây lời chúc" lên production (dành cho chủ repo `heiung/merrychristmas`)

Tài liệu một lần, dùng khi chuyển site thật từ luồng thư 1:1 cũ sang mô hình **Cây lời chúc** (nhánh `feature/tree-wishes` đã merge vào `main`). Hướng dẫn deploy tổng quát nằm trong [README.md](../README.md#-hướng-dẫn-deploy-production-supabase--vercel).

Từ bản này, app **cần máy chủ** (Vercel Functions trong `api/` + Supabase Postgres). Bản demo tĩnh trên GitHub Pages không còn chạy được tính năng nào nữa.

Tổng thời gian: khoảng 20–30 phút. Làm theo đúng thứ tự A → E.

---

## A. Supabase: chạy migration (khoảng 5 phút)

> ⚠️ **Migration `004` xóa vĩnh viễn toàn bộ thư cũ** (bảng `public.letters` và hàm `public.get_letter_by_slug`). Đây là quyết định đã chốt trong spec (mục 11), dữ liệu không khôi phục được. Nếu muốn giữ một bản sao, làm bước A0 trước.

**A0 (tùy chọn): sao lưu thư cũ.** Vào **Table Editor → `letters`** → nút **Export → Export as CSV**. Nếu không có bảng `letters` thì bỏ qua.

**A1. Chọn dự án Supabase.**
- Nếu site cũ **đã** dùng một dự án Supabase: dùng luôn dự án đó.
- Nếu **chưa** có: [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**, vùng **Southeast Asia (Singapore)**, chờ khởi tạo xong.

**A2. Chạy SQL.** Vào **SQL Editor → New query**, dán và bấm **Run** lần lượt **từng file** dưới đây, theo đúng thứ tự. Mỗi lần chạy phải báo "Success".

| Thứ tự | File | Việc |
| --- | --- | --- |
| 1 | [`001_create_letters.sql`](../supabase/migrations/001_create_letters.sql) | Bảng và hàm chống spam. File này giống hệt bản cũ, chạy lại không sao |
| 2 | [`002_create_trees.sql`](../supabase/migrations/002_create_trees.sql) | Bảng `trees` |
| 3 | [`003_create_wishes.sql`](../supabase/migrations/003_create_wishes.sql) | Bảng `wishes` và hàm `insert_wish` cấp chỗ treo |
| 4 | [`004_drop_legacy_letters.sql`](../supabase/migrations/004_drop_legacy_letters.sql) | **Xóa thư cũ** (xem cảnh báo ở trên) |
| 5 | [`005_grant_service_role.sql`](../supabase/migrations/005_grant_service_role.sql) | Cấp quyền bảng cho `service_role`. **Bắt buộc**: thiếu bước này mọi API tạo/đọc Cây trả lỗi 500 |

Thay cho bước A2, nếu quen Supabase CLI: `npx supabase link --project-ref <REF>` rồi `npx supabase db push`.

**A3. Kiểm tra.** Vào **Table Editor**: phải thấy `api_rate_limits`, `trees`, `wishes`, và **không** còn `letters`.

**A4. Lấy 2 giá trị cho bước C:**
- `SUPABASE_URL` = `https://<project-ref>.supabase.co`. `<project-ref>` là đoạn mã nằm sau `/project/` trên thanh địa chỉ của dashboard, hoặc xem ở nút **Connect**.
- `SUPABASE_SERVICE_ROLE_KEY`: **Project Settings → API Keys → Secret keys**, bấm **New secret key** nếu chưa có, rồi copy khóa dạng `sb_secret_…`. Khóa cũ `service_role` (dạng `eyJ…`, ở mục **Legacy API keys**) cũng dùng được.
  - **Không** dùng khóa `sb_publishable_…` hay `anon`.

## B. Sinh 2 chuỗi muối (1 phút)

Chạy lệnh sau **2 lần** (cần Node.js), lưu lại 2 kết quả khác nhau:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Kết quả 1 là `RATE_LIMIT_SALT`, kết quả 2 là `DEVICE_HASH_SALT`.

## C. Vercel: nối repo và deploy (khoảng 10 phút)

**C1. Nối repo.**
- Nếu repo `heiung/merrychristmas` **chưa** có project Vercel: [vercel.com/new](https://vercel.com/new) → **Import** repo này. Khi được hỏi, cấp quyền cho Vercel GitHub App truy cập repo.
- **Không** chọn "Clone" (cách đó tạo ra một repo mới, rồi Vercel deploy từ repo mới đó chứ không phải repo này).

**C2. Cấu hình build** (**Settings → Build and Deployment**):
- **Framework Preset:** `Vite`;
- **Build Command:** `npm run build`;
- **Output Directory:** `dist`;
- **Production Branch:** `main`.

**C3. Biến môi trường** (**Settings → Environment Variables**). Thêm 4 biến, tick **Production** (và **Preview** nếu muốn bản preview cũng chạy được):

| Key | Value |
| --- | --- |
| `SUPABASE_URL` | từ bước A4 |
| `SUPABASE_SERVICE_ROLE_KEY` | từ bước A4 |
| `RATE_LIMIT_SALT` | kết quả 1 ở bước B |
| `DEVICE_HASH_SALT` | kết quả 2 ở bước B |

Không thêm tiền tố `VITE_` cho biến nào: tiền tố đó sẽ làm lộ khóa ra trình duyệt.

**C4. Deploy.** Vào tab **Deployments** → bản mới nhất của `main` → **⋯ → Redeploy**. Bắt buộc phải redeploy sau khi thêm biến môi trường.

**C5. Deployment Protection** (**Settings → Deployment Protection**): kiểm tra tên miền production (`*.vercel.app` chính, hoặc tên miền riêng) mở được mà **không** bị yêu cầu đăng nhập Vercel.

## D. Tắt GitHub Pages (1 phút)

Workflow deploy GitHub Pages đã bị gỡ khỏi code, nhưng site cũ trên `*.github.io` vẫn còn chạy bản thư 1:1 cũ.

Vào GitHub repo → **Settings → Pages** → **Source** chọn **None** (hoặc **Unpublish site**). Ai còn giữ link cũ thì nên đổi sang tên miền Vercel.

## E. Kiểm tra sau khi deploy (khoảng 5 phút)

Mở tên miền production của Vercel:

1. Trang chủ hiện cây 3D và nút **"Tạo cây thông của bạn"**.
2. Tạo một Cây, ngày mở để mặc định. Màn **"Cây đã sẵn sàng"** hiện Link mời và Link chủ cây.
3. Bấm **"Xem cây của tôi"**: thấy viên đếm ngược "⏳ Mở sau…" và thẻ "Cây của bạn".
4. Mở Link mời trong **cửa sổ ẩn danh**: thấy "Cây thông của {tên}" và nút "Viết thư cho {tên}". Gửi thử một Lời chúc: phong bì bay lên cây.
5. Quay lại cửa sổ thường và tải lại trang: có 1 phong bì; chạm vào thì hiện câu chờ (chưa đọc được trước Giờ mở là **đúng**).
6. Link cũ dạng `/thu/<slug>` tự chuyển về trang chủ.

Nếu bước 2 báo "Không thể tạo cây thông lúc này":
- kiểm tra đã chạy `005` (bước A2);
- kiểm tra đủ 4 biến môi trường **có tick Production** (bước C3);
- kiểm tra đã **Redeploy** (bước C4).

Muốn xem lỗi chi tiết: Vercel → **Logs**, lọc theo `/api/trees`.

## (Tùy chọn) Dọn bảng chống spam định kỳ

Xem "Bước 5" trong [README.md](../README.md).
