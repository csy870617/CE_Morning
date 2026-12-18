/**
 * 월별 배정 표를 그립니다. (원래 쓰시던 표와 같은 모양)
 *
 *   A열 = 항목 이름,  B~G열 = 월~토,  H열 = 띄우는 빈 열
 *   I열 = 기도백업(수,토),  J열 = 현관안내(수,토)
 *   한 주마다 Date / 설교자 / 본문 세 줄 (한 칸에 한 사람) + 주 사이를 띄우는 빈 줄 하나
 *   I·J열은 주마다 맨 윗칸에 그 주 날짜 '(2,5)', 그 아래 두 칸에 한 사람씩
 */

var CE_OUT = {
  TITLE_ROW: 1,
  DOW_ROW: 2,
  FIRST_BLOCK_ROW: 3,
  BLOCK_ROWS: 4,    // 한 주 블록: Date / 설교자 / 본문 / 빈 줄 (표가 빽빽해 보이지 않게)
  CONTENT_ROWS: 3,  // 그 가운데 글이 들어가는 줄 (Date / 설교자 / 본문)
  PASSAGE_ROW: 2,   // 블록 안에서 본문 줄의 자리 (base + 2)
  COLS: 6,          // 월~토
  FIRST_COL: 2,     // B열
  BACKUP_COL: 9,    // I열 - 기도백업(수,토). H열은 표와 떼어 놓는 빈 열입니다.
  USHER_COL: 10,    // J열 - 현관안내(수,토)
  PICK_ROW: 1,      // K1 (숨긴 열) - 바로 전에 체크해 둔 이름. 새 이름을 체크하는 즉시 색이 바뀌게 씁니다.
  PICK_COL: 11,
  DAY_WIDTH: 110    // 요일 칸과 기도 백업·현관안내 칸의 폭 (픽셀)
};

var CE_BACKUP_HEADER = '기도백업(수,토)';
var CE_BACKUP_HEADERS = [CE_BACKUP_HEADER, '기도 백업(수,토)'];   // 읽을 때 알아보는 머리글
var CE_USHER_HEADER = '현관안내(수,토)';
/* 기도 백업이 날짜 칸 안에 있던 예전 표는 현관안내가 I열이었습니다. (읽을 때만 씁니다) */
var CE_OLD_USHER_COL = 9;
/* 블록의 글 줄이 셋이라, 기도 백업·현관안내 칸은 머리글(날짜) 아래 두 칸입니다. 한 칸에 한 사람. */
var CE_USHER_SLOT_ROWS = CE_OUT.CONTENT_ROWS - 1;
var CE_USHER_GAP_NOTE = '현관안내를 두 명 다 채우지 못했습니다. ' +
  '그 주 기도 백업으로 선 사람과 그 주 예외자는 세우지 않습니다.';
var CE_BACKUP_GAP_NOTE = '배정할 사람이 없습니다 (전원 예외)';

var CE_SUB_LABEL = '기도 백업';     // 예전 표의 줄 이름 (날짜 칸 안 기도 백업 두 줄)
var CE_PASSAGE_LABEL = '본문';      // 리딩지저스 본문 (Passages.gs)
var CE_ROW_LABELS = ['Date', '설교자', CE_PASSAGE_LABEL];

/* 예전 모양 시트의 줄 이름. 지난달 시트를 읽을 때만 씁니다. */
var CE_OLD_SUB_LABELS = ['수요/토요 서브', '수요/토요'];

/**
 * [기도 백업] 줄은 기도 백업 요일(보통 수·토)에만 채웁니다.
 * 한 주 동안은 같은 두 사람이 서고, 다음 주에는 다음 두 사람이 섭니다.
 * 이 줄은 그날 설교자와 겹쳐도 손대지 않고 명단 순서대로 갑니다.
 */
function ceSpecialSlot(dow, info, cfg) {
  if (ceBackupDows(cfg).indexOf(dow) >= 0) {
    return { name: info.backup || '', names: info.backups || [],
      off: !!info.offBackup, blank: !!info.blankBackup,
      gap: !!info.gapBackup, label: '기도 백업' };
  }
  return { name: '', names: [], off: false, blank: false, gap: false, label: '' };
}

function ceMonthSheetName(year, month) {
  return ceFormatYearMonth(year, month);
}

/**
 * 배정을 계산해서 'YYYY-MM' 시트에 씁니다. 시트가 있으면 덮어씁니다.
 * 저장된 순번 없이 기준일부터 매번 새로 계산하므로, 몇 번을 돌려도 결과가 같습니다.
 *
 * opts (메뉴에서 만들 때 씁니다. 비워 두면 예전처럼 그냥 새로 씁니다)
 *   keepUntil : 'YYYY-MM-DD'. 그 달 시트가 이미 있으면 이 날짜까지는 표에 적힌 이름을
 *               그대로 두고, 그 다음 날부터 이어서 배정합니다 (보통 오늘).
 *   confirm   : function(바뀌는 칸 목록, 정보) -> true/false. 이미 있는 표에서 이름이
 *               바뀌는 칸이 있으면 쓰기 전에 묻습니다. false 면 아무것도 쓰지 않습니다.
 */
function ceGenerateMonth(year, month, opts) {
  opts = opts || {};
  ceRenameLegacyTabs();           // 예전 이름의 탭이 있으면 먼저 바꿔 둡니다
  try {
    ceEnsureUncheckTrigger();     // 이름 체크를 1분 뒤 푸는 시간 트리거 (없을 때만 겁니다)
  } catch (err) {
    // 못 걸어도 배정은 그대로 됩니다. 체크가 저절로 풀리지 않을 뿐입니다.
  }
  // 달력에 적어만 두고 아직 안 넘긴 내용까지 반영합니다. 달력 줄·칸이 어긋나 못 읽었으면 알립니다.
  opts.calendarUnsaved = ceSaveCalendar() < 0;

  // 한 번 만드는 동안 같은 시트를 여러 번 읽지 않도록 읽은 것을 잠깐 모아 둡니다.
  ceCellsCache = {};
  try {
    return ceGenerateMonthInner(year, month, opts);
  } finally {
    ceCellsCache = null;
  }
}

function ceGenerateMonthInner(year, month, opts) {
  var cfg = ceReadConfig();
  var rot = ceReadRotations();
  if (!rot.sermon.length) throw new Error('"' + CE_TAB.ROTATION + '" 탭의 [설교] 명단이 비어 있습니다.');

  var ex = ceReadAllExceptions();
  var grid = ceMonthGrid(year, month);

  // 격자가 아니라 '그 달' 을 기준으로 봅니다. 격자에는 다음 달 날짜가 조금 섞여 있어서,
  // 격자로 보면 통째로 기준일 앞인 달도 통과해 거의 빈 표가 만들어집니다.
  if (ceIso(ceMakeDate(year, month + 1, 0)) < cfg.anchor) {
    throw new Error('로테이션 시작일(' + cfg.anchor + ') 보다 앞선 달입니다. 시작일을 앞으로 당겨 주세요.');
  }

  // 이번 달 첫 차례는 '지난달 표에 실제로 적힌 마지막 이름' 다음부터입니다.
  // 자리 번호가 아니라 이름으로 잇기 때문에, 그 사이 명단이 바뀌어도
  // 지난달 표는 흔들리지 않고 새 달은 새 명단으로 이어 갑니다.
  var starts = ceStartsFromSheets(year, month, cfg, rot, ex);
  // 다음 달이 리셋한 달이면, 이 표 마지막 줄에 보이는 그 달 날짜도 맨 위부터 그립니다.
  // 그래야 두 표가 같은 날짜에 같은 이름을 보여 줍니다.
  var thisYm = ceFormatYearMonth(year, month);
  if (cfg.restartYm && cfg.restartYm > thisYm && !starts[cfg.restartYm]) {
    var after = ceStartsFromSheets(Number(cfg.restartYm.slice(0, 4)), Number(cfg.restartYm.slice(5, 7)), cfg, rot, ex);
    if (after[cfg.restartYm]) starts[cfg.restartYm] = after[cfg.restartYm];
  }

  // 격자보다 한 달 더 계산합니다. 마지막 주 겹침이 구간 밖을 못 봐서
  // 같은 날짜가 달마다 달라지는 일을 막습니다. 그리는 것은 격자 범위만입니다.
  var buildEnd = grid.buildEndIso || grid.endIso;
  var existing = ceReadMonthCells(thisYm);
  // 이미 있는 표를 다시 만들 때는 지난 날짜를 표에 적힌 그대로 둡니다.
  var keep = ceKeepPlan(year, month, cfg, rot, ex, starts, buildEnd, opts.keepUntil, existing);
  var sched = ceBuildSchedule(cfg, rot, ex, buildEnd, starts,
    keep ? { fixed: keep.fixed, resume: keep.resume } : null);

  var sheetName = ceMonthSheetName(year, month);
  var nb = ceNeighbourCells(year, month, grid);
  // 표는 있는데 모양이 달라 읽지 못했으면, 지난 날짜를 지킬 수 없으니 새로 쓰기 전에 꼭 묻습니다.
  var unreadable = !existing && !!ceSheet(sheetName, false);
  if (opts.confirm && (existing || unreadable)) {
    var changes = existing ? ceChangedCells(thisYm, grid, sched, cfg, existing, opts.keepUntil) : [];
    if ((changes.length || unreadable) &&
        !opts.confirm(changes, { sheetName: sheetName, keep: keep, unreadable: unreadable })) {
      return { cancelled: true, sheetName: sheetName, warnings: [], notes: [] };
    }
  }

  ceWriteMonthSheet(year, month, grid, sched, cfg, rot, nb);
  ceOrderTabs(sheetName);

  return {
    sheetName: sheetName,
    warnings: ceCollectWarnings(grid, sched, cfg),
    notes: ceKeepNotes(keep, thisYm)
      .concat(ceKeptWeekAbsentNotes(keep, sched, ex, cfg))
      .concat(unreadable ? ['[' + thisYm + '] 표의 모양이 달라져(줄·열을 끼워 넣거나 지움) 적힌 이름을 읽지 못해, ' +
        '지난 날짜까지 지금 명단으로 새로 만들었습니다.'] : [])
      .concat(ceMissingPrevNotes(year, month, cfg))
      .concat(ceCalendarStateNotes(opts.calendarUnsaved))
      .concat(ceFallbackNotes(rot, cfg))
      .concat(ceHolidayListNotes(rot, sched, grid))
      .concat(ceSameDowHintNotes(sched, grid))
      .concat(ceUnknownNameNotes(rot, ex, grid))
      .concat(ceSwapSummaryNotes(sched, grid))
      .concat(ceHalfNotes(rot))
      .concat(cePastMonthNotes(year, month))
      .concat(ceRestartNotes(year, month, cfg, sched, nb))
      .concat(cePrevStaleNotes(year, month, cfg, sched, nb))
      .concat(ceBorrowedOffUsherNotes(thisYm, grid, sched, cfg, nb, opts.keepUntil))
  };
}

/* 배정표 한 번 만드는 동안만 쓰는, 이미 읽은 월별 시트 모음 (ceReadMonthCells) */
var ceCellsCache = null;

/**
 * 이미 있는 달을 다시 만들 때, keepUntil(보통 오늘)까지는 표에 적힌 이름을 그대로 둘 계획을 세웁니다.
 * 이미 선 사람을 지금 명단으로 다시 계산해 바꿔 버리면, 누가 섰는지 기록이 사라지고
 * 다음 달도 그 바뀐 기록을 이어 가기 때문입니다.
 *
 *  - 그대로 두는 것: 그 날짜까지의 설교자(칸 메모 포함), 첫 기도 백업 날이 지난 주의 기도 백업
 *    두 사람, 수요일이 지난 주의 현관안내
 *  - 그 다음 날부터는 그대로 둔 이름에 이어서 돕니다. 표가 계산과 같으면(손으로 순서만 바꿨어도)
 *    계산한 순번 그대로, 다르면(명단이 바뀌었거나 다른 사람이 섰으면) 마지막에 선 사람 다음부터.
 *  - 같은 요일 때문에 맞바꾼 두 날 사이에서 자르면 한 사람이 빠지거나 두 번 서므로,
 *    걸쳐 있으면 맞바꾼 날까지 그대로 둡니다.
 *  - 리셋한 달인데 지금 표가 리셋 전에 만든 것이면 맨 위부터 새로 씁니다 (그러라고 누른 리셋이므로).
 *
 * 반환: null (그대로 둘 것 없음) 또는 { cut, fixed, resume }
 */
/**
 * 맞바꾼 날까지 그대로 두려고 늘린 날들(after 다음 날 ~ until)에 적힌 사람이 지금 달력으로도 설 수 있는지.
 * 그 사이에 휴가·빈칸·휴일을 새로 적었으면 false - 그 날들은 그대로 두지 않고 새로 배정해야 합니다.
 * (그대로 두면 빠진다고 적은 사람이 아무 알림 없이 그 칸에 남습니다)
 */
function ceKeptRangeStillFits(cells, after, until, rot, ex, cfg) {
  var holidayNames = {};
  var hol = (rot && rot.holidaySermon) || [];
  for (var h = 0; h < hol.length; h++) {
    holidayNames[String(typeof hol[h] === 'string' ? hol[h] : (hol[h] && hol[h].name) || '').trim()] = true;
  }
  var backupDows = ceBackupDows(cfg);
  var d = ceAddDays(ceParseIso(after), 1);
  for (var iso = ceIso(d); iso <= until; d = ceAddDays(d, 1), iso = ceIso(d)) {
    var day = cells.days[iso];
    if (!day) continue;
    var preachers = ceSplitNames(day.preacher);
    for (var i = 0; i < preachers.length; i++) {
      if (!ceIsAvailable(preachers[i], iso, CE_ROLE.SERMON, ex)) return false;
      if (ceIsBlank(iso, CE_ROLE.SERMON, ex)) return false;
      if (ceIsHoliday(iso, CE_ROLE.SERMON, ex) && !holidayNames[preachers[i]]) return false;
    }
    var subs = day.subs || [];
    for (var j = 0; j < subs.length; j++) {
      if (!ceIsAvailable(subs[j], iso, CE_ROLE.BACKUP, ex)) return false;
    }
    if (backupDows.indexOf(ceParseIso(iso).getUTCDay()) >= 0) {
      var ushers = (cells.ushers && cells.ushers[ceWeekStart(iso)]) || [];
      for (var k = 0; k < ushers.length; k++) {
        if (!ceIsAvailable(ushers[k], iso, CE_ROLE.USHER, ex)) return false;
      }
    }
  }
  return true;
}

function ceKeepPlan(year, month, cfg, rot, ex, starts, buildEnd, keepUntil, cells) {
  if (!keepUntil || !cells) return null;
  var ym = ceFormatYearMonth(year, month);
  var first = ym + '-01';
  var last = ceIso(ceMakeDate(year, month + 1, 0));
  if (keepUntil < first) return null;
  if (cfg.restartYm === ym && !cells.restartMade) return null;

  var cut = keepUntil < last ? keepUntil : last;
  var pairs = cells.swapPairs || [];
  var moved = true;
  while (moved) {
    moved = false;
    for (var p = 0; p < pairs.length; p++) {
      var lo = pairs[p][0] < pairs[p][1] ? pairs[p][0] : pairs[p][1];
      var hi = pairs[p][0] < pairs[p][1] ? pairs[p][1] : pairs[p][0];
      if (lo >= first && lo <= cut && hi > cut && hi <= last &&
          ceKeptRangeStillFits(cells, cut, hi, rot, ex, cfg)) { cut = hi; moved = true; }
    }
  }
  var next = ceIso(ceAddDays(ceParseIso(cut), 1));

  // 지금 명단으로 계산한 것 (그대로 둔 날들과 비교하고, 계산대로 이을 때 쓸 자리)
  var expected = ceBuildSchedule(cfg, rot, ex, buildEnd, starts, { snapAt: next });

  var fixed = { from: first, cut: cut, preacher: {}, notes: {}, backup: {}, usher: {} };
  var i;
  for (i = 0; i < expected.dawnDays.length; i++) {
    var d = expected.dawnDays[i];
    if (d.iso < first || d.iso > cut) continue;
    var c = cells.days[d.iso];
    fixed.preacher[d.iso] = c ? c.preacher : '';
    fixed.notes[d.iso] = ceKeptNote(cells.notes && cells.notes[d.iso]);
  }
  var weeks = ceBackupWeeks(expected);
  for (i = 0; i < weeks.length; i++) {
    var wk = weeks[i];
    if (wk.owner !== ym || wk.days[0].iso < first || wk.days[0].iso > cut) continue;
    var pair = [];
    for (var j = 0; j < wk.days.length; j++) {
      var got = cells.days[wk.days[j].iso];
      if (got && got.subs && got.subs.length) { pair = got.subs.slice(); break; }
    }
    fixed.backup[wk.week] = pair;
  }
  for (i = 0; i < expected.usherWeeks.length; i++) {
    var uw = expected.usherWeeks[i];
    if (uw.iso < first || uw.iso > cut) continue;
    fixed.usher[ceWeekStart(uw.iso)] = (cells.ushers[ceWeekStart(uw.iso)] || []).slice();
  }

  var served = ceServedFromCells(ym, cells, expected, false, cut);
  var ordered = ceServedFromCells(ym, cells, expected, true, cut);
  var wanted = ceServedFromCells(ym, ceCellsFromSchedule(ym, expected), expected, false, cut);
  var ptr = ceChoosePointers(rot, served, ordered, wanted, expected.ptrAt || {});
  // 현관안내를 계산대로 이어 가면, 그때 '다음 주에 먼저' 설 사람도 계산대로 넘깁니다.
  if (expected.ptrAt && expected.ptrAt.usherOwed && ptr.usher === expected.ptrAt.usher) {
    ptr.usherOwed = expected.ptrAt.usherOwed.slice();
  }

  // 다음 날이 리셋한 달 1일이면 그 달은 맨 위부터 돌아야 하므로, 이 표에서 이어 갈 자리를 넘기지 않습니다.
  // (넘기면 리셋한 달 날짜가 이 표 마지막 줄에서 지난달에 이어진 이름으로 나옵니다)
  var resume = { iso: next, ptr: ptr };
  if (cfg.restartYm && ym < cfg.restartYm && next >= cfg.restartYm + '-01') resume = null;

  return { cut: cut, fixed: fixed, resume: resume };
}

/* 다시 그리면 저절로 다시 붙는 메모. 그대로 둔 칸의 메모에서는 빼고 옮깁니다. */
var CE_GENERATED_NOTES = ['휴일 — 직접 입력하세요', '빈칸 — 직접 입력하세요', '배정할 사람이 없습니다 (전원 예외)'];

/** 그대로 두는 설교자 칸의 메모: 순서 바꿈 기록이나 손으로 적은 메모는 남기고, 저절로 붙는 표시는 뺍니다. */
function ceKeptNote(note) {
  var lines = String(note == null ? '' : note).split('\n');
  var kept = [];
  for (var i = 0; i < lines.length; i++) {
    var t = lines[i].trim();
    if (!t || CE_GENERATED_NOTES.indexOf(t) >= 0) continue;
    if (t.indexOf('이상입니다 (바꿀 상대를 찾지 못했습니다') >= 0) continue;   // 지난 날 경고
    kept.push(lines[i]);
  }
  return kept.join('\n');
}

/**
 * 표에서 이름이 바뀌는 칸을 사람이 읽는 줄로 모읍니다. (이미 있는 표를 새로 쓰기 전에 묻는 데 씁니다)
 * 이 표가 정하는 칸만 봅니다: 이 달 날짜의 설교자, 이 달 몫인 주의 기도 백업·현관안내.
 */
function ceChangedCells(ym, grid, sched, cfg, old, todayIso) {
  var out = [];
  function key(v) { return ceSplitNames(v).join(', '); }
  function show(v) { return key(v) || '(빈칸)'; }
  for (var w = 0; w < grid.weeks.length; w++) {
    var week = grid.weeks[w];
    var owner = ceUsherOwnerMonth(week, cfg);
    var splitFrom = ceSplitWeekFrom(cfg, ym, week[0].iso);
    if (splitFrom) owner = ym;          // 리셋으로 나뉜 주: 1일부터의 날은 이 표 몫
    for (var c = 0; c < CE_OUT.COLS; c++) {
      var cell = week[c];
      var a = sched.byIso[cell.iso];
      if (!cell.inMonth || !a) continue;
      var tag = ceShortDay(cell.iso) + '(' + CE_DOW_NAMES[cell.dow] + ')';
      var past = todayIso && cell.iso <= todayIso ? '   ← 지난 날짜' : '';
      var o = old.days[cell.iso] || { preacher: '', subs: [] };
      if (key(o.preacher) !== key(a.preacher || '')) {
        out.push(tag + ' 설교자: ' + show(o.preacher) + ' → ' + show(a.preacher || '') + past);
      }
      if (owner !== ym) continue;
      var slot = ceSpecialSlot(cell.dow, a, cfg);
      if (!slot.label) continue;
      var before = (o.subs || []).join(', ');
      var after = slot.names.join(', ');
      if (key(before) !== key(after)) out.push(tag + ' 기도 백업: ' + show(before) + ' → ' + show(after) + past);
    }
    if (owner !== ym) continue;
    var first = ceBackupDows(cfg)[0];
    for (var k = 0; k < week.length; k++) {
      if (splitFrom) {
        // 나뉜 주의 현관안내는 1일 뒤 첫 기도 백업 날에 잡혀 있습니다.
        if (week[k].iso < splitFrom || ceBackupDows(cfg).indexOf(week[k].dow) < 0) continue;
        if (k > 0 && week[k - 1].iso >= splitFrom && ceBackupDows(cfg).indexOf(week[k - 1].dow) >= 0) continue;
      } else if (week[k].dow !== first) continue;
      var info = sched.byIso[week[k].iso] || {};
      var was = (old.ushers[week[0].iso] || []).join(', ');
      var now = (info.ushers || []).join(', ');
      if (key(was) !== key(now)) {
        out.push(ceShortDay(week[k].iso) + ' 주 현관안내: ' + show(was) + ' → ' + show(now) +
          (todayIso && week[k].iso <= todayIso ? '   ← 지난 날짜' : ''));
      }
    }
  }
  return out;
}

/** 지난 날짜를 그대로 두었으면 알려 줍니다. */
function ceKeepNotes(keep, ym) {
  if (!keep) return [];
  var parts = ym.split('-');
  var last = ceIso(ceMakeDate(Number(parts[0]), Number(parts[1]) + 1, 0));
  var tail = ' 지난 날짜까지 지금 명단으로 새로 계산하려면 [' + ym + '] 시트를 지운 뒤 다시 만드세요.';
  if (keep.cut >= last) {
    return ['[' + ym + '] 은 이미 지난 달이라 표에 적힌 이름은 그대로 두고 모양만 새로 그렸습니다.' + tail];
  }
  return [ceShortDay(keep.cut) + ' 까지는 지금 표에 적힌 이름을 그대로 두고, 그 다음 날부터 이어서 배정했습니다.' + tail];
}

/**
 * 그 주 첫 기도 백업 날(수요일)이 이미 지나 그 주 두 사람을 표 그대로 둔 주에서,
 * 남은 날(토요일)에 그 사람이 빠진다고 달력에 적혀 있으면 알려 줍니다.
 * (한 주는 같은 두 사람이 맡으므로 그 주를 새로 뽑지 않습니다. 대신 설 사람은 손으로 적어야 합니다)
 */
function ceKeptWeekAbsentNotes(keep, sched, ex, cfg) {
  if (!keep || !keep.fixed || !sched) return [];
  var cut = keep.cut;
  var out = [];
  function tag(iso) { return ceShortDay(iso) + '(' + CE_DOW_NAMES[ceParseIso(iso).getUTCDay()] + ')'; }
  var weeks = ceBackupWeeks(sched);
  for (var i = 0; i < weeks.length; i++) {
    var wk = weeks[i];
    if (!Object.prototype.hasOwnProperty.call(keep.fixed.backup, wk.week) || wk.days[0].iso > cut) continue;
    for (var j = 0; j < wk.days.length; j++) {
      var d = wk.days[j];
      if (d.iso <= cut) continue;
      for (var k = 0; k < (d.backups || []).length; k++) {
        if (ceIsAvailable(d.backups[k], d.iso, CE_ROLE.BACKUP, ex)) continue;
        out.push(tag(d.iso) + ' 기도 백업 ' + d.backups[k] + ' 님은 달력에 빠진다고 적혀 있지만, 그 주 ' +
          tag(wk.days[0].iso) + ' 이 지나 그 주 두 사람을 표 그대로 두었습니다. 대신 설 사람을 그 칸에 손으로 적어 주세요.');
      }
    }
  }
  var dows = ceBackupDows(cfg);
  for (var u = 0; u < (sched.usherWeeks || []).length; u++) {
    var uw = sched.usherWeeks[u];
    if (!uw.locked) continue;
    var start = ceParseIso(ceWeekStart(uw.iso));
    for (var b = 0; b < dows.length; b++) {
      var day = ceIso(ceAddDays(start, dows[b] - 1));
      if (day <= cut || day < uw.iso) continue;
      for (var n = 0; n < (uw.ushers || []).length; n++) {
        if (ceIsAvailable(uw.ushers[n], day, CE_ROLE.USHER, ex)) continue;
        out.push(tag(day) + ' 현관안내 ' + uw.ushers[n] + ' 님은 달력에 빠진다고 적혀 있지만, 그 주 ' + tag(uw.iso) +
          ' 이 지나 그 주 현관안내를 표 그대로 두었습니다. 대신 설 사람을 그 칸에 손으로 적어 주세요.');
      }
    }
  }
  return out;
}

/**
 * 지난달 표를 못 찾아 계산으로 이어 갔으면 알려 줍니다.
 * (지난달 시트 이름을 바꾸거나 지우면, 명단이 그 사이 바뀐 경우 시작하는 사람이 크게 달라집니다)
 * 처음 쓰기 시작한 달처럼 앞선 표가 하나도 없으면 알리지 않습니다.
 */
function ceMissingPrevNotes(year, month, cfg) {
  var ym = ceFormatYearMonth(year, month);
  if (cfg.restartYm === ym) return [];
  var prev = ceFormatYearMonth(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1);
  if (prev < cfg.anchor.slice(0, 7)) return [];
  // 지난달이 리셋한 달이면 그 표가 없어도 맨 위부터 돈 것으로 보고 이으므로 알릴 것이 없습니다.
  if (cfg.restartYm && prev === cfg.restartYm && !ceSheet(prev, false)) return [];

  if (ceSheet(prev, false)) {
    if (ceReadMonthCells(prev)) return [];
    return ['지난달 [' + prev + '] 표의 모양이 달라져(줄·열을 끼워 넣거나 지움) 이름을 읽지 못했습니다. ' +
      '그래서 그 앞 표나 로테이션 시작일부터 계산해서 이어 갔습니다. 지난달 표를 되돌리거나 ' +
      '다시 만든 뒤 이 달을 다시 만들어 주세요.'];
  }

  var older = false;
  var similar = [];
  var sheets = ceSS().getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    if (ceIsMonthSheetName(name) && name < prev) older = true;
    if (!ceIsMonthSheetName(name) && name.indexOf(prev) >= 0) similar.push(name);
  }
  if (!older && !similar.length) return [];
  if (similar.length) {
    return ['지난달 [' + prev + '] 표를 찾지 못해 계산으로 이어 갔습니다. [' + similar.join('], [') +
      '] 시트가 지난달 표라면 이름을 [' + prev + '] 로 되돌린 뒤 이 달을 다시 만들어 주세요.'];
  }
  return ['지난달 [' + prev + '] 표를 찾지 못해 그 앞 표나 로테이션 시작일부터 계산해서 이어 갔습니다. ' +
    '지난달 표 이름을 바꾸셨거나 지우셨다면 되돌린 뒤 이 달을 다시 만들어 주세요.'];
}

/**
 * 달력 탭의 연월 칸과 실제로 그려진 달이 어긋나 있으면 알려 줍니다.
 * unsaved: 달력 줄·칸이 어긋나 화면에 적힌 내용을 읽지 못했는지 (ceSaveCalendar 가 -1)
 */
function ceCalendarStateNotes(unsaved) {
  if (!ceSheet(CE_TAB.CALENDAR, false)) return [];
  if (unsaved) {
    return ['[' + CE_TAB.CALENDAR + '] 탭의 줄이나 칸이 옮겨져 있어 화면에 적힌 내용을 읽지 못했습니다. ' +
      '그래서 전에 저장해 둔 기록으로 배정했습니다. 연월 칸에서 달을 다시 골라 달력을 새로 그린 뒤, ' +
      '빠진 이름을 다시 적고 배정표를 다시 만들어 주세요.'];
  }
  var shown = ceStoreGetShownMonth();
  var picked = ceCalendarYearMonth();
  if (!shown) {
    return ['[' + CE_TAB.CALENDAR + '] 가 다 그려지지 않은 채로 남아 있습니다. 연월 칸에서 달을 다시 골라 주세요.'];
  }
  if (picked && (picked.year !== shown.year || picked.month !== shown.month)) {
    return ['[' + CE_TAB.CALENDAR + '] 연월 칸은 ' + ceFormatYearMonth(picked.year, picked.month) +
      ' 인데 그려져 있는 달력은 ' + ceFormatYearMonth(shown.year, shown.month) + ' 입니다. ' +
      '달력에 적힌 이름은 ' + ceFormatYearMonth(shown.year, shown.month) + ' 날짜로 넣었습니다. ' +
      '연월 칸에서 달을 다시 골라 달력을 새로 그린 뒤 확인해 주세요.'];
  }
  return [];
}

/**
 * 리셋한 달 1일이 주 중간이면, 그 주 1일부터의 기도 백업·현관안내도 새로 세웠다고 알려 줍니다.
 */
function ceSplitWeekNotes(ym, cfg, sched) {
  var wk = ceRestartSplitWeek(cfg);
  if (!wk || !sched) return [];
  var from = ym + '-01';
  var days = [];
  var prevDays = [];
  var prevYm = '';
  var dows = ceBackupDows(cfg);
  for (var i = 0; i < dows.length; i++) {
    var iso = ceIso(ceAddDays(ceParseIso(wk), dows[i] - 1));
    if (iso < from) {
      prevYm = iso.slice(0, 7);
      prevDays.push(ceShortDay(iso) + '(' + CE_DOW_NAMES[dows[i]] + ')');
      continue;
    }
    days.push(ceShortDay(iso) + '(' + CE_DOW_NAMES[dows[i]] + ')');
  }
  if (!days.length) return [];
  return [days.join(', ') + ' 기도 백업과 현관안내도 맨 위부터 새로 세웠습니다 (' +
    prevDays.join(', ') + ' 은 [' + prevYm + '] 표 그대로).'];
}

/**
 * 바로 앞 달 표 마지막 줄에 보이는 이 달 날짜 칸이 이 표와 다른지 봅니다.
 * 앞 달 표는 그 칸을 이 달 표에서 따오는데, 그 뒤에 이 달 표가 바뀌면(다시 만들기, 리셋) 예전 이름이 남습니다.
 * 다르면 앞 달 표도 다시 만들라는 한 마디를 돌려줍니다. 같으면 ''.
 */
function cePrevSheetStaleNote(ym, cfg, sched, nb) {
  var y = Number(ym.slice(0, 4));
  var m = Number(ym.slice(5, 7));
  var prevYm = m === 1 ? ceFormatYearMonth(y - 1, 12) : ceFormatYearMonth(y, m - 1);
  // 1일이 월요일이면 이 표에 앞 달 날짜가 없어 이웃으로 읽어 두지 않았으므로 따로 읽습니다.
  var prev = (nb && nb.months && nb.months[prevYm]) || ceReadMonthCells(prevYm);
  if (!prev || !sched) return '';
  function key(v) { return ceSplitNames(v).join(', '); }
  var from = ym + '-01';
  var splitWk = cfg.restartYm === ym ? ceRestartSplitWeek(cfg) : '';
  var firstDow = ceBackupDows(cfg)[0];
  // 기도 백업·현관안내는 그 주 첫 기도 백업 날이 든 달 표가 주인입니다. 앞 달이 주인인 주는 이 표가
  // 앞 달 표를 따라 쓰므로 비교하지 않습니다. (리셋으로 나뉜 주의 1일부터는 이 표가 주인)
  function ownsWeek(iso) {
    var wk = ceWeekStart(iso);
    if (splitWk && wk === splitWk) return iso >= from;
    var first = ceIso(ceAddDays(ceParseIso(wk), firstDow - 1));
    return first.slice(0, 7) === ym;
  }
  var stale = [];
  var isos = Object.keys(prev.days).sort();
  for (var i = 0; i < isos.length; i++) {
    var iso = isos[i];
    var a = sched.byIso[iso];
    if (iso < from || !a) continue;
    var p = prev.days[iso];
    var slot = ceSpecialSlot(ceParseIso(iso).getUTCDay(), a, cfg);
    // 리셋으로 나뉜 주의 기도 백업은 아래에서 머리글로 봅니다 (앞 달 표는 1일 앞 날만 맡습니다).
    var splitDay = splitWk && ceWeekStart(iso) === splitWk;
    if (key(p.preacher) !== key(a.preacher || '') ||
        (slot.label && !splitDay && ownsWeek(iso) && key((p.subs || []).join(', ')) !== key(slot.names.join(', ')))) stale.push(iso);
  }
  // 현관안내: 나뉘지 않은 주는 앞 달 표도 그 주 두 사람을 보여 줍니다. (주마다 한 번, 그 주 현관안내 날로)
  for (var u = 0; u < sched.usherWeeks.length; u++) {
    var uw = sched.usherWeeks[u];
    var wk = ceWeekStart(uw.iso);
    if (uw.split || uw.iso < from || wk === splitWk || !prev.ushers[wk] || !ownsWeek(uw.iso)) continue;
    if (key(prev.ushers[wk].join(', ')) !== key((uw.ushers || []).join(', ')) && stale.indexOf(uw.iso) < 0) {
      stale.push(uw.iso);
    }
  }
  // 리셋으로 나뉜 주: 리셋 전에 만든 앞 달 표는 기도 백업·현관안내 머리글이 '(30,2)' 처럼 1일 뒤 날까지
  // 그 두 사람이 서는 것으로 적혀 있습니다. 1일부터는 이 표가 새로 세운 사람이 서므로,
  // 앞 달 표 머리글에서 그 날을 빼야 합니다.
  if (splitWk) {
    var bdows = ceBackupDows(cfg);
    [[prev.usherLabels, prev.ushers], [prev.backupLabels, prev.backups]].forEach(function (pair) {
      var labels = pair[0] || {};
      if (!labels[splitWk] || !((pair[1] || {})[splitWk] || []).length) return;
      var labelDays = (labels[splitWk].match(/\d+/g) || []).map(Number);
      for (var sd = 0; sd < 7; sd++) {
        var sIso = ceIso(ceAddDays(ceParseIso(splitWk), sd));
        if (sIso < from || bdows.indexOf(ceParseIso(sIso).getUTCDay()) < 0) continue;
        if (labelDays.indexOf(ceParseIso(sIso).getUTCDate()) >= 0 && stale.indexOf(sIso) < 0) stale.push(sIso);
      }
    });
  }
  stale.sort();
  if (!stale.length) return '';
  var shown = stale.length > 2 ? ceShortDay(stale[0]) + '~' + ceShortDay(stale[stale.length - 1])
    : stale.map(ceShortDay).join(', ');
  var why = cfg.restartYm === ym ? '예전(리셋 전) 이름이 남아 있으니' : '이 표와 다른 예전 이름이 남아 있으니';
  return '[' + prevYm + '] 표 마지막 줄의 ' + shown + ' 칸에는 ' + why + ', 맞추려면 [' +
    prevYm + '] 도 다시 만들어 주세요.';
}

/**
 * 이웃 달 표에서 따온 주의 현관안내가, 달력에는 그 주 '휴일(현관안내)' · '빈칸(현관안내)' 로 적혀 있으면 알려 줍니다.
 * (그 표를 만든 뒤에 달력에 적은 경우. 이 표는 그 표를 따르므로 이름이 그대로 남습니다)
 * 이미 지난 주(keepUntil 까지)는 고칠 것이 아니므로 알리지 않습니다.
 */
function ceBorrowedOffUsherNotes(ym, grid, sched, cfg, nb, keepUntil) {
  var out = [];
  for (var w = 0; w < grid.weeks.length; w++) {
    var week = grid.weeks[w];
    if (ceSplitWeekFrom(cfg, ym, week[0].iso)) continue;
    var owner = ceUsherOwnerMonth(week, cfg);
    if (owner === ym || ceHidePrevMonth(cfg, ym, owner + '-01')) continue;
    var cells = nb && nb.months ? nb.months[owner] : null;
    if (!cells || !(cells.ushers[week[0].iso] || []).length) continue;
    for (var i = 0; i < sched.usherWeeks.length; i++) {
      var uw = sched.usherWeeks[i];
      if (uw.split || !uw.offUsher || ceWeekStart(uw.iso) !== week[0].iso) continue;
      if (keepUntil && uw.iso <= keepUntil) continue;
      out.push(ceShortDay(uw.iso) + ' 주 현관안내는 [' + owner + '] 표에 적힌 사람을 그대로 두었습니다. 달력에는 그 주에 ' +
        '휴일(현관안내)·빈칸(현관안내)가 적혀 있으니, 비우려면 [' + owner + '] 도 다시 만들어 주세요.');
    }
  }
  return out;
}

/** 리셋한 달이면 맨 위부터 시작했다고 알려 줍니다. */
function ceRestartNotes(year, month, cfg, sched, nb) {
  var ym = ceFormatYearMonth(year, month);
  if (!cfg.restartYm) return [];
  if (ym === cfg.restartYm) {
    var out = ['이 달은 [' + CE_RESTART_KEY + '] 이라 모든 명단을 맨 위 사람부터 다시 시작했습니다. ' +
      '다음 달부터는 이 달에 이어서 돕니다.'];
    var split = ceSplitWeekNotes(ym, cfg, sched);
    var stale = cePrevSheetStaleNote(ym, cfg, sched, nb);
    if (split.length && stale) split[0] += ' ' + stale;
    else if (stale) split.push(stale);
    return out.concat(split);
  }
  if (ym < cfg.restartYm) {
    return ['[' + CE_RESTART_KEY + '] 이 ' + cfg.restartYm + ' 입니다. 이 달은 그보다 앞이라 리셋과 상관없이 지난달에 이어서 배정했습니다.'];
  }
  return [];
}

/** 리셋한 달이 아닌 달: 앞 달 표 마지막 줄의 이 달 날짜 칸이 이 표와 다르면 알려 줍니다. */
function cePrevStaleNotes(year, month, cfg, sched, nb) {
  var ym = ceFormatYearMonth(year, month);
  if (cfg.restartYm === ym) return [];        // 리셋한 달은 ceRestartNotes 가 함께 알립니다
  var note = cePrevSheetStaleNote(ym, cfg, sched, nb);
  return note ? [note] : [];
}

/**
 * 명단이 왜 안 쓰이고 있는지 알려 줍니다.
 * 열 자체를 못 찾은 것과, 열은 있는데 이름이 안 적힌 것을 구분합니다.
 */
function ceFallbackNotes(rot, cfg) {
  var cols = rot._columns || {};
  var notes = [];


  // 토요일이 새벽예배 요일에 없으면 토요일 칸은 아예 비어 있게 됩니다.
  var satMissing = [];
  for (var d = 0; d < cfg.satDows.length; d++) {
    if (cfg.dawnDows.indexOf(cfg.satDows[d]) < 0) satMissing.push(CE_DOW_NAMES[cfg.satDows[d]]);
  }
  if (satMissing.length) {
    notes.push('[설정] 탭의 [새벽예배 요일] 에 ' + satMissing.join('·') + '요일이 없습니다. ' +
      '그래서 그 요일은 설교자를 아예 배정하지 않습니다.');
  }
  // 기도 백업은 새벽예배 요일과 상관없이 돌므로 알리지 않습니다.

  function check(key, header, whenEmpty) {
    if (!cols[key]) {
      notes.push('[' + header + '] 열을 "' + CE_TAB.ROTATION + '" 탭에서 찾지 못했습니다. ' +
        '[초기 설정 만들기] 를 한 번 더 눌러 주세요.');
      return;
    }
    if (!(rot[key] || []).length) {
      notes.push('[' + header + '] 열(' + ceColumnLetter(cols[key]) + '열)에 이름이 없습니다. ' + whenEmpty);
    }
  }

  check('satSermon', '토요설교', '토요일도 [설교] 명단으로 이어서 돌았습니다.');
  check('backup', '기도 백업', '기도 백업 칸은 비워 두었습니다.');
  check('usher', '현관안내', '현관안내 칸은 비워 두었습니다.');
  return notes;
}

/** 그 달에 휴일이 있는데 휴일 명단이 비어 있으면 알려 줍니다. */
function ceHolidayListNotes(rot, sched, grid) {
  // '빈칸' 으로 잡은 날은 휴일 명단을 쓰지 않으므로 세지 않습니다.
  var needSermon = false;
  var ym = ceGridYm(grid);
  for (var iso in sched.byIso) {
    if (!Object.prototype.hasOwnProperty.call(sched.byIso, iso)) continue;
    if (iso.slice(0, 7) !== ym) continue;          // 앞뒤 달 날짜는 그 달 표에서 알립니다
    var a = sched.byIso[iso];
    if (a.offSermon && !a.blankSermon && !a.locked) needSermon = true;
  }
  if (needSermon && !(rot.holidaySermon || []).length) {
    return ['[휴일(설교)] 명단이 비어 있어 휴일 설교자 칸을 비워 두었습니다.'];
  }
  return [];
}

/** (하프) 로 적힌 사람이 있으면 어떻게 도는지 한 줄 알려 줍니다. */
function ceHalfNotes(rot) {
  var people = rot._people || {};
  var with_ = [];
  for (var i = 0; i < CE_ROTATION_COLUMNS.length; i++) {
    var key = CE_ROTATION_COLUMNS[i].key;
    var list = rot[key] || [];
    if (people[key] !== undefined && list.length !== people[key]) with_.push(CE_ROTATION_COLUMNS[i].header);
  }
  if (!with_.length) return [];
  return ['[' + with_.join('], [') + '] 명단에 (하프) 가 있어 두 바퀴를 한 묶음으로 돌립니다. ' +
    '(하프) 인 사람은 첫 바퀴에 서고 둘째 바퀴는 쉽니다.'];
}

/** 격자가 어느 달 표인지 ('YYYY-MM') */
function ceGridYm(grid) {
  for (var w = 0; w < grid.weeks.length; w++) {
    for (var c = 0; c < grid.weeks[w].length; c++) {
      if (grid.weeks[w][c].inMonth) return grid.weeks[w][c].iso.slice(0, 7);
    }
  }
  return '';
}

/** 'M/D' 로 짧게. 안내 문구에서 날짜를 여럿 늘어놓을 때 씁니다. */
function ceShortDay(iso) {
  return Number(iso.slice(5, 7)) + '/' + Number(iso.slice(8, 10));
}

/**
 * 순서를 바꾼 자리가 어디인지 배정 직후에 알려 줍니다.
 * 바뀐 칸에는 메모가 붙지만 검은 삼각형이 작아 못 보고 지나치기 쉽습니다.
 */
function ceSwapSummaryNotes(sched, grid) {
  var moved = [];
  var skipped = [];
  var ym = ceGridYm(grid);
  for (var i = 0; i < sched.dawnDays.length; i++) {
    var d = sched.dawnDays[i];
    if (d.iso.slice(0, 7) !== ym) continue;        // 앞뒤 달 날짜는 그 달 표에서 알립니다
    if (d.locked) continue;                        // 표 그대로 둔 지난 날짜는 이미 알렸습니다
    // 맞바꾼 두 날 모두 메모가 붙으므로, 옮긴 쪽만 셉니다.
    if (d.dowNoteSermon && d.dowNoteSermon.indexOf('번째라') > 0) {
      moved.push(ceShortDay(d.iso) + '(' + CE_DOW_NAMES[d.dow] + ')');
      // 다음 날이 아닌 날과 바꾼 경우는 그 이유도 한 줄씩 보여 줍니다.
      if (d.dowSkipSermon) {
        skipped.push('  · ' + ceShortDay(d.iso) + '(' + CE_DOW_NAMES[d.dow] + ') → ' + d.dowSkipSermon);
      }
    }
  }

  var notes = [];
  if (moved.length) {
    notes.push('같은 요일 횟수(' + ceSameDowLimitText() + ')를 넘어 순서를 바꾼 날: ' + moved.join(', '));
  }
  if (skipped.length) {
    notes.push('다음 날이 아닌 날과 바꾼 이유:');
    for (var k = 0; k < skipped.length; k++) notes.push(skipped[k]);
  }
  if (notes.length) {
    notes.push('바뀐 칸에 메모가 붙어 있습니다. 칸 오른쪽 위 검은 삼각형에 마우스를 올리면 보입니다.');
  }
  return notes;
}


/**
 * 이번 달 첫 차례를 '지난달 표에 실제로 적힌 이름' 으로 정합니다.
 * 지난달 시트가 없으면 그 앞 달로 거슬러 올라가며 찾습니다.
 *
 *  - 표의 마지막 사람이 지금 명단으로 계산한 것과 같으면, 계산된 순번을 그대로 잇습니다.
 *    (달 끝에 순서를 맞바꿨어도 한 사람이 연달아 서거나 빠지지 않고,
 *     (하프) 가 있는 명단도 어느 바퀴였는지 그대로 이어집니다.)
 *  - 명단이 바뀌었거나 손으로 고쳐서 다르면, 표의 마지막 사람 다음 사람부터 시작합니다.
 *
 * 반환: { 'YYYY-MM': { sermon: 자리, ... } } — ceBuildSchedule 의 monthPtr.
 * 찾은 시트 바로 다음 달의 시작 자리입니다. 거기서부터 이번 달까지는 계산으로 잇습니다.
 * 이을 근거가 없는 명단(그 달에 한 번도 안 쓴 휴일 명단 등)은 계산한 자리를 그대로 씁니다.
 */
function ceStartsFromSheets(year, month, cfg, rot, ex, memo) {
  memo = memo || {};
  var target = ceFormatYearMonth(year, month);
  if (memo[target]) return memo[target];
  var anchorYm = cfg.anchor.slice(0, 7);
  var y = year;
  var m = month;
  var result = {};

  // 리셋한 달: 지난달 표와 상관없이 모든 명단을 맨 위 사람부터 시작합니다.
  if (cfg.restartYm && target === cfg.restartYm) {
    var top = {};
    for (var rk in rot) {
      if (Object.prototype.hasOwnProperty.call(rot, rk) && Object.prototype.toString.call(rot[rk]) === '[object Array]') top[rk] = 0;
    }
    result[target] = top;
    memo[target] = result;
    return result;
  }
  for (var guard = 0; guard < 36; guard++) {
    m--;
    if (m < 1) { m = 12; y--; }
    var ym = ceFormatYearMonth(y, m);
    if (ym < anchorYm) break;
    // 리셋한 달 뒤의 달이면, 리셋한 달보다 앞은 보지 않습니다. 그 달 표가 아직
    // 없으면 그 달을 맨 위부터 계산한 대로 이어 갑니다.
    // (리셋한 달보다 앞 달은 리셋과 상관없이 늘 지난달 표에 이어서 돕니다.)
    if (cfg.restartYm && target > cfg.restartYm && ym < cfg.restartYm) break;
    var cells = ceReadMonthCells(ym);
    if (!cells && !(cfg.restartYm && ym === cfg.restartYm)) continue;

    // 그 시트(ym)를 지금 명단으로 다시 계산해 봅니다. 그 달 시작은 그 앞 시트를 따릅니다.
    var ny = m === 12 ? y + 1 : y;
    var nm = m === 12 ? 1 : m + 1;
    var nextYm = ceFormatYearMonth(ny, nm);
    var prevStarts = ceStartsFromSheets(y, m, cfg, rot, ex, memo);
    var expected = ceBuildSchedule(cfg, rot, ex, ceIso(ceMakeDate(ny, nm + 1, 0)), prevStarts);
    var served = cells ? ceServedFromCells(ym, cells, expected) : {};
    // 같은 요일 때문에 맞바꾼 자리를 되돌린 순서. 명단이 바뀌어 이름으로 이을 때 씁니다.
    // (표에 보이는 날짜 순서 그대로 이으면, 달 끝에서 바꾼 사람이 다음 달에 또 섭니다.)
    var ordered = cells ? ceServedFromCells(ym, cells, expected, true) : {};
    var wanted = ceServedFromCells(ym, ceCellsFromSchedule(ym, expected), expected);
    var engineNext = expected.monthStart[nextYm] || {};
    var enginePtr = {};
    for (var ek in engineNext) {
      if (Object.prototype.hasOwnProperty.call(engineNext, ek) && engineNext[ek]) enginePtr[ek] = engineNext[ek].idx;
    }

    var starts = ceChoosePointers(rot, served, ordered, wanted, enginePtr);
    // 현관안내를 계산대로 이어 가면, 그 달 초에 '다음 주에 먼저' 설 사람도 계산대로 넘깁니다.
    if (engineNext.usher && engineNext.usher.owed && starts.usher === enginePtr.usher) {
      starts.usherOwed = engineNext.usher.owed.slice();
    }
    result = {};
    result[nextYm] = starts;
    break;
  }
  memo[target] = result;
  return result;
}

/**
 * 표에 실제로 선 사람들을 보고 명단마다 어디서부터 이을지 정합니다.
 *   served  : 표에 적힌 순서 그대로 / ordered : 같은 요일 맞바꿈을 되돌린 순서
 *   wanted  : 지금 명단으로 계산한 순서 / enginePtr : 계산대로 이을 때의 자리
 *
 *  - 표가 계산과 같으면 계산된 순번을 그대로 잇습니다. 마지막 사람만 같거나,
 *    선 사람들은 같고 순서만 다르면(손으로 날짜를 맞바꾼 경우) 같은 것으로 봅니다.
 *    그래야 달 끝 날짜를 손으로 맞바꿔도 다음 달에 한 사람이 또 서거나 밀리지 않습니다.
 *  - 명단이 바뀌었거나 다른 사람이 섰으면, 표의 마지막 사람 다음 사람부터 잇습니다.
 */
function ceChoosePointers(rot, served, ordered, wanted, enginePtr) {
  var out = {};
  for (var key in rot) {
    if (!Object.prototype.hasOwnProperty.call(rot, key)) continue;
    var mine = served[key] || [];
    var calc = wanted[key] || [];
    var cont = enginePtr[key];
    if (!mine.length || (calc.length && mine[mine.length - 1] === calc[calc.length - 1]) ||
        ceSameNames(mine, calc)) {
      if (cont !== undefined) out[key] = cont;
      continue;
    }
    var at = ceStartAfterServed(rot[key] || [], ordered[key] || mine);
    if (at >= 0) out[key] = at;
    else if (cont !== undefined) out[key] = cont;
  }
  return out;
}

/** 두 이름 목록이 순서만 다르고 같은 사람들인지 */
function ceSameNames(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return false;
  var x = a.slice().sort();
  var y = b.slice().sort();
  for (var i = 0; i < x.length; i++) {
    if (x[i] !== y[i]) return false;
  }
  return true;
}

/**
 * 기도 백업 날을 주마다 묶습니다. 그 주는 첫 기도 백업 날(보통 수요일)이 든 달의 몫입니다.
 * 순번도 그날 한 번 돌기 때문입니다.  -> [{ week, owner: 'YYYY-MM', days: [...] }]
 */
function ceBackupWeeks(sched) {
  var out = [];
  var at = {};
  var list = sched.backupDays || [];
  for (var i = 0; i < list.length; i++) {
    var wk = ceWeekStart(list[i].iso);
    // 리셋한 달 1일이 주 중간이면 1일부터의 날은 따로 묶어 리셋한 달 몫으로 둡니다.
    var key = list[i].split ? wk + '@' : wk;
    if (at[key] === undefined) {
      at[key] = out.length;
      out.push({ week: wk, owner: list[i].iso.slice(0, 7), split: !!list[i].split, days: [] });
    }
    out[at[key]].days.push(list[i]);
  }
  return out;
}

/**
 * 이 표(ym)가 리셋한 달이고 이 주가 1일 앞뒤로 나뉜 주이면, 이 표가 맡는 첫날('YYYY-MM-01')을 돌려줍니다.
 * 그 주는 지난달 날은 비우고, 1일부터의 기도 백업·현관안내는 이 표가 정한 대로 씁니다.
 */
function ceSplitWeekFrom(cfg, ym, weekStartIso) {
  if (!cfg || cfg.restartYm !== ym) return '';
  return ceRestartSplitWeek(cfg) === weekStartIso ? ym + '-01' : '';
}

/** 계산한 배정을 시트에서 읽은 것과 같은 모양으로 바꿉니다. (비교용) */
function ceCellsFromSchedule(ym, sched) {
  var out = { days: {}, ushers: {} };
  function day(iso) {
    if (!out.days[iso]) out.days[iso] = { preacher: '', subs: [] };
    return out.days[iso];
  }
  var i, d;
  for (i = 0; i < sched.dawnDays.length; i++) {
    d = sched.dawnDays[i];
    if (d.iso.slice(0, 7) !== ym) continue;
    day(d.iso).preacher = d.preacher || '';
  }
  // 기도 백업은 주 단위라, 이 달 몫인 주는 다음 달로 넘어간 날(토요일 등)까지 담습니다.
  var weeks = ceBackupWeeks(sched);
  for (i = 0; i < weeks.length; i++) {
    for (var j = 0; j < weeks[i].days.length; j++) {
      d = weeks[i].days[j];
      if (weeks[i].owner === ym || d.iso.slice(0, 7) === ym) day(d.iso).subs = (d.backups || []).slice();
    }
  }
  for (i = 0; i < sched.usherWeeks.length; i++) {
    var w = sched.usherWeeks[i];
    if (w.iso.slice(0, 7) === ym) out.ushers[ceWeekStart(w.iso)] = (w.ushers || []).slice();
  }
  return out;
}

/**
 * 지난달 시트에 적힌 이름을 명단별로 날짜 순서대로 모읍니다.
 * '빈칸' 으로 잡은 날은 손으로 적은 이름일 수 있어 세지 않습니다.
 * until('YYYY-MM-DD')을 주면 그 날까지만 셉니다 (기도 백업·현관안내는 그 주 첫날 기준).
 */
function ceServedFromCells(ym, cells, sched, undoSwaps, until) {
  var served = {};
  // undoSwaps: 표 메모에 적힌 '순서 바꿈' 을 거꾸로 되돌려, 순번대로 선 순서를 봅니다.
  var preacherAt = {};
  for (var pIso in cells.days) {
    if (Object.prototype.hasOwnProperty.call(cells.days, pIso)) preacherAt[pIso] = cells.days[pIso].preacher;
  }
  if (undoSwaps && cells.swaps && cells.swaps.length) {
    // 바꾼 순서(넘친 날짜 순)의 반대로 되돌립니다. 되돌리는 중에 메모와 표가 안 맞으면
    // (손으로 고친 칸이 있으면) 되돌리지 않고 표에 보이는 그대로 씁니다.
    var undone = {};
    for (var key0 in preacherAt) {
      if (Object.prototype.hasOwnProperty.call(preacherAt, key0)) undone[key0] = preacherAt[key0];
    }
    var undo = cells.swaps.slice().sort(function (x, y) { return x.a < y.a ? 1 : (x.a > y.a ? -1 : 0); });
    var ok = true;
    for (var u = 0; u < undo.length && ok; u++) {
      var sw = undo[u];
      if (undone[sw.a] === undefined || undone[sw.b] === undefined ||
          String(undone[sw.b]).trim() !== sw.who || String(undone[sw.a]).trim() !== sw.partner) {
        ok = false;
        break;
      }
      var t = undone[sw.a];
      undone[sw.a] = undone[sw.b];
      undone[sw.b] = t;
    }
    if (ok) preacherAt = undone;
  }
  function add(key, names) {
    if (!key || !names || !names.length) return;
    if (!served[key]) served[key] = [];
    for (var q = 0; q < names.length; q++) served[key].push(names[q]);
  }
  var i, d, c;
  for (i = 0; i < sched.dawnDays.length; i++) {
    d = sched.dawnDays[i];
    if (d.iso.slice(0, 7) !== ym) continue;
    if (until && d.iso > until) continue;
    if (preacherAt[d.iso] === undefined) continue;
    if (!d.blankSermon) add(d.smGroup, ceSplitNames(preacherAt[d.iso]));
  }
  // 기도 백업은 한 주에 한 번 순번이 돕니다. 그 주 수요일·토요일에 같은 사람이
  // 두 번 적혀 있으므로, 이 달 몫인 주마다 처음 적힌 날 것만 셉니다.
  var weeks = ceBackupWeeks(sched);
  for (i = 0; i < weeks.length; i++) {
    if (weeks[i].owner !== ym) continue;
    if (until && weeks[i].days[0].iso > until) continue;
    for (var j = 0; j < weeks[i].days.length; j++) {
      d = weeks[i].days[j];
      if (d.offBackup) continue;
      c = cells.days[d.iso];
      if (c && c.subs && c.subs.length) { add('backup', c.subs); break; }
    }
  }
  for (i = 0; i < sched.usherWeeks.length; i++) {
    var w = sched.usherWeeks[i];
    // '휴일(현관안내)' 주라도 표에 이름이 적혀 있으면 (그 표를 만든 뒤에 달력에 적은 경우) 그 사람들은
    // 선 것으로 셉니다. 안 세면 다음 주에 같은 두 사람이 또 섭니다. '빈칸(현관안내)' 주는 손으로 적는 칸이라 뺍니다.
    if (w.iso.slice(0, 7) !== ym || w.blankUsher) continue;
    if (until && w.iso > until) continue;
    add('usher', cells.ushers[ceWeekStart(w.iso)] || []);
  }
  return served;
}

/**
 * 이미 더 뒤 달 시트가 있는 상태에서 이 달을 다시 만들면 알려 줍니다.
 * 뒤 달은 이 달 표에 이어서 만든 것이라, 이 달 끝 쪽 이름이 바뀌었으면 뒤 달 시작도 달라져야 합니다.
 */
function cePastMonthNotes(year, month) {
  var mine = ceFormatYearMonth(year, month);
  var sheets = ceSS().getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    if (ceIsMonthSheetName(name) && name > mine) {
      return ['이 달보다 뒤 달(' + name + ') 시트가 이미 있습니다. ' +
        '뒤 달은 이 달 표에 이어서 만든 것이라, 이번에 이 달 끝 쪽 이름이 바뀌었으면 ' +
        '뒤 달도 다시 만들어 주세요.'];
    }
  }
  return [];
}

/** 같은 요일 횟수를 못 맞춘 경우, 왜 그런지 한 번만 덧붙입니다. */
function ceSameDowHintNotes(sched, grid) {
  var ym = ceGridYm(grid);
  for (var iso in sched.byIso) {
    if (!Object.prototype.hasOwnProperty.call(sched.byIso, iso)) continue;
    if (iso.slice(0, 7) !== ym) continue;
    if (sched.byIso[iso].dowWarnSermon) {
      return ['같은 요일 횟수(' + ceSameDowLimitText() + ')를 넘는 자리가 남았습니다. ' +
        '명단 사람 수가 너무 적거나(1~2명) 휴가가 몰리면 다 풀지 못합니다. ' +
        '명단에 사람을 더 넣으면 풀립니다.'];
    }
  }
  return [];
}

/**
 * 달력에 적힌 이름이 명단에 없으면 알려 줍니다.
 * '김목사' 를 '김목사님' 이라고 적으면 프로그램은 다른 사람으로 보고 그냥 넘어가므로,
 * 그 사람은 빠지지 않고 그대로 표에 들어갑니다. 오타는 이렇게만 잡힙니다.
 */
function ceUnknownNameNotes(rot, exceptions, grid) {
  var known = {};
  for (var i = 0; i < CE_ROTATION_COLUMNS.length; i++) {
    var list = rot[CE_ROTATION_COLUMNS[i].key] || [];
    for (var n = 0; n < list.length; n++) known[list[n]] = true;
  }

  var seen = {};
  var unknown = [];
  var ym = ceGridYm(grid);
  for (var e = 0; e < exceptions.length; e++) {
    var ex = exceptions[e];
    if (String(ex.start).slice(0, 7) !== ym) continue;                 // 이번 달 것만 봅니다
    if (ceIsOffName(ex.name)) continue;                                 // '휴일'·'빈칸' 은 사람이 아닙니다
    if (known[ex.name] || seen[ex.name]) continue;
    seen[ex.name] = true;
    unknown.push(ex.name + ' (' + ex.start + ')');
  }

  if (!unknown.length) return [];
  return ['[' + CE_TAB.CALENDAR + '] 에 적힌 ' + unknown.join(', ') + ' 은(는) 명단에 없는 이름입니다. ' +
    '이름이 다르면 그 사람은 빠지지 않고 그대로 배정됩니다. 오타가 아닌지 확인해 주세요.'];
}

function ceCollectWarnings(grid, sched, cfg) {
  var out = [];
  var labels = [
    { gap: 'gapSermon', label: '설교자' },
    { gap: 'gapBackup', label: '기도 백업' }
  ];
  for (var w = 0; w < grid.weeks.length; w++) {
    for (var c = 0; c < CE_OUT.COLS; c++) {
      var cell = grid.weeks[w][c];
      var a = sched.byIso[cell.iso];
      // 앞뒤 달 날짜(흐린 칸)는 그 달 표가 주인이라 그 달을 만들 때 알립니다.
      if (!a || !cell.inMonth) continue;
      if (a.dowWarnSermon) out.push(cell.iso + ' : ' + a.dowWarnSermon);
      for (var i = 0; i < labels.length; i++) {
        if (a[labels[i].gap]) {
          out.push(cell.iso + ' : ' + labels[i].label + ' 를 채우지 못했습니다 (전원 예외)');
        }
      }
    }
  }
  return out;
}

/** 휴일 칸: 비운 채로 표시만 해 둡니다. 그대로 손으로 적으시면 됩니다. */
/** '이름, 이름' 처럼 한 칸에 여럿 적힌 것을 사람 단위로 나눕니다. */
function ceSplitNames(v) {
  if (v === null || v === undefined || v === '') return [];
  if (Object.prototype.toString.call(v) === '[object Date]') return [];   // 손으로 적은 날짜
  var parts = String(v).split(',');
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i].trim();
    if (t) out.push(t);
  }
  return out;
}

/**
 * 이미 만들어 둔 'YYYY-MM' 시트에서 그 달 칸을 그대로 읽어 옵니다.
 *
 * 앞뒤 달 칸(흐리게 나오는 칸)은 그 달 시트가 주인입니다. 여기서 읽어다 쓰면,
 * 그 사이 명단이 바뀌었더라도 두 시트가 같은 이름을 보여 줍니다.
 * 새 달을 시작할 때 '지난달 마지막 사람' 을 찾는 데도 씁니다.
 *
 * 줄은 A열의 줄 이름으로 알아봅니다. 그래서 예전 모양(방송실 줄이 있던 표,
 * 서브 한 칸에 '이름, 이름')으로 만든 시트도 읽고, 방송실 줄은 그냥 넘어갑니다.
 * 시트가 없거나 모양이 다르면 null 을 돌려주고, 그때는 계산한 값을 씁니다.
 */
function ceReadMonthCells(ym) {
  if (ceCellsCache && Object.prototype.hasOwnProperty.call(ceCellsCache, ym)) return ceCellsCache[ym];
  var got = ceReadMonthCellsNow(ym);
  if (ceCellsCache) ceCellsCache[ym] = got;
  return got;
}

/* 리셋한 달로 만든 표에 붙이는 제목 칸 메모. 다시 만들 때 리셋 전에 만든 표인지 가립니다. */
var CE_RESTART_MARK = '처음부터 시작한 달 (리셋)';

function ceReadMonthCellsNow(ym) {
  var sh = ceSheet(ym, false);
  if (!sh) return null;
  var parts = String(ym).split('-');
  var grid = ceMonthGrid(Number(parts[0]), Number(parts[1]));

  // 표 전체를 한 번에 읽습니다. (주마다 따로 읽으면 달이 쌓일수록 느려집니다)
  // 현관안내 열 오른쪽도 조금 더 읽습니다. H열에 열을 끼우면 기도 백업·현관안내가 오른쪽으로 밀립니다.
  var width = CE_OUT.USHER_COL + 3;
  var scanTo = CE_OUT.FIRST_BLOCK_ROW + grid.weeks.length * 6;
  var area = sh.getRange(1, 1, scanTo, width);
  var values = area.getValues();
  var notes = area.getNotes();

  // 블록 높이를 'Date' 줄 사이 간격으로 알아냅니다 (지금 3줄 / 예전 4·5줄)
  var dateRows = [];
  for (var r = 0; r < values.length; r++) {
    if (String(values[r][0]).trim() === CE_ROW_LABELS[0]) dateRows.push(r + 1);
  }
  if (dateRows.length < grid.weeks.length || dateRows.length < 2) return null;
  var height = dateRows[1] - dateRows[0];
  if (height < 3 || height > 6) return null;
  // 블록마다 높이가 같아야 합니다. 블록 안 줄 하나를 지우거나 끼우면 다음 주 줄을 이 주 이름으로 읽게 됩니다.
  for (var gw = 2; gw < grid.weeks.length; gw++) {
    if (dateRows[gw] - dateRows[gw - 1] !== height) return null;
  }
  var need = dateRows[grid.weeks.length - 1] + height - 1;
  if (need > scanTo) {
    // 위쪽에 줄을 끼워 넣어 표가 아래로 밀린 경우
    area = sh.getRange(1, 1, need, width);
    values = area.getValues();
    notes = area.getNotes();
  }

  // 날짜가 제자리(B~G열)에 있어야 읽습니다. 앞쪽에 열을 끼우거나 지우면 이름이 하루씩 밀려 읽히고,
  // 다시 만들 때 그 밀린 이름이 지난 날짜로 굳어 버립니다. 그럴 때는 '모양이 다른 표' 로 봅니다.
  for (var dw = 0; dw < grid.weeks.length; dw++) {
    var dateRow = values[dateRows[dw] - 1] || [];
    for (var dc = 0; dc < CE_OUT.COLS; dc++) {
      if (Number(dateRow[CE_OUT.FIRST_COL - 1 + dc]) !== grid.weeks[dw][dc].day) return null;
    }
  }
  // 기도 백업·현관안내 열은 머리글로 찾습니다. 기도 백업 열이 없으면 기도 백업이 날짜 칸 안에 있던
  // 예전 표이고, 현관안내 머리글도 못 찾으면 예전 자리(I열)를 봅니다.
  var usherCol = 0;
  var backupCol = 0;
  for (var hr = 0; hr < dateRows[0] - 1; hr++) {
    var headRow = values[hr] || [];
    for (var hc = CE_OUT.FIRST_COL - 1 + CE_OUT.COLS; hc < headRow.length; hc++) {
      var head = String(headRow[hc] == null ? '' : headRow[hc]).trim();
      if (!usherCol && head === CE_USHER_HEADER) usherCol = hc + 1;
      if (!backupCol && CE_BACKUP_HEADERS.indexOf(head) >= 0) backupCol = hc + 1;
    }
  }

  // 블록마다 줄 이름(A열)이 첫 블록과 같아야 합니다. (마지막 블록에서 줄을 지운 경우 등)
  for (var lw = 1; lw < grid.weeks.length; lw++) {
    for (var lk = 1; lk < height; lk++) {
      var want = String((values[dateRows[0] - 1 + lk] || [])[0] || '').trim();
      var got = String((values[dateRows[lw] - 1 + lk] || [])[0] || '').trim();
      if (want !== got) return null;
    }
  }

  // 블록 안 줄마다 무슨 줄인지: 'preacher' / 'sub' / '' (방송실 등 쓰지 않는 줄)
  var kinds = [];
  var inSub = false;
  for (var k = 1; k < height; k++) {
    var label = String(values[dateRows[0] - 1 + k] ? values[dateRows[0] - 1 + k][0] : '').trim();
    if (label === CE_ROW_LABELS[1]) { kinds[k] = 'preacher'; inSub = false; }
    else if (label === CE_PASSAGE_LABEL) { kinds[k] = 'passage'; inSub = false; }
    else if (label === CE_SUB_LABEL || CE_OLD_SUB_LABELS.indexOf(label) >= 0) { kinds[k] = 'sub'; inSub = true; }
    else if (label === '' && inSub) kinds[k] = 'sub';     // 병합된 줄 이름 아래 칸
    else { kinds[k] = ''; inSub = false; }
  }
  // 머리글을 지워 못 찾았어도, 날짜 칸 아래 기도 백업 줄이 없으면 지금 모양(I열 기도 백업, J열 현관안내)입니다.
  if (!backupCol && kinds.indexOf('sub') < 0 && usherCol !== CE_OUT.BACKUP_COL) {
    backupCol = CE_OUT.BACKUP_COL;
    if (!usherCol) usherCol = CE_OUT.USHER_COL;
  }
  if (!usherCol) usherCol = backupCol ? backupCol + 1 : CE_OLD_USHER_COL;

  var out = {
    days: {}, ushers: {}, swaps: [],
    usherLabels: {},    // 주마다 현관안내 머리글 '(30,2)' - 그 주 두 사람이 서는 날
    backups: {},        // 주마다 기도 백업 두 사람 (예전 표는 날짜 칸에서 뽑아 둡니다)
    backupLabels: {},   // 주마다 기도 백업 머리글 '(30,2)' - 그 주 두 사람이 서는 날
    notes: {},          // 설교자 칸 메모 (다시 만들 때 지난 날짜 칸에 그대로 옮깁니다)
    swapPairs: [],      // 같은 요일 때문에 맞바꾼 두 날 [날짜, 상대 날짜]
    restartMade: String(notes[0] && notes[0][0] || '').indexOf(CE_RESTART_MARK) >= 0
  };
  for (var w = 0; w < grid.weeks.length; w++) {
    var base = dateRows[w] - 1;                     // values 는 0부터
    for (var c = 0; c < CE_OUT.COLS; c++) {
      var col = CE_OUT.FIRST_COL + c - 1;
      var iso = grid.weeks[w][c].iso;
      var preacher = [];
      var subs = [];
      var memo = [];
      var passage = null;            // 본문 줄이 없는 예전 표면 null
      for (var q = 1; q < height; q++) {
        var row = values[base + q] || [];
        if (kinds[q] === 'preacher') {
          preacher = preacher.concat(ceSplitNames(row[col]));
          var note = notes[base + q] ? notes[base + q][col] : '';
          if (note) memo.push(note);
          ceSwapsFromNote(iso, note, out.swaps);
          ceSwapPairsFromNote(iso, note, out.swapPairs);
        }
        if (kinds[q] === 'sub') subs = subs.concat(ceSplitNames(row[col]));
        if (kinds[q] === 'passage') passage = ceCellText(row[col]);
      }
      out.days[iso] = { preacher: preacher.join(CE_NAME_JOIN), subs: subs };
      if (passage !== null) out.days[iso].passage = passage;
      if (memo.length) out.notes[iso] = memo.join('\n');
    }
    var ushers = [];
    for (var u = 1; u < height; u++) {
      ushers = ushers.concat(ceSplitNames((values[base + u] || [])[usherCol - 1]));
    }
    var weekIso = grid.weeks[w][0].iso;
    out.ushers[weekIso] = ushers;
    out.usherLabels[weekIso] = String((values[base] || [])[usherCol - 1] || '').trim();
    if (backupCol) ceReadBackupColumn(out, grid.weeks[w], values, base, height, backupCol);
    else ceBackupColumnFromDays(out, grid.weeks[w]);
  }
  return out;
}

/**
 * 기도 백업 열(I열)에서 그 주 두 사람을 읽고, 머리글 '(2,5)' 의 날짜 칸마다 그 두 사람을 담습니다.
 * 날짜별로 담아 두어야 지난 표에서 이어 가기·그대로 두기·바뀐 칸 찾기가 예전 표와 똑같이 돕니다.
 * 머리글 날짜를 지웠으면 현관안내 머리글 날짜(같은 기도 백업 요일)로 대신합니다.
 */
function ceReadBackupColumn(out, week, values, base, height, backupCol) {
  var names = [];
  for (var u = 1; u < height; u++) {
    names = names.concat(ceSplitNames((values[base + u] || [])[backupCol - 1]));
  }
  var weekIso = week[0].iso;
  var label = String((values[base] || [])[backupCol - 1] || '').trim();
  out.backups[weekIso] = names;
  out.backupLabels[weekIso] = label;
  var days = (label.match(/\d+/g) || []).map(Number);
  if (!days.length) days = (String(out.usherLabels[weekIso] || '').match(/\d+/g) || []).map(Number);
  for (var c = 0; c < week.length; c++) {
    var day = out.days[week[c].iso];
    if (day) day.subs = days.indexOf(week[c].day) >= 0 ? names.slice() : [];
  }
}

/** 기도 백업이 날짜 칸 안에 있던 예전 표: 그 주 처음 적힌 두 사람과, 그 두 사람이 적힌 날을 뽑아 둡니다. */
function ceBackupColumnFromDays(out, week) {
  var pair = null;
  var days = [];
  for (var c = 0; c < week.length; c++) {
    var subs = (out.days[week[c].iso] || {}).subs || [];
    if (!subs.length) continue;
    if (!pair) pair = subs;
    if (subs.join('\n') === pair.join('\n')) days.push(week[c].day);
  }
  out.backups[week[0].iso] = pair ? pair.slice() : [];
  out.backupLabels[week[0].iso] = days.length ? '(' + days.join(',') + ')' : '';
}

/**
 * 설교자 칸 메모에서 '순서 바꿈' 이 걸린 두 날을 찾습니다. 넘친 날 메모와 상대 날 메모 모두,
 * 예전 모양 메모(상대 이름 없음)도 읽습니다. 다시 만들 때 두 날 사이에서 자르지 않으려고 씁니다.
 */
function ceSwapPairsFromNote(iso, note, out) {
  var lines = String(note == null ? '' : note).split(/\n| \/ /);
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/(\d{4}-\d{2}-\d{2})\s.*과 순서 바꿈/);
    if (m && m[1] !== iso) out.push([iso, m[1]]);
  }
  return out;
}

/**
 * 설교자 칸 메모에서 '같은 요일이라 다른 날과 순서를 바꾼 기록' 을 읽습니다.
 * 넘친 날(iso) 메모에 'OOO 님 월요일 설교가 두 번째라 2026-12-23 XXX 님과 순서 바꿈' 처럼 적혀 있습니다.
 * 맞바꾼 직후에는 OOO 가 상대 날(2026-12-23)에, XXX 가 넘친 날(iso)에 서 있습니다.
 * 상대 이름이 없는 예전 메모는 손으로 고친 칸을 가려낼 수 없어 쓰지 않습니다.
 * (상대 날 메모 '2026-12-21 과 순서 바꿈 (월요일 설교 두 번째)' 는 같은 일을 다시 적은 것이라 세지 않습니다.)
 */
function ceSwapsFromNote(iso, note, out) {
  var lines = String(note == null ? '' : note).split(/\n| \/ /);
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/^\s*(.*?) 님 .*번째라 (\d{4}-\d{2}-\d{2}) (.+?) 님과 순서 바꿈/);
    if (m) out.push({ a: iso, b: m[2], who: m[1], partner: m[3] });
  }
  return out;
}

/** 이 달 격자에 섞여 있는 앞뒤 달의 이미 만들어 둔 시트를 모아 둡니다. */
function ceNeighbourCells(year, month, grid) {
  var mine = ceFormatYearMonth(year, month);
  var found = {};
  for (var w = 0; w < grid.weeks.length; w++) {
    for (var c = 0; c < CE_OUT.COLS; c++) {
      var ym = grid.weeks[w][c].iso.slice(0, 7);
      if (ym === mine || found[ym] !== undefined) continue;
      found[ym] = ceReadMonthCells(ym);
    }
  }
  return { mine: mine, months: found };
}

/**
 * 리셋한 달([처음부터 시작하는 달]) 시트에서 그 칸이 지난달 날짜인지.
 * 그 달은 순번을 맨 위부터 새로 시작하므로, 첫 주에 섞인 지난달 순서자는 보이지 않게 합니다.
 */
function ceHidePrevMonth(cfg, mine, iso) {
  return !!(cfg && cfg.restartYm && cfg.restartYm === mine && String(iso).slice(0, 7) < mine);
}

/** 그 칸을 이웃 달 시트에서 읽어 올 수 있으면 돌려줍니다. */
function ceBorrowedCell(nb, iso) {
  var ym = iso.slice(0, 7);
  if (!nb || ym === nb.mine) return null;
  var got = nb.months[ym];
  return (got && got.days[iso]) || null;
}

/** 칸 값을 글자로 (빈칸·숫자·날짜 모두) */
function ceCellText(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return '';
  return String(v).trim();
}

/**
 * 그날 '본문' 칸에 적을 글.
 * 그 날짜 달 표(이 달이면 지금 표, 앞뒤 달이면 그 달 표)에 적힌 본문이 있으면 그대로 둡니다.
 * 손으로 고친 본문을 다시 만들 때 지우지 않으려는 것입니다. 비어 있으면 배정표(Passages.gs)대로 채웁니다.
 */
function cePassageCellText(iso, own, nb) {
  var held = ceBorrowedCell(nb, iso) || (own && own.days ? own.days[iso] : null);
  var text = held && typeof held.passage === 'string' ? held.passage : '';
  return text || cePassageFor(iso);
}

/**
 * 한 칸에 붙일 메모를 모아 한 번에 씁니다.
 * 한 칸에 사연이 둘 이상일 수 있어서, 따로따로 쓰면
 * 뒤에 쓴 것이 앞의 것을 덮어 버립니다.
 */
function ceWriteNote(sh, row, col, lines) {
  var kept = [];
  for (var i = 0; i < lines.length; i++) {
    if (lines[i]) kept.push(lines[i]);
  }
  if (kept.length) sh.getRange(row, col).setNote(kept.join('\n'));
}

/**
 * 보통 순번에서 뺀 칸(휴일·빈칸). 따로 색칠하지 않고 칸 메모만 남깁니다.
 * 휴일 명단에서 채운 칸이면 이름이 들어 있고, '빈칸' 으로 잡았으면 비어 있습니다.
 */
function ceMarkHoliday(sh, row, col, blank) {
  sh.getRange(row, col).setNote(blank ? '빈칸 — 직접 입력하세요' : '휴일 — 직접 입력하세요');
}

/** 명단은 있는데 그날 전원이 예외라 못 채운 칸. */
function ceMarkGap(sh, row, col) {
  sh.getRange(row, col).setBackground(CE_COLOR.WARN_BG).setNote('배정할 사람이 없습니다 (전원 예외)');
}

/** 그 주 현관안내가 어느 달 몫인지 (그 주 수요일이 든 달) */
function ceUsherOwnerMonth(week, cfg) {
  var first = ceBackupDows(cfg)[0];
  for (var c = 0; c < week.length; c++) {
    if (week[c].dow === first) return week[c].iso.slice(0, 7);
  }
  return week[0].iso.slice(0, 7);
}

/**
 * 한 주 블록의 기도 백업 칸(I열)을 채웁니다.
 *   맨 윗칸 - 그 주 두 사람이 서는 날짜, 예) (7,10)  (휴일·빈칸으로 비운 날은 뺍니다)
 *   아래 두 칸 - 그 주 두 사람, 한 칸에 한 사람
 * owner : 그 주 주인 달 시트를 읽은 것 (이 표가 주인이면 null). 있으면 그 표에 적힌 그대로 씁니다.
 * hide  : 리셋한 달의 지난달 몫인 주 - 날짜만 남기고 비웁니다.
 * fromIso / beforeIso : 리셋으로 나뉜 주에서 이 표가 맡는 날 (그날부터 / 그날 앞까지)
 * 반환값은 표에 적은 이름입니다.
 */
function ceWriteBackupBlock(sh, base, week, sched, cfg, owner, hide, fromIso, beforeIso) {
  var col = CE_OUT.BACKUP_COL;
  var dows = ceBackupDows(cfg);
  var view = [];               // 이 표가 맡는 그 주 기도 백업 날
  for (var c = 0; c < week.length; c++) {
    var cell = week[c];
    if (dows.indexOf(cell.dow) < 0) continue;
    if (fromIso && cell.iso < fromIso) continue;
    if (beforeIso && cell.iso >= beforeIso) continue;
    view.push(cell);
  }
  function days(list) {
    return '(' + list.map(function (d) { return d.day; }).join(',') + ')';
  }

  var names = [];
  var label = '';
  var serving = [];            // 그 두 사람이 서는 날 (휴일·빈칸이 아닌 날)
  var off = [];                // 휴일·빈칸으로 비운 날
  var gap = false;
  if (hide) {
    label = days(view);
  } else if (owner) {
    names = (owner.backups && owner.backups[week[0].iso]) || [];
    label = (owner.backupLabels && owner.backupLabels[week[0].iso]) || days(view);
  } else {
    for (var v = 0; v < view.length; v++) {
      var slot = ceSpecialSlot(view[v].dow, sched.byIso[view[v].iso] || {}, cfg);
      if (slot.off) { off.push({ cell: view[v], blank: slot.blank }); continue; }
      serving.push(view[v]);
      if (!names.length && slot.names.length) names = slot.names.slice();
      if (slot.gap) gap = true;
    }
    label = days(serving.length ? serving : view);
  }

  // 글자로 적어 둡니다. '(2)' 처럼 날이 하나면 시트가 음수 -2 로 바꿔 버립니다.
  sh.getRange(base, col).setNumberFormat('@').setValue(label)
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff')
    .setFontWeight('bold').setHorizontalAlignment('center');
  for (var k = 0; k < CE_USHER_SLOT_ROWS; k++) {
    var range = sh.getRange(base + 1 + k, col);
    range.setValue(k < CE_SPECIAL_PER_DAY ? (names[k] || '') : '')
      .setHorizontalAlignment('center')
      .setBackground(k === 0 ? CE_COLOR.BAND_BG : null);
    // 명단은 있는데 그 주 전원이 예외라 못 채운 자리만 표시합니다.
    if (gap && k < CE_SPECIAL_PER_DAY && !names[k]) {
      range.setBackground(CE_COLOR.WARN_BG).setNote(CE_BACKUP_GAP_NOTE);
    }
  }
  // 휴일·빈칸: 그 주를 통째로 비웠으면 이름 칸에, 하루만 비웠으면 머리글 칸에 메모를 남깁니다.
  if (off.length && !serving.length) {
    for (var h = 0; h < CE_SPECIAL_PER_DAY && h < CE_USHER_SLOT_ROWS; h++) {
      ceMarkHoliday(sh, base + 1 + h, col, off[0].blank);
    }
  } else if (off.length) {
    sh.getRange(base, col).setNote(off.map(function (o) {
      return ceShortDay(o.cell.iso) + '(' + CE_DOW_NAMES[o.cell.dow] + ') 은 ' +
        (o.blank ? '빈칸' : '휴일') + '이라 그날 기도 백업은 비웠습니다.';
    }).join('\n'));
  }
  return names.slice(0, CE_SPECIAL_PER_DAY);
}

/**
 * 한 주 블록의 현관안내 칸(J열)을 채웁니다.
 *   맨 윗칸 - 그 주 수요일·토요일 날짜, 예) (7,10)
 *   아래 칸 - 현관안내 명단 순서대로 두 명
 * 칸 색은 왼쪽 표의 같은 줄과 똑같이 맞춥니다.
 */
function ceWriteUsherBlock(sh, base, week, sched, cfg, borrowed, fromIso, beforeIso) {
  // 머리글에는 그 주 기도 백업 날짜를 적습니다. 예) 수·토면 (7,10)
  // fromIso 가 있으면(리셋으로 나뉜 주) 그날부터의 날만 적고, 현관안내도 그날 것을 씁니다.
  var backupDows = ceBackupDows(cfg);
  var wed = null;              // 그 주 첫 기도 백업 날 (현관안내도 이 날 기준)
  var days = [];
  for (var c = 0; c < CE_OUT.COLS; c++) {
    var cell = week[c];
    if (backupDows.indexOf(cell.dow) < 0) continue;
    if (fromIso && cell.iso < fromIso) continue;
    if (beforeIso && cell.iso >= beforeIso) continue;   // 리셋한 달 몫인 날은 머리글에서 뺍니다
    if (!wed) wed = cell;
    days.push(cell.day);
  }

  // 글자로 적어 둡니다. '(2)' 처럼 날이 하나면 시트가 음수 -2 로 바꿔 버립니다.
  var label = '(' + days.join(',') + ')';
  sh.getRange(base, CE_OUT.USHER_COL).setNumberFormat('@').setValue(label)
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff')
    .setFontWeight('bold').setHorizontalAlignment('center');

  // 그 주가 이웃 달 것이면, 현관안내 이름도 그 달 시트에서 읽어 씁니다.
  // (머리글 '(수,토)' 는 위에서 날짜로 이미 적었습니다.)
  if (borrowed) {
    for (var b = 0; b < CE_USHER_SLOT_ROWS; b++) {
      sh.getRange(base + 1 + b, CE_OUT.USHER_COL)
        .setValue(b < CE_USHER_PER_WEEK ? (borrowed[b] || '') : '')
        .setHorizontalAlignment('center')
        .setBackground(b === 0 ? CE_COLOR.BAND_BG : null);
    }
    return borrowed.slice(0, CE_USHER_PER_WEEK);
  }

  var info = (wed && sched.byIso[wed.iso]) || {};
  var names = info.ushers || [];
  for (var k = 0; k < CE_USHER_SLOT_ROWS; k++) {
    var cellRange = sh.getRange(base + 1 + k, CE_OUT.USHER_COL);
    cellRange.setValue((k < CE_USHER_PER_WEEK && names[k]) ? names[k] : '')
      .setHorizontalAlignment('center');
    // 왼쪽 표의 같은 줄과 같은 바탕색
    cellRange.setBackground(k === 0 ? CE_COLOR.BAND_BG : null);
    // 못 채운 자리를 표시합니다. 채운 자리는 멀쩡하므로 빈 자리만 칠합니다.
    if (info.gapUsher && k < CE_USHER_PER_WEEK && !names[k]) {
      cellRange.setBackground(CE_COLOR.WARN_BG).setNote(CE_USHER_GAP_NOTE);
    }
  }
  return names.slice(0, CE_USHER_PER_WEEK);
}

/**
 * 이 달 표에 실제로 적은 사람 이름을 모읍니다. (가나다 순)
 * 계산값이 아니라 표에 쓴 칸(이웃 달 표에서 따온 칸, 지난 날짜로 그대로 둔 칸 포함)에서 모아야
 * 표에 보이는 이름마다 체크박스가 있고, 표에 없는 이름은 목록에 나오지 않습니다.
 */
function ceNamesShown(written) {
  var seen = {};
  var out = [];
  for (var i = 0; i < written.length; i++) {
    var n = String(written[i] == null ? '' : written[i]).trim();
    if (!n || seen[n]) continue;
    seen[n] = true;
    out.push(n);
  }
  out.sort();
  return out;
}

/**
 * 표 아래에 이름 목록을 깔고 그 밑에 체크박스를 붙입니다.
 * 체크하면 그 사람 칸이 보입니다. 색칠은 조건부 서식이 하므로 누르는 즉시 반응합니다.
 * 한 사람씩만 체크되게 하는 것은 onEdit(ceOnNamePick) 이 맡습니다.
 *
 * 반환값은 이 구역이 끝나는 줄 번호입니다.
 */
function ceWriteNamePicker(sh, startRow, totalCols, grid, written) {
  sh.setConditionalFormatRules([]);

  var names = ceNamesShown(written);
  if (!names.length) return startRow - 1;

  sh.getRange(startRow, 1, 1, totalCols).merge()
    .setValue('이름을 체크하면 그 사람 칸이 표시됩니다 — 설교는 노랑, 기도 백업은 하늘색, 현관안내는 연한 초록. 설교하는 날은 본문 칸도 노랑입니다. 1분 뒤 풀립니다.')
    .setFontSize(9).setFontColor('#666666');

  var perLine = CE_OUT.COLS;                 // 표 너비에 맞춰 한 줄에 6명씩
  var row = startRow + 1;
  var pairs = [];                            // [{nameRow, checkRow, count}]

  for (var i = 0; i < names.length; i += perLine) {
    var chunk = names.slice(i, i + perLine);
    var nameRow = row;
    var checkRow = row + 1;

    sh.getRange(nameRow, CE_OUT.FIRST_COL, 1, chunk.length).setValues([chunk])
      .setBackground('#efefef').setFontWeight('bold')
      .setHorizontalAlignment('center').setFontSize(10);
    sh.getRange(checkRow, CE_OUT.FIRST_COL, 1, chunk.length)
      .insertCheckboxes().setHorizontalAlignment('center');

    pairs.push({ nameRow: nameRow, checkRow: checkRow, count: chunk.length });
    row += 2;
  }

  var lastPickerRow = row - 1;
  sh.getRange(startRow + 1, 1, lastPickerRow - startRow, totalCols)
    .setBorder(true, true, true, true, true, true, CE_COLOR.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  ceApplyHighlightRule(sh, pairs, grid.weeks.length);
  return lastPickerRow;
}

/**
 * 체크한 이름과 같은 칸을 칠하는 조건부 서식.
 * 설교자 줄은 노랑, 기도 백업(I열)은 하늘색, 현관안내(J열)는 연한 초록입니다.
 * 그 사람이 설교하는 날은 바로 아래 본문 칸도 노랑으로 칠합니다.
 *
 * 규칙 하나가 여러 자리에 걸리므로, 조건식이 자리에 휘둘리지 않도록
 * INDIRECT(ADDRESS(ROW(),COLUMN())) 로 '지금 이 칸' 을 가리킵니다.
 * 본문 칸 규칙은 같은 방법으로 '지금 칸 바로 위 칸' 을 가리킵니다.
 *
 * 다른 사람을 체크하면 먼저 체크는 onEdit 이 풀어 주는데, 스크립트라 1초쯤 걸립니다.
 * 그 사이에도 색은 곧바로 새 사람으로 바뀌도록, 체크가 둘 이상이면 숨긴 K1 칸에 적힌
 * '바로 전에 체크한 이름' 은 칠하지 않고, 그 체크박스는 흐린 회색으로 보이게 합니다.
 */
function ceApplyHighlightRule(sh, pairs, weekCount) {
  var from = ceColumnLetter(CE_OUT.FIRST_COL);
  var prev = '$' + ceColumnLetter(CE_OUT.PICK_COL) + '$' + CE_OUT.PICK_ROW;   // $K$1
  // 켜진 체크 수
  var checkedCount = '(' + pairs.map(function (p) {
    var to = ceColumnLetter(CE_OUT.FIRST_COL + p.count - 1);
    return 'COUNTIF($' + from + '$' + p.checkRow + ':$' + to + '$' + p.checkRow + ',TRUE)';
  }).join('+') + ')';
  // 지금 칸에서 off 줄 떨어진 칸의 이름이 체크돼 있는지 (곧 풀릴 바로 전 체크는 빼고)
  function picked(off) {
    var cell = 'INDIRECT(ADDRESS(ROW()' + (off > 0 ? '+' + off : off < 0 ? String(off) : '') + ',COLUMN()))';
    var terms = pairs.map(function (p) {
      var to = ceColumnLetter(CE_OUT.FIRST_COL + p.count - 1);
      return 'COUNTIFS($' + from + '$' + p.nameRow + ':$' + to + '$' + p.nameRow + ',' + cell +
        ',$' + from + '$' + p.checkRow + ':$' + to + '$' + p.checkRow + ',TRUE)';
    });
    return 'AND(' + cell + '<>"",(' + terms.join('+') + ')>0,OR(' + checkedCount + '<2,' + cell + '<>' + prev + '))';
  }
  var formula = '=' + picked(0);
  // 체크박스 칸: 켜져 있지만 곧 풀릴 바로 전 체크면 흐리게
  var staleCheck = '=AND(INDIRECT(ADDRESS(ROW(),COLUMN()))=TRUE,' + checkedCount + '>1,' +
    'INDIRECT(ADDRESS(ROW()-1,COLUMN()))=' + prev + ')';
  // 본문 칸: 바로 위가 설교자입니다.
  var passageSermon = '=' + picked(1 - CE_OUT.PASSAGE_ROW);

  var sermonRanges = [];
  var otherRanges = [];
  var subRanges = [];
  var passageRanges = [];
  for (var w = 0; w < weekCount; w++) {
    var base = CE_OUT.FIRST_BLOCK_ROW + w * CE_OUT.BLOCK_ROWS;
    sermonRanges.push(sh.getRange(base + 1, CE_OUT.FIRST_COL, 1, CE_OUT.COLS));
    subRanges.push(sh.getRange(base + 1, CE_OUT.BACKUP_COL, CE_USHER_SLOT_ROWS, 1));
    otherRanges.push(sh.getRange(base + 1, CE_OUT.USHER_COL, CE_USHER_SLOT_ROWS, 1));
    passageRanges.push(sh.getRange(base + CE_OUT.PASSAGE_ROW, CE_OUT.FIRST_COL, 1, CE_OUT.COLS));
  }
  // 체크한 이름 칸도 함께 물듭니다. 설교자와 같은 색으로 둡니다.
  var checkRanges = [];
  for (var i = 0; i < pairs.length; i++) {
    sermonRanges.push(sh.getRange(pairs[i].nameRow, CE_OUT.FIRST_COL, 1, pairs[i].count));
    checkRanges.push(sh.getRange(pairs[i].checkRow, CE_OUT.FIRST_COL, 1, pairs[i].count));
  }

  sh.setConditionalFormatRules([
    ceHighlightRule(formula, CE_COLOR.PICK_SERMON_BG, sermonRanges),
    ceHighlightRule(formula, CE_COLOR.PICK_OTHER_BG, otherRanges),
    ceHighlightRule(formula, CE_COLOR.PICK_SUB_BG, subRanges),
    ceHighlightRule(passageSermon, CE_COLOR.PICK_SERMON_BG, passageRanges),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(staleCheck)
      .setFontColor(CE_COLOR.PICK_STALE)
      .setRanges(checkRanges)
      .build()
  ]);
}

function ceHighlightRule(formula, background, ranges) {
  return SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(formula)
    .setBackground(background)
    .setRanges(ranges)
    .build();
}

/** '설교 4명 / 기도 백업 3명 / ...' 처럼 채워진 명단만 적습니다. */
function ceRotationSummary(rot) {
  var parts = [];
  var people = rot._people || {};
  for (var i = 0; i < CE_ROTATION_COLUMNS.length; i++) {
    var def = CE_ROTATION_COLUMNS[i];
    var list = rot[def.key] || [];
    // (하프) 가 있으면 명단이 두 바퀴로 풀려 있으므로, 적힌 사람 수로 셉니다.
    var count = people[def.key] !== undefined ? people[def.key] : list.length;
    if (count) parts.push(def.header + ' ' + count + '명');
  }
  return parts.length ? parts.join(' / ') : '명단 없음';
}

function ceWriteMonthSheet(year, month, grid, sched, cfg, rot, nbIn) {
  // 지우기 전에 지금 표에 적힌 본문을 읽어 둡니다 (손으로 고친 본문은 그대로 둡니다)
  var own = ceSheet(ceMonthSheetName(year, month), false) ? ceReadMonthCells(ceFormatYearMonth(year, month)) : null;
  var sh = ceSheet(ceMonthSheetName(year, month), true);
  sh.clear();
  sh.clearNotes();
  // clear() 는 내용과 서식만 지웁니다. 병합과 데이터 확인(체크박스) 규칙은 남아서,
  // 지난번 체크박스 자리에 이번에 글자가 들어가면 시트가 규칙 위반이라고 합니다.
  // 그리는 자리마다 어긋나지 않도록 둘 다 먼저 걷어냅니다.
  var whole = sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns());
  whole.breakApart();
  whole.clearDataValidations();

  var totalCols = CE_OUT.FIRST_COL + CE_OUT.COLS - 1;   // G열

  // 제목
  sh.getRange(CE_OUT.TITLE_ROW, 1, 1, totalCols).merge()
    .setValue(year + '년 ' + month + '월 새벽 설교자 및 백업')
    .setBackground(CE_COLOR.TITLE_BG).setFontColor('#ffffff')
    .setFontSize(12).setFontWeight('bold').setHorizontalAlignment('center');
  // 리셋한 달로 만든 표라는 표시. 다시 만들 때 이 표의 지난 날짜를 그대로 둘지 가리는 데 씁니다.
  if (cfg.restartYm && cfg.restartYm === ceFormatYearMonth(year, month)) {
    sh.getRange(CE_OUT.TITLE_ROW, 1).setNote(CE_RESTART_MARK);
  }

  // 요일 머리줄
  sh.getRange(CE_OUT.DOW_ROW, CE_OUT.FIRST_COL, 1, CE_OUT.COLS)
    .setValues([['월', '화', '수', '목', '금', '토']])
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff')
    .setFontWeight('bold').setHorizontalAlignment('center');

  // 앞뒤 달 칸은 그 달 시트가 주인입니다. 이미 있으면 거기서 읽어 씁니다.
  var nb = nbIn || ceNeighbourCells(year, month, grid);
  var written = [];              // 표에 실제로 적은 이름 (아래 이름 체크 목록에 씁니다)

  for (var w = 0; w < grid.weeks.length; w++) {
    var base = CE_OUT.FIRST_BLOCK_ROW + w * CE_OUT.BLOCK_ROWS;
    var week = grid.weeks[w];

    var dates = [];
    var preachers = [];
    var passages = [];             // 리딩지저스 본문 (날짜로 정해짐)

    // 기도 백업과 현관안내는 주 단위라, 그 주 첫 기도 백업 날(보통 수요일)이 든 달이 주인입니다.
    // (11/30 월요일에 시작해도 수요일이 12/2 이면 12월 몫입니다.)
    var weekOwner = ceUsherOwnerMonth(week, cfg);
    // 리셋한 달 1일이 주 중간이면, 그 주 1일부터의 날은 이 표가 맨 위부터 새로 세운 사람을 씁니다.
    var splitFrom = ceSplitWeekFrom(cfg, nb.mine, week[0].iso);
    if (splitFrom) weekOwner = nb.mine;
    var ownerCells = weekOwner !== nb.mine ? (nb.months[weekOwner] || null) : null;
    // 리셋한 달: 지난달 몫인 주는 기도 백업·현관안내 모두 비웁니다.
    var hideWeek = ceHidePrevMonth(cfg, nb.mine, weekOwner + '-01');
    // 리셋한 달 바로 앞 달 표: 나뉜 주의 1일부터의 날은 리셋한 달 표가 주인이라,
    // 이 표의 기도 백업·현관안내는 1일 앞 날만 맡습니다.
    var splitBefore = (!splitFrom && cfg.restartYm && cfg.restartYm > nb.mine &&
      ceRestartSplitWeek(cfg) === week[0].iso) ? cfg.restartYm + '-01' : '';

    for (var c = 0; c < CE_OUT.COLS; c++) {
      var cell = week[c];
      var a = sched.byIso[cell.iso] || { preacher: '' };
      var borrowed = ceBorrowedCell(nb, cell.iso);
      // 리셋한 달은 지난달 순서자를 보이지 않게 합니다 (날짜만 흐리게 남깁니다).
      var hidden = ceHidePrevMonth(cfg, nb.mine, cell.iso);
      dates.push(cell.day);
      passages.push(cePassageCellText(cell.iso, own, nb));
      preachers.push(hidden ? '' : (borrowed ? borrowed.preacher : (a.preacher || '')));
    }

    sh.getRange(base, 1, CE_ROW_LABELS.length, 1)
      .setValues(CE_ROW_LABELS.map(function (t) { return [t]; }))
      .setFontWeight('bold').setFontSize(9).setWrap(true);

    sh.getRange(base, CE_OUT.FIRST_COL, 1, CE_OUT.COLS).setValues([dates]);
    sh.getRange(base + 1, CE_OUT.FIRST_COL, 1, CE_OUT.COLS).setValues([preachers]);
    sh.getRange(base + CE_OUT.PASSAGE_ROW, CE_OUT.FIRST_COL, 1, CE_OUT.COLS)
      .setNumberFormat('@').setValues([passages])
      .setFontSize(9).setFontColor(CE_COLOR.PASSAGE).setWrap(true);
    written = written.concat(preachers);

    sh.getRange(base, 1, 1, totalCols)
      .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff').setFontWeight('bold');
    sh.getRange(base + 1, 1, 1, totalCols).setBackground(CE_COLOR.BAND_BG);

    // 기도 백업(I열)·현관안내(J열): 그 주 주인 달 시트가 있으면 거기 적힌 대로 씁니다.
    // 그래야 같은 주가 두 표에서 같은 사람입니다.
    written = written.concat(ceWriteBackupBlock(sh, base, week, sched, cfg, ownerCells, hideWeek, splitFrom, splitBefore));
    var fromNb = ownerCells ? ownerCells.ushers[week[0].iso] : null;
    if (hideWeek) fromNb = [];
    written = written.concat(ceWriteUsherBlock(sh, base, week, sched, cfg, fromNb, splitFrom, splitBefore) || []);
    sh.getRange(base, CE_OUT.FIRST_COL, CE_OUT.CONTENT_ROWS, CE_OUT.COLS).setHorizontalAlignment('center');

    // 이번 달이 아닌 칸은 흐리게 (앞뒤 달 시트와 이름은 서로 같습니다)
    for (var k = 0; k < CE_OUT.COLS; k++) {
      var cellInfo = week[k];
      var col = CE_OUT.FIRST_COL + k;
      if (!cellInfo.inMonth) {
        sh.getRange(base, col, CE_OUT.CONTENT_ROWS, 1).setFontColor(CE_COLOR.OUT_OF_MONTH);
      }
      // 이웃 달에서 빌려 온 칸은 그 달 시트가 주인이므로 표시를 덧대지 않습니다.
      if (ceBorrowedCell(nb, cellInfo.iso)) continue;
      if (ceHidePrevMonth(cfg, nb.mine, cellInfo.iso)) continue;
      var info = sched.byIso[cellInfo.iso];
      if (!info) continue;

      // 휴일·빈칸으로 잡은 칸에는 설교자 칸에만 메모를 남깁니다 (색은 칠하지 않고, Date 칸에는 메모를 붙이지 않습니다).
      if (info.offSermon) ceMarkHoliday(sh, base + 1, col, info.blankSermon);

      // 설교자 줄 메모 (같은 요일 횟수 규칙: 월 1번, 다른 요일 2번)
      ceWriteNote(sh, base + 1, col, [info.dowNoteSermon, info.dowWarnSermon]);
      if (info.dowWarnSermon) {
        sh.getRange(base + 1, col).setBackground(CE_COLOR.WARN_BG);
      }

      if (info.gapSermon) ceMarkGap(sh, base + 1, col);
    }
  }

  // 마지막 주 본문 줄. 그 아래 빈 줄 하나를 두고 이름 체크 목록이 옵니다.
  var lastRow = CE_OUT.FIRST_BLOCK_ROW + (grid.weeks.length - 1) * CE_OUT.BLOCK_ROWS + CE_OUT.CONTENT_ROWS - 1;

  // 기도 백업·현관안내 열 머리글. 표와 같은 모양으로 맞춥니다.
  sh.getRange(CE_OUT.DOW_ROW, CE_OUT.BACKUP_COL, 1, 2).setValues([[CE_BACKUP_HEADER, CE_USHER_HEADER]])
    .setBackground(CE_COLOR.HEAD_BG).setFontColor('#ffffff')
    .setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setWrap(true);

  // 테두리는 주마다 따로 둘러, 주 사이 빈 줄은 줄 없이 비어 보이게 합니다. 첫 주는 요일 머리글과 한 덩어리입니다.
  for (var bw = 0; bw < grid.weeks.length; bw++) {
    var top = bw === 0 ? CE_OUT.DOW_ROW : CE_OUT.FIRST_BLOCK_ROW + bw * CE_OUT.BLOCK_ROWS;
    var bottom = CE_OUT.FIRST_BLOCK_ROW + bw * CE_OUT.BLOCK_ROWS + CE_OUT.CONTENT_ROWS - 1;
    sh.getRange(top, 1, bottom - top + 1, totalCols)
      .setBorder(true, true, true, true, true, true, CE_COLOR.BORDER, SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(top, CE_OUT.BACKUP_COL, bottom - top + 1, 2)
      .setBorder(true, true, true, true, true, true, CE_COLOR.BORDER, SpreadsheetApp.BorderStyle.SOLID);
  }

  var pickerEnd = ceWriteNamePicker(sh, lastRow + 2, totalCols, grid, written);
  // K열은 '바로 전에 체크한 이름' 을 적어 두는 칸이라 숨깁니다 (이름 체크 색이 곧바로 바뀌게 씁니다).
  sh.hideColumns(CE_OUT.PICK_COL);

  var footRow = pickerEnd + 2;
  sh.getRange(footRow, 1, 1, totalCols).merge()
    .setValue('자동 생성 · 기준일 ' + cfg.anchor + ' · ' + ceRotationSummary(rot) +
      ' · ' + Utilities.formatDate(new Date(), ceTz(), 'yyyy-MM-dd HH:mm'))
    .setFontSize(9).setFontColor('#666666');

  sh.setColumnWidth(1, 105);        // 줄 이름이 접히지 않을 만큼
  // 요일 칸은 오른쪽 기도 백업·현관안내 칸과 같은 폭으로 (이름 하나가 넉넉히 들어갈 만큼)
  for (var col2 = CE_OUT.FIRST_COL; col2 <= totalCols; col2++) sh.setColumnWidth(col2, CE_OUT.DAY_WIDTH);
  sh.setColumnWidth(totalCols + 1, 24);                 // H열 - 표와 떼어 놓는 빈 열
  sh.setColumnWidth(CE_OUT.BACKUP_COL, CE_OUT.DAY_WIDTH);
  sh.setColumnWidth(CE_OUT.USHER_COL, CE_OUT.DAY_WIDTH);
  // 열 고정은 쓰지 않습니다. 제목 줄과 맨 아래 설명 줄이 A~G로 병합되어 있어서
  // 1열만 고정하면 병합된 칸이 갈라져 구글 시트가 막습니다. 표가 7열뿐이라
  // 가로로 밀 일도 없으므로, 대신 위쪽 두 줄을 고정합니다.
  sh.setFrozenRows(CE_OUT.DOW_ROW);
  return sh;
}
