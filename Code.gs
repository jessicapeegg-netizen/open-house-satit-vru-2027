// ============================================================================
// Open House Satit VRU 2026 - Backend (Google Apps Script)
// ============================================================================

const SHEET_ACTIVITIES = "กิจกรรม";
const SHEET_ADMINS = "ผู้ดูแลระบบ";
const SHEET_CERTS = "เกียรติบัตร";
const SHEET_CERT_CONFIG = "ตั้งค่าเกียรติบัตร";
const SHEET_EMAIL_LOG = "ประวัติส่งอีเมล";
const SHEET_CHECKINS = "เช็กอินหน้างาน";
const SHEET_SCORES = "ผลคะแนนการแข่งขัน";
const SHEET_LOCATIONS = "สถานที่แข่งขัน";
const DRIVE_FOLDER_NAME = "OpenHouse_VRU_2027_Templates";
const DRIVE_RULES_FOLDER_NAME = "OpenHouse_VRU_2027_Rules";
const SCHOOL_LOGO_URL = "https://i.postimg.cc/MKRPs4vN/LINE-NOTE-250825-1-Photoroom.png";
const EMAIL_SENDER_NAME = "Open House Satit VRU 2026";
const EMAIL_BANNER_LOGO_URL = "https://jessicapeegg-netizen.github.io/open-house-satit-vru-2027/glowup-logo.png";

// Security / validation helpers
const PASSWORD_HASH_PREFIX = "sha256$";
const PUBLIC_RESULT_LIMIT = 100;

function passwordDigest_(value) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value || ""),
    Utilities.Charset.UTF_8
  );
  return digest.map(b => (b + 256).toString(16).slice(-2)).join("");
}

function hashPassword_(password, salt) {
  const passwordSalt = salt || Utilities.getUuid().replace(/-/g, "");
  return PASSWORD_HASH_PREFIX + passwordSalt + "$" + passwordDigest_(passwordSalt + ":" + String(password || ""));
}

function verifyPassword_(password, storedPassword) {
  const stored = String(storedPassword || "");
  if (stored.indexOf(PASSWORD_HASH_PREFIX) === 0) {
    const parts = stored.split("$");
    if (parts.length === 3) {
      return passwordDigest_(parts[1] + ":" + String(password || "")) === parts[2];
    }
    // Compatibility with the earlier unsalted sha256$hash format.
    if (parts.length === 2) return passwordDigest_(password) === parts[1];
    return false;
  }
  // Backward compatibility: allow one login with an old plain-text password,
  // then loginAdmin() will transparently migrate it to a hash.
  return String(password || "") === stored;
}

function requireSession_(token) {
  const user = verifyAdminToken(token);
  if (!user) throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  return user;
}

function isSystemAdmin_(user) {
  const role = String((user && user.role) || "").toLowerCase();
  return role.includes("admin") || role.includes("ผู้ดูแลระบบ") || role.includes("ผู้บริหาร");
}

function requireSystemAdmin_(token) {
  const user = requireSession_(token);
  if (!isSystemAdmin_(user)) throw new Error("บัญชีนี้ไม่มีสิทธิ์จัดการการตั้งค่าระบบ");
  return user;
}

function escapeHtml_(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isValidEmail_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

function isOpenStatus_(status) {
  const text = String(status || "").trim();
  if (!text) return false;
  const lower = text.toLowerCase();
  if (text.includes("ไม่เปิด") || text.includes("ยังไม่เปิด") || text.includes("งดรับ")) return false;
  if (/^ปิด/.test(text) || lower === "closed" || lower === "close") return false;
  return text.includes("เปิด") || lower.includes("open");
}

// --- 1. ฟังก์ชันพื้นฐานสำหรับสร้างหน้าเว็บ (Multi-page Routing) ---
function doGet(e) {
  const page = (e && e.parameter && e.parameter.page) ? e.parameter.page : 'index';
  let templateName = 'index';
  let title = "Open House Satit VRU 2026";

  if (page === 'admin') {
    templateName = 'admin';
    title = "ระบบจัดการ & Dashboard - Open House Satit VRU 2026";
  } else if (page === 'cert') {
    templateName = 'cert';
    title = "ดาวน์โหลดเกียรติบัตรออนไลน์ - Open House Satit VRU 2026";
  } else if (page === 'locations') {
    templateName = 'locations';
    title = "แผนผังและสถานที่แข่งขัน - Open House Satit VRU 2026";
  } else if (page === 'results') {
    templateName = 'results';
    title = "ประกาศผลการแข่งขัน - Open House Satit VRU 2026";
  }

  return HtmlService.createHtmlOutputFromFile(templateName)
      .setTitle(title)
      .setFaviconUrl(SCHOOL_LOGO_URL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

const REMOTE_API_ALLOWLIST_ = {
  getWebAppUrl: getWebAppUrl,
  getPortalBootstrap: getPortalBootstrap,
  getActivities: getActivities,
  recordVisit: recordVisit,
  searchAllActivities: searchAllActivities,
  getActivityRegistrations: getActivityRegistrations,
  getActivityRegistrationCounts: getActivityRegistrationCounts,
  submitRegistration: submitRegistration,
  searchPublicCertificates: searchPublicCertificates,
  getCertificateTemplateBase64: getCertificateTemplateBase64,
  getPublicLocations: getPublicLocations,
  getPublicActivityResults: getPublicActivityResults,
  exportPublicResultsPDF: exportPublicResultsPDF,
  loginAdmin: loginAdmin,
  verifyAdminToken: verifyAdminToken,
  logoutAdmin: logoutAdmin,
  verifyDashboardGateCode: verifyDashboardGateCode,
  exchangeGateTicket: exchangeGateTicket,
  getAdminUsers: getAdminUsers,
  saveAdminUser: saveAdminUser,
  deleteAdminUser: deleteAdminUser,
  changeOwnPassword: changeOwnPassword,
  getDashboardData: getDashboardData,
  getRegistrationSystemConfig: getRegistrationSystemConfig,
  saveRegistrationSystemConfig: saveRegistrationSystemConfig,
  setAllActivitiesStatus: setAllActivitiesStatus,
  getPortalPosters: getPortalPosters,
  savePortalPosters: savePortalPosters,
  uploadPortalPosterImage: uploadPortalPosterImage,
  getEmailSettings: getEmailSettings,
  saveEmailSettings: saveEmailSettings,
  sendTestEmailPreview: sendTestEmailPreview,
  installFormSubmitTrigger: installFormSubmitTrigger,
  resendConfirmationEmail: resendConfirmationEmail,
  sendBulkConfirmationEmails: sendBulkConfirmationEmails,
  saveCertificateLayout: saveCertificateLayout,
  uploadCertificateTemplate: uploadCertificateTemplate,
  uploadCertificateLogo: uploadCertificateLogo,
  removeCertificateLogo: removeCertificateLogo,
  uploadActivityRuleFile: uploadActivityRuleFile,
  syncCertificatesFromResponses: syncCertificatesFromResponses,
  getAdminCertificates: getAdminCertificates,
  updateCertificateAward: updateCertificateAward,
  createTestRegistration: createTestRegistration,
  clearRegistrationData: clearRegistrationData,
  exportRegistrationsPDF: exportRegistrationsPDF,
  getAdminActivitiesList: getAdminActivitiesList,
  setActivityStatus: setActivityStatus,
  toggleActivityStatus: toggleActivityStatus,
  saveAdminActivity: saveAdminActivity,
  deleteAdminActivity: deleteAdminActivity,
  updateRegistrationRow: updateRegistrationRow,
  deleteRegistrationRow: deleteRegistrationRow,
  getOperationsData: getOperationsData,
  saveTeamScore: saveTeamScore,
  syncScoresToCertificates: syncScoresToCertificates,
  exportEventDayFormsPDF: exportEventDayFormsPDF,
  getAdminLocationsList: getAdminLocationsList,
  saveAdminLocation: saveAdminLocation,
  deleteAdminLocation: deleteAdminLocation,
  runFullSystemDiagnostics: runFullSystemDiagnostics,
  seedDemoDataAllSystems: seedDemoDataAllSystems,
  cleanupDemoDataAllSystems: cleanupDemoDataAllSystems
};

function doPost(e) {
  let payload = {};
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    payload = JSON.parse(raw);
  } catch (parseErr) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Invalid JSON payload" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  const fnName = String(payload.fn || "").trim();
  const targetFn = REMOTE_API_ALLOWLIST_[fnName];
  if (typeof targetFn !== "function") {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Unsupported API function: " + fnName }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  try {
    const args = Array.isArray(payload.args) ? payload.args : [];
    const data = targetFn.apply(null, args);
    return ContentService.createTextOutput(JSON.stringify({ ok: true, data: data }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: (err && err.message) ? err.message : String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function getWebAppUrl() {
  return ScriptApp.getService().getUrl();
}

// รันฟังก์ชันนี้ 1 ครั้งในหน้า Apps Script Editor (ปุ่ม Run) เพื่อขออนุมัติสิทธิ์ครบทุกส่วน
// (Google Sheets, MailApp ส่งอีเมล, Google Drive เก็บแม่แบบ และ Trigger)
function authorizeAppPermissions() {
  const ssName = SpreadsheetApp.getActiveSpreadsheet().getName();
  const mailQuota = MailApp.getRemainingDailyQuota();
  const templateFolder = getOrCreateTemplateFolder();
  const rulesFolder = getOrCreateRulesFolder_();
  const triggerCount = ScriptApp.getProjectTriggers().length;
  const summary = {
    spreadsheet: ssName,
    remainingEmailQuota: mailQuota,
    driveTemplateFolder: templateFolder.getName(),
    driveRulesFolder: rulesFolder.getName(),
    triggers: triggerCount
  };
  Logger.log("Permissions authorized: " + JSON.stringify(summary));
  return summary;
}

function findStatusHeader_(headers) {
  let idx = headers.indexOf("สถานะ");
  if (idx !== -1) return idx;
  idx = headers.findIndex(h => h.includes("สถานะ"));
  if (idx !== -1) return idx;
  return headers.findIndex(h => h.toLowerCase() === "status" || h.toLowerCase().includes("status"));
}

// --- 2. ดึงข้อมูลกิจกรรมจาก Sheet "กิจกรรม" (รองรับ bypassCache เพื่อดึงข้อมูลล่าสุดจาก Google Sheet ทันที) ---
function getActivities(bypassCache) {
  const cache = CacheService.getScriptCache();
  if (!bypassCache) {
    const cached = cache.get("ACTIVITIES_CACHE");
    if (cached) {
      try { return JSON.parse(cached); } catch (e) {}
    }
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet) return [];

  const data = sheet.getDataRange().getDisplayValues();
  if (!data || data.length < 2) return [];

  const headers = data[0].map(h => String(h || "").trim());
  const statusIdx = findStatusHeader_(headers);
  const activities = [];

  for (let i = 1; i < data.length; i++) {
    let row = {};
    headers.forEach((header, index) => {
      if (header) row[header] = data[i][index];
    });
    if (statusIdx !== -1 && !row["สถานะ"]) {
      row["สถานะ"] = data[i][statusIdx];
    }
    if (row["ชื่อกิจกรรม"] && String(row["ชื่อกิจกรรม"]).trim() !== "") {
      activities.push(row);
    }
  }

  try { cache.put("ACTIVITIES_CACHE", JSON.stringify(activities), 15); } catch (e) {}
  return activities;
}

function getPortalBootstrap() {
  const activities = getActivities(true);
  return {
    activities: activities,
    counts: getActivityRegistrationCounts(true, activities),
    visits: recordVisit(),
    posters: getPortalPosters(),
    regSystem: getRegistrationSystemConfig(),
    webAppUrl: getWebAppUrl()
  };
}

function clearActivitiesCache() {
  const cache = CacheService.getScriptCache();
  cache.remove("ACTIVITIES_CACHE");
  cache.remove("REG_COUNTS_CACHE");
}

// --- 3. บันทึกยอดวิว (Concurrency Safe) ---
function recordVisit() {
  var lock = LockService.getScriptLock();
  var props = PropertiesService.getScriptProperties();
  if (lock.tryLock(3000)) {
    try {
      var userProps = props.getProperties();
      var total = Number(userProps['TOTAL_VISITS'] || 0);
      var today = Number(userProps['TODAY_VISITS'] || 0);
      var lastDate = userProps['LAST_VISIT_DATE'] || "";
      var currentDate = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd");

      if (lastDate !== currentDate) { today = 0; lastDate = currentDate; }
      total++; today++;
      props.setProperties({ 'TOTAL_VISITS': total.toString(), 'TODAY_VISITS': today.toString(), 'LAST_VISIT_DATE': lastDate });
      return { total: total, today: today };
    } catch (e) {
      return { total: Number(props.getProperty('TOTAL_VISITS') || 0), today: Number(props.getProperty('TODAY_VISITS') || 0) };
    } finally {
      lock.releaseLock();
    }
  } else {
    return { total: Number(props.getProperty('TOTAL_VISITS') || 0), today: Number(props.getProperty('TODAY_VISITS') || 0) };
  }
}

// --- 4. ค้นหาสถานะการสมัครทั้งหมด (Global Search - หาเจอทั้งทีม) ---
function searchAllActivities(keyword) {
  if (!keyword || keyword.trim() === "") return [];
  keyword = keyword.toLowerCase().trim();

  const activities = getActivities(true);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const emailLogMap = getEmailLogMap();
  const foundResults = [];

  const uniqueSheets = [...new Set(activities.map(a => a["ชื่อ Sheet ตอบกลับ"] ? a["ชื่อ Sheet ตอบกลับ"].trim() : "").filter(s => s))];

  uniqueSheets.forEach(sheetName => {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;

    let data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length < 2) return;

    let headers = data[0];
    let parsed = parseResponseHeaders(headers);
    if (parsed.nameIndices.length === 0) return;

    for (let i = 1; i < data.length; i++) {
      let school = parsed.schoolIdx !== -1 ? (data[i][parsed.schoolIdx] || "").trim() : "";
      let team = parsed.teamIdx !== -1 ? (data[i][parsed.teamIdx] || "").trim() : "";

      let schoolMatch = school.toLowerCase().includes(keyword);
      let teamMatch = team.toLowerCase().includes(keyword);

      let personMatch = false;
      let matchedName = "";

      parsed.nameIndices.forEach(colIndex => {
        let rawName = (data[i][colIndex] || "").trim();
        if (!rawName) return;

        let prefix = (colIndex - 1 >= 0 && (headers[colIndex - 1] || "").includes("คำนำหน้า")) ? (data[i][colIndex - 1] || "").trim() : "";
        let fullName = prefix ? (prefix + rawName) : rawName;
        let fullNameWithSpace = prefix ? (prefix + " " + rawName) : rawName;

        if (rawName.toLowerCase().includes(keyword) ||
            fullName.toLowerCase().includes(keyword) ||
            fullNameWithSpace.toLowerCase().includes(keyword)) {
          personMatch = true;
          matchedName = fullNameWithSpace;
        }
      });

      const refNo = sheetName.substring(0, 3).toUpperCase() + "-" + String(i + 1).padStart(4, "0");
      const refMatch = refNo.toLowerCase().includes(keyword);

      if (personMatch || schoolMatch || teamMatch || refMatch) {
        let activityName = "กิจกรรมทั่วไป";
        if (parsed.actIdx !== -1 && data[i][parsed.actIdx] && data[i][parsed.actIdx].trim() !== "") {
          activityName = data[i][parsed.actIdx].trim();
        } else {
          let linkedAct = activities.find(a => (a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);
          if (linkedAct && linkedAct["ชื่อกิจกรรม"]) activityName = linkedAct["ชื่อกิจกรรม"].trim();
        }

        let level = parsed.levelIdx !== -1 ? (data[i][parsed.levelIdx] || "").trim() : "";
        let timestamp = String(data[i][0] || "").trim();
        let allStudents = [];
        parsed.nameIndices.forEach(colIdx => {
          let raw = (data[i][colIdx] || "").trim();
          if (raw) {
            let prefix = (colIdx - 1 >= 0 && (headers[colIdx - 1] || "").includes("คำนำหน้า")) ? (data[i][colIdx - 1] || "").trim() : "";
            allStudents.push(prefix ? (prefix + " " + raw) : raw);
          }
        });
        let allAdvisors = [];
        parsed.advisorIndices.forEach(colIdx => {
          let raw = (data[i][colIdx] || "").trim();
          if (raw) allAdvisors.push(raw);
        });
        let memberCount = allStudents.length;

        let leaderPrefix = (parsed.nameIndices.length > 0 && parsed.nameIndices[0] - 1 >= 0 && (headers[parsed.nameIndices[0] - 1] || "").includes("คำนำหน้า")) ? (data[i][parsed.nameIndices[0] - 1] || "").trim() : "";
        let leaderRawName = parsed.nameIndices.length > 0 ? (data[i][parsed.nameIndices[0]] || "").trim() : "";
        let leaderFullName = leaderPrefix ? (leaderPrefix + " " + leaderRawName) : (leaderRawName || "ผู้สมัคร");

        let displayStudent = "";
        if (personMatch) {
          displayStudent = matchedName + (team ? " (ทีม " + team + ")" : "");
        } else {
          displayStudent = (team ? "ทีม " + team + " : " : "") + leaderFullName + (memberCount > 1 ? " (และทีม " + memberCount + " คน)" : "");
        }

        let logKey = sheetName + "_" + (i + 1);
        let logText = String(emailLogMap[logKey] || "");
        let isConfirmed = logText.includes("ยืนยันแล้ว") || (logText.includes("ส่งสำเร็จ") && !logText.includes("รอตรวจสอบ"));

        foundResults.push({
          sheetName: sheetName,
          refNo: refNo,
          timestamp: timestamp,
          activity: activityName,
          student: displayStudent,
          members: allStudents,
          advisors: allAdvisors,
          school: school || "-",
          level: level || "",
          team: team || "",
          confirmed: isConfirmed
        });
      }
    }
  });

  return foundResults.slice(0, PUBLIC_RESULT_LIMIT);
}

// Helper: วิเคราะห์คอลัมน์จาก Header ของชีตตอบกลับ
function parseResponseHeaders(headers) {
  let emailIdx = headers.findIndex(h => (h || "").includes("อีเมล") || (h || "").toLowerCase().includes("email"));
  let schoolIdx = headers.findIndex(h => (h || "").includes("โรงเรียน") || (h || "").includes("สถานศึกษา") || (h || "").includes("School"));
  let actIdx = headers.findIndex(h => (h || "").includes("กิจกรรม") || (h || "").includes("รายการ"));
  let levelIdx = headers.findIndex(h => (h || "").includes("ระดับชั้น"));
  let teamIdx = headers.findIndex(h => (h || "").includes("ชื่อทีม") || (h || "").trim() === "ทีม");
  let noteIdx = headers.findIndex(h => {
    const s = String(h || "").toLowerCase();
    return s.includes("หมายเหตุ") || s.includes("remark") || s.includes("note");
  });

  let nameIndices = [];
  let advisorIndices = [];
  let advisorPhoneIndices = [];

  headers.forEach((h, index) => {
    let head = (h || "").toString().trim();
    let lower = head.toLowerCase();
    if (head.includes("ครู") || lower.includes("advisor")) {
      if (head.includes("โทร") || head.includes("เบอร์") || lower.includes("phone") || lower.includes("tel")) {
        advisorPhoneIndices.push(index);
      } else {
        advisorIndices.push(index);
      }
      return;
    }
    if (head.includes("โทร") || head.includes("เบอร์") || lower.includes("phone") || lower.includes("tel")) {
      advisorPhoneIndices.push(index);
      return;
    }
    if ((head.includes("ชื่อ") || head.includes("Name") || head.includes("ผู้สมัคร") || head.includes("เด็ก")) &&
        !head.includes("โรงเรียน") && !head.includes("สถานศึกษา") && !head.includes("School") &&
        !head.includes("คำนำหน้า") && !head.includes("Prefix") &&
        !head.includes("ชื่อทีม")) {
      nameIndices.push(index);
    }
  });

  if (nameIndices.length === 0) {
    headers.forEach((h, index) => {
      let head = (h || "").toString().trim();
      if ((head.includes("ชื่อ") || head.includes("Name") || head.includes("ผู้สมัคร")) &&
          !head.includes("โรงเรียน") && !head.includes("สถานศึกษา") && !head.includes("School") &&
          !head.includes("ครู") && !head.includes("Advisor") &&
          !head.includes("ชื่อทีม")) {
        nameIndices.push(index);
      }
    });
  }

  return { emailIdx, schoolIdx, actIdx, levelIdx, teamIdx, noteIdx, nameIndices, advisorIndices, advisorPhoneIndices };
}

// ============================================================================
// 5. ระบบยืนยันตัวตน (Admin / Executive Login)
// ============================================================================

function ensureAdminSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ADMINS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ADMINS);
    sheet.appendRow(["ชื่อผู้ใช้ (Username)", "รหัสผ่าน (Password)", "ชื่อ-สกุล", "บทบาท (Role)", "สถานะ"]);
    sheet.appendRow(["admin", hashPassword_("vru2026"), "ผู้ดูแลระบบหลัก", "ผู้บริหาร / Admin", "ใช้งาน"]);
    sheet.getRange("A1:E1").setFontWeight("bold").setBackground("#1e3a8a").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function loginAdmin(username, password) {
  if (!username || !password) return { success: false, message: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" };
  const loginCache = CacheService.getScriptCache();
  const attemptKey = "LOGIN_FAIL_" + passwordDigest_(String(username).trim().toLowerCase()).slice(0, 20);
  const failedAttempts = Number(loginCache.get(attemptKey) || 0);
  if (failedAttempts >= 8) {
    return { success: false, message: "มีการเข้าสู่ระบบผิดหลายครั้ง กรุณารอ 5 นาทีแล้วลองใหม่" };
  }
  const sheet = ensureAdminSheet();
  const data = sheet.getDataRange().getDisplayValues();

  for (let i = 1; i < data.length; i++) {
    let u = (data[i][0] || "").trim();
    let p = (data[i][1] || "").trim();
    let name = (data[i][2] || "").trim();
    let role = (data[i][3] || "กรรมการ").trim();
    let status = (data[i][4] || "ใช้งาน").trim();

    if (u === username.trim() && verifyPassword_(password.trim(), p)) {
      if (status !== "ใช้งาน") {
        return { success: false, message: "บัญชีนี้ถูกระงับการใช้งาน" };
      }
      // Migrate legacy plain-text passwords after a successful login.
      if (p.indexOf(PASSWORD_HASH_PREFIX) !== 0 || p.split("$").length !== 3) {
        sheet.getRange(i + 1, 2).setValue(hashPassword_(password.trim()));
      }
      const token = Utilities.getUuid();
      const userObj = { username: u, name: name || u, role: role };
      loginCache.remove(attemptKey);
      CacheService.getScriptCache().put("ADMIN_TOKEN_" + token, JSON.stringify(userObj), 21600); // 6 ชม.
      return { success: true, token: token, user: userObj };
    }
  }
  loginCache.put(attemptKey, String(failedAttempts + 1), 300);
  return { success: false, message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" };
}

function verifyAdminToken(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get("ADMIN_TOKEN_" + token);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function logoutAdmin(token) {
  if (token) CacheService.getScriptCache().remove("ADMIN_TOKEN_" + token);
  return true;
}

const DEFAULT_DASHBOARD_GATE_CODE = "satitvru2027";

function verifyDashboardGateCode(code) {
  const input = String(code || "").trim();
  if (!input) return { success: false, message: "กรุณากรอกรหัสผ่าน" };

  const props = PropertiesService.getScriptProperties();
  const storedHash = props.getProperty("DASHBOARD_GATE_HASH");
  const ok = storedHash
    ? verifyPassword_(input, storedHash)
    : (input === DEFAULT_DASHBOARD_GATE_CODE);

  if (!ok) {
    return { success: false, message: "รหัสผ่านไม่ถูกต้อง" };
  }
  const gateTicket = Utilities.getUuid();
  CacheService.getScriptCache().put("GATE_TICKET_" + gateTicket, "1", 120);
  return {
    success: true,
    gateTicket: gateTicket,
    url: getWebAppUrl() + "?page=admin&gate=" + encodeURIComponent(gateTicket)
  };
}

function exchangeGateTicket(gateTicket) {
  const cleanKey = String(gateTicket || "").trim();
  if (!cleanKey) return { success: false };
  const cache = CacheService.getScriptCache();
  const valid = cache.get("GATE_TICKET_" + cleanKey);
  if (!valid) return { success: false };
  cache.remove("GATE_TICKET_" + cleanKey);

  const token = Utilities.getUuid();
  const userObj = { username: "admin", name: "ผู้ดูแลระบบหลัก", role: "ผู้บริหาร / Admin" };
  cache.put("ADMIN_TOKEN_" + token, JSON.stringify(userObj), 21600);
  return { success: true, token: token, user: userObj };
}

function saveDashboardGateCode(token, newCode) {
  requireSystemAdmin_(token);
  const code = String(newCode || "").trim();
  if (code.length < 4) throw new Error("รหัสผ่านเข้าหน้าแดชบอร์ดต้องมีอย่างน้อย 4 ตัวอักษร");
  PropertiesService.getScriptProperties().setProperty("DASHBOARD_GATE_HASH", hashPassword_(code));
  return { success: true };
}

function getAdminUsers(token) {
  requireSystemAdmin_(token);
  const sheet = ensureAdminSheet();
  const data = sheet.getDataRange().getDisplayValues();
  const users = [];
  for (let i = 1; i < data.length; i++) {
    if (data[i][0]) {
      users.push({
        rowIndex: i + 1,
        username: data[i][0],
        name: data[i][2],
        role: data[i][3],
        status: data[i][4]
      });
    }
  }
  return users;
}

function saveAdminUser(token, payload) {
  requireSystemAdmin_(token);
  payload = payload || {};
  const username = String(payload.username || "").trim();
  const password = String(payload.password || "");
  const displayName = String(payload.name || "").trim();
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
    throw new Error("Username ต้องมี 3–40 ตัว และใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง หรือขีดล่าง");
  }
  if (password.length < 8) throw new Error("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
  if (!displayName) throw new Error("กรุณาระบุชื่อ-สกุล");
  const sheet = ensureAdminSheet();
  const data = sheet.getDataRange().getDisplayValues();
  for (let i = 1; i < data.length; i++) {
    if ((data[i][0] || "").trim().toLowerCase() === username.toLowerCase()) {
      throw new Error("มีชื่อผู้ใช้นี้ในระบบแล้ว");
    }
  }
  sheet.appendRow([username, hashPassword_(password), displayName, payload.role || "กรรมการ", "ใช้งาน"]);
  return { success: true };
}

function deleteAdminUser(token, rowIndex) {
  const user = requireSystemAdmin_(token);
  const sheet = ensureAdminSheet();
  const row = Number(rowIndex);
  if (!Number.isInteger(row) || row <= 2 || row > sheet.getLastRow()) throw new Error("ไม่สามารถลบบัญชีนี้ได้");
  const targetUsername = String(sheet.getRange(row, 1).getDisplayValue() || "").trim();
  if (!targetUsername || targetUsername === user.username) throw new Error("ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้");
  sheet.deleteRow(row);
  return { success: true };
}

function changeOwnPassword(token, currentPassword, newPassword) {
  const user = requireSession_(token);
  const nextPassword = String(newPassword || "");
  if (nextPassword.length < 8) throw new Error("รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร");
  if (String(currentPassword || "") === nextPassword) throw new Error("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม");

  const sheet = ensureAdminSheet();
  const data = sheet.getDataRange().getDisplayValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0] || "").trim() !== user.username) continue;
    if (!verifyPassword_(currentPassword, data[i][1])) throw new Error("รหัสผ่านปัจจุบันไม่ถูกต้อง");
    sheet.getRange(i + 1, 2).setValue(hashPassword_(nextPassword));
    logoutAdmin(token);
    return { success: true };
  }
  throw new Error("ไม่พบบัญชีผู้ใช้งาน");
}

// ============================================================================
// 6. Dashboard สรุปยอดสำหรับคณะกรรมการ / ผู้บริหาร
// ============================================================================

function getDashboardData(token) {
  requireSession_(token);
  const activities = getActivities(true);
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const schoolSet = new Set();
  const categoryMap = {};
  const activityStatsMap = {};
  const normToCanonical = {};
  const registrations = [];

  // Initialize from master activities
  activities.forEach(a => {
    const cat = (a["กลุ่มสาระ"] || "อื่นๆ").trim();
    const actName = (a["ชื่อกิจกรรม"] || "").trim();
    const sheetName = (a["ชื่อ Sheet ตอบกลับ"] || "").trim();
    const status = (a["สถานะ"] || "").trim();
    if (!categoryMap[cat]) categoryMap[cat] = { category: cat, teams: 0, students: 0 };
    if (actName) {
      normToCanonical[normalizeActivityName_(actName)] = actName;
      activityStatsMap[actName] = {
        activity: actName,
        category: cat,
        status: status,
        sheetName: sheetName,
        teams: 0,
        students: 0
      };
    }
  });

  // Load email log map
  const emailLogMap = getEmailLogMap();

  let totalTeams = 0;
  let totalStudents = 0;
  let totalAdvisors = 0;

  const uniqueSheets = [...new Set(activities.map(a => a["ชื่อ Sheet ตอบกลับ"] ? a["ชื่อ Sheet ตอบกลับ"].trim() : "").filter(s => s))];

  uniqueSheets.forEach(sheetName => {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    const data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length < 2) return;

    const headers = data[0];
    const parsed = parseResponseHeaders(headers);

    const linkedActs = activities.filter(a => (a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);
    const defaultAct = linkedActs.length > 0 ? (linkedActs[0]["ชื่อกิจกรรม"] || "").trim() : sheetName;
    const defaultCat = linkedActs.length > 0 ? (linkedActs[0]["กลุ่มสาระ"] || "อื่นๆ").trim() : "อื่นๆ";

    for (let i = 1; i < data.length; i++) {
      const timestamp = data[i][0] || "";
      const email = parsed.emailIdx !== -1 ? (data[i][parsed.emailIdx] || "").trim() : "";
      const school = parsed.schoolIdx !== -1 ? (data[i][parsed.schoolIdx] || "").trim() : "";
      const level = parsed.levelIdx !== -1 ? (data[i][parsed.levelIdx] || "").trim() : "";
      const team = parsed.teamIdx !== -1 ? (data[i][parsed.teamIdx] || "").trim() : "";
      let actName = (parsed.actIdx !== -1 && data[i][parsed.actIdx]) ? data[i][parsed.actIdx].trim() : defaultAct;

      // Skip totally empty rows
      if (!school && !email && parsed.nameIndices.every(idx => !(data[i][idx] || "").trim())) continue;

      const students = [];
      parsed.nameIndices.forEach(colIdx => {
        const raw = (data[i][colIdx] || "").trim();
        if (raw) {
          const prefix = (colIdx - 1 >= 0 && (headers[colIdx - 1] || "").includes("คำนำหน้า")) ? (data[i][colIdx - 1] || "").trim() : "";
          students.push(prefix ? (prefix + " " + raw) : raw);
        }
      });

      const advisors = [];
      const advisorContacts = [];
      parsed.advisorIndices.forEach((colIdx, aIdx) => {
        const raw = (data[i][colIdx] || "").trim();
        if (raw) {
          advisors.push(raw);
          const phoneCol = parsed.advisorPhoneIndices && parsed.advisorPhoneIndices[aIdx];
          const phone = phoneCol !== undefined ? String(data[i][phoneCol] || "").trim() : "";
          advisorContacts.push(phone ? `${raw} (${phone})` : raw);
        }
      });
      const note = parsed.noteIdx !== -1 ? String(data[i][parsed.noteIdx] || "").trim() : "";

      totalTeams++;
      totalStudents += students.length;
      totalAdvisors += advisors.length;
      if (school) schoolSet.add(school.toLowerCase());

      // Match current canonical activity in Sheet "กิจกรรม"
      const canonicalAct = normToCanonical[normalizeActivityName_(actName)] || "";
      const matchedActObj = canonicalAct
        ? activities.find(a => (a["ชื่อกิจกรรม"] || "").trim() === canonicalAct)
        : null;
      const cat = matchedActObj ? (matchedActObj["กลุ่มสาระ"] || defaultCat).trim() : defaultCat;
      const displayActName = canonicalAct || actName;

      if (!categoryMap[cat]) categoryMap[cat] = { category: cat, teams: 0, students: 0 };
      categoryMap[cat].teams++;
      categoryMap[cat].students += students.length;

      // Only aggregate into byActivity for activities that currently exist in Sheet "กิจกรรม"
      if (canonicalAct && activityStatsMap[canonicalAct]) {
        activityStatsMap[canonicalAct].teams++;
        activityStatsMap[canonicalAct].students += students.length;
      }

      const logKey = sheetName + "_" + (i + 1);
      registrations.push({
        sheetName: sheetName,
        rowIndex: i + 1,
        timestamp: timestamp,
        email: email,
        school: school,
        activity: displayActName,
        category: cat,
        level: level,
        team: team,
        students: students,
        advisors: advisors,
        advisorContacts: advisorContacts,
        note: note,
        emailSent: emailLogMap[logKey] || ""
      });
    }
  });

  const openActivities = activities.filter(a => isOpenStatus_(a["สถานะ"])).length;

  return {
    summary: {
      totalTeams: totalTeams,
      totalSchools: schoolSet.size,
      totalStudents: totalStudents,
      totalAdvisors: totalAdvisors,
      totalActivities: activities.length,
      openActivities: openActivities
    },
    byCategory: Object.values(categoryMap),
    byActivity: Object.values(activityStatsMap),
    registrations: registrations.reverse() // ล่าสุดขึ้นก่อน
  };
}

// ============================================================================
// 7. ระบบส่งอีเมลยืนยันการสมัครอัตโนมัติ (Auto Confirmation Email)
// ============================================================================

function ensureEmailLogSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_EMAIL_LOG);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_EMAIL_LOG);
    sheet.appendRow(["เวลาที่ส่ง", "Sheet", "แถวที่", "อีเมลผู้รับ", "โรงเรียน", "กิจกรรม", "สถานะ"]);
    sheet.getRange("A1:G1").setFontWeight("bold").setBackground("#0f766e").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getEmailLogMap() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_EMAIL_LOG);
  const map = {};
  if (!sheet) return map;
  const data = sheet.getDataRange().getDisplayValues();
  for (let i = 1; i < data.length; i++) {
    const key = data[i][1] + "_" + data[i][2];
    map[key] = data[i][0] + " (" + data[i][6] + ")";
  }
  return map;
}

function getEmailSettings(token) {
  if (token) {
    const user = verifyAdminToken(token);
    if (!user) throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  }
  const props = PropertiesService.getScriptProperties();
  const triggers = ScriptApp.getProjectTriggers();
  const hasTrigger = triggers.some(t => t.getHandlerFunction() === 'onFormSubmitHandler');

  const savedPrefix = props.getProperty('EMAIL_SUBJECT_PREFIX') || '[ยืนยันการสมัคร] Open House Satit VRU 2026';
  const savedExtra = props.getProperty('EMAIL_EXTRA_NOTE') || 'กรุณาตรวจสอบรายละเอียดการแข่งขันและสถานที่แข่งขันได้ที่หน้าเว็บไซต์หลัก';
  let defaultAdminEmail = '';
  try { defaultAdminEmail = Session.getEffectiveUser().getEmail() || ''; } catch (e) {}
  const savedAdminEmails = props.getProperty('ADMIN_NOTIFY_EMAILS');
  return {
    autoEnabled: props.getProperty('AUTO_EMAIL_ENABLED') !== 'false',
    subjectPrefix: savedPrefix.replace(/Open House Satit VRU 2027/g, 'Open House Satit VRU 2026'),
    extraNote: savedExtra.includes('LINE OpenChat') ? 'กรุณาตรวจสอบรายละเอียดการแข่งขันและสถานที่แข่งขันได้ที่หน้าเว็บไซต์หลัก' : savedExtra,
    openChatUrl: '',
    adminNotifyEnabled: props.getProperty('ADMIN_NOTIFY_ENABLED') !== 'false',
    adminNotifyEmails: (savedAdminEmails !== null && savedAdminEmails !== undefined) ? savedAdminEmails : defaultAdminEmail,
    triggerInstalled: hasTrigger
  };
}

function saveEmailSettings(token, settings) {
  requireSystemAdmin_(token);
  const props = PropertiesService.getScriptProperties();
  props.setProperties({
    'AUTO_EMAIL_ENABLED': settings.autoEnabled ? 'true' : 'false',
    'EMAIL_SUBJECT_PREFIX': settings.subjectPrefix || '[ยืนยันการสมัคร] Open House Satit VRU 2026',
    'EMAIL_EXTRA_NOTE': settings.extraNote || '',
    'EMAIL_OPENCHAT_URL': '',
    'ADMIN_NOTIFY_ENABLED': settings.adminNotifyEnabled === false ? 'false' : 'true',
    'ADMIN_NOTIFY_EMAILS': String(settings.adminNotifyEmails || '').trim()
  });
  return { success: true };
}

function installFormSubmitTrigger(token) {
  requireSystemAdmin_(token);

  const triggers = ScriptApp.getProjectTriggers();
  const exists = triggers.some(t => t.getHandlerFunction() === 'onFormSubmitHandler');
  if (!exists) {
    ScriptApp.newTrigger('onFormSubmitHandler')
      .forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet())
      .onFormSubmit()
      .create();
  }
  return { success: true, message: "ติดตั้ง Trigger ส่งอีเมลอัตโนมัติเรียบร้อยแล้ว" };
}

// ฟังก์ชันที่ทำงานอัตโนมัติเมื่อมีการส่ง Google Form
function onFormSubmitHandler(e) {
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('AUTO_EMAIL_ENABLED') === 'false') return;
    if (!e || !e.range) return;

    const sheet = e.range.getSheet();
    const sheetName = sheet.getName();
    // ข้ามหากไม่ใช่ชีตตอบกลับ
    if ([SHEET_ACTIVITIES, SHEET_ADMINS, SHEET_CERTS, SHEET_CERT_CONFIG, SHEET_EMAIL_LOG, SHEET_CHECKINS, SHEET_SCORES, SHEET_LOCATIONS].includes(sheetName)) return;

    const rowIndex = e.range.getRow();
    sendConfirmationEmailForRow(sheetName, rowIndex, "pending");
  } catch (err) {
    console.error("onFormSubmitHandler error:", err);
  }
}

function resendConfirmationEmail(token, sheetName, rowIndex) {
  requireSession_(token);
  return sendConfirmationEmailForRow(sheetName, Number(rowIndex), "confirmed");
}

function sendBulkConfirmationEmails(token, options) {
  requireSession_(token);
  options = options || {};
  const targetActivity = String(options.activityName || "").trim();
  const targetNorm = targetActivity && targetActivity !== "ALL" ? normalizeActivityName_(targetActivity) : "";
  const onlyUnconfirmed = options.onlyUnconfirmed !== false;

  const activities = getActivities();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const emailLogMap = getEmailLogMap();
  const uniqueSheets = [...new Set(activities.map(a => String(a["ชื่อ Sheet ตอบกลับ"] || "").trim()).filter(Boolean))];

  let remainingQuota = 0;
  try { remainingQuota = MailApp.getRemainingDailyQuota(); } catch (e) { remainingQuota = 100; }

  let sent = 0;
  let failed = 0;
  let skippedConfirmed = 0;
  let skippedNoEmail = 0;
  let totalMatched = 0;
  let quotaExhausted = false;

  for (let sIdx = 0; sIdx < uniqueSheets.length; sIdx++) {
    const sheetName = uniqueSheets[sIdx];
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet || sheet.getLastRow() < 2) continue;

    const data = sheet.getDataRange().getDisplayValues();
    const parsed = parseResponseHeaders(data[0]);
    const linkedActs = activities.filter(a => String(a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);

    for (let i = 1; i < data.length; i++) {
      const school = parsed.schoolIdx !== -1 ? String(data[i][parsed.schoolIdx] || "").trim() : "";
      const team = parsed.teamIdx !== -1 ? String(data[i][parsed.teamIdx] || "").trim() : "";
      const hasMember = parsed.nameIndices.some(idx => String(data[i][idx] || "").trim() !== "");
      if (!school && !team && !hasMember) continue;

      const rowAct = resolveRowActivity_(data[i], parsed, linkedActs);
      if (targetNorm && normalizeActivityName_(rowAct) !== targetNorm) continue;

      totalMatched++;
      const rowIndex = i + 1;
      const logKey = sheetName + "_" + rowIndex;
      const prevStatus = String(emailLogMap[logKey] || "");
      if (onlyUnconfirmed && prevStatus.includes("ยืนยันแล้ว")) {
        skippedConfirmed++;
        continue;
      }

      const email = parsed.emailIdx !== -1 ? String(data[i][parsed.emailIdx] || "").trim() : "";
      if (!isValidEmail_(email)) {
        skippedNoEmail++;
        continue;
      }

      if (remainingQuota <= 0) {
        quotaExhausted = true;
        break;
      }

      const res = sendConfirmationEmailForRow(sheetName, rowIndex, "confirmed");
      if (res && res.success) {
        sent++;
        remainingQuota--;
      } else {
        failed++;
      }
    }
    if (quotaExhausted) break;
  }

  return {
    success: true,
    sent: sent,
    failed: failed,
    skippedConfirmed: skippedConfirmed,
    skippedNoEmail: skippedNoEmail,
    totalMatched: totalMatched,
    remainingQuota: remainingQuota,
    quotaExhausted: quotaExhausted
  };
}

function findCoordinatorsForActivity_(actName) {
  const n = String(actName || "").toLowerCase();
  if (!n) return [];
  if (n.includes("กาพย์") || n.includes("กลอน") || n.includes("คำประพันธ์") || n.includes("ภาษาไทย")) {
    return [{ name: "ครูปวีณ์นุช พิบูลรังสรรค์", phone: "065-929-5253" }];
  }
  if (n.includes("a-math") || n.includes("เอแม็ท") || n.includes("สมการ") || n.includes("คณิต")) {
    return [
      { name: "ครูอนุตรา กลิ่นขจร", phone: "093-163-2893" },
      { name: "ครูแพรวพรรณ ภาสกุล", phone: "084-886-0479" },
      { name: "ครูธัญญารัตน์ น้ำใจดี", phone: "085-426-8826" }
    ];
  }
  if (n.includes("ai gen") || n.includes("ai young") || n.includes("ai future") || n.includes("ปัญญาประดิษฐ์")) {
    return [
      { name: "ครูภัคนันท์ วิเศษนคร (ครูพี)", phone: "063-516-7693" },
      { name: "ครูจักรพงศ์ จั่นอุไร (ครูต่าย)", phone: "095-813-1114" },
      { name: "ครูธนกฤต บุญเรือง (ครูอังเปา)", phone: "063-595-5859" }
    ];
  }
  if (n.includes("วิทยาศาสตร์") || n.includes("วิทย์")) {
    return [{ name: "ครูกัณป์ธิภัศ เขียวยันต์", phone: "095-006-1515" }];
  }
  if (n.includes("มารยาท") || n.includes("สังคม")) {
    return [{ name: "ครูนฤมล การชัยศรี", phone: "063-396-8222" }];
  }
  if (n.includes("spelling") || n.includes("สะกดคำ") || n.includes("ภาษาอังกฤษ") || n.includes("ต่างประเทศ")) {
    return [{ name: "ครูนวลักษณ์ สายสุทธิรักษ์", phone: "081-000-0270" }];
  }
  if (n.includes("ดนตรีสตริง") || n.includes("วงดนตรี")) {
    return [{ name: "ครูยุวรัตน์ นักทำนา", phone: "065-554-5199" }];
  }
  if (n.includes("วาดเส้น") || n.includes("drawing")) {
    return [
      { name: "ครูชญานิน ยูไนดี", phone: "081-540-5028" },
      { name: "ครูเขมชาติ รัตน์ปิยะภาภรณ์", phone: "087-496-9793" }
    ];
  }
  return [];
}

function sendConfirmationEmailForRow(sheetName, rowIndex, emailType) {
  const isPending = emailType === "pending";
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return { success: false, message: "ไม่พบชีต " + sheetName };

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const row = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const parsed = parseResponseHeaders(headers);

  const email = parsed.emailIdx !== -1 ? (row[parsed.emailIdx] || "").trim() : "";
  if (!email || !email.includes("@")) {
    return { success: false, message: "ไม่พบอีเมลที่ถูกต้องในแถวที่ " + rowIndex };
  }

  const school = parsed.schoolIdx !== -1 ? (row[parsed.schoolIdx] || "").trim() : "-";
  const level = parsed.levelIdx !== -1 ? (row[parsed.levelIdx] || "").trim() : "-";
  const team = parsed.teamIdx !== -1 ? (row[parsed.teamIdx] || "").trim() : "";

  const activities = getActivities();
  const linkedAct = activities.find(a => (a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);
  let actName = (parsed.actIdx !== -1 && row[parsed.actIdx]) ? row[parsed.actIdx].trim() : (linkedAct ? linkedAct["ชื่อกิจกรรม"] : sheetName);

  const students = [];
  parsed.nameIndices.forEach(colIdx => {
    const raw = (row[colIdx] || "").trim();
    if (raw) {
      const prefix = (colIdx - 1 >= 0 && (headers[colIdx - 1] || "").includes("คำนำหน้า")) ? (row[colIdx - 1] || "").trim() : "";
      students.push(prefix ? (prefix + " " + raw) : raw);
    }
  });

  const advisors = [];
  parsed.advisorIndices.forEach(colIdx => {
    const raw = (row[colIdx] || "").trim();
    if (raw) advisors.push(raw);
  });

  const settings = getEmailSettings(null);
  const webUrl = getWebAppUrl();
  const matchedLocation = findLocationForActivity_(actName);
  const matchedCoordinators = findCoordinatorsForActivity_(actName);
  const coordinatorsHtml = matchedCoordinators.map(c => {
    const telHref = String(c.phone || "").replace(/[^0-9+]/g, "");
    return `${escapeHtml_(c.name)} — <a href="tel:${telHref}" style="color:#059669;font-weight:bold;text-decoration:none;">โทร. ${escapeHtml_(c.phone)}</a>`;
  }).join("<br>");
  const subject = isPending
    ? `[อยู่ระหว่างตรวจสอบการสมัคร] Open House Satit VRU 2026 - ${actName}`
    : `${settings.subjectPrefix} - ${actName}`;
  const headerGradient = isPending
    ? "linear-gradient(135deg, #b45309, #d97706)"
    : "linear-gradient(135deg, #1e3a8a, #059669)";
  const headerTitle = isPending
    ? "ได้รับข้อมูลการสมัครแล้ว (อยู่ระหว่างการตรวจสอบ)"
    : "ยืนยันการลงทะเบียนเข้าร่วมกิจกรรมเรียบร้อยแล้ว";
  const introText = isPending
    ? "ระบบได้รับข้อมูลการสมัครเข้าร่วมกิจกรรมของท่านเรียบร้อยแล้ว ขณะนี้<strong>อยู่ระหว่างการตรวจสอบข้อมูลจากคณะกรรมการ</strong> เมื่อตรวจสอบเสร็จสิ้น คณะกรรมการจะส่งอีเมลยืนยันการสมัครให้อีกครั้ง โดยมีรายละเอียดที่ยื่นสมัครดังนี้:"
    : "คณะกรรมการได้ตรวจสอบข้อมูลการสมัครของท่านเรียบร้อยแล้ว และ<strong>ขอยืนยันสิทธิ์การเข้าร่วมกิจกรรม</strong> โดยมีรายละเอียดดังนี้:";
  const safe = {
    school: escapeHtml_(school),
    level: escapeHtml_(level),
    team: escapeHtml_(team),
    activity: escapeHtml_(actName),
    students: students.map(escapeHtml_),
    advisors: advisors.map(escapeHtml_),
    extraNote: escapeHtml_(settings.extraNote),
    openChatUrl: /^https?:\/\//i.test(settings.openChatUrl || "") ? escapeHtml_(settings.openChatUrl) : "",
    webUrl: /^https?:\/\//i.test(webUrl || "") ? escapeHtml_(webUrl) : "",
    locationBuilding: matchedLocation ? escapeHtml_(matchedLocation.building) : "",
    locationRoom: matchedLocation ? escapeHtml_(matchedLocation.room) : "",
    locationNote: matchedLocation ? escapeHtml_(matchedLocation.note) : "",
    locationMapUrl: (matchedLocation && /^https?:\/\//i.test(matchedLocation.mapUrl || "")) ? escapeHtml_(matchedLocation.mapUrl) : ""
  };

  const htmlBody = `
    <div style="font-family: 'Tahoma', sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
      <div style="background: ${headerGradient}; color: #ffffff; padding: 24px 20px; text-align: center;">
        <div style="background: rgba(255,255,255,0.96); border-radius: 16px; padding: 12px 16px; display: inline-block; margin-bottom: 14px; box-shadow: 0 6px 18px rgba(15,23,42,0.18);">
          <img src="${EMAIL_BANNER_LOGO_URL}" alt="GlowUp Satit VRU 2026" style="width: 220px; max-width: 100%; height: auto; display: block; margin: 0 auto;" />
        </div>
        <h2 style="margin: 0; font-size: 20px;">${headerTitle}</h2>
        <p style="margin: 6px 0 0 0; font-size: 14px; opacity: 0.92;">Open House Satit VRU 2026 | โรงเรียนสาธิต มรภ.วไลยอลงกรณ์ฯ</p>
      </div>
      <div style="padding: 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p>เรียน ผู้ประสานงาน / ครูผู้ควบคุมทีม <strong>${safe.school}</strong></p>
        <p>${introText}</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border-radius: 8px;">
          <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; width: 35%; font-weight: bold;">รายการแข่งขัน:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; color: #1e40af; font-weight: bold;">${safe.activity}</td></tr>
          <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">โรงเรียน:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.school}</td></tr>
          ${level ? `<tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">ระดับชั้น:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.level}</td></tr>` : ''}
          ${team ? `<tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">ชื่อทีม:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.team}</td></tr>` : ''}
          <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; vertical-align: top;">ผู้เข้าแข่งขัน:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.students.length ? safe.students.map((s, idx) => `${idx + 1}. ${s}`).join('<br>') : '-'}</td></tr>
          <tr><td style="padding: 10px; ${(safe.locationBuilding || coordinatorsHtml) ? 'border-bottom: 1px solid #e2e8f0;' : ''} font-weight: bold; vertical-align: top;">ครูผู้ควบคุมทีม:</td><td style="padding: 10px; ${(safe.locationBuilding || coordinatorsHtml) ? 'border-bottom: 1px solid #e2e8f0;' : ''}">${safe.advisors.length ? safe.advisors.join('<br>') : '-'}</td></tr>
          ${safe.locationBuilding ? `<tr><td style="padding: 10px; ${coordinatorsHtml ? 'border-bottom: 1px solid #e2e8f0;' : ''} font-weight: bold; vertical-align: top;">สถานที่ / อาคารแข่งขัน:</td><td style="padding: 10px; ${coordinatorsHtml ? 'border-bottom: 1px solid #e2e8f0;' : ''}"><strong>${safe.locationBuilding}</strong>${safe.locationRoom ? ` (${safe.locationRoom})` : ''}${safe.locationNote ? `<br><span style="color:#475569;font-size:13px;">${safe.locationNote}</span>` : ''}${safe.locationMapUrl ? `<br><a href="${safe.locationMapUrl}" style="color:#2563eb;text-decoration:underline;font-size:13px;">เปิดแผนที่ Google Maps</a>` : ''}</td></tr>` : ''}
          ${coordinatorsHtml ? `<tr><td style="padding: 10px; font-weight: bold; vertical-align: top;">ติดต่อผู้ประสานงานรายการนี้:</td><td style="padding: 10px; line-height: 1.7;">${coordinatorsHtml}</td></tr>` : ''}
        </table>
        ${safe.extraNote ? `<p style="background: #eff6ff; padding: 12px; border-left: 4px solid #2563eb; border-radius: 4px;">${safe.extraNote}</p>` : ''}
        <div style="text-align: center; margin-top: 24px;">
          ${safe.webUrl ? `<a href="${safe.webUrl}?page=locations" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 6px; font-weight: bold; margin: 4px;">ดูสถานที่/อาคารแข่งขัน</a>` : ''}
          ${safe.webUrl ? `<a href="${safe.webUrl}" style="display: inline-block; background: #1e3a8a; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 6px; font-weight: bold; margin: 4px;">ตรวจสอบสถานะหน้าเว็บ</a>` : ''}
        </div>
      </div>
      <div style="background: #f1f5f9; padding: 12px; text-align: center; font-size: 12px; color: #64748b;">
        อีเมลฉบับนี้เป็นการแจ้งเตือนอัตโนมัติจากระบบ Open House Satit VRU 2026
      </div>
    </div>
  `;

  let statusMsg = isPending ? "ส่งสำเร็จ (รอตรวจสอบ)" : "ส่งสำเร็จ (ยืนยันแล้ว)";
  try {
    MailApp.sendEmail({ to: email, subject: subject, htmlBody: htmlBody, name: EMAIL_SENDER_NAME });
  } catch (err) {
    const rawMsg = String((err && err.message) || err || "");
    if (rawMsg.includes("send_mail") || rawMsg.includes("ไม่ได้รับอนุญาต") || rawMsg.includes("permission")) {
      statusMsg = "ยังไม่ได้อนุญาตสิทธิ์ส่งอีเมล (MailApp) — กรุณาเปิด Apps Script Editor แล้วเลือกฟังก์ชัน authorizeAppPermissions กด Run เพื่ออนุญาตสิทธิ์ จากนั้น Deploy เวอร์ชันใหม่";
    } else {
      statusMsg = "ผิดพลาด: " + rawMsg;
    }
  }

  const logSheet = ensureEmailLogSheet();
  const timeStr = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm:ss");
  logSheet.appendRow([timeStr, sheetName, rowIndex, email, school, actName, statusMsg]);

  return { success: statusMsg.indexOf("ส่งสำเร็จ") === 0, message: statusMsg, time: timeStr };
}

function sendTestEmailPreview(token, targetEmail, sampleActivityName) {
  requireSystemAdmin_(token);
  const email = String(targetEmail || "").trim().toLowerCase();
  if (!isValidEmail_(email)) throw new Error("กรุณาระบุอีเมลปลายทางให้ถูกต้อง");

  const activities = getActivities(true);
  const actName = String(sampleActivityName || "").trim()
    || (activities.length ? String(activities[0]["ชื่อกิจกรรม"] || "").trim() : "การแข่งขัน AI Gen Idea (มัธยมศึกษา ม.1-6)");
  const settings = getEmailSettings(null);
  const webUrl = getWebAppUrl();
  const matchedLocation = findLocationForActivity_(actName);
  const matchedCoordinators = findCoordinatorsForActivity_(actName);
  const coordinatorsHtml = matchedCoordinators.map(c => {
    const telHref = String(c.phone || "").replace(/[^0-9+]/g, "");
    return `${escapeHtml_(c.name)} — <a href="tel:${telHref}" style="color:#059669;font-weight:bold;text-decoration:none;">โทร. ${escapeHtml_(c.phone)}</a>`;
  }).join("<br>");

  const safe = {
    school: escapeHtml_("โรงเรียนสาธิตตัวอย่าง (อีเมลทดสอบ)"),
    level: escapeHtml_("มัธยมศึกษา ม.1-6 (ม.2)"),
    team: escapeHtml_("ทีมทดสอบระบบ 01"),
    activity: escapeHtml_(actName),
    students: ["เด็กชาย ทดสอบ ระบบที่หนึ่ง", "เด็กหญิง ทดสอบ ระบบที่สอง"].map(escapeHtml_),
    advisors: ["ครูทดสอบ ผู้ควบคุมทีม"].map(escapeHtml_),
    extraNote: escapeHtml_(settings.extraNote),
    webUrl: /^https?:\/\//i.test(webUrl || "") ? escapeHtml_(webUrl) : "",
    locationBuilding: matchedLocation ? escapeHtml_(matchedLocation.building) : "",
    locationRoom: matchedLocation ? escapeHtml_(matchedLocation.room) : "",
    locationNote: matchedLocation ? escapeHtml_(matchedLocation.note) : "",
    locationMapUrl: (matchedLocation && /^https?:\/\//i.test(matchedLocation.mapUrl || "")) ? escapeHtml_(matchedLocation.mapUrl) : ""
  };

  function buildBody(isPending) {
    const headerGradient = isPending
      ? "linear-gradient(135deg, #b45309, #d97706)"
      : "linear-gradient(135deg, #1e3a8a, #059669)";
    const headerTitle = isPending
      ? "ได้รับข้อมูลการสมัครแล้ว (อยู่ระหว่างการตรวจสอบ)"
      : "ยืนยันการลงทะเบียนเข้าร่วมกิจกรรมเรียบร้อยแล้ว";
    const introText = isPending
      ? "ระบบได้รับข้อมูลการสมัครเข้าร่วมกิจกรรมของท่านเรียบร้อยแล้ว ขณะนี้<strong>อยู่ระหว่างการตรวจสอบข้อมูลจากคณะกรรมการ</strong> เมื่อตรวจสอบเสร็จสิ้น คณะกรรมการจะส่งอีเมลยืนยันการสมัครให้อีกครั้ง โดยมีรายละเอียดที่ยื่นสมัครดังนี้:"
      : "คณะกรรมการได้ตรวจสอบข้อมูลการสมัครของท่านเรียบร้อยแล้ว และ<strong>ขอยืนยันสิทธิ์การเข้าร่วมกิจกรรม</strong> โดยมีรายละเอียดดังนี้:";
    return `
      <div style="font-family: 'Tahoma', sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: ${headerGradient}; color: #ffffff; padding: 24px 20px; text-align: center;">
          <div style="background: rgba(255,255,255,0.96); border-radius: 16px; padding: 12px 16px; display: inline-block; margin-bottom: 14px; box-shadow: 0 6px 18px rgba(15,23,42,0.18);">
            <img src="${EMAIL_BANNER_LOGO_URL}" alt="GlowUp Satit VRU 2026" style="width: 220px; max-width: 100%; height: auto; display: block; margin: 0 auto;" />
          </div>
          <h2 style="margin: 0; font-size: 20px;">${headerTitle}</h2>
          <p style="margin: 6px 0 0 0; font-size: 14px; opacity: 0.92;">Open House Satit VRU 2026 | โรงเรียนสาธิต มรภ.วไลยอลงกรณ์ฯ</p>
        </div>
        <div style="padding: 24px; color: #334155; font-size: 14px; line-height: 1.6;">
          <p>เรียน ผู้ประสานงาน / ครูผู้ควบคุมทีม <strong>${safe.school}</strong></p>
          <p>${introText}</p>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border-radius: 8px;">
            <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; width: 35%; font-weight: bold;">รายการแข่งขัน:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; color: #1e40af; font-weight: bold;">${safe.activity}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">โรงเรียน:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.school}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">ระดับชั้น:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.level}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">ชื่อทีม:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.team}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; vertical-align: top;">ผู้เข้าแข่งขัน:</td><td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${safe.students.map((s, idx) => `${idx + 1}. ${s}`).join('<br>')}</td></tr>
            <tr><td style="padding: 10px; ${(safe.locationBuilding || coordinatorsHtml) ? 'border-bottom: 1px solid #e2e8f0;' : ''} font-weight: bold; vertical-align: top;">ครูผู้ควบคุมทีม:</td><td style="padding: 10px; ${(safe.locationBuilding || coordinatorsHtml) ? 'border-bottom: 1px solid #e2e8f0;' : ''}">${safe.advisors.join('<br>')}</td></tr>
            ${safe.locationBuilding ? `<tr><td style="padding: 10px; ${coordinatorsHtml ? 'border-bottom: 1px solid #e2e8f0;' : ''} font-weight: bold; vertical-align: top;">สถานที่ / อาคารแข่งขัน:</td><td style="padding: 10px; ${coordinatorsHtml ? 'border-bottom: 1px solid #e2e8f0;' : ''}"><strong>${safe.locationBuilding}</strong>${safe.locationRoom ? ` (${safe.locationRoom})` : ''}${safe.locationNote ? `<br><span style="color:#475569;font-size:13px;">${safe.locationNote}</span>` : ''}${safe.locationMapUrl ? `<br><a href="${safe.locationMapUrl}" style="color:#2563eb;text-decoration:underline;font-size:13px;">เปิดแผนที่ Google Maps</a>` : ''}</td></tr>` : ''}
            ${coordinatorsHtml ? `<tr><td style="padding: 10px; font-weight: bold; vertical-align: top;">ติดต่อผู้ประสานงานรายการนี้:</td><td style="padding: 10px; line-height: 1.7;">${coordinatorsHtml}</td></tr>` : ''}
          </table>
          ${safe.extraNote ? `<p style="background: #eff6ff; padding: 12px; border-left: 4px solid #2563eb; border-radius: 4px;">${safe.extraNote}</p>` : ''}
          <div style="text-align: center; margin-top: 24px;">
            ${safe.webUrl ? `<a href="${safe.webUrl}?page=locations" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 6px; font-weight: bold; margin: 4px;">ดูสถานที่/อาคารแข่งขัน</a>` : ''}
            ${safe.webUrl ? `<a href="${safe.webUrl}" style="display: inline-block; background: #1e3a8a; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 6px; font-weight: bold; margin: 4px;">ตรวจสอบสถานะหน้าเว็บ</a>` : ''}
          </div>
        </div>
        <div style="background: #f1f5f9; padding: 12px; text-align: center; font-size: 12px; color: #64748b;">
          อีเมลฉบับนี้เป็นการทดสอบส่งจากระบบ Open House Satit VRU 2026
        </div>
      </div>
    `;
  }

  MailApp.sendEmail({
    to: email,
    subject: `[ทดสอบ 1/2 - อยู่ระหว่างตรวจสอบการสมัคร] Open House Satit VRU 2026 - ${actName}`,
    htmlBody: buildBody(true),
    name: EMAIL_SENDER_NAME
  });
  MailApp.sendEmail({
    to: email,
    subject: `[ทดสอบ 2/2] ${settings.subjectPrefix} - ${actName}`,
    htmlBody: buildBody(false),
    name: EMAIL_SENDER_NAME
  });

  return { success: true, email: email, activity: actName, sentCount: 2 };
}

// ============================================================================
// 8. ระบบเกียรติบัตรออนไลน์ (Certificate Designer + Public Download)
// ============================================================================

function getDefaultCertLayout() {
  return {
    logo: { label: "โลโก้โรงเรียน", type: "image", show: true, x: 50, y: 12, size: 11 },
    certNo: { label: "เลขที่เกียรติบัตร", sample: "เลขที่ VRU-2026-0001", show: true, x: 8, y: 7, size: 15, maxWidthPct: 35, color: "#334155", bold: false, align: "left" },
    introText: { label: "คำนำเกียรติบัตร", text: "ขอมอบเกียรติบัตรฉบับนี้ไว้เพื่อแสดงว่า", show: true, x: 50, y: 28, size: 22, maxWidthPct: 75, color: "#1e293b", bold: false, align: "center" },
    name: { label: "ชื่อ-สกุล ผู้รับ", sample: "เด็กชายรักเรียน เพียรศึกษา", show: true, x: 50, y: 37, size: 36, maxWidthPct: 65, color: "#1e3a8a", bold: true, align: "center" },
    award: { label: "รางวัล / บทบาท", sample: "ได้รับรางวัลชนะเลิศ เหรียญทอง", show: true, x: 50, y: 45, size: 24, maxWidthPct: 60, color: "#b45309", bold: true, align: "center" },
    activity: { label: "รายการแข่งขัน", sample: "การแข่งขันตอบปัญหาวิทยาศาสตร์", show: true, x: 50, y: 52, size: 22, maxWidthPct: 65, color: "#1e293b", bold: false, align: "center" },
    school: { label: "โรงเรียน", sample: "โรงเรียนสาธิตมหาวิทยาลัยราชภัฏวไลยอลงกรณ์ฯ", show: true, x: 50, y: 58, size: 20, maxWidthPct: 65, color: "#475569", bold: false, align: "center" },
    eventText: { label: "กิจกรรม", text: "กิจกรรมเปิดบ้านลูกเจ้าฟ้าวิชาการ (Open House Satit VRU 2026)", show: true, x: 50, y: 64, size: 20, maxWidthPct: 75, color: "#334155", bold: true, align: "center" },
    blessingText: { label: "ข้อความอวยพร", text: "ขอให้มีความสุข ความเจริญ และรักษาความดีนี้ไว้สืบไป", show: true, x: 50, y: 70, size: 18, maxWidthPct: 75, color: "#334155", bold: false, align: "center" },
    dateText: { label: "วันที่ให้ไว้", text: "ให้ไว้ ณ วันที่ .................", show: true, x: 50, y: 75, size: 18, maxWidthPct: 75, color: "#334155", bold: false, align: "center" },
    sigLine: { label: "เส้นลายเซ็น", text: "...........................................", show: true, x: 50, y: 84, size: 18, maxWidthPct: 60, color: "#475569", bold: false, align: "center" },
    directorName: { label: "ชื่อผู้อำนวยการ", text: "(อาจารย์ ดร................)", show: true, x: 50, y: 89, size: 18, maxWidthPct: 75, color: "#1e293b", bold: true, align: "center" },
    directorTitle: { label: "ตำแหน่งผู้อำนวยการ", text: "ผู้อำนวยการโรงเรียนสาธิตมหาวิทยาลัยราชภัฏวไลยอลงกรณ์ ในพระบรมราชูปถัมภ์", show: true, x: 50, y: 93, size: 16, maxWidthPct: 85, color: "#334155", bold: false, align: "center" }
  };
}

function ensureCertConfigSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_CERT_CONFIG);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_CERT_CONFIG);
    sheet.appendRow(["Key", "Value"]);
    sheet.appendRow(["TEMPLATE_FILE_ID", ""]);
    sheet.appendRow(["LOGO_FILE_ID", ""]);
    sheet.appendRow(["LAYOUT_JSON", JSON.stringify(getDefaultCertLayout())]);
    sheet.appendRow(["CERT_PREFIX", "VRU-2026-"]);
    sheet.appendRow(["CERT_ENABLED", "true"]);
    sheet.getRange("A1:B1").setFontWeight("bold").setBackground("#6d28d9").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getCertConfig() {
  const sheet = ensureCertConfigSheet();
  const data = sheet.getDataRange().getDisplayValues();
  const map = {};
  for (let i = 1; i < data.length; i++) {
    map[data[i][0]] = data[i][1];
  }
  const layout = getDefaultCertLayout();
  if (map["LAYOUT_JSON"]) {
    try {
      const parsed = JSON.parse(map["LAYOUT_JSON"]);
      if (parsed && typeof parsed === "object") {
        Object.keys(parsed).forEach(k => {
          layout[k] = Object.assign({}, layout[k] || {}, parsed[k]);
        });
      }
    } catch (e) {}
  }
  return {
    templateFileId: map["TEMPLATE_FILE_ID"] || "",
    logoFileId: map["LOGO_FILE_ID"] || "",
    layout: layout,
    certPrefix: map["CERT_PREFIX"] || "VRU-2026-",
    certEnabled: map["CERT_ENABLED"] !== "false"
  };
}

function setCertConfigValue(key, value) {
  const sheet = ensureCertConfigSheet();
  const data = sheet.getDataRange().getDisplayValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

function saveDriveFileToFolder_(folderFn, blob) {
  try {
    const folder = folderFn();
    return folder.createFile(blob);
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (/auth\/drive|DriveApp|ไม่ได้รับอนุญาต/i.test(msg)) {
      throw new Error("ยังไม่ได้อนุญาตสิทธิ์ Google Drive — กรุณาเปิด Apps Script Editor แล้วเลือกฟังก์ชัน authorizeAppPermissions กด Run เพื่ออนุญาตสิทธิ์ จากนั้น Deploy เวอร์ชันใหม่");
    }
    throw e;
  }
}

function getOrCreateTemplateFolder() {
  const folders = DriveApp.getFoldersByName(DRIVE_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(DRIVE_FOLDER_NAME);
}

function decodeImageUpload_(base64DataUrl, fileName, defaultName, maxEncodedLength, maxSizeLabel) {
  if (!base64DataUrl || base64DataUrl.length > maxEncodedLength) {
    throw new Error("ไฟล์มีขนาดใหญ่เกินไป กรุณาใช้ไฟล์ไม่เกิน " + maxSizeLabel);
  }
  const parts = String(base64DataUrl).split(',');
  if (parts.length < 2) throw new Error("รูปแบบไฟล์ไม่ถูกต้อง");
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  if (!/^image\/(png|jpe?g|webp)$/i.test(mimeType)) {
    throw new Error("รองรับเฉพาะไฟล์ภาพ PNG, JPG หรือ WebP");
  }
  const bytes = Utilities.base64Decode(parts[1]);
  const lowerMime = mimeType.toLowerCase();
  const extension = (lowerMime.includes('jpeg') || lowerMime.includes('jpg')) ? '.jpg' : (lowerMime.includes('webp') ? '.webp' : '.png');
  const baseName = String(fileName || defaultName).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9ก-๙._-]/g, '_').slice(0, 80) || defaultName;
  return Utilities.newBlob(bytes, mimeType, baseName + extension);
}

function uploadCertificateTemplate(token, base64DataUrl, fileName) {
  requireSystemAdmin_(token);

  const blob = decodeImageUpload_(base64DataUrl, fileName, 'certificate_template', 18 * 1024 * 1024, '12 MB');
  const file = saveDriveFileToFolder_(getOrCreateTemplateFolder, blob);

  setCertConfigValue("TEMPLATE_FILE_ID", file.getId());
  CacheService.getScriptCache().remove("CERT_TEMPLATE_BASE64");

  return { success: true, fileId: file.getId() };
}

function uploadCertificateLogo(token, base64DataUrl, fileName) {
  requireSystemAdmin_(token);

  const blob = decodeImageUpload_(base64DataUrl, fileName, 'certificate_logo', 8 * 1024 * 1024, '5 MB');
  const file = saveDriveFileToFolder_(getOrCreateTemplateFolder, blob);

  setCertConfigValue("LOGO_FILE_ID", file.getId());
  return { success: true, fileId: file.getId() };
}

function removeCertificateLogo(token) {
  requireSystemAdmin_(token);
  setCertConfigValue("LOGO_FILE_ID", "");
  return { success: true };
}

function parseBkkDateTimeMs_(isoLocal) {
  const s = String(isoLocal || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return null;
  const normalized = s.length === 16 ? (s + ":00+07:00") : (s.slice(0, 19) + "+07:00");
  const ms = new Date(normalized).getTime();
  return isNaN(ms) ? null : ms;
}

function formatThaiDateTime_(isoLocal) {
  const ms = parseBkkDateTimeMs_(isoLocal);
  if (!ms) return "";
  const d = new Date(ms);
  const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const day = Number(Utilities.formatDate(d, "Asia/Bangkok", "d"));
  const monthIdx = Number(Utilities.formatDate(d, "Asia/Bangkok", "M")) - 1;
  const yearBE = Number(Utilities.formatDate(d, "Asia/Bangkok", "yyyy")) + 543;
  const timeStr = Utilities.formatDate(d, "Asia/Bangkok", "HH:mm");
  return `${day} ${months[monthIdx] || ""} ${yearBE} เวลา ${timeStr} น.`;
}

function evaluateRegistrationSystemState_(cfg) {
  const nowMs = Date.now();
  const hasSchedule = !!cfg.scheduleEnabled;
  const openMs = hasSchedule ? parseBkkDateTimeMs_(cfg.openAt) : null;
  const closeMs = hasSchedule ? parseBkkDateTimeMs_(cfg.closeAt) : null;
  const openAtThai = formatThaiDateTime_(cfg.openAt);
  const closeAtThai = formatThaiDateTime_(cfg.closeAt);

  let effectiveOpen = true;
  let effectiveState = "open";
  let effectiveLabel = cfg.openLabel;
  let effectiveMessage = "";

  // If schedule mode is enabled with a start/end time, follow the schedule automatically!
  if (hasSchedule && (openMs || closeMs)) {
    if (openMs && nowMs < openMs) {
      effectiveOpen = false;
      effectiveState = "before_open";
      effectiveLabel = "ยังไม่ถึงเวลาเปิดรับสมัคร";
      effectiveMessage = `ระบบจะเปิดรับสมัครออนไลน์ในวันที่ ${openAtThai}`;
    } else if (closeMs && nowMs > closeMs) {
      effectiveOpen = false;
      effectiveState = "after_close";
      effectiveLabel = cfg.closedLabel;
      effectiveMessage = cfg.closedMessage || `ปิดรับสมัครออนไลน์แล้ว (หมดเขต ${closeAtThai})`;
    } else {
      effectiveOpen = true;
      effectiveState = "open";
      effectiveLabel = cfg.openLabel;
      effectiveMessage = closeMs ? `เปิดรับสมัครถึงวันที่ ${closeAtThai}` : "";
    }
  } else if (!cfg.enabled) {
    effectiveOpen = false;
    effectiveState = "manual_closed";
    effectiveLabel = cfg.closedLabel;
    effectiveMessage = cfg.closedMessage;
  }

  return Object.assign({}, cfg, {
    openAtThai: openAtThai,
    closeAtThai: closeAtThai,
    effectiveOpen: effectiveOpen,
    effectiveState: effectiveState,
    effectiveLabel: effectiveLabel,
    effectiveMessage: effectiveMessage
  });
}

function getDefaultRegistrationSystemConfig_() {
  return {
    enabled: true,
    scheduleEnabled: false,
    openAt: "",
    closeAt: "2027-01-18T15:00",
    openLabel: "เปิดรับสมัครออนไลน์แล้ว",
    closedLabel: "ปิดระบบรับสมัครแล้ว",
    closedMessage: "ขณะนี้ปิดระบบรับสมัครออนไลน์แล้ว หากมีข้อสงสัยกรุณาติดต่อคณะกรรมการจัดงาน"
  };
}

function getRegistrationSystemConfig() {
  const defaults = getDefaultRegistrationSystemConfig_();
  let merged = defaults;
  try {
    const raw = PropertiesService.getScriptProperties().getProperty("REG_SYSTEM_CONFIG");
    if (raw) {
      const saved = JSON.parse(raw);
      merged = {
        enabled: typeof saved.enabled === "boolean" ? saved.enabled : defaults.enabled,
        scheduleEnabled: typeof saved.scheduleEnabled === "boolean" ? saved.scheduleEnabled : defaults.scheduleEnabled,
        openAt: String(saved.openAt || "").trim(),
        closeAt: (saved.closeAt !== undefined && saved.closeAt !== null) ? String(saved.closeAt).trim() : defaults.closeAt,
        openLabel: String(saved.openLabel || "").trim() || defaults.openLabel,
        closedLabel: String(saved.closedLabel || "").trim() || defaults.closedLabel,
        closedMessage: String(saved.closedMessage || "").trim() || defaults.closedMessage
      };
    }
  } catch (e) {}
  return evaluateRegistrationSystemState_(merged);
}

function saveRegistrationSystemConfig(token, payload) {
  requireSystemAdmin_(token);
  const defaults = getDefaultRegistrationSystemConfig_();
  const p = payload || {};
  const openAt = String(p.openAt || "").trim().slice(0, 16);
  const closeAt = String(p.closeAt || "").trim().slice(0, 16);
  if (p.scheduleEnabled && openAt && closeAt) {
    const oMs = parseBkkDateTimeMs_(openAt);
    const cMs = parseBkkDateTimeMs_(closeAt);
    if (oMs && cMs && cMs <= oMs) {
      throw new Error("วันเวลาปิดรับสมัครต้องอยู่หลังวันเวลาเริ่มเปิดรับสมัคร");
    }
  }
  const next = {
    enabled: typeof p.enabled === "boolean" ? p.enabled : true,
    scheduleEnabled: !!p.scheduleEnabled,
    openAt: openAt,
    closeAt: closeAt,
    openLabel: safeCellText_(p.openLabel, 120) || defaults.openLabel,
    closedLabel: safeCellText_(p.closedLabel, 120) || defaults.closedLabel,
    closedMessage: safeCellText_(p.closedMessage, 350) || defaults.closedMessage
  };
  PropertiesService.getScriptProperties().setProperty("REG_SYSTEM_CONFIG", JSON.stringify(next));
  return { success: true, config: evaluateRegistrationSystemState_(next) };
}

function setAllActivitiesStatus(token, newStatus) {
  requireSystemAdmin_(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet) throw new Error("ไม่พบชีต " + SHEET_ACTIVITIES);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { success: true, count: 0, status: newStatus };
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => String(h || "").trim());
  const statusCol = findStatusHeader_(headers) + 1;
  if (statusCol < 1) throw new Error("ไม่พบคอลัมน์ สถานะ");
  const cleanStatus = isOpenStatus_(newStatus) ? "เปิดรับสมัคร" : "ปิดรับสมัคร";
  const count = lastRow - 1;
  const values = Array.from({ length: count }, () => [cleanStatus]);
  sheet.getRange(2, statusCol, count, 1).setValues(values);
  clearActivitiesCache();
  return { success: true, count: count, status: cleanStatus };
}

function getDefaultPortalPosters_() {
  return {
    competitions: {
      enabled: true,
      label: "ดูตารางสรุปรายการแข่งขัน",
      drawerSub: "ภาพรวม 8 กิจกรรม 13 รายการ ทุกระดับชั้น",
      imageUrl: "https://jessicapeegg-netizen.github.io/open-house-satit-vru-2027/poster-competitions.jpg"
    },
    schedule: {
      enabled: true,
      label: "ดูกำหนดการงาน",
      drawerSub: "ตารางเวลา 08.00 – 15.30 น. ณ อาคารโดม",
      imageUrl: "https://jessicapeegg-netizen.github.io/open-house-satit-vru-2027/poster-schedule.jpg"
    },
    invitation: {
      enabled: true,
      label: "หนังสือเชิญฯ",
      drawerSub: "ดาวน์โหลดหนังสือเชิญเข้าร่วมการแข่งขัน",
      imageUrl: ""
    },
    rulesBook: {
      enabled: true,
      label: "เล่มเกณฑ์การแข่งขัน",
      drawerSub: "ดาวน์โหลดไฟล์ PDF เกณฑ์การแข่งขันครบทุกรายการ",
      imageUrl: "https://jessicapeegg-netizen.github.io/open-house-satit-vru-2027/competition-rules-2026.pdf"
    },
    gallery: {
      enabled: true,
      label: "ภาพกิจกรรม",
      drawerSub: "ชมและดาวน์โหลดภาพบรรยากาศงาน Open House",
      imageUrl: ""
    },
    hint: "วันศุกร์ที่ 22 มกราคม พ.ศ. 2570 (รับสมัครออนไลน์ภายใน 18 ม.ค. 2570 เวลา 15.00 น.)"
  };
}

function getPortalPosters() {
  const defaults = getDefaultPortalPosters_();
  try {
    const raw = PropertiesService.getScriptProperties().getProperty("PORTAL_POSTERS_CONFIG");
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    return {
      competitions: {
        enabled: saved.competitions && typeof saved.competitions.enabled === "boolean" ? saved.competitions.enabled : defaults.competitions.enabled,
        label: (saved.competitions && String(saved.competitions.label || "").trim()) || defaults.competitions.label,
        drawerSub: (saved.competitions && String(saved.competitions.drawerSub || "").trim()) || defaults.competitions.drawerSub,
        imageUrl: (saved.competitions && String(saved.competitions.imageUrl || "").trim()) || defaults.competitions.imageUrl
      },
      schedule: {
        enabled: saved.schedule && typeof saved.schedule.enabled === "boolean" ? saved.schedule.enabled : defaults.schedule.enabled,
        label: (saved.schedule && String(saved.schedule.label || "").trim()) || defaults.schedule.label,
        drawerSub: (saved.schedule && String(saved.schedule.drawerSub || "").trim()) || defaults.schedule.drawerSub,
        imageUrl: (saved.schedule && String(saved.schedule.imageUrl || "").trim()) || defaults.schedule.imageUrl
      },
      invitation: {
        enabled: saved.invitation && typeof saved.invitation.enabled === "boolean" ? saved.invitation.enabled : defaults.invitation.enabled,
        label: (saved.invitation && String(saved.invitation.label || "").trim()) || defaults.invitation.label,
        drawerSub: (saved.invitation && String(saved.invitation.drawerSub || "").trim()) || defaults.invitation.drawerSub,
        imageUrl: (saved.invitation && saved.invitation.imageUrl !== undefined) ? String(saved.invitation.imageUrl || "").trim() : defaults.invitation.imageUrl
      },
      rulesBook: {
        enabled: saved.rulesBook && typeof saved.rulesBook.enabled === "boolean" ? saved.rulesBook.enabled : defaults.rulesBook.enabled,
        label: (saved.rulesBook && String(saved.rulesBook.label || "").trim()) || defaults.rulesBook.label,
        drawerSub: (saved.rulesBook && String(saved.rulesBook.drawerSub || "").trim()) || defaults.rulesBook.drawerSub,
        imageUrl: (saved.rulesBook && String(saved.rulesBook.imageUrl || "").trim()) || defaults.rulesBook.imageUrl
      },
      gallery: {
        enabled: saved.gallery && typeof saved.gallery.enabled === "boolean" ? saved.gallery.enabled : defaults.gallery.enabled,
        label: (saved.gallery && String(saved.gallery.label || "").trim()) || defaults.gallery.label,
        drawerSub: (saved.gallery && String(saved.gallery.drawerSub || "").trim()) || defaults.gallery.drawerSub,
        imageUrl: (saved.gallery && saved.gallery.imageUrl !== undefined) ? String(saved.gallery.imageUrl || "").trim() : defaults.gallery.imageUrl
      },
      hint: (saved.hint !== undefined && saved.hint !== null) ? String(saved.hint).trim() : defaults.hint
    };
  } catch (e) {
    return defaults;
  }
}

function savePortalPosters(token, payload) {
  requireSystemAdmin_(token);
  const defaults = getDefaultPortalPosters_();
  const p = payload || {};
  const next = {
    competitions: {
      enabled: p.competitions && typeof p.competitions.enabled === "boolean" ? p.competitions.enabled : true,
      label: (p.competitions && String(p.competitions.label || "").trim()) || defaults.competitions.label,
      drawerSub: (p.competitions && String(p.competitions.drawerSub || "").trim()) || defaults.competitions.drawerSub,
      imageUrl: (p.competitions && String(p.competitions.imageUrl || "").trim()) || defaults.competitions.imageUrl
    },
    schedule: {
      enabled: p.schedule && typeof p.schedule.enabled === "boolean" ? p.schedule.enabled : true,
      label: (p.schedule && String(p.schedule.label || "").trim()) || defaults.schedule.label,
      drawerSub: (p.schedule && String(p.schedule.drawerSub || "").trim()) || defaults.schedule.drawerSub,
      imageUrl: (p.schedule && String(p.schedule.imageUrl || "").trim()) || defaults.schedule.imageUrl
    },
    invitation: {
      enabled: p.invitation && typeof p.invitation.enabled === "boolean" ? p.invitation.enabled : true,
      label: (p.invitation && String(p.invitation.label || "").trim()) || defaults.invitation.label,
      drawerSub: (p.invitation && String(p.invitation.drawerSub || "").trim()) || defaults.invitation.drawerSub,
      imageUrl: (p.invitation && p.invitation.imageUrl !== undefined) ? String(p.invitation.imageUrl || "").trim() : ""
    },
    rulesBook: {
      enabled: p.rulesBook && typeof p.rulesBook.enabled === "boolean" ? p.rulesBook.enabled : true,
      label: (p.rulesBook && String(p.rulesBook.label || "").trim()) || defaults.rulesBook.label,
      drawerSub: (p.rulesBook && String(p.rulesBook.drawerSub || "").trim()) || defaults.rulesBook.drawerSub,
      imageUrl: (p.rulesBook && String(p.rulesBook.imageUrl || "").trim()) || defaults.rulesBook.imageUrl
    },
    gallery: {
      enabled: p.gallery && typeof p.gallery.enabled === "boolean" ? p.gallery.enabled : true,
      label: (p.gallery && String(p.gallery.label || "").trim()) || defaults.gallery.label,
      drawerSub: (p.gallery && String(p.gallery.drawerSub || "").trim()) || defaults.gallery.drawerSub,
      imageUrl: (p.gallery && p.gallery.imageUrl !== undefined) ? String(p.gallery.imageUrl || "").trim() : ""
    },
    hint: (p.hint !== undefined && p.hint !== null) ? String(p.hint).trim() : defaults.hint
  };
  PropertiesService.getScriptProperties().setProperty("PORTAL_POSTERS_CONFIG", JSON.stringify(next));
  return { success: true, config: next };
}

function uploadPortalPosterImage(token, slotKey, base64DataUrl, fileName) {
  requireSystemAdmin_(token);
  const safeSlot = (slotKey === "schedule") ? "schedule" : (slotKey === "invitation" ? "invitation" : (slotKey === "rulesBook" ? "rulesBook" : "competitions"));
  const rawStr = String(base64DataUrl || "");
  const isPdf = /^data:application\/pdf/i.test(rawStr) || /\.pdf$/i.test(String(fileName || ""));

  let file;
  let url;
  if (isPdf) {
    if (rawStr.length > 20 * 1024 * 1024) {
      throw new Error("ไฟล์ PDF มีขนาดใหญ่เกินไป กรุณาใช้ไฟล์ไม่เกิน 14 MB");
    }
    const parts = rawStr.split(',');
    if (parts.length < 2) throw new Error("รูปแบบไฟล์ไม่ถูกต้อง");
    const bytes = Utilities.base64Decode(parts[1]);
    const cleanBase = String(fileName || ("portal_" + safeSlot)).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9ก-๙._-]/g, '_').slice(0, 80) || ("portal_" + safeSlot);
    const blob = Utilities.newBlob(bytes, 'application/pdf', cleanBase + '.pdf');
    file = saveDriveFileToFolder_(getOrCreateRulesFolder_, blob);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    url = "https://drive.google.com/file/d/" + file.getId() + "/view";
  } else {
    const blob = decodeImageUpload_(base64DataUrl, fileName, "portal_poster_" + safeSlot, 18 * 1024 * 1024, "12 MB");
    file = saveDriveFileToFolder_(getOrCreateTemplateFolder, blob);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    url = "https://lh3.googleusercontent.com/d/" + file.getId();
  }

  const current = getPortalPosters();
  current[safeSlot].imageUrl = url;
  PropertiesService.getScriptProperties().setProperty("PORTAL_POSTERS_CONFIG", JSON.stringify(current));
  return { success: true, fileId: file.getId(), url: url, isPdf: isPdf, config: current };
}

function getOrCreateRulesFolder_() {
  const folders = DriveApp.getFoldersByName(DRIVE_RULES_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(DRIVE_RULES_FOLDER_NAME);
}

function uploadActivityRuleFile(token, base64DataUrl, fileName, activityName) {
  requireSystemAdmin_(token);

  if (!base64DataUrl || base64DataUrl.length > 15 * 1024 * 1024) {
    throw new Error("ไฟล์กติกามีขนาดใหญ่เกินไป กรุณาใช้ไฟล์ไม่เกิน 10 MB");
  }

  const parts = String(base64DataUrl).split(',');
  if (parts.length < 2) throw new Error("รูปแบบไฟล์ไม่ถูกต้อง");
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'application/pdf';
  const extMap = {
    'application/pdf': '.pdf',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx'
  };
  const ext = extMap[mimeType.toLowerCase()];
  if (!ext) {
    throw new Error("รองรับเฉพาะไฟล์ PDF, รูปภาพ (PNG/JPG/WebP) หรือ Word (.doc/.docx)");
  }

  const bytes = Utilities.base64Decode(parts[1]);
  const cleanAct = String(activityName || '').replace(/[^A-Za-z0-9ก-๙._-]/g, '_').slice(0, 40);
  const cleanBase = String(fileName || 'rules').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9ก-๙._-]/g, '_').slice(0, 60) || 'rules';
  const finalName = (cleanAct ? ('กติกา_' + cleanAct + '_') : '') + cleanBase + ext;
  const blob = Utilities.newBlob(bytes, mimeType, finalName);

  const file = saveDriveFileToFolder_(getOrCreateRulesFolder_, blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  return { success: true, fileId: file.getId(), url: file.getUrl(), fileName: file.getName() };
}

function readDriveImageBase64_(fileId) {
  if (!fileId) return "";
  const file = DriveApp.getFileById(fileId);
  const blob = file.getBlob();
  return "data:" + blob.getContentType() + ";base64," + Utilities.base64Encode(blob.getBytes());
}

function getCertificateTemplateBase64() {
  const config = getCertConfig();
  const result = {
    hasTemplate: false,
    base64: "",
    hasLogo: false,
    logoBase64: "",
    config: config
  };

  if (config.templateFileId) {
    try {
      result.base64 = readDriveImageBase64_(config.templateFileId);
      result.hasTemplate = !!result.base64;
    } catch (e) {
      result.error = e.message;
    }
  }

  if (config.logoFileId) {
    try {
      result.logoBase64 = readDriveImageBase64_(config.logoFileId);
      result.hasLogo = !!result.logoBase64;
    } catch (e) {
      result.logoError = e.message;
    }
  }

  return result;
}

function saveCertificateLayout(token, layoutObj, certPrefix, certEnabled) {
  requireSystemAdmin_(token);

  setCertConfigValue("LAYOUT_JSON", JSON.stringify(layoutObj));
  if (certPrefix !== undefined) setCertConfigValue("CERT_PREFIX", certPrefix);
  if (certEnabled !== undefined) setCertConfigValue("CERT_ENABLED", certEnabled ? "true" : "false");
  return { success: true };
}

function ensureCertSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_CERTS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_CERTS);
    sheet.appendRow(["เลขที่เกียรติบัตร", "ชื่อ-สกุล", "บทบาท", "โรงเรียน", "รายการแข่งขัน", "กลุ่มสาระ", "ชื่อทีม", "รางวัล"]);
    sheet.getRange("A1:H1").setFontWeight("bold").setBackground("#1e3a8a").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// ซิงค์รายชื่อนักเรียน + ครูผู้ควบคุมทีม จากทุกชีตตอบกลับเข้าสู่ชีต "เกียรติบัตร"
function syncCertificatesFromResponses(token) {
  const user = verifyAdminToken(token);
  if (!user) throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");

  const certSheet = ensureCertSheet();
  const config = getCertConfig();
  const prefixCode = config.certPrefix || "VRU-2026-";

  const existingData = certSheet.getDataRange().getDisplayValues();
  const existingKeys = new Set();
  let maxRunning = 0;

  for (let i = 1; i < existingData.length; i++) {
    const cNo = existingData[i][0] || "";
    const numMatch = cNo.match(/(\d+)$/);
    if (numMatch) {
      const n = parseInt(numMatch[1], 10);
      if (n > maxRunning) maxRunning = n;
    }
    const key = ((existingData[i][1] || "").trim() + "|" + (existingData[i][3] || "").trim() + "|" + (existingData[i][4] || "").trim()).toLowerCase();
    existingKeys.add(key);
  }

  const activities = getActivities();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const uniqueSheets = [...new Set(activities.map(a => a["ชื่อ Sheet ตอบกลับ"] ? a["ชื่อ Sheet ตอบกลับ"].trim() : "").filter(s => s))];
  const newRows = [];

  uniqueSheets.forEach(sheetName => {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    const data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length < 2) return;

    const headers = data[0];
    const parsed = parseResponseHeaders(headers);
    const linkedAct = activities.find(a => (a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);
    const defaultAct = linkedAct ? (linkedAct["ชื่อกิจกรรม"] || "").trim() : sheetName;
    const defaultCat = linkedAct ? (linkedAct["กลุ่มสาระ"] || "อื่นๆ").trim() : "อื่นๆ";

    for (let i = 1; i < data.length; i++) {
      const school = parsed.schoolIdx !== -1 ? (data[i][parsed.schoolIdx] || "").trim() : "";
      const team = parsed.teamIdx !== -1 ? (data[i][parsed.teamIdx] || "").trim() : "";
      const actName = (parsed.actIdx !== -1 && data[i][parsed.actIdx]) ? data[i][parsed.actIdx].trim() : defaultAct;

      // นักเรียน
      parsed.nameIndices.forEach(colIdx => {
        const rawName = (data[i][colIdx] || "").trim();
        if (!rawName) return;
        const pfx = (colIdx - 1 >= 0 && (headers[colIdx - 1] || "").includes("คำนำหน้า")) ? (data[i][colIdx - 1] || "").trim() : "";
        const fullName = pfx ? (pfx + " " + rawName) : rawName;
        const key = (fullName + "|" + school + "|" + actName).toLowerCase();

        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          maxRunning++;
          const certNo = prefixCode + String(maxRunning).padStart(4, "0");
          newRows.push([certNo, fullName, "ผู้เข้าแข่งขัน", school, actName, defaultCat, team, "เข้าร่วมการแข่งขัน"]);
        }
      });

      // ครูผู้ควบคุมทีม
      parsed.advisorIndices.forEach(colIdx => {
        const rawAdv = (data[i][colIdx] || "").trim();
        if (!rawAdv) return;
        const key = (rawAdv + "|" + school + "|" + actName).toLowerCase();
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          maxRunning++;
          const certNo = prefixCode + String(maxRunning).padStart(4, "0");
          newRows.push([certNo, rawAdv, "ครูผู้ควบคุมทีม", school, actName, defaultCat, team, "ครูผู้ควบคุมทีม"]);
        }
      });
    }
  });

  if (newRows.length > 0) {
    certSheet.getRange(certSheet.getLastRow() + 1, 1, newRows.length, 8).setValues(newRows);
  }

  return { success: true, added: newRows.length, total: (existingData.length - 1) + newRows.length };
}

function getAdminCertificates(token) {
  const user = verifyAdminToken(token);
  if (!user) throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  const sheet = ensureCertSheet();
  const data = sheet.getDataRange().getDisplayValues();
  const list = [];
  for (let i = 1; i < data.length; i++) {
    if (!data[i][1]) continue;
    list.push({
      rowIndex: i + 1,
      certNo: data[i][0],
      name: data[i][1],
      role: data[i][2],
      school: data[i][3],
      activity: data[i][4],
      category: data[i][5],
      team: data[i][6],
      award: data[i][7]
    });
  }
  return list;
}

function updateCertificateAward(token, rowIndex, newAward) {
  const user = verifyAdminToken(token);
  if (!user) throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  const sheet = ensureCertSheet();
  sheet.getRange(Number(rowIndex), 8).setValue(newAward);
  return { success: true };
}

// ============================================================================
// 9. ระบบรับสมัครในตัว (Built-in Registration System)
// ============================================================================

function normalizeActivityName_(name) {
  return String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function resolveRowActivity_(row, parsed, linkedActs) {
  const defaultAct = linkedActs.length === 1 ? String(linkedActs[0]["ชื่อกิจกรรม"] || "").trim() : "";
  if (parsed.actIdx !== -1) {
    const cellAct = String(row[parsed.actIdx] || "").trim();
    if (cellAct) return cellAct;
  }
  return defaultAct;
}

/**
 * ดึงรายชื่อทีมที่สมัครแล้วของกิจกรรมหนึ่ง (สาธารณะ - ไม่ต้อง Login)
 * กรองเฉพาะแถวที่ตรงกับรายการแข่งขันนั้น ๆ และเปิดเผยเฉพาะ ชื่อโรงเรียน + ชื่อทีม + ระดับชั้น + จำนวนผู้เข้าแข่งขัน
 */
function getActivityRegistrations(activityName) {
  if (!activityName) return { teams: [], count: 0 };

  const targetName = String(activityName).trim();
  const wantedNorm = normalizeActivityName_(targetName);
  const activities = getActivities();
  const activity = activities.find(a => normalizeActivityName_(a["ชื่อกิจกรรม"]) === wantedNorm);
  if (!activity) return { teams: [], count: 0 };

  const sheetName = (activity["ชื่อ Sheet ตอบกลับ"] || "").trim();
  if (!sheetName) return { teams: [], count: 0 };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return { teams: [], count: 0 };

  const data = sheet.getDataRange().getDisplayValues();
  if (!data || data.length < 2) return { teams: [], count: 0 };

  const headers = data[0];
  const parsed = parseResponseHeaders(headers);
  const linkedActs = activities.filter(a => (a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);
  const teams = [];

  for (let i = 1; i < data.length; i++) {
    const school = parsed.schoolIdx !== -1 ? (data[i][parsed.schoolIdx] || "").trim() : "";
    const team   = parsed.teamIdx   !== -1 ? (data[i][parsed.teamIdx]   || "").trim() : "";
    const level  = parsed.levelIdx  !== -1 ? (data[i][parsed.levelIdx]  || "").trim() : "";
    const memberCount = parsed.nameIndices.filter(idx => (data[i][idx] || "").trim() !== "").length;
    if (!school && !team && memberCount === 0) continue; // skip empty rows

    const rowAct = resolveRowActivity_(data[i], parsed, linkedActs);
    if (!rowAct || normalizeActivityName_(rowAct) !== wantedNorm) continue;

    teams.push({ school, team, level, memberCount });
  }

  return { teams: teams, count: teams.length };
}

// Read each response sheet only once and return all registration counts.
// This replaces one server request per activity on the public page.
function getActivityRegistrationCounts(bypassCache, preloadedActivities) {
  const cache = CacheService.getScriptCache();
  if (!bypassCache) {
    const cached = cache.get("REG_COUNTS_CACHE");
    if (cached) {
      try { return JSON.parse(cached); } catch (e) {}
    }
  }
  const activities = Array.isArray(preloadedActivities) ? preloadedActivities : getActivities(!!bypassCache);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const counts = {};
  const normToCanonical = {};
  activities.forEach(a => {
    const canonical = String(a["ชื่อกิจกรรม"] || "").trim();
    if (!canonical) return;
    counts[canonical] = 0;
    normToCanonical[normalizeActivityName_(canonical)] = canonical;
  });

  const bySheet = {};
  activities.forEach(a => {
    const sheetName = String(a["ชื่อ Sheet ตอบกลับ"] || "").trim();
    if (!sheetName) return;
    if (!bySheet[sheetName]) bySheet[sheetName] = [];
    bySheet[sheetName].push(a);
  });

  Object.keys(bySheet).forEach(sheetName => {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet || sheet.getLastRow() < 2) return;
    const data = sheet.getDataRange().getDisplayValues();
    const parsed = parseResponseHeaders(data[0]);
    const linked = bySheet[sheetName];

    for (let i = 1; i < data.length; i++) {
      const school = parsed.schoolIdx !== -1 ? String(data[i][parsed.schoolIdx] || "").trim() : "";
      const team = parsed.teamIdx !== -1 ? String(data[i][parsed.teamIdx] || "").trim() : "";
      const hasMember = parsed.nameIndices.some(idx => String(data[i][idx] || "").trim() !== "");
      if (!school && !team && !hasMember) continue;

      const rowAct = resolveRowActivity_(data[i], parsed, linked);
      const canonical = normToCanonical[normalizeActivityName_(rowAct)];
      if (canonical) counts[canonical] = (counts[canonical] || 0) + 1;
    }
  });

  try { cache.put("REG_COUNTS_CACHE", JSON.stringify(counts), 60); } catch (e) {}
  return counts;
}

/**
 * บันทึกการสมัครจากฟอร์มในตัว (สาธารณะ - ไม่ต้อง Login)
 * payload: {
 *   activityId: string (ชื่อกิจกรรม),
 *   school: string, province: string, level: string,
 *   teamName: string, email: string,
 *   members: [{prefix, name}] (1-6 คน),
 *   advisors: [{name, phone}] (1-2 คน)
 * }
 */
function safeCellText_(value, maxLength) {
  let text = String(value == null ? "" : value).trim().slice(0, maxLength || 300);
  if (/^[=+@-]/.test(text)) text = "'" + text;
  return text;
}

function buildRegistrationRow_(headers, parsed, payload, timestamp) {
  const row = new Array(headers.length).fill("");
  const findHeader = terms => headers.findIndex(h => {
    const head = String(h || "").toLowerCase();
    return terms.some(term => head.includes(term));
  });
  const setAt = (idx, value) => { if (idx >= 0 && idx < row.length) row[idx] = value; };

  const timestampIdx = findHeader(["ประทับเวลา", "timestamp", "วันเวลา"]);
  const provinceIdx = findHeader(["จังหวัด", "province"]);
  const confirmIdx = findHeader(["ยืนยัน", "รับรองข้อมูล", "confirmation"]);
  setAt(timestampIdx >= 0 ? timestampIdx : 0, timestamp);
  setAt(parsed.emailIdx, payload.email);
  setAt(parsed.schoolIdx, payload.school);
  setAt(parsed.actIdx, payload.activityId);
  setAt(parsed.levelIdx, payload.level);
  setAt(parsed.teamIdx, payload.teamName);
  setAt(provinceIdx, payload.province);
  setAt(confirmIdx, true);

  const prefixIndices = [];
  const phoneIndices = [];
  headers.forEach((h, index) => {
    const head = String(h || "").toLowerCase();
    if (head.includes("คำนำหน้า") || head.includes("prefix")) prefixIndices.push(index);
    if (head.includes("โทร") || head.includes("phone") || head.includes("เบอร์")) phoneIndices.push(index);
  });

  parsed.nameIndices.forEach((idx, i) => {
    const member = payload.members[i];
    if (!member) return;
    setAt(idx, member.name);
    if (prefixIndices[i] !== undefined) setAt(prefixIndices[i], member.prefix);
  });
  parsed.advisorIndices.forEach((idx, i) => {
    const advisor = payload.advisors[i];
    if (!advisor) return;
    setAt(idx, advisor.name);
    if (phoneIndices[i] !== undefined) setAt(phoneIndices[i], advisor.phone);
  });
  return row;
}

function submitRegistration(payload) {
  let lock;
  try {
    payload = payload || {};
    payload = {
      activityId: safeCellText_(payload.activityId, 200),
      school: safeCellText_(payload.school, 200),
      province: safeCellText_(payload.province, 100),
      level: safeCellText_(payload.level, 100),
      teamName: safeCellText_(payload.teamName, 150),
      email: String(payload.email || "").trim().toLowerCase().slice(0, 200),
      members: (payload.members || []).slice(0, 6)
        .map(m => ({ prefix: safeCellText_(m && m.prefix, 20), name: safeCellText_(m && m.name, 150) }))
        .filter(m => m.name),
      advisors: (payload.advisors || []).slice(0, 2)
        .map(a => ({ name: safeCellText_(a && a.name, 150), phone: safeCellText_(a && a.phone, 30) }))
        .filter(a => a.name)
    };
    // --- Validate required fields ---
    if (!payload || !payload.activityId) return { success: false, message: "ไม่ระบุรายการแข่งขัน" };
    if (!payload.school || payload.school.trim() === "") return { success: false, message: "กรุณากรอกชื่อโรงเรียน" };
    if (!payload.level) return { success: false, message: "กรุณาเลือกระดับชั้น" };
    if (!isValidEmail_(payload.email)) return { success: false, message: "กรุณากรอกอีเมลที่ถูกต้อง" };
    if (!payload.members || payload.members.length === 0) return { success: false, message: "กรุณากรอกชื่อผู้เข้าแข่งขันอย่างน้อย 1 คน" };
    if (!payload.advisors || payload.advisors.length === 0) return { success: false, message: "กรุณากรอกชื่อครูผู้ควบคุมทีมอย่างน้อย 1 คน" };
    if (payload.advisors.some(a => a.phone && !/^\d{9,10}$/.test(a.phone))) {
      return { success: false, message: "เบอร์โทรครูผู้ควบคุมทีมต้องเป็นตัวเลข 9–10 หลัก" };
    }

    const regCfg = getRegistrationSystemConfig();
    if (!regCfg.effectiveOpen) {
      return { success: false, message: regCfg.effectiveMessage || regCfg.closedMessage || "ขณะนี้ปิดระบบรับสมัครออนไลน์แล้ว" };
    }

    const activityName = payload.activityId.trim();
    const activities = getActivities(true);
    const activity = activities.find(a => (a["ชื่อกิจกรรม"] || "").trim() === activityName);
    if (!activity) return { success: false, message: "ไม่พบรายการแข่งขัน: " + activityName };
    if (!isOpenStatus_(activity["สถานะ"])) {
      return { success: false, message: "รายการแข่งขันนี้ปิดรับสมัครแล้ว" };
    }

    const activityFormat = String(activity["รูปแบบ"] || "").toLowerCase();
    const memberMatch = activityFormat.match(/([1-6])/);
    const allowedMembers = activityFormat.includes("เดี่ยว") || activityFormat.includes("single")
      ? 1
      : (memberMatch ? Number(memberMatch[1]) : (activityFormat.includes("ทีม") ? 3 : 6));
    if (payload.members.length > allowedMembers) {
      return { success: false, message: "จำนวนผู้เข้าแข่งขันเกินรูปแบบที่กิจกรรมกำหนด (สูงสุด " + allowedMembers + " คน)" };
    }

    if (!isOpenStatus_(activity["สถานะ"])) {
      return { success: false, message: "รายการนี้ไม่ได้เปิดรับสมัคร" };
    }

    const sheetName = (activity["ชื่อ Sheet ตอบกลับ"] || "").trim();
    if (!sheetName) return { success: false, message: "ไม่พบ Sheet ตอบกลับสำหรับกิจกรรมนี้" };

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) return { success: false, message: "ไม่พบ Sheet: " + sheetName };

    // Serialize duplicate-check + write to prevent simultaneous duplicate rows.
    lock = LockService.getScriptLock();
    lock.waitLock(10000);

    // --- Duplicate check: same school + team (or first member if unnamed team) ---
    const existingData = sheet.getDataRange().getDisplayValues();
    if (!existingData.length) return { success: false, message: "ชีตนี้ยังไม่มีหัวคอลัมน์สำหรับรับข้อมูล" };
    const headers = existingData[0];
    const parsed = parseResponseHeaders(headers);
    if (parsed.schoolIdx === -1 || parsed.nameIndices.length === 0) {
      return { success: false, message: "หัวคอลัมน์ของชีตไม่ครบ กรุณาตรวจสอบคอลัมน์โรงเรียนและชื่อผู้เข้าแข่งขัน" };
    }
    const wantedActNorm = normalizeActivityName_(activityName);
    const linkedActs = activities.filter(a => (a["ชื่อ Sheet ตอบกลับ"] || "").trim() === sheetName);
    const wantedSchool = payload.school.toLowerCase();
    const wantedTeam = payload.teamName.toLowerCase();
    const wantedFirstMember = payload.members[0].name.toLowerCase();
    for (let i = 1; i < existingData.length; i++) {
      const existingAct = resolveRowActivity_(existingData[i], parsed, linkedActs);
      if (!existingAct || normalizeActivityName_(existingAct) !== wantedActNorm) continue;
      const existingSchool = String(existingData[i][parsed.schoolIdx] || "").trim().toLowerCase();
      if (existingSchool !== wantedSchool) continue;
      const existingTeam = parsed.teamIdx !== -1 ? String(existingData[i][parsed.teamIdx] || "").trim().toLowerCase() : "";
      const existingFirstMember = String(existingData[i][parsed.nameIndices[0]] || "").trim().toLowerCase();
      if ((wantedTeam && existingTeam === wantedTeam) || (!wantedTeam && existingFirstMember === wantedFirstMember)) {
        return { success: false, message: "พบข้อมูลทีมนี้ในระบบแล้ว หากต้องการแก้ไข กรุณาติดต่อผู้ดูแลระบบ" };
      }
    }

    // --- Build row in the same column format as Google Form responses ---
    // Format: ประทับเวลา, อีเมล, ชื่อโรงเรียน, รายการแข่งขัน, ระดับชั้น, ชื่อทีม,
    //         [คำนำหน้า1, ชื่อ1, ...up to 6], [ครู1ชื่อ, ครู1เบอร์, ครู2ชื่อ, ครู2เบอร์], ยืนยัน

    const timestamp = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm:ss");
    const row = buildRegistrationRow_(headers, parsed, payload, timestamp);

    // --- Append row ---
    const newRowIndex = sheet.getLastRow() + 1;
    sheet.getRange(newRowIndex, 1, 1, headers.length).setValues([row]);
    CacheService.getScriptCache().remove("REG_COUNTS_CACHE");
    lock.releaseLock();
    lock = null;

    // --- Send pending review email (non-blocking) ---
    var emailResult = { success: false, skipped: true };
    if (PropertiesService.getScriptProperties().getProperty('AUTO_EMAIL_ENABLED') !== 'false') {
      try {
        emailResult = sendConfirmationEmailForRow(sheetName, newRowIndex, "pending");
      } catch (mailErr) {
        console.error("Email error (non-fatal):", mailErr);
      }
    }

    // Generate simple reference number
    const refNo = sheetName.substring(0, 3).toUpperCase() + "-" + String(newRowIndex).padStart(4, "0");

    // --- Send admin notification email (non-blocking) ---
    try {
      sendAdminNewRegistrationAlert_(refNo, payload, timestamp);
    } catch (adminMailErr) {
      console.error("Admin notify email error (non-fatal):", adminMailErr);
    }

    return {
      success: true,
      refNo: refNo,
      emailSent: !!(emailResult && emailResult.success),
      emailSkipped: !!(emailResult && emailResult.skipped),
      message: "ลงทะเบียนสำเร็จ!"
    };

  } catch (err) {
    console.error("submitRegistration error:", err);
    return { success: false, message: "เกิดข้อผิดพลาด: " + err.message };
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function sendAdminNewRegistrationAlert_(refNo, payload, timestamp) {
  const settings = getEmailSettings(null);
  if (!settings.adminNotifyEnabled) return;
  const rawList = String(settings.adminNotifyEmails || "").trim();
  if (!rawList) return;
  const recipients = rawList
    .split(/[,\s;]+/)
    .map(e => e.trim().toLowerCase())
    .filter(e => isValidEmail_(e));
  if (!recipients.length) return;

  const membersHtml = (payload.members || [])
    .map((m, i) => `${i + 1}. ${escapeHtml_((m.prefix ? m.prefix + " " : "") + m.name)}`)
    .join("<br>") || "-";
  const advisorsHtml = (payload.advisors || [])
    .map(a => escapeHtml_(a.name) + (a.phone ? ` (${escapeHtml_(a.phone)})` : ""))
    .join("<br>") || "-";
  const adminUrl = "https://jessicapeegg-netizen.github.io/open-house-satit-vru-2027/admin.html";

  const htmlBody = `
    <div style="font-family: 'Tahoma', sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #4f46e5, #0284c7); color: #ffffff; padding: 18px 22px;">
        <div style="font-size: 12px; opacity: 0.9; font-weight: bold;">🔔 แจ้งเตือนระบบแอดมิน • Open House Satit VRU 2026</div>
        <h2 style="margin: 4px 0 0 0; font-size: 18px;">มีผู้สมัครแข่งขันใหม่เข้ามาในระบบ</h2>
      </div>
      <div style="padding: 20px 22px; color: #334155; font-size: 14px; line-height: 1.6;">
        <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 8px;">
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; width: 34%; font-weight: bold;">รหัสอ้างอิง:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #1e3a8a;">${escapeHtml_(refNo)}</td></tr>
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">เวลาที่สมัคร:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${escapeHtml_(timestamp)}</td></tr>
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">รายการแข่งขัน:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; color: #4338ca;">${escapeHtml_(payload.activityId || "-")}</td></tr>
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">โรงเรียน:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${escapeHtml_(payload.school || "-")}${payload.province ? " จ." + escapeHtml_(payload.province) : ""}</td></tr>
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">ระดับชั้น:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${escapeHtml_(payload.level || "-")}</td></tr>
          ${payload.teamName ? `<tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">ชื่อทีม:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${escapeHtml_(payload.teamName)}</td></tr>` : ""}
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; vertical-align: top;">ผู้เข้าแข่งขัน:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${membersHtml}</td></tr>
          <tr><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold; vertical-align: top;">ครูผู้ควบคุมทีม:</td><td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${advisorsHtml}</td></tr>
          <tr><td style="padding: 8px 10px; font-weight: bold;">อีเมลผู้สมัคร:</td><td style="padding: 8px 10px;">${escapeHtml_(payload.email || "-")}</td></tr>
        </table>
        <div style="text-align: center; margin-top: 18px;">
          <a href="${adminUrl}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 10px 22px; border-radius: 8px; font-weight: bold;">เปิดแดชบอร์ดตรวจสอบและยืนยันสิทธิ์</a>
        </div>
      </div>
    </div>
  `;

  MailApp.sendEmail({
    to: recipients.join(","),
    subject: `🔔 [ผู้สมัครใหม่] ${payload.activityId} - ${payload.school} (${refNo})`,
    htmlBody: htmlBody,
    name: EMAIL_SENDER_NAME
  });
}

// Public Search สำหรับหน้าดาวน์โหลดเกียรติบัตร (ไม่ต้อง Login)
function searchPublicCertificates(keyword) {
  const config = getCertConfig();
  if (!config.certEnabled) {
    return { enabled: false, results: [] };
  }
  if (!keyword || keyword.trim() === "") {
    return { enabled: true, results: [] };
  }
  const kw = keyword.toLowerCase().trim();
  const sheet = ensureCertSheet();
  const data = sheet.getDataRange().getDisplayValues();
  const results = [];

  for (let i = 1; i < data.length; i++) {
    const certNo = (data[i][0] || "").trim();
    const name = (data[i][1] || "").trim();
    const role = (data[i][2] || "").trim();
    const school = (data[i][3] || "").trim();
    const activity = (data[i][4] || "").trim();
    const team = (data[i][6] || "").trim();
    const award = (data[i][7] || "").trim();

    if (name.toLowerCase().includes(kw) || school.toLowerCase().includes(kw) || certNo.toLowerCase().includes(kw)) {
      results.push({ certNo, name, role, school, activity, team, award });
      if (results.length >= PUBLIC_RESULT_LIMIT) break;
    }
  }
  return { enabled: true, results: results };
}

// ============================================================================
// 10. เครื่องมือทดสอบข้อมูลและล้างข้อมูลสำหรับผู้ดูแลระบบ (Admin Tools)
// ============================================================================

const TEST_DATA_MARKER = "[TEST]";

function deleteMatchingRowsBottomUp_(sheet, matcherFn) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const data = sheet.getDataRange().getDisplayValues();
  let deleted = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    if (matcherFn(data[i])) {
      sheet.deleteRow(i + 1);
      deleted++;
    }
  }
  return deleted;
}

function createTestRegistration(token, activityName, testEmail, sendEmail) {
  requireSystemAdmin_(token);

  const activities = getActivities();
  if (!activities.length) throw new Error("ไม่พบรายการกิจกรรมในชีต \"กิจกรรม\"");

  const wantedName = String(activityName || "").trim();
  let activity = wantedName
    ? activities.find(a => normalizeActivityName_(a["ชื่อกิจกรรม"]) === normalizeActivityName_(wantedName))
    : (activities.find(a => isOpenStatus_(a["สถานะ"]) && String(a["ชื่อ Sheet ตอบกลับ"] || "").trim()) || activities[0]);

  if (!activity) throw new Error("ไม่พบรายการแข่งขัน: " + wantedName);

  const sheetName = String(activity["ชื่อ Sheet ตอบกลับ"] || "").trim();
  if (!sheetName) throw new Error("กิจกรรมนี้ยังไม่ได้ระบุ \"ชื่อ Sheet ตอบกลับ\"");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error("ไม่พบชีต: " + sheetName);

  const lastCol = sheet.getLastColumn();
  if (lastCol < 1 || sheet.getLastRow() < 1) throw new Error("ชีต \"" + sheetName + "\" ยังไม่มีหัวคอลัมน์");

  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const parsed = parseResponseHeaders(headers);
  const now = new Date();
  const stamp = Utilities.formatDate(now, "Asia/Bangkok", "HHmmss");
  const timestamp = Utilities.formatDate(now, "Asia/Bangkok", "dd/MM/yyyy HH:mm:ss");
  const cleanEmail = String(testEmail || "").trim();
  const resolvedEmail = isValidEmail_(cleanEmail) ? cleanEmail : "test@satit.vru.ac.th";

  const payload = {
    activityId: String(activity["ชื่อกิจกรรม"] || "").trim(),
    school: TEST_DATA_MARKER + " โรงเรียนทดสอบระบบ Open House",
    province: "ปทุมธานี",
    level: String(activity["ระดับชั้น"] || "มัธยมศึกษาตอนต้น").trim(),
    teamName: TEST_DATA_MARKER + " ทีมทดสอบ-" + stamp,
    email: resolvedEmail,
    members: [{ prefix: "เด็กชาย", name: "ทดสอบ ระบบรับสมัคร" }],
    advisors: [{ name: "ครูทดสอบ ระบบ", phone: "0800000000" }]
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let newRowIndex;
  try {
    const row = buildRegistrationRow_(headers, parsed, payload, timestamp);
    newRowIndex = sheet.getLastRow() + 1;
    sheet.getRange(newRowIndex, 1, 1, headers.length).setValues([row]);
    clearActivitiesCache();
  } finally {
    lock.releaseLock();
  }

  let emailResult = { success: false, skipped: true };
  if (sendEmail) {
    try {
      emailResult = sendConfirmationEmailForRow(sheetName, newRowIndex);
    } catch (err) {
      emailResult = { success: false, message: err.message };
    }
  }

  const refNo = sheetName.substring(0, 3).toUpperCase() + "-" + String(newRowIndex).padStart(4, "0");
  return {
    success: true,
    activity: payload.activityId,
    sheetName: sheetName,
    rowIndex: newRowIndex,
    refNo: refNo,
    emailSent: !!(emailResult && emailResult.success)
  };
}

function clearRegistrationData(token, options) {
  requireSystemAdmin_(token);
  options = options || {};

  const mode = options.mode === "all_rows" ? "all_rows" : "test_only";
  const targetSheet = String(options.targetSheet || "ALL").trim();

  const activities = getActivities();
  const allowedSheets = [...new Set(
    activities.map(a => String(a["ชื่อ Sheet ตอบกลับ"] || "").trim()).filter(Boolean)
  )];
  if (!allowedSheets.length) throw new Error("ไม่พบชีตตอบกลับในชีต \"กิจกรรม\"");

  let targetSheets;
  if (!targetSheet || targetSheet === "ALL") {
    targetSheets = allowedSheets;
  } else {
    if (!allowedSheets.includes(targetSheet)) {
      throw new Error("ไม่อนุญาตให้ล้างข้อมูลชีต \"" + targetSheet + "\"");
    }
    targetSheets = [targetSheet];
  }

  if (mode === "all_rows" && String(options.confirmText || "").trim() !== "ยืนยันล้างข้อมูล") {
    throw new Error("กรุณาพิมพ์คำว่า \"ยืนยันล้างข้อมูล\" ให้ถูกต้องก่อนดำเนินการ");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let deletedRows = 0;
  const affectedSheets = [];

  try {
    if (mode === "test_only") {
      const markerLower = TEST_DATA_MARKER.toLowerCase();
      const hasMarker = row => row.some(cell => String(cell || "").toLowerCase().includes(markerLower));

      targetSheets.forEach(sheetName => {
        const sheet = ss.getSheetByName(sheetName);
        const count = deleteMatchingRowsBottomUp_(sheet, hasMarker);
        if (count > 0) {
          deletedRows += count;
          affectedSheets.push(sheetName + " (" + count + ")");
        }
      });

      const logSheet = ss.getSheetByName(SHEET_EMAIL_LOG);
      const logDeleted = deleteMatchingRowsBottomUp_(logSheet, hasMarker);
      if (logDeleted > 0) {
        deletedRows += logDeleted;
        affectedSheets.push(SHEET_EMAIL_LOG + " (" + logDeleted + ")");
      }

      const certSheet = ss.getSheetByName(SHEET_CERTS);
      const certDeleted = deleteMatchingRowsBottomUp_(certSheet, hasMarker);
      if (certDeleted > 0) {
        deletedRows += certDeleted;
        affectedSheets.push(SHEET_CERTS + " (" + certDeleted + ")");
      }
    } else {
      targetSheets.forEach(sheetName => {
        const sheet = ss.getSheetByName(sheetName);
        if (!sheet) return;
        const lastRow = sheet.getLastRow();
        if (lastRow > 1) {
          const count = lastRow - 1;
          sheet.deleteRows(2, count);
          deletedRows += count;
          affectedSheets.push(sheetName + " (" + count + ")");
        }
      });

      if (options.clearEmailLog) {
        const logSheet = ss.getSheetByName(SHEET_EMAIL_LOG);
        if (logSheet && logSheet.getLastRow() > 1) {
          const count = logSheet.getLastRow() - 1;
          logSheet.deleteRows(2, count);
          deletedRows += count;
          affectedSheets.push(SHEET_EMAIL_LOG + " (" + count + ")");
        }
      }

      if (options.clearCerts) {
        const certSheet = ss.getSheetByName(SHEET_CERTS);
        if (certSheet && certSheet.getLastRow() > 1) {
          const count = certSheet.getLastRow() - 1;
          certSheet.deleteRows(2, count);
          deletedRows += count;
          affectedSheets.push(SHEET_CERTS + " (" + count + ")");
        }
      }
    }

    clearActivitiesCache();
  } finally {
    lock.releaseLock();
  }

  return {
    success: true,
    mode: mode,
    deletedRows: deletedRows,
    affectedSheets: affectedSheets
  };
}

// ============================================================================
// 11. ส่งออกรายงานรายชื่อผู้สมัครเป็น PDF (แยกรายการ / แยกกลุ่มสาระ / รวมทั้งหมด)
// ============================================================================

function exportRegistrationsPDF(token, options) {
  const dash = getDashboardData(token);
  options = options || {};
  const scope = options.scope === "activity" || options.scope === "category" ? options.scope : "all";
  const value = String(options.value || "").trim();

  let list = (dash.registrations || []).slice().reverse(); // เรียงตามลำดับการสมัคร (เก่า -> ใหม่)
  let scopeLabel = "รวมทั้งหมดทุกรายการแข่งขัน";
  let fileTag = "All";

  if (scope === "activity" && value) {
    const wanted = normalizeActivityName_(value);
    list = list.filter(r => normalizeActivityName_(r.activity) === wanted);
    scopeLabel = "รายการแข่งขัน: " + value;
    fileTag = value.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]+/g, "_").slice(0, 40) || "Activity";
  } else if (scope === "category" && value) {
    list = list.filter(r => r.category === value);
    scopeLabel = "กลุ่มสาระ: " + value;
    fileTag = value.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]+/g, "_").slice(0, 40) || "Category";
  }

  // จัดกลุ่มตามรายการแข่งขัน
  const groupsMap = {};
  (dash.byActivity || []).forEach(a => {
    if (scope === "activity" && value && normalizeActivityName_(a.activity) !== normalizeActivityName_(value)) return;
    if (scope === "category" && value && a.category !== value) return;
    groupsMap[a.activity] = { activity: a.activity, category: a.category, rows: [] };
  });
  list.forEach(r => {
    if (!groupsMap[r.activity]) {
      groupsMap[r.activity] = { activity: r.activity, category: r.category, rows: [] };
    }
    groupsMap[r.activity].rows.push(r);
  });

  const groups = Object.values(groupsMap).filter(g => g.rows.length > 0 || scope === "activity");
  const schoolSet = new Set();
  let totalStudents = 0;
  let totalAdvisors = 0;
  list.forEach(r => {
    if (r.school) schoolSet.add(r.school.toLowerCase());
    totalStudents += (r.students || []).length;
    totalAdvisors += (r.advisors || []).length;
  });

  const printedAt = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm น.");
  const sectionsHtml = groups.length
    ? groups.map(g => {
        const rowsHtml = g.rows.length
          ? g.rows.map((r, idx) => {
              const teacherList = (r.advisorContacts && r.advisorContacts.length) ? r.advisorContacts : (r.advisors || []);
              return `
              <tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td>
                  <strong>${escapeHtml_(r.school || "-")}</strong>
                  ${r.team ? `<div style="color:#1d4ed8;font-size:10px;margin-top:2px;">ทีม: ${escapeHtml_(r.team)}</div>` : ""}
                </td>
                <td>${escapeHtml_(r.level || "-")}</td>
                <td>${(r.students || []).length ? r.students.map((s, si) => `${si + 1}. ${escapeHtml_(s)}`).join("<br/>") : "-"}</td>
                <td>${teacherList.length ? teacherList.map((a, ai) => `${teacherList.length > 1 ? (ai + 1) + ". " : ""}${escapeHtml_(a)}`).join("<br/>") : "-"}</td>
                <td>${escapeHtml_(r.note || "")}&nbsp;</td>
              </tr>`;
            }).join("")
          : `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:12px;">ยังไม่มีผู้สมัครในรายการนี้</td></tr>`;

        return `
          <div style="margin-top:14px;page-break-inside:avoid;">
            <div style="background:#eff6ff;border-left:4px solid #1e3a8a;padding:7px 10px;margin-bottom:6px;font-weight:bold;color:#1e3a8a;font-size:12px;">
              ${escapeHtml_(g.activity)}
              <span style="font-weight:normal;color:#475569;font-size:10px;"> (${escapeHtml_(g.category || "-")} • ${g.rows.length} ทีม)</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th style="width:5%;text-align:center;">ที่</th>
                  <th style="width:24%;">โรงเรียน / ชื่อทีม</th>
                  <th style="width:12%;">ระดับชั้น</th>
                  <th style="width:25%;">รายชื่อผู้เข้าแข่งขัน</th>
                  <th style="width:19%;">ครูผู้ควบคุมทีม / เบอร์โทร</th>
                  <th style="width:15%;">หมายเหตุ</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>`;
      }).join("")
    : `<p style="text-align:center;color:#64748b;padding:24px;">ไม่พบข้อมูลผู้สมัครตามเงื่อนไขที่เลือก</p>`;

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: A4 landscape; margin: 11mm; }
    body { font-family: 'Noto Sans Thai', 'Garuda', 'Tahoma', sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
    .doc-header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; margin-bottom: 10px; }
    .doc-title { font-size: 16px; font-weight: bold; color: #1e3a8a; }
    .doc-sub { font-size: 11px; color: #475569; margin-top: 2px; }
    .summary-bar { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 10px; font-size: 11px; }
    .summary-bar span { margin-right: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    thead { display: table-header-group; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; vertical-align: top; text-align: left; line-height: 1.45; }
    th { background: #1e3a8a; color: #ffffff; font-weight: bold; }
    tr:nth-child(even) td { background: #f8fafc; }
    tr { page-break-inside: avoid; }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="doc-title">รายงานรายชื่อผู้สมัคร Open House Satit VRU 2026</div>
      <div class="doc-sub">โรงเรียนสาธิตมหาวิทยาลัยราชภัฏวไลยอลงกรณ์ ในพระบรมราชูปถัมภ์ • ${escapeHtml_(scopeLabel)}</div>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">พิมพ์เมื่อ: ${escapeHtml_(printedAt)}</div>
  </div>
  <div class="summary-bar">
    <span><strong>จำนวนรายการ:</strong> ${groups.length} กิจกรรม</span>
    <span><strong>โรงเรียน:</strong> ${schoolSet.size} แห่ง</span>
    <span><strong>ทีมที่สมัคร:</strong> ${list.length} ทีม</span>
    <span><strong>นักเรียน:</strong> ${totalStudents} คน</span>
    <span><strong>ครูผู้ควบคุม:</strong> ${totalAdvisors} ท่าน</span>
  </div>
  ${sectionsHtml}
</body>
</html>`;

  const dateTag = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyyMMdd_HHmm");
  const filename = `OpenHouse2026_${fileTag}_${dateTag}.pdf`;

  try {
    const pdfBlob = Utilities.newBlob(html, "text/html", "report.html").getAs("application/pdf").setName(filename);
    return {
      success: true,
      filename: filename,
      base64: Utilities.base64Encode(pdfBlob.getBytes()),
      count: list.length
    };
  } catch (err) {
    return {
      success: true,
      filename: filename,
      fallbackHtml: html,
      count: list.length,
      note: err.message
    };
  }
}

// ============================================================================
// 12. ส่วนเสริมระบบแอดมิน (จัดการกิจกรรม / แก้ไข-ลบรายทีม / เช็กอิน / คะแนนตัดสิน)
// ============================================================================

function getAdminActivitiesList(token) {
  requireSystemAdmin_(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getDisplayValues();
  const headers = data[0].map(h => String(h || "").trim());
  const statusIdx = findStatusHeader_(headers);
  const list = [];
  for (let i = 1; i < data.length; i++) {
    const rowObj = { rowIndex: i + 1 };
    headers.forEach((h, idx) => { if (h) rowObj[h] = data[i][idx]; });
    const rawStatus = statusIdx !== -1 ? String(data[i][statusIdx] || "").trim() : String(rowObj["สถานะ"] || "").trim();
    rowObj["สถานะ"] = rawStatus;
    rowObj._isOpen = isOpenStatus_(rawStatus);
    if (String(rowObj["ชื่อกิจกรรม"] || "").trim()) list.push(rowObj);
  }
  return list;
}

function setActivityStatus(token, rowIndex, newStatus) {
  requireSystemAdmin_(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet) throw new Error("ไม่พบชีต " + SHEET_ACTIVITIES);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => String(h || "").trim());
  const statusCol = findStatusHeader_(headers) + 1;
  if (statusCol < 1) throw new Error("ไม่พบคอลัมน์ สถานะ");
  const rIdx = Number(rowIndex);
  if (rIdx < 2 || rIdx > sheet.getLastRow()) throw new Error("ไม่พบแถวรายการที่เลือก");
  const cleanStatus = isOpenStatus_(newStatus) ? "เปิดรับสมัคร" : "ปิดรับสมัคร";
  sheet.getRange(rIdx, statusCol).setValue(cleanStatus);
  clearActivitiesCache();
  return { success: true, status: cleanStatus };
}

function toggleActivityStatus(token, rowIndex) {
  requireSystemAdmin_(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet) throw new Error("ไม่พบชีต " + SHEET_ACTIVITIES);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => String(h || "").trim());
  const statusCol = findStatusHeader_(headers) + 1;
  if (statusCol < 1) throw new Error("ไม่พบคอลัมน์ สถานะ");
  const rIdx = Number(rowIndex);
  if (rIdx < 2 || rIdx > sheet.getLastRow()) throw new Error("ไม่พบแถวรายการที่เลือก");
  const current = String(sheet.getRange(rIdx, statusCol).getDisplayValue() || "").trim();
  const nextStatus = isOpenStatus_(current) ? "ปิดรับสมัคร" : "เปิดรับสมัคร";
  sheet.getRange(rIdx, statusCol).setValue(nextStatus);
  clearActivitiesCache();
  return { success: true, status: nextStatus };
}

function saveAdminActivity(token, payload) {
  requireSystemAdmin_(token);
  payload = payload || {};
  const name = safeCellText_(payload["ชื่อกิจกรรม"], 250);
  if (!name) throw new Error("กรุณากรอกชื่อกิจกรรม");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet) throw new Error("ไม่พบชีต " + SHEET_ACTIVITIES);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => String(h || "").trim());

  const rIdx = Number(payload.rowIndex || 0);
  const fields = ["ชื่อกิจกรรม", "คำอธิบาย", "กลุ่มสาระ", "ลิงก์รายละเอียด", "ลิงก์ประกาศรายชื่อ", "สถานะ", "รูปแบบ", "ระดับชั้น", "ชื่อ Sheet ตอบกลับ"];

  if (rIdx >= 2 && rIdx <= sheet.getLastRow()) {
    const existingRow = sheet.getRange(rIdx, 1, 1, headers.length).getDisplayValues()[0];
    fields.forEach(f => {
      const colIdx = headers.indexOf(f);
      if (colIdx !== -1 && payload[f] !== undefined) {
        existingRow[colIdx] = safeCellText_(payload[f], 500);
      }
    });
    sheet.getRange(rIdx, 1, 1, headers.length).setValues([existingRow]);
  } else {
    const newRow = new Array(headers.length).fill("");
    const idIdx = headers.indexOf("ID");
    if (idIdx !== -1) newRow[idIdx] = String(sheet.getLastRow());
    fields.forEach(f => {
      const colIdx = headers.indexOf(f);
      if (colIdx !== -1 && payload[f] !== undefined) {
        newRow[colIdx] = safeCellText_(payload[f], 500);
      }
    });
    sheet.appendRow(newRow);
  }
  clearActivitiesCache();
  return { success: true };
}

function deleteAdminActivity(token, rowIndex) {
  requireSystemAdmin_(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACTIVITIES);
  if (!sheet) throw new Error("ไม่พบชีต " + SHEET_ACTIVITIES);
  const rIdx = Number(rowIndex || 0);
  if (rIdx < 2 || rIdx > sheet.getLastRow()) throw new Error("ไม่พบแถวรายการแข่งขันที่ต้องการลบ");
  sheet.deleteRow(rIdx);
  clearActivitiesCache();
  return { success: true };
}

function getAllowedResponseSheets_() {
  const activities = getActivities();
  return [...new Set(activities.map(a => String(a["ชื่อ Sheet ตอบกลับ"] || "").trim()).filter(Boolean))];
}

function updateRegistrationRow(token, payload) {
  requireSystemAdmin_(token);
  payload = payload || {};
  const sheetName = String(payload.sheetName || "").trim();
  const rowIndex = Number(payload.rowIndex || 0);
  if (!getAllowedResponseSheets_().includes(sheetName)) throw new Error("ไม่อนุญาตให้แก้ไขชีตนี้");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || rowIndex < 2 || rowIndex > sheet.getLastRow()) throw new Error("ไม่พบแถวข้อมูลที่ต้องการแก้ไข");

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const row = sheet.getRange(rowIndex, 1, 1, lastCol).getDisplayValues()[0];
  const parsed = parseResponseHeaders(headers);

  if (parsed.schoolIdx !== -1 && payload.school !== undefined) row[parsed.schoolIdx] = safeCellText_(payload.school, 200);
  if (parsed.teamIdx !== -1 && payload.team !== undefined) row[parsed.teamIdx] = safeCellText_(payload.team, 150);
  if (parsed.levelIdx !== -1 && payload.level !== undefined) row[parsed.levelIdx] = safeCellText_(payload.level, 100);
  if (parsed.emailIdx !== -1 && payload.email !== undefined) row[parsed.emailIdx] = String(payload.email || "").trim().toLowerCase().slice(0, 200);

  if (Array.isArray(payload.students)) {
    parsed.nameIndices.forEach((colIdx, idx) => {
      const val = safeCellText_(payload.students[idx] || "", 150);
      const hasPrefixCol = colIdx - 1 >= 0 && String(headers[colIdx - 1] || "").includes("คำนำหน้า");
      if (hasPrefixCol) row[colIdx - 1] = "";
      row[colIdx] = val;
    });
  }

  sheet.getRange(rowIndex, 1, 1, lastCol).setValues([row]);
  clearActivitiesCache();
  return { success: true };
}

function deleteRegistrationRow(token, sheetName, rowIndex) {
  requireSystemAdmin_(token);
  const cleanSheet = String(sheetName || "").trim();
  const rIdx = Number(rowIndex || 0);
  if (!getAllowedResponseSheets_().includes(cleanSheet)) throw new Error("ไม่อนุญาตให้ลบข้อมูลจากชีตนี้");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(cleanSheet);
  if (!sheet || rIdx < 2 || rIdx > sheet.getLastRow()) throw new Error("ไม่พบแถวข้อมูลที่ต้องการลบ");

  sheet.deleteRow(rIdx);
  clearActivitiesCache();
  return { success: true };
}

function ensureCheckinSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_CHECKINS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_CHECKINS);
    sheet.appendRow(["Key", "รหัสอ้างอิง", "Sheet", "แถวที่", "รายการแข่งขัน", "โรงเรียน", "ชื่อทีม", "สถานะเช็กอิน", "เวลาเช็กอิน", "ผู้บันทึก"]);
    sheet.getRange("A1:J1").setFontWeight("bold").setBackground("#0f766e").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureScoreSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_SCORES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_SCORES);
    sheet.appendRow(["Key", "รหัสอ้างอิง", "Sheet", "แถวที่", "รายการแข่งขัน", "โรงเรียน", "ชื่อทีม", "คะแนน", "รางวัลที่ได้รับ", "เวลาบันทึก", "ผู้บันทึก"]);
    sheet.getRange("A1:K1").setFontWeight("bold").setBackground("#1e3a8a").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOperationsData(token) {
  requireSession_(token);
  const scores = {};

  const sSheet = ensureScoreSheet_();
  const sData = sSheet.getDataRange().getDisplayValues();
  for (let i = 1; i < sData.length; i++) {
    const key = String(sData[i][0] || "").trim();
    if (!key) continue;
    scores[key] = {
      refNo: sData[i][1],
      score: sData[i][7],
      award: sData[i][8],
      time: sData[i][9],
      by: sData[i][10]
    };
  }

  return { scores: scores };
}

function saveTeamScore(token, payload) {
  const user = requireSession_(token);
  payload = payload || {};
  const sheetName = String(payload.sheetName || "").trim();
  const rowIndex = Number(payload.rowIndex || 0);
  if (!sheetName || rowIndex < 2) throw new Error("ข้อมูลทีมไม่ถูกต้อง");

  const key = sheetName + "_" + rowIndex;
  const refNo = sheetName.substring(0, 3).toUpperCase() + "-" + String(rowIndex).padStart(4, "0");
  const scoreVal = payload.score === "" || payload.score === null || payload.score === undefined ? "" : Number(payload.score);
  if (scoreVal !== "" && (isNaN(scoreVal) || scoreVal < 0 || scoreVal > 100)) {
    throw new Error("กรุณากรอกคะแนนระหว่าง 0 - 100");
  }
  const awardText = safeCellText_(payload.award, 150);
  const nowStr = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm:ss");

  const sheet = ensureScoreSheet_();
  const data = sheet.getDataRange().getDisplayValues();
  const rowValues = [
    key, refNo, sheetName, rowIndex,
    safeCellText_(payload.activity, 200),
    safeCellText_(payload.school, 200),
    safeCellText_(payload.team, 150),
    scoreVal, awardText, nowStr, user.name || user.username
  ];

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0] || "").trim() === key) {
      sheet.getRange(i + 1, 1, 1, rowValues.length).setValues([rowValues]);
      return { success: true, key: key, score: scoreVal, award: awardText, time: nowStr };
    }
  }
  sheet.appendRow(rowValues);
  return { success: true, key: key, score: scoreVal, award: awardText, time: nowStr };
}

function syncScoresToCertificates(token, activityName) {
  requireSession_(token);
  // ซิงค์รายชื่อให้ครบก่อน แล้วจึงอัปเดตรางวัลจากผลคะแนน
  syncCertificatesFromResponses(token);

  const scoreSheet = ensureScoreSheet_();
  const sData = scoreSheet.getDataRange().getDisplayValues();
  const certSheet = ensureCertSheet();
  const cData = certSheet.getDataRange().getDisplayValues();

  const targetNorm = activityName && activityName !== "ALL" ? normalizeActivityName_(activityName) : "";
  const awardMap = {};
  for (let i = 1; i < sData.length; i++) {
    const act = String(sData[i][4] || "").trim();
    const school = String(sData[i][5] || "").trim();
    const team = String(sData[i][6] || "").trim();
    const award = String(sData[i][8] || "").trim();
    if (!award) continue;
    if (targetNorm && normalizeActivityName_(act) !== targetNorm) continue;
    const mapKey = (school + "|" + act + "|" + team).toLowerCase();
    awardMap[mapKey] = award;
  }

  let updated = 0;
  for (let i = 1; i < cData.length; i++) {
    const role = String(cData[i][2] || "").trim();
    if (role !== "ผู้เข้าแข่งขัน") continue; // ครูยังคงบทบาทครูผู้ควบคุมทีมไว้
    const school = String(cData[i][3] || "").trim();
    const act = String(cData[i][4] || "").trim();
    const team = String(cData[i][6] || "").trim();
    const mapKey = (school + "|" + act + "|" + team).toLowerCase();
    if (awardMap[mapKey]) {
      certSheet.getRange(i + 1, 8).setValue(awardMap[mapKey]);
      updated++;
    }
  }

  return { success: true, updated: updated };
}


// ============================================================================
// 13. ระบบจัดการสถานที่ / อาคารแข่งขัน (Locations)
// ============================================================================

function ensureLocationSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_LOCATIONS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_LOCATIONS);
    sheet.appendRow(["รหัสสถานที่", "ชื่ออาคาร", "ชั้น / ห้อง", "กิจกรรมที่จัด", "เวลา / หมายเหตุ", "ลิงก์แผนที่ (Google Maps)", "อัปเดตล่าสุด"]);
    sheet.getRange("A1:G1").setFontWeight("bold").setBackground("#0f766e").setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readLocationRows_() {
  const sheet = ensureLocationSheet_();
  if (sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getDisplayValues();
  const list = [];
  for (let i = 1; i < data.length; i++) {
    const building = String(data[i][1] || "").trim();
    const activity = String(data[i][3] || "").trim();
    if (!building && !activity) continue;
    list.push({
      rowIndex: i + 1,
      code: String(data[i][0] || "").trim(),
      building: building,
      room: String(data[i][2] || "").trim(),
      activity: activity,
      note: String(data[i][4] || "").trim(),
      mapUrl: String(data[i][5] || "").trim(),
      updatedAt: String(data[i][6] || "").trim()
    });
  }
  return list;
}

function findLocationForActivity_(actName) {
  const target = normalizeActivityName_(actName || "");
  if (!target) return null;
  const rows = readLocationRows_();
  for (let i = 0; i < rows.length; i++) {
    const rowAct = normalizeActivityName_(rows[i].activity || "");
    if (!rowAct) continue;
    if (rowAct === target || rowAct.includes(target) || target.includes(rowAct)) {
      return rows[i];
    }
  }
  return null;
}

function getPublicLocations() {
  const rows = readLocationRows_();
  return rows.map(r => ({
    code: r.code,
    building: r.building,
    room: r.room,
    activity: r.activity,
    note: r.note,
    mapUrl: /^https?:\/\//i.test(r.mapUrl || "") ? r.mapUrl : ""
  }));
}

function getAdminLocationsList(token) {
  requireSystemAdmin_(token);
  return readLocationRows_();
}

function saveAdminLocation(token, payload) {
  requireSystemAdmin_(token);
  payload = payload || {};
  const building = safeCellText_(payload.building, 200);
  if (!building) throw new Error("กรุณากรอกชื่ออาคาร");

  const room = safeCellText_(payload.room, 150);
  const activity = safeCellText_(payload.activity, 250);
  const note = safeCellText_(payload.note, 300);
  const rawMapUrl = String(payload.mapUrl || "").trim();
  if (rawMapUrl && !/^https?:\/\//i.test(rawMapUrl)) {
    throw new Error("ลิงก์แผนที่ต้องขึ้นต้นด้วย http:// หรือ https://");
  }
  const mapUrl = rawMapUrl ? safeCellText_(rawMapUrl, 500) : "";
  const nowStr = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm:ss");

  const sheet = ensureLocationSheet_();
  const rIdx = Number(payload.rowIndex || 0);
  if (rIdx >= 2 && rIdx <= sheet.getLastRow()) {
    const existingCode = String(sheet.getRange(rIdx, 1).getDisplayValue() || "").trim() || ("LOC-" + String(rIdx - 1).padStart(3, "0"));
    sheet.getRange(rIdx, 1, 1, 7).setValues([[existingCode, building, room, activity, note, mapUrl, nowStr]]);
  } else {
    const code = safeCellText_(payload.code, 40) || ("LOC-" + String(sheet.getLastRow()).padStart(3, "0"));
    sheet.appendRow([code, building, room, activity, note, mapUrl, nowStr]);
  }
  return { success: true };
}

function deleteAdminLocation(token, rowIndex) {
  requireSystemAdmin_(token);
  const rIdx = Number(rowIndex || 0);
  const sheet = ensureLocationSheet_();
  if (rIdx < 2 || rIdx > sheet.getLastRow()) throw new Error("ไม่พบแถวสถานที่ที่ต้องการลบ");
  sheet.deleteRow(rIdx);
  return { success: true };
}


// ============================================================================
// 14. ระบบดึงผลการแข่งขันจากชีต & ส่งออก PDF (Public & Admin Results)
// ============================================================================

function getPublicActivityResults(activityName) {
  const target = activityName && activityName !== "ALL" ? normalizeActivityName_(activityName) : "";
  const sheet = ensureScoreSheet_();
  if (!sheet || sheet.getLastRow() < 2) {
    return { activity: activityName || "ALL", results: [] };
  }
  const data = sheet.getDataRange().getDisplayValues();
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const act = String(data[i][4] || "").trim();
    const school = String(data[i][5] || "").trim();
    const team = String(data[i][6] || "").trim();
    const scoreRaw = String(data[i][7] || "").trim();
    const award = String(data[i][8] || "").trim();
    const updatedAt = String(data[i][9] || "").trim();
    if (!act && !school) continue;
    if (!scoreRaw && !award) continue;
    if (target && normalizeActivityName_(act) !== target) continue;
    const numScore = scoreRaw !== "" && !isNaN(Number(scoreRaw)) ? Number(scoreRaw) : -1;
    rows.push({
      activity: act,
      school: school,
      team: team,
      score: scoreRaw,
      numericScore: numScore,
      award: award,
      updatedAt: updatedAt
    });
  }

  rows.sort((a, b) => {
    if (a.activity !== b.activity && !target) return a.activity.localeCompare(b.activity, "th");
    if (b.numericScore !== a.numericScore) return b.numericScore - a.numericScore;
    return a.school.localeCompare(b.school, "th");
  });

  const rankCounter = {};
  const results = rows.map(r => {
    const actKey = normalizeActivityName_(r.activity) || "ALL";
    rankCounter[actKey] = (rankCounter[actKey] || 0) + 1;
    return {
      rank: rankCounter[actKey],
      activity: r.activity,
      school: r.school,
      team: r.team,
      score: r.score,
      award: r.award,
      updatedAt: r.updatedAt
    };
  });

  return { activity: activityName || "ALL", results: results };
}

function exportPublicResultsPDF(activityName) {
  const data = getPublicActivityResults(activityName);
  const list = data.results || [];
  const scopeLabel = (activityName && activityName !== "ALL")
    ? ("รายการแข่งขัน: " + activityName)
    : "รวมทั้งหมดทุกรายการแข่งขัน";
  const fileTag = (activityName && activityName !== "ALL")
    ? String(activityName).replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]+/g, "_").slice(0, 40)
    : "All_Results";

  const groupsMap = {};
  list.forEach(r => {
    const key = r.activity || "ทั่วไป";
    if (!groupsMap[key]) groupsMap[key] = [];
    groupsMap[key].push(r);
  });

  const printedAt = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm น.");
  const groups = Object.keys(groupsMap);
  const sectionsHtml = groups.length
    ? groups.map(act => {
        const rowsHtml = groupsMap[act].map(r => `
          <tr>
            <td style="text-align:center;font-weight:bold;">${r.rank}</td>
            <td><strong>${escapeHtml_(r.school || "-")}</strong>${r.team ? `<br><span style="color:#475569;font-size:10px;">ทีม: ${escapeHtml_(r.team)}</span>` : ""}</td>
            <td style="text-align:center;font-weight:bold;color:#1e3a8a;">${escapeHtml_(r.score !== "" ? r.score : "-")}</td>
            <td>${escapeHtml_(r.award || "-")}</td>
          </tr>`).join("");
        return `
          <div style="margin-bottom:14px;">
            <div style="background:#f5f3ff;border-left:4px solid #6d28d9;padding:7px 10px;margin-bottom:6px;font-weight:bold;color:#4c1d95;font-size:12px;">
              ${escapeHtml_(act)} <span style="font-weight:normal;color:#475569;font-size:10px;">(${groupsMap[act].length} ทีม)</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th style="width:10%;text-align:center;">อันดับ</th>
                  <th style="width:42%;">โรงเรียน / ชื่อทีม</th>
                  <th style="width:14%;text-align:center;">คะแนน</th>
                  <th style="width:34%;">รางวัลที่ได้รับ</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>`;
      }).join("")
    : `<p style="text-align:center;color:#64748b;padding:24px;">ยังไม่มีผลการแข่งขันที่บันทึกในระบบ</p>`;

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: 'Noto Sans Thai', 'Garuda', 'Tahoma', sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
    .doc-header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #4c1d95; padding-bottom: 8px; margin-bottom: 12px; }
    .doc-title { font-size: 16px; font-weight: bold; color: #4c1d95; }
    .doc-sub { font-size: 11px; color: #475569; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    thead { display: table-header-group; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; vertical-align: middle; text-align: left; line-height: 1.45; }
    th { background: #4c1d95; color: #ffffff; font-weight: bold; }
    tr:nth-child(even) td { background: #f8fafc; }
    tr { page-break-inside: avoid; }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="doc-title">ประกาศผลการแข่งขัน Open House Satit VRU 2026</div>
      <div class="doc-sub">โรงเรียนสาธิตมหาวิทยาลัยราชภัฏวไลยอลงกรณ์ ในพระบรมราชูปถัมภ์ • ${escapeHtml_(scopeLabel)}</div>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">พิมพ์เมื่อ: ${escapeHtml_(printedAt)}</div>
  </div>
  ${sectionsHtml}
</body>
</html>`;

  const dateTag = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyyMMdd_HHmm");
  const filename = `OpenHouse2026_Results_${fileTag}_${dateTag}.pdf`;

  try {
    const pdfBlob = Utilities.newBlob(html, "text/html", "results.html").getAs("application/pdf").setName(filename);
    return {
      success: true,
      filename: filename,
      base64: Utilities.base64Encode(pdfBlob.getBytes()),
      count: list.length
    };
  } catch (err) {
    return {
      success: true,
      filename: filename,
      fallbackHtml: html,
      count: list.length
    };
  }
}


// ============================================================================
// 15. ศูนย์ทดสอบข้อมูลทุกระบบ (Full System Diagnostics & Demo Seeder)
// ============================================================================

function runFullSystemDiagnostics(token) {
  requireSystemAdmin_(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const checks = [];

  // 1. กิจกรรม
  const actSheet = ss.getSheetByName(SHEET_ACTIVITIES);
  const activities = getActivities();
  const openCount = activities.filter(a => isOpenStatus_(a["สถานะ"])).length;
  const linkedSheets = [...new Set(activities.map(a => String(a["ชื่อ Sheet ตอบกลับ"] || "").trim()).filter(Boolean))];
  const missingSheets = linkedSheets.filter(name => !ss.getSheetByName(name));
  checks.push({
    key: "activities",
    title: "ระบบกิจกรรม & ชีตตอบกลับ",
    status: !actSheet || !activities.length ? "fail" : (missingSheets.length ? "warn" : "pass"),
    summary: `พบ ${activities.length} กิจกรรม (เปิดรับสมัคร ${openCount})`,
    detail: missingSheets.length ? `ยังไม่มีชีตตอบกลับ: ${missingSheets.join(", ")}` : `เชื่อมชีตตอบกลับครบ ${linkedSheets.length} ชีต`
  });

  // 2. สถานที่ / อาคาร
  const locs = readLocationRows_();
  const withMap = locs.filter(l => /^https?:\/\//i.test(l.mapUrl || "")).length;
  checks.push({
    key: "locations",
    title: "ระบบสถานที่ & แผนที่",
    status: locs.length ? "pass" : "warn",
    summary: `บันทึกสถานที่แล้ว ${locs.length} รายการ`,
    detail: locs.length ? `มีลิงก์ Google Maps ${withMap} / ${locs.length} รายการ` : "ยังไม่มีข้อมูลสถานที่ (เพิ่มได้ในแท็บ สถานที่ / อาคาร)"
  });

  // 3. ผู้สมัคร & อีเมล
  let totalRegs = 0;
  linkedSheets.forEach(sName => {
    const sh = ss.getSheetByName(sName);
    if (sh && sh.getLastRow() > 1) totalRegs += (sh.getLastRow() - 1);
  });
  let mailQuota = null;
  let mailNote = "";
  try {
    mailQuota = MailApp.getRemainingDailyQuota();
    mailNote = `โควต้าส่งอีเมลวันนี้เหลือ ${mailQuota} ฉบับ`;
  } catch (e) {
    mailNote = "ยังไม่ได้อนุมัติสิทธิ์ MailApp (รัน authorizeAppPermissions เพื่อเปิดส่งอีเมล)";
  }
  const emailCfg = getEmailSettings(token);
  checks.push({
    key: "registrations_email",
    title: "ระบบผู้สมัคร & อีเมลอัตโนมัติ",
    status: mailQuota === null ? "warn" : "pass",
    summary: `ผู้สมัครทั้งหมด ${totalRegs} ทีม`,
    detail: `${mailNote} • ส่งอัตโนมัติ: ${emailCfg.autoEnabled ? "เปิด" : "ปิด"}`
  });

  // 4. ผลคะแนน & PDF
  const sSheet = ensureScoreSheet_();
  const sCount = Math.max(0, sSheet.getLastRow() - 1);
  const pubRes = getPublicActivityResults("ALL");
  checks.push({
    key: "scores_results",
    title: "ระบบผลคะแนน & ประกาศผล PDF",
    status: "pass",
    summary: `บันทึกคะแนนแล้ว ${sCount} ทีม`,
    detail: `ดึงผลสาธารณะได้ ${(pubRes.results || []).length} รายการ พร้อมส่งออก PDF`
  });

  // 6. เกียรติบัตร
  const certSheet = ensureCertSheet();
  const certCount = Math.max(0, certSheet.getLastRow() - 1);
  const certCfg = getCertConfig();
  checks.push({
    key: "certificates",
    title: "ระบบเกียรติบัตรออนไลน์",
    status: certCfg.templateFileId ? "pass" : "warn",
    summary: `รายชื่อเกียรติบัตร ${certCount} รายการ`,
    detail: certCfg.templateFileId ? "อัปโหลดแม่แบบเกียรติบัตรแล้ว" : "ยังไม่ได้อัปโหลดภาพแม่แบบเกียรติบัตร"
  });

  return {
    success: true,
    checkedAt: Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm:ss"),
    checks: checks
  };
}

function seedDemoDataAllSystems(token) {
  requireSystemAdmin_(token);
  // 1. สร้างใบสมัครทดสอบ
  const regRes = createTestRegistration(token, "", "", false);

  // 2. สร้างสถานที่ทดสอบ (ถ้ายังไม่มีสถานที่ของกิจกรรมนี้)
  let locationAdded = false;
  if (!findLocationForActivity_(regRes.activity)) {
    saveAdminLocation(token, {
      code: "LOC-TEST",
      building: "[TEST] อาคาร 100 ปี สมเด็จพระศรีนครินทร์",
      room: "ชั้น 3 ห้อง 302 (ทดสอบ)",
      activity: regRes.activity,
      note: "[TEST] ลงทะเบียน 08.00 น. เริ่มแข่งขัน 09.00 น.",
      mapUrl: "https://maps.google.com/?q=14.1327,100.6166"
    });
    locationAdded = true;
  }

  // 3. บันทึกผลคะแนนทดสอบ
  saveTeamScore(token, {
    sheetName: regRes.sheetName,
    rowIndex: regRes.rowIndex,
    activity: regRes.activity,
    school: "[TEST] โรงเรียนทดสอบระบบ Open House",
    team: "[TEST] ทีมทดสอบอัตโนมัติ",
    score: 95,
    award: "รางวัลชนะเลิศ เหรียญทอง"
  });

  // 5. ซิงค์รางวัลเข้าเกียรติบัตร
  const certSync = syncScoresToCertificates(token, regRes.activity);

  return {
    success: true,
    activity: regRes.activity,
    sheetName: regRes.sheetName,
    rowIndex: regRes.rowIndex,
    refNo: regRes.refNo,
    locationAdded: locationAdded,
    certUpdated: certSync ? Number(certSync.updated || 0) : 0
  };
}

function deleteMatchingTestRows_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const data = sheet.getDataRange().getDisplayValues();
  let removed = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    const joined = data[i].join(" ").toLowerCase();
    if (joined.includes("[test]") || joined.includes("โรงเรียนทดสอบระบบ") || joined.includes("loc-test")) {
      sheet.deleteRow(i + 1);
      removed++;
    }
  }
  return removed;
}

function cleanupDemoDataAllSystems(token) {
  requireSystemAdmin_(token);
  const regClear = clearRegistrationData(token, { mode: "test_only", targetSheet: "ALL" });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const extraDeleted = {
    checkins: deleteMatchingTestRows_(ss.getSheetByName(SHEET_CHECKINS)),
    scores: deleteMatchingTestRows_(ss.getSheetByName(SHEET_SCORES)),
    locations: deleteMatchingTestRows_(ss.getSheetByName(SHEET_LOCATIONS))
  };
  return {
    success: true,
    regDeleted: Number((regClear && regClear.deletedRows) || 0),
    extraDeleted: extraDeleted
  };
}


// ============================================================================
// 16. เอกสารวันงานสำหรับกรรมการ (PDF)
// ============================================================================

function exportEventDayFormsPDF(token, activityName) {
  const dash = getDashboardData(token);
  const target = activityName && activityName !== "ALL" ? normalizeActivityName_(activityName) : "";
  let list = (dash.registrations || []).slice().reverse();
  if (target) {
    list = list.filter(r => normalizeActivityName_(r.activity) === target);
  }

  const groupsMap = {};
  list.forEach(r => {
    const act = r.activity || "ทั่วไป";
    if (!groupsMap[act]) groupsMap[act] = [];
    groupsMap[act].push(r);
  });

  const printedAt = Utilities.formatDate(new Date(), "Asia/Bangkok", "dd/MM/yyyy HH:mm น.");
  const acts = Object.keys(groupsMap);
  const sectionsHtml = acts.length
    ? acts.map(act => {
        const loc = findLocationForActivity_(act);
        const locStr = loc
          ? `${escapeHtml_(loc.building)}${loc.room ? " (" + escapeHtml_(loc.room) + ")" : ""}${loc.note ? " • " + escapeHtml_(loc.note) : ""}`
          : "ยังไม่ระบุสถานที่แข่งขัน";
        const rowsHtml = groupsMap[act].map((r, idx) => {
          const refNo = String(r.sheetName || "").substring(0, 3).toUpperCase() + "-" + String(r.rowIndex).padStart(4, "0");
          return `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td style="font-family:monospace;font-size:10px;text-align:center;">${escapeHtml_(refNo)}</td>
              <td><strong>${escapeHtml_(r.school || "-")}</strong>${r.team ? `<br><span style="color:#475569;font-size:9.5px;">ทีม: ${escapeHtml_(r.team)}</span>` : ""}</td>
              <td style="font-size:9.5px;">${(r.students || []).map(escapeHtml_).join("<br>") || "-"}</td>
              <td></td>
              <td></td>
              <td></td>
            </tr>`;
        }).join("");

        return `
          <div style="page-break-after:auto;margin-bottom:16px;">
            <div style="background:#ecfdf5;border-left:4px solid #047857;padding:8px 10px;margin-bottom:6px;">
              <div style="font-weight:bold;color:#065f46;font-size:12px;">${escapeHtml_(act)} (${groupsMap[act].length} ทีม)</div>
              <div style="font-size:10px;color:#047857;margin-top:2px;">สถานที่: ${locStr}</div>
            </div>
            <table>
              <thead>
                <tr>
                  <th style="width:5%;text-align:center;">ที่</th>
                  <th style="width:11%;text-align:center;">รหัสทีม</th>
                  <th style="width:24%;">โรงเรียน / ชื่อทีม</th>
                  <th style="width:24%;">ผู้เข้าแข่งขัน</th>
                  <th style="width:14%;text-align:center;">ลงชื่อเข้าห้องสอบ</th>
                  <th style="width:10%;text-align:center;">คะแนน</th>
                  <th style="width:12%;text-align:center;">หมายเหตุกรรมการ</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>`;
      }).join("")
    : `<p style="text-align:center;color:#64748b;padding:24px;">ไม่พบรายชื่อผู้สมัครสำหรับรายการที่เลือก</p>`;

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: A4 landscape; margin: 11mm; }
    body { font-family: 'Noto Sans Thai', 'Garuda', 'Tahoma', sans-serif; font-size: 10.5px; color: #0f172a; margin: 0; }
    .doc-header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #047857; padding-bottom: 8px; margin-bottom: 10px; }
    .doc-title { font-size: 15px; font-weight: bold; color: #065f46; }
    .doc-sub { font-size: 10.5px; color: #475569; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; }
    thead { display: table-header-group; }
    th, td { border: 1px solid #94a3b8; padding: 7px 6px; vertical-align: middle; text-align: left; }
    th { background: #065f46; color: #ffffff; font-weight: bold; }
    tr { page-break-inside: avoid; }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="doc-title">ใบลงทะเบียนหน้าห้องแข่งขัน & ใบบันทึกคะแนนกรรมการ</div>
      <div class="doc-sub">Open House Satit VRU 2026 • ${escapeHtml_(activityName && activityName !== "ALL" ? activityName : "ทุกรายการแข่งขัน")}</div>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">พิมพ์เมื่อ: ${escapeHtml_(printedAt)}</div>
  </div>
  ${sectionsHtml}
</body>
</html>`;

  const dateTag = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyyMMdd_HHmm");
  const filename = `OpenHouse2026_EventForms_${dateTag}.pdf`;
  try {
    const pdfBlob = Utilities.newBlob(html, "text/html", "event_forms.html").getAs("application/pdf").setName(filename);
    return { success: true, filename: filename, base64: Utilities.base64Encode(pdfBlob.getBytes()), count: list.length };
  } catch (err) {
    return { success: true, filename: filename, fallbackHtml: html, count: list.length };
  }
}
