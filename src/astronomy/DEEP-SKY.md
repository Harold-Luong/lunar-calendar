# Thiên thể không gian sâu

Sáu vùng ảnh lưu tại `maps/dss-*.jpg` hoạt động ngoại tuyến. Tên thiên thể trong bảng dẫn tới dữ liệu tham khảo. Mã dẫn tới đúng yêu cầu ảnh gốc từ [CDS HiPS2FITS](https://alasky.cds.unistra.fr/hips-image-services/hips2fits/) cho mỗi vùng trời.

| Ảnh DSS2 | Thiên thể | Xích kinh (°) | Xích vĩ (°) | Trường ảnh (°) | Cấp sao V |
| --- | --- | ---: | ---: | ---: | ---: |
| [M31](https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=512&height=512&fov=4&projection=TAN&coordsys=icrs&ra=10.6847&dec=41.269&format=jpg) | [Thiên hà Tiên Nữ](https://en.wikipedia.org/wiki/Andromeda_Galaxy) | 10.6847 | 41.269 | 4 | 3.44 |
| [M33](https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=512&height=512&fov=1.65&projection=TAN&coordsys=icrs&ra=23.4621&dec=30.66&format=jpg) | [Thiên hà Tam Giác](https://en.wikipedia.org/wiki/Triangulum_Galaxy) | 23.4621 | 30.66 | 1.65 | 5.72 |
| [M42](https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=512&height=512&fov=1.65&projection=TAN&coordsys=icrs&ra=83.8221&dec=-5.3911&format=jpg) | [Tinh vân Lạp Hộ](https://en.wikipedia.org/wiki/Orion_Nebula) | 83.8221 | -5.3911 | 1.65 | 4 |
| [M45](https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=512&height=512&fov=2.8&projection=TAN&coordsys=icrs&ra=56.75&dec=24.1167&format=jpg) | [Cụm sao Thất Nữ](https://www.astropixels.com/openclusters/M45-A01.html) | 56.75 | 24.1167 | 2.8 | 1.6 |
| [LMC](https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=512&height=512&fov=14&projection=TAN&coordsys=icrs&ra=80.894&dec=-69.756&format=jpg) | [Đám Mây Magellan Lớn](https://en.wikipedia.org/wiki/Large_Magellanic_Cloud) | 80.894 | -69.756 | 14 | 0.13 |
| [SMC](https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=512&height=512&fov=8&projection=TAN&coordsys=icrs&ra=13.187&dec=-72.829&format=jpg) | [Đám Mây Magellan Nhỏ](https://en.wikipedia.org/wiki/Small_Magellanic_Cloud) | 13.187 | -72.829 | 8 | 2.7 |

Ảnh màu DSS2, 512 × 512 pixel, dùng phép chiếu tiếp tuyến TAN với hướng bắc lên trên và đông sang trái. Mỗi ảnh có trường nhìn rộng hơn thiên thể để làm mờ mép. Tọa độ ICRS cố định trong `deepSky.ts` dùng chung phép xoay với sao HYG. Chuyển vị trí trong Hệ Mặt Trời bỏ qua thị sai của các mục tiêu này. Khi đứng trên bề mặt, hướng lên và giới hạn chân trời thay đổi theo thời điểm và vị trí.

Cấp V là độ sáng tích hợp của cả đối tượng. Độ tương phản khi quan sát rộng dựa vào thông lượng tương đối và diện tích góc ước tính theo hình elip. Khi phóng gần, ứng dụng tăng độ tương phản và màu để thấy chi tiết khảo sát. Các sao sáng trong M45 đã có trong HYG nên ảnh cụm sao được giảm cường độ khi nhìn rộng. Sao nền và những vùng có sẵn trong Gaia vẫn có thể trùng một phần với ảnh. Đây là cách minh họa thị giác, không dùng để đo độ sáng bề mặt hay dự đoán chính xác khả năng nhìn bằng mắt thường.

## Nguồn và điều kiện sử dụng ảnh

Digitized Sky Survey II (DSS2) do Space Telescope Science Institute (STScI) số hóa từ bản kính của Palomar Observatory và UK Schmidt Telescope. Ảnh gốc thuộc các chủ sở hữu tương ứng, gồm California Institute of Technology và Anglo-Australian Observatory. Ảnh màu qua CDS, Strasbourg, bộ `CDS/P/DSS2/color`. [Thông tin khảo sát](https://outerspace.stsci.edu/pages/viewpage.action?pageId=445025800) và [điều kiện sử dụng DSS](https://gssstest.stsci.edu/zzzOldWebSite/DSS/data_use.html).

Bản này dùng cho quan sát cá nhân, phi thương mại. Cần kiểm tra quyền phân phối và xin phép chủ sở hữu trước khi sử dụng ảnh vào mục đích thương mại. Các ảnh DSS2 có điều kiện sử dụng riêng, tách biệt với giấy phép của bản đồ Gaia.

