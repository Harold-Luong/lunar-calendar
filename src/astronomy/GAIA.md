# Nền Dải Ngân Hà

## Nguồn và giấy phép

[Milky Way 360 equirectangular rendering with foreground stars removed](https://commons.wikimedia.org/wiki/File:Milky_Way_360_equirectangular_rendering_with_foreground_stars_removed.png), Kevinmloch, 10/02/2021. Tác giả dựng bằng bsrender từ danh mục [ESA/Gaia/DPAC, Gaia EDR3](https://www.cosmos.esa.int/web/gaia/earlydr3). Ảnh gốc và hai bản chuyển đổi `maps/gaia-edr3-8000.jpg`, `maps/gaia-edr3-4000.jpg` thuộc [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Các thay đổi gồm chuyển PNG sang JPEG chất lượng 91 và thu nhỏ một bản còn 4.000 × 2.000. Không thay đổi phép chiếu.

Ảnh gốc có cân bằng trắng 4.200 K, tăng bão hòa màu và lọc các sao có khoảng cách ước tính dưới 3 kpc. Việc lọc hạn chế trùng với sao sáng HYG, đồng thời bỏ cả nhiều sao mờ ở gần. Sai số thị sai và khác biệt giữa các danh mục vẫn có thể dẫn đến bỏ sót hoặc trùng sao. Đây là bản dựng từ dữ liệu sao, không phải phép đo độ sáng bề mặt tuyệt đối.

## Tạo lại tài nguyên trên Windows

Tải [tệp PNG gốc 8.000 × 4.000](https://upload.wikimedia.org/wikipedia/commons/1/19/Milky_Way_360_equirectangular_rendering_with_foreground_stars_removed.png) vào `src-tauri/target/gaia-8k.png`. Chạy `./scripts/gaia-map.ps1` từ thư mục dự án bằng Windows PowerShell. Tập lệnh kiểm tra SHA-256 của tệp gốc trước khi chuyển đổi. Hai tệp JPEG nằm trong dự án để các bản build thông thường và ứng dụng không cần truy cập mạng.

## Tọa độ và hiển thị

Dùng các trục Ngân Hà trong ICRS theo [ERFA icrs2g](https://github.com/liberfa/erfa/blob/master/src/icrs2g.c) rồi xoay sang cùng hệ với sao HYG. Kinh độ Ngân Hà tăng sang trái, cực Bắc ở trên và tâm l = b = 0° nằm giữa ảnh. Shader dùng hướng nhìn của từng điểm ảnh, không phụ thuộc dịch chuyển camera. Nền ở vô cực và không có thị sai, chuyển động riêng hay diễn tiến theo thời gian. Camera mặt đất vẫn dùng tư thế Trái Đất tại thời điểm và tọa độ quan sát.

Chế độ mắt thường giảm màu và độ tương phản. Phơi sáng dài tăng cường tín hiệu của riêng lớp nền. Cả hai đều là cách hiển thị minh họa. Độ cao Mặt Trời và độ rọi ánh trăng tác động đến độ tương phản từ mặt đất. Trong không gian, hướng nhìn gần Mặt Trời và Mặt Trăng sáng làm giảm tương phản cục bộ. Các phép đo lux, cấp sao, vị trí và pha trăng được giữ độc lập.

