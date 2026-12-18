/* 자동 생성 파일입니다. src/*.gs 를 고친 뒤 node tools/build.js 로 다시 만드세요. */

/* ===== Rotation.gs ===== */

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

/* ===== Passages.gs ===== */

/**
 * 리딩지저스 새벽예배 본문 (52주 4년 주기 설교본문 배정표, 2027~2030).
 *
 * 배정표의 '본문' 줄에 그날 본문을 적습니다. 날짜만 보고 정하므로 누가 설교하든 같습니다.
 *  - 1주차는 2027-01-04(월)부터입니다. 한 주는 월~토, 1년은 52주입니다.
 *    몇째 주인지는 ISO 주차로 셉니다 (그 주 목요일이 든 해의 몇째 주). 2027~2031년은 해마다 정확히 52주라
 *    배정표 날짜와 그대로 이어집니다. 예) 2028년 1주차 = 2028-01-03(월)~01-08(토)
 *  - 2027년은 1년차, 2028년 2년차, 2029년 3년차, 2030년 4년차이고, 2031년부터는 다시 1년차입니다.
 *  - 2027-01-04 전 날짜, 일요일, 53주차가 있는 해의 53주차는 본문이 없습니다 (빈칸).
 *
 * 아래 표는 배정표 PDF 에서 그대로 옮겼습니다. 한 칸은 '1년차|2년차|3년차|4년차' 입니다.
 */

var CE_PASSAGE_FIRST_YEAR = 2027;     // 1년차

var CE_PASSAGE_WEEKS = [   // 52주 x 월~토
  /*  1주 1/4~1/9 */ ['창 1장|창 2장|창 3장|창 4장', '창 5장|창 6장|창 7장|창 8장', '창 9장|창 10장|창 11장|창 12장', '창 13장|창 14장|창 15장|창 16장', '창 17장|창 18장|창 19장|창 20장', '창 21장|창 22장|창 23장|창 24장'],
  /*  2주 1/11~1/16 */ ['창 25장|창 26장|창 27장|창 28장', '창 29장|창 30장|창 31장|창 32장', '창 33장|창 34장|창 35장|창 36장', '창 37장|창 38장|창 39장|창 40장', '창 41장|창 42장|창 43장|창 44-45장', '창 46장|창 47장|창 48장|창 49-50장'],
  /*  3주 1/18~1/23 */ ['출 1장|출 2장|출 3장|출 4-6장', '출 7장|출 8장|출 9장|출 10-12장', '출 13장|출 14장|출 15장|출 16-19장', '출 20장|출 21장|출 22장|출 23-26장', '출 27장|출 28장|출 29장|출 30-33장', '출 34장|출 35장|출 36장|출 37-40장'],
  /*  4주 1/25~1/30 */ ['레 1장|레 2장|레 3장|레 4-5장', '레 6장|레 7장|레 8장|레 9-10장', '레 11장|레 12장|레 13장|레 14-15장', '레 16장|레 17장|레 18장|레 19-20장', '레 21장|레 22장|레 23장|레 24-25장', '레 26장|레 27장|레 26장|레 27장'],
  /*  5주 2/1~2/6 */ ['민 1장|민 2장|민 3장|민 4-6장', '민 7장|민 8장|민 9장|민 10-12장', '민 13장|민 14장|민 15장|민 16-18장', '민 19장|민 20장|민 21장|민 22-24장', '민 25장|민 26장|민 27장|민 28-30장', '민 31장|민 32장|민 33장|민 34-36장'],
  /*  6주 2/8~2/13 */ ['신 1장|신 2장|신 3장|신 4-6장', '신 7장|신 8장|신 9장|신 10-12장', '신 13장|신 14장|신 15장|신 16-18장', '신 19장|신 20장|신 21장|신 22-24장', '신 25장|신 26장|신 27장|신 28-29장', '신 30장|신 31장|신 32장|신 33-34장'],
  /*  7주 2/15~2/20 */ ['수 1장|수 2장|수 3장|수 4장', '수 5장|수 6장|수 7장|수 8장', '수 9장|수 10장|수 11장|수 12장', '수 13장|수 14장|수 15장|수 16장', '수 17장|수 18장|수 19장|수 20장', '수 21장|수 22장|수 23장|수 24장'],
  /*  8주 2/22~2/27 */ ['시 1장|시 2장|시 3장|시 4장', '시 5장|시 6장|시 7장|시 7장', '시 8장|시 9장|시 10장|시 11장', '시 12장|시 13장|시 14장|시 14장', '시 15장|시 16장|시 17장|시 18장', '시 19장|시 20장|시 21장|시 21장'],
  /*  9주 3/1~3/6 */ ['삿 1장|삿 2장|삿 3장|삿 4장', '삿 5장|삿 6장|삿 7장|삿 8장', '삿 9장|삿 10장|삿 11장|삿 12장', '삿 13장|삿 14장|삿 15장|삿 16장', '삿 17장|삿 18장|삿 19장|삿 20-21장', '룻 1장|룻 2장|룻 3장|룻 4장'],
  /* 10주 3/8~3/13 */ ['삼상 1장|삼상 2장|삼상 3장|삼상 4-5장', '삼상 6장|삼상 7장|삼상 8장|삼상 9-10장', '삼상 11장|삼상 12장|삼상 13장|삼상 14-15장', '삼상 16장|삼상 17장|삼상 18장|삼상 19-20장', '삼상 21장|삼상 22장|삼상 23장|삼상 24-25장', '삼상 26장|삼상 27장|삼상 28장|삼상 29-31장'],
  /* 11주 3/15~3/20 */ ['삼하 1장|삼하 2장|삼하 3장|삼하 4장', '삼하 5장|삼하 6장|삼하 7장|삼하 8장', '삼하 9장|삼하 10장|삼하 11장|삼하 12장', '삼하 13장|삼하 14장|삼하 15장|삼하 16장', '삼하 17장|삼하 18장|삼하 19장|삼하 20장', '삼하 21장|삼하 22장|삼하 23장|삼하 24장'],
  /* 12주 3/22~3/27 */ ['왕상 1장|왕상 2장|왕상 3장|왕상 4장', '왕상 5장|왕상 6장|왕상 7장|왕상 7장', '왕상 8장|왕상 9장|왕상 10장|왕상 10장', '왕상 11장|왕상 12장|왕상 13장|왕상 14장', '왕상 15장|왕상 16장|왕상 17장|왕상 18장', '왕상 19장|왕상 20장|왕상 21장|왕상 22장'],
  /* 13주 3/29~4/3 */ ['왕하 1장|왕하 2장|왕하 3장|왕하 4장', '왕하 5장|왕하 6장|왕하 7장|왕하 8장', '왕하 9장|왕하 10장|왕하 11장|왕하 12장', '왕하 13장|왕하 14장|왕하 15장|왕하 16장', '왕하 17장|왕하 18장|왕하 19장|왕하 20장', '왕하 21장|왕하 22장|왕하 23장|왕하 24-25장'],
  /* 14주 4/5~4/10 */ ['대상 1장|대상 2장|대상 3장|대상 4-5장', '대상 6장|대상 7장|대상 8장|대상 9-10장', '대상 11장|대상 12장|대상 13장|대상 14-15장', '대상 16장|대상 17장|대상 18장|대상 19-20장', '대상 21장|대상 22장|대상 23장|대상 24-25장', '대상 26장|대상 27장|대상 28장|대상 29장'],
  /* 15주 4/12~4/17 */ ['대하 1장|대하 2장|대하 3장|대하 4-6장', '대하 7장|대하 8장|대하 9장|대하 10-12장', '대하 13장|대하 14장|대하 15장|대하 16-18장', '대하 19장|대하 20장|대하 21장|대하 22-24장', '대하 25장|대하 26장|대하 27장|대하 28-30장', '대하 31장|대하 32장|대하 33장|대하 34-36장'],
  /* 16주 4/19~4/24 */ ['스 1장|스 2장|스 3장|스 4-5장', '스 6장|스 7장|스 8장|스 9-10장', '느 1장|느 2장|느 3장|느 4-6장', '느 7장|느 8장|느 9장|느 10-13장', '에 1장|에 2장|에 3장|에 4-5장', '에 6장|에 7장|에 8장|에 9-10장'],
  /* 17주 4/26~5/1 */ ['시 22장|시 23장|시 24장|시 25장', '시 26장|시 27장|시 28장|시 29장', '시 30장|시 31장|시 32장|시 32장', '시 33장|시 34장|시 35장|시 36장', '시 37장|시 38장|시 39장|시 39장', '시 40장|시 41장|시 42장|시 43장'],
  /* 18주 5/3~5/8 */ ['욥 1장|욥 2장|욥 3장|욥 4-7장', '욥 8장|욥 9장|욥 10장|욥 11-14장', '욥 15장|욥 16장|욥 17장|욥 18-21장', '욥 22장|욥 23장|욥 24장|욥 25-28장', '욥 29장|욥 30장|욥 31장|욥 32-35장', '욥 36장|욥 37장|욥 38장|욥 39-42장'],
  /* 19주 5/10~5/15 */ ['시 1장|시 2장|시 3장|시 4-6장', '시 7장|시 8장|시 9장|시 10-12장', '시 13장|시 14장|시 15장|시 16-18장', '시 19장|시 20장|시 21장|시 22-24장', '시 25장|시 26장|시 27장|시 28-30장', '시 31장|시 32장|시 33장|시 34-36장'],
  /* 20주 5/17~5/22 */ ['시 37장|시 38장|시 39장|시 40-42장', '시 43장|시 44장|시 45장|시 46-48장', '시 49장|시 50장|시 51장|시 52-54장', '시 55장|시 56장|시 57장|시 58-60장', '시 61장|시 62장|시 63장|시 64-66장', '시 67장|시 68장|시 69장|시 70-72장'],
  /* 21주 5/24~5/29 */ ['시 73장|시 74장|시 75장|시 76-78장', '시 79장|시 80장|시 81장|시 82-84장', '시 85장|시 86장|시 87장|시 88-90장', '시 91장|시 92장|시 93장|시 94-96장', '시 97장|시 98장|시 99장|시 100-102장', '시 103장|시 104장|시 105장|시 106-109장'],
  /* 22주 5/31~6/5 */ ['시 110장|시 111장|시 112장|시 113-115장', '시 116장|시 117장|시 118장|시 119-120장', '시 121장|시 122장|시 123장|시 124-125장', '시 126장|시 127장|시 128장|시 129-130장', '시 131장|시 132장|시 133장|시 134-140장', '시 141장|시 142장|시 143장|시 144-150장'],
  /* 23주 6/7~6/12 */ ['잠 1장|잠 2장|잠 3장|잠 4-5장', '잠 6장|잠 7장|잠 8장|잠 9-10장', '잠 11장|잠 12장|잠 13장|잠 14-15장', '잠 16장|잠 17장|잠 18장|잠 19-20장', '잠 21장|잠 22장|잠 23장|잠 24-25장', '잠 26장|잠 27장|잠 28장|잠 29-31장'],
  /* 24주 6/14~6/19 */ ['전 1장|전 2장|전 3장|전 3장', '전 4장|전 5장|전 6장|전 6장', '전 7장|전 8장|전 9장|전 9장', '전 10장|전 11장|전 12장|전 12장', '아 1장|아 2장|아 3장|아 4장', '아 5장|아 6장|아 7장|아 8장'],
  /* 25주 6/21~6/26 */ ['시 44장|시 45장|시 46장|시 46장', '시 47장|시 48장|시 49장|시 50장', '시 51장|시 52장|시 53장|시 54장', '시 55장|시 56장|시 57장|시 57장', '시 58장|시 59장|시 60장|시 61장', '시 62장|시 63장|시 64장|시 64장'],
  /* 26주 6/28~7/3 */ ['사 1장|사 2장|사 3장|사 4-5장', '사 6장|사 7장|사 8장|사 9-10장', '사 11장|사 12장|사 13장|사 14-15장', '사 16장|사 17장|사 18장|사 19-20장', '사 21장|사 22장|사 23장|사 24-25장', '사 26장|사 27장|사 28장|사 29-30장'],
  /* 27주 7/5~7/10 */ ['사 31장|사 32장|사 33장|사 34-36장', '사 37장|사 38장|사 39장|사 40-42장', '사 43장|사 44장|사 45장|사 46-48장', '사 49장|사 50장|사 51장|사 52-54장', '사 55장|사 56장|사 57장|사 58-60장', '사 61장|사 62장|사 63장|사 64-66장'],
  /* 28주 7/12~7/17 */ ['렘 1장|렘 2장|렘 3장|렘 4-5장', '렘 6장|렘 7장|렘 8장|렘 9-10장', '렘 11장|렘 12장|렘 13장|렘 14-15장', '렘 16장|렘 17장|렘 18장|렘 19-20장', '렘 21장|렘 22장|렘 23장|렘 24-25장', '렘 26장|렘 27장|렘 28장|렘 29-30장'],
  /* 29주 7/19~7/24 */ ['렘 31장|렘 32장|렘 33장|렘 34-35장', '렘 36장|렘 37장|렘 38장|렘 39-40장', '렘 41장|렘 42장|렘 43장|렘 44-45장', '렘 46장|렘 47장|렘 48장|렘 49-50장', '렘 51장|렘 52장|렘 51장|렘 52장', '애 1장|애 2장|애 3장|애 4-5장'],
  /* 30주 7/26~7/31 */ ['겔 1장|겔 2장|겔 3장|겔 4장', '겔 5장|겔 6장|겔 7장|겔 8장', '겔 9장|겔 10장|겔 11장|겔 12장', '겔 13장|겔 14장|겔 15장|겔 16장', '겔 17장|겔 18장|겔 19장|겔 20장', '겔 21장|겔 22장|겔 23장|겔 24장'],
  /* 31주 8/2~8/7 */ ['겔 25장|겔 26장|겔 27장|겔 28장', '겔 29장|겔 30장|겔 31장|겔 32장', '겔 33장|겔 34장|겔 35장|겔 36장', '겔 37장|겔 38장|겔 39장|겔 40장', '겔 41장|겔 42장|겔 43장|겔 44장', '겔 45장|겔 46장|겔 47장|겔 48장'],
  /* 32주 8/9~8/14 */ ['단 1장|단 2장|단 3장|단 4장', '단 5장|단 6장|단 7장|단 8장', '단 9장|단 10장|단 11장|단 12장', '호 1장|호 2장|호 3장|호 4-5장', '호 6장|호 7장|호 8장|호 9-10장', '호 11장|호 12장|호 13장|호 14장'],
  /* 33주 8/16~8/21 */ ['욜 1장|욜 2장|욜 3장|암 1-3장', '암 4장|암 5장|암 6장|암 7-9장', '옵 1장|욘 1장|욘 2장|욘 3-4장', '미 1장|미 2장|미 3장|미 4-7장', '나 1장|나 2장|나 3장|합 1-3장', '습 1장|습 2장|습 3장|습 3장'],
  /* 34주 8/23~8/28 */ ['학 1장|학 2장|학 1장|학 2장', '슥 1장|슥 2장|슥 3장|슥 4-5장', '슥 6장|슥 7장|슥 8장|슥 9-10장', '슥 11장|슥 12장|슥 13장|슥 14장', '말 1장|말 2장|말 1장|말 2장', '말 3장|말 4장|말 3장|말 4장'],
  /* 35주 8/30~9/4 */ ['시 65장|시 66장|시 67장|시 68장', '시 69장|시 70장|시 71장|시 71장', '시 72장|시 73장|시 74장|시 75장', '시 76장|시 77장|시 78장|시 79장', '시 80장|시 81장|시 82장|시 82장', '시 83장|시 84장|시 85장|시 86장'],
  /* 36주 9/6~9/11 */ ['마 1장|마 2장|마 3장|마 3장', '마 4장|마 5장|마 6장|마 6장', '마 7장|마 8장|마 9장|마 9장', '마 10장|마 11장|마 12장|마 12장', '마 13장|마 14장|마 15장|마 15장', '마 16장|마 17장|마 18장|마 18장'],
  /* 37주 9/13~9/18 */ ['마 19장|마 20장|마 21장|마 21장', '마 22장|마 23장|마 24장|마 24장', '마 25장|마 26장|마 27장|마 28장', '막 1장|막 2장|막 3장|막 4-5장', '막 6장|막 7장|막 8장|막 9-10장', '막 11장|막 12장|막 13장|막 14-16장'],
  /* 38주 9/20~9/25 */ ['눅 1장|눅 2장|눅 3장|눅 4장', '눅 5장|눅 6장|눅 7장|눅 8장', '눅 9장|눅 10장|눅 11장|눅 12장', '눅 13장|눅 14장|눅 15장|눅 16장', '눅 17장|눅 18장|눅 19장|눅 20장', '눅 21장|눅 22장|눅 23장|눅 24장'],
  /* 39주 9/27~10/2 */ ['요 1장|요 2장|요 3장|요 4장', '요 5장|요 6장|요 7장|요 8장', '요 9장|요 10장|요 11장|요 12장', '요 13장|요 14장|요 15장|요 16장', '요 17장|요 18장|요 19장|요 19장', '요 20장|요 21장|요 20장|요 21장'],
  /* 40주 10/4~10/9 */ ['행 1장|행 2장|행 3장|행 3장', '행 4장|행 5장|행 4장|행 5장', '행 6장|행 7장|행 8장|행 8장', '행 9장|행 10장|행 9장|행 10장', '행 11장|행 12장|행 13장|행 13장', '행 14장|행 15장|행 14장|행 15장'],
  /* 41주 10/11~10/16 */ ['행 16장|행 17장|행 18장|행 18장', '행 19장|행 20장|행 19장|행 20장', '행 21장|행 22장|행 21장|행 22장', '행 23장|행 24장|행 23장|행 24장', '행 25장|행 26장|행 25장|행 26장', '행 27장|행 28장|행 27장|행 28장'],
  /* 42주 10/18~10/23 */ ['롬 1장|롬 2장|롬 3장|롬 3장', '롬 4장|롬 5장|롬 6장|롬 6장', '롬 7장|롬 8장|롬 7장|롬 8장', '롬 9장|롬 10장|롬 11장|롬 11장', '롬 12장|롬 13장|롬 14장|롬 14장', '롬 15장|롬 16장|롬 15장|롬 16장'],
  /* 43주 10/25~10/30 */ ['시 87장|시 88장|시 89장|시 89장', '시 90장|시 91장|시 92장|시 93장', '시 94장|시 95장|시 96장|시 96장', '시 97장|시 98장|시 99장|시 100장', '시 101장|시 102장|시 103장|시 104장', '시 105장|시 106장|시 107장|시 107장'],
  /* 44주 11/1~11/6 */ ['시 108장|시 109장|시 110장|시 111장', '시 112장|시 113장|시 114장|시 114장', '시 115장|시 116장|시 117장|시 118장', '시 119장|시 120장|시 121장|시 121장', '시 122장|시 123장|시 124장|시 125장', '시 126장|시 127장|시 128장|시 129장'],
  /* 45주 11/8~11/13 */ ['고전 1장|고전 2장|고전 3장|고전 4장', '고전 5장|고전 6장|고전 7장|고전 8장', '고전 9장|고전 10장|고전 11장|고전 12장', '고전 13장|고전 14장|고전 15장|고전 16장', '고후 1장|고후 2장|고후 3장|고후 3장', '고후 4장|고후 5장|고후 6장|고후 6장'],
  /* 46주 11/15~11/20 */ ['고후 7장|고후 8장|고후 9장|고후 9장', '고후 10장|고후 11장|고후 12장|고후 13장', '갈 1장|갈 2장|갈 3장|갈 4-6장', '엡 1장|엡 2장|엡 3장|엡 3장', '엡 4장|엡 5장|엡 6장|엡 6장', '빌 1장|빌 2장|빌 3장|빌 4장'],
  /* 47주 11/22~11/27 */ ['골 1장|골 2장|골 3장|골 4장', '살전 1장|살전 2장|살전 3장|살전 4-5장', '살후 1장|살후 2장|살후 3장|살후 3장', '딤전 1장|딤전 2장|딤전 3장|딤전 4-6장', '딤후 1장|딤후 2장|딤후 3장|딤후 4장', '딛 1장|딛 2장|딛 3장|몬 1장'],
  /* 48주 11/29~12/4 */ ['히 1장|히 2장|히 3장|히 3장', '히 4장|히 5장|히 6장|히 6장', '히 7장|히 8장|히 9장|히 9장', '히 10장|히 11장|히 12장|히 13장', '약 1장|약 2장|약 3장|약 3장', '약 4장|약 5장|약 4장|약 5장'],
  /* 49주 12/6~12/11 */ ['벧전 1장|벧전 2장|벧전 3장|벧전 4-5장', '벧후 1장|벧후 2장|벧후 3장|벧후 3장', '요일 1장|요일 2장|요일 3장|요일 3장', '요일 4장|요일 5장|요일 4장|요일 5장', '요이 1장|요삼 1장|요이 1장|요삼 1장', '유다서|유다서|유다서|유다서'],
  /* 50주 12/13~12/18 */ ['계 1장|계 1장|계 1장|계 1장', '계 2장|계 3장|계 2장|계 3장', '계 4장|계 5장|계 4장|계 5장', '계 6장|계 7장|계 6장|계 7장', '계 8장|계 9장|계 8장|계 9장', '계 10장|계 11장|계 10장|계 11장'],
  /* 51주 12/20~12/25 */ ['계 12장|계 13장|계 12장|계 13장', '계 14장|계 15장|계 14장|계 15장', '계 16장|계 17장|계 16장|계 17장', '계 18장|계 19장|계 18장|계 19장', '계 20장|계 21장|계 20장|계 21장', '계 22장|계 22장|계 22장|계 22장'],
  /* 52주 12/27~1/1 */ ['시 130장|시 131장|시 132장|시 132장', '시 133장|시 134장|시 135장|시 136장', '시 137장|시 138장|시 139장|시 139장', '시 140장|시 141장|시 142장|시 143장', '시 144장|시 145장|시 146장|시 146장', '시 147장|시 148장|시 149장|시 150장']
];

/** 그날 본문 ('창 1장'). 배정표에 없는 날은 '' */
function cePassageFor(iso) {
  if (!iso) return '';
  var d = ceParseIso(iso);
  var dow = d.getUTCDay();                       // 0 = 일요일
  if (dow === 0 || isNaN(dow)) return '';
  var monday = ceAddDays(d, 1 - dow);
  var year = ceAddDays(monday, 3).getUTCFullYear();   // 그 주 목요일이 든 해
  if (year < CE_PASSAGE_FIRST_YEAR) return '';
  // 그 해 1주차 월요일 = 1월 4일이 든 주의 월요일
  var jan4 = ceMakeDate(year, 1, 4);
  var jan4Dow = jan4.getUTCDay() || 7;
  var week1 = ceAddDays(jan4, 1 - jan4Dow);
  var week = Math.round((monday.getTime() - week1.getTime()) / (7 * 86400000));
  var row = CE_PASSAGE_WEEKS[week];
  if (!row) return '';                           // 53주차
  var cycle = ((year - CE_PASSAGE_FIRST_YEAR) % 4 + 4) % 4;
  return String(row[dow - 1] || '').split('|')[cycle] || '';
}

/* ===== Sheets.gs ===== */

/**
 * 스프레드시트 읽기/쓰기 (설정, 로테이션 명단, 예외).
 */

var CE_TAB = {
  SETTINGS: '설정',
  ROTATION: '로테이션',
  CALENDAR: '달력(예외자)',
  STORE: '_달력저장'
};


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
  WARN_BG: '#ea9999',           // 채우지 못한 칸 - 좀 더 진한 빨강
  PICK_SERMON_BG: '#ffe599',    // 이름 체크: 설교자 줄 - 노랑
  PICK_OTHER_BG: '#d9ead3',     // 이름 체크: 현관안내 - 연한 초록
  PICK_SUB_BG: '#cfe2f3',       // 이름 체크: 기도 백업 - 하늘색
  PICK_STALE: '#cccccc',        // 이름 체크: 새 사람을 체크해 곧 풀릴 먼저 체크 (흐린 회색)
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
      '다음 주에는 다음 두 명이 맡습니다. 표 오른쪽 I열에 들어갑니다. ' +
      '그날 설교자와 겹쳐도 바꾸지 않고 순서대로 돕니다.' + CE_HALF_NOTE,
    renameFrom: ['기도 백업(수)', '수요백업', '수요현관', '수요저녁 현관', '현관'] },
  { key: 'holidaySermon', header: '휴일(설교)',
    note: '달력(예외자)에 [휴일] 로 적은 날의 설교자 명단. 평일·토요 순번과 따로 돕니다. ' +
      '비워 두면 그 칸은 빈 칸으로 남습니다 (직접 입력).' },
  { key: 'usher', header: '현관안내',
    note: '현관안내 명단. 수요일이 든 주마다 두 명씩, 표 오른쪽 J열에 들어갑니다. ' +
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

/* ===== Calendar.gs ===== */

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

/* ===== Render.gs ===== */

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

/* ===== Setup.gs ===== */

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

/* ===== Menu.gs ===== */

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
