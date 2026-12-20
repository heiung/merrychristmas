# Chủ cây được nhận diện theo thiết bị, có Link chủ cây dự phòng; không tài khoản, không mật mã

Cây dùng một Link mời chung cho cả Chủ cây và Khách. Thiết bị đã tạo Cây được nhận là Chủ cây nhờ một bí mật lưu trong trình duyệt (server tự đặt cookie lưu lâu dài). Sau khi tạo, Chủ cây được đưa thêm một Link chủ cây để tự lưu. Mở link đó ở trình duyệt nào thì trình duyệt ấy cũng được nhận là Chủ cây. Lý do chọn cách này: app chỉ dùng theo mùa nên cần tạo Cây không chút trở ngại, vì vậy không có đăng nhập hay mật mã.

## Considered Options

- **Đăng nhập (Google/magic link):** quá nặng cho một app Giáng sinh dùng một lần.
- **Mật mã Chủ cây:** người dùng không muốn thêm bước nào.
- **Chỉ nhớ theo thiết bị:** bị loại vì trình duyệt trong Messenger, Zalo, Instagram có bộ nhớ riêng, tách khỏi Safari/Chrome và tách nhau. Chủ cây tạo Cây trên Chrome rồi bấm Link mời trong Zalo sẽ bị coi là Khách đúng vào Giờ mở. Safari trên iOS còn xóa dữ liệu do JavaScript ghi sau 7 ngày không truy cập.

## Consequences

- Ai có Link chủ cây thì đọc được mọi Lời chúc. Link đó phải đủ dài và ngẫu nhiên để không đoán được.
- Mất cả thiết bị lẫn Link chủ cây thì mất quyền Chủ cây vĩnh viễn. Không có cách khôi phục, và đây là chấp nhận có chủ ý.
- Muốn chuyển sang tài khoản sau này thì phải gắn các Cây hiện có vào tài khoản bằng Link chủ cây.
