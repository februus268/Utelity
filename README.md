# Utelity

Utelity là tiện ích trình duyệt dành cho sinh viên HCM-UTE. Kho này chứa mã phát triển của extension, API, bộ thu thập sự kiện và trang gửi sự kiện. Người dùng có thể tải bản cài và gửi góp ý tại [Utelity-Releases](https://github.com/februus268/Utelity-Releases).

## Kiến trúc

```mermaid
flowchart LR
    Facebook["Fanpage công khai"] --> Scraper["Scraper trên GitHub Actions"]
    Partner["Khoa và CLB"] --> Form["Form gửi sự kiện · Cloudflare Worker"]
    Form --> Queue["Hàng chờ trong KV"]
    Queue --> Scraper
    Scraper --> State["Trạng thái SQLite"]
    State --> Export["Xuất và hợp nhất sự kiện"]
    Youth["API Youth HCMUTE"] --> Export
    Export --> Feed["Feed JSON trong KV"]
    Feed --> Worker["Cloudflare Worker · GET /events"]
    Worker -->|"Feed còn mới"| Extension["Extension Utelity"]
    Youth --> Render["FastAPI trên Render"]
    Render -->|"Khi feed không dùng được"| Extension
    Extension <-->|"Danh sách tải thành công gần nhất"| Cache["Bộ nhớ đệm trình duyệt"]
```

## Luồng hoạt động

1. GitHub Actions thu thập các nguồn công khai trong [danh mục nguồn](docs/product/source-inventory.md) và đọc hàng chờ link do đối tác gửi. Scraper giữ sự kiện có quyền lợi đã xác nhận và mốc còn hiệu lực. Link thiếu dữ kiện được ghi vào báo cáo để kiểm tra.
2. Bộ xuất kết hợp dữ liệu với Youth HCMUTE, ưu tiên Youth khi trùng sự kiện, rồi ghi feed JSON và trạng thái SQLite vào Cloudflare KV.
3. Extension ưu tiên feed Cloudflare nếu dữ liệu được tạo trong vòng một giờ. Nếu feed không dùng được, extension gọi API FastAPI trên Render. Popup hiển thị bản lưu gần nhất trong lúc tải và báo rõ khi tải lại thất bại.
4. Trang `/submit-event` trên Worker dùng mã mời để đưa link Facebook công khai vào hàng chờ. Tác vụ tiếp theo xác định bài gốc và kiểm tra nguồn trước khi xét nội dung.

## Cấu trúc repository

| Đường dẫn | Vai trò |
| --- | --- |
| [extension/](extension/) | Gói Manifest V3. `popup.html`, `popup.css` và `popup.js` quản lý giao diện hai ngôn ngữ, bộ lọc, thời hạn và trạng thái tải. |
| [extension/background.js](extension/background.js) | Service worker gom các yêu cầu tải đồng thời, chia sẻ bản lưu qua `chrome.storage.local`. |
| [extension/events-api.js](extension/events-api.js) | Chọn feed Cloudflare hoặc API dự phòng, kiểm tra định dạng phản hồi và giới hạn thời gian tải. |
| [extension/manifest.json](extension/manifest.json) | Phiên bản, quyền lưu trữ, máy chủ được gọi và biểu tượng trong `extension/icons/`. |
| [utelity/api.py](utelity/api.py) | API `GET /events`, lọc và hợp nhất dữ liệu Youth với sự kiện Facebook còn hiệu lực. |
| [utelity/youth_hcmute.py](utelity/youth_hcmute.py) | Đọc phân trang Youth, chuẩn hóa quyền lợi, ngày giờ và link đăng ký hoặc thể lệ. |
| [utelity/event_store.py](utelity/event_store.py) và [database/](database/) | Công cụ nhập sự kiện và schema PostgreSQL dùng cho luồng lưu trữ riêng. |
| [tools/scraper/scraper.py](tools/scraper/scraper.py) | Đọc fanpage bằng Chromium, xử lý bài gửi, lọc sự kiện và lưu trạng thái SQLite. |
| [tools/scraper/submissions.py](tools/scraper/submissions.py) | Đọc URL gửi qua form từ Cloudflare KV để chuyển vào lượt thu thập. |
| [tools/scraper/export_feed.py](tools/scraper/export_feed.py) | Tạo snapshot công khai có `generated_at` và `events`. |
| [tools/scraper/event-feed-worker.mjs](tools/scraper/event-feed-worker.mjs) | Worker phục vụ `/events` và form `/submit-event` tiếng Việt/Anh. |
| [.github/workflows/event-feed-pilot.yml](.github/workflows/event-feed-pilot.yml) | Tác vụ thu thập, xuất báo cáo và cập nhật KV mỗi 30 phút. |
| [tests/](tests/), [tools/scraper/test_scraper.py](tools/scraper/test_scraper.py) | Bộ kiểm thử chuẩn hóa Youth và xử lý bài Facebook. |
| [docs/](docs/) | Yêu cầu, danh mục nguồn, ghi chú khảo sát và ảnh giao diện. |

## Chạy và kiểm thử trên máy

Chạy từ thư mục gốc với Python 3.13. API đọc sự kiện Youth không yêu cầu kết nối PostgreSQL.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r tools/scraper/requirements.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m unittest discover -s tools/scraper -p test_scraper.py -v
.\.venv\Scripts\python.exe -m uvicorn utelity.api:app --reload
```

Kiểm tra `http://127.0.0.1:8000/events` và tài liệu API tại `/docs`. Để thử extension, nạp thư mục `extension/` bằng **Load unpacked** trong Edge hoặc Chrome. Manifest và `events-api.js` xác định các endpoint mà bản cài sẽ gọi.

Cài Chromium qua `python -m playwright install --no-shell chromium` trong môi trường dự án nếu chạy scraper thật. Xem [hướng dẫn scraper](tools/scraper/README.md) để chạy thu thập và đọc báo cáo.

## Vận hành và phát hành

- Phát triển trên `dev`, chạy kiểm thử và đưa thay đổi đã xác minh sang `main`. Workflow xuất feed lấy mã từ `main`.
- Worker cần binding `EVENT_FEED` và secret `SUBMISSION_INVITE_CODE`. Workflow cần secret `CLOUDFLARE_KV_TOKEN` cùng hai biến `CLOUDFLARE_ACCOUNT_ID` và `CLOUDFLARE_KV_NAMESPACE_ID`. Lưu giá trị trong phần cấu hình dịch vụ tương ứng.
- Form đối tác nằm tại [Gửi sự kiện](https://utelity-event-feed-dev.congquyennv123.workers.dev/submit-event). Gửi mã mời riêng cho người phụ trách.
- Đồng bộ phiên bản trong `extension/manifest.json` trước khi phát hành. Chạy `./tools/package-extension.ps1 -Ref main` từ PowerShell có Git, Node.js và pnpm. Script đóng ZIP từ commit được chọn và dùng Terser rút gọn JavaScript mà không xuất source map. Thử nạp gói vừa tạo trước khi đăng.
- Đưa ZIP, hướng dẫn, hình giao diện và ghi chú dành cho người dùng lên [Utelity-Releases](https://github.com/februus268/Utelity-Releases). Dùng Issues tại đó để nhận góp ý.
