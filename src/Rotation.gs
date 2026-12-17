/**
 * 새벽예배 담당자 로테이션 엔진 (순수 로직).
 *
 * 이 파일은 스프레드시트 API를 전혀 쓰지 않습니다. 입력(설정/명단/예외)만 받아
 * 배정 결과를 돌려주므로 Node 에서 그대로 테스트할 수 있습니다.
 */

/** 0=일 ... 6=토 */
var CE_DOW_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

/** 예외의 적용 범위 */
var CE_ROLE = {
  ALL: 'ALL',
  SERMON: 'SERMON',
  BACKUP: 'BACKUP',    // 기도 백업 (수·토를 한 주 같은 사람이)
  USHER: 'USHER'
};

/** 주마다 세우는 현관안내 인원 */
var CE_USHER_PER_WEEK = 2;

/* 기도 백업은 한 주에 몇 명을 세울지. 그 주 수요일·토요일을 같은 사람들이 맡습니다.
   (표에서는 위아래 두 칸에 한 사람씩) */
var CE_SPECIAL_PER_DAY = 2;

/* 한 칸에 여러 이름을 적을 때 쓰는 구분자 */
var CE_NAME_JOIN = ', ';

/* 달력에 적으면 그날 그 역할을 보통 순번에서 빼는 말들.
   휴일  -> 설교자는 [휴일(설교)] 명단에서 채우고, 기도 백업은 비웁니다
   빈칸  -> 아무도 세우지 않고 칸을 비웁니다 (손으로 적으시라는 뜻) */
var CE_HOLIDAY_NAMES = ['휴일', '휴무'];
var CE_BLANK_NAMES = ['빈칸', '없음', '직접입력'];

/* 달력에 '이름(역할)' 로 적을 때 알아듣는 역할 이름. 띄어쓰기는 무시합니다. */
var CE_ROLE_LABELS = {
  '전체': CE_ROLE.ALL,
  '모두': CE_ROLE.ALL,
  '': CE_ROLE.ALL,
  '설교': CE_ROLE.SERMON,
  '설교자': CE_ROLE.SERMON,
  '기도백업': CE_ROLE.BACKUP,
  '백업': CE_ROLE.BACKUP,
  '기도': CE_ROLE.BACKUP,
  // 예전 이름 (수·토를 따로 돌리던 때). 이제는 모두 [기도 백업] 하나입니다.
  '수요기도백업': CE_ROLE.BACKUP,
  '기도백업(수)': CE_ROLE.BACKUP,
  '기도백업수': CE_ROLE.BACKUP,
  '수요기도': CE_ROLE.BACKUP,
  '수요백업': CE_ROLE.BACKUP,
  '수요현관': CE_ROLE.BACKUP,
  '현관': CE_ROLE.BACKUP,
  '수요저녁현관': CE_ROLE.BACKUP,
  '토요기도백업': CE_ROLE.BACKUP,
  '기도백업(토)': CE_ROLE.BACKUP,
  '기도백업토': CE_ROLE.BACKUP,
  '토요기도': CE_ROLE.BACKUP,
  '토요백업': CE_ROLE.BACKUP,
  '토요찬양': CE_ROLE.BACKUP,
  '찬양': CE_ROLE.BACKUP,
  '현관안내': CE_ROLE.USHER,
  '안내': CE_ROLE.USHER
};

/* ------------------------------------------------------------------ */
/* 날짜 유틸 - 표준시 문제를 피하려고 전부 UTC 기준으로만 다룹니다.      */
/* ------------------------------------------------------------------ */

function ceParseIso(iso) {
  var parts = String(iso).trim().split('-');
  return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
}

function ceIso(d) {
  var y = d.getUTCFullYear();
  var m = d.getUTCMonth() + 1;
  var day = d.getUTCDate();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

function ceAddDays(d, n) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
}

function ceMakeDate(y, m, day) {
  return new Date(Date.UTC(y, m - 1, day));
}

/** 요일 이름('월')이나 숫자를 0~6 으로 정규화 */
function ceNormalizeDow(v) {
  if (typeof v === 'number') return v;
  var s = String(v).trim();
  var idx = CE_DOW_NAMES.indexOf(s.replace('요일', ''));
  if (idx >= 0) return idx;
  var n = Number(s);
  return isNaN(n) ? -1 : n;
}

function ceParseDowList(v) {
  if (v == null) return [];
  var raw = Array.isArray(v) ? v : String(v).split(/[,\s]+/);
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    if (String(raw[i]).trim() === '') continue;
    var d = ceNormalizeDow(raw[i]);
    if (d >= 0 && d <= 6 && out.indexOf(d) < 0) out.push(d);
  }
  return out;
}

function ceNormalizeRole(v) {
  var key = String(v == null ? '' : v).replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
  var r = CE_ROLE_LABELS[key];
  return r || CE_ROLE.ALL;
}

/* ------------------------------------------------------------------ */
/* 예외(휴가) 판정                                                     */
/* ------------------------------------------------------------------ */

function ceIsHolidayName(name) {
  return CE_HOLIDAY_NAMES.indexOf(String(name == null ? '' : name).trim()) >= 0;
}

function ceIsBlankName(name) {
  return CE_BLANK_NAMES.indexOf(String(name == null ? '' : name).trim()) >= 0;
}

/** 휴일이든 빈칸이든 '사람 이름이 아닌 말' */
function ceIsOffName(name) {
  return ceIsHolidayName(name) || ceIsBlankName(name);
}

/** 그 역할에 걸린 예외 중 keep(name) 인 것이 그날에 해당하는지 */
function ceHasMark(iso, role, exceptions, keep, roleOnly) {
  for (var i = 0; i < exceptions.length; i++) {
    var ex = exceptions[i];
    if (!keep(ex.name)) continue;
    if (roleOnly ? ex.role !== role : (ex.role !== CE_ROLE.ALL && ex.role !== role)) continue;
    var end = ex.end || ex.start;
    if (iso >= ex.start && iso <= end) return true;
  }
  return false;
}

/**
 * 그날 그 역할이 '휴일' 로 잡혀 있는지.
 * 휴일인 날은 아무도 배정하지 않고, 로테이션 순번도 그대로 둡니다.
 */
function ceIsHoliday(iso, role, exceptions) {
  return ceHasMark(iso, role, exceptions, ceIsHolidayName, false);
}

/**
 * 그날 그 역할이 '빈칸' 으로 잡혀 있는지.
 * 아무도 배정하지 않고 칸을 비웁니다. 로테이션 순번도 그대로 둡니다.
 */
function ceIsBlank(iso, role, exceptions) {
  return ceHasMark(iso, role, exceptions, ceIsBlankName, false);
}

/**
 * 그 역할을 콕 집어 '휴일(현관안내)' 로 적은 경우만 봅니다.
 * 현관안내는 수요일과 토요일을 함께 맡는 주 단위 담당이라, 수요일 하루가
 * 휴일이라고 그 주 안내를 통째로 비우면 토요일이 빈손이 됩니다.
 * (현관안내는 그 주 기도 백업 날 중 하루라도 이렇게 적혀 있으면 그 주를 비웁니다)
 */
function ceIsHolidayForRoleOnly(iso, role, exceptions) {
  return ceHasMark(iso, role, exceptions, ceIsOffName, true);
}

/**
 * exceptions: [{ name, start:'YYYY-MM-DD', end:'YYYY-MM-DD', role }]
 * end 가 비어 있으면 하루짜리로 봅니다.
 */
function ceIsAvailable(name, iso, role, exceptions) {
  if (!name) return false;
  var target = String(name).trim();
  for (var i = 0; i < exceptions.length; i++) {
    var ex = exceptions[i];
    if (String(ex.name).trim() !== target) continue;
    if (ex.role !== CE_ROLE.ALL && ex.role !== role) continue;
    var start = ex.start;
    var end = ex.end || ex.start;
    if (iso >= start && iso <= end) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* 로테이션                                                            */
/* ------------------------------------------------------------------ */

/** 여러 날 모두 설 수 있는지 (기도 백업처럼 한 주 여러 날을 같은 사람이 맡을 때) */
function ceIsAvailableAll(name, isos, role, exceptions) {
  for (var i = 0; i < isos.length; i++) {
    if (!ceIsAvailable(name, isos[i], role, exceptions)) return false;
  }
  return true;
}

/**
 * ptr 위치부터 돌면서 그날 가능한 첫 사람을 뽑습니다.
 * 휴가인 사람은 건너뛰고, 건너뛴 사람의 차례는 소진되지 않습니다
 * (다음 바퀴에 다시 돌아옵니다).
 * iso 에 날짜 배열을 주면 그 날들 모두 설 수 있는 사람만 고릅니다.
 */
function cePickNext(list, ptr, iso, role, exceptions, blocked) {
  if (!list || list.length === 0) return { name: '', ptr: ptr, skipped: [] };
  var isos = Object.prototype.toString.call(iso) === '[object Array]' ? iso : [iso];
  var skipped = [];
  for (var k = 0; k < list.length; k++) {
    var idx = (ptr + k) % list.length;
    var name = list[idx];
    var free = !blocked || blocked.indexOf(name) < 0;
    if (free && ceIsAvailableAll(name, isos, role, exceptions)) {
      return { name: name, ptr: (idx + 1) % list.length, skipped: skipped };
    }
    skipped.push(name);
  }
  // 전원 예외 - 빈칸으로 두고 포인터는 그대로 둡니다.
  return { name: '', ptr: ptr, skipped: skipped };
}

/**
 * 그 날짜가 든 주의 시작(월요일) 을 돌려줍니다.
 * 표가 월~토 한 묶음이라 '같은 주' 를 이 기준으로 봅니다.
 */
function ceWeekStart(iso) {
  var d = ceParseIso(iso);
  var dow = d.getUTCDay();
  return ceIso(ceAddDays(d, -(dow === 0 ? 6 : dow - 1)));
}

/** 두 날짜 사이 날수 */
function ceDayGap(isoA, isoB) {
  return Math.round((ceParseIso(isoB).getTime() - ceParseIso(isoA).getTime()) / 86400000);
}

/* ------------------------------------------------------------------ */
/* 전체 배정                                                           */
/* 한 사람이 그 달 같은 요일에 설교할 수 있는 횟수.
   월요일은 한 번, 나머지 평일은 두 번까지. */
var CE_SAME_DOW_LIMITS = { 1: 1 };
var CE_SAME_DOW_DEFAULT = 2;
function ceSameDowMax(dow) {
  return CE_SAME_DOW_LIMITS[dow] || CE_SAME_DOW_DEFAULT;
}

/* 같은 요일 몇 번째인지 사람이 읽는 말로: 1 -> '첫', 2 -> '두' ... */
var CE_ORDINAL = ['', '첫', '두', '세', '네', '다섯', '여섯'];
function ceSameDowOver(dow) {
  var n = ceSameDowMax(dow) + 1;
  return (CE_ORDINAL[n] || String(n)) + ' 번째';
}

/* 안내에 쓰는 한 줄: '월요일 1번, 다른 요일 2번' */
function ceSameDowLimitText() {
  return '월요일 ' + ceSameDowMax(1) + '번, 다른 요일 ' + CE_SAME_DOW_DEFAULT + '번';
}

/* 메모를 붙일 자리와 문구 */
var CE_SAME_DOW_FIELDS = {
  preacher: { note: 'dowNoteSermon', warn: 'dowWarnSermon', skip: 'dowSkipSermon', label: '설교', is: '가' }
};

/**
 * 같은 사람이 그 달 같은 요일에 ceSameDowMax(요일) 번을 넘겨 설교하게 되면
 * (월요일은 두 번째부터, 다른 요일은 세 번째부터) 다른 요일 설교자와 순서를 바꿉니다.
 *
 * 1) 먼저 바로 다음 평일과 바꿉니다. 그 때문에 옮겨 간 사람이 다음 날 요일에서
 *    겹치게 되면, 다음 날을 볼 때 같은 규칙으로 또 그다음 날과 바꿉니다.
 *    (데려오는 사람이 이 자리에서 겹치거나 휴가라 바꿀 수 없을 때만 1을 건너뜁니다.)
 * 2) 1이 안 되면 양쪽 다 겹치지 않는 가장 가까운 뒷날,
 * 3) 그래도 없으면 앞쪽을 거슬러 찾습니다.
 *
 * 평일(월~금)끼리만 봅니다. 토요일은 명단이 따로 돌고 그 묶음 안에는
 * 토요일밖에 없어서, 순서를 어떻게 바꿔도 요일이 달라지지 않습니다.
 * 휴일 명단으로 채운 날도 건드리지 않습니다.
 */
function ceEnforceSameDowLimit(days, field, role, exceptions) {
  var spec = CE_SAME_DOW_FIELDS[field];
  /* tally: 지금 배정 기준으로 '달-요일-사람' 이 몇 번인지. 맞바꿀 때마다 고칩니다.
     used:  앞에서부터 세며 이미 남겨 둔 횟수. 넘치는 자리를 가려냅니다. */
  var tally = {};
  var used = {};
  function at(box, iso, dow, name) {
    var m = iso.slice(0, 7);
    return (box[m] && box[m][dow] && box[m][dow][name]) || 0;
  }
  function bump(box, iso, dow, name, by) {
    var m = iso.slice(0, 7);
    if (!box[m]) box[m] = {};
    if (!box[m][dow]) box[m][dow] = {};
    box[m][dow][name] = (box[m][dow][name] || 0) + by;
  }
  function counts(d) {
    return d[field] && d.swapGroup === 'week';
  }

  var i;
  for (i = 0; i < days.length; i++) {
    if (counts(days[i])) bump(tally, days[i].iso, days[i].dow, days[i][field], 1);
  }

  for (i = 0; i < days.length; i++) {
    var a = days[i];
    if (!counts(a)) continue;

    // 이미 지난 날(다시 만들 때 표 그대로 두는 날)은 세기만 하고 옮기지 않습니다.
    if (a.locked) {
      bump(used, a.iso, a.dow, a[field], 1);
      continue;
    }

    if (at(used, a.iso, a.dow, a[field]) < ceSameDowMax(a.dow)) {
      bump(used, a.iso, a.dow, a[field], 1);
      continue;
    }

    var nx = ceNextDayCheck(days, i, tally, field, role, exceptions);
    var b = nx.day ||
            ceFindSameDowSwap(days, i, 1, tally, field, role, exceptions) ||
            ceFindSameDowSwap(days, i, -1, tally, field, role, exceptions);
    if (b) {
      // 이미 지나온 날과 바꾸면, 그날 남겨 둔 횟수도 새 사람 것으로 고칩니다.
      if (b.iso < a.iso) {
        bump(used, b.iso, b.dow, b[field], -1);
        bump(used, b.iso, b.dow, a[field], 1);
      }
      bump(tally, a.iso, a.dow, a[field], -1);
      bump(tally, b.iso, b.dow, b[field], -1);
      var tmp = a[field];
      a[field] = b[field];
      b[field] = tmp;
      bump(tally, a.iso, a.dow, a[field], 1);
      bump(tally, b.iso, b.dow, b[field], 1);

      var day = CE_DOW_NAMES[a.dow] + '요일';
      var over = ceSameDowOver(a.dow);
      a[spec.note] = ceJoinNote(a[spec.note],
        tmp + ' 님 ' + day + ' ' + spec.label + spec.is + ' ' + over + '라 ' + b.iso + ' ' + a[field] + ' 님과 순서 바꿈' +
        (nx.day ? '' : ' (' + nx.why + ')'));
      // 다음 날이 아닌 날과 바꾼 이유. 배정 직후 안내에도 함께 보여 줍니다.
      if (!nx.day) a[spec.skip] = ceMonthDay(b.iso) + ' 과 바꿈 — ' + nx.why;
      b[spec.note] = ceJoinNote(b[spec.note],
        a.iso + ' 과 순서 바꿈 (' + day + ' ' + spec.label + ' ' + over + ')');
    } else {
      a[spec.warn] = CE_DOW_NAMES[a.dow] + '요일 ' + spec.label + spec.is +
        ' 그 달에 ' + (ceSameDowMax(a.dow) + 1) + '번 이상입니다 (바꿀 상대를 찾지 못했습니다' +
        (nx.why ? ' — ' + nx.why : '') + ')';
    }
    bump(used, a.iso, a.dow, a[field], 1);
  }
  return days;
}

/** 한 칸에 메모가 둘 붙으면 이어 붙입니다 (앞 메모를 지우지 않게). */
function ceJoinNote(old, add) {
  return old ? old + ' / ' + add : add;
}

/** '2026-12-07' -> '12/7' */
function ceMonthDay(iso) {
  return Number(iso.slice(5, 7)) + '/' + Number(iso.slice(8, 10));
}

/**
 * 바로 다음 평일(같은 달, 다른 요일)과 바꿀 수 있는지 봅니다.
 * 데려오는 사람이 이 요일 한도를 넘지 않고, 두 사람 모두 휴가가 아니면 됩니다.
 * 옮겨 가는 사람이 다음 날 요일에서 넘치는지는 여기서 따지지 않습니다 —
 * 다음 날 차례가 되면 같은 규칙으로 또 다음 날과 바꿔 풉니다.
 *
 * 반환: { day: 바꿀 날 또는 null, why: 못 바꾸는 이유(사람이 읽는 말) }
 */
function ceNextDayCheck(days, from, tally, field, role, exceptions) {
  var a = days[from];
  var month = a.iso.slice(0, 7);
  var dayName = CE_DOW_NAMES[a.dow] + '요일';
  function count(iso, dow, name) {
    var m = iso.slice(0, 7);
    return (tally[m] && tally[m][dow] && tally[m][dow][name]) || 0;
  }
  /* name 이 이 달 a 요일에 이미 선 날들 */
  function servedOn(name) {
    var out = [];
    for (var k = 0; k < days.length; k++) {
      var d = days[k];
      if (k === from || d.iso.slice(0, 7) !== month || d.swapGroup !== 'week') continue;
      if (d.dow === a.dow && d[field] === name) out.push(ceMonthDay(d.iso));
    }
    return out;
  }
  for (var j = from + 1; j < days.length; j++) {
    var b = days[j];
    if (b.iso.slice(0, 7) !== month) break;
    if (b.swapGroup !== 'week' || !b[field]) continue;   // 토요일·휴일은 건너 다음 평일
    var tag = '다음 날(' + ceMonthDay(b.iso) + ') ';
    if (b.dow === a.dow) return { day: null, why: tag + '도 ' + dayName + '이라' };
    if (b[field] === a[field]) return { day: null, why: tag + '도 같은 ' + a[field] + ' 이라' };
    if (count(a.iso, a.dow, b[field]) + 1 > ceSameDowMax(a.dow)) {
      return { day: null, why: tag + b[field] + ' 님은 이미 ' + servedOn(b[field]).join(', ') + ' ' +
        dayName + '에 서서 ' + dayName + '로 옮기면 ' + ceSameDowOver(a.dow) + '가 됨' };
    }
    if (!ceIsAvailable(b[field], a.iso, role, exceptions)) {
      return { day: null, why: tag + b[field] + ' 님이 ' + ceMonthDay(a.iso) + ' 에 빠지는 날이라' };
    }
    if (!ceIsAvailable(a[field], b.iso, role, exceptions)) {
      return { day: null, why: a[field] + ' 님이 다음 날(' + ceMonthDay(b.iso) + ') 에 빠지는 날이라' };
    }
    return { day: b, why: '' };
  }
  return { day: null, why: '그 달 마지막 평일이라 다음 날이 없어' };
}

/** 다음 날과 바꿀 수 있으면 그 날, 아니면 null */
function ceNextDaySwap(days, from, tally, field, role, exceptions) {
  return ceNextDayCheck(days, from, tally, field, role, exceptions).day;
}

/**
 * 같은 요일이 넘치는 자리를 풀어 줄 상대를 한 방향으로 찾습니다.
 *   step  1 = 다음 날부터 뒤로,  -1 = 지난 날부터 앞으로
 * 같은 달 안에서, 요일이 다른 평일 중에서 찾습니다.
 * 맞바꾼 뒤 어느 쪽도 그 요일 한도(ceSameDowMax)를 넘지 않아야 하고,
 * 휴가와 부딪히면 넘어갑니다.
 */
function ceFindSameDowSwap(days, from, step, tally, field, role, exceptions) {
  var a = days[from];
  var month = a.iso.slice(0, 7);
  function count(iso, dow, name) {
    var m = iso.slice(0, 7);
    return (tally[m] && tally[m][dow] && tally[m][dow][name]) || 0;
  }
  for (var j = from + step; j >= 0 && j < days.length; j += step) {
    var b = days[j];
    if (b.iso.slice(0, 7) !== month) break;        // 달을 넘기면서까지 찾지는 않습니다
    if (b.swapGroup !== 'week' || !b[field]) continue;
    if (b.locked) continue;                        // 이미 지난 날은 바꾸지 않습니다
    if (b.dow === a.dow) continue;                 // 같은 요일끼리 바꾸면 뜻이 없습니다
    if (count(a.iso, a.dow, b[field]) + 1 > ceSameDowMax(a.dow)) continue;
    if (count(b.iso, b.dow, a[field]) + 1 > ceSameDowMax(b.dow)) continue;
    if (!ceIsAvailable(b[field], a.iso, role, exceptions)) continue;
    if (!ceIsAvailable(a[field], b.iso, role, exceptions)) continue;
    return b;
  }
  return null;
}

/* ------------------------------------------------------------------ */

/**
 * 지난달에 실제로 선 사람들을 보고, 지금 명단에서 어디부터 이을지 정합니다.
 * 자리 번호가 아니라 '이름' 으로 기억합니다.
 *
 *   served : 지난달 그 명단으로 선 사람들 (날짜 순)
 *   반환    : 이번 달 첫 차례의 자리 (이을 근거가 없으면 -1)
 *
 * - 지금 명단에 없는 사람(빠진 사람)은 건너뛰고 봅니다. 그래서 마지막에 선
 *   사람이 빠졌으면, 그 앞사람 다음 — 곧 원래 다음 차례였던 사람부터 잇습니다.
 * - 마지막에 선 사람의 '다음 사람' 부터 잇습니다.
 * - 같은 이름이 명단에 여럿이면, 그 앞에 선 사람들까지 거슬러 맞춰 보아
 *   실제로 선 자리를 고릅니다.
 */
function ceStartAfterServed(list, served) {
  if (!list || !list.length || !served || !served.length) return -1;
  var seq = [];
  for (var i = 0; i < served.length; i++) {
    if (list.indexOf(served[i]) >= 0) seq.push(served[i]);
  }
  if (!seq.length) return -1;

  var n = list.length;
  var last = seq[seq.length - 1];
  var best = -1;
  var bestScore = -Infinity;
  for (var p = 0; p < n; p++) {
    if (list[p] !== last) continue;
    var score = ceAlignBackward(list, p, seq);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return (best + 1) % n;
}

/**
 * 명단 p 자리에서 거꾸로 걸어가며, 지난달에 선 순서(seq)와 얼마나 맞는지 셉니다.
 * 휴가로 한두 사람 건너뛴 경우를 생각해 명단을 세 칸까지 거슬러 찾아봅니다.
 * 맞을수록 높고, 건너뛴 칸이 많을수록 조금씩 깎습니다. 그래야 (하프) 가 있어
 * 같은 이름이 두 바퀴에 다 나오는 명단에서도 실제로 돈 바퀴를 고릅니다.
 */
function ceAlignBackward(list, p, seq) {
  var n = list.length;
  var cursor = p;
  var score = 0;
  for (var k = seq.length - 2; k >= 0; k--) {
    for (var g = 1; g <= 3; g++) {
      var x = ((cursor - g) % n + n) % n;
      if (list[x] === seq[k]) { score += 10 - (g - 1); cursor = x; break; }
    }
  }
  return score;
}

/* ------------------------------------------------------------------ */
/* (하프) - 두 바퀴에 한 번만 서는 사람                                  */
/* ------------------------------------------------------------------ */

var CE_HALF_MARK = /\s*[(（]\s*(하프|half)\s*[)）]\s*$/i;

/** '홍길동(하프)' -> { name: '홍길동', half: true } */
function ceParseRosterName(raw) {
  var s = String(raw == null ? '' : raw).trim();
  if (CE_HALF_MARK.test(s)) return { name: s.replace(CE_HALF_MARK, '').trim(), half: true };
  return { name: s, half: false };
}

/**
 * 로테이션 탭에 적힌 명단을 실제로 도는 순서로 풉니다.
 *
 * 이름 옆에 (하프) 라고 적은 사람은 두 바퀴에 한 번만 섭니다.
 * 그래서 (하프) 가 있으면 두 바퀴를 이어 붙인 명단으로 돌립니다.
 * (하프) 인 사람은 모두 첫째 바퀴에 서고 둘째 바퀴에 쉽니다.
 *   [가, 나(하프), 다]               ->  [가, 나, 다,  가, 다]
 *   [가, 나(하프), 다, 라(하프)]     ->  [가, 나, 다, 라,  가, 다]
 * (하프) 가 없으면 적은 그대로입니다.
 */
function ceExpandHalf(rawList) {
  var items = [];
  var halfCount = 0;
  for (var i = 0; i < (rawList || []).length; i++) {
    var it = ceParseRosterName(rawList[i]);
    if (!it.name) continue;
    if (it.half) { it.lap = 0; halfCount++; }
    items.push(it);
  }
  var out = [];
  var j;
  if (!halfCount) {
    for (j = 0; j < items.length; j++) out.push(items[j].name);
    return out;
  }
  for (var lap = 0; lap < 2; lap++) {
    for (j = 0; j < items.length; j++) {
      if (items[j].half && items[j].lap !== lap) continue;
      out.push(items[j].name);
    }
  }
  return out;
}

/**
 * 기도 백업 요일 (월=1 ... 토=6, 작은 순). 설정에 없으면 수·토.
 * 예전 설정(수·토를 따로 적던 doorDows·praiseDows)도 합쳐서 받습니다.
 */
function ceBackupDows(cfg) {
  var src = (cfg && cfg.backupDows && cfg.backupDows.length) ? cfg.backupDows
    : [].concat((cfg && cfg.doorDows) || [], (cfg && cfg.praiseDows) || []);
  var out = [];
  for (var i = 0; i < src.length; i++) {
    if (src[i] >= 1 && src[i] <= 6 && out.indexOf(src[i]) < 0) out.push(src[i]);
  }
  if (!out.length) out = [3, 6];
  out.sort(function (a, b) { return a - b; });
  return out;
}

/**
 * 리셋한 달 1일이 주 중간이라, 그 주 기도 백업 날이 지난달과 리셋한 달에 나뉘면 그 주 월요일을 돌려줍니다.
 * 아니면 ''.  예) 10/1(목) 리셋: 수 9/30 은 9월 몫 그대로, 토 10/3 부터는 리셋한 달이 맨 위부터 세웁니다.
 * 이 주는 기도 백업·현관안내를 1일 앞뒤로 따로 뽑습니다.
 */
function ceRestartSplitWeek(cfg) {
  if (!cfg || !cfg.restartYm) return '';
  var first = cfg.restartYm + '-01';
  var wk = ceWeekStart(first);
  var dows = ceBackupDows(cfg);
  var before = false;
  var after = false;
  for (var i = 0; i < dows.length; i++) {
    var iso = ceIso(ceAddDays(ceParseIso(wk), dows[i] - 1));
    if (iso < first) before = true;
    else after = true;
  }
  return before && after ? wk : '';
}

/**
 * 기준일(anchor)부터 endIso 까지 하루도 빠짐없이 걸어가며 배정합니다.
 * 저장된 포인터를 쓰지 않으므로 몇 번을 다시 돌려도 결과가 같습니다.
 *
 * cfg        : { anchor, dawnDows, satDows, backupDows }
 * rotations  : { sermon: [], satSermon: [], backup: [], holidaySermon: [], usher: [] }
 * exceptions : [{ name, start, end, role }]
 *
 * 반환: { byIso: { 'YYYY-MM-DD': {...} }, dawnDays: [...], backupDays: [...], usherWeeks: [...],
 *         monthStart: { 'YYYY-MM': 그 달 시작 자리 }, ptrAt: opts.snapAt 날의 자리 (없으면 null) }
 */
function ceBuildSchedule(cfg, rotations, exceptions, endIso, monthPtr, opts) {
  var anchor = ceParseIso(cfg.anchor);
  var ex = exceptions || [];
  var rot = rotations || {};

  /* 이미 있는 달을 다시 만들 때 쓰는 것들 (보통은 비어 있습니다).
     fixed  : { from, cut, preacher: {iso: 이름}, notes: {iso: 메모}, backup: {주 시작: [이름]},
               usher: {주 시작: [이름]} } — from~cut 날짜는 지금 표에 적힌 이름 그대로 둡니다.
              그날들은 순번을 쓰지 않고, 같은 요일 정리에서도 건드리지 않습니다.
     resume : { iso, ptr: {명단: 자리} } — iso 날부터 이 자리에서 잇습니다.
     snapAt : 이 날에 이르렀을 때의 자리를 ptrAt 으로 적어 돌려줍니다. */
  opts = opts || {};
  var fx = opts.fixed || null;
  var rs = opts.resume || null;
  var rsDone = false;
  var rsUsherDone = false;
  var snapAt = opts.snapAt || '';
  var ptrAt = null;
  function isFixedDay(iso) {
    return !!(fx && iso >= fx.from && iso <= fx.cut);
  }
  function fixedHas(box, key) {
    return !!(fx && fx[box] && Object.prototype.hasOwnProperty.call(fx[box], key));
  }
  var lockedWeek = {};

  var dawnDows = cfg.dawnDows && cfg.dawnDows.length ? cfg.dawnDows : [1, 2, 3, 4, 5, 6];
  var satDows = cfg.satDows && cfg.satDows.length ? cfg.satDows : [6];
  var backupDows = ceBackupDows(cfg);
  var usherDow = backupDows[0];          // 현관안내는 그 주 첫 기도 백업 요일(보통 수요일)에 잡습니다

  var dawnDays = [];
  var backupDays = [];
  var usherWeeks = [];
  var backupWeek = {};                   // 주 시작(월) -> 그 주 기도 백업 두 사람
  // 리셋한 달 1일이 주 중간이면 그 주는 1일부터 따로 뽑습니다 (ceRestartSplitWeek).
  var splitWeek = ceRestartSplitWeek(cfg);
  var splitFrom = splitWeek ? cfg.restartYm + '-01' : '';

  // 명단마다 자기 순번을 따로 갖습니다.
  var ptr = {
    sermon: 0, satSermon: 0, backup: 0, holidaySermon: 0, usher: 0
  };

  function has(key) {
    return rot[key] && rot[key].length > 0;
  }

  /* 달이 바뀔 때마다 그 순간의 자리를 적어 둡니다.
     이미 적어 둔 달을 만나면 그 자리로 되돌려, 지난달 표가 지금 명단 때문에
     흔들리지 않게 합니다. */
  var lastUsed = {};
  var monthStart = {};
  var seenMonth = '';
  var monthFrom = 0;            // 지금 달이 dawnDays 어디서 시작했는지

  /* 같은 요일 정리는 한 달 안에서만 합니다. 그래야 각 달 표가
     그 달 시작 순번만으로 정해지고, 다음 달 계산이 지난달 표를 흔들지 않습니다.
     맞바꿈은 '자리 바꿈' 이라 순번은 그대로 이어집니다. */
  function finishMonth() {
    var days = dawnDays.slice(monthFrom);
    if (!days.length) return;
    // 기도 백업은 그날 설교자와 겹쳐도 그대로 둡니다. 명단 순서가 우선입니다.
    ceEnforceSameDowLimit(days, 'preacher', CE_ROLE.SERMON, ex);
    monthFrom = dawnDays.length;
  }

  function crossMonth(iso) {
    var ym = iso.slice(0, 7);
    if (ym === seenMonth) return;
    if (seenMonth) finishMonth();
    seenMonth = ym;
    var saved = monthPtr && monthPtr[ym];
    var k;
    if (saved) {
      for (k in ptr) {
        if (Object.prototype.hasOwnProperty.call(ptr, k) && saved[k] !== undefined) {
          ptr[k] = saved[k];
        }
      }
    }
    var snap = {};
    for (k in ptr) {
      if (!Object.prototype.hasOwnProperty.call(ptr, k)) continue;
      snap[k] = { idx: ptr[k], last: lastUsed[k] || '' };
    }
    monthStart[ym] = snap;
  }

  /** 그날 이 역할에 쓸 명단 이름을 고릅니다. 토요 명단이 비어 있으면 평일 명단을 그대로 씁니다. */
  function groupFor(dow, weekdayKey, satKey) {
    return (satDows.indexOf(dow) >= 0 && has(satKey)) ? satKey : weekdayKey;
  }

  function take(key, iso, role) {
    var picked = cePickNext(rot[key] || [], ptr[key], iso, role, ex);
    ptr[key] = picked.ptr;
    if (picked.name) lastUsed[key] = picked.name;
    return picked.name;
  }

  /**
   * 기도 백업은 주 단위입니다. 그 주 첫 기도 백업 날에 두 사람을 뽑아
   * 그 주 수요일·토요일을 함께 맡깁니다. 그 주 기도 백업 날 모두 설 수 있는
   * 사람만 고릅니다 (하루라도 빠지면 그 주는 다음 사람이 맡고, 건너뛴 사람은
   * 명단이 한 바퀴 돌아 다시 차례가 올 때 섭니다).
   * 휴일·빈칸인 날은 따지지 않습니다. 그 주가 통째로 휴일·빈칸이면 순번을 쓰지 않습니다.
   */
  function pickBackupWeek(firstIso) {
    var wk = ceWeekStart(firstIso);
    var days = [];
    for (var b = 0; b < backupDows.length; b++) {
      var bIso = ceIso(ceAddDays(ceParseIso(wk), backupDows[b] - 1));
      if (bIso < firstIso) continue;               // 기준일 앞
      // 리셋으로 나뉜 주: 1일 앞 두 사람은 1일부터의 날을 맡지 않으므로 그날은 따지지 않습니다.
      if (splitWeek && wk === splitWeek && firstIso < splitFrom && bIso >= splitFrom) continue;
      if (ceIsBlank(bIso, CE_ROLE.BACKUP, ex) || ceIsHoliday(bIso, CE_ROLE.BACKUP, ex)) continue;
      days.push(bIso);
    }
    if (!days.length) return [];
    return takeMany('backup', days, CE_ROLE.BACKUP, CE_SPECIAL_PER_DAY);
  }

  function takeMany(key, iso, role, count, busy) {
    var out = [];
    var blocked = (busy || []).slice();
    for (var t = 0; t < count; t++) {
      var picked = cePickNext(rot[key] || [], ptr[key], iso, role, ex, blocked);
      if (!picked.name) break;
      ptr[key] = picked.ptr;
      if (picked.name) lastUsed[key] = picked.name;
      out.push(picked.name);
      blocked.push(picked.name);
    }
    return out;
  }

  for (var d = anchor; ceIso(d) <= endIso; d = ceAddDays(d, 1)) {
    var iso = ceIso(d);
    var dow = d.getUTCDay();
    crossMonth(iso);

    if (snapAt && !ptrAt && iso >= snapAt) {
      ptrAt = {};
      for (var sk in ptr) {
        if (Object.prototype.hasOwnProperty.call(ptr, sk) && sk !== 'usher') ptrAt[sk] = ptr[sk];
      }
    }
    if (rs && !rsDone && iso >= rs.iso) {
      for (var rk in rs.ptr) {
        if (Object.prototype.hasOwnProperty.call(rs.ptr, rk) && rk !== 'usher' &&
            Object.prototype.hasOwnProperty.call(ptr, rk) && rs.ptr[rk] !== undefined) {
          ptr[rk] = rs.ptr[rk];
        }
      }
      rsDone = true;
    }
    var locked = isFixedDay(iso);

    if (dawnDows.indexOf(dow) >= 0) {
      var sermonKey = groupFor(dow, 'sermon', 'satSermon');

      var holSermon = ceIsHoliday(iso, CE_ROLE.SERMON, ex);
      var blankSermon = ceIsBlank(iso, CE_ROLE.SERMON, ex);
      var offSermon = holSermon || blankSermon;

      // 휴일로 잡은 날은 휴일 명단으로 돕니다. 그 명단이 비어 있으면 빈칸으로 둡니다.
      // '빈칸' 으로 잡은 날은 휴일 명단도 쓰지 않고 그냥 비웁니다.
      if (holSermon) sermonKey = 'holidaySermon';

      var preacher;
      if (locked) {
        // 이미 지난 날: 지금 표에 적힌 그대로. 순번은 쓰지 않습니다.
        preacher = String(fx.preacher && fx.preacher[iso] != null ? fx.preacher[iso] : '').trim();
      } else {
        preacher = (blankSermon || (holSermon && !has('holidaySermon')))
          ? '' : take(sermonKey, iso, CE_ROLE.SERMON);
      }

      dawnDays.push({
        iso: iso,
        dow: dow,
        preacher: preacher,
        offSermon: offSermon,
        blankSermon: blankSermon,
        locked: locked,
        dowNoteSermon: locked && fx.notes && fx.notes[iso] ? fx.notes[iso] : '',
        // 명단 자체가 비어 있으면 빈칸이 당연하므로 알리지 않습니다.
        // '빈칸' 으로 잡은 날도 비어 있는 것이 맞으므로 알리지 않습니다.
        // 명단은 있는데 전원 예외라 못 채운 경우만 표시합니다. (이미 지난 날은 알리지 않습니다)
        gapSermon: !locked && !blankSermon && !preacher && has(sermonKey),
        smGroup: sermonKey,
        // 같은 요일 정리는 평일끼리만 봅니다. 휴일·토요일은 명단이 따로 돕니다.
        swapGroup: offSermon ? 'holiday'
          : (satDows.indexOf(dow) >= 0 ? 'sat' : 'week')
      });
    }

    if (backupDows.indexOf(dow) >= 0) {
      var bWeek = ceWeekStart(iso);
      // 리셋한 달 1일이 주 중간이면, 1일부터의 날은 그 주라도 따로 두 사람을 새로 뽑습니다.
      var splitPart = !!(splitWeek && bWeek === splitWeek && iso >= splitFrom);
      var bKey = splitPart ? bWeek + '@' : bWeek;
      var newPart = !backupWeek[bKey];
      if (newPart) {
        // 그 주 첫 기도 백업 날이 이미 지났으면 그 주 두 사람은 지금 표 그대로 둡니다.
        if (locked && fixedHas('backup', bWeek)) {
          backupWeek[bKey] = (fx.backup[bWeek] || []).slice();
          lockedWeek[bKey] = true;
        } else {
          backupWeek[bKey] = pickBackupWeek(iso);
        }
      }
      var blankBackup = ceIsBlank(iso, CE_ROLE.BACKUP, ex);
      var offBackup = blankBackup || ceIsHoliday(iso, CE_ROLE.BACKUP, ex);
      var backupNames = offBackup ? [] : backupWeek[bKey].slice();
      backupDays.push({
        iso: iso, dow: dow,
        backups: backupNames, backup: backupNames.join(CE_NAME_JOIN),
        offBackup: offBackup, blankBackup: blankBackup,
        split: splitPart,
        locked: !!lockedWeek[bKey],
        gapBackup: !lockedWeek[bKey] && !offBackup && has('backup') && backupNames.length < CE_SPECIAL_PER_DAY
      });
      if (splitPart && newPart) {
        // 그 주 현관안내도 1일부터의 날을 맡을 두 사람을 리셋한 달 순번으로 따로 세웁니다.
        // (휴일(현관안내) 인지는 아래에서 그 주 날들을 보고 정합니다)
        usherWeeks.push({ iso: iso, dow: dow, ushers: [], split: true, offUsher: false, gapUsher: false });
      }
    }

    if (dow === usherDow) {
      // 현관안내는 그 주에 한 번, 두 명씩 세웁니다.
      // 그 주 기도 백업과 겹치면 안 되므로, 자리만 잡아 두고
      // 그 주 배정이 다 끝난 뒤에 아래에서 한꺼번에 뽑습니다.
      usherWeeks.push({ iso: iso, dow: dow, ushers: [], offUsher: false, gapUsher: false });
    }
  }

  finishMonth();

  /* 현관안내는 수요일과 토요일 현관을 함께 맡으므로, 그 주 기도 백업으로
     이미 선 사람은 세울 수 없습니다. 토요일이 수요일보다 뒤에 오기 때문에
     그 주 배정이 다 끝난 지금 뽑습니다. 현관안내 순번은 주 단위로만 돌아가므로
     나중에 뽑아도 결과는 늘 같습니다. */
  var busyOnDay = {};                    // 날짜 -> 그날 기도 백업
  var bi;
  for (bi = 0; bi < backupDays.length; bi++) busyOnDay[backupDays[bi].iso] = backupDays[bi].backups;

  /* 그 주 기도 백업이거나 빠지는 날이라 차례에서 건너뛴 현관안내는, 다음 주에 먼저 섭니다.
     (건너뛴 채로 차례만 넘어가면, 기도 백업이 2주마다 같은 짝으로 돌 때 늘 그 주에 차례가 와서
      한 사람이 계속 빠질 수 있습니다.) */
  var usherOwed = [];
  function takeUshers(days, busy) {
    var out = [];
    var blocked = (busy || []).slice();
    var list = rot.usher || [];
    var keep = [];
    for (var o = 0; o < usherOwed.length; o++) {
      var who = usherOwed[o];
      if (list.indexOf(who) < 0) continue;                 // 명단에서 빠진 사람
      if (out.length < CE_USHER_PER_WEEK && blocked.indexOf(who) < 0 &&
          ceIsAvailableAll(who, days, CE_ROLE.USHER, ex)) {
        out.push(who);
        blocked.push(who);
        lastUsed.usher = who;
      } else {
        keep.push(who);
      }
    }
    while (out.length < CE_USHER_PER_WEEK) {
      var picked = cePickNext(list, ptr.usher, days, CE_ROLE.USHER, ex, blocked);
      if (!picked.name) break;
      for (var sk = 0; sk < picked.skipped.length; sk++) {
        if (keep.indexOf(picked.skipped[sk]) < 0) keep.push(picked.skipped[sk]);
      }
      ptr.usher = picked.ptr;
      lastUsed.usher = picked.name;
      out.push(picked.name);
      blocked.push(picked.name);
    }
    usherOwed = keep;
    return out;
  }

  var usherMonth = '';
  for (bi = 0; bi < usherWeeks.length; bi++) {
    var uw = usherWeeks[bi];
    var uym = uw.iso.slice(0, 7);
    if (uym !== usherMonth) {
      usherMonth = uym;
      if (monthPtr && monthPtr[uym] && monthPtr[uym].usher !== undefined) {
        ptr.usher = monthPtr[uym].usher;
        // 지난달 표에서 정한 자리로 이을 때는 '다음 주에 먼저' 목록도 함께 받습니다 (없으면 비움).
        usherOwed = monthPtr[uym].usherOwed ? monthPtr[uym].usherOwed.slice() : [];
      }
      if (cfg.restartYm && uym === cfg.restartYm) usherOwed = [];     // 리셋한 달은 맨 위부터
      // 현관안내는 날짜를 다 돈 뒤에 뽑으므로, 그 달 시작 순번도 여기서 적어 둡니다.
      if (!monthStart[uym]) monthStart[uym] = {};
      monthStart[uym].usher = { idx: ptr.usher, last: lastUsed.usher || '', owed: usherOwed.slice() };
    }
    if (snapAt && uw.iso >= snapAt) {
      if (!ptrAt) ptrAt = {};
      if (ptrAt.usher === undefined) {
        ptrAt.usher = ptr.usher;
        ptrAt.usherOwed = usherOwed.slice();
      }
    }
    if (rs && !rsUsherDone && uw.iso >= rs.iso) {
      if (rs.ptr && rs.ptr.usher !== undefined) {
        ptr.usher = rs.ptr.usher;
        // 계산대로 이어 가는 경우에만 '다음 주에 먼저' 목록도 그대로 받습니다.
        usherOwed = rs.ptr.usherOwed ? rs.ptr.usherOwed.slice() : [];
      }
      rsUsherDone = true;
    }
    // 현관안내는 그 주 수요일·토요일(기도 백업 요일)을 함께 맡으므로,
    // 그중 하루라도 빠지는 사람은 그 주를 건너뛰고 다음 주에 먼저 섭니다 (takeUshers).
    // 리셋으로 나뉜 주는 1일 앞 날과 1일부터의 날을 따로 맡습니다.
    var uwWeek = ceWeekStart(uw.iso);
    var uwStart = ceParseIso(uwWeek);
    var uwDays = [];
    for (var ud = 0; ud < backupDows.length; ud++) {
      var udIso = ceIso(ceAddDays(uwStart, backupDows[ud] - 1));
      if (udIso < uw.iso) continue;
      if (splitWeek && uwWeek === splitWeek && !uw.split && udIso >= splitFrom) continue;
      uwDays.push(udIso);
    }
    // '휴일(현관안내)' · '빈칸(현관안내)' 는 그 주 수요일이든 토요일이든 한 날에만 적어도 그 주를 비웁니다.
    uw.offUsher = false;
    uw.blankUsher = false;          // '빈칸(현관안내)' 주: 손으로 적은 이름은 순번이 아닙니다
    for (var uo = 0; uo < uwDays.length; uo++) {
      if (ceIsHolidayForRoleOnly(uwDays[uo], CE_ROLE.USHER, ex)) uw.offUsher = true;
      if (ceHasMark(uwDays[uo], CE_ROLE.USHER, ex, ceIsBlankName, true)) uw.blankUsher = true;
    }
    if (isFixedDay(uw.iso) && fixedHas('usher', uwWeek)) {
      // 이미 지난 주: 지금 표에 적힌 그대로. 순번은 쓰지 않습니다.
      uw.ushers = (fx.usher[uwWeek] || []).slice();
      uw.gapUsher = false;
      uw.locked = true;
      continue;
    }
    // 그 날들 기도 백업으로 선 사람은 현관안내로 세우지 않습니다.
    uw.busy = [];
    for (var ub = 0; ub < uwDays.length; ub++) {
      var onDay = busyOnDay[uwDays[ub]] || [];
      for (var un = 0; un < onDay.length; un++) {
        if (onDay[un] && uw.busy.indexOf(onDay[un]) < 0) uw.busy.push(onDay[un]);
      }
    }
    uw.ushers = uw.offUsher ? [] : takeUshers(uwDays, uw.busy);
    uw.gapUsher = !uw.offUsher && has('usher') && uw.ushers.length < CE_USHER_PER_WEEK;
  }

  // 같은 요일 정리는 달마다 finishMonth 에서 이미 했습니다.

  var byIso = {};
  function slot(iso) {
    if (!byIso[iso]) {
      byIso[iso] = {
        iso: iso, preacher: '', backup: '',
        backups: [], ushers: [],
        offSermon: false, offBackup: false, offUsher: false,
        blankSermon: false, blankBackup: false,
        gapSermon: false, gapBackup: false, gapUsher: false,
        locked: false, lockedBackup: false, lockedUsher: false,
        dowNoteSermon: '', dowWarnSermon: '', dowSkipSermon: ''
      };
    }
    return byIso[iso];
  }

  var i;
  for (i = 0; i < dawnDays.length; i++) {
    var day = dawnDays[i];
    var cell = slot(day.iso);
    cell.preacher = day.preacher;
    cell.offSermon = !!day.offSermon;
    cell.blankSermon = !!day.blankSermon;
    cell.gapSermon = !!day.gapSermon;
    cell.dowNoteSermon = day.dowNoteSermon || '';
    cell.dowWarnSermon = day.dowWarnSermon || '';
    cell.dowSkipSermon = day.dowSkipSermon || '';
    cell.locked = !!day.locked;
  }
  for (i = 0; i < backupDays.length; i++) {
    var bd = backupDays[i];
    var bc = slot(bd.iso);
    bc.backup = bd.backup;
    bc.backups = bd.backups;
    bc.offBackup = !!bd.offBackup;
    bc.blankBackup = !!bd.blankBackup;
    bc.gapBackup = !!bd.gapBackup;
    bc.lockedBackup = !!bd.locked;
  }
  for (i = 0; i < usherWeeks.length; i++) {
    var uw = usherWeeks[i];
    var uc = slot(uw.iso);
    uc.ushers = uw.ushers;
    uc.offUsher = !!uw.offUsher;
    uc.gapUsher = !!uw.gapUsher;
    uc.lockedUsher = !!uw.locked;
  }

  return {
    byIso: byIso, dawnDays: dawnDays, backupDays: backupDays, usherWeeks: usherWeeks,
    monthStart: monthStart,
    ptrAt: ptrAt
  };
}

/* ------------------------------------------------------------------ */
/* 월별 표 격자                                                        */
/* ------------------------------------------------------------------ */

/**
 * 시트에 그릴 격자를 만듭니다. 월요일에 시작해 토요일에 끝나는 주 단위이고,
 * 첫 주와 마지막 주에는 앞뒤 달의 날짜가 섞여 들어옵니다(원래 표와 같은 모양).
 */
function ceMonthGrid(year, month) {
  var first = ceMakeDate(year, month, 1);
  var last = ceMakeDate(year, month + 1, 0);

  var start = first;
  while (start.getUTCDay() !== 1) start = ceAddDays(start, -1);   // 그 주 월요일까지 뒤로
  var end = last;
  while (end.getUTCDay() !== 6) end = ceAddDays(end, 1);          // 그 주 토요일까지 앞으로

  var weeks = [];
  var cursor = start;
  while (ceIso(cursor) <= ceIso(end)) {
    var week = [];
    for (var i = 0; i < 6; i++) {                                 // 월~토 6칸
      var d = ceAddDays(cursor, i);
      week.push({
        iso: ceIso(d),
        day: d.getUTCDate(),
        dow: d.getUTCDay(),
        inMonth: d.getUTCMonth() === month - 1 && d.getUTCFullYear() === year
      });
    }
    weeks.push(week);
    cursor = ceAddDays(cursor, 7);
  }
  /* 계산은 격자보다 한 달 더 멀리까지 돕니다.
     격자 끝에서 계산을 멈추면, 마지막 주에 생긴 겹침이 '구간 밖' 의 다음 평일을
     못 보고 못 푼 것으로 남습니다. 그러면 같은 날짜가 다음 달 시트에서는 풀려 있어
     두 시트가 어긋납니다. 끝을 그 달과 상관없는 자리(다음 달 말일)로 밀어 두면
     어느 달에서 계산해도 같은 결과가 나옵니다. */
  return {
    weeks: weeks,
    startIso: ceIso(start),
    endIso: ceIso(end),
    buildEndIso: ceIso(ceMakeDate(year, month + 2, 0))
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    CE_ROLE: CE_ROLE,
    CE_DOW_NAMES: CE_DOW_NAMES,
    ceParseIso: ceParseIso,
    ceIso: ceIso,
    ceAddDays: ceAddDays,
    ceParseDowList: ceParseDowList,
    ceBackupDows: ceBackupDows,
    ceIsAvailableAll: ceIsAvailableAll,
    ceNormalizeRole: ceNormalizeRole,
    CE_HOLIDAY_NAMES: CE_HOLIDAY_NAMES,
    CE_BLANK_NAMES: CE_BLANK_NAMES,
    ceIsHolidayName: ceIsHolidayName,
    ceIsBlankName: ceIsBlankName,
    ceIsOffName: ceIsOffName,
    ceIsBlank: ceIsBlank,
    ceIsHoliday: ceIsHoliday,
    ceIsHolidayForRoleOnly: ceIsHolidayForRoleOnly,
    ceIsAvailable: ceIsAvailable,
    cePickNext: cePickNext,
    ceEnforceSameDowLimit: ceEnforceSameDowLimit,
    ceSameDowMax: ceSameDowMax,
    ceSameDowOver: ceSameDowOver,
    ceSameDowLimitText: ceSameDowLimitText,
    ceNextDaySwap: ceNextDaySwap,
    ceNextDayCheck: ceNextDayCheck,
    ceWeekStart: ceWeekStart,
    ceRestartSplitWeek: ceRestartSplitWeek,
    ceDayGap: ceDayGap,
    CE_USHER_PER_WEEK: CE_USHER_PER_WEEK,
    CE_SPECIAL_PER_DAY: CE_SPECIAL_PER_DAY,
    CE_NAME_JOIN: CE_NAME_JOIN,
    ceStartAfterServed: ceStartAfterServed,
    ceParseRosterName: ceParseRosterName,
    ceExpandHalf: ceExpandHalf,
    ceBuildSchedule: ceBuildSchedule,
    ceMonthGrid: ceMonthGrid
  };
}
