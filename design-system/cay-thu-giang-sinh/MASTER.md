# Design System Master — Cây Thông Lời Chúc Giáng Sinh

> **Phương án giao diện đã chốt:** Phương án A ("Thẻ kính trung tâm") — thẻ sáng màu kem ấm nổi trên nền cây thông 3D, điểm nhấn đỏ Giáng sinh và bộ chữ cỡ lớn rõ dấu tiếng Việt.
> **Thuật ngữ miền:** Theo [GLOSSARY.md](../../GLOSSARY.md) (*Cây, Chủ cây, Khách, Lời chúc, Lời nhắn, Giờ mở, Niêm phong, Chưa đọc, Cây đầy, Mẫu giấy, Link mời, Link chủ cây*).

---

## Visual Direction

- **Cảnh 3D toàn màn hình:** Cây thông 3D giữa đêm đông có tuyết rơi, đèn vàng ấm 2700K và ánh trăng luôn là nhân vật trung tâm.
- **Thẻ sáng nổi (`card-glass`):** Mọi luồng tương tác là thẻ màu kem ấm `#FFFDF9` (độ mờ ~96%, blur 12px) viền hồng nhạt `#F2C6CB`, nổi rõ trên nền tuyết tối:
  - thẻ ở đáy màn hình cho: trang chủ, giao diện Khách, giao diện Chủ cây;
  - thẻ giữa màn hình trên nền tối mờ (`#050914/50`) cho: form tạo Cây, màn "Cây đã sẵn sàng", modal Khách viết Lời chúc;
  - viên nhãn đỏ (`pill-red`) trên cùng cho bộ đếm ngược trước Giờ mở, trạng thái "Cây đã mở", chip hover và thông báo ngắn.
- **Đọc Lời chúc:** Tờ Mẫu giấy hiện trực tiếp giữa màn hình với nút đóng tròn màu đỏ.

---

## Color Tokens (`src/index.css`)

Tông đỏ Giáng sinh thay hoàn toàn màu tím cũ trên mọi nút chính, tiêu đề, chữ nhấn và viền focus.

| Vai trò | Giá trị | Token CSS |
| --- | --- | --- |
| Chữ nhấn, tiêu đề, viền focus | `#C41E2E` | `--color-crimson` |
| Nút chính (gradient trên → dưới) | `#D62638 → #B91929` (chữ trắng, viền `#A31523`) | `--color-crimson-bright`, `--color-crimson-deep`, `--color-crimson-border` |
| Nút chính hover | `#C41E2E → #9E1422` | `--color-crimson`, `--color-crimson-hover` |
| Nhãn trường, chữ nút phụ | `#A81624` | `--color-crimson-label` |
| Lời nhắn in nghiêng | `#8F1523` | `--color-crimson-quote` |
| Nút phụ | nền `#FFFFFF`, viền `#E6B4BA`, hover `#FFF2F3` | `--color-rose-border`, `--color-rose-hover` |
| Nền thẻ | `#FFFDF9` (96%, blur), viền `#F2C6CB` | `--color-card`, `--color-card-border` |
| Viền nhãn nhỏ / ô nhập / thẻ chọn mẫu | `#F2C2C7` / `#E7D5D8` / `#EED9DC` | `--color-eyebrow-border`, `--color-input-border`, `--color-surface-border` |
| Chữ thân (body) | `#241718` / `#2D1D1F` (ô nhập `#1E1415`) | `--color-ink`, `--color-ink-body`, `--color-ink-strong` |
| Chữ phụ / chú thích / placeholder | `#3D2B2D` / `#5E494C` / `#6E565A` / `#967E82` | `--color-ink-secondary`, `--color-ink-muted`, `--color-ink-subtle`, `--color-ink-placeholder` |
| Hộp lỗi | nền `#FFF0F1`, viền `#F0B4BC`, chữ `#B01626` | `--color-error-bg`, `--color-error-border`, `--color-error-text` |
| Cảnh báo trình duyệt trong app | nền `#FFF8E5`, viền `2px #E9A93B`, chữ `#6B4200` | `--color-warning-bg`, `--color-warning-border`, `--color-warning-text` |
| Điểm nhấn vàng ấm (sao / icon cây) | `#FFE184` | `--color-gold-spark` |
| Cảnh 3D đêm đông (giữ nguyên) | `#050914`, `#0B1426`, `#13223D`, `#E8C070`, `#F7DDA0`, `#173B2D`, `#F5F7FA` | `--color-night`, `--color-gold`, `--color-forest`, `--color-snow` |

---

## Typography (Vietnamese Diacritics Required)

Cả ba font tải trực tiếp từ Google Fonts (`index.html` & `src/lib/fontLoader.ts`) và đều hỗ trợ đầy đủ dấu tiếng Việt (kiểm chứng với `"Giáng sinh"`, `"Lời chúc"`, `"Một người bí mật"`, `"ữ ỡ ặ ẫ"` trên cả giấy thư 2D lẫn phong bì 3D):

```text
https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,SOFT,wght@0,9..144,50,600..800;1,9..144,50,600..700&family=Lora:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Nunito:wght@500;600;700;800&display=swap
```

| Font | Trọng số | Token CSS | Phạm vi sử dụng |
| --- | --- | --- | --- |
| **Fraunces** | 600–800 (italic 600–700, `SOFT=50`) | `--font-display`, `--font-script` | Tiêu đề, `"Merry Christmas"`, tên Mẫu giấy, dòng `"Gửi…"` và chữ ký trên giấy thư, tên người gửi trên thẻ treo phong bì 3D |
| **Nunito** | 500–800 | `--font-sans` | Toàn bộ chữ giao diện: nhãn trường, ô nhập, nút bấm, nội dung hướng dẫn, bộ đếm (`tabular-nums`), ngày gửi trên giấy thư, nhãn `"Từ:"` trên thẻ tên 3D |
| **Lora** | 500–700 (italic 500–600) | `--font-serif` | **Lời nhắn** của Chủ cây (in nghiêng `#8F1523`) và nội dung **Lời chúc** trên giấy cho **mọi** Mẫu giấy trong cả 6 mẫu (`kraft`, `ivory-gold`, `snowfall`, `velvet-red`, `forest-green`, `parchment`) |

### Quy chuẩn cỡ chữ
- Nội dung chính (thân thẻ, thông báo, nội dung Lời chúc trên giấy): **tối thiểu 16px** (`1rem`; Lời chúc trên giấy `1.04rem` / `line-height: 1.68`, trọng số `500`).
- Ô nhập (`input`, `textarea`): **~17px** (`1.0625rem`, đậm `600`, không gây tự động zoom trên iOS Safari).
- Nhãn trường: **16px đậm** (`1rem`, `font-weight: 800`, màu `#A81624`).
- Nút hành động: **16–18px** (`1rem` – `1.125rem`, đậm `700`–`800`).
- **Không** dùng chữ `11–13px` cho bất kỳ phần nội dung nào.

---

## Reusable Theme Classes (`src/index.css`)

Đặt trong `@layer components` để tiện ích Tailwind v4 có thể ghi đè gọn gàng ở các màn hình:

- `.card-glass`: Thẻ kem ấm `#FFFDF9/96` bo `rounded-3xl`, viền `#F2C6CB/85`, blur `12px`, bóng đổ mềm.
- `.btn-crimson`: Nút chính gradient đỏ `#D62638 → #B91929`, chữ trắng, phản hồi nhấn `scale(0.97)`.
- `.btn-outline`: Nút phụ nền trắng, chữ `#A81624`, viền `#E6B4BA`, hover `#FFF2F3`.
- `.pill-red`: Viên nhãn đỏ nền `#FFFDF9/96`, chữ `#B91929`, dùng cho đếm ngược / `"Cây đã mở"` / chip hover / toast.
- `.lg-crimson-pill`: Viên nút đỏ hiệu ứng Liquid Glass dùng trên thanh kính nổi.
- `.field-input`: Ô nhập 17px (`min-height: 48px`), viền `#E7D5D8`, focus `#C41E2E`.
- `.field-label`: Nhãn trường 16px đậm (`#A81624`).
- `.eyebrow-pill`: Nhãn phụ nền `#FFF0F1`, viền `#F2C2C7`, chữ `#C41E2E`.
- `.alert-error`: Hộp báo lỗi nền `#FFF0F1`, viền `#F0B4BC`, chữ `#B01626`.
- `.alert-inapp`: Hộp cảnh báo trình duyệt trong app nền `#FFF8E5`, viền `2px #E9A93B`, chữ `#6B4200`.

---

## Motion Tokens

- `--ease-out`: `cubic-bezier(0.23, 1, 0.32, 1)` (vào/ra, phản hồi nút)
- `--ease-in-out`: `cubic-bezier(0.77, 0, 0.175, 1)` (biến đổi trên màn)
- `--ease-drawer`: `cubic-bezier(0.32, 0.72, 0, 1)` (ngăn trượt)
- Phản hồi nhấn nút: `transform: scale(0.97)` trong `140ms var(--ease-out)`
- Modal: vào từ `scale(0.95) + opacity: 0` (không bao giờ dùng `scale(0)`); đóng nhanh hơn mở (`190ms` vs `320ms`)
- Hiệu ứng hover khóa trong `@media (hover: hover) and (pointer: fine)`
- `prefers-reduced-motion: reduce`: bỏ biến đổi không gian, chỉ giữ mờ dần `opacity`; phong bì Chưa đọc phát sáng tĩnh thay vì nhấp nháy
- `prefers-reduced-transparency: reduce` & `prefers-contrast: more`: chuyển nền thẻ sang đặc `#FFFDF9` và tăng độ tương phản viền `#A81624`

---

## Layout & Accessibility

- Thiết kế ưu tiên di động từ `360px`; toàn màn hình `100dvh` kết hợp `env(safe-area-inset-*)`.
- Vùng chạm tối thiểu **`44px × 44px`** cho mọi nút, tab, ô tick và điều khiển tương tác; khoảng cách tối thiểu `8px`.
- Vòng focus `:focus-visible` rõ nét (`2.5px solid #C41E2E`, `outline-offset: 2px`) trên mọi phần tử tương tác.
- Nút chỉ có biểu tượng đều có `aria-label` tiếng Việt; SVG trang trí có `aria-hidden="true"`.
- Modal giữ chuẩn `role="dialog"`, `aria-modal="true"`, `overscroll-behavior: contain`, bẫy focus, đóng bằng `Escape` và trả lại focus khi đóng.
- Hỗ trợ bàn phím và trình đọc màn hình đầy đủ cho mọi thao tác mở Lời chúc mà không phụ thuộc chuột.
