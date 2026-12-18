# Utelity

Utelity giúp sinh viên HCM-UTE theo dõi các sự kiện Youth và kiểm tra hạn đăng ký ngay trong trình duyệt. Tải bản ổn định tại [Utelity-Releases](https://github.com/februus268/Utelity-Releases/releases/latest).

## Luồng dữ liệu

```mermaid
flowchart LR
    Youth["API JSON Youth HCMUTE"] --> Extension["Service worker Utelity"]
    Extension --> Popup["Popup và badge"]
    Extension <--> Cache["Bản lưu trên trình duyệt"]
```

Tiện ích đọc trực tiếp API JSON của Youth HCMUTE, chỉ hiển thị sự kiện được duyệt, đang hoạt động và chưa đến giờ bắt đầu. Service worker kiểm tra mỗi 5 phút khi trình duyệt hoạt động. Nút **Tải lại** kiểm tra ngay. Nếu API tạm thời lỗi, popup hiển thị bản lưu còn sự kiện sắp tới và ghi rõ trạng thái.

Khi chuyển sang **EN**, extension dùng Translator API tích hợp của Chrome/Edge để dịch tiêu đề và quyền lợi ngay trên thiết bị. Trình duyệt cần hỗ trợ cặp ngôn ngữ VI–EN và có thể yêu cầu tải mô hình trong lần đầu. Bản dịch được lưu cục bộ; nếu mô hình chưa sẵn sàng hoặc không hỗ trợ, nội dung gốc vẫn hiển thị. Các thuật ngữ DRL/CTXH được dịch bằng từ điển tích hợp.

## Cấu trúc

| Vị trí | Vai trò |
| --- | --- |
| [extension/](extension/) | Manifest V3, popup VI/EN, bộ đọc API và thông báo sự kiện mới. |
| [extension/youth-events.js](extension/youth-events.js) | Phân trang và chuẩn hóa các trường sự kiện công khai từ API Youth. |
| [tools/package-extension.ps1](tools/package-extension.ps1) | Đóng ZIP từ Git và rút gọn các mô-đun JavaScript. |
| [tools/generate-brand.ps1](tools/generate-brand.ps1) | Tạo lại logo và icon PNG của Utelity từ hình học gốc. |
| [tests/](tests/) | Kiểm thử định dạng Youth và luồng tải dữ liệu. |
| [docs/](docs/) | Tài liệu sản phẩm và nghiên cứu nguồn sự kiện. |

## Kiến trúc cũ

Backend FastAPI, công cụ Python, schema PostgreSQL, dữ liệu mẫu và bộ kiểm thử Python được lưu tại nhánh [archive/legacy-backend](https://github.com/februus268/Utelity/tree/archive/legacy-backend). Nhánh phát triển hiện tại sử dụng API Youth trực tiếp trong extension và kiểm thử bằng Node.js.

## Kiểm thử và đóng gói

```powershell
node --test tests/test-event-feed.mjs
./tools/package-extension.ps1 -Ref main
```

Đóng gói cần Git, Node.js và pnpm. Giải nén file `Utelity-<phiên bản>.zip` rồi nạp thư mục qua **Load unpacked** trong Chrome hoặc Edge.
