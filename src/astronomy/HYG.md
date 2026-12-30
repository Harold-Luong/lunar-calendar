# Dữ liệu sao

Nguồn [HYG Stellar Database v4.1, David Nash / Astronexus](https://github.com/astronexus/HYG-Database/tree/main/hyg). Tệp [gốc](https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv) và dữ liệu phái sinh trong `stars.csv` cùng theo giấy phép [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

Chạy `node scripts/stars.mjs src-tauri/target/hyg.csv` sau khi lưu tệp gốc vào đường dẫn này. Bản trích bỏ Mặt Trời, giữ 2.865 sao có cấp sao biểu kiến ≤ 5,5, đổi xích kinh sang độ, làm tròn và chỉ giữ tên sao sáng hơn cấp 1,6. Các cột lần lượt là xích kinh và xích vĩ J2000 (độ), cấp sao, chỉ số màu B−V (mặc định 0,5 nếu thiếu), hai thành phần chuyển động riêng (mas/năm), tên sao và mã chòm sao HYG (`con`).

## Tên trên bầu trời

- `skyNames.ts` ghép tên Latin của 88 chòm sao với tên Việt, tham khảo [Hội Thiên văn và Vũ trụ học Việt Nam](https://thienvanvietnam.org/?Itemid=150&id=177&option=com_content&view=article). Nhãn đặt gần nhóm sao sáng trong chòm. Hai phần tách rời của Cự Xà dùng chung tên.
- 25 sao sáng có tên gốc kèm tên Việt hoặc Hán Việt truyền thống. Một số có nhiều cách gọi. Tham khảo [Giáo trình Thiên văn, phụ lục 5](https://www.academia.edu/10671772/giao_tring_thien_van) và [bảng đối chiếu tên sao phương Đông](https://en.wikipedia.org/wiki/List_of_Chinese_star_names). Số trong tên như “Sâm Tú 7” chỉ thứ tự sao trong cách gọi truyền thống.

