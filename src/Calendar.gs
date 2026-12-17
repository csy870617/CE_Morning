/**
 * "달력(예외자)" 탭 - 한 달치 달력에 그날 빠지는 사람 이름을 적어 두는 곳.
 *
 * 화면에는 한 달만 보이지만, 달을 옮길 때 지금 내용을 숨김 탭(_달력저장)에 넣어 두고
 * 새 달에 적어 둔 내용을 꺼내 옵니다. 적은 적 없는 달은 이름 칸이 비어 있습니다.
 *
 * 이름 칸 적는 법:  홍길동, 김집사(설교)
 *   - 그냥 이름만 쓰면 그날 전부(설교/기도 백업/현관안내)에서 빠집니다.
 *   - 괄호로 역할을 적으면 그 역할에서만 빠집니다. (설교 / 기도백업 / 현관안내)
 *   - 이름 대신 '휴일' 을 적으면 그날 설교자는 [휴일(설교)] 명단에서 채웁니다.
 *   - '빈칸' 을 적으면 아무도 세우지 않고 표의 칸을 비웁니다 (손으로 적으시라는 뜻).
 *     둘 다 보통 순번은 소모하지 않고, '빈칸(설교)' 처럼 역할만 지정할 수도 있습니다.
 */

var CE_CAL = {
  YM_ROW: 1,
  YM_COL: 2,
  HEAD_ROW: 3,
  FIRST_WEEK_ROW: 4,
  COLS: 7,
  MAX_WEEKS: 6          // 한 달은 많아야 6주에 걸칩니다
};

/*
 * 달력 틀(1~3줄, 열 너비, 칸 서식) 모양 번호.
 * 틀은 처음 한 번만 그리고, 달을 옮길 때는 날짜 칸만 새로 씁니다.
 * 틀 모양을 바꾸면 이 번호를 올리세요. 다음에 달을 옮길 때 틀부터 한 번 다시 그립니다.
 */
var CE_CAL_LAYOUT = '달력틀 2';
var CE_CAL_PICK_TEXT = '◀ 이 칸을 눌러 달을 고르세요. 고르는 즉시 그 달 달력이 나옵니다. 적어 두신 내용은 달마다 남습니다.';
var CE_CAL_HEADERS = ['일', '월', '화', '수', '목', '금', '토'];
var CE_CAL_DATE_BG = '#f3f3f3';
var CE_CAL_NOTE_COLOR = '#666666';
var CE_CAL_LOADING_COLOR = '#cc0000';

/** 달력을 그리는 동안 연월 옆 안내 칸에 보이는 글 */
function ceCalendarLoadingText(ym) {
  return '⏳ ' + ym + ' 달력을 불러오는 중입니다… 잠시만 기다려 주세요.';
}

/* 달력 위 설명. 한 줄에 하나씩, 짧게. */
var CE_CAL_HELP = [
  '✔ 빠지는 사람 :  날짜 아래 칸에 이름     예)  홍길동 → 그날 전부,   김집사(설교) → 설교만',
  '✔ 휴일 :  설교자를 [휴일(설교)] 명단에서 채움',
  '✔ 빈칸 :  그날 칸을 비워 둠 (직접 입력)     빈칸(설교) 는 설교자 칸만'
];

/** 일요일 시작 7칸짜리 보통 달력. */
function ceCalendarWeeks(year, month) {
  var first = ceMakeDate(year, month, 1);
  var last = ceMakeDate(year, month + 1, 0);
  var start = first;
  while (start.getUTCDay() !== 0) start = ceAddDays(start, -1);
  var end = last;
  while (end.getUTCDay() !== 6) end = ceAddDays(end, 1);

  var weeks = [];
  var cursor = start;
  while (ceIso(cursor) <= ceIso(end)) {
    var week = [];
    for (var i = 0; i < CE_CAL.COLS; i++) {
      var d = ceAddDays(cursor, i);
      week.push({
        iso: ceIso(d),
        day: d.getUTCDate(),
        inMonth: d.getUTCMonth() === month - 1 && d.getUTCFullYear() === year
      });
    }
    weeks.push(week);
    cursor = ceAddDays(cursor, 7);
  }
  return weeks;
}

/** 'YYYY-MM' 또는 '2026년 9월' 을 {year, month} 로. */
function ceParseYearMonth(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return { year: v.getFullYear(), month: v.getMonth() + 1 };
  }
  var s = String(v == null ? '' : v).trim();
  var m = s.match(/^(\d{4})\D+(\d{1,2})/);
  if (!m) return null;
  var month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return { year: Number(m[1]), month: month };
}

function ceFormatYearMonth(year, month) {
  return year + '-' + (month < 10 ? '0' + month : month);
}

/**
 * B1 드롭다운에 넣을 연월 목록.
 * 맨 위가 이번 달, 그 다음이 다음 달들(+6), 그 뒤가 지난 달들(-6) 입니다.
 * 자주 고르는 달이 위쪽에 오도록 한 것입니다.
 */
function ceMonthChoices() {
  var now = new Date();
  function at(offset) {
    var d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 1));
    return ceFormatYearMonth(d.getUTCFullYear(), d.getUTCMonth() + 1);
  }
  var list = [at(0)];
  var i;
  for (i = 1; i <= 6; i++) list.push(at(i));
  for (i = 1; i <= 6; i++) list.push(at(-i));
  return list;
}

/**
 * 연월 칸(B1)에 달 고르는 목록을 붙입니다.
 * 달력을 다시 그리지 않아도 목록이 살아 있도록, 시트를 열 때마다 한 번 걸어 둡니다.
 */
function ceEnsureCalendarDropdown() {
  var sh = ceSheet(CE_TAB.CALENDAR, false);
  if (!sh) return false;
  sh.getRange(CE_CAL.YM_ROW, CE_CAL.YM_COL).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(ceMonthChoices(), true)
      .setAllowInvalid(true)
      .build());
  return true;
}

/** [{name, role}] 을 이름 칸 한 줄로 씁니다. */
function ceFormatNameCell(entries) {
  return entries.map(function (e) {
    return e.role === CE_ROLE.ALL ? e.name : e.name + '(' + ceRoleLabel(e.role) + ')';
  }).join(', ');
}

/** 이름 칸 한 줄을 [{name, role}] 로 풉니다. */
function ceParseNameCell(text) {
  var s = String(text == null ? '' : text).trim();
  if (!s) return [];
  var tokens = s.split(/[,\n;\/]+/);
  var out = [];
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i].trim();
    if (!t) continue;
    var role = CE_ROLE.ALL;
    // 역할 이름에 괄호가 들어가도 되게 첫 여는 괄호 ~ 마지막 닫는 괄호를 봅니다.
    // 예) 김집사(기도 백업(수))
    var m = t.match(/^([^(（]*)[(（]\s*(.*?)\s*[)）]\s*$/);
    if (m) {
      t = m[1].trim();
      role = ceNormalizeRole(m[2]);
    }
    if (t) out.push({ name: t, role: role });
  }
  return out;
}

/** 달력이 지금 어느 달을 보여 주고 있는지. 없으면 null. */
function ceCalendarYearMonth() {
  var sh = ceSheet(CE_TAB.CALENDAR, false);
  if (!sh) return null;
  return ceParseYearMonth(sh.getRange(CE_CAL.YM_ROW, CE_CAL.YM_COL).getValue());
}

/** 달력 탭의 1줄 ~ 6주째 이름 칸까지를 읽기 한 번으로 가져옵니다. */
function ceReadCalendarGrid(sh) {
  var rows = CE_CAL.FIRST_WEEK_ROW - 1 + CE_CAL.MAX_WEEKS * 2;
  return sh.getRange(1, 1, rows, CE_CAL.COLS).getValues();
}

/** 읽어 둔 격자(ceReadCalendarGrid)에서 ym 달의 예외 목록을 뽑습니다. */
function ceCalendarGridExceptions(grid, ym) {
  var weeks = ceCalendarWeeks(ym.year, ym.month);
  var out = [];
  for (var w = 0; w < weeks.length; w++) {
    var row = grid[CE_CAL.FIRST_WEEK_ROW + w * 2] || [];     // 이름 줄 (0부터 세는 번호)
    for (var c = 0; c < CE_CAL.COLS; c++) {
      var cell = weeks[w][c];
      if (!cell.inMonth) continue;
      var entries = ceParseNameCell(row[c]);
      var seen = {};             // 한 칸에 같은 이름을 두 번 적어도 한 번만 저장합니다
      for (var i = 0; i < entries.length; i++) {
        var k = entries[i].name + '|' + entries[i].role;
        if (seen[k]) continue;
        seen[k] = true;
        out.push({ name: entries[i].name, start: cell.iso, end: cell.iso, role: entries[i].role });
      }
    }
  }
  return out;
}

/**
 * 화면에 그려져 있는 격자를 읽어 예외 목록을 만듭니다.
 * ym 은 그 격자가 어느 달의 것인지입니다. (B1 값이 아니라 마지막으로 그린 달)
 */
function ceReadCalendarExceptions(ym) {
  var sh = ceSheet(CE_TAB.CALENDAR, false);
  if (!sh) return [];
  if (!ym) ym = ceStoreGetShownMonth() || ceCalendarYearMonth();
  if (!ym) return [];
  return ceCalendarGridExceptions(ceReadCalendarGrid(sh), ym);
}

/**
 * 읽어 둔 격자의 날짜 칸이 ym 달 날짜 그대로 제자리에 있는지.
 * 달력 탭에 줄이나 열을 끼워 넣거나 지우면 이름 칸 자리가 어긋나, 날짜 숫자를 이름으로 읽게 됩니다.
 *
 * 날짜 칸 하나를 실수로 지우거나 그 칸에 이름을 적은 것은 어긋남으로 보지 않습니다
 * (그것 때문에 그 달에 새로 적은 내용을 다 버리면 안 되므로). 이럴 때만 어긋났다고 봅니다.
 *  - 날짜 칸에 다른 날 숫자가 있다 (열이 밀림)
 *  - 이름 칸에 숫자만 있다 (아래 날짜 줄이 올라옴)
 *  - 어느 주 날짜 줄에 맞는 날이 하나도 없는데 글자가 적혀 있다 (이름 줄이 올라옴)
 */
function ceCalendarGridMatches(grid, ym) {
  if (!grid || !ym) return false;
  var weeks = ceCalendarWeeks(ym.year, ym.month);
  function isNumber(v) {
    return typeof v === 'number' || /^\s*\d{1,2}\s*$/.test(String(v == null ? '' : v));
  }
  for (var w = 0; w < weeks.length; w++) {
    var dateRow = grid[CE_CAL.FIRST_WEEK_ROW - 1 + w * 2] || [];
    var nameRow = grid[CE_CAL.FIRST_WEEK_ROW + w * 2] || [];
    var matched = 0;
    var text = false;
    for (var c = 0; c < CE_CAL.COLS; c++) {
      if (!weeks[w][c].inMonth) continue;
      var v = dateRow[c];
      if (isNumber(v)) {
        if (Number(v) !== weeks[w][c].day) return false;
        matched++;
      } else if (String(v == null ? '' : v).trim()) {
        text = true;
      }
      if (isNumber(nameRow[c])) return false;
    }
    if (!matched && text) return false;
  }
  return true;
}

/**
 * 지금 그려져 있는 달의 내용을 저장소에 넣습니다.
 * 그 달의 기존 기록은 갈아 끼우고, 다른 달은 그대로 둡니다. 바뀐 것이 없으면 쓰지 않습니다.
 * store(ceStoreLoad 결과)·grid(ceReadCalendarGrid 결과)를 넘기면 다시 읽지 않고,
 * store.entries 는 저장한 뒤의 목록으로 바뀝니다.
 * 날짜 칸이 제자리에 없으면(줄·열을 끼우거나 지움) 아무것도 저장하지 않고 -1 을 돌려줍니다.
 */
function ceSaveCalendar(store, grid) {
  store = store || ceStoreLoad();
  var shown = store.shown;
  if (!shown) return 0;
  if (!grid) {
    var sh = ceSheet(CE_TAB.CALENDAR, false);
    if (!sh) return 0;        // 달력 탭이 없으면 적어 둔 기록을 건드리지 않습니다
    grid = ceReadCalendarGrid(sh);
  }
  // 어긋난 채로 읽으면 적어 둔 기록이 날짜 숫자로 바뀌어 저장되므로, 저장해 둔 기록을 그대로 둡니다.
  if (!ceCalendarGridMatches(grid, shown)) return -1;

  var fresh = ceCalendarGridExceptions(grid, shown);
  var weeks = ceCalendarWeeks(shown.year, shown.month);
  var mine = {};
  for (var w = 0; w < weeks.length; w++) {
    for (var c = 0; c < CE_CAL.COLS; c++) {
      if (weeks[w][c].inMonth) mine[weeks[w][c].iso] = true;
    }
  }

  var kept = store.entries.filter(function (e) { return !mine[e.start]; });
  ceWriteStoredExceptions(kept.concat(fresh), store);
  return fresh.length;
}

/** 읽어 둔 격자 위쪽이 지금 모양의 달력 틀인지 */
function ceCalendarFrameOk(grid) {
  if (!grid) return false;
  return String(grid[0][0]) === '연월' &&
    String(grid[0][2]) === CE_CAL_PICK_TEXT &&
    String(grid[1][0]) === CE_CAL_HELP.join('\n') &&
    grid[2].map(String).join('|') === CE_CAL_HEADERS.join('|');
}

/**
 * 달력 틀을 처음부터 그립니다. 처음 만들 때나 틀이 흐트러졌을 때만 부릅니다.
 * 날짜 칸이 들어갈 6주 자리의 글씨 굵기·줄바꿈·높이도 여기서 한 번에 정해 둡니다.
 */
function ceDrawCalendarFrame(sh, loadingText) {
  sh.clear();
  sh.clearNotes();
  // 예전 달력은 달마다 병합이 달랐으므로 먼저 풉니다.
  // 줄·열을 끼워 밀려난 연월 드롭다운도 걷어 내고, 아래에서 B1 에 다시 겁니다.
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart().clearDataValidations();

  sh.getRange(CE_CAL.YM_ROW, 1).setValue('연월').setFontWeight('bold');
  sh.getRange(CE_CAL.YM_ROW, CE_CAL.YM_COL).setNumberFormat('@')
    .setFontWeight('bold').setBackground('#fff2cc').setHorizontalAlignment('center');
  ceEnsureCalendarDropdown();

  sh.getRange(CE_CAL.YM_ROW, 3, 1, 5).merge()
    .setValue(loadingText || CE_CAL_PICK_TEXT)
    .setFontColor(loadingText ? CE_CAL_LOADING_COLOR : CE_CAL_NOTE_COLOR);
  if (loadingText) SpreadsheetApp.flush();   // 틀을 처음 그릴 때는 오래 걸리므로 안내부터 보여 줍니다

  sh.setRowHeight(2, 58);
  sh.getRange(2, 1, 1, CE_CAL.COLS).merge()
    .setValue(CE_CAL_HELP.join('\n'))
    .setFontColor('#666666').setWrap(true).setVerticalAlignment('middle');

  sh.getRange(CE_CAL.HEAD_ROW, 1, 1, CE_CAL.COLS).setValues([CE_CAL_HEADERS])
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff')
    .setFontWeight('bold').setHorizontalAlignment('center');

  var weights = [];
  var aligns = [];
  var wraps = [];
  for (var w = 0; w < CE_CAL.MAX_WEEKS; w++) {
    var wt = [], al = [], wr = [], wt2 = [], al2 = [], wr2 = [];
    for (var c = 0; c < CE_CAL.COLS; c++) {
      wt.push('bold'); al.push('left'); wr.push(false);       // 날짜 줄
      wt2.push('normal'); al2.push('left'); wr2.push(true);   // 이름 줄
    }
    weights.push(wt, wt2);
    aligns.push(al, al2);
    wraps.push(wr, wr2);
    sh.setRowHeight(CE_CAL.FIRST_WEEK_ROW + w * 2 + 1, 44);
  }
  sh.getRange(CE_CAL.FIRST_WEEK_ROW, 1, CE_CAL.MAX_WEEKS * 2, CE_CAL.COLS)
    .setFontWeights(weights).setHorizontalAlignments(aligns).setWraps(wraps);

  sh.setColumnWidths(1, CE_CAL.COLS, 120);
  sh.setFrozenRows(CE_CAL.HEAD_ROW);
}

/**
 * 날짜·이름 칸 6주 자리를 한 번에 씁니다. (값 한 번, 바탕색 한 번, 테두리 두 번)
 * 이번 달에 없는 주(5주·4주인 달)는 비워 둡니다.
 */
function ceDrawCalendarWeeks(sh, weeks, byIso) {
  var values = [];
  var colors = [];
  for (var w = 0; w < CE_CAL.MAX_WEEKS; w++) {
    var dates = [], names = [], dateBg = [], nameBg = [];
    for (var c = 0; c < CE_CAL.COLS; c++) {
      var cell = w < weeks.length ? weeks[w][c] : null;
      var inMonth = !!(cell && cell.inMonth);
      dates.push(inMonth ? cell.day : '');
      names.push(inMonth ? ceFormatNameCell(byIso[cell.iso] || []) : '');
      dateBg.push(!cell ? null : (inMonth ? CE_CAL_DATE_BG : CE_COLOR.BAND_BG));
      nameBg.push(!cell || inMonth ? null : CE_COLOR.BAND_BG);
    }
    values.push(dates, names);
    colors.push(dateBg, nameBg);
  }
  sh.getRange(CE_CAL.FIRST_WEEK_ROW, 1, CE_CAL.MAX_WEEKS * 2, CE_CAL.COLS)
    .setValues(values).setBackgrounds(colors);

  // 지난번에 그린 달이 이번보다 주가 많았을 수 있으므로 테두리를 아래까지 지우고 다시 긋습니다.
  sh.getRange(CE_CAL.HEAD_ROW, 1, 1 + CE_CAL.MAX_WEEKS * 2, CE_CAL.COLS)
    .setBorder(false, false, false, false, false, false);
  var lastRow = CE_CAL.FIRST_WEEK_ROW + weeks.length * 2 - 1;
  sh.getRange(CE_CAL.HEAD_ROW, 1, lastRow - CE_CAL.HEAD_ROW + 1, CE_CAL.COLS)
    .setBorder(true, true, true, true, true, true, CE_COLOR.BORDER, SpreadsheetApp.BorderStyle.SOLID);
}

/**
 * 달력을 해당 연월로 다시 그립니다. 그 달에 적어 두었던 이름은 저장소에서 꺼내 채웁니다.
 *
 * 빨리 뜨도록, 읽기는 맨 앞에서 두 번(저장 탭·달력 탭)으로 끝내고
 * 쓰기는 날짜 칸을 통째로 몇 번에 나눠 씁니다. 틀은 처음이거나 흐트러졌을 때만 다시 그립니다.
 */
function ceRenderCalendar(year, month, opts) {
  opts = opts || {};
  var sh = ceSheet(CE_TAB.CALENDAR, false);
  var created = !sh;
  if (created) sh = ceSheet(CE_TAB.CALENDAR, true);

  var store = ceStoreLoad();
  var grid = created ? null : ceReadCalendarGrid(sh);
  var storeSh = ceStoreReady(store);

  // 보고 있던 달의 내용을 먼저 넣어 둡니다 (바뀐 게 없으면 안 씀).
  // 줄·열이 어긋나 읽지 못했으면 opts.unsaved 로 알리고, 틀부터 새로 그립니다.
  var aligned = !!grid && !!store.shown && ceCalendarGridMatches(grid, store.shown);
  if (grid && ceSaveCalendar(store, grid) < 0) opts.unsaved = true;
  var frameOk = aligned && store.layout === CE_CAL_LAYOUT && ceCalendarFrameOk(grid);
  // 다 그릴 때까지는 '어느 달인지 모름' 으로 둡니다. 도중에 멈추면(시간 초과 등)
  // 반쯤 그린 달력이 그 전 달 내용으로 저장되어 그 달 기록이 지워지는 일을 막습니다.
  ceStoreClearShownMonth(storeSh);

  var ym = ceFormatYearMonth(year, month);
  // 달을 고른 분께 그리는 동안 '불러오는 중' 이 보이도록, 안내 칸에 먼저 적어 화면에 내보냅니다.
  var loading = opts.loading ? ceCalendarLoadingText(ym) : '';
  if (loading && frameOk) {
    sh.getRange(CE_CAL.YM_ROW, 3).setValue(loading).setFontColor(CE_CAL_LOADING_COLOR);
    SpreadsheetApp.flush();
  }
  if (!frameOk) ceDrawCalendarFrame(sh, loading);

  if (!frameOk || String(grid[CE_CAL.YM_ROW - 1][CE_CAL.YM_COL - 1]) !== ym) {
    sh.getRange(CE_CAL.YM_ROW, CE_CAL.YM_COL).setValue(ym);
  }

  var byIso = {};
  for (var si = 0; si < store.entries.length; si++) {
    var e = store.entries[si];
    if (!byIso[e.start]) byIso[e.start] = [];
    byIso[e.start].push({ name: e.name, role: e.role });
  }
  ceDrawCalendarWeeks(sh, ceCalendarWeeks(year, month), byIso);

  if (loading) {
    sh.getRange(CE_CAL.YM_ROW, 3).setValue(CE_CAL_PICK_TEXT).setFontColor(CE_CAL_NOTE_COLOR);
  }
  if (!frameOk) ceStoreSetLayout(storeSh, CE_CAL_LAYOUT);
  ceStoreSetShownMonth(year, month, storeSh);
  return sh;
}
