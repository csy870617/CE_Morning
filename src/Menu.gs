/**
 * 시트 상단 메뉴.
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('새벽예배 배정')
    .addItem('새벽설교 배정표 만들기', 'ceMenuGenerate')
    .addItem('로테이션 처음부터 다시 시작 (리셋)', 'ceMenuRestart')
    .addSeparator()
    .addItem('초기 설정 만들기', 'ceMenuSetup')
    .addToUi();

  // 달력 연월 칸의 목록은 시트를 열 때마다 다시 걸어 둡니다.
  // (달력을 다시 그리지 않아도 목록이 뜨도록)
  try {
    ceEnsureCalendarDropdown();
  } catch (err) {
    // 목록을 못 걸어도 메뉴는 떠야 하므로 넘어갑니다.
  }
}

/**
 * 칸을 고칠 때마다 불립니다. 두 가지를 봅니다.
 *  - 달력 탭의 연월 칸(B1)  -> 그 달 달력을 다시 그립니다
 *  - 월별 표의 이름 체크박스 -> 한 사람만 체크되게 다른 체크를 풉니다
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var sh = e.range.getSheet();
  if (sh.getName() === CE_TAB.CALENDAR) {
    ceOnCalendarMonthPick(e);
    return;
  }
  ceOnNamePick(e, sh);
}

/** 달력 탭의 연월 칸을 고치면 그 달로 다시 그립니다. */
function ceOnCalendarMonthPick(e) {
  if (!(e.range.getRow() === CE_CAL.YM_ROW && e.range.getColumn() === CE_CAL.YM_COL) &&
      !ceIsMovedMonthPicker(e.range)) return;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  // 고른 값은 이벤트에 실려 오므로 칸을 다시 읽지 않습니다. (붙여넣기 등으로 없을 때만 읽음)
  var picked = e.value !== undefined ? e.value : e.range.getValue();
  var ym = ceParseYearMonth(picked);
  if (!ym) {
    ss.toast('연월을 알아볼 수 없습니다. 2026-09 형식으로 골라 주세요.', '달력', 5);
    return;
  }
  try {
    ss.toast(ceFormatYearMonth(ym.year, ym.month) + ' 달력을 불러오는 중입니다… 잠시만 기다려 주세요.', '달력', 30);
    var ro = { loading: true };
    ceRenderCalendar(ym.year, ym.month, ro);
    if (ro.unsaved) {
      ss.toast('달력의 줄이나 칸이 옮겨져 있어, 보고 있던 달에 새로 적은 내용은 저장하지 못했습니다. ' +
        '전에 저장해 둔 기록으로 달력을 새로 그렸습니다. 빠진 이름이 있으면 그 달을 다시 골라 적어 주세요.', '달력', 15);
    } else {
      ss.toast(ceFormatYearMonth(ym.year, ym.month) + ' 달력을 불러왔습니다.', '달력', 5);
    }
  } catch (err) {
    ss.toast('달력을 그리지 못했습니다: ' + err.message, '달력', 8);
  }
}

/**
 * 맨 위에 줄을 끼우거나 맨 앞에 열을 끼워 연월 칸이 B1 에서 밀려났어도, 그 칸에서 달을 고르면 받습니다.
 * (그러면 달력을 틀부터 새로 그려 연월 칸이 B1 로 돌아옵니다)
 * 맨 위 몇 줄·몇 칸만 보고, 왼쪽 칸이 '연월' 일 때만 그 칸으로 봅니다.
 */
function ceIsMovedMonthPicker(range) {
  var row = range.getRow();
  var col = range.getColumn();
  if (row > CE_CAL.HEAD_ROW || col < 2 || col > CE_CAL.YM_COL + 2) return false;
  if (range.getNumRows() !== 1 || range.getNumColumns() !== 1) return false;
  return String(range.getSheet().getRange(row, col - 1).getValue()).trim() === '연월';
}

/**
 * 이름 체크는 한 사람씩만 되게 합니다.
 * 새로 체크하면 그 표에 켜져 있던 다른 체크를 모두 풉니다.
 *
 * 체크박스 칸만 값이 참·거짓(boolean)이고 표의 다른 칸은 글자나 숫자이므로,
 * 켜진 체크박스는 '값이 true 인 칸' 으로 찾습니다.
 * 스크립트가 고친 칸은 onEdit 을 다시 부르지 않으므로 서로 물리지 않습니다.
 *
 * 스크립트는 구글이 띄우는 데 1초쯤 걸립니다. 그 사이에도 색은 조건부 서식이 곧바로 새 사람으로
 * 바꿔 보여 주도록, 새로 체크한 이름을 숨긴 K1 칸에 적어 둡니다 (ceApplyHighlightRule).
 * 시트를 한 번만 읽고, 체크를 푸는 것부터 먼저 시트에 내보낸 뒤 나머지 일을 합니다.
 */
function ceOnNamePick(e, sh) {
  if (!ceIsMonthSheetName(sh.getName())) return;
  if (e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) return;
  if (e.value !== undefined && String(e.value).toUpperCase() !== 'TRUE') return;   // 체크를 풀 때는 할 일이 없습니다

  var row = e.range.getRow();
  var col = e.range.getColumn();
  var lastRow = sh.getLastRow();
  var lastCol = Math.max(sh.getLastColumn(), CE_OUT.PICK_COL);
  if (lastRow < 1) return;

  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  // 빠르게 여러 번 누르면 앞선 onEdit 이 이 체크를 이미 풀었을 수 있습니다. 지금 칸 값으로 봅니다.
  if (!values[row - 1] || values[row - 1][col - 1] !== true) return;
  for (var r = 0; r < values.length; r++) {
    for (var c = 0; c < values[r].length; c++) {
      if (r === row - 1 && c === col - 1) continue;
      if (values[r][c] === true) sh.getRange(r + 1, c + 1).setValue(false);
    }
  }
  // 체크박스 바로 위 칸이 이름입니다.
  var name = row > 1 ? values[row - 2][col - 1] : '';
  var prevCell = values[CE_OUT.PICK_ROW - 1] ? values[CE_OUT.PICK_ROW - 1][CE_OUT.PICK_COL - 1] : '';
  if (String(prevCell) !== String(name)) sh.getRange(CE_OUT.PICK_ROW, CE_OUT.PICK_COL).setValue(name);
  SpreadsheetApp.flush();             // 푼 체크를 먼저 화면에 보냅니다
  ceRememberPick(sh.getName());
}

/* ------------------------------------------------------------------ */
/* 이름 체크 1분 뒤 저절로 풀기                                          */
/*                                                                     */
/* 편집 때 도는 onEdit 은 트리거를 만들 수 없어서, 체크한 시각만 적어 두고   */
/* 1분마다 도는 시간 트리거(ceAutoUncheckNames)가 1분 지난 체크를 풉니다.    */
/* 시간 트리거는 [초기 설정] 이나 [배정표 만들기] 를 누를 때 걸립니다.        */
/* ------------------------------------------------------------------ */

var CE_PICK_HOLD_MS = 60 * 1000;      // 체크가 살아 있는 시간
var CE_PICK_WAIT_MAX_MS = 25 * 1000;  // 1분이 되기까지 이만큼 이하로 남았으면 기다렸다가 바로 풉니다
var CE_PICK_KEY = 'cePick|';          // 문서 속성 이름: cePick|2026-09 = 체크한 시각(ms)
var CE_UNCHECK_FN = 'ceAutoUncheckNames';

function ceNowMs() {
  return new Date().getTime();
}

/** 그 표에서 방금 체크했다고 적어 둡니다. 못 적어도 체크는 그대로 됩니다. */
function ceRememberPick(sheetName) {
  try {
    PropertiesService.getDocumentProperties().setProperty(CE_PICK_KEY + sheetName, String(ceNowMs()));
  } catch (err) {
    // 자동으로 풀리지 않을 뿐, 체크는 그대로 씁니다.
  }
}

/** 표에 켜져 있는 체크를 모두 풉니다. 푼 개수를 돌려줍니다. */
function ceUncheckAll(sh) {
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return 0;
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var n = 0;
  for (var r = 0; r < values.length; r++) {
    for (var c = 0; c < values[r].length; c++) {
      if (values[r][c] === true) {
        sh.getRange(r + 1, c + 1).setValue(false);
        n++;
      }
    }
  }
  return n;
}

/**
 * 1분마다 시간 트리거로 불립니다. 체크한 지 1분이 지난 표의 체크를 풉니다.
 * 적어 둔 것이 없으면 시트는 열어 보지도 않고 바로 끝납니다.
 * 시간 트리거는 정확히 몇 초에 돌지 정할 수 없어서, 1분까지 조금 남았으면 그만큼 기다렸다 풉니다.
 */
function ceAutoUncheckNames() {
  var props = PropertiesService.getDocumentProperties();
  var all = props.getProperties();
  var keys = Object.keys(all).filter(function (k) { return k.indexOf(CE_PICK_KEY) === 0; });
  if (!keys.length) return 0;

  var now = ceNowMs();
  var wait = 0;
  keys.forEach(function (k) {
    var left = CE_PICK_HOLD_MS - (now - Number(all[k]));
    if (left > 0 && left <= CE_PICK_WAIT_MAX_MS) wait = Math.max(wait, left);
  });
  if (wait > 0) Utilities.sleep(wait);

  var ss = ceSS();
  var undone = 0;
  keys.forEach(function (k) {
    // 기다리는 사이에 다른 이름을 새로 체크했을 수 있으므로 시각을 다시 봅니다.
    var stamp = props.getProperty(k);
    if (!stamp) return;
    var at = Number(stamp);
    if (!isNaN(at) && ceNowMs() - at < CE_PICK_HOLD_MS) return;
    var sh = ss.getSheetByName(k.substring(CE_PICK_KEY.length));
    if (sh) undone += ceUncheckAll(sh);
    if (props.getProperty(k) === stamp) props.deleteProperty(k);
  });
  return undone;
}

/** 1분마다 도는 시간 트리거를 걸어 둡니다. 새로 걸었으면 true. */
function ceEnsureUncheckTrigger() {
  var list = ScriptApp.getProjectTriggers();
  for (var i = 0; i < list.length; i++) {
    if (list[i].getHandlerFunction() === CE_UNCHECK_FN) return false;
  }
  ScriptApp.newTrigger(CE_UNCHECK_FN).timeBased().everyMinutes(1).create();
  return true;
}

function ceMenuSetup() {
  var ui = SpreadsheetApp.getUi();
  ceWithLock(ui, function () { ceMenuSetupLocked(ui); });
}

function ceMenuSetupLocked(ui) {
  try {
    var res = ceSetupAll();
    var msg = [];
    if (res.renamed.length) msg.push('이름을 바꾼 탭: ' + res.renamed.join(', '));
    if (res.created.length) msg.push('만든 탭: ' + res.created.join(', '));
    if (res.updated.length) {
      msg.push('보완한 내용');
      for (var u = 0; u < res.updated.length; u++) msg.push('  · ' + res.updated[u]);
    }
    if (!msg.length) msg.push('필요한 탭이 이미 모두 있고, 설명도 최신입니다.');
    var stale = [];
    if (ceSS().getSheetByName('장기예외')) stale.push('장기예외');
    if (ceSS().getSheetByName('_기록')) stale.push('_기록');
    // 순번을 자리 번호로 적어 두던 숨김 탭. 이제는 지난달 표의 이름을 읽어 잇습니다.
    if (ceSS().getSheetByName('_순번저장')) stale.push('_순번저장');
    if (stale.length) {
      msg.push('');
      msg.push('※ 이제 쓰지 않는 탭이 남아 있습니다: ' + stale.join(', '));
      msg.push('   지우셔도 배정에는 아무 영향이 없습니다.');
      msg.push('   단, 숨겨 둔 [' + CE_TAB.STORE + '] 탭은 달력에 적은 기록이라 지우면 안 됩니다.');
    }

    msg.push('');
    msg.push('[로테이션] 탭에 이름을 넣고, [설정] 탭의 로테이션 시작일을 확인한 뒤');
    msg.push('[새벽설교 배정표 만들기] 를 눌러 주세요.');
    ui.alert(msg.join('\n'));
  } catch (e) {
    ui.alert('오류: ' + e.message);
  }
}

function ceMenuGenerate() {
  var ui = SpreadsheetApp.getUi();
  var now = new Date();
  var suggested = ceFormatYearMonth(now.getFullYear(), now.getMonth() + 1);

  // 달력이 보고 있는 달을 먼저 권합니다.
  var shown = ceStoreGetShownMonth() || ceCalendarYearMonth();
  if (shown) suggested = ceFormatYearMonth(shown.year, shown.month);

  var res = ui.prompt('새벽설교 배정표 만들기',
    '어느 달을 배정할까요?\n\n비워 두고 [확인] 을 누르면 ' + suggested + ' 로 배정합니다.',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;

  var typed = String(res.getResponseText() || '').trim();
  var ym = typed ? ceParseYearMonth(typed) : ceParseYearMonth(suggested);
  if (!ym) { ui.alert('YYYY-MM 형식으로 적어 주세요. 예) 2026-09'); return; }
  ceRunGenerate(ym.year, ym.month);
}

/**
 * 리셋: 고른 달을 [설정] 탭 [처음부터 시작하는 달] 에 적어 둡니다.
 * 그 달 배정표를 만들면 모든 명단이 맨 위 사람부터 다시 돕니다.
 */
function ceMenuRestart() {
  var ui = SpreadsheetApp.getUi();
  var now = new Date();
  var suggested = ceFormatYearMonth(now.getFullYear(), now.getMonth() + 1);
  var shown = ceStoreGetShownMonth() || ceCalendarYearMonth();
  if (shown) suggested = ceFormatYearMonth(shown.year, shown.month);

  var res = ui.prompt('로테이션 처음부터 다시 시작 (리셋)',
    '어느 달부터 모든 명단을 맨 위 사람부터 다시 시작할까요?\n\n' +
    '비워 두고 [확인] 을 누르면 ' + suggested + ' 부터 다시 시작합니다.\n' +
    '그 앞 달 표는 그대로 둡니다.',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;

  var typed = String(res.getResponseText() || '').trim();
  var ym = typed ? ceParseYearMonth(typed) : ceParseYearMonth(suggested);
  if (!ym) { ui.alert('YYYY-MM 형식으로 적어 주세요. 예) 2027-01'); return; }
  try {
    var target = ceSetRestartMonth(ym.year, ym.month);
    ui.alert('[' + target + '] 부터 로테이션을 처음부터 다시 시작하도록 해 두었습니다.\n\n' +
      '이제 [새벽설교 배정표 만들기] 로 ' + target + ' 를 만들면 모든 명단이 맨 위 사람부터 섭니다.\n' +
      '다음 달부터는 그 달에 이어서 돕니다.\n\n' +
      '취소하려면 [설정] 탭의 [' + CE_RESTART_KEY + '] 칸을 비워 주세요.');
  } catch (e) {
    ui.alert('오류: ' + e.message);
  }
}

/** [설정] 탭에 리셋할 달을 적습니다. 항목이 없으면 초기 설정으로 먼저 만듭니다. */
function ceSetRestartMonth(year, month) {
  var target = ceFormatYearMonth(year, month);
  var sh = ceSheet(CE_TAB.SETTINGS, false);
  if (!sh) throw new Error('"' + CE_TAB.SETTINGS + '" 탭이 없습니다. 메뉴에서 [초기 설정 만들기] 를 먼저 눌러 주세요.');
  var row = ceFindSettingRow(sh, CE_RESTART_KEY);
  if (!row) {
    ceUpgradeSettings();
    row = ceFindSettingRow(sh, CE_RESTART_KEY);
  }
  sh.getRange(row, 2).setNumberFormat('@').setValue(target);
  return target;
}

function ceFindSettingRow(sh, key) {
  var last = Math.max(sh.getLastRow(), 1);
  var vals = sh.getRange(1, 1, last, 1).getValues();
  for (var r = 0; r < vals.length; r++) {
    if (String(vals[r][0] == null ? '' : vals[r][0]).trim() === key) return r + 1;
  }
  return 0;
}

function ceRunGenerate(year, month) {
  var ui = SpreadsheetApp.getUi();
  ceWithLock(ui, function () {
    try {
      var today = ceTodayIso();
      var out = ceGenerateMonth(year, month, {
        keepUntil: today,
        confirm: function (changes, info) { return ceConfirmOverwrite(ui, changes, info, today); }
      });
      if (out.cancelled) {
        ui.alert('새로 만들지 않았습니다. [' + out.sheetName + '] 표는 그대로입니다.');
        return;
      }
      var sh = ceSheet(out.sheetName, false);
      if (sh) ceSS().setActiveSheet(sh);

      var msg = ['[' + out.sheetName + '] 배정을 마쳤습니다.'];
      if (out.notes.length) {
        msg.push('');
        msg.push(out.notes.join('\n'));
      }
      if (out.warnings.length) {
        msg.push('');
        msg.push('확인이 필요한 날:');
        msg.push(out.warnings.join('\n'));
      }
      ui.alert(msg.join('\n'));
    } catch (e) {
      ui.alert('오류: ' + e.message);
    }
  });
}

/* 확인 창에 한 번에 보여 줄 바뀌는 칸 수 */
var CE_CONFIRM_MAX_LINES = 15;

/**
 * 이미 있는 표를 새로 쓰기 전에, 이름이 바뀌는 칸을 보여 주고 물어봅니다.
 * 손으로 맞바꾸거나 고친 칸이 말없이 원래대로 돌아가지 않게 하려는 것입니다.
 */
function ceConfirmOverwrite(ui, changes, info, today) {
  if (info.unreadable) {
    // 줄·열을 끼워 넣거나 지워 표 모양이 달라졌으면 적힌 이름을 읽을 수 없어, 무엇이 바뀌는지 보여 줄 수 없습니다.
    var warn = ['[' + info.sheetName + '] 표가 이미 있는데, 줄이나 열을 끼워 넣거나 지워 모양이 달라져서 ' +
        '적힌 이름을 읽지 못했습니다.',
      '새로 만들면 지난 날짜까지 모두 지금 명단으로 다시 계산하고, 손으로 고치신 칸과 표 밖에 적어 두신 글도 지워집니다.',
      '', '지금 표를 지키려면 [아니요] 를 누르고 끼워 넣은 줄·열을 지운 뒤 다시 만들어 주세요.',
      '새로 만들까요?'];
    return ui.alert('배정표 새로 만들기', warn.join('\n'), ui.ButtonSet.YES_NO) === ui.Button.YES;
  }
  var lines = ['[' + info.sheetName + '] 표가 이미 있습니다. 새로 만들면 아래 칸의 이름이 바뀝니다.',
    '손으로 고치신 칸이면, 새로 만든 뒤 다시 고쳐 주셔야 합니다. 표 밖에 적어 두신 글도 지워집니다.', ''];
  var shown = changes.slice(0, CE_CONFIRM_MAX_LINES);
  for (var i = 0; i < shown.length; i++) lines.push('  ' + shown[i]);
  if (changes.length > shown.length) lines.push('  … 외 ' + (changes.length - shown.length) + '칸');
  lines.push('');
  if (info.keep) {
    lines.push('(' + ceShortDay(info.keep.cut) + ' 까지는 지금 표에 적힌 이름을 그대로 둡니다.)');
  } else if (today && info.sheetName <= today.slice(0, 7)) {
    lines.push('(지난 날짜도 지금 명단으로 새로 계산합니다.)');
  }
  lines.push('새로 만들까요?');
  var answer = ui.alert('배정표 새로 만들기', lines.join('\n'), ui.ButtonSet.YES_NO);
  return answer === ui.Button.YES;
}

/**
 * 두 사람이 동시에 메뉴를 눌러 표를 서로 덮어쓰지 않게, 한 사람씩 차례로 돌립니다.
 * 잠금을 못 쓰는 환경이면 그냥 돌립니다.
 */
function ceWithLock(ui, fn) {
  var lock = null;
  try {
    lock = LockService.getDocumentLock();
  } catch (err) {
    lock = null;
  }
  if (lock && !lock.tryLock(20000)) {
    ui.alert('다른 분이 지금 배정표를 만들거나 설정을 바꾸고 있습니다. 잠시 뒤 다시 눌러 주세요.');
    return;
  }
  try {
    fn();
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (err2) { /* 이미 풀렸으면 그만 */ }
    }
  }
}
