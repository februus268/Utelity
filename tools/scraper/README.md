# Utelity Fanpage Scraper

Công cụ Python 3.10+ đọc dữ liệu công khai từ các khung nhúng Facebook. SQLite đi kèm Python lưu các sự kiện giữa những lần chạy. Khi khung timeline thiếu dữ liệu, scraper dùng Playwright để mở fanpage công khai trong một phiên trình duyệt mới.

## Chạy thử

Từ thư mục gốc repo, chạy `python -m pip install -r tools/scraper/requirements.txt` và `python -m playwright install --no-shell chromium`. Trên Linux, thêm `--with-deps` vào lệnh cài Chromium để cài thư viện hệ thống cần thiết. Scraper dùng Chromium đi kèm đúng phiên bản Playwright trên cả Windows và GitHub Actions, với phiên trình duyệt mới cho mỗi nguồn. Extension chỉ đọc JSON đã xuất nên người dùng không cần cài các công cụ này.

Từ thư mục scraper:

```powershell
python -X utf8 scraper.py
python -X utf8 scraper.py --page "https://www.facebook.com/DoanHoiITUTE" --limit 5
python -X utf8 scraper.py --post "<URL bài đăng hôm nay>" --output posts.json
python -X utf8 scraper.py --inspect-post "https://www.facebook.com/ttnn.hcmute.edu.vn/posts/985273807979548/"
python -m unittest -v
```

- Khi không truyền `--page` hoặc `--post`, scraper đọc các URL fanpage từ bảng trong [source inventory](../../docs/product/source-inventory.md). Link bài lẻ, Youth HCMUTE và DambacaiDRL được bỏ qua.
- `--inspect-post` in ngày giờ đăng theo giờ Việt Nam, kể cả bài cũ, để đối chiếu với dòng ngay dưới tên fanpage. Chế độ này không lưu vào SQLite.
- Khi dùng Playwright, scraper lấy các bài xuất hiện trong lượt tải đầu tiên của trang, lọc theo ngày và sắp mới nhất trước. Sau đó xác nhận lại ngày đăng qua khung nhúng của từng bài. Nếu thiếu Playwright, trạng thái là `browser_not_installed`.
- Mỗi lượt chỉ xét bài **đăng hôm nay theo giờ Việt Nam (UTC+7)**. `--page` chỉ mở chi tiết bài có mốc ngày đăng ngay trong timeline. `--post` mở một khung nhúng theo link cung cấp để kiểm tra ngày đăng. Có thể lặp hai tham số này.
- Scraper lưu URL bài, ngày đăng, thông tin sự kiện và link form nếu nhận diện được sự kiện hoặc minigame, bài xác nhận được cộng điểm rèn luyện hoặc CTXH và có mốc hết hạn. Dùng mốc sớm nhất giữa hạn đăng ký/nộp bài và mốc sự kiện đã xác định. Hạn chỉ có ngày được giữ đến hết ngày đó. Minigame cần hạn hoặc mốc kết thúc rõ ràng.
- `scraper.sqlite3` là file mặc định. Dùng `--state` để chọn file khác. Mỗi lượt dọn sự kiện hết hạn và bỏ ID đã kiểm tra từ ngày trước. Sự kiện đăng hôm nay có thể được giữ sang ngày khác nếu chưa hết hạn.
- `posts` là sự kiện mới lưu trong lượt hiện tại. `retained_events` là toàn bộ sự kiện còn hạn trong SQLite. File JSON xuất bằng `--output` phản ánh thời điểm chạy.
- `timeline_unavailable` nghĩa là Facebook chưa cung cấp bài kèm ngày đăng qua timeline công khai. Nếu timeline đọc được nhưng hôm nay chưa có bài thì trạng thái là `ok` với 0 bài.

Scraper chạy độc lập với popup. Chu kỳ 30 phút là tần suất dự kiến cho tiến trình chạy nền. Để thử trong API, đặt biến môi trường `UTELITY_SCRAPER_DB` thành đường dẫn SQLite mà scraper ghi qua `--state`. API đọc và dọn bản ghi hết hạn trong file đó, ưu tiên Youth nếu trùng URL bài hoặc trùng tiêu đề chuẩn hóa và ngày diễn ra. Popup đọc cùng endpoint `/events`. Khi triển khai, tiến trình scraper và API cần cùng truy cập file SQLite trên ổ lưu trữ lâu dài. Git bỏ qua SQLite và `posts.json`.


## Thử đường đọc nhanh

Workflow `Event feed pilot` chạy Chromium trên GitHub Actions và đọc toàn bộ fanpage từ [source inventory](../../docs/product/source-inventory.md). Một nguồn có thể đọc được timeline nhưng chưa có bài hôm nay. Nếu một số nguồn lỗi, workflow dùng các nguồn đọc được và các sự kiện đang lưu còn hạn. Nếu không đọc được timeline nào, workflow giữ nguyên bản JSON đã xuất bản. Báo cáo và bản JSON nằm trong artifact `event-feed-pilot`.

Worker trong `event-feed-worker.mjs` đọc khóa `public-events` từ KV binding `EVENT_FEED` và trả JSON ở `GET /events`. Khi thử một lần, tải artifact `events.json` lên đúng khóa đó. JSON chứa `generated_at` và danh sách `events`; popup cần hỗ trợ định dạng này và được cấp quyền cho URL Worker trước khi chuyển sang đường đọc mới.


## Nhận diện link bài và ngày đăng

Bộ đọc tham khảo cách tách mã trang, link bài và thời điểm đăng của [kevinzg/facebook-scraper](https://github.com/kevinzg/facebook-scraper). Utelity dùng metadata công khai để xác nhận mã số thuộc đúng fanpage, ưu tiên timestamp có cấu trúc ở cạnh link bài, và dùng khung nhúng để xác nhận khi cần. Các giao diện mobile cũ, dữ liệu nội bộ và cookie tài khoản không được dùng. Nguồn yêu cầu đăng nhập được ghi riêng trong báo cáo.

## Thử oEmbed

Chạy `python -m tools.scraper.scraper --inspect-oembed "URL_BAI_CONG_KHAI"` từ thư mục gốc repo. Lệnh kiểm tra metadata và kích thước mã nhúng từ Facebook oEmbed, không cần token. Kết quả dùng để thử khả năng nhúng bài đã có URL. Tác vụ lên lịch vẫn dùng bộ phát hiện bài hiện tại.


## Form đối tác thử nghiệm

Worker phục vụ `/submit-event` cho các khoa, CLB và đơn vị tổ chức khi có Worker Secret `SUBMISSION_INVITE_CODE`. Admin dùng mã mời và link bài công khai trên Facebook, dạng `/<fanpage>/posts/<id>`, `/<fanpage>/permalink/<id>` hoặc `/share/p/<id>`. Với link chia sẻ, scraper xác định bài gốc trước khi xác nhận nguồn. Link chờ được lưu trong KV trong 7 ngày. Tác vụ hiện có đọc link gửi ở lượt tiếp theo, xác nhận nguồn và áp dụng cùng bộ lọc điểm/hạn. Bài đã đăng trước đó vẫn có thể được nhập khi còn hạn. Mục `needs_review` trong báo cáo chứa link cần người vận hành kiểm tra, không được đưa vào API công khai. Giữ mã mời ngoài repository và chỉ gửi riêng cho người phụ trách sau khi họ đồng ý tham gia.
