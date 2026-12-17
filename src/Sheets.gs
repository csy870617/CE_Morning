/**
 * 스프레드시트 읽기/쓰기 (설정, 로테이션 명단, 예외).
 */

var CE_TAB = {
  SETTINGS: '설정',
  ROTATION: '로테이션',
  CALENDAR: '달력(예외자)',
  STORE: '_달력저장'
};

/** 생명의 삶(두란노 QT) 묵상 달력 주소 */
var CE_QT_URL = 'https://www.duranno.com/qt/view/calendar.asp';

/** 예전에 쓰던 탭 이름. 열어 보고 있으면 새 이름으로 바꿔 줍니다. */
var CE_LEGACY_TAB_NAMES = [
  { from: '달력', to: '달력(예외자)' }
];

/** 화면에 보이는 탭 순서 (월별 표는 이 앞에 옵니다). */
var CE_TAB_ORDER = ['달력(예외자)', '로테이션', '설정'];

function ceRenameLegacyTabs() {
  var ss = ceSS();
  var renamed = [];
  for (var i = 0; i < CE_LEGACY_TAB_NAMES.length; i++) {
    var pair = CE_LEGACY_TAB_NAMES[i];
    var old = ss.getSheetByName(pair.from);
    if (old && !ss.getSheetByName(pair.to)) {
      old.setName(pair.to);
      renamed.push(pair.from + ' → ' + pair.to);
    }
  }
  return renamed;
}

/** 월별 표 시트인지 ('2026-09' 모양) */
function ceIsMonthSheetName(name) {
  return /^\d{4}-\d{2}$/.test(String(name));
}

/**
 * 탭 순서를 맞춥니다.
 *   방금 만든 표 → 나머지 월별 표(최근 달 먼저) → 달력(예외자) → 로테이션 → 설정
 * 숨긴 탭은 건드리지 않습니다.
 */
function ceOrderTabs(frontSheetName) {
  var ss = ceSS();
  var names = [];

  if (frontSheetName && ss.getSheetByName(frontSheetName)) names.push(frontSheetName);

  var months = [];
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var n = sheets[i].getName();
    if (ceIsMonthSheetName(n) && n !== frontSheetName) months.push(n);
  }
  months.sort();
  months.reverse();
  names = names.concat(months);

  for (var t = 0; t < CE_TAB_ORDER.length; t++) {
    if (ss.getSheetByName(CE_TAB_ORDER[t])) names.push(CE_TAB_ORDER[t]);
  }

  var pos = 1;
  for (var k = 0; k < names.length; k++) {
    var sh = ss.getSheetByName(names[k]);
    if (!sh || sh.isSheetHidden()) continue;
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(pos);
    pos++;
  }
  return names;
}

var CE_COLOR = {
  TITLE_BG: '#434343',
  HEAD_BG: '#588fad',
  BAND_BG: '#efefef',
  HOLIDAY_BG: '#f4cccc',        // 휴일 - 연한 빨강
  WARN_BG: '#ea9999',           // 채우지 못한 칸 - 좀 더 진한 빨강
  PICK_SERMON_BG: '#ffe599',    // 이름 체크: 설교자 줄 - 노랑
  PICK_OTHER_BG: '#d9ead3',     // 이름 체크: 현관안내 - 연한 초록
  PICK_SUB_BG: '#cfe2f3',       // 이름 체크: 기도 백업 - 하늘색
  OUT_OF_MONTH: '#999999',
  PASSAGE: '#3d5a80',           // 본문 줄 글자
  BORDER: '#b7b7b7'
};

function ceSS() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ceTz() {
  return ceSS().getSpreadsheetTimeZone();
}

/** 오늘 날짜 'YYYY-MM-DD' (스프레드시트 시간대 기준) */
function ceTodayIso() {
  return Utilities.formatDate(new Date(), ceTz(), 'yyyy-MM-dd');
}

/** 시트를 가져오고, 없으면 만듭니다. */
function ceSheet(name, createIfMissing) {
  var ss = ceSS();
  var sh = ss.getSheetByName(name);
  if (!sh && createIfMissing) sh = ss.insertSheet(name);
  return sh;
}

/** 셀 값이 날짜든 문자열이든 'YYYY-MM-DD' 로 바꿉니다. */
function ceCellToIso(v) {
  if (v == null || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, ceTz(), 'yyyy-MM-dd');
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return '';
  var mm = Number(m[2]);
  var dd = Number(m[3]);
  return m[1] + '-' + (mm < 10 ? '0' + mm : mm) + '-' + (dd < 10 ? '0' + dd : dd);
}

/* ------------------------------------------------------------------ */
/* 설정                                                                */
/* ------------------------------------------------------------------ */

var CE_BACKUP_DOWS_KEY = '기도 백업 요일';
/* 이 달은 지난달 표와 상관없이 모든 명단을 맨 위 사람부터 다시 시작합니다 (리셋) */
var CE_RESTART_KEY = '처음부터 시작하는 달';
/* 예전 설정 이름 (수요일·토요일 기도 백업을 따로 돌리던 때) */
var CE_OLD_BACKUP_WED_KEYS = ['기도 백업(수) 요일', '수요백업 요일', '수요현관 요일', '수요저녁 요일'];
var CE_OLD_BACKUP_SAT_KEYS = ['기도 백업(토) 요일', '토요백업 요일', '토요찬양 요일'];

function ceReadConfig() {
  var sh = ceSheet(CE_TAB.SETTINGS, false);
  if (!sh) throw new Error('"' + CE_TAB.SETTINGS + '" 탭이 없습니다. 메뉴에서 [초기 설정 만들기] 를 먼저 눌러 주세요.');

  var values = sh.getRange(1, 1, sh.getLastRow(), 2).getValues();
  var map = {};
  for (var i = 0; i < values.length; i++) {
    var key = String(values[i][0]).trim();
    if (key) map[key] = values[i][1];
  }

  var anchor = ceCellToIso(map['로테이션 시작일']);
  if (!anchor) throw new Error('"' + CE_TAB.SETTINGS + '" 탭의 [로테이션 시작일] 을 YYYY-MM-DD 형식으로 채워 주세요.');

  function pick(keys, fallback) {
    for (var k = 0; k < keys.length; k++) {
      var v = map[keys[k]];
      if (v !== undefined && String(v).trim() !== '') return v;
    }
    return fallback;
  }

  /**
   * 요일 설정을 읽습니다.
   *  - 비어 있으면 기본값을 씁니다
   *  - 적혀 있는데 하나도 못 알아보면 알려 줍니다. 그냥 넘기면 그 요일이 하나도
   *    없는 셈이 되어, 아무 설명도 없이 빈 표가 나옵니다
   *  - 표는 월~토만 보여 주므로 주일(일)은 뺍니다. 넣어 두면 그날 배정이
   *    보이지도 않으면서 로테이션 순번만 소모됩니다
   */
  function dows(keys, fallback, label) {
    var raw = pick(keys, fallback);
    var txt = String(raw == null ? '' : raw).trim();
    var list = ceParseDowList(txt === '' ? fallback : raw);
    if (!list.length) {
      throw new Error('"' + CE_TAB.SETTINGS + '" 탭의 [' + label + '] 을 알아볼 수 없습니다. ' +
        '월,화,수,목,금,토 처럼 적어 주세요. (지금 적힌 값: ' + txt + ')');
    }
    var weekOnly = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] >= 1 && list[i] <= 6) weekOnly.push(list[i]);
    }
    if (!weekOnly.length) {
      throw new Error('"' + CE_TAB.SETTINGS + '" 탭의 [' + label + '] 에 월~토 중 하나는 있어야 합니다. ' +
        '표는 월요일부터 토요일까지만 보여 줍니다. (지금 적힌 값: ' + txt + ')');
    }
    return weekOnly;
  }

  // 기도 백업 요일. 예전에는 수요일·토요일을 따로 적었으므로, 새 항목이 없으면
  // 예전 두 항목을 합쳐 씁니다.
  var backupDows;
  if (String(pick([CE_BACKUP_DOWS_KEY], '')).trim() !== '') {
    backupDows = dows([CE_BACKUP_DOWS_KEY], '수,토', CE_BACKUP_DOWS_KEY);
  } else {
    backupDows = ceBackupDows({
      doorDows: dows(CE_OLD_BACKUP_WED_KEYS, '수', CE_OLD_BACKUP_WED_KEYS[0]),
      praiseDows: dows(CE_OLD_BACKUP_SAT_KEYS, '토', CE_OLD_BACKUP_SAT_KEYS[0])
    });
  }

  // 리셋한 달. 비어 있으면 늘 지난달에 이어서 돕니다.
  var restartRaw = map[CE_RESTART_KEY];
  var restartYm = '';
  if (restartRaw !== undefined && String(restartRaw).trim() !== '') {
    var rym = ceParseYearMonth(restartRaw);
    if (!rym) {
      throw new Error('"' + CE_TAB.SETTINGS + '" 탭의 [' + CE_RESTART_KEY + '] 을 알아볼 수 없습니다. ' +
        '2027-01 처럼 적거나 비워 두세요. (지금 적힌 값: ' + String(restartRaw).trim() + ')');
    }
    restartYm = ceFormatYearMonth(rym.year, rym.month);
  }

  return {
    anchor: anchor,
    restartYm: restartYm,
    dawnDows: dows(['새벽예배 요일'], '월,화,수,목,금,토', '새벽예배 요일'),
    satDows: dows(['토요 별도 요일', '토요별도 요일'], '토', '토요 별도 요일'),
    backupDows: ceBackupDows({ backupDows: backupDows })
  };
}

/* ------------------------------------------------------------------ */
/* 로테이션 명단                                                       */
/* ------------------------------------------------------------------ */

/**
 * 명단 열 정의. 열 위치가 아니라 1행 머리글 이름으로 찾습니다.
 * 그래야 열 순서를 바꾸거나 중간에 열을 끼워 넣어도 어긋나지 않습니다.
 *  header     1행에 넣을 이름
 *  note       머리글에 붙일 메모 (초기 설정을 다시 누르면 최신 내용으로 갱신됩니다)
 *  renameFrom 예전에 쓰던 머리글. 이 이름이 적혀 있으면 header 로 바꿔 줍니다.
 *             (뜻이 달라진 이름만 적습니다. '설교자' 처럼 그냥 다르게
 *              쓰신 이름은 그대로 두고 알아보기만 합니다.)
 */
var CE_HALF_NOTE = ' 이름 옆에 (하프) 라고 적으면 두 바퀴에 한 번만(첫 바퀴에) 섭니다. 예) 홍길동(하프)';
var CE_ROTATION_COLUMNS = [
  { key: 'sermon', header: '설교',
    note: '평일 새벽 설교자 명단.' + CE_HALF_NOTE },
  { key: 'satSermon', header: '토요설교',
    note: '토요일 설교자 명단. 비워 두면 [설교] 명단으로 그냥 이어서 돕니다.' + CE_HALF_NOTE },
  { key: 'backup', header: '기도 백업',
    note: '기도 백업 명단. 한 주에 두 명이 그 주 수요일·토요일을 함께 맡고, ' +
      '다음 주에는 다음 두 명이 맡습니다. 그날 설교자와 겹쳐도 바꾸지 않고 순서대로 돕니다.' + CE_HALF_NOTE,
    renameFrom: ['기도 백업(수)', '수요백업', '수요현관', '수요저녁 현관', '현관'] },
  { key: 'holidaySermon', header: '휴일(설교)',
    note: '달력(예외자)에 [휴일] 로 적은 날의 설교자 명단. 평일·토요 순번과 따로 돕니다. ' +
      '비워 두면 그 칸은 빈 칸으로 남습니다 (직접 입력).' },
  { key: 'usher', header: '현관안내',
    note: '현관안내 명단. 수요일이 든 주마다 두 명씩, 표 오른쪽 I열에 들어갑니다. ' +
      '그 주 기도 백업 두 사람과는 겹치지 않게 하고, 설교자와는 겹쳐도 됩니다. ' +
      '그 주 수요일·토요일 중 하루라도 빠지는 사람은 그 주를 건너뛰고 다음 주에 먼저 섭니다. ' +
      "그냥 [휴일] 로는 비우지 않고, 그 주 수요일이나 토요일에 [휴일(현관안내)] 라고 적은 주만 비웁니다." + CE_HALF_NOTE }
];

function ceNormalizeHeader(v) {
  return String(v == null ? '' : v).replace(/\s+/g, '');
}

/**
 * 머리글 한 칸이 어느 명단인지 알아냅니다.
 * '설교자', '토요 설교', '기도백업(수)', '수요백업' 처럼 조금 달라도 낱말로 찾습니다.
 * 안내 문구가 머리글로 오인되지 않게 짧은 글만 봅니다.
 * 방송실은 이제 없으므로 '방송'·'토요방송'·'휴일(백업)' 열은 읽지 않습니다.
 */
function ceMatchRotationKey(header) {
  var h = ceNormalizeHeader(header);
  if (!h || h.length > 10) return '';
  if (/[.,!?]/.test(h)) return '';

  // '현관안내' 가 '현관'(예전 수요백업) 으로 읽히지 않도록 먼저 봅니다.
  if (h.indexOf('안내') >= 0) return 'usher';
  if (h.indexOf('방송') >= 0) return '';

  if (h.indexOf('휴일') >= 0) {
    if (h.indexOf('설교') >= 0) return 'holidaySermon';
    return '';
  }

  var sat = h.indexOf('토') >= 0;
  var wed = h.indexOf('수') >= 0;

  // 기도 백업은 이제 하나입니다. 예전 토요일 쪽 열(기도 백업(토)·토요백업·토요찬양)은
  // 'oldSatBackup' 으로 알아만 두고 읽지는 않습니다. 초기 설정 때 그 열을 지웁니다.
  // 예전 이름과 똑같을 때만 그렇게 봅니다. 비슷한 다른 열은 명단으로 읽지도, 지우지도 않습니다.
  if (CE_OLD_SAT_BACKUP_HEADERS.indexOf(h) >= 0) return 'oldSatBackup';
  if (h.indexOf('찬양') >= 0) return '';
  if (h.indexOf('현관') >= 0) return 'backup';          // 예전 이름: 수요현관
  if (h.indexOf('백업') >= 0) {
    if (sat && !wed) return '';
    return 'backup';
  }
  if (h.indexOf('설교') >= 0) return sat ? 'satSermon' : 'sermon';
  return '';
}

/* 예전에 이 프로그램이 만들던 토요일 기도 백업 열 이름 (띄어쓰기 없이).
   이 이름 그대로일 때만 '예전 열' 로 보고 초기 설정 때 지웁니다.
   '찬양인도' 처럼 따로 만들어 쓰시는 열은 이름에 찬양·토요가 들어 있어도 건드리지 않습니다. */
var CE_OLD_SAT_BACKUP_HEADERS = ['기도백업(토)', '토요기도백업', '토요백업', '토요찬양', '토요찬양담당'];

/** 머리글 이름 -> 열 번호(1부터). 못 찾은 명단은 빠집니다. */
function ceRotationColumnMap(sh) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var found = {};
  for (var c = 0; c < headers.length; c++) {
    var key = ceMatchRotationKey(headers[c]);
    if (key && !found[key]) found[key] = c + 1;
  }
  return found;
}

/** 1 -> 'A', 27 -> 'AA' */
function ceColumnLetter(col) {
  var out = '';
  var n = col;
  while (n > 0) {
    var rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function ceEmptyRotations() {
  var rot = {};
  for (var i = 0; i < CE_ROTATION_COLUMNS.length; i++) rot[CE_ROTATION_COLUMNS[i].key] = [];
  return rot;
}

function ceReadRotations() {
  var sh = ceSheet(CE_TAB.ROTATION, false);
  if (!sh) throw new Error('"' + CE_TAB.ROTATION + '" 탭이 없습니다. 메뉴에서 [초기 설정 만들기] 를 먼저 눌러 주세요.');

  var rot = ceEmptyRotations();
  var colMap = ceRotationColumnMap(sh);
  rot._columns = colMap;

  var lastRow = sh.getLastRow();
  if (lastRow < 2) return rot;

  var lastCol = Math.max(sh.getLastColumn(), 1);
  var values = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();

  rot._people = {};
  for (var key in colMap) {
    if (!Object.prototype.hasOwnProperty.call(colMap, key)) continue;
    if (!Object.prototype.hasOwnProperty.call(rot, key)) continue;   // 이제 쓰지 않는 열
    var col = colMap[key] - 1;
    var raw = [];
    for (var r = 0; r < values.length; r++) {
      var name = String(values[r][col] == null ? '' : values[r][col]).trim();
      if (name) raw.push(name);
    }
    // (하프) 가 붙은 사람은 두 바퀴에 한 번만 서도록 명단을 풉니다.
    rot[key] = ceExpandHalf(raw);
    rot._people[key] = raw.length;
  }
  return rot;
}

/* ------------------------------------------------------------------ */
/* 예외 - 달력 탭에 적어 둔 휴가·휴일                                   */
/* ------------------------------------------------------------------ */

/**
 * 역할을 달력·저장소에 적을 글자로 바꿉니다.
 * 여기 빠진 역할이 있으면 '전체' 로 적혀 역할 범위가 날아가므로,
 * CE_ROLE 에 역할을 더할 때 이 함수도 같이 손봐야 합니다.
 */
function ceRoleLabel(role) {
  if (role === CE_ROLE.SERMON) return '설교';
  if (role === CE_ROLE.BACKUP) return '기도백업';
  if (role === CE_ROLE.USHER) return '현관안내';
  return '전체';
}

/* ------------------------------------------------------------------ */
/* 달력 저장소 (_달력저장 숨김 탭)                                      */
/*                                                                     */
/* 달력은 한 번에 한 달만 보여 주므로, 달을 옮길 때 지금 화면 내용을     */
/* 여기에 넣어 두고 새 달 내용을 꺼내 옵니다.                           */
/* ------------------------------------------------------------------ */

/* 1행: A~C 머리글, E·F 지금 그려 둔 달, H 경고 글, J 달력 틀 모양 번호 (틀을 바꾸면 한 번 전체를 다시 그림) */
var CE_STORE = { SHOWN_LABEL_COL: 5, SHOWN_VALUE_COL: 6, WARN_COL: 8, LAYOUT_COL: 10 };
var CE_STORE_WARNING = '※ [' + CE_TAB.CALENDAR + '] 에 적은 빠지는 사람 기록을 달마다 모아 두는 곳입니다. ' +
  '이 탭을 지우거나 고치면 적어 둔 기록이 사라집니다.';

function ceStoreSheet() {
  var sh = ceSheet(CE_TAB.STORE, true);
  if (String(sh.getRange(1, 1).getValue()).trim() !== '날짜') {
    sh.getRange(1, 1, 1, 3).setValues([['날짜', '이름', '역할']]).setFontWeight('bold');
    sh.getRange(1, CE_STORE.SHOWN_LABEL_COL).setValue('표시중인달').setFontWeight('bold');
  }
  if (String(sh.getRange(1, CE_STORE.WARN_COL).getValue()) !== CE_STORE_WARNING) {
    sh.getRange(1, CE_STORE.WARN_COL).setValue(CE_STORE_WARNING).setFontColor('#cc0000').setFontWeight('bold');
  }
  ceProtectStore(sh);
  sh.hideSheet();
  return sh;
}

/**
 * 저장 탭에 '수정 전에 경고' 보호를 걸어 둡니다. 손으로 고치거나 지우려 하면 구글 시트가 한 번 묻습니다.
 * 스크립트가 쓰는 것은 막지 않습니다. 보호를 걸 수 없는 경우(권한 등)는 그냥 넘어갑니다.
 */
function ceProtectStore(sh) {
  try {
    var type = SpreadsheetApp.ProtectionType.SHEET;
    var list = sh.getProtections(type) || [];
    if (list.length) return;
    sh.protect().setDescription('달력(예외자) 기록 — 지우지 마세요').setWarningOnly(true);
  } catch (err) {
    // 보호를 못 걸어도 기록은 그대로 됩니다.
  }
}

/**
 * 저장 탭을 읽기 한 번으로 통째로 가져옵니다. 달을 옮길 때마다 불리므로 칸마다 따로 읽지 않습니다.
 *   entries : 적어 둔 기록 [{name, start, end, role}]
 *   shown   : 달력이 지금 그려 놓은 달 (B1 값이 아니라 마지막으로 다 그린 달), 없으면 null
 *   layout  : 달력 틀 모양 번호
 *   rows    : 기록이 들어 있는 줄 수 (머리글 제외)
 *   ready   : 머리글·경고 글이 제자리에 있고 숨겨져 있어 따로 손볼 것이 없음
 */
function ceStoreLoad() {
  var sh = ceSheet(CE_TAB.STORE, false);
  if (!sh) return { sh: null, entries: [], shown: null, layout: '', rows: 0, ready: false };
  var last = Math.max(sh.getLastRow(), 1);
  var v = sh.getRange(1, 1, last, CE_STORE.LAYOUT_COL).getValues();
  var entries = [];
  for (var i = 1; i < v.length; i++) {
    var iso = ceCellToIso(v[i][0]);
    var name = String(v[i][1] == null ? '' : v[i][1]).trim();
    if (!iso || !name) continue;
    entries.push({ name: name, start: iso, end: iso, role: ceNormalizeRole(v[i][2]) });
  }
  return {
    sh: sh,
    entries: entries,
    shown: ceParseYearMonth(v[0][CE_STORE.SHOWN_VALUE_COL - 1]),
    layout: String(v[0][CE_STORE.LAYOUT_COL - 1]),
    rows: last - 1,
    ready: String(v[0][0]).trim() === '날짜' &&
      String(v[0][CE_STORE.WARN_COL - 1]) === CE_STORE_WARNING &&
      sh.isSheetHidden()
  };
}

/** ceStoreLoad 결과에서 손볼 것이 있으면 손보고, 쓸 수 있는 저장 탭을 돌려줍니다. */
function ceStoreReady(store) {
  if (!store.ready) {
    store.sh = ceStoreSheet();
    store.ready = true;
  }
  return store.sh;
}

/** 달력이 지금 어느 달을 그려 놓고 있는지 (B1 값이 아니라, 마지막으로 그린 달) */
function ceStoreGetShownMonth() {
  var sh = ceSheet(CE_TAB.STORE, false);
  if (!sh) return null;
  return ceParseYearMonth(sh.getRange(1, CE_STORE.SHOWN_VALUE_COL).getValue());
}

function ceStoreSetShownMonth(year, month, sh) {
  sh = sh || ceStoreSheet();
  sh.getRange(1, CE_STORE.SHOWN_VALUE_COL).setNumberFormat('@').setValue(ceFormatYearMonth(year, month));
}

/** 달력을 새로 그리는 동안은 '어느 달인지 모름' 으로 둡니다. (도중에 멈추면 반쯤 그린 달력을 저장하지 않게) */
function ceStoreClearShownMonth(sh) {
  sh = sh || ceSheet(CE_TAB.STORE, false);
  if (!sh) return;
  sh.getRange(1, CE_STORE.SHOWN_VALUE_COL).setValue('');
}

/** 달력 틀을 다 그렸다고 적어 둡니다. 번호가 다르면 다음에 틀부터 다시 그립니다. */
function ceStoreSetLayout(sh, layout) {
  sh.getRange(1, CE_STORE.LAYOUT_COL).setNumberFormat('@').setValue(layout);
}

function ceReadStoredExceptions() {
  return ceStoreLoad().entries;
}

/** 기록을 저장 탭 한 줄씩으로. 날짜순으로 정렬합니다. */
function ceStoreRows(entries) {
  var rows = entries.map(function (e) { return [e.start, e.name, ceRoleLabel(e.role)]; });
  rows.sort(function (a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); });
  return rows;
}

/** 두 기록 목록이 순서와 상관없이 같은지 */
function ceSameStoredEntries(a, b) {
  if (a.length !== b.length) return false;
  function keys(list) {
    return list.map(function (e) { return e.start + '\u0000' + e.name + '\u0000' + ceRoleLabel(e.role); }).sort();
  }
  var ka = keys(a);
  var kb = keys(b);
  for (var i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return false;
  return true;
}

/**
 * 기록을 통째로 갈아 끼웁니다.
 * store(ceStoreLoad 결과)를 주면 이미 읽어 둔 내용과 같을 때는 아무것도 쓰지 않고,
 * 줄 수도 다시 읽지 않습니다. 돌려주는 값은 실제로 썼는지입니다.
 */
function ceWriteStoredExceptions(entries, store) {
  if (store && store.sh && ceSameStoredEntries(store.entries, entries)) return false;
  var sh = store ? ceStoreReady(store) : ceStoreSheet();
  var oldRows = store && store.sh === sh ? store.rows : sh.getLastRow() - 1;
  var rows = ceStoreRows(entries);
  if (oldRows > rows.length) {
    sh.getRange(2 + rows.length, 1, oldRows - rows.length, 3).clearContent();
  }
  if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);
  if (store) {
    store.entries = entries.slice();
    store.rows = rows.length;
  }
  return true;
}

/** 예외(휴가·휴일)는 달마다 저장해 둔 것을 전부 모아 씁니다. */
function ceReadAllExceptions() {
  return ceReadStoredExceptions();
}
