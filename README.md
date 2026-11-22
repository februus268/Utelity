# Utelity

Bản dùng thử của Utelity giúp sinh viên HCM-UTE theo dõi sự kiện từ Youth. Tải tiện ích tại [Utelity-Releases](https://github.com/februus268/Utelity-Releases).

## Kiến trúc

```mermaid
flowchart LR
    Youth["API Youth HCMUTE"] --> API["FastAPI trên Render"]
    API --> Worker["Cloudflare Worker"]
    Worker --> Extension["Extension · chỉ lọc Youth"]
    API -->|"Dự phòng"| Extension
    Extension <--> Cache["Danh sách lưu trên trình duyệt"]
```

Extension ưu tiên feed Cloudflare, dùng API Render nếu feed không dùng được và chỉ nhận sự kiện Youth ở cả hai đường. Render đọc Youth HCMUTE với bộ nhớ đệm 30 giây. Popup có thể hiện dữ liệu đã lưu trong lúc cập nhật. Service worker kiểm tra mỗi phút khi trình duyệt chạy và hiện số sự kiện Youth chưa xem trên icon đã ghim.

## Cấu trúc

| Vị trí | Vai trò |
| --- | --- |
| [extension/](extension/) | Manifest V3, giao diện VI/EN, service worker và bộ đọc API. |
| [utelity/api.py](utelity/api.py) | API đọc và trả các sự kiện Youth sắp diễn ra. |
| [utelity/youth_hcmute.py](utelity/youth_hcmute.py) | Phân trang và chuẩn hóa dữ liệu Youth. |
| [tools/package-extension.ps1](tools/package-extension.ps1) | Đóng ZIP chỉ từ extension và rút gọn JavaScript. |
| [database/](database/) và [utelity/event_store.py](utelity/event_store.py) | Schema và công cụ lưu trữ riêng. |
| [tests/](tests/) và [docs/](docs/) | Kiểm thử, yêu cầu sản phẩm và tài liệu tham khảo. |

## Kiểm thử và đóng gói

Từ thư mục gốc, dùng Python 3.13 và cài các gói trong `requirements.txt`.

```powershell
python -m unittest discover -s tests -v
python -m uvicorn utelity.api:app --reload
./tools/package-extension.ps1 -Ref main
```

Công cụ đóng gói cần Git, Node.js và pnpm. Nạp ZIP đã giải nén qua **Load unpacked** để kiểm tra giao diện trước khi đăng lên Releases. Phần form và tài khoản CLB tiếp tục được phát triển trên `dev`.