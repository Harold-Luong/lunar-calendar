# lunar-calendar

View Gregorian and Lunar calendars, manage daily notes, and keep track of important dates and personal events in one convenient application.

# Công nghệ

- Dùng Rust, vue3, database nội bộ bất kỳ

# Chức năng

- Xem lịch âm / dương cùng lúc
- Cho phép Đánh dấu ngày nghỉ và Note
- Mỗi ngày nghỉ trên tháng nên đánh dầu các màu khác để dễ phân biệt
- UI đơn giản thân thiện, không dùng các ngôn ngữ SEO

# Platform Support

- Windows
- Linux
- macOS
- Android
- iOS

# Architecture Requirements

- Sử dụng Tauri 2.
- Dùng chung source code cho Desktop và Mobile.
- Tách biệt UI và Business Logic.
- Business Logic xử lý bằng Rust.
- Sử dụng SQLite lưu trữ nội bộ.
- Thiết kế Responsive và Mobile-friendly.
- Không sử dụng API chỉ hỗ trợ Desktop
  trong các module dùng chung.
- Hỗ trợ cả thao tác chuột và cảm ứng.
- Hỗ trợ Safe Area trên iOS.
- Hoạt động hoàn toàn offline.

## Chạy Lịch Việt

Cài Node.js 22.12 trở lên, Rust stable và [công cụ Tauri 2 theo hệ điều hành](https://v2.tauri.app/start/prerequisites/). Mở terminal trong thư mục `lunar-calendar`.

```sh
npm ci
npm run desktop
```

Lệnh `npm run desktop` khởi động cả Vite và Tauri. Giao diện cần kết nối với Rust qua Tauri nên mở riêng địa chỉ Vite trong trình duyệt sẽ thiếu dữ liệu.

- Dùng `npm run build:desktop` để tạo chương trình cho hệ điều hành đang dùng. Trên Windows, mở `src-tauri/target/release/lunar-calendar.exe`.
- Android cần Android SDK, NDK và JDK. Đặt `ANDROID_HOME`, `NDK_HOME` và `JAVA_HOME`. Lần đầu chạy `npm run android -- init`, sau đó dùng `npm run android -- dev` hoặc `npm run android -- build`.
- iOS cần macOS và Xcode. Lần đầu chạy `npm run ios -- init`, sau đó dùng `npm run ios -- dev` hoặc `npm run ios -- build`.

Các công cụ dựng ứng dụng có thể cần tải phụ thuộc lần đầu. Khi chạy bản đã đóng gói, lịch, phông chữ, hình minh họa và dữ liệu cá nhân đều có sẵn trên máy.

## Sử dụng

- Bấm biểu tượng mặt trăng trên thanh đầu trang để bật nền tối. Bấm mặt trời để trở về nền sáng. Ứng dụng ghi nhớ lựa chọn trên thiết bị.

- Chọn một ô để xem ngày âm và dương. Bấm tiêu đề tháng để chọn tháng và năm trong khoảng 1900–2198. Lịch dùng giờ Việt Nam (UTC+7). Chữ N bên cạnh tháng âm chỉ tháng nhuận.
- Bật **Nghỉ cá nhân** để gán màu ít dùng nhất trong tháng. Có thể chọn lại trong 10 màu. Đánh dấu hoặc bỏ nghỉ cá nhân vẫn giữ nguyên lịch nghỉ lễ.
- Nhập ghi chú và bấm **Lưu ghi chú** hoặc Ctrl+Enter. Chuyển ngày hay đổi màu cũng lưu nội dung đang sửa. Xóa hết nội dung và bấm **Xóa ghi chú** để bỏ ghi chú mà vẫn giữ ngày nghỉ.
- Bấm **Tìm ghi chú** hoặc Ctrl+K để tìm cả khi gõ không dấu. Chọn kết quả để mở ngày tương ứng.

## Lịch nghỉ Việt Nam

Lịch 2026–2027 dùng phương án cho công chức, viên chức nghỉ thứ Bảy và Chủ nhật. Chọn ngày để xem tên dịp lễ, ngày nghỉ bù, nghỉ hoán đổi hoặc ngày làm bù. Doanh nghiệp có thể bố trí Tết và Quốc khánh khác. Màu đỏ chỉ nghỉ lễ, cam chỉ nghỉ bù hoặc nghỉ hoán đổi, tím chỉ làm bù, xám chỉ cuối tuần liền kề và xanh dương chỉ ngày kỷ niệm.

- Năm 2026 có 12 ngày lễ hưởng nguyên lương, bao gồm [Ngày Văn hóa Việt Nam 24/11](https://xaydungchinhsach.chinhphu.vn/toan-van-nghi-quyet-so-28-2026-qh16-ve-phat-trien-van-hoa-viet-nam-119260508142130402.htm). Lịch cụ thể theo thông tin của Chính phủ về [Tết Dương lịch](https://xaydungchinhsach.chinhphu.vn/lich-nghi-tet-duong-lich-2026-119251225111725138.htm), [Tết Nguyên đán](https://xaydungchinhsach.chinhphu.vn/de-xuat-phuong-an-nghi-tet-am-lich-nghi-le-quoc-khanh-nam-2026-119251002130522291.htm), [Giỗ Tổ, 30/4, 1/5 và Quốc khánh](https://xaydungchinhsach.chinhphu.vn/lich-nghi-le-gio-to-hung-vuong-30-4-1-5-quoc-khanh-2-9-nam-2026-119260222115822151.htm).
- Năm 2027 có 13 ngày lễ hưởng nguyên lương, thêm ngày 27/7 theo [Điều 112 Bộ luật Lao động](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/221-vbhn-vpqh.signed.pdf#page=44). Xem [lịch năm 2027](https://xaydungchinhsach.chinhphu.vn/lich-nghi-tet-nghi-le-2027-119261115134738791.htm) và [Thông báo 11483/TB-BNV](https://xaydungchinhsach.chinhphu.vn/de-xuat-2-phuong-an-nghi-tet-nguyen-dan-2027-tet-dinh-mui-11926080513033257.htm).

Trước 2026, ứng dụng chỉ hiển thị tên dịp lễ để tham khảo. Từ 2028, ứng dụng đánh dấu các ngày nghỉ có ngày âm hoặc dương xác định, gồm mùng 1 Tết. Phần còn lại của kỳ nghỉ Tết, ngày liền kề Quốc khánh và các ngày hoán đổi cần cập nhật theo thông báo từng năm. Quy tắc nằm trong `src-tauri/core/src/holidays.rs`. Lịch bổ sung theo năm nằm trong `src-tauri/core/src/holidays.json` và được nhúng vào chương trình khi biên dịch.

## Mã nguồn và dữ liệu

- `src/` chứa giao diện Vue 3, tùy chọn hiển thị và phần gọi lệnh Tauri.
- `src-tauri/src/lib.rs` là điểm vào chung của desktop và mobile. Tệp SQLite `calendar.sqlite3` nằm trong thư mục dữ liệu ứng dụng của Tauri. Trên Windows, thư mục này là `%APPDATA%\vn.lichviet.calendar`.
- `src-tauri/core/` xử lý lịch, tháng nhuận, ngày lễ, chọn màu và lưu SQLite bằng Rust. Bảng mốc tháng âm trong `years.rs` được tạo từ [lunar_date_vi 2.0.1](https://github.com/nacana22/lunar-date) bằng `npm run data`. Không cần tạo lại bảng để chạy ứng dụng.

## Kiểm thử

- `npm test` chạy kiểm thử lõi Rust.
- `npm run test:e2e` chạy Playwright trên Chrome, gồm thao tác chuột và mô phỏng cảm ứng. Các bài kiểm thử dùng lõi Rust với SQLite trong bộ nhớ qua `core/examples/bridge.rs`, tách riêng dữ liệu cá nhân.
- `npm run build` kiểm tra TypeScript và biên dịch giao diện.
    