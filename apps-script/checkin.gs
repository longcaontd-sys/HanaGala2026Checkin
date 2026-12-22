/**
 * Apps Script backend cho trang check-in (bản dùng ID thiết bị thay cho mật khẩu).
 *
 * CÁCH CẬP NHẬT:
 *   1. Google Sheet → Extensions → Apps Script.
 *   2. Xoá hàm doGet cũ, dán toàn bộ file này vào (giữ nguyên các hàm khác như
 *      encodeID, taoVakXuatMaQRVaoDrive, xuatVeAnhChoMoiNguoi).
 *   3. Deploy → Manage deployments → ✏️ Edit → Version: "New version" → Deploy.
 *      (Không tạo version mới thì URL /exec vẫn chạy code cũ.)
 *
 * Quyền check-in lấy từ tab "Thiết bị BTC":
 *   cột A = ID thiết bị (vd BTC-6KYQ-BD7X), cột C = ô tick "Cho phép".
 *
 * Tab được check-in là CHECKIN_SHEET_NAME bên dưới, không phụ thuộc thứ tự hay việc ẩn tab.
 * Đổi sự kiện hoặc đổi tên tab → sửa tên ở đây rồi deploy version mới.
 *
 * Thông tin sự kiện cho khách (?action=event) lấy từ chính tab đó:
 *   ô E2 = thời gian bắt đầu check-in, ô G2 = địa điểm. Sửa trong Sheet là có hiệu lực ngay.
 *
 * Danh sách khách cho BTC (?action=list&device=...): chỉ đọc, chỉ thiết bị được cấp quyền xem được.
 */

var CHECKIN_SHEET_NAME = 'Checkin GALA';
var DEVICE_SHEET_NAME = 'Thiết bị BTC';

function doGet(e) {
  var id = e.parameter.id;
  var device = e.parameter.device; // ID thiết bị gửi lên từ trang check-in
  var callback = e.parameter.callback;
  var result;

  // 0. Thông tin sự kiện: ai cũng xem được, không check-in
  if (e.parameter.action === "event") {
    result = getEventInfo();
  }
  // 1. Kiểm tra thiết bị có quyền check-in không
  else if (!isDeviceAllowed(device)) {
    result = { status: "unauthorized", message: "Không có quyền check-in", device: device || "" };
  }
  // 2. Danh sách khách + trạng thái: chỉ đọc, xem được cả khi cổng check-in chưa mở
  else if (e.parameter.action === "list") {
    result = getGuestList();
  }
  else if (!id) {
    result = { status: "error", message: "Mã QR không hợp lệ!" };
  }
  else {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CHECKIN_SHEET_NAME);

    // 3. Kiểm tra cổng check-in đã mở chưa (ô F2 "Cho phép Checkin")
    if (!sheet) {
      result = { status: "error", message: "Không tìm thấy tab: " + CHECKIN_SHEET_NAME };
    } else if (sheet.getRange("F2").getValue() == false) {
      result = {
        status: "not_started",
        message: "Cổng check-in chưa mở!"
      };
    } else {
      // 4. Xử lý Check-in
      var data = sheet.getDataRange().getValues();
      var found = false;
      var name = "";
      var table = "";

      for (var i = 1; i < data.length; i++) {
        if (data[i][0].toString().trim() === id.toString().trim()) {
          sheet.getRange(i + 1, 4).setValue(true); // Tích TRUE vào cột D (Checkin)
          name = data[i][1]; // Họ tên ở cột B
          table = data[i][2]; // Bàn ở cột C
          found = true;
          break;
        }
      }

      if (found) {
        result = { status: "success", id: id, name: name, table: table };
      } else {
        result = { status: "not_found", message: "Không tìm thấy mã ID: " + id + " trong hệ thống!" };
      }
    }
  }

  // Trả về dữ liệu dạng JSONP
  if (callback) {
    var jsonpOutput = callback + "(" + JSON.stringify(result) + ");";
    return ContentService.createTextOutput(jsonpOutput)
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  } else {
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// Thời gian + địa điểm sự kiện từ dòng 2 của tab check-in.
function getEventInfo() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CHECKIN_SHEET_NAME);
  if (!sheet) return { status: "error", message: "Không tìm thấy tab: " + CHECKIN_SHEET_NAME };

  var time = sheet.getRange("E2").getValue();
  // Ô ngày giờ → "2027-01-10 13:30" (đúng giờ hiển thị trong Sheet); ô chữ → giữ nguyên
  if (time instanceof Date) time = Utilities.formatDate(time, ss.getSpreadsheetTimeZone(), "yyyy-MM-dd HH:mm");
  return {
    status: "event",
    time: String(time).trim(),
    place: String(sheet.getRange("G2").getValue()).trim()
  };
}

// Danh sách khách của tab check-in. Bỏ qua ID chưa có tên, trừ khi ID đó đã check-in.
function getGuestList() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CHECKIN_SHEET_NAME);
  if (!sheet) return { status: "error", message: "Không tìm thấy tab: " + CHECKIN_SHEET_NAME };

  var guests = [];
  var lastRow = sheet.getLastRow();
  var rows = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 4).getValues(); // cột A..D
  for (var i = 0; i < rows.length; i++) {
    var guestId = String(rows[i][0]).trim();
    var name = String(rows[i][1]).trim();
    var checked = rows[i][3] === true || String(rows[i][3]).toUpperCase() === 'TRUE';
    if (!guestId || (!name && !checked)) continue;
    guests.push({ id: guestId, name: name, table: String(rows[i][2]).trim(), checked: checked });
  }
  return { status: "list", guests: guests };
}

// Trả về true nếu ID thiết bị có trong tab "Thiết bị BTC" và ô "Cho phép" (cột C) được tick.
function isDeviceAllowed(deviceId) {
  if (!deviceId) return false;
  var wanted = String(deviceId).trim().toUpperCase();

  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DEVICE_SHEET_NAME);
  if (!sheet) return false;

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;

  var rows = sheet.getRange(2, 1, lastRow - 1, 3).getValues(); // cột A..C
  for (var i = 0; i < rows.length; i++) {
    var rowId = String(rows[i][0]).trim().toUpperCase();
    var allowed = rows[i][2] === true || String(rows[i][2]).toUpperCase() === 'TRUE';
    if (rowId && rowId === wanted && allowed) return true;
  }
  return false;
}
