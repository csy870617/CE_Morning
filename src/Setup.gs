/**
 * 처음 한 번 실행해서 필요한 탭을 만들어 두는 코드.
 * 이미 있는 탭은 건드리지 않습니다.
 */

/**
 * 설정 탭에 있어야 할 항목들.  [이름, 기본값, 설명, 예전에 쓰던 이름들]
 * 없으면 채워 넣고, 예전 이름으로 적혀 있으면 새 이름으로 바꿔 줍니다.
 * 설명은 초기 설정을 다시 누를 때마다 최신 내용으로 맞춥니다 (값은 건드리지 않습니다).
 */
var CE_SETTING_ROWS = [
  ['로테이션 시작일', null,
    '이 날짜에 각 명단의 첫 번째 사람이 섭니다. 배정은 늘 이 날짜부터 다시 계산하므로, ' +
    '바꾸면 그 뒤 모든 달의 순서가 함께 밀립니다. 한 번 정하면 웬만하면 바꾸지 마세요.',
    []],
  ['새벽예배 요일', '월,화,수,목,금,토',
    '설교자를 배정할 요일. 여기서 뺀 요일은 표에서 빈 칸으로 남습니다. ' +
    '주일(일)은 넣지 마세요.',
    []],
  ['토요 별도 요일', '토',
    '이 요일은 [토요설교] 명단으로 따로 돌립니다. ' +
    '비워 두면 평일 [설교] 명단으로 그냥 이어서 돕니다.',
    ['토요별도 요일']],
  ['기도 백업 요일', '수,토',
    '[기도 백업] 담당을 세울 요일. 한 주에 두 명이 이 요일들을 함께 맡고, ' +
    '다음 주에는 [기도 백업] 명단의 다음 두 명이 맡습니다. ' +
    '[현관안내] 날짜는 이 중 첫 요일로 잡습니다.',
    // 예전에는 수요일·토요일을 따로 적었습니다. 있으면 둘을 합쳐 이 항목 하나로 바꿉니다.
    ['기도 백업(수) 요일', '수요백업 요일', '수요현관 요일', '수요저녁 요일',
     '기도 백업(토) 요일', '토요백업 요일', '토요찬양 요일'], true],
  ['처음부터 시작하는 달', '',
    '여기 적은 달(예: 2027-01)은 지난달 표와 상관없이 모든 명단을 맨 위 사람부터 다시 시작합니다. ' +
    '메뉴 [로테이션 처음부터 다시 시작] 을 누르면 적어 드립니다. 그 앞 달 표는 그대로이고, ' +
    '그 뒤 달은 이 달에 이어서 돕니다. 비워 두면 늘 지난달에 이어서 돕니다.',
    []]
];

/**
 * [설정] 탭 오른쪽(E·F열)에 붙이는 '배정 규칙 한눈에 보기'.
 * 설정 값(A~C열)과 떨어뜨려 두어야 설정 항목으로 읽히지 않습니다.
 * 초기 설정을 누를 때마다 최신 내용으로 맞춥니다.
 */
var CE_RULES_COL = 5;
var CE_RULES = [
  ['배정 규칙', '어떻게 돌아가나'],
  ['차례', '[로테이션] 탭 명단을 위에서 아래로 차례대로 돌립니다. 새 달은 지난달 표의 마지막 사람 다음부터 이어집니다. 지난달 표에서 손으로 날짜만 맞바꾼 것은 원래 차례대로 잇습니다.'],
  ['설교', '평일은 [설교], 토요일은 [토요설교] 명단으로 돕니다. 한 사람이 한 달에 월요일은 1번, 다른 요일은 2번까지만 — 넘치면 다음 날 설교자와 맞바꿉니다.'],
  ['기도 백업', '한 주에 두 명이 그 주 수요일·토요일을 함께 맡고, 다음 주에는 다음 두 명이 맡습니다. 그 주에 하루라도 못 서는 사람은 그 주를 건너뛰고 다음 사람이 섭니다. 건너뛴 사람은 명단이 한 바퀴 돌아 다시 차례가 올 때 섭니다.'],
  ['현관안내', '한 주에 두 명이 그 주 수요일·토요일을 맡습니다. 그 주 기도 백업 두 사람과는 겹치지 않게 하고, 설교자와는 겹쳐도 됩니다. 그 주에 하루라도 못 서는 사람이나 그 주 기도 백업이라 건너뛴 사람은 다음 주에 먼저 섭니다.'],
  ['(하프)', '명단에서 이름 옆에 (하프) 를 붙이면 두 바퀴에 한 번, 첫 바퀴에만 섭니다.'],
  ['빠지는 사람', '[달력(예외자)] 날짜 아래 칸에 이름을 적으면 그날은 다음 사람이 서고, 빠진 사람 차례는 다음에 돌아옵니다. 김집사(설교) 처럼 적으면 그 역할에서만 빠집니다.'],
  ['휴일', '달력에 [휴일] 이라고 적은 날은 설교자를 [휴일(설교)] 명단에서 채우고 기도 백업은 비웁니다. 현관안내는 그 주 수요일이나 토요일에 [휴일(현관안내)] 라고 적은 주만 비웁니다.'],
  ['빈칸', '달력에 [빈칸] 이라고 적은 날은 아무도 세우지 않고 칸을 비워 둡니다 (직접 입력).'],
  ['표 색깔', '회색 = 앞뒤 달 날짜,  진한 빨강 = 채우지 못한 칸 (메모에 이유). 휴일·빈칸 칸은 따로 칠하지 않습니다.'],
  ['다시 만들 때', '이미 있는 달을 다시 만들면 오늘까지의 날짜는 표에 적힌 그대로 두고 그 다음 날부터 이어서 배정합니다. 오늘 뒤 날짜에서 이름이 바뀌는 칸(손으로 고친 칸 등)은 먼저 보여 드리고 묻습니다.'],
  ['리셋', '메뉴 [로테이션 처음부터 다시 시작] 으로 고른 달은 모든 명단이 맨 위 사람부터 다시 돕니다. 그 달 배정표를 만들 때 적용되고, 그 달 표 첫 주에 섞인 지난달 날짜 칸은 이름 없이 비워 둡니다. 1일이 목·금·토요일이면 1일부터의 토요일 기도 백업·현관안내도 맨 위부터 채웁니다.']
];

/** 규칙 안내를 그립니다. 이미 최신이면 아무것도 하지 않고 false 를 돌려줍니다. */
function ceWriteRulesGuide(sh) {
  var n = CE_RULES.length;
  var range = sh.getRange(1, CE_RULES_COL, n, 2);
  var now = range.getValues();
  var same = true;
  for (var r = 0; r < n && same; r++) {
    for (var c = 0; c < 2; c++) {
      if (String(now[r][c] == null ? '' : now[r][c]) !== CE_RULES[r][c]) { same = false; break; }
    }
  }
  if (same) return false;

  range.setValues(CE_RULES).setWrap(true).setVerticalAlignment('top');
  sh.getRange(1, CE_RULES_COL, 1, 2)
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff').setFontWeight('bold');
  sh.getRange(2, CE_RULES_COL, n - 1, 1).setFontWeight('bold').setBackground('#f3f3f3');
  sh.setColumnWidth(CE_RULES_COL - 1, 24);       // D열은 띄우는 칸
  sh.setColumnWidth(CE_RULES_COL, 110);
  sh.setColumnWidth(CE_RULES_COL + 1, 560);
  return true;
}

function ceSetupAll() {
  var created = [];
  var updated = [];
  var renamed = ceRenameLegacyTabs();
  ceRemoveQtTab();                // 예전 '생명의 삶' 탭은 이제 쓰지 않습니다
  try {
    ceRemoveQtTrigger();          // 체크박스로 창을 띄우던 트리거도 걷어냅니다
  } catch (err) {
    // 못 지워도 나머지는 그대로 됩니다.
  }

  if (ceSetupSettings()) created.push(CE_TAB.SETTINGS);
  else ceDescribeUpgrade(CE_TAB.SETTINGS, ceUpgradeSettings(), '항목', updated);

  if (ceSetupRotation()) created.push(CE_TAB.ROTATION);
  else ceDescribeUpgrade(CE_TAB.ROTATION, ceUpgradeRotation(), '명단', updated);

  if (!ceSheet(CE_TAB.CALENDAR, false)) {
    var today = new Date();
    ceRenderCalendar(today.getFullYear(), today.getMonth() + 1);
    created.push(CE_TAB.CALENDAR);
  }
  ceOrderTabs(null);

  try {
    if (ceEnsureUncheckTrigger()) updated.push('이름 체크: 1분이 지나면 저절로 풀리도록 켰습니다');
  } catch (err) {
    updated.push('이름 체크를 저절로 풀리게 하지 못했습니다 (' + err.message + ')');
  }

  return { created: created, updated: updated, renamed: renamed };
}

/** 보완한 내용을 사람이 읽을 한 줄씩으로 옮겨 담습니다. */
function ceDescribeUpgrade(tab, up, what, out) {
  if (up.added.length) {
    out.push(tab + ': ' + what + ' ' + up.added.join(', ') + ' 추가');
  }
  if (up.renamed.length) {
    out.push(tab + ': 이름 변경 ' + up.renamed.join(', '));
  }
  if (up.refreshed.length) {
    out.push(tab + ': 설명 ' + up.refreshed.length + '개를 최신 내용으로 맞춤');
  }
  if ((up.removed || []).length) {
    out.push(tab + ': ' + up.removed.join(', ') + ' 삭제 (기도 백업은 [기도 백업] 명단 하나로 수·토를 함께 돕니다)');
  }
  return out;
}

/**
 * 이미 있는 설정 탭을 손봅니다.
 *  - 빠진 항목은 아래에 덧붙입니다
 *  - 예전 이름으로 적힌 항목은 새 이름으로 바꿉니다
 *  - 설명은 늘 최신 내용으로 맞춥니다
 * 적어 두신 [값] 은 어느 경우에도 건드리지 않습니다.
 */
function ceUpgradeSettings() {
  var sh = ceSheet(CE_TAB.SETTINGS, false);
  if (!sh) return { added: [], renamed: [], refreshed: [] };

  var rowOf = {};
  var values = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues();
  // 새 항목은 A열 마지막 항목 바로 아래에 붙입니다.
  // (오른쪽 규칙 안내가 더 길어도 그 아래로 밀려나지 않게 A열만 봅니다.)
  var lastRow = 1;
  for (var i = 0; i < values.length; i++) {
    var key = String(values[i][0] == null ? '' : values[i][0]).trim();
    if (!key) continue;
    lastRow = i + 1;
    if (!rowOf[key]) rowOf[key] = i + 1;
  }

  var added = [];
  var renamed = [];
  var refreshed = [];
  var dropRows = [];
  for (var r = 0; r < CE_SETTING_ROWS.length; r++) {
    var def = CE_SETTING_ROWS[r];
    var name = def[0], note = def[2], aliases = def[3] || [], merge = !!def[4];

    var at = rowOf[name] || 0;
    var oldName = '';
    for (var a = 0; a < aliases.length && !at; a++) {
      if (rowOf[aliases[a]]) { at = rowOf[aliases[a]]; oldName = aliases[a]; }
    }

    if (!at) {
      lastRow++;
      sh.getRange(lastRow, 1, 1, 3)
        .setValues([[name, def[1] == null ? ceDefaultAnchor() : def[1], note]]);
      sh.getRange(lastRow, 1).setFontWeight('bold');
      sh.getRange(lastRow, 2).setBackground('#fff2cc').setNumberFormat('@');
      sh.getRange(lastRow, 3).setWrap(true);
      added.push(name);
      continue;
    }

    if (oldName) {
      sh.getRange(at, 1).setValue(name).setFontWeight('bold');
      if (merge) {
        // 예전 항목 여럿(수요일·토요일)을 한 줄로 합칩니다. 값은 요일을 모두 모읍니다.
        var olds = [];
        var dowsAll = [];
        for (var m = 0; m < aliases.length; m++) {
          var row = rowOf[aliases[m]];
          if (!row) continue;
          olds.push(aliases[m]);
          var parsed = ceParseDowList(sh.getRange(row, 2).getValue());
          for (var p = 0; p < parsed.length; p++) {
            if (dowsAll.indexOf(parsed[p]) < 0) dowsAll.push(parsed[p]);
          }
          if (row !== at) dropRows.push(row);
        }
        dowsAll.sort(function (x, y) { return x - y; });
        var txt = dowsAll.map(function (dw) { return CE_DOW_NAMES[dw]; }).join(',');
        sh.getRange(at, 2).setValue(txt || def[1]);
        renamed.push(olds.join('·') + ' → ' + name);
      } else {
        renamed.push(oldName + ' → ' + name);
      }
    }
    if (String(sh.getRange(at, 3).getValue() || '').trim() !== note) {
      sh.getRange(at, 3).setValue(note).setWrap(true);
      refreshed.push(name);
    }
  }

  // 합쳐서 필요 없어진 예전 줄은 지웁니다 (아래부터 지워야 줄 번호가 안 밀립니다).
  dropRows.sort(function (x, y) { return y - x; });
  for (var dr = 0; dr < dropRows.length; dr++) sh.deleteRow(dropRows[dr]);

  // 오른쪽 '배정 규칙' 안내도 최신으로 맞춥니다.
  if (ceWriteRulesGuide(sh)) refreshed.push('배정 규칙 안내');

  // 설명이 길어졌으니 읽을 수 있게 폭을 맞춰 둡니다.
  if (added.length || renamed.length || refreshed.length) {
    sh.setColumnWidth(1, 140);
    sh.setColumnWidth(3, 520);
  }
  return { added: added, renamed: renamed, refreshed: refreshed };
}

/**
 * 이미 있는 로테이션 탭을 손봅니다.
 *  - 빠진 명단 열을 채워 넣습니다. 안내 문구 뒤 멀찍이 붙으면 못 보고 지나치기
 *    쉬우므로 기존 명단 열 바로 다음 자리에 끼워 넣습니다
 *  - 뜻이 달라진 예전 머리글(수요현관·토요찬양)은 새 이름으로 바꿉니다
 *  - 머리글 메모는 늘 최신 내용으로 맞춥니다
 * 적어 두신 이름은 어느 경우에도 건드리지 않습니다.
 */
function ceUpgradeRotation() {
  var sh = ceSheet(CE_TAB.ROTATION, false);
  if (!sh) return { added: [], renamed: [], refreshed: [] };

  // 예전 토요일 기도 백업 열(기도 백업(토)·토요백업·토요찬양)은 지웁니다.
  // 기도 백업은 이제 [기도 백업] 명단 하나로 수·토를 함께 돕니다.
  var removed = [];
  var found = ceRotationColumnMap(sh);
  for (var guard = 0; found.oldSatBackup && guard < 10; guard++) {
    removed.push('[' + sh.getRange(1, found.oldSatBackup).getValue() + '] 열(' +
      ceColumnLetter(found.oldSatBackup) + '열)');
    sh.deleteColumn(found.oldSatBackup);
    found = ceRotationColumnMap(sh);
  }
  var fresh = ceRefreshRotationHeaders(sh, found);
  var lastNameCol = 0;
  for (var key in found) {
    if (Object.prototype.hasOwnProperty.call(found, key)) {
      lastNameCol = Math.max(lastNameCol, found[key]);
    }
  }

  var added = [];
  var col = lastNameCol + 1;
  for (var i = 0; i < CE_ROTATION_COLUMNS.length; i++) {
    var def = CE_ROTATION_COLUMNS[i];
    if (found[def.key]) continue;

    // 그 자리에 뭔가 적혀 있으면(안내 문구 등) 열을 새로 끼워 넣어 밀어냅니다.
    if (ceColumnHasContent(sh, col)) sh.insertColumnBefore(col);

    sh.getRange(1, col).setValue(def.header)
      .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff')
      .setFontWeight('bold').setHorizontalAlignment('center');
    sh.getRange(1, col).setNote(def.note || '');
    sh.setColumnWidth(col, 130);
    added.push(def.header);
    col++;
  }
  return { added: added, renamed: fresh.renamed, refreshed: fresh.refreshed, removed: removed };
}

/**
 * 이미 있는 머리글의 이름과 메모를 최신으로 맞춥니다.
 * '설교자' 처럼 그냥 다르게 쓰신 이름은 그대로 두고,
 * 뜻이 달라진 예전 이름(수요현관·토요찬양)만 바꿉니다.
 */
function ceRefreshRotationHeaders(sh, found) {
  var renamed = [];
  var refreshed = [];
  for (var i = 0; i < CE_ROTATION_COLUMNS.length; i++) {
    var def = CE_ROTATION_COLUMNS[i];
    var col = found[def.key];
    if (!col) continue;

    var now = ceNormalizeHeader(sh.getRange(1, col).getValue());
    var olds = def.renameFrom || [];
    for (var o = 0; o < olds.length; o++) {
      if (now !== ceNormalizeHeader(olds[o])) continue;
      sh.getRange(1, col).setValue(def.header);
      renamed.push(olds[o] + ' → ' + def.header);
      break;
    }
    var note = def.note || '';
    if (String(sh.getRange(1, col).getNote() || '').trim() !== note) {
      sh.getRange(1, col).setNote(note);
      refreshed.push(def.header);
    }
  }
  return { renamed: renamed, refreshed: refreshed };
}

function ceColumnHasContent(sh, col) {
  var lastRow = sh.getLastRow();
  if (lastRow < 1 || col > sh.getMaxColumns()) return false;
  var values = sh.getRange(1, col, lastRow, 1).getValues();
  for (var r = 0; r < values.length; r++) {
    if (String(values[r][0] == null ? '' : values[r][0]).trim() !== '') return true;
  }
  return false;
}

/** 이번 주(또는 다음 달 1일이 속한 주)의 월요일 - 기준일 기본값으로 씁니다. */
function ceDefaultAnchor() {
  var now = new Date();
  var d = ceMakeDate(now.getFullYear(), now.getMonth() + 1, 1);
  while (d.getUTCDay() !== 1) d = ceAddDays(d, -1);
  return ceIso(d);
}

function ceSetupSettings() {
  if (ceSheet(CE_TAB.SETTINGS, false)) return false;
  var sh = ceSheet(CE_TAB.SETTINGS, true);

  var rows = [['항목', '값', '설명']];
  for (var i = 0; i < CE_SETTING_ROWS.length; i++) {
    var r = CE_SETTING_ROWS[i];
    rows.push([r[0], r[1] == null ? ceDefaultAnchor() : r[1], r[2]]);
  }

  sh.getRange(1, 1, rows.length, 3).setValues(rows);
  sh.getRange(1, 1, 1, 3).setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff').setFontWeight('bold');
  sh.getRange(2, 2, rows.length - 1, 1).setNumberFormat('@').setBackground('#fff2cc');
  sh.getRange(2, 1, rows.length - 1, 1).setFontWeight('bold');
  sh.setColumnWidth(1, 140);
  sh.setColumnWidth(2, 170);
  sh.setColumnWidth(3, 520);
  sh.getRange(1, 3, rows.length, 1).setWrap(true);
  ceWriteRulesGuide(sh);
  return true;
}

function ceSetupRotation() {
  if (ceSheet(CE_TAB.ROTATION, false)) return false;
  var sh = ceSheet(CE_TAB.ROTATION, true);

  var headers = CE_ROTATION_COLUMNS.map(function (d) { return d.header; });
  var n = headers.length;
  sh.getRange(1, 1, 1, n).setValues([headers])
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center');

  for (var i = 0; i < n; i++) {
    sh.getRange(1, i + 1).setNote(CE_ROTATION_COLUMNS[i].note || '');
  }

  // 안내 문구는 명단 열 바깥에 둡니다. 명단 열에 있으면 사람 이름으로 읽혀 버립니다.
  var guide = n + 2;
  sh.getRange(1, guide).setValue('2행부터 한 줄에 한 명씩, 설 순서대로 적으세요.')
    .setFontColor('#666666').setFontWeight('bold');
  sh.getRange(2, guide).setValue('위에서 아래로 돌아갑니다. 이름을 넣거나 빼도 이미 만든 달은 그대로이고, 새로 만드는 달부터 바뀐 명단을 따릅니다.')
    .setFontColor('#666666');
  sh.getRange(3, guide).setValue('명단마다 인원 수는 서로 달라도 됩니다. 빈 칸은 알아서 건너뜁니다.')
    .setFontColor('#666666');
  sh.getRange(4, guide).setValue('머리글 이름으로 찾으므로 열 순서는 바꾸셔도 됩니다.')
    .setFontColor('#666666');
  sh.getRange(5, guide).setValue('이름 옆에 (하프) 라고 적으면 두 바퀴에 한 번만(첫 바퀴에) 섭니다.  예) 홍길동(하프)')
    .setFontColor('#666666');

  for (var c = 1; c <= n; c++) sh.setColumnWidth(c, 130);
  sh.setColumnWidth(guide, 420);
  sh.setFrozenRows(1);
  return true;
}
