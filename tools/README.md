# Level Designer

Tool chạy trong trình duyệt: tạo khung, xếp đồ, chơi thử, chọn board cho Scenario Director.

## File nào sửa đâu

| File | Việc gì |
|---|---|
| `src/shell.html` | Giao diện, CSS, 5 bước tạo level |
| `src/engine.js` | Xếp đồ, chơi thử, chấm điểm (cũng chạy trong Web Worker) |
| `src/ui.js` | Nút, form, bảng xếp hạng |
| `src/scenarios/*.json` | **Kịch bản mẫu — bản chuẩn**. Build chép đè sang `assets/Datas/Scenarios` |
| `build.mjs` | Ghép các file trên thành `level-designer.html` |
| `level-designer.html` | File mở bằng trình duyệt — **đừng sửa tay**, hãy sửa `src/` rồi build |

Kịch bản mẫu: `src/scenarios/` là **bản chuẩn**. Mỗi lần build (`build.mjs` hoặc `scripts/rebuild-html.cjs`)
chép đè từng file sang `assets/Datas/Scenarios`, nên game luôn chạy đúng kịch bản tool đã mô phỏng. File chỉ có
ở `assets` thì không bị xoá, build chỉ liệt kê. Chép riêng: `node tools/scripts/sync-scenarios.cjs` (thêm
`--check` để chỉ kiểm). Test `scenario-mirror` hỏng khi hai folder lệch nhau dù chỉ một byte. Sửa kịch bản trong
tool rồi bấm **Xuất kịch bản đang bật**, chép file vào `src/scenarios/`, build lại.

Khung mẫu vẫn lấy từ `assets/Datas/New/level-6x6.json` và `level-7x6.json` — đó là khung
game thật, tool nên bám theo chứ không fork.

## Build

Từ thư mục `GoodJam_PlayableAds`:

```
node tools/build.mjs
```

Thiếu `assets/Datas/New` thì dùng `node tools/scripts/rebuild-html.cjs` (mục "Cho người phát triển").
Mở `tools/level-designer.html` bằng Chrome hoặc Edge.

## 6 bước trên tool

1. **Tạo khung** — chọn file có sẵn, hoặc khai **kích thước lưới** (**cột × hàng**, cùng thứ tự với tên level trong repo: `level-7x6` = 7 cột × 6 hàng) rồi cấu hình
   từng hàng (hoặc từng cột): số cell ≤ cạnh còn lại của lưới, hướng chạy, canh. Canh **Giữa**
   đối xứng quanh tâm màn hình (vd lưới 12 hàng, cột 5 cell đứng yên nằm ở −2..+2 ô nên tầm nhìn
   5 hàng thấy đủ), lane khác chẵn lẻ số cell thì lệch nửa ô với nhau; canh hai đầu bám vạch lưới.
   Sức chứa và cảnh báo hiện **ngay khi gõ**, không phải bấm "Tạo khung" mới biết.
   Tốc độ shelf cố định 1.5 — sim không đọc field này. **Loại shelf** để 3: game nạp prefab theo
   `cellType`, và loại 0/1 dùng prefab không trôi, loại 1/2 bị dời `posX −2` — sim không mô phỏng
   hai điều đó nên tool cảnh báo khi chọn khác 3.
   Cùng thẻ này khai **kho id** `[min, max]` (id 0 = ô trống) và **Số item** — mục "Kho id và số item" bên
   dưới —, tuỳ chọn **khoá dải id theo
   từng hàng/cột** — xem mục dưới, ràng buộc chặt hơn ta tưởng — cùng **Số slot mỗi box order**
   và **Số box order tối đa** (mục "Box order" bên dưới).
2. **Tutorial** — lưới shelf ở vị trí lúc bắt đầu: bấm một shelf để làm shelf tutorial, bấm từng
   ô trong 3 ô lớp ngoài để đổi **id → đặt sẵn → 0** (id = item tutorial, đặt sẵn = item tutorial
   vào sẵn box tutorial lúc bắt đầu, 0 = lỗ), chọn ô **tay chỉ** (ô id), id tutorial (trống = tự
   chọn), kích cỡ box tutorial và số món đặt sẵn từ shelf khác. Ô 0 là **lỗ**: bộ sinh không lấp
   nên sức chứa ở bước 1 trừ đi số lỗ (vd khung 3×5×3 = 135 ô, box 2, mẫu `[id, id, 0]` → 134 món)
   — xem mục "Ô trống và trình sửa board". Ô đặt sẵn có item trong data nên không trừ: mẫu
   `[đặt sẵn, id, 0]` vẫn 134 món, game mở màn với shelf `[_, id, _]` và box tutorial có sẵn 1 món.
   Shelf tutorial ngoài màn hình lúc bắt đầu thì có cảnh báo.
3. **Tầm nhìn** — khai bằng **số cell nhìn thấy cùng lúc**: số cột, số hàng, số shelf.
   Mỗi level một kích thước khác nhau nên pixel canvas không nói lên điều gì; số cell mới là
   thứ quyết định người chơi có gom được bộ hay không. Nút **Đo từ khung đang chọn** điền sẵn
   ba số theo hiện trạng khung. Đổi ba số này là cảnh báo ở bước 1 và kết quả mô phỏng đổi
   theo ngay.

   Level xuất ra ghi tầm nhìn đã dùng khi mô phỏng vào trường `viewport`
   (`halfX`, `halfY`, `scale`, `cols`, `rows`). Game không đọc trường này. Thẻ **Kiểm tra
   level** đọc nó để chạy lại đúng như lúc tạo; file không có trường này thì dùng bước 3,
   tính theo khung đang chọn ở thẻ Tạo level.

   Ba số này không đối xứng nhau, và đây là chỗ dễ hiểu nhầm:

   - **Số cột** (trục đang trôi): cell trượt liên tục nên đây là số **đỉnh** — lúc băng chuyền
     ở giữa hai vạch sẽ thấy ít hơn một cột. Khai bao nhiêu cũng đạt được.
   - **Số hàng** (trục đứng yên): hàng nằm cố định nên số hàng chỉ **nhảy theo bậc**. Khung 6
     hàng đối xứng quanh tâm chỉ đạt được 2, 4 hoặc 6 hàng — **không có cách nào thấy đúng 3
     hàng**. Khai 3 thì tool tự hạ xuống 2 và nói rõ các bậc đạt được.
   - **Số shelf**: khai riêng chứ không lấy hàng × cột, vì khung lệch / so le thì hai số đó
     khác nhau. Tool **đo số thật** trên khung rồi đối chiếu và báo nếu lệch.

   Ngay dưới ba ô là **bản xem trước**: lưới shelf ở đúng toạ độ thật, mũi tên hướng chạy
   từng băng chuyền, khung nhìn vẽ nét đứt, và thanh trượt **pha băng chuyền** để kéo xem
   shelf trôi qua. Màu: tím = đang thấy, xám = ngoài màn (sẽ trôi vào), **đỏ = không bao giờ
   thấy** — món trong shelf đỏ không bấm được nên board chắc chắn kẹt.

   Thanh trượt đo bằng **pha**, không đổi ra giây: mọi shelf chạy cùng một tốc độ (lấy từ
   prefab; field `speed` trong level data là field chết), nên giây chỉ là pha nhân một hằng
   số. Chu vi wrap thì tính **theo từng băng chuyền**, nên khung lệch vẫn có lane quay vòng
   nhanh chậm khác nhau — số dưới thanh trượt hiện rõ khi các lane lệch nhau.
4. **Xếp đồ** — hai cách: **Bám pha băng chuyền** (mặc định, cần lưới đầy một trục) và
   **Rải theo dải hàng** (dự phòng, nhận mọi khung). Tham số của mỗi cách nằm trong panel
   riêng, chỉ hiện khi chọn cách đó — kể cả **seed bắt đầu**, mỗi cách một ô.
   **Số lớp mỗi băng chuyền** bỏ trống = theo số lớp của khung; chỉ khai khi muốn ghi đè
   (ví dụ khung 3 lớp nhưng muốn level 2 lớp). Dòng kiểm tra ngay dưới panel dùng đúng số học
   của generator và mọi gợi ý sửa đều được thử lại trước khi hiện.

   Đo lại trên 600 lượt (5 board × 6 kịch bản × 10 seed, khung 6x6 và 7x6, chế độ nhìn qua
   màn hình):

   | Cách xếp | Đúng kỳ vọng | Chờ TB |
   |---|---|---|
   | Bám pha băng chuyền | **99,0%** (6x6 99,7% · 7x6 98,3%) | 53–106s |
   | Rải theo dải hàng | 88,8% (6x6 90,0% · 7x6 87,7%) | 104–180s |

   **Ba dạng khung, đo thực tế** (3 board × 4 kịch bản × 10 seed mỗi ô):

   | Dạng khung | Bám pha băng chuyền | Rải theo dải |
   |---|---|---|
   | Ngang (moveType 2/3) | **100%** · chờ 51s | 90,0% · chờ 109s |
   | Dọc (moveType 4/5) | **100%** · chờ 9s · phủ 100% | 97,5% · chờ 24s |
   | Đứng yên (moveType 0) | **không nhận** — báo lỗi rõ | 99,2% · chờ 0s |

   "Bám pha băng chuyền" chạy đúng trên cả khung ngang lẫn khung dọc — nó trừu tượng bàn thành
   *băng chuyền* × *vị trí trên băng*, nên khung ngang thì băng chuyền là hàng, khung dọc thì
   là cột. Chữ trong UI đổi theo trục của khung đang chọn.

   **Từ 2026-11-05 Bám pha nhận khung hỗn hợp** (bảng trên đo trước thay đổi này):
   - mỗi băng chuyền trôi một hướng **hoặc đứng yên cả băng** (moveType 0/1); khung toàn đứng yên coi là khung ngang;
   - băng chuyền **dài khác nhau** (vd hàng giữa đứng yên 5 shelf trong lưới 7 cột): mỗi băng chuyền có số slot,
     vị trí và chu vi quay vòng riêng; kích cỡ box và tỉ lệ cặp được kiểm cho từng độ dài;
   - shelf đứng yên phải nằm trong màn (theo tầm nhìn bước 3), không thì báo lỗi kèm vị trí. Nhờ vậy băng chuyền
     đứng yên vẫn dùng chung bộ giải vòng tròn: bộ trải từ slot cuối sang slot đầu vẫn bấm được ngay;
   - vẫn không nhận: trộn shelf trôi ngang với shelf trôi dọc; **khoá dải id** khi các băng chuyền dài khác nhau;
   - khung cũ (lưới đầy, trôi một trục) ra board giống từng byte (`generator-parity`);
   - **chưa có số đo** tỉ lệ đúng kỳ vọng trên khung hỗn hợp — xem mục ma trận nghiệm thu.

   Hai lưu ý về con số: (a) tài liệu cũ ghi `spread` đạt 92,7% — **đo lại chỉ được 88,8%**,
   đừng tin số cũ; (b) 99,0% là ở chế độ mặc định, **bật khoá dải id theo hàng thì đo được
   96,0%** trên khung 9x5x2.

   Cuối bước này là bảng **% ô trống** theo từng lớp (0–60): khoét thêm ô trống sau khi xếp, mọi
   board của lượt sinh đều được áp.
5. **Chơi thử tự động** — máy chơi thử chỉ thấy phần board trên màn hình (chế độ `viewport`),
   như người chơi thật. Cộng thêm **mở màn dễ**: số box đầu được bảo đảm giải ngay, và trần
   độ đầy khay cho X% progress đầu. Lô board không đạt thì bấm **Tạo lô khác (cùng input)**.
6. **Chọn board** — xếp hạng theo thắng/thua, mở màn có vỡ trần không, còn đủ item dễ/khó, có
   bám kịch bản không. Trang chi tiết có **Sửa board** (trình sửa bên dưới); sửa xong thì điểm
   và biểu đồ là của bản cũ cho tới khi bấm **Chạy thử lại**.

## Kho id và số item

- **Kho id** `[min, max]`: các id được phép dùng (phải là id có sprite trong game — tool không kiểm được).
- **Số item**: để trống = tự động; `24` = đúng 24; `20-26` = trong khoảng đó. Kho id là **trần**: tự động dùng
  **số item lớn nhất** mà **mọi cách xếp đang chọn** nhận được (Bám pha: `v3Feasibility`; Rải theo dải:
  `v1CopiesFit`), không vượt cỡ kho. Khai khoảng thì mỗi board bốc một số trong khoảng đó (theo seed board). Rồi bốc
  chừng ấy id không trùng trong kho, cũng theo seed nên tất định. Dòng kiểm tra ở bước 4 ghi số sẽ dùng; dùng ít hơn
  cả kho thì kết quả có ghi chú "N item (bốc từ kho id …)".
- **Kho nhỏ hơn số item khung cần** (chỉ Bám pha, ô Số item trống, không khoá dải / chia item theo lớp): Bám pha đặt
  mỗi item trong một lớp, nên khung lớn hoặc nhiều lớp cần nhiều item (vd 6x6 5 lớp box 3 cần ≥ 45). Tool lấy số item
  nhỏ nhất khung nhận rồi **dùng lại id ở lớp khác** (`pickPoolIdsReuse`): các item chung một id không bao giờ chung
  lớp, nên luật lớp (mỗi lớp tối đa 2 món cùng id, kề nhau) và luật số món vẫn đúng; mọi id trong kho đều được dùng.
  Lớp nào cần nhiều item khác nhau hơn kho thì tool báo lỗi và gợi ý mở rộng kho, giảm lớp, hoặc tăng "Box/item tối đa".
- Tool và vòng dò **không tự đổi** khung, "Số box order tối đa", số free slot: đó là đầu vào thiết kế. "Vì sao
  trượt" chỉ gợi ý.
- Bộ sinh vẫn sinh id 1..N; tool đổi sang id thật một lần (`mapLevelIds`). Khi số item bằng cả kho, kết quả giống
  từng byte cách dời id cũ.
- **Khoá dải id theo hàng/cột** hoặc **Chia item theo lớp** đang bật thì số item luôn bằng cả kho, như trước.

## Khung tự tạo được lưu lại

Khung tự tạo và khung thả vào được lưu trong `localStorage` (`ldtool.frames.v1`), cùng với
khung đang chọn — tải lại trang không mất nữa. Hai khung mẫu nhúng sẵn (`level-6x6`,
`level-7x6`) **không** lưu: chúng đi kèm file build nên luôn theo bản mới nhất trong repo,
và nút **Xoá khung** không đụng được vào chúng.

## Box order — kích cỡ box (`boxSizes`) và số box mở cùng lúc (`maxBoxes`)

Bước 1 có ba ô tick **Số slot mỗi box order**: 1, 2, 3 (mặc định chỉ tick 3, luôn giữ ít nhất
một ô). Box N slot cần đúng N món cùng item. Tick một ô là level đồng nhất, tick nhiều ô là level
trộn. Level xuất ra ghi `"boxSizes"`: `[1]`, `[2]`, `[3]` hoặc trộn, ví dụ `[2, 3]`, `[1, 2, 3]`.
Game và tool đọc theo thứ tự `boxSizes` → `boxSize` (file cũ) → `[3]`, nên level cũ chạy y như trước.

- **Luật data:** số món của mỗi item chia hết cho ít nhất một kích cỡ của level. Có box 1 thì số
  món nào cũng được.
- **Không để phần còn lại lẻ:** đạo diễn chỉ mở box kích cỡ s cho một item khi số món còn lại của
  item đó (sau khi trừ s) vẫn tách được thành các box của level. Ví dụ level `[2, 3]`, item còn 4
  món thì được mở box 2 chứ không mở box 3 (còn 1 món, không tách được).
- **Đạo diễn chọn cả item lẫn kích cỡ** để bám vùng độ đầy của kịch bản; pha có thể giới hạn kích
  cỡ (mục "Kịch bản: giới hạn kích cỡ theo pha").
- **Số box order tối đa** (ô ở bước 1, mặc định 4) ghi thành `"maxBoxes"`: số box mở cùng lúc.
  Game dùng K vị trí box đầu của scene (K lớn hơn số vị trí thì dùng hết và cảnh báo). File không
  ghi thì game dùng mọi vị trí box của scene, còn tool chạy với 4.
- **Số box 2 đầu game** (ô ở bước 1, chỉ hiện khi tick box 2 cùng kích cỡ khác, mặc định 0) ghi
  thành `"warmupBoxes"`: N box đầu game buộc là box 2 để người chơi làm quen trước khi trộn box 2 và
  box 3. Đếm cả box tutorial, nhưng box tutorial vẫn theo kích cỡ đã khai. Đạo diễn vẫn chọn item
  theo kịch bản, chỉ khoá kích cỡ (đè lên `boxSizes` của pha); tắt đạo diễn thì cách random cũ cũng
  ưu tiên box 2. Lúc đó không item nào tách được box 2 thì dùng kích cỡ khác và đếm vào "Dự phòng
  kích cỡ". Kết quả chạy thử có thêm "box 2 đầu game: X/Y" (cộng qua mọi lượt). Với cách Bám pha,
  nên để "Box theo lớp" có lớp ngoài là box 2 (vd `2,3,3`), không thì tool cảnh báo ở bước 1. Thẻ
  Kiểm tra level đọc và sửa được trường này. Level không trộn box 2 thì game bỏ qua trường và cảnh báo.
- **Prefab:** game cần một prefab cho mỗi kích cỡ trong `BoxManager.prefabBoxes`; kích cỡ của
  prefab đọc từ số `BoxSlot` của nó. Level dùng kích cỡ không có prefab thì game bỏ kích cỡ đó và
  cảnh báo.

**Rải theo dải hàng** nhận mọi tập kích cỡ. "Món mỗi item (tối thiểu)" phải chia hết cho ít nhất
một kích cỡ. Bàn còn ô thừa (số ô > số item × số món tối thiểu) thì phần dư được thêm vào các item,
mỗi lần một box có kích cỡ chia hết số món tối thiểu (level trộn chọn theo seed), và mỗi item nhận
tối đa gấp đôi số món tối thiểu. Phần dư không chia hết được thành các box đó thì tool báo lỗi ngay.

**Bám pha băng chuyền** chỉ xếp box 2 và box 3. Chỉ tick box 1 thì tool báo lỗi và gợi ý "Rải theo
dải hàng"; tick thêm box 1 cạnh box 2/3 thì board không đổi (game vẫn được mở box 1).

- Mỗi box nằm gọn trong một lớp của một băng chuyền, nên `3 × số shelf mỗi băng chuyền` phải chia
  hết cho kích cỡ và kích cỡ ≤ số shelf. Mỗi lớp có `3 × shelf / N` box.
- Tick cả 2 và 3 thì hiện ô **Box theo lớp**: kích cỡ box từng lớp, lớp ngoài trước, ví dụ `3,2,2`;
  thiếu số thì các lớp sau lấy số cuối. Mỗi item nằm trong một lớp, nên số món là bội của kích cỡ
  lớp đó. "Dùng chung item giữa các lớp" chỉ chạy khi mọi lớp cùng kích cỡ.
- **Tỉ lệ cặp** theo kích cỡ của từng lớp: lớp box 2 cần số cặp mỗi lớp là số chẵn. Dòng kiểm tra ở
  bước 4 liệt kê các tỉ lệ dùng được. Tool vét cạn trước mọi cách đặt ô cặp nên không bao giờ thử
  mò 60 seed.
- **Box mở màn miễn phí** cần cả box hiện trên màn lúc bắt đầu: box N món chiếm tối thiểu N−1 cột
  liền nhau.
- Box 3 đồng nhất đi đúng thuật toán cũ — board không lệch một byte so với trước khi có tùy chọn này.

## Kịch bản: giới hạn kích cỡ theo pha

Mỗi phase có thể thêm `boxSizes` (tập con của 1, 2, 3), ví dụ
`{ "until": 0.3, "slotBand": [0, 1], "boxSizes": [2] }`: trong pha đó đạo diễn chỉ mở box các kích
cỡ này (giao với kích cỡ của level). Không ghi thì dùng mọi kích cỡ của level. Giới hạn làm hết ứng
viên thì đạo diễn dùng lại mọi kích cỡ cho lần đó (**dự phòng**); tool đếm số lần này.

## Kịch bản: số free slot (`slots`)

`slotBand` và `rescueTriggerAt` là số slot tuyệt đối, viết cho số free slot ở trường `slots` của kịch bản
(thiếu = 5). Scene có số free slot khác (game đọc `SlotManager.freeSlots`) thì director quy đổi mỗi số thành
`round(số × slot thật / slots)`, kẹp trong `[0, slot thật]` — ví dụ 7 slot: `[3, 4]` thành `[4, 6]`, `[5, 5]`
thành `[7, 7]`. Cùng số slot thì không đổi gì. Tool mô phỏng theo ô **Số free slot** ở bước 3 (mặc định 5);
biểu đồ, chỉ tiêu "Trúng band" / "Đủ sóng" và kế hoạch pha dùng band đã quy đổi, mức "sóng" 3/5 slot cũng quy
theo. Thẻ Kịch bản có ô **Viết cho … slot** để đặt trường này.

## Nhắm kịch bản

**Đây là luồng chính để ra data** (bước 5 "Tạo level theo kịch bản", nút **Tạo level**): data chỉ nhắm **đúng một
kịch bản** để đạt hiệu quả tốt nhất, không cố hợp với mọi kịch bản. Kịch bản mặc định là `multi_waves` (kịch bản game
đang dùng). Luồng cũ "sinh một lô rồi chấm với nhiều kịch bản" nằm trong mục **Nâng cao** của bước 5, chỉ để so khung
hoặc tham số; kết quả của nó hiện ở thẻ "Kết quả chấm nhiều kịch bản".

**Cách dùng**

1. Bước 4 chọn "Bám pha băng chuyền" (luồng này không chạy với "Rải theo dải hàng").
2. Chọn kịch bản ở ô "Kịch bản cần nhắm" (mặc định `multi_waves`), bấm **Tạo level**. Dùng chung tham số
   bước 1–4, tầm nhìn, mở màn dễ, ô số board và dãy seed.
3. Tool chạy tối đa 8 vòng: mỗi vòng sinh các board, nắn theo pha, chạy 30 seed × 2 kiểu chơi (Cẩn
   thận, Hấp tấp) và chấm. Dừng khi có board đạt; chưa đạt thì hiện board gần đạt nhất. Bấm Dừng thì
   hiện board tốt nhất tới lúc đó.
4. Đọc bảng chỉ tiêu, biểu đồ độ đầy slot, cường độ cuối từng sóng rồi bấm **Tải level**.

**Chỉ tiêu** (board đạt khi mọi chỉ tiêu áp dụng đều đạt với **cả hai** kiểu chơi)

| Chỉ tiêu | Cách đo | Ngưỡng |
|---|---|---|
| Đúng kết cục | % lượt có kết cục đúng như kịch bản cần (thua nếu tên có `_lose`, ngược lại thắng) | ≥ 95% |
| Đúng kết cục (kịch bản có `winRate`) | tỉ lệ lượt thắng | nằm trong `winRate`, vd 40–60% |
| Trúng band | Độ đầy TB của từng đoạn 10% so với band của pha tại giữa đoạn; đoạn trúng nếu lệch ≤ 0.5. Tỉ lệ = đoạn trúng / đoạn có dữ liệu | ≥ 2/3 |
| Đủ sóng | % lượt có ít nhất bằng số sóng kịch bản đòi (số pha liền nhau có band dưới ≥ 3); kịch bản có `winRate` chỉ tính lượt thắng, vì lượt thua dừng giữa chừng | ≥ 80% |
| Mốc thua | Chỉ kịch bản thua có `loseAt`: lệch giữa tiến độ thua trung bình và `loseAt` | ≤ 5% tiến độ |

**`pushTarget`** (thẻ Kịch bản, ô "Nhắm sóng theo độ đầy thật"; trong JSON là `"pushTarget": "projected"`).
Ở pha sóng, director chọn box sao cho độ đầy *thực tế dự kiến* (`độ đầy − drain + rủi ro`) sát đích,
thay vì cộng thêm rủi ro đang treo của hai box đang mở như cũ — phần treo đó hầu như không thành rác
thật nên director hay tưởng đã gần đỉnh và chọn box dễ, sóng không lên. Lọc an toàn cho kịch bản
không cho thua cũng nới theo: chỉ cộng rủi ro treo *lớn nhất* thay vì hai cái lớn nhất (đào một lớp đã
là ~3 rủi ro, cộng hai cái thì loại hết box khó). Đổi lại, kịch bản **thắng** bật cờ này không còn bảo đảm
tuyệt đối không thua (đo 6x6: thắng 90–100% lượt), và điều đó áp cho mọi level dùng kịch bản, không chỉ
board đã qua vòng dò — kiểm lại từng level. Ai dùng tool từ trước khi có `loseAt`: tool tự bù `loseAt` vào
bản lưu của các kịch bản mẫu. **Từ 2026-11-12 mọi kịch bản mẫu bật `pushTarget`**, kịch bản có `loseAt` bật thêm
`steerLoseAt` (cả `tools/src/scenarios` lẫn `assets/Datas/Scenarios`). Số đo dưới đây là lúc `multi_waves` tạm bỏ
`allowLose` ở các sóng; nay `multi_waves` giữ `allowLose` và có `winRate` (mục "Kịch bản thắng thua ngẫu nhiên"). Đo bằng `target-matrix --stages 0 --frames 6x6 --layers 3,4 --box-sizes "3;2;2,3"` với cả
10 kịch bản (file như trong game, không nắn board, hệ số tăng tốc shelf 5): **42/50 ô đạt** (4 lớp box 2 không áp
dụng với kho 30 id). Ô trượt:
- `multi_waves` trượt cả 5 ô vì thiếu sóng: chỉ 3–73% lượt đủ 3 sóng; 3 lớp box 3 còn trượt band 0.60.
- `two_waves_win` trượt ở 3 lớp: box 3 (band 0.50, sóng 0.50), box 2 và box 2+3 (band 0.60, ngưỡng là 2/3).

Lần đo cùng ngày với hệ số 4 (chỉ box 3 và 2+3) đạt 35/40. Cùng 40 ô đó, hệ số 5 đạt 34/40: `two_waves_win`
3 lớp box 2+3 chuyển sang trượt; `multi_waves` 3 lớp box 3 đủ sóng 3% (trước 27%) nhưng ở các ô khác tăng. Với kịch bản cũ, bảng
chặng 0 bên dưới (box 3, 5 kịch bản) không ô nào đạt. Bản lưu cũ trong trình duyệt được
bù key còn thiếu; key đã có thì giữ. Test parity với engine gốc bỏ các key mới trước khi so (`parityScenarios`).
Mặc định (thiếu hoặc giá trị lạ) vẫn là `"peak"`. Level tải từ tool có thể **mang theo kịch bản** (trường
`scenario`, mục "Kịch bản đi kèm level") nên không cần chép tay kịch bản đã chỉnh sang game nữa.

**`loseAt`** (ô "Mốc thua", 1–99%; trong JSON là số trong (0, 1), ví dụ `0.3`). Tiến độ màn mà kịch
bản thua muốn người chơi thua. Chỉ dùng để chấm chỉ tiêu "Mốc thua"; director chỉ đọc khi bật `steerLoseAt`.
Để trống thì không có chỉ tiêu này.

**`steerLoseAt`** (ô "Chặn thua trước mốc"; trong JSON là `"steerLoseAt": true`, cần có `loseAt`). Trước `loseAt`
director coi như chưa cho thua: vẫn lọc an toàn và xả khi sắp đầy, kể cả trong pha `allowLose`. Từ `loseAt` mới
mở cửa thua. Order không khó hơn: đẩy sóng vẫn theo luật rủi ro `1..pushRiskCap`. Đo bằng
`node tools/scripts/lose-at-probe.cjs [--steer]` (6x6, 3 board × 30 seed × 2 kiểu chơi, độ lệch TB so với `loseAt`):

| Kịch bản | Lớp | Không cờ | `steerLoseAt` | `steerLoseAt` + `pushTarget` |
|---|---|---|---|---|
| `two_waves_lose30` | 3 / 4 / 5 | −0,04 / −0,09 / −0,10 | +0,08 / +0,05 / +0,04 | +0,05 / +0,03 / +0,02 |
| `two_waves_lose50` | 3 / 4 / 5 | −0,04 / −0,08 / −0,10 | +0,08 / +0,05 / +0,04 | +0,04 / +0,02 / +0,02 |

Không cờ thì 64–100% lượt thua sớm hơn mốc quá 5% tiến độ; bật cả hai cờ thì ≤ 2% sớm, muộn quá 5% còn 0–4% với
4–5 lớp, 27–36% với 3 lớp. Nên bật cùng `pushTarget`. Các kịch bản mẫu có `loseAt` đã bật sẵn từ 2026-11-12.

## Kịch bản mặc định `multi_waves`: người chơi cẩn thận thắng (`carefulWin`)

Từ 2026-11-14 `multi_waves` là **3 sóng khó tăng dần**: sóng 1 band `[2, 3]` (trung bình, 0.10–0.25), sóng 2 band `[3, 4]`
(0.35–0.55), sóng 3 band `[3, 4]` dài nhất (0.65–0.88), xen khoảng nghỉ có rescue. Không pha nào `allowLose`: director
không chủ động ép thua, chỉ giữ sóng trong band với bộ lọc an toàn thường.

- `"carefulWin": 0.9` (chỉ tool đọc, game bỏ qua) → kết cục cần đạt `CAREFUL`: kiểu chơi **Cẩn thận** phải thắng ≥ 90%;
  kiểu **Hấp tấp** được thua, tool chỉ ghi tỉ lệ thắng (ô "Chỉ ghi"). Đủ sóng chỉ tính lượt thắng của từng kiểu chơi.
- Vòng dò: Cẩn thận thua quá ngưỡng thì mọi sóng nhẹ đi trước; còn lại chỉnh theo band như kịch bản WIN.
- Đánh đổi đã đo (2026-11-14, board vòng 1): người chơi cẩn thận chỉ bị dồn slot khi mọi box đang mở đều phải đào, và
  director chỉ chọn lại box khi có box hoàn thành. Muốn người cẩn thận cũng thấy sóng (đỉnh 1,3–2,5 / 5 slot) thì phải
  chấp nhận họ đôi khi thua (thắng 59–95%, khung lớn thấp nhất); lọc chặt hơn (cộng risk 2 box trở lên) thì họ thắng
  75–100% nhưng gần như không thấy sóng (đỉnh 0,1–1,5). User chọn cả hai kiểu chơi đều thấy sóng.
- Các bảng đo `multi_waves` ở mục dưới là bản cũ (3 sóng cho thua, `winRate`).
- **Sửa mô hình người chơi Cẩn thận** (2026-11-14): trước đây hết kiên nhẫn là đào ngay shelf đang thấy, kể cả khi một
  shelf ngoài màn hình (sắp trôi vào) đào rẻ hơn. Ở 3x12 / 4x12 việc này làm người cẩn thận thua 13–30% — lỗi ở mô hình
  chơi thử của tool, không phải director. Nay Cẩn thận chờ shelf rẻ hơn trôi vào (tối đa tới `MAX_WAIT`) rồi mới đào.
  Game không đổi. Test parity tắt hành vi này bằng `setCarefulWaitDig(false)` để so với baseline cũ.

- **Đếm sóng theo cửa sổ của kịch bản, lưới 2%** (`planWaveHits`): một cửa sổ sóng tính khi đỉnh slot chạm mức sóng (3/5)
  và trước đó slot đã xả về ≤ 2 ở cửa sổ nghỉ. Cách cũ đếm trên ô 10% nên khoảng nghỉ 0.55–0.65 vắt qua hai ô, ô nào cũng
  dính đuôi/đầu sóng → hai sóng bị đếm thành một (4x12 6 lớp: lưới 2% thấy 100% lượt đủ sóng, đếm cũ chỉ 62%). Pha
  `[2, 3]` đầu kịch bản không phải pha sóng theo mức này nên kịch bản cần 2 sóng.
- **`waveRiskSlack`** (trường kịch bản, game đọc): khi director PUSH, lọc an toàn trừ bớt bấy nhiêu khỏi risk treo của box
  đang mở. Ở khung nhỏ khoảng một nửa lần PUSH trong sóng mọi box khó bị lọc vì risk treo (TB 1,8) trong khi người cẩn
  thận vẫn thắng 100%. Nới đồng loạt thì khung lớn thua (4x12 6 lớp: cẩn thận còn 20–63%), nên vòng dò chỉnh theo từng
  level: Cẩn thận thua quá ngưỡng → giảm slack trước khi hạ sóng; Cẩn thận đạt mà thiếu sóng → tăng slack (tối đa 3).
  Level tải về mang kịch bản đã dò (trường `scenario`).
- **`riskSlack` từng pha** (từ 2026-11-14, thay cho một `waveRiskSlack` chung khi dò): pha có `riskSlack` thì dùng số của
  pha, không có thì `waveRiskSlack`. Vòng dò chỉnh riêng từng sóng: sóng nào < 80% lượt chạm mức sóng thì nới sóng đó;
  Cẩn thận thua trong sóng nào (tới +0,05 sau sóng) thì giảm sóng đó. Thiếu sóng thì tăng cả cường độ vùi trong cùng
  vòng; vừa giảm nới thì giữ cường độ một vòng. Kết quả Tạo level ghi "(nới lọc an toàn N)" cạnh cường độ từng sóng;
  debug label của director ghi `slack N` cạnh band của pha.
- **Thử sóng 1 band `[3, 3]`** (để chấm đủ 3 sóng): khung nhỏ 3 lớp không tạo được sóng ở 10–25% màn — lớp ngoài thấy
  hết, chưa có món vùi để dồn khay; dù nới tối đa và vùi tối đa, sóng 1 chỉ chạm 3 slot ở 20% lượt (3x5 3 lớp box 3).
  Nên sóng 1 giữ `[2, 3]` (sóng vừa, chấm như pha thường); kịch bản chấm 2 sóng `[3, 4]`.
- Đo lại với `riskSlack` từng pha (`target-matrix --free 4`, Bám pha, 96 ô): **96/96**.

**Đo qua luồng Tạo level** (2026-11-14, `target-matrix --stages 3 --ids 30 --scenarios multi_waves --box-sizes "3;2;2,3"`,
4 box order, 3–6 lớp × box 3 / box 2 / trộn 2+3, 12 ô mỗi khung):

| Khung | Trước | + sửa mô hình Cẩn thận | + đếm sóng lưới 2% | + `waveRiskSlack` |
|---|---|---|---|---|
| 3x5 | 3 | 4 | 1 | **12** |
| still3x5 (toàn đứng yên) | 0 | 0 | 1 | **12** |
| ex6x5 / exv5x6 (khung mẫu, bản dọc) | 6 / 4 | 7 / 4 | 6 / 5 | **12 / 12** |
| 6x5 / 6x6 | 6 / 4 | 5 / 3 | 11 / 11 | **12 / 12** |
| 3x12 / 4x12 | 0 / 0 | 2 / 1 | 12 / 12 | **12 / 12** |
| **Tổng** | **23/96** | **26/96** | **59/96** | **96/96** |

- Cột cuối: cả 96 ô người cẩn thận thắng ≥ 90%, ≥ 80% lượt thắng đủ 2 sóng, bám band ≥ 2/3.
- Đo lại với mặc định mới của bước 5 (4 box mở màn miễn phí + ghi box định sẵn, `target-matrix --free 4`): vẫn 96/96.
- Đếm lưới 2% chặt hơn ở khung nhỏ (sóng phải rơi đúng cửa sổ, không tính đỉnh của pha `[2, 3]`) nên 3x5 giảm 4 → 1
  trước khi có `waveRiskSlack`.

## Kịch bản thắng thua ngẫu nhiên (`winRate`)

Kịch bản cho thua ở các sóng (pha `allowLose`) để giả lập kết quả thắng thua ngẫu nhiên ghi thêm `"winRate": [min, max]`
(0..1), ví dụ `multi_waves` có `[0.4, 0.6]`. Tool chấm data đạt khi **tỉ lệ thắng** của máy chơi thử nằm trong khoảng
này, thay cho "đúng kết cục ≥ 95%". Thắng nhiều quá thì vòng dò làm mọi sóng mạnh lên, thua nhiều quá thì nhẹ đi.
"Vì sao trượt" gợi ý theo chiều lệch. Sửa ở thẻ Kịch bản, ô **Tỉ lệ thắng** (vd `40-60`; trống = chấm theo WIN/LOSE).
Game bỏ qua trường này: director chỉ cần `allowLose` để được phép đẩy tới thua.

**Đo `multi_waves` qua luồng Tạo level** (2026-11-12, `target-matrix --stages 3 --scenarios multi_waves`: vòng dò tối đa
8 vòng × 3 board × 30 seed × 2 kiểu chơi, hệ số tăng tốc shelf 5, box 3). Ô đạt = cả hai kiểu chơi thắng 40–60%, trúng
band, đủ sóng:

| Khung | 3 lớp | 4 lớp | 5 lớp | 6 lớp |
|---|---|---|---|---|
| 3x5 | ✗ thắng 67%, đủ sóng 28% | ✓ | ✓ | ✓ |
| 6x5 | ✓ | ✓ | ✓ | ✓ |
| 6x6 | ✓ | ✓ | ✓ | ✓ |
| 3x12 | ✓ | ✓ | ✓ | ✓ |
| 4x12 | ✓ | ✓ | ✓ | ✓ |

19/20 ô đạt. Kho id (`--ids`) phải hợp với khung: đã dùng 60 cho phần lớn ô, 30 cho 6x5 / 6x6 3 lớp và 3x5 5–6 lớp,
45 cho 3x12 3 lớp, 15–20 cho 3x5 3–4 lớp, 90 cho 3x12 / 4x12 6 lớp. Kho không hợp thì ô báo "không áp dụng" (thiếu
hoặc thừa item so với số hộp), không phải trượt. Trên tool, ô "Số item" để trống thì tool dùng số item lớn nhất khung nhận, không vượt kho.
Số đo là máy chơi thử, chưa phải người thật.

**Box 2 và trộn 2+3** (2026-11-13, cùng cách đo, `--ids auto`: mỗi ô tự thử kho id 30 → 45 → 60 → 90 → 20 → 15 → 120 tới
khi khung nhận; kho đã dùng ghi trong nhãn hàng của file kết quả):

| Khung | Box 2, 3–6 lớp | Trộn 2+3, 3–6 lớp |
|---|---|---|
| 6x5 | ✓ 4/4 | ✓ 4/4 |
| 6x6 | ✓ 4/4 | ✓ 4/4 |
| 3x12 | ✓ 4/4 | ✓ 4/4 |
| 4x12 | ✓ 4/4 | ✓ 4/4 |
| 3x5 | không áp dụng | không áp dụng |

32/32 ô áp dụng đạt. 3x5 không áp dụng vì mỗi hàng 3 shelf → mỗi lớp 9 món, không chia hết cho box 2 (giới hạn của
Bám pha; tool báo lỗi và gợi ý khung số cột chẵn hoặc "Rải theo dải hàng"). **Từ 2026-11-13 đã xếp được** (mục dưới).

### Băng chuyền số shelf lẻ, hàng đứng yên ngắn (2026-11-13)

Bám pha giữ mỗi box gọn trong một lớp của một băng chuyền, nên trước đây không nhận box 2 trên băng chuyền số shelf lẻ
(mỗi lớp 3 × lẻ món) và không nhận hàng ngắn hơn box (vd hàng đứng yên 1 shelf). Nay:

- **Gộp hàng đứng yên** (`v3Geometry`): khung có hàng trôi mà các hàng đứng yên dài khác nhau, có hàng lẻ hoặc ngắn hơn
  3 shelf thì gộp mọi shelf đứng yên thành một băng chuyền. Shelf đứng yên luôn trong màn nên box rải qua nhiều hàng
  đứng yên vẫn gom được ngay. Khung toàn đứng yên, và hàng đứng yên đều số shelf chẵn, giữ từng hàng như cũ.
- **Chỉ box 2**: khối (băng chuyền số shelf lẻ, lớp) chừa **1 ô trống**; băng chuyền 1 shelf thành 1 cặp + 1 ô trống.
- **Trộn box 2 + 3**: lớp đặt box 2 mà khung có băng chuyền lẻ thì dùng **box 3** (không mất ô; item 6 món vẫn mở được
  box 2 lúc chơi).
- Khung cũ (băng chuyền đều, số shelf chẵn) ra board giống từng byte (`generator-parity`). Khoá dải id chưa hỗ trợ
  khối phải chừa ô trống.

**Đo `multi_waves`** qua luồng Tạo level (`target-matrix --stages 3 --ids auto`), 3–6 lớp × box 3 / box 2 / trộn 2+3.
Khung: `3x5` trôi; `ex6x5` = khung mẫu (hàng 1 trôi trái 6, hàng 2 và 4 đứng yên 3, hàng 3 đứng yên 1, hàng 5 trôi
phải 6); `exv5x6` = bản dọc; `still3x5` = toàn đứng yên. Số ô đạt trên 12 ô mỗi khung:

| Khung | 4 box order | 3 box order |
|---|---|---|
| 3x5 | 7 | **12** |
| ex6x5 | 8 | **11** |
| exv5x6 | 5 | **7** |
| still3x5 | **6** | 5 |
| Tổng | 26/48 | 35/48 |

Không còn ô "không áp dụng": mọi ô đều sinh được board. Ô trượt gần như đều vì **thắng quá nhiều** (63–80%, trần 60%):
khung nhỏ, ít lớp, hoặc toàn đứng yên (mọi shelf luôn thấy) thì dễ. Giảm "Số box order tối đa" từ 4 xuống 3 sửa
được phần lớn (đúng gợi ý của "Vì sao trượt"); còn trượt nhiều nhất là `still3x5` box 2 và `exv5x6` box 2 ở 3–5 lớp.

**Dùng nhiều id nhất, kho 30 id, dùng lại id khi thiếu** (2026-11-13, `target-matrix --stages 3 --ids 30`, 4 box order
cố định, box 3 / box 2 / trộn 2+3, 3–6 lớp). Mỗi ô dùng số item lớn nhất khung nhận mà không vượt 30; khung cần hơn 30
item thì dùng số nhỏ nhất khung nhận và dùng lại id ở lớp khác:

| Khung | Đạt | Ô dùng lại id | Ô trượt |
|---|---|---|---|
| 6x5, 6x6 | 24/24 | 10 | — |
| 3x12, 4x12 | 18/24 | 24 | 6 ô 5–6 lớp: thắng 23–37% (khó quá) |
| 3x5 | 8/12 | 0 | thắng 63–67% |
| ex6x5, exv5x6 | 16/24 | 14 | thắng 63–73%, chủ yếu 3 lớp |
| still3x5 | 1/12 | 0 | thắng 63–83% |
| **Tổng** | **67/96** | 48 | |

- Trước khi dùng lại id, 50/96 ô "không áp dụng" vì kho 30 id ít hơn số item khung cần. Nay ô nào cũng tạo được level.
- Bám pha đặt mỗi item trong **một lớp** và tối đa 1 box mỗi băng chuyền, nên số item tối thiểu tăng theo số lớp ×
  số băng chuyền (vd 4x12 6 lớp box 2 cần 108 item).
- Khung nhỏ hoặc toàn đứng yên thì **dễ quá**; khung lớn nhiều lớp thì **khó quá**. Vòng dò chỉ chỉnh cường độ sóng,
  không đổi khung, số box order hay free slot (đầu vào thiết kế).
- Trên khung nhỏ, nhiều item hơn lại dễ hơn: ex6x5 3 lớp box 3 đạt với 21 item nhưng thắng 73% với 27 item.
- Ô lớn chạy lâu: 4x12 6 lớp mất 8–13 phút mỗi ô. `--progress` in tiến độ từng board.

### Độ nhạy thông số (2026-11-13, `tools/scripts/sensitivity.cjs`)

Quanh một cấu hình gốc (Box/item 2–6, tỉ lệ cặp đầu tiên xếp được, số item theo luật của tool với kho 30 id, 4 box
order, 5 free slot), đổi **từng thông số một** và ghi tỉ lệ thắng `multi_waves` của máy chơi thử. Board nắn theo cường
độ sóng vòng 1 của vòng dò; 3 board × 60 seed × 2 kiểu chơi (sai số ±7 điểm). Bảng ghi tỉ lệ thắng gốc (TB hai kiểu
chơi) và khoảng chênh (điểm %) khi đổi thông số đó. Box order và free slot là đầu vào thiết kế, đo để tham khảo:

| Cấu hình | Thắng gốc | Số item | Tỉ lệ cặp | Box/item | Box order 2–3 | Free slot 4/6/7 |
|---|---|---|---|---|---|---|
| 3x5 / 3 lớp / box 3 | 70% | -2…+7 | -10…+3 | -2…+4 | -22…-14 | +5…+9 |
| 3x5 / 3 lớp / box 2 | 73% | -4…+4 | -5…-1 | -4…0 | -25…-16 | -2…+13 |
| 3x5 / 5 lớp / box 3 | 63% | -4…+4 | -21…0 | -4…+4 | -26…-13 | +0…+12 |
| 3x5 / 5 lớp / box 2 | 72% | -9…-3 | -6…-1 | -9…0 | -30…-13 | -3…+15 |
| still3x5 / 3 lớp / box 3 | 85% | -15…-3 | -23…+2 | -2…+4 | -1…+2 | +2…+8 |
| still3x5 / 3 lớp / box 2 | 94% | -7…0 | -6…-2 | -3…0 | -1…-1 | -2…+6 |
| still3x5 / 5 lớp / box 3 | 77% | -7…+13 | -22…+1 | -2…+2 | +2…+7 | +2…+9 |
| still3x5 / 5 lớp / box 2 | 91% | -6…+2 | -10…+1 | -1…+2 | -2…+4 | 0…+5 |
| ex6x5 / 3 lớp / box 3 | 76% | -5…-1 | -8…-2 | -1…0 | -14…-13 | -4…+8 |
| ex6x5 / 3 lớp / box 2 | 76% | -2…+2 | -4…+2 | 0…0 | -13…-5 | -1…+19 |
| ex6x5 / 5 lớp / box 3 | 64% | 0…+5 | -3…+3 | 0…0 | -22…-9 | -1…+21 |
| ex6x5 / 5 lớp / box 2 | 67% | -3…-1 | -6…-1 | 0…0 | -20…-4 | +1…+24 |
| 6x6 / 3 lớp / box 3 | 55% | -9…+5 | 0…+7 | -4…+13 | -11…-1 | +6…+27 |
| 6x6 / 3 lớp / box 2 | 63% | -6…+1 | -14…0 | -5…0 | -12…-3 | +1…+21 |
| 6x6 / 5 lớp / box 3 | 40% | -5…0 | -5…0 | -4…0 | -7…+1 | +5…+34 |
| 6x6 / 5 lớp / box 2 | 37% | +1…+10 | -4…0 | -1…+5 | +0…+1 | +9…+35 |
| 3x12 / 3 lớp / box 3 | 44% | -7…+2 | -5…+11 | 0…0 | -20…-4 | -1…+36 |
| 3x12 / 3 lớp / box 2 | 53% | -6…-2 | -6…+4 | 0…0 | -20…-5 | +6…+30 |
| 3x12 / 5 lớp / box 3 | 26% | -1…+6 | 0…+6 | 0…0 | -14…-3 | +6…+38 |
| 3x12 / 5 lớp / box 2 | 39% | -3…+4 | -6…+2 | 0…0 | -16…-7 | +4…+34 |

- **Khung và số lớp quyết định chính**: khung nhỏ / toàn đứng yên thắng 63–94%, 6x6 3 lớp 55–63%, 5 lớp 37–40%,
  3x12 5 lớp 26–39%.
- **Số item, tỉ lệ cặp, Box/item gần như không đổi tỉ lệ thắng**: đa số trong ±7 điểm (sai số). Ngoại lệ: box 3 với tỉ lệ
  cặp 0 (không xếp cặp) giảm 10–23 điểm ở 3x5 / still3x5. Box/item hay không đổi gì vì trần thực tế đã bị cắt theo số
  băng chuyền.
- **Box order 2** giảm 7–30 điểm ở đa số cấu hình; box order 3 giảm ít hơn. Khung toàn đứng yên và 6x6 5 lớp box 2
  gần như không đổi.
- **Free slot 4 lại dễ hơn 5** (+8–38 điểm, lớn nhất ở khung lớn); 6–7 thường cũng dễ hơn hoặc bằng 5. Kịch bản viết cho 5 slot; director quy đổi band theo
  slot thật nên ở 4 slot sóng nhẹ đi. Game gần như luôn dùng 5 free slot nên không xử lý.
- **Khung toàn đứng yên**: hai kiểu chơi cho kết quả y hệt (thấy hết shelf), thắng 77–94%, không thông số board nào kéo
  xuống được.

## Kịch bản đi kèm level (`scenario`)

Nút **Tải level** của luồng Nhắm kịch bản ghi nguyên JSON kịch bản vào trường `scenario` của file level. Trang
chi tiết board (bước 6) có ô **Gắn kịch bản**: chạy một kịch bản thì gắn sẵn, nhiều kịch bản thì mặc định
"Không gắn" để khỏi gắn nhầm. Game đọc theo thứ tự: `scenario` của level → `localScenario` (khi
`useLocalScenario`) → `setExternalScenario` → tắt. Trường sai hoặc `enabled: false` thì game cảnh báo
`[ScenarioDirector]` và dùng kịch bản của scene. `setExternalScenario` vẫn chưa có nơi gọi vì code chưa có
nguồn config ads nào để đọc. Thẻ Kiểm tra level chưa đọc trường này: vẫn chạy các kịch bản đang bật.

## Tốc độ shelf (`shelfSpeed`, `maxSpeedMultiplier`)

Tốc độ băng chuyền do **tool quyết định** và ghi vào level. Bước 3 có hai ô:

- **Tốc độ shelf** (`shelfSpeed`, mặc định 50 = speed của prefab `MovingShelf` hiện tại): tốc độ lúc đầu màn.
- **Hệ số tăng tốc cuối màn** (`maxSpeedMultiplier`, mặc định 5 = `MovingShelf.maxSpeedMultiplier` hiện tại).

Tốc độ lúc chơi = `shelfSpeed × (1 + tiến độ × (maxSpeedMultiplier − 1))`, giống `MovingShelf.getSpeedMultiplier`.
Level đã có hai trường này (thẻ Kiểm tra level) thì sim dùng số của level, không dùng hai ô. Level chưa có thì lúc
tải tool ghi số của hai ô. Game đọc bằng `parseLevelShelfSpeed` (`ScenarioTypes.ts`, tool nhúng cùng hàm):
`LevelLoader.useDataShelfSpeed` (mặc định bật) thì shelf trôi theo level; tắt thì dùng prefab và hệ số mặc định,
và nếu level ghi số khác thì báo lỗi `[Simulation]`. Level không ghi thì game dùng prefab như trước.

Field `speed` của từng cell vẫn là field chết (1.5), không ai đọc.

**Đổi so với trước 2026-11-12:** sim dùng hệ số 4 (`SPEED_MULT = 3`), nay mặc định 5 cho khớp game. Các số đo
trong README ghi trước ngày này là với hệ số 4.

## Thông số mô phỏng (`simulation`)

Có những thứ game lấy từ **scene** chứ không lấy từ level data. Tool không nhìn thấy scene nên phải giả định.
Lúc tải level, tool ghi các giả định đó vào trường `simulation`:

| Key | Tool dùng | Game đọc ở đâu |
|---|---|---|
| `freeSlots` | ô "Số free slot" (bước 3) của lần chạy | số `FreeSlot` trong `SlotManager.freeSlots` |
| `tutorial` | level có trường `tutorial` (thẻ Kiểm tra: có box tutorial) | `TutorialController.enableTut` |

Tool cũng ghi `maxBoxes = 4` khi level chưa có, vì sim dùng 4. Khi vào level, `LevelLoader` gọi
`checkLevelSimulation`. Mỗi chỗ khác nhau là một dòng `cc.error('[Simulation] …')`, ghi tool dùng gì, game là gì
và sửa ở đâu. Hàm này cũng so tốc độ shelf (mục trên) và báo khi level có `scenario` mà director đang tắt.
`BoxManager` báo lỗi khi `maxBoxes` vượt số vị trí box của scene (tool là chuẩn: thêm vị trí trên scene), hoặc khi
level dùng kích cỡ box không có prefab. Level vẫn chơi được; lỗi để biết cảm giác chơi sẽ khác lúc mô phỏng.
Level không có các trường này (level cũ, level làm tay) thì không so phần đó.

**Biên quay vòng** (`LevelLoader.movingShelfBoundsLimit`) do **scene quyết định**, không ghi vào level và không so.
Tool chỉ cần data đúng theo tầm nhìn. Sim vẫn dùng biên riêng (`WRAP_LIMIT` = 1130, dọc −1300 / 1500); scene
`GamePortrait` đang để ngang ±1700.

**Bộ vắt lớp.** Sau khi sinh, tool đổi chỗ vài món giữa lớp trong cửa sổ sóng với lớp ngay dưới để
rủi ro director thấy trở thành rác thật. Lớp thuộc pha êm không bị đụng; số món mỗi item không đổi.
Cường độ từng sóng (0–1) được vòng dò tự chỉnh. **Giới hạn:** lớp cuối không có lớp sâu hơn để vắt,
nên sóng chỉ rơi vào lớp cuối không vắt được — chỉ trông vào `pushTarget`; tool ghi rõ trong ghi chú.

**Đọc cảnh báo**

- Dưới dropdown: "chưa bật Nhắm sóng theo độ đầy thật" — sóng có thể không thành hình, bật ở thẻ
  Kịch bản. Vẫn cho chạy. "Không có pha sóng" — board chỉ được chấm, không nắn.
- Dưới bảng kết quả: "bộ bị bỏ qua" là số phép đổi chỗ không giữ được luật lớp (không vắt được
  chỗ đó); "chỉ rơi vào lớp cuối" là giới hạn nói trên.
- Chỉ tiêu "Mốc thua" hiện "lệch X% tiến độ"; "không có lượt thua" nghĩa là không lượt nào thua.

### Ma trận nghiệm thu (đo bằng `tools/scripts/target-matrix.cjs`)

```
node tools/scripts/target-matrix.cjs [--stages 0,1,2,3] [--out file.json] [--only 6x6:3] [--ids 30]
```

Cần `TS_MODULE` trỏ tới typescript (như chạy test). Script dựng 4 khung (3x5, 6x5, 6x6, 3x12; hàng ≤ 6 thì
khung ngang, ngược lại khung dọc; `spacingX` 6, `spacingY` 4, cellType 3, tầm nhìn `cols ≤ 4, rows ≤ 6,
scale 0.7`) × 4 số lớp (3–6) × 5 kịch bản × 4 chặng. Mỗi ô: 3 board (seed 1–3), mỗi board 30 seed mô phỏng ×
2 kiểu chơi, `easyBoxes: 3`, `maxBoxes: 4`. `ids` = `minIds` của `v3Feasibility` (`ids: 30, minBoxes: 2,
maxBoxes: 6, aab: [0.7, 0.5, 0.4], boxSizes: [3]`). Ô đạt khi **cả hai** kiểu chơi đạt mọi chỉ tiêu; ô trượt
ghi chỉ tiêu trượt kèm giá trị tệ hơn của hai kiểu chơi (`band 0.50` = 50% đoạn trúng band, `waves 0.00` =
0% lượt đủ sóng, `loseAt 0.08` = lệch 8% tiến độ, `outcome 0.93` = 93% đúng kết cục).

- Chặng 0: kịch bản gốc, board `genV3`. Chặng 1: thêm `pushTarget: 'projected'`. Chặng 2: như 1 + `shapeBoardForPhases`
  với `initialIntensities`. Chặng 0–2 lấy board tốt nhất trong 3 theo `compareTargetBoards`.
- Chặng 3: `runTargetSearch` (`boards: 3`, `maxRounds: 8`, `baseSeed: 1`), kịch bản có `pushTarget`.
- Chạy chặng 0–2 mất ~3,5 phút mỗi chặng, chặng 3 ~21 phút (tiến trình riêng song song, 1 CPU mỗi tiến trình).
- `n/a` = ô **không áp dụng**: `v3Feasibility` báo không khả thi (lý do ở cuối mục), không tính là trượt.

**Bảng chính** (đúng tham số trên, `ids: 30`; đo sau commit nới lọc an toàn f1183d08)

**Chặng 0**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 3x5 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x5 / 3 lớp | band 0.40, waves 0.00 | band 0.00 | band 0.29 | band 0.50, waves 0.00 | band 0.50, waves 0.07 |
| 6x5 / 4 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.08 | band 0.40, loseAt 0.08 | band 0.50, waves 0.00 | band 0.50, waves 0.00 |
| 6x5 / 5 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.09 | band 0.40, loseAt 0.09 | band 0.60, waves 0.03 | band 0.60, waves 0.03 |
| 6x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x6 / 3 lớp | band 0.40, waves 0.00 | band 0.00 | band 0.22 | band 0.50, waves 0.00 | band 0.50, waves 0.00 |
| 6x6 / 4 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.08 | band 0.40, loseAt 0.09 | band 0.60, waves 0.07 | band 0.50, waves 0.00 |
| 6x6 / 5 lớp | band 0.30, waves 0.00 | band 0.00, loseAt 0.10 | band 0.40, loseAt 0.10 | band 0.60, waves 0.03 | band 0.60, waves 0.07 |
| 6x6 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| **Đạt** | 0/30 ô áp dụng | | | | |

**Chặng 1**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 3x5 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x5 / 3 lớp | band 0.30, waves 0.47 | band 0.25, loseAt 0.08 | band 0.40, loseAt 0.07 | ✓ | band 0.60, waves 0.70 |
| 6x5 / 4 lớp | band 0.30 | band 0.00, loseAt 0.10 | band 0.20, loseAt 0.09 | ✓ | band 0.60 |
| 6x5 / 5 lớp | band 0.30 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x6 / 3 lớp | band 0.30, waves 0.57 | band 0.00, loseAt 0.08 | band 0.17, loseAt 0.08 | ✓ | band 0.60 |
| 6x6 / 4 lớp | band 0.40 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x6 / 5 lớp | band 0.40 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x6 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| **Đạt** | 6/30 ô áp dụng | | | | |

**Chặng 2**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 3x5 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x5 / 3 lớp | outcome 0.93, band 0.40, waves 0.43 | band 0.00, loseAt 0.08 | band 0.40, loseAt 0.08 | ✓ | band 0.60 |
| 6x5 / 4 lớp | band 0.40 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.09 | ✓ | band 0.60 |
| 6x5 / 5 lớp | outcome 0.87, band 0.40 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x6 / 3 lớp | outcome 0.93, band 0.40, waves 0.67 | band 0.00, loseAt 0.09 | band 0.17, loseAt 0.08 | ✓ | band 0.60 |
| 6x6 / 4 lớp | outcome 0.93, band 0.40, waves 0.77 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.10 | ✓ | band 0.60 |
| 6x6 / 5 lớp | outcome 0.90, band 0.50 | band 0.00, loseAt 0.12 | band 0.40, loseAt 0.12 | ✓ | ✓ |
| 6x6 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| **Đạt** | 7/30 ô áp dụng | | | | |

**Chặng 3**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 3x5 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x5 / 3 lớp | band 0.30, waves 0.67 | band 0.00, loseAt 0.08 | band 0.40, loseAt 0.08 | ✓ | band 0.60 |
| 6x5 / 4 lớp | band 0.40 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.10 | ✓ | band 0.60 |
| 6x5 / 5 lớp | outcome 0.90, band 0.40 | band 0.33, loseAt 0.11 | band 0.40, loseAt 0.11 | ✓ | band 0.60 |
| 6x5 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 6x6 / 3 lớp | band 0.40 | band 0.00, loseAt 0.09 | band 0.40, loseAt 0.09 | ✓ | band 0.60 |
| 6x6 / 4 lớp | band 0.40 | band 0.33, loseAt 0.11 | band 0.40, loseAt 0.11 | ✓ | band 0.60 |
| 6x6 / 5 lớp | band 0.50 | band 0.33, loseAt 0.12 | band 0.40, loseAt 0.11 | ✓ | ✓ |
| 6x6 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 3 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 4 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 5 lớp | n/a | n/a | n/a | n/a | n/a |
| 3x12 / 6 lớp | n/a | n/a | n/a | n/a | n/a |
| **Đạt** | 7/30 ô áp dụng | | | | |

Không áp dụng (chung cho bốn chặng):

- 3x5, mọi số lớp: lớp 3 — tỉ lệ cặp 0.4 × 3 shelf = 1 cặp, mà đúng 1 cặp thì không xếp được trên băng chuyền
  có số shelf chia hết cho 3. Lỗi do mỗi băng chuyền chỉ có 3 shelf, không phải do 3 cột (3x12 vẫn chạy với `--ids 60`).
- 6x5 / 6 lớp: lớp 1 — 5 item × trần 5 hộp = 25 < 30 hộp cần lấp. 6x6 / 6 lớp: 5 item × trần 6 hộp = 30 < 36.
- 3x12, mọi số lớp (3–6): lớp 1 — trần hộp mỗi item chỉ 3 nên số item tối đa 30 không đủ lấp 36 hộp
  (10 × 3, 8 × 3, 6 × 3, 5 × 3 hộp tuỳ số lớp).

Vì vậy ở bảng chính chỉ có 6 hàng (6x5 và 6x6, 3–5 lớp) chạy được, **không có ô 6 lớp nào** để so với 5 lớp.
Để so được, đo bổ sung với trần item 60 (`--ids 60`, cùng mọi thứ khác). Chỉ ô 3 lớp bị n/a vì 60 item × tối thiểu 2 hộp
vượt số hộp của board, 3x5 vẫn n/a như trên, 3x12 / 6 lớp n/a vì trần 3 hộp.

**Bảng bổ sung** (`--ids 60`; bỏ các hàng n/a; chặng 3 chạy lâu nhất, ~1,5 giờ song song)

**Chặng 0**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 6x5 / 4 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.08 | band 0.40, loseAt 0.08 | band 0.50, waves 0.00 | band 0.50, waves 0.00 |
| 6x5 / 5 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.09 | band 0.40, loseAt 0.09 | band 0.60, waves 0.03 | band 0.60, waves 0.03 |
| 6x5 / 6 lớp | band 0.30, waves 0.07 | band 0.00, loseAt 0.10 | band 0.40, loseAt 0.10 | band 0.60, waves 0.17 | band 0.50, waves 0.07 |
| 6x6 / 4 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.08 | band 0.40, loseAt 0.09 | band 0.60, waves 0.07 | band 0.50, waves 0.00 |
| 6x6 / 5 lớp | band 0.30, waves 0.00 | band 0.00, loseAt 0.10 | band 0.40, loseAt 0.10 | band 0.60, waves 0.03 | band 0.60, waves 0.07 |
| 6x6 / 6 lớp | band 0.40, waves 0.07 | band 0.00, loseAt 0.11 | band 0.40, loseAt 0.11 | waves 0.07 | band 0.60, waves 0.10 |
| 3x12 / 4 lớp | band 0.40, waves 0.00 | band 0.00, loseAt 0.10 | band 0.20, loseAt 0.09 | band 0.60, waves 0.10 | band 0.60, waves 0.23 |
| 3x12 / 5 lớp | outcome 0.93, band 0.40, waves 0.00 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.10 | band 0.60, waves 0.37 | band 0.60, waves 0.23 |
| **Đạt** | 0/40 ô áp dụng | | | | |

**Chặng 1**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 6x5 / 4 lớp | band 0.30 | band 0.00, loseAt 0.10 | band 0.20, loseAt 0.09 | ✓ | band 0.60 |
| 6x5 / 5 lớp | band 0.30 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x5 / 6 lớp | outcome 0.93, band 0.50 | band 0.00, loseAt 0.11 | band 0.40, loseAt 0.11 | ✓ | ✓ |
| 6x6 / 4 lớp | band 0.40 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x6 / 5 lớp | band 0.40 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x6 / 6 lớp | band 0.40 | band 0.00, loseAt 0.12 | band 0.25, loseAt 0.12 | ✓ | ✓ |
| 3x12 / 4 lớp | outcome 0.77, band 0.40, waves 0.77 | band 0.33, loseAt 0.12 | band 0.20, loseAt 0.11 | ✓ | outcome 0.90 |
| 3x12 / 5 lớp | outcome 0.77, band 0.40 | band 0.00, loseAt 0.12 | band 0.20, loseAt 0.13 | outcome 0.93 | outcome 0.83, band 0.60 |
| **Đạt** | 9/40 ô áp dụng | | | | |

**Chặng 2**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 6x5 / 4 lớp | band 0.40 | band 0.00, loseAt 0.11 | band 0.20, loseAt 0.09 | ✓ | band 0.60 |
| 6x5 / 5 lớp | outcome 0.87, band 0.40 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | band 0.60 |
| 6x5 / 6 lớp | outcome 0.83, band 0.40 | band 0.00, loseAt 0.12 | band 0.40, loseAt 0.11 | ✓ | ✓ |
| 6x6 / 4 lớp | outcome 0.93, band 0.40, waves 0.77 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.10 | ✓ | band 0.60 |
| 6x6 / 5 lớp | outcome 0.90, band 0.50 | band 0.00, loseAt 0.12 | band 0.40, loseAt 0.12 | ✓ | ✓ |
| 6x6 / 6 lớp | outcome 0.93, band 0.40 | band 0.00, loseAt 0.12 | band 0.25, loseAt 0.12 | ✓ | ✓ |
| 3x12 / 4 lớp | outcome 0.63, band 0.40, waves 0.67 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.11 | ✓ | outcome 0.93 |
| 3x12 / 5 lớp | outcome 0.67, band 0.40 | band 0.00, loseAt 0.12 | band 0.25, loseAt 0.12 | outcome 0.90 | outcome 0.83 |
| **Đạt** | 10/40 ô áp dụng | | | | |

**Chặng 3**

| Khung / lớp | two_waves_win | two_waves_lose30 | two_waves_lose50 | hard_win | near_miss_win |
|---|---|---|---|---|---|
| 6x5 / 4 lớp | band 0.40 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.10 | ✓ | band 0.60 |
| 6x5 / 5 lớp | outcome 0.90, band 0.40 | band 0.33, loseAt 0.11 | band 0.40, loseAt 0.11 | ✓ | band 0.60 |
| 6x5 / 6 lớp | band 0.40 | band 0.33, loseAt 0.12 | band 0.40, loseAt 0.11 | ✓ | ✓ |
| 6x6 / 4 lớp | band 0.40 | band 0.33, loseAt 0.11 | band 0.40, loseAt 0.11 | ✓ | band 0.60 |
| 6x6 / 5 lớp | band 0.50 | band 0.33, loseAt 0.12 | band 0.40, loseAt 0.11 | ✓ | ✓ |
| 6x6 / 6 lớp | outcome 0.93, band 0.50 | band 0.00, loseAt 0.12 | band 0.25, loseAt 0.13 | ✓ | ✓ |
| 3x12 / 4 lớp | outcome 0.77, band 0.40 | band 0.33, loseAt 0.11 | band 0.20, loseAt 0.12 | ✓ | ✓ |
| 3x12 / 5 lớp | outcome 0.80, band 0.50, waves 0.67 | band 0.33, loseAt 0.12 | band 0.40, loseAt 0.15 | outcome 0.93 | outcome 0.87 |
| **Đạt** | 11/40 ô áp dụng | | | | |

**Đọc kết quả** — số ô đạt: bảng chính 0 → 6 → 7 → 7 /30, bảng bổ sung 0 → 9 → 10 → 11 /40 (chặng 0 → 3).

- **Trước khi nới lọc an toàn** (commit d6309465) không ô nào đạt ở chặng nào: lọc cộng 2 rủi ro treo, mà đào một
  lớp đã là ~3 rủi ro, nên box khó bị loại hết, pha sóng chọn box rủi ro 0 ~72% số lần và độ đầy trong sóng chỉ ~1.
  Nay `pushTarget` chỉ cộng rủi ro treo lớn nhất (spec 5.2): chỉ tiêu sóng đạt ở hầu hết ô từ chặng 1.
- **`hard_win`** đạt mọi hàng 6x5/6x6 từ chặng 1; 3x12 / 4 lớp đạt, 3x12 / 5 lớp trượt `outcome 0.90–0.93`.
- **`near_miss_win`** đạt ở 6x6 / 5 lớp (cả hai bảng), các hàng 6 lớp và 3x12 / 4 lớp (chặng 3); còn lại trượt `band 0.60` (sát ngưỡng 0.67).
- **`two_waves_win`** thắng ~97% nhưng trượt `band 0.30–0.50`: band sóng `[3,4]` và `[4,4]` trên 5 slot gần như sát
  ngưỡng thua; độ đầy TB trong sóng chỉ ~2,2 (6x6 / 4 lớp, chặng 3). Muốn đạt phải hạ band sóng của kịch bản
  (vd `[2,3]`) — đó là quyết định thiết kế độ khó, tool không tự đổi.
- **`two_waves_lose30` / `lose50`** luôn thua (kết cục đạt) nhưng mốc thua lệch `0.08–0.15` tiến độ so với `loseAt`
  (ngưỡng 0.05) và `band 0.00–0.40`.
- **Nắn board và vòng dò** (chặng 2–3) chỉ thêm 1–2 ô; phần lớn cải thiện đến từ director. Khung dọc 3x12 còn thua
  oan nhiều (`outcome 0.63–0.93` ở `two_waves_win`).
- **6 lớp so với 5 lớp** (bảng bổ sung, 6x5 và 6x6): 6 lớp đạt bằng hoặc hơn 5 lớp ở chặng 3 (2 ô mỗi hàng so với
  1–2). Đã nới: Bám pha nhận 1–8 lớp (`V3_MAX_LAYERS = 8`); 7–8 lớp chỉ cảnh báo vì chưa đo director và chưa xem
  game hiển thị chồng lớp cao (`Queuelayer` xếp mỗi lớp cao thêm 8px). Rải theo dải vẫn tối đa 3 lớp.

### Đo 2026-11-05: box 2, box 2+3, khung hỗn hợp, `steerLoseAt`

```
node tools/scripts/target-matrix.cjs --frames 6x6,mix6x6 --layers 3,4,5 --box-sizes "3;2;2,3" --stages 1,4 --ids 60
```

Hàng 3 lớp chạy lại với `--ids 30` (60 item × 2 hộp vượt số hộp của board 3 lớp). `mix6x6` = 6x6 ngang, hàng 3–4 đứng
yên 4 shelf, tầm nhìn 6 cột. Box 2 dùng tỉ lệ cặp `0.7,0.4,0.4` (6x6) hoặc `0` (mix6x6) vì box 2 cần số cặp chẵn mỗi
lớp. Chặng 1 = `pushTarget`; chặng 4 = chặng 1 + `steerLoseAt`. Số ô đạt (trên 5 kịch bản mỗi hàng):

| Khung / lớp | box 3 | box 2 | box 2+3 |
|---|---|---|---|
| 6x6 / 3 | 1 | 2 | 2 |
| 6x6 / 4 | 1 | 2 | 1 |
| 6x6 / 5 | 1 | 2 | 2 |
| mix6x6 / 3 | 0 | 2 | 1 |
| mix6x6 / 4 | 1 | 2 | 1 |
| mix6x6 / 5 | 1 | 2 | 2 |

Chặng 1 và chặng 4 đạt cùng số ô. Đọc kết quả:

- **Box 2 và box 2+3 không tệ hơn box 3**: cùng kiểu trượt, box 2 còn đạt thêm `near_miss_win`.
- **`steerLoseAt` sửa được chỉ tiêu mốc thua**: chặng 1 mọi ô kịch bản thua trượt `loseAt 0.07–0.13`; chặng 4 hết trượt
  `loseAt` ở 4–5 lớp, 3 lớp box 3 còn lệch 0,05–0,06 (sát ngưỡng). Số ô đạt không tăng vì `two_waves_lose30` / `lose50`
  vẫn trượt **band** (0,00–0,40) — band `[5, 5]` kéo dài tới hết màn không thể "trúng" sau khi đã thua.
- **`two_waves_win`** vẫn trượt band 0,30–0,50 ở mọi cấu hình, như bảng chính — cần hạ band sóng của kịch bản.
- **Khung hỗn hợp** đạt ngang 6x6 ở 4–5 lớp; **mix6x6 / 3 lớp / box 3 yếu nhất** (sóng chỉ đủ 20–73% lượt).
- Sửa kèm: `v3Feasibility` thiếu điều kiện "mỗi lớp cần ít nhất số hộp của băng chuyền dài nhất" (mỗi item tối đa
  1 hộp mỗi băng chuyền). Băng chuyền đều thì điều kiện cũ đã kéo theo; băng chuyền dài khác nhau thì không, nên khoảng
  `minIds..maxIds` có thể có **lỗ hổng** (vd mix6x6 / 4 lớp / box 2: 38 item bị loại). Ô "Số item" tự bỏ các số đó.

### Kịch bản `multi_waves` (3 sóng khó xen 4 pha dễ, thắng hoặc thua)

Pha: dễ `[0,1]` 0–10% → khó `[3,4]` 10–25% → dễ 25–40% → khó 40–55% → dễ 55–70% → khó 70–85% → dễ `[0,2]` 85–100%.
Pha khó `rescue: off` và `allowLose: true` (director bỏ lọc an toàn, người chơi đi sai là đầy slot); pha dễ giữ an toàn,
pha dễ sau sóng `rescue: auto` để kéo độ đầy xuống nhanh; `pushTarget: projected` (thiếu cờ này sóng không thành hình).
Đo `--scenarios multi_waves --frames 6x6,mix6x6 --layers 4,5 --box-sizes "3;2,3" --stages 1` (3 board × 30 seed × 2 kiểu chơi):

- **Thắng 50–77% lượt** tuỳ cấu hình; lượt thua rải qua cả ba sóng: sóng 1 12%, sóng 2 11%, sóng 3 19%, cuối màn 2%
  (tính trên mọi lượt của 8 cấu hình).
- Độ đầy TB trong pha khó 2,4–3,3 (bản không cho thua chỉ ~2): sóng căng hơn hẳn.
- Kiểu chơi "Cẩn thận" và "Hấp tấp" của máy **không** thắng khác nhau rõ (chênh ±17%, không theo chiều nào) — mô phỏng
  không chứng minh được "chơi khéo thì thắng"; cần người chơi thật thử.
- Band sóng `[3,5]` cho kết quả gần như y hệt `[3,4]` (thắng 47–73%), nên giữ `[3,4]`.
- Tool chấm kết cục theo tên file (không có `_lose` = cần thắng), nên chỉ tiêu "Đúng kết cục" của kịch bản này luôn
  trượt — đọc tỉ lệ thắng thay vì chữ đạt/trượt.
- Bản cho thắng tuyệt đối trước đó (`allowLose` tắt hết): thắng 93–100%, độ đầy pha khó ~2. Bản thử sóng 20% xen pha dễ
  10% kém hơn: pha dễ 10% quá ngắn để độ đầy kịp tụt.

## Biểu đồ độ đầy slot

Biểu đồ trong kết quả chơi thử chia tiến độ màn thành 50 đoạn 2%; rê chuột lên từng đoạn để đọc độ
đầy trung bình và đỉnh, cả hai lấy trung bình qua mọi seed (mặc định 30). Lượt đã thua không tính ở
các đoạn sau đó. Level trộn có thêm dải cột dưới trục: số box 1 / 2 / 3 hiện ra
ở từng đoạn, cộng qua seed gốc và mọi seed. Pha giới hạn kích cỡ mang nhãn như "box 2". Dòng tóm tắt
của mỗi kịch bản ghi số lần **dự phòng kích cỡ**. Điểm chấm và các nhận xét vẫn tính trên 10 đoạn 10%.

## Box tutorial (thẻ Kiểm tra level)

Ô **Box tutorial** ở bước 1 khai giống mảng `tutorialBoxes` của `LevelLoader`: các box cách nhau
dấu `;`, mỗi món ghi `shelf:ô`, các món cách nhau dấu `,` — ví dụ `7:0` hoặc `7:0; 3:1,3:2`.

- Shelf đánh số như `tutShelfIndex` (thứ tự sau `HandleData`: posY tăng dần, cùng hàng thì posX
  giảm dần, shelf đơn dời posX −2); ô là vị trí ở lớp ngoài như `indexTutGoods`. Dòng bên cạnh in
  posX/posY của từng shelf để soát.
- Món đặt sẵn được **lấy ra từ data**, không tạo thêm, nên luật bội số không có ngoại lệ. Máy chơi
  thử bắt đầu với các món đó đã rời shelf (tính là đã nhặt) và box tutorial nằm ở các vị trí đầu.
- Thêm `/N` sau một box để chọn kích cỡ (1, 2 hoặc 3), ví dụ `7:0/2; 3:1,3:2/3`; bỏ trống là tự
  chọn. Kích cỡ phải thuộc level, lớn hơn số món đặt sẵn và để lại số món tách được thành box;
  không hợp thì tự chọn kích cỡ nhỏ nhất dùng được và cảnh báo.
- Mỗi box: các món cùng một item, ít hơn kích cỡ box. Chỉ K box đầu (Số box order tối đa) được
  đặt, các box sau bị bỏ kèm cảnh báo. Box không có món đặt sẵn ghi `/N` (kể cả `/0` = tự
  chọn) và mang id của món tay chỉ, như game — tool chỉ biết món tay chỉ khi file có trường
  `tutorial`; không có thì box đó bị bỏ qua.
- File có trường `tutorial` thì ô này được điền sẵn và đồng bộ hai chiều với trình sửa board của
  thẻ. Nút **Tải file đã sửa** tải level đang kiểm tra kèm mọi chỉnh sửa.

## Box mở màn định sẵn (`openingBoxes`)

```json
"openingBoxes": [ { "id": 11, "size": 3 }, { "id": 25, "size": 2 } ]
```

- Game (`BoxManager.fill`) sinh box theo thứ tự: box tutorial → lần lượt các box này → director (hoặc random cũ).
  Bước "box định sẵn → director" là một hàm thuần `planSpawnStep` (`ScenarioSteering.ts`), `BoxManager` /
  `ScenarioDirector` và sim của tool cùng gọi (từ 2026-11-14; trước đó tool viết lại tay). Box định sẵn vẫn đếm vào
  `warmupBoxes`.
- Lúc tới lượt, box bị **bỏ kèm cảnh báo `[Opening]`** khi item đang có box mở, hoặc cặp (id, kích cỡ) không nằm
  trong ứng viên của `CostRiskEvaluator` (không đủ món, hoặc phần còn lại không tách được thành box) — cùng luật
  với director. Phần tử sai định dạng (id không phải số nguyên ≥ 1, kích cỡ không thuộc level) bị bỏ lúc đọc.
- Thẻ Tạo level: ô **Ghi box mở màn định sẵn** (bước 5, cạnh "Box mở màn miễn phí" — mặc định 4 box, giữ êm tới 10%; mặc định bật) ghi đúng số box
  bằng "Box mở màn miễn phí". Tool chọn trên board cuối (sau tutorial, ô trống, nắn pha): item lộ đủ món ở lớp mặt
  của các shelf nhìn thấy lúc bắt đầu, khác item box tutorial, nhiều món lộ ra trước; kích cỡ lớn nhất dùng được,
  còn trong `warmupBoxes` box đầu thì ưu tiên box 2. Tìm không đủ thì ghi chú dưới board.
- Thẻ Kiểm tra level: ô **Box mở màn định sẵn** (`id/kích cỡ`, cách nhau dấu phẩy) đọc từ file, sửa được, tải
  file kèm theo. Kết quả sim có `openingSpawned` / `openingSkipped`.
- Code game của `BoxManager` không chạy được trong test Node (phụ thuộc `cc`); test phủ các hàm dùng chung
  `parseLevelOpeningBoxes` / `takeOpeningBox` / `planSpawnStep` và sim. Cần chạy thử một level trong editor để chốt
  (mục "Chạy thử trong Cocos").

## Tutorial trong level data (`tutorial`)

Level có thể mang config tutorial, tên trường giống field trên scene của `LevelLoader`:

```json
"tutorial": {
  "tutShelfIndex": 7,
  "indexTutGoods": 1,
  "tutorialBoxes": [ { "goods": [ { "shelfIndex": 3, "goodsIndex": 0 } ], "boxSize": 2 } ]
}
```

- Shelf đánh số theo thứ tự game như `tutShelfIndex` (xem mục trên); `indexTutGoods` là ô lớp
  ngoài (0–2) của món tay chỉ, ô đó phải có món — id tutorial là id của món này.
- `tutorialBoxes` thiếu = không có box tutorial; `boxSize` 0 = tự chọn.
- Mẫu lớp tutorial (`[0, id, 0]`…) không có trường riêng: nó chính là `items` lớp ngoài của shelf.
- Game và tool đọc bằng cùng hàm `parseLevelTutorial` (`ScenarioTypes.ts`); giá trị sai thì bỏ
  cả trường kèm cảnh báo `[Tutorial]`.
- `LevelLoader.tutorialSource`: **LEVEL_DATA** (mặc định từ 2026-11-12, `GamePortrait.scene` cũng đổi theo —
  đọc trường `tutorial`; level thiếu trường thì dùng config scene, không cảnh báo; trường sai thì dùng config scene
  kèm cảnh báo) hoặc **SCENE** (luôn dùng `tutShelfIndex`, `indexTutGoods`, `tutorialBoxes` trên scene). `TutorialController.enableTut` vẫn bật/tắt tutorial.

## Ô trống và trình sửa board

- Id 0 là ô trống. **Không lớp nào được toàn 0**: shelf chỉ kéo lớp sau lên khi người chơi nhặt
  một món ở lớp hiện tại, nên lớp rỗng làm shelf kẹt.
- **Bỏ trọn bộ**: đặt 0 một món item X thì tool bỏ thêm ít món X nhất để số còn lại vẫn đúng luật
  bội số (box 3: tổng 3 món; box 2+3 với 6 món: 2 món), ưu tiên cùng lớp và gần nhất.
- **Lỗ tutorial**: ô tắt của mẫu tutorial (bước 2) là lỗ — bộ sinh không lấp, sức chứa = số ô −
  số lỗ, nên tính chia hết đổi theo (135 ô, box 2, 1 lỗ → 134 món).
  - Chỉ chừa lỗ khi chia được số món của các item (đúng bội box, "Món mỗi item (tối thiểu)") cho
    số ô còn lại; không thì sinh kín như cũ và ô tắt được bỏ trọn bộ (vd khung 6×6 box 3, mẫu
    `[0, id, 0]`: 324 − 2 = 322 không chia hết cho 3). Dòng sức chứa ở bước 1 và board ghi rõ
    trường hợp nào.
  - **Bám pha** chỉ chừa lỗ khi số lỗ chia hết cho box lớp ngoài (box 2 với 2 ô tắt), vì mỗi bộ
    nằm trọn trong một lớp của một băng chuyền; khi đang khoá dải id và dùng chung item giữa các
    lớp thì luôn bỏ trọn bộ.
- **% ô trống** ở bước 4 tính trên tổng ô trống của lớp, kể cả ô trống có sẵn (ô tắt của mẫu
  tutorial); có thể vượt 1–2 ô do làm tròn theo bộ. Không đạt được thì ghi "lớp d: đạt k/t ô".
- **Ô được bảo vệ**: 3 ô lớp ngoài của shelf tutorial và các món đặt sẵn — biến đổi tự động không
  đụng tới; sửa tay vẫn sửa được (viền nét đứt).
- Trình sửa (trang chi tiết board, thẻ Kiểm tra level): bấm shelf để xem các lớp, bấm ô để
  **Đặt 0**, **Đổi chỗ**, **Đặt id…**, **Làm món tay chỉ**, **Thêm vào / Bỏ khỏi box tutorial**;
  **Hoàn tác** từng thao tác, bấm lại ô vừa đặt 0 để trả cả nhóm. Dải lỗi dùng `validateBoard`
  (số món, lớp toàn 0, tutorial); còn lỗi thì khoá tải file và chạy thử.

## Khoá dải id theo hàng/cột — đọc trước khi dùng

Cho phép "hàng 1 chỉ dùng id 1–9, hàng 2 chỉ id 10–18…". Ràng buộc thật chặt hơn trực giác:

- Một khối = (một băng chuyền, một lớp), chứa đúng `số cột` bộ 3-món.
- Slot không chứa cặp thì có **3 món đơn đến từ 3 bộ khác nhau** → 3 item đó phải khác nhau
  → **mỗi khối cần ≥ 3 item**.
- Mỗi item cần ≥ 3 hộp (luật ≥ 9 món/id, `docs/scenario-director/02-data.md`).
- Ghép lại: **`số cột ≥ 3 × hộp tối thiểu`**.

Nên ràng buộc thật nằm ở ô **Box/item tối thiểu**, không phải ở số cột:

| Hộp tối thiểu | Cần ≥ … cột mỗi hàng | Khung chạy được | Đo được |
|---|---|---|---|
| 3 (9 món/item) | 9 cột | 9 cột × 5 hàng × 2 lớp, 30 item, 6 item/hàng | 96,0% |
| **2 (6 món/item)** | **6 cột** | 6 cột × 5 hàng × 2 lớp, 30 item, 6 item/hàng | **97,7%**, 0 id sai dải, phủ 96% |

Tức **khung 6 cột khoá dải id được** nếu hạ hộp tối thiểu xuống 2 — xem mục dưới về việc luật
"≥ 9 món/item" không tái hiện khi đo lại. Tool báo lỗi ngay kèm con số nếu cấu hình không vừa,
không thử 60 seed rồi mới chịu thua.

Số item mỗi hàng phải nằm trong `[số lớp × kMin, số lớp × kMax]` với
`kMax = floor(số cột / hộp tối thiểu)` và `kMin = max(3, ceil(số cột / hộp tối đa))`
(viết cho box 3 món; box N món thì thay "số cột" bằng số box mỗi lớp `3 × số cột / N`; trộn
box theo lớp thì mỗi lớp dùng N của lớp đó, cột Sức chứa hiện "—" và dòng kiểm tra bên dưới báo kết luận).
Bảng trong tool hiện sẵn khoảng này cho từng hàng, tô đỏ hàng khai sai, và nói đúng ô cần
chỉnh. Phủ kín / chồng nhau / ngoài dải được kiểm ngay khi gõ, bằng chính bộ kiểm tra của
generator. Id trong bảng là id thật (theo dải id ở trên), không phải 1..N.

### Dùng chung item giữa các lớp

Tick **"Dùng chung item giữa các lớp trong cùng hàng / cột"** (hiện khi bật khoá dải) để bỏ
ràng buộc "mỗi item nằm gọn trong một lớp". Các lớp của một hàng dùng chung dải item, mỗi item
được rải đều qua các lớp (chỉ chạy khi mọi lớp cùng kích cỡ box). Khi đó:

- `trần = min(hộp tối đa, số lớp × floor(số cột / N))` (N = số món mỗi box)
- số item mỗi hàng thuộc `[max(3, ceil(B / trần)), floor(B / hộp tối thiểu)]`, với
  `B = số lớp × 3 × số cột / N` là tổng số box của hàng

**Ô quyết định lúc này là Box/item tối đa**: 12 shelf × 3 lớp = 36 box, tối đa 4 → vẫn cần ≥ 9
item; tối đa 6 → xuống được 6 item (ví dụ 3 cột × 1–6 / 7–12 / 13–18). Đánh đổi: một item trải
qua nhiều lớp nên người chơi phải đào mới gom đủ item đó.

Lưu ý: **hàng 1 = hàng dưới cùng** (posY nhỏ nhất), cột 1 = cột trái nhất.
Các dải phải **phủ kín và không chồng nhau**. Không dùng chung với "Chia item theo lớp".

## "≥ 9 món mỗi item" — đo lại thì không tái hiện

**Luật cứng duy nhất là BỘI CỦA N và ≥ N món** (một hộp ăn đúng N món — N = số món mỗi box,
mặc định 3; level trộn thì bội của ít nhất một kích cỡ; các số đo dưới đây đều ở box 3 món). Mọi ngưỡng khác chỉ là cảnh báo. Trước đây tool chặn cứng < 9 món, khiến **bàn nhỏ gần như không dùng
được**: 3×4×2 lớp chỉ có 72 món, chia 9 món/item thì tối đa 8 item.

Đo trên chính bàn đó (3 board × 3 kịch bản × 10 seed):

| Cấu hình | Đúng kỳ vọng |
|---|---|
| **24 item × 3 món** | **83%** |
| 12 item × 6 món | 72% |
| 8 item × 9 món | **67%** |

Trên bàn nhỏ, **nhiều item ít món lại TỐT HƠN** — ngược hẳn luật cũ, và luật cũ ép người
dùng vào đúng lựa chọn tệ nhất. Dòng "Sức chứa bản nháp" ở bước 1 nay tính theo **sàn
đang khai** chứ không phải hằng số 9.



`docs/scenario-director/02-data.md` ghi 6 món/id làm thua oan 8/10 seed, và UI từng **chặn cứng**
Box/item tối thiểu < 3 vì luật đó. Đo lại với cách xếp "Bám pha băng chuyền":

| Hộp/item tối thiểu | Đúng kỳ vọng | Kịch bản WIN | Hết lựa chọn |
|---|---|---|---|
| 1 | 99,0% | 199/200 | 0 |
| 2 | 99,3% | 198/200 | 0 |
| 3 | 99,7% | 199/200 | 0 |

(khung 6x6x3, 30 item, 5 board × 6 kịch bản × 10 seed mỗi mức — chênh lệch nằm trong sai số)

Ép **mọi** item xuống đúng 6 món (khung 6 cột × 5 hàng × 2 lớp, 30 item, min = max = 2 hộp):
**98,7%**, kịch bản WIN **199/200**. Đối chứng cùng khung nhưng 9 món/item (20 item): **94,0%** —
*tệ hơn*. Không thấy dấu vết của "thua oan 8/10 seed".

Suy đoán vì sao số cũ khác: board hỏng trong docs 02 là `level-6x7-scarce.json` — **63 item trên
42 shelf**. Thủ phạm nhiều khả năng là **quá nhiều item so với cỡ bàn** (đạo diễn cạn ứng viên về
cuối), chứ không phải 6 món/item. Chưa kiểm chứng giả thuyết này.

Nên: **tool cảnh báo chứ không chặn** khi đặt dưới 3 hộp, và thêm cột **"Item chạm sàn"** trong
bảng xếp hạng (ví dụ `6×6` = 6 item chỉ có 6 món) để bạn nhìn con số thật thay vì bị chặn ô nhập.

## Kiểm tra độc lập

`sim-verify/check-level.ts` kiểm file level mà **không dùng lại một dòng code nào** của
generator — đó là lý do nó đáng tin:

```
npx tsx sim-verify/check-level.ts <level.json> --against <khung.json> --max-id 30 \
    --lane-ids "1-6,7-12,13-18,19-24,25-30" --box-size 2 --whole-boxes
```

`--against none` để bỏ qua so hình học, `--min-id` khi level dùng dải id không bắt đầu từ 1.
Số món mỗi item được kiểm theo `boxSize` ghi trong file (thiếu = 3); `--box-size` để khẳng định
giá trị mong đợi, `--whole-boxes` để kiểm mọi box nằm gọn trong một lớp của một băng chuyền
(tính chất của cách Bám pha). `gen-level.ts` và `gen-level-v3.ts` nhận `--box-size N`;
`gen-level-v3.ts` dùng cùng bộ giải với tool nên cùng tham số + seed ra cùng board.

Các script `sim-verify/*` chỉ hiểu `boxSize` (một kích cỡ, không đọc `boxSizes` hay `maxBoxes`), và
không có trên nhánh này. Level trộn kiểm bằng thẻ **Kiểm tra level** của tool.

## Khi code game đổi

Vào thẻ **Code game**, thả 4 file `.ts` (CostRiskEvaluator, ScenarioSteering, ScenarioTypes, SeededRandom). Hoặc chạy `node tools/scripts/embed-modules.cjs` để nhúng lại 4 module vào `src/engine.js` rồi build lại.

## Cho người phát triển

Từ thư mục `GoodJam_PlayableAds`:

- `node --test "tools/test/*.test.cjs"` — toàn bộ test. Cần biến `TS_MODULE` trỏ tới `typescript@5.5.4` (hoặc có sẵn package `typescript`).
- Test `es5-safe` chặn spread / `for...of` trên thứ không phải mảng trong `assets/`: Cocos build hạ code game xuống ES5 loose nên `[...set]` thành `[set]` mà không báo lỗi. Dùng `Array.from(...)` hoặc `.forEach` cho `Set` / `Map` / iterator.
- `node tools/scripts/embed-modules.cjs` — sau khi sửa 4 module thuần của game: transpile file `.ts` và nhúng lại vào `src/engine.js`. Thêm `--check` để chỉ kiểm.
- `node tools/scripts/rebuild-html.cjs` — sau khi sửa `tools/src`: ghép lại `level-designer.html`, khung mẫu lấy từ chính file html hiện có. Thêm `--check` để chỉ kiểm.

## Tạo level với cách Rải theo dải hàng

Từ 2026-11-14 nút **Tạo level** (bước 5) chạy được với cả cách **Rải theo dải hàng**, không chỉ Bám pha. Chọn
"So sánh cả hai" thì nút khoá và bảng kiểm báo phải chọn một cách.

- Vòng dò (`runTargetSearch`) nhận `msg.gen` ('v3' | 'spread'); cách Rải dùng `paramsV1` của bước 4.
- Nắn board theo pha (`shapeBoardForPhases`) cần lane: khung Bám pha không nhận (trộn trục, …) thì mỗi hàng `posY` là
  một lane.
- `target-matrix --gen spread` đo cách Rải (chỉ chặng 3): số món mỗi item 9 (có box 3) hoặc 6, số item lớn nhất lấp
  được bàn trong kho.
- Đo 2026-11-14 (`--gen spread --layers 3,4 --box-sizes "3;2;2,3" --free 4`, 8 khung): **40/40 ô áp dụng đạt**. 8 ô n/a
  do cách ma trận chọn số món: box 2 trên bàn có số ô lẻ (3x5, still3x5, ex6x5, exv5x6 ở 3 lớp), hoặc 30 id × 12–18 món
  không lấp đủ bàn lớn (6x6/3x12 4 lớp box 2, 4x12) — trong tool thì tăng "Món mỗi item" ở bước 4. Cách Rải vẫn giữ trần
  3 lớp như đo cũ; 4 lớp ở đây chỉ để đối chiếu.

## Chế độ cơ bản và đường cong độ khó

- **Chế độ cơ bản** (ô tick trên thanh thẻ, nhớ trong trình duyệt): chỉ hiện khung, box order, kho id (đến), cách xếp,
  số lớp mỗi băng chuyền, seed, kịch bản. Bước 2, 3, 6, tham số phụ của cách xếp, ô trống, mở màn dễ, số board, dãy
  seed và mục Nâng cao bị ẩn và giữ giá trị đang đặt.
- **Khoá trước khi bấm**: bảng kiểm trên nút Tạo level còn lỗi thì nút khoá ngay, kèm nút "Đi tới" ô cần sửa.
- **Đường cong độ khó** (thẻ Kịch bản → "+ Tạo từ đường cong"): khai `mức/đến%`, vd `0/10, 2/25, 0/35, 4/55, 0/65,
  4/88, 1/100` (ra đúng các band của `multi_waves`). Mức 0 êm `[0,1]` tự cứu · 1 thả lỏng `[0,2]` tự cứu · 2 nhẹ
  `[2,3]` · 3 sóng vừa `[3,3]` · 4 sóng mạnh `[3,4]` · 5 cho thua `[4,5]`. Mức liền nhau trùng thì gộp. Không có mức
  5 thì kịch bản có `carefulWin: 0.9`. Hàm `scenarioFromCurve` trong engine.

## Chạy thử trong Cocos (checklist)

Tool không mở được Cocos editor; các bước dưới đây để người chạy thử tự kiểm level tool xuất ra.

**Chuẩn bị**
1. Tool: bước 5 bấm **Tạo level**, đợi "Đạt", bấm **Tải level**. File có các trường `scenario` (kèm `waveRiskSlack` nếu
   tool đã nới), `simulation`, `shelfSpeed`, `maxSpeedMultiplier`, `openingBoxes`, `tutorial` (nếu bật ở bước 2).
2. Chép file vào thư mục level của game, kéo vào `LevelLoader.jsonLevelData` trong `GamePortrait.scene`.
3. Trên scene kiểm: `ScenarioDirector.enableScenarioDirector` bật, có `debugLabel`; `LevelLoader.tutorialSource` =
   `LEVEL_DATA`; `LevelLoader.useDataShelfSpeed` bật; số vị trí box order của `BoxManager` ≥ `maxBoxes` của level.

**Khi chạy (Console)**
- [ ] Không có lỗi `[Simulation]`. Có thì scene khác lúc tool mô phỏng (free slot, tốc độ shelf, tutorial, director):
  level vẫn chơi được nhưng cảm giác sẽ khác số đo.
- [ ] Không có cảnh báo `[Tutorial]` hay `[ScenarioDirector] Trường scenario của level không hợp lệ`.
- [ ] Không có cảnh báo box mở màn bị bỏ qua.

**Khi chơi (debug label của director)**
- [ ] Dòng đầu `Scenario: multi_waves` (kèm `Slack: N` nếu level có `waveRiskSlack`).
- [ ] Tutorial: tay chỉ đúng một món; chạm lần đầu thì tay tắt.
- [ ] Mở màn: khoảng 4 box đầu gom được ngay ở lớp ngoài, không phải đào; `Occupancy` ở 0–1.
- [ ] Băng chuyền chạy tốc độ 50 lúc đầu và nhanh dần tới cuối màn (gấp 5).
- [ ] Chơi cẩn thận (chỉ nhặt món box đang cần, chờ băng chuyền): thấy 2 lần khay lên 3–4 ô (`Phase` có band `[3,4]`)
  xen khoảng khay xả về 0–1, và thắng.
- [ ] Chơi ẩu (bấm bừa): có thể thua trong sóng; không thua ở đầu màn.
- [ ] Ghi lại seed/level và đoạn log nếu thấy khác các ý trên.

## Chi tiết kỹ thuật các ô của tool

Tooltip trong tool chỉ còn 3 ý (là gì · ảnh hưởng tới cảm giác chơi · nên đặt bao nhiêu). Chi tiết kỹ thuật và số đo
cũ của từng ô giữ nguyên văn dưới đây (2026-11-14).

- **Dấu code game**: Phần mô phỏng của tool chạy bằng đúng đoạn code ra quyết định của game (CostRiskEvaluator, ScenarioSteering, ScenarioTypes, SeededRandom). Khi code game thay đổi, cập nhật ở thẻ Code game.
- **Xoá khung**: Xoá khung tự tạo / khung đã thả khỏi danh sách và khỏi bộ nhớ trình duyệt. Hai khung mẫu nhúng sẵn không xoá được.
- **Ô thả khung**: Thả file level .json thật (có đủ cells, posX/posY, moveType, speed) vào đây để dùng làm khung mới.
- **Kích thước lưới — cột × hàng**: Kích thước lưới = số cột × số hàng, cùng thứ tự với tên level trong repo (level-7x6 = 7 cột × 6 hàng). Đây là khung bao bắt buộc: trục đang khai quyết định mỗi dòng bảng bên dưới là một hàng hay một cột, và số cell của mỗi dòng không được vượt cạnh còn lại (khai theo hàng thì tối đa = số cột, khai theo cột thì tối đa = số hàng).
- **Số lớp**: Số lớp món của mỗi shelf trong khung mới (1–8). Cách Rải theo dải hàng chỉ chạy tối đa 3 lớp (từ 4 lớp phá hỏng kịch bản thắng); khung 4–8 lớp chỉ dùng với Bám pha băng chuyền. Director đã đo tới 6 lớp; 7–8 lớp tool chỉ cảnh báo. Cách Bám pha lấy đúng số này, trừ khi bạn khai riêng "Số lớp mỗi băng chuyền" ở bước 4.
- **Loại shelf**: cellType ghi vào level, quyết định prefab game nạp (GamePortrait.scene). Mọi level thật đều dùng 3, kể cả shelf đứng yên. Loại 0 và 1 dùng prefab không có MovingShelf nên shelf KHÔNG trôi trong game dù khai hướng chạy; loại 1 và 2 bị game dời posX −2 lúc nạp. Mô phỏng không đọc cellType, nên chỉ loại 3 cho kết quả khớp game.
- **Kho id từ**: Kho id: id nhỏ nhất được dùng. id 0 luôn là ô trống nên không nhận 0. Generator sinh id 1..N rồi tool bốc N id trong kho (theo seed board) và đổi sang một lần lúc xuất — cấu trúc board không đổi.
- **Số item**: Số item (số id khác nhau) của mỗi board. Để trống = tự động: dùng nhiều item nhất mà cách xếp nhận được, không vượt cỡ kho (kho id là trần; dòng kiểm tra ở bước 4 ghi số sẽ dùng). Khai một số (vd 24) hoặc khoảng (vd 20-26) để giới hạn. Khi bật Khoá dải id theo hàng/cột hoặc Chia item theo lớp thì số item luôn bằng cả kho như trước.
- **Khoá dải id theo hàng/cột**: Tắt thì mọi hàng/cột dùng chung toàn bộ dải id. Bật thì từng hàng (hoặc cột) chỉ được dùng đúng một dải con — ví dụ hàng 1 chỉ id 1–9, hàng 2 chỉ id 10–18. Các dải phải phủ kín và không chồng nhau. Chỉ chạy với cách Bám pha băng chuyền.
- **Dùng chung item giữa các lớp**: Tắt thì mỗi item chỉ nằm ở đúng một lớp của hàng/cột — mỗi lớp cần >= 3 item riêng, nên hàng/cột 3 lớp cần >= 9 item. Bật thì các lớp của cùng hàng/cột dùng chung dải item, mỗi item được rải đều qua các lớp — dải nhỏ hơn (vd 6 item/cột) vẫn chạy được, nhưng người chơi phải đào xuống lớp dưới mới gom đủ một item. Số item tối thiểu lúc này do "Box/item tối đa" quyết định: với box 3 món, 12 shelf × 3 lớp = 36 box, trần 6 box/item → cần >= 6 item; trần 4 → cần >= 9 item. Cột Sức chứa ở bảng dưới tính sẵn theo số món mỗi box đang đặt.
- **Số slot mỗi box order**: Số món cùng item mà một box order cần. Tick một ô là level đồng nhất, tick nhiều ô là level trộn: lúc chơi, director chọn kích cỡ của từng box để bám kịch bản. Số món của mỗi item phải chia hết cho ít nhất một kích cỡ đã tick (có box 1 thì mọi số đều được). Ghi vào level thành boxSizes. Cách Bám pha băng chuyền chỉ xếp box 2 và box 3. Box càng to càng khó: khay chỉ có 5 ô.
- **Số box 2 đầu game**: Số box đầu game buộc là box 2 để người chơi làm quen trước khi trộn box 2 và box 3. Tính cả box tutorial (box tutorial vẫn theo kích cỡ đã khai). Item không tách được box 2 lúc đó thì director dùng kích cỡ khác và đếm vào Dự phòng kích cỡ. Ghi vào level thành warmupBoxes; 0 = không có. Chỉ hiện khi tick box 2 cùng kích cỡ khác.
- **Id tutorial**: Item của các món tutorial. Để trống thì tool tự chọn item vừa đủ món và ít phải đổi chỗ nhất. Id tính theo dải id ở bước 1.
- **Kích cỡ box tutorial**: Kích cỡ box tutorial. Tự chọn: game lấy kích cỡ nhỏ nhất hợp lệ (lớn hơn số món đặt sẵn, phần còn lại vẫn tách được thành box).
- **Số hàng nhìn thấy**: Số hàng nhìn thấy cùng lúc. Với khung ngang thì hàng đứng yên nên số hàng chỉ nhảy theo bậc — khung 6 hàng đối xứng quanh tâm chỉ đạt được 2, 4 hoặc 6 hàng. Khai số không đạt được thì tool tự hạ xuống bậc gần nhất và báo lại.
- **Số shelf nhìn thấy**: Số shelf (ô) nhìn thấy cùng lúc. Khai riêng chứ không lấy cột × hàng, vì khung lệch / so le thì hai số đó không bằng nhau. Tool ĐO số thật trên khung rồi đối chiếu với số bạn khai và báo nếu lệch.
- **Số free slot**: Số free slot của scene (game đọc từ SlotManager). Kịch bản ghi band cho số slot ở trường slots (mặc định 5); khác số này thì band và rescueTriggerAt được quy đổi theo tỉ lệ, giống director trong game.
- **Tốc độ shelf**: Tốc độ shelf trôi lúc đầu màn (đơn vị như speed của prefab MovingShelf; mặc định 50 = game hiện tại). Tool ghi vào level (shelfSpeed) và game chạy đúng số này khi LevelLoader.useDataShelfSpeed bật. Nhanh hơn: món cần tìm quay tới sớm hơn, người chơi chờ ít hơn. Level đã có shelfSpeed (thẻ Kiểm tra level) thì dùng số của level.
- **Hệ số tăng tốc cuối màn**: Shelf nhanh dần theo tiến độ màn: tốc độ = Tốc độ shelf × (1 + tiến độ × (hệ số − 1)). 1 = không tăng tốc; 5 (mặc định, = game hiện tại) = cuối màn nhanh gấp 5 lần đầu màn. Tool ghi vào level (maxSpeedMultiplier). Level đã có trường này thì dùng số của level.
- **Đo từ khung đang chọn**: Đo số hàng / cột / shelf thật sự nhìn thấy trên khung đang chọn rồi điền vào ba ô bên trái. Dùng khi bạn muốn bắt đầu từ hiện trạng của khung thay vì tự gõ.
- **Pha băng chuyền**: Vị trí của băng chuyền trong một vòng lặp. Kéo để xem shelf trôi qua khung nhìn — chỗ nào trống, hàng nào biến mất, shelf nào không bao giờ hiện. Không quy ra giây vì mọi shelf chạy cùng một tốc độ, giây chỉ là pha nhân một hằng số.
- **Bám pha băng chuyền**: Xếp trọn mỗi box (đủ số món của một box order, cùng item) vào các cột cạnh nhau trên cùng một hàng, cùng một lớp — bộ nào trôi vào màn hình là gom được ngay, không phải đào. Các bộ của một item được rải quanh vòng băng chuyền để pha nào cũng có bộ trên màn. ĐO LẠI trên 600 lượt (5 board × 6 kịch bản × 10 seed, 2 khung mẫu 6x6 và 7x6, chế độ nhìn qua màn hình): đúng kỳ vọng 99,0% (6x6: 99,7% · 7x6: 98,3%), chờ trung bình 53–106s. Con số này đo ở chế độ MẶC ĐỊNH; bật khoá dải id theo hàng thì đo được 96,0% trên khung 9x5x2 — vẫn tốt nhưng không phải 99%. Yêu cầu khung lưới đầy, mọi shelf trôi cùng một trục.
- **Rải theo dải hàng**: Rải cặp cùng item theo từng lớp và theo dải hàng, số món mỗi item được lệch nhẹ nên chọn số item nào cũng được. Không mô hình hoá pha băng chuyền nên người chơi phải chờ khoảng gấp đôi. ĐO LẠI trên 600 lượt cùng điều kiện với cách trên: đúng kỳ vọng 88,8% (6x6: 90,0% · 7x6: 87,7%), chờ trung bình 104–180s — thấp hơn con số 92,7% ghi trong tài liệu cũ, nên đừng tin số cũ. Đây là cách dự phòng cho khung mà cách trên không nhận: khung trộn hai trục, khung có shelf đứng yên ngoài màn hình, hoặc kích cỡ box không hợp với số shelf của một hàng/cột.
- **Món mỗi item (tối thiểu)**: Mỗi item có ít nhất bấy nhiêu món. BẮT BUỘC là bội của ít nhất một kích cỡ đã tick ở "Số slot mỗi box order" (bước 1) — một box ăn đúng chừng đó món — và ít nhất một box. docs 02 khuyên >= 3 box (9 món với box 3), nhưng đo lại thì không tái hiện được — dưới mức đó chỉ cảnh báo chứ không chặn. Bàn nhỏ (ví dụ 3×4×2 lớp) cần đặt thấp mới dùng được nhiều item. Phần dư được chia thêm cho một số item (mỗi lần thêm một box), nhưng mỗi item nhận tối đa GẤP ĐÔI số này — ít item quá thì không lấp kín bàn.
- **Số lớp mỗi băng chuyền**: Số lớp món của từng băng chuyền trong level xuất ra. BỎ TRỐNG = lấy đúng số lớp của khung đang chọn (bước 1). Khai thì ghi đè: một số cho mọi băng chuyền (vd 2), hoặc liệt kê từng cái (vd 3,3,2,2,3,3) — khung ngang tính từ hàng dưới cùng lên, khung dọc tính từ cột trái sang; ít số hơn số băng chuyền thì số cuối dùng cho phần còn lại. Tối đa 8 (đã đo tới 6, 7–8 chỉ cảnh báo). Từ 4 lớp: mở màn dễ nóng hơn với người chơi hấp tấp, không nên bật "Dùng chung item giữa các lớp", và nên chạy Kiểm tra level trước khi chốt.
- **Tỉ lệ cặp theo lớp**: Tỉ lệ shelf có cặp món cùng item, tính riêng từng lớp, lớp ngoài cùng viết trước, mỗi số trong 0..1 — cùng ý nghĩa với ô cùng tên của cách Rải theo dải hàng. Ít số hơn số lớp thì số cuối dùng cho các lớp còn lại.
- **Độ lệch item**: Độ chênh lệch số box giữa các item, số >= 0: 0 là chia đều tuyệt đối, 0.6 là chênh vừa phải (mặc định), 1.2 là chênh mạnh — vài item xuất hiện rất nhiều, nhiều item chỉ xuất hiện ít. Luôn nằm trong khoảng Box/item tối thiểu–tối đa.
- **Box/item tối thiểu**: Mỗi item có ít nhất bao nhiêu box (1 box = số món theo "Số slot mỗi box order" ở bước 1). docs 02 khuyên >= 3 box, nhưng ĐO LẠI (box 3 món) trên 300 lượt mỗi mức thì 1 / 2 / 3 box cho 99,0% / 99,3% / 99,7% — trong sai số, và "hết lựa chọn" bằng 0 ở cả ba. Khi khoá dải id (không dùng chung item), mỗi băng chuyền cần >= (số món mỗi box) × giá trị này shelf — với box 3 món, hạ xuống 2 mở ra khoá dải id trên băng chuyền 6 shelf. Dưới 3 thì tool cảnh báo chứ không chặn — xem cột "Item chạm sàn" ở bảng xếp hạng.
- **Box/item tối đa**: Mỗi item có nhiều nhất bao nhiêu box. Không khoá dải id: trần thực tế = min(số này, số băng chuyền có lớp đó), vì mỗi item chỉ được 1 box trên mỗi băng chuyền — khung dọc ít cột nên trần thấp và cần nhiều item hơn. Khoá dải id: mỗi item nằm gọn trong một hàng/cột nên số này mới là trần; bật dùng chung item giữa các lớp thì đây thường là ô quyết định mỗi hàng/cột cần ít nhất bao nhiêu item (vd box 3 món: 12 shelf × 3 lớp = 36 box, trần 6 → cần >= 6 item).
- **Chia item theo lớp**: Tuỳ chọn: tự quy định mỗi lớp có bao nhiêu item — đúng một số cho mỗi lớp, lớp ngoài trước, cách nhau bằng dấu phẩy (vd 3 lớp: 12,10,8), tổng phải bằng số item của dải id ở bước 1. Bỏ trống thì tool tự chia theo tỉ lệ số box của từng lớp. Không dùng cùng khoá dải id.
- **Seed bắt đầu**: Seed đầu tiên của cách này. Cùng tham số + cùng seed = cùng board; số board ở bước 5 lấy các seed liên tiếp từ đây. Kết quả chỉ trùng với công cụ dòng lệnh (sim-verify) khi chạy bằng Chrome hoặc Edge.
- **Box mở màn miễn phí**: Số box đầu tiên được bảo đảm giải được ngay: cách Bám pha băng chuyền ép đủ một box (số món mỗi box ở bước 1) của mỗi item mở màn nằm ở LỚP MẶT, cạnh nhau, và trọn trong màn hình lúc bắt đầu — box càng to càng cần nhiều cột nhìn thấy. Người chơi chỉ bấm, không phải đào. Cách Rải theo dải hàng KHÔNG ép được — với cách đó số này chỉ dùng để chấm. Cũng là N trong cột "N box" của bảng xếp hạng (đặt 0 thì N = 1). ĐO ĐƯỢC (5 board × 10 seed, khung 6x6): lợi ích chỉ hiện khi tầm nhìn HẸP — 2 cột nhìn thấy thì số bấm cho box đầu giảm 3,6 xuống 3,3; 3 cột giảm 3,4 xuống 3,3; còn ở 4 cột (mặc định) thì bằng nhau, vì cách xếp vốn đã đặt bộ mở màn đủ tốt. Đặt 0 để tắt.
- **Ghi box mở màn định sẵn**: Ghi openingBoxes vào level: các box mở màn định sẵn (bằng số Box mở màn miễn phí), sinh ngay sau box tutorial và trước khi giao cho director. Tool chọn trên board cuối (sau tutorial và ô trống): item lộ đủ món ở lớp mặt của các shelf nhìn thấy lúc bắt đầu. Box không còn dùng được lúc chạy (item đang có box, hết món) thì game bỏ qua và cảnh báo. Sửa được ở thẻ Kiểm tra level.
- **Kịch bản cần nhắm**: Data chỉ nhắm đúng một kịch bản để đạt hiệu quả tốt nhất. Mặc định multi_waves (kịch bản game đang dùng: 3 sóng khó, có thể thua giữa chừng, cần thắng 40–60% lượt). Tải level thì kịch bản được ghi kèm vào level. Sửa kịch bản ở thẻ Kịch bản.
- **Số board**: Mỗi vòng tạo bao nhiêu board để chọn board bám kịch bản nhất (seed tăng dần từ seed bắt đầu ở bước 4). Nhiều board thì dễ trúng hơn nhưng chạy lâu hơn. Mục Nâng cao cũng dùng số này.
- **Dãy seed chạy thử**: Danh sách seed cho bộ điều tiết của game (dùng khi nhiều item hoà điểm). Mặc định là 30 seed; 10 seed đầu trùng với bộ kiểm thử gốc để so sánh được với kết quả cũ. Bản ad thật chỉ chạy một seed cố định — chạy nhiều seed là để đo độ ổn định và làm mượt biểu đồ.
- **Tạo level**: Sinh board, nắn theo pha của kịch bản, chơi thử cả Cẩn thận lẫn Hấp tấp, lặp tối đa 8 vòng tới khi đạt mọi chỉ tiêu. Mỗi vòng tạo đúng "Số board" board với dãy seed bên cạnh. Có thể mất vài phút. Chỉ chạy với cách Bám pha băng chuyền ở bước 4.
- **Tạo bản khác (cùng input)**: Tạo thêm một bản level nữa với đúng các input đang đặt: tool chỉ dời seed board sang dải chưa dùng nên ra cách xếp khác, vẫn nhắm cùng kịch bản và cùng chỉ tiêu. Các bản đã tạo giữ lại trong danh sách để so và tải từng bản. Bấm Tạo level thì danh sách bắt đầu lại.
- **Kiểu người chơi**: Cẩn thận: chỉ nhặt món khớp với box đang cần, chịu khó chờ băng chuyền, chỉ đào lớp dưới khi hết cách — sát với người chơi thật. Hấp tấp: hết kiên nhẫn là đào bừa, tự làm đầy slot — dễ thua oan, chỉ dùng để thử sức chịu đựng của board.
- **Kịch bản đem chạy thử**: Những kịch bản sẽ đem chạy thử. Chấm tím = màn phải thắng, chấm cam = màn phải thua. Muốn sửa nội dung hay đổi kết cục thì vào thẻ Kịch bản.
- **Tạo board & chấm điểm**: Tạo toàn bộ board theo cấu hình rồi chơi thử và chấm điểm trong nền. Có thể mất 1–3 phút tuỳ số board, kịch bản và seed.
- **Tạo lô khác (cùng input)**: Giữ nguyên toàn bộ input ở bước 1–4, chỉ đổi seed sang lô tiếp theo rồi tạo và chấm lại. Dùng khi board vừa ra không đạt: bấm để lấy một lô board khác mà không phải sửa gì.
- **Thử nhanh 1 board**: Chạy 1 board × 1 kịch bản × 1 seed để lấy ngay con số thời gian chờ THẬT — vài giây thay vì vài phút. Dùng trước khi chạy đủ: khung nào bắt người chơi chờ quá lâu thì lộ ra ngay, khỏi phải đợi hết lượt chấm điểm mới biết.
- **Box tutorial**: Giống mảng tutorialBoxes của LevelLoader: món đặt sẵn trong box được lấy ra từ shelf (không tạo thêm), nên data vẫn phải đủ bội số. Mỗi box cách nhau dấu chấm phẩy, mỗi món ghi shelf:ô, các món cách nhau dấu phẩy. Shelf đánh số như tutShelfIndex (posY tăng dần, cùng hàng thì posX giảm dần, shelf đơn dời posX −2); ô là vị trí ở lớp ngoài như indexTutGoods. Thêm /N sau một box để chọn kích cỡ: /N = kích cỡ box (1, 2 hoặc 3), bỏ trống hoặc /0 là tự chọn; box không có món đặt sẵn ghi /N (vd /0) và mang id của món tay chỉ. Ví dụ 7:0/2; 3:1,3:2. Để trống nếu level không có tutorial. File có trường tutorial thì ô này được điền sẵn và đồng bộ với trình sửa bên dưới.
- **Box mở màn định sẵn**: Trường openingBoxes của file: các box mở màn định sẵn, sinh lần lượt ngay sau box tutorial và trước khi giao cho director. Mỗi box ghi id/kích cỡ, cách nhau dấu phẩy, vd 11/3, 25/2. Để trống = không có. Box không còn dùng được lúc chạy (item đang có box, không đủ món, phần còn lại không tách được thành box) thì bị bỏ.
- **Ô thả kịch bản**: Thả file kịch bản .json vào đây. Nếu trùng tên với kịch bản đang có thì nội dung mới sẽ thay thế nội dung cũ.
- **Xuất kịch bản đang bật**: Tải các kịch bản đang bật thành file .json rời. Chép vào tools/src/scenarios/ rồi chạy lại node tools/build.mjs để chúng thành kịch bản mẫu của tool.
- **Ô thả code game**: Thả một hoặc nhiều file: CostRiskEvaluator.ts, ScenarioSteering.ts, ScenarioTypes.ts (trong assets/Scripts/Core/) và SeededRandom.ts (trong assets/Scripts/Modules/). Lần đầu cần mạng để tải trình dịch TypeScript; bản thay thế được lưu trong trình duyệt cho các lần sau.
- **Bám pha (tooltip đổi theo khung)**: Đo lại trên 600 lượt (khung ngang 6x6 và 7x6): đúng kỳ vọng 99,0%. Khung dọc: 100% trên 120 lượt (6 cột × 10 hàng). Khung có băng chuyền đứng yên hoặc dài khác nhau: nhận từ 2026-11-05. Khoá dải id không chạy với băng chuyền dài khác nhau.
- **Sức chứa (bảng chia dải id)**: Khoảng số item BẮT BUỘC của dòng với số lớp, Box/item tối thiểu/tối đa, số món mỗi box và tùy chọn dùng chung item đang đặt.
- **Item chạm sàn (bảng xếp hạng)**: Docs 02 khuyên >= 3 box mỗi item (9 món với box 3); đo lại thì 2 box không làm giảm tỷ lệ đúng kỳ vọng.
- **Nhắm sóng theo độ đầy thật (thẻ Kịch bản)**: lọc an toàn chỉ cộng rủi ro treo lớn nhất. Kịch bản thắng bật cờ này không còn bảo đảm tuyệt đối không thua (đo 6x6: thắng 90–100%).
- **Chặn thua trước mốc (thẻ Kịch bản)**: Không làm order khó hơn. Đo 6x6, 4–5 lớp, bật cùng Nhắm sóng theo độ đầy thật: thua lệch +0,02–0,05 tiến độ so với mốc (trước đó sớm 0,07–0,11).
- **Tỉ lệ thắng (thẻ Kịch bản)**: Tool chấm data đạt khi tỉ lệ thắng của máy chơi thử nằm trong khoảng (thay cho WIN/LOSE ≥ 95%); game bỏ qua trường winRate.
