/* Node 로 돌리는 엔진 테스트:  node test/rotation.test.js  */
const assert = require('assert');
const R = require('../src/Rotation.gs');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('  FAIL  ' + name + '\n        ' + e.message);
    process.exitCode = 1;
  }
}

const CFG = { anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6], backupDows: [3, 6] };

test('9월 격자가 원본 표와 같은 주 구성을 만든다', () => {
  const g = R.ceMonthGrid(2026, 9);
  assert.strictEqual(g.weeks.length, 5);
  assert.strictEqual(g.startIso, '2026-08-31');
  assert.strictEqual(g.endIso, '2026-10-03');
  assert.deepStrictEqual(g.weeks[0].map(c => c.day), [31, 1, 2, 3, 4, 5]);
  assert.deepStrictEqual(g.weeks[4].map(c => c.day), [28, 29, 30, 1, 2, 3]);
  assert.strictEqual(g.weeks[0][0].inMonth, false);   // 8/31
  assert.strictEqual(g.weeks[4][3].inMonth, false);   // 10/1
});

test('주일은 새벽예배 배정에서 빠진다', () => {
  const s = R.ceBuildSchedule(CFG, { sermon: ['가'], backup: ['A'] }, [], '2026-09-06');
  assert.ok(!s.byIso['2026-09-06'], '9/6 은 주일이라 배정이 없어야 한다');
  assert.ok(s.byIso['2026-09-05']);
});

test('명단 순서대로 돌아간다', () => {
  const rot = { sermon: ['가', '나', '다'], backup: ['A', 'B'] };
  const s = R.ceBuildSchedule(CFG, rot, [], '2026-09-12');
  const seq = s.dawnDays.slice(0, 6).map(d => d.preacher);
  assert.deepStrictEqual(seq, ['가', '나', '다', '가', '나', '다']);
});

test('기도 백업은 그 주 수·토에 같은 두 사람, 다음 주는 다음 두 사람', () => {
  const rot = { sermon: ['가'], backup: ['A', 'B', 'C'] };
  const s = R.ceBuildSchedule(CFG, rot, [], '2026-09-19');
  assert.deepStrictEqual(s.backupDays.map(d => d.iso),
    ['2026-09-02', '2026-09-05', '2026-09-09', '2026-09-12', '2026-09-16', '2026-09-19']);
  assert.deepStrictEqual(s.backupDays.map(d => d.backups),
    [['A', 'B'], ['A', 'B'], ['C', 'A'], ['C', 'A'], ['B', 'C'], ['B', 'C']]);
  assert.strictEqual(s.backupDays[0].backup, 'A, B', '한 칸에는 쉼표로 이어 적는다');
  assert.strictEqual(s.byIso['2026-09-03'].backup, '');
  assert.strictEqual(R.CE_SPECIAL_PER_DAY, 2);
});

test('휴가자는 건너뛰고 다음 순서자가 들어간다', () => {
  const rot = { sermon: ['가', '나', '다'], backup: ['A'] };
  // '나' 가 9/1 하루 휴가 -> 그날은 '다', 그 다음 9/2 는 '가' 로 이어짐
  const ex = [{ name: '나', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '가');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '다');
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '가');
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '나');   // 건너뛴 차례는 소진되지 않는다
});

test('기간 휴가는 그 기간 내내 제외된다', () => {
  const rot = { sermon: ['가', '나'], backup: ['A'] };
  const ex = [{ name: '나', start: '2026-08-31', end: '2026-09-05', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05']
    .forEach(iso => assert.strictEqual(s.byIso[iso].preacher, '가', iso));
});

test('같은 날 여러 명이 빠지면 가능한 사람이 나올 때까지 건너뛴다', () => {
  const rot = { sermon: ['김', '이', '박', '최', '정'], backup: ['A'] };
  const ex = [
    { name: '이', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL },
    { name: '박', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }
  ];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '김');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '최');   // 이·박 둘 다 건너뜀
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '정');
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '김');
  assert.strictEqual(s.byIso['2026-09-04'].preacher, '이');   // 건너뛴 차례가 다음 바퀴에 돌아온다
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '박');
});

test('명단 한 명 빼고 전부 빠져도 그 한 명이 들어간다', () => {
  const rot = { sermon: ['김', '이', '박', '최'], backup: ['A'] };
  const ex = ['김', '이', '박'].map(n =>
    ({ name: n, start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }));
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-01');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '최');
});

test('여러 명이 여러 날에 걸쳐 겹쳐 빠지는 경우', () => {
  const rot = { sermon: ['김', '이', '박', '최'], backup: ['A'] };
  const ex = [
    { name: '이', start: '2026-08-31', end: '2026-09-02', role: R.CE_ROLE.ALL },
    { name: '박', start: '2026-09-01', end: '2026-09-03', role: R.CE_ROLE.ALL }
  ];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '김');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '최');   // 이·박 모두 휴가
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '김');
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '이');   // 이는 9/3 복귀, 박은 아직 휴가
  assert.strictEqual(s.byIso['2026-09-04'].preacher, '박');   // 박도 복귀
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '최');
});

test('달력에 하루씩 찍은 여러 날도 기간 휴가와 똑같이 동작한다', () => {
  // 달력 탭은 하루짜리 기록만 쌓으므로, 실제로는 이 모양으로 들어옵니다.
  const rot = { sermon: ['가', '나'], backup: ['A'] };
  const perDay = ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05']
    .map(iso => ({ name: '나', start: iso, end: iso, role: R.CE_ROLE.ALL }));
  const asRange = [{ name: '나', start: '2026-08-31', end: '2026-09-05', role: R.CE_ROLE.ALL }];
  const a = R.ceBuildSchedule(CFG, rot, perDay, '2026-09-05');
  const b = R.ceBuildSchedule(CFG, rot, asRange, '2026-09-05');
  assert.deepStrictEqual(a.byIso, b.byIso);
});

test('역할을 지정한 예외는 그 역할에만 적용된다', () => {
  const ex = [{ name: '가', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.BACKUP }];
  assert.strictEqual(R.ceIsAvailable('가', '2026-09-01', R.CE_ROLE.BACKUP, ex), false);
  assert.strictEqual(R.ceIsAvailable('가', '2026-09-01', R.CE_ROLE.SERMON, ex), true);
});

test('명단 전원이 휴가면 빈칸으로 두고 넘어간다', () => {
  const rot = { sermon: ['가'], backup: ['A'] };
  const ex = [{ name: '가', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-02');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '');
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '가');
});

test('같은 달을 몇 번 계산해도 결과가 같다', () => {
  const rot = { sermon: ['가', '나', '다', '라'], backup: ['A', 'B'] };
  const a = R.ceBuildSchedule(CFG, rot, [], '2026-10-03');
  const b = R.ceBuildSchedule(CFG, rot, [], '2026-10-03');
  assert.deepStrictEqual(a.byIso, b.byIso);
});

test('앞뒤 달 시트에서 겹치는 날짜의 배정이 서로 같다', () => {
  const rot = { sermon: ['가', '나', '다', '라'], backup: ['A', 'B'] };
  const sep = R.ceBuildSchedule(CFG, rot, [], R.ceMonthGrid(2026, 9).endIso);
  const oct = R.ceBuildSchedule(CFG, rot, [], R.ceMonthGrid(2026, 10).endIso);
  ['2026-09-28', '2026-10-01', '2026-10-03'].forEach(iso => {
    assert.strictEqual(sep.byIso[iso].preacher, oct.byIso[iso].preacher, iso);
  });
});

test('휴일로 잡은 날은 아무도 배정되지 않는다', () => {
  const rot = { sermon: ['가', '나', '다'], backup: ['A'] };
  const ex = [{ name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '');
  assert.strictEqual(s.byIso['2026-09-01'].offSermon, true);
});

test('휴일에는 로테이션 순번이 소모되지 않는다', () => {
  const rot = { sermon: ['가', '나', '다'], backup: ['A'] };
  const ex = [{ name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '가');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '');
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '나');   // 쉬어도 '나' 차례가 그대로 온다
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '다');
});

test('휴가 스킵과 달리 휴일은 아무 순번도 건드리지 않는다', () => {
  const rot = { sermon: ['가', '나', '다'], backup: ['A'] };
  const withHoliday = R.ceBuildSchedule(
    CFG, rot, [{ name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }], '2026-09-05');
  const withLeave = R.ceBuildSchedule(
    CFG, rot, [{ name: '나', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }], '2026-09-05');
  assert.strictEqual(withHoliday.byIso['2026-09-02'].preacher, '나');
  assert.strictEqual(withLeave.byIso['2026-09-02'].preacher, '가');
});

test('수요일이 휴일이면 그날 기도 백업만 비고, 토요일은 그 주 사람이 그대로 선다', () => {
  const rot = { sermon: ['가'], backup: ['A', 'B', 'C'] };
  const ex = [{ name: '휴일', start: '2026-09-09', end: '2026-09-09', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-19');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['A', 'B']);
  assert.strictEqual(s.byIso['2026-09-09'].backup, '');
  assert.strictEqual(s.byIso['2026-09-09'].offBackup, true);
  assert.deepStrictEqual(s.byIso['2026-09-12'].backups, ['C', 'A'], '그 주 토요일은 그대로');
  assert.deepStrictEqual(s.byIso['2026-09-16'].backups, ['B', 'C']);
});

test('그 주 기도 백업 날이 모두 휴일이면 순번을 쓰지 않는다', () => {
  const rot = { sermon: ['가'], backup: ['A', 'B', 'C'] };
  const ex = [{ name: '휴일', start: '2026-09-09', end: '2026-09-12', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-19');
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, []);
  assert.deepStrictEqual(s.byIso['2026-09-12'].backups, []);
  assert.deepStrictEqual(s.byIso['2026-09-16'].backups, ['C', 'A'], '순번이 유지된다');
});

test('그 주 하루라도 못 서는 사람은 그 주를 통째로 다음 사람에게 넘긴다', () => {
  const rot = { sermon: ['가'], backup: ['A', 'B', 'C', 'D'] };
  const ex = [{ name: 'A', start: '2026-09-05', end: '2026-09-05', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['B', 'C'], '토요일에 못 서니 수요일에도 세우지 않는다');
  assert.deepStrictEqual(s.byIso['2026-09-05'].backups, ['B', 'C']);
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, ['D', 'A'], '건너뛴 사람은 다음 주에 돌아온다');
});

test('달을 넘는 주도 수·토가 같은 사람이다', () => {
  const cfg = { anchor: '2026-09-28', dawnDows: [1, 2, 3, 4, 5, 6], backupDows: [3, 6] };
  const rot = { sermon: ['가'], backup: ['A', 'B', 'C'] };
  const s = R.ceBuildSchedule(cfg, rot, [], '2026-10-10');
  assert.deepStrictEqual(s.byIso['2026-09-30'].backups, ['A', 'B']);
  assert.deepStrictEqual(s.byIso['2026-10-03'].backups, ['A', 'B']);
  assert.deepStrictEqual(s.byIso['2026-10-07'].backups, ['C', 'A']);
  // 10월 순번을 따로 정해 줘도, 9월에 시작한 그 주 토요일은 9월 사람 그대로다
  const t = R.ceBuildSchedule(cfg, rot, [], '2026-10-10', { '2026-10': { backup: 2 } });
  assert.deepStrictEqual(t.byIso['2026-10-03'].backups, ['A', 'B']);
  assert.deepStrictEqual(t.byIso['2026-10-07'].backups, ['C', 'A']);
});

test('기간으로 잡은 휴일 (성탄 연휴 등)', () => {
  const rot = { sermon: ['가', '나'], backup: ['A'] };
  const ex = [{ name: '휴일', start: '2026-09-01', end: '2026-09-04', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-05');
  ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'].forEach(iso => {
    assert.strictEqual(s.byIso[iso].preacher, '', iso);
  });
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '가');
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '나');
});

test('휴일과 빈칸은 서로 다른 말이다', () => {
  ['휴일', '휴무'].forEach(word => {
    assert.strictEqual(R.ceIsHolidayName(word), true, word);
    assert.strictEqual(R.ceIsBlankName(word), false, word);
  });
  ['빈칸', '없음', '직접입력'].forEach(word => {
    assert.strictEqual(R.ceIsBlankName(word), true, word);
    assert.strictEqual(R.ceIsHolidayName(word), false, word);
  });
  assert.strictEqual(R.ceIsHolidayName('홍길동'), false);
  assert.strictEqual(R.ceIsBlankName('홍길동'), false);
  assert.strictEqual(R.ceIsHolidayName(' 휴일 '), true);
  assert.strictEqual(R.ceIsBlankName(' 빈칸 '), true);
  // 둘 다 사람 이름이 아니다
  ['휴일', '휴무', '빈칸', '없음', '직접입력'].forEach(word => {
    assert.strictEqual(R.ceIsOffName(word), true, word);
  });
  assert.strictEqual(R.ceIsOffName('홍길동'), false);
});

test("'빈칸' 은 휴일 명단도 쓰지 않고 그냥 비운다", () => {
  const cfg = { anchor: '2026-08-31', dawnDows: [1,2,3,4,5,6], satDows: [6], backupDows: [3, 6] };
  const rot = {
    sermon: ['가', '나', '다'],
    holidaySermon: ['휴설1']
  };
  const ex = [
    { name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL },
    { name: '빈칸', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.ALL }
  ];
  const s = R.ceBuildSchedule(cfg, rot, ex, '2026-09-05');
  // 9/1 휴일 -> 휴일 명단
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '휴설1');
  assert.strictEqual(s.byIso['2026-09-01'].blankSermon, false);
  // 9/2 빈칸 -> 아무도 없음
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '');
  assert.strictEqual(s.byIso['2026-09-02'].blankSermon, true);
  assert.strictEqual(s.byIso['2026-09-02'].offSermon, true);
  // 두 날 모두 평일 순번을 쓰지 않는다
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '가');
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '나');
  assert.strictEqual(s.byIso['2026-09-04'].preacher, '다');
});

test("'빈칸(기도백업)' 은 그날 기도 백업만 비운다", () => {
  const rot = { sermon: ['가', '나'], backup: ['A', 'B', 'C', 'D'] };
  const ex = [{ name: '빈칸', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.BACKUP }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-09');
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '가', '설교는 그대로');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, [], '기도 백업만 비운다');
  assert.strictEqual(s.byIso['2026-09-02'].blankBackup, true);
  assert.deepStrictEqual(s.byIso['2026-09-05'].backups, ['A', 'B'], '그 주 토요일은 선다');
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, ['C', 'D']);
});

test("'빈칸' 은 기도 백업도 비운다", () => {
  const rot = { sermon: ['가'], backup: ['A', 'B', 'C'] };
  const ex = [
    { name: '빈칸', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.ALL },
    { name: '빈칸', start: '2026-09-05', end: '2026-09-05', role: R.CE_ROLE.ALL }
  ];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-12');
  assert.strictEqual(s.byIso['2026-09-02'].backup, '');
  assert.strictEqual(s.byIso['2026-09-02'].blankBackup, true);
  assert.strictEqual(s.byIso['2026-09-05'].backup, '');
  assert.strictEqual(s.byIso['2026-09-05'].blankBackup, true);
  // 순번은 그대로 남아 다음 주에 첫 사람이 들어간다
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, ['A', 'B']);
  assert.deepStrictEqual(s.byIso['2026-09-12'].backups, ['A', 'B']);
});

test('휴일 판정은 역할 범위를 지킨다', () => {
  const ex = [{ name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.BACKUP }];
  assert.strictEqual(R.ceIsHoliday('2026-09-01', R.CE_ROLE.BACKUP, ex), true);
  assert.strictEqual(R.ceIsHoliday('2026-09-01', R.CE_ROLE.SERMON, ex), false);
  assert.strictEqual(R.ceIsHoliday('2026-09-02', R.CE_ROLE.BACKUP, ex), false);
});

test('요일 목록 파싱', () => {
  assert.deepStrictEqual(R.ceParseDowList('월,화,수,목,금,토'), [1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(R.ceParseDowList('수요일'), [3]);
  assert.deepStrictEqual(R.ceParseDowList(''), []);
});

test('역할 이름 파싱', () => {
  ['기도 백업', '기도백업', '기도 백업(수)', '기도백업(토)', '수요기도백업', '토요 기도백업', '현관']
    .forEach(v => assert.strictEqual(R.ceNormalizeRole(v), R.CE_ROLE.BACKUP, v));
  assert.strictEqual(R.ceNormalizeRole('설교자'), R.CE_ROLE.SERMON);
  assert.strictEqual(R.ceNormalizeRole(''), R.CE_ROLE.ALL);
  assert.strictEqual(R.ceNormalizeRole('알수없음'), R.CE_ROLE.ALL);
});

/* ---------- 토요일 별도 명단 · 수요현관/토요찬양 ---------- */

const SAT_CFG = {
  anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6],
  satDows: [6], backupDows: [3, 6]
};

test('토요일은 토요 명단으로, 평일은 평일 명단으로 각각 돈다', () => {
  const rot = {
    sermon: ['김', '이', '박'],
    satSermon: ['토설1', '토설2'],
    backup: ['현관1']
  };
  const s = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-12');
  // 평일에는 토요 명단 사람이 나오지 않는다
  s.dawnDays.filter(d => d.dow !== 6).forEach(d => {
    assert.ok(['김', '이', '박'].indexOf(d.preacher) >= 0, d.iso + ' 설교자: ' + d.preacher);
  });
  // 토요일에는 토요 명단 사람만 나온다
  s.dawnDays.filter(d => d.dow === 6).forEach(d => {
    assert.ok(['토설1', '토설2'].indexOf(d.preacher) >= 0, d.iso + ' 설교자: ' + d.preacher);
  });
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '토설1');
  assert.strictEqual(s.byIso['2026-09-12'].preacher, '토설2');
});

test('토요일을 빼도 평일 순번은 끊기지 않는다', () => {
  const rot = {
    sermon: ['김', '이', '박'],
    satSermon: ['토설'], backup: []
  };
  const s = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-08');
  // 8/31 김, 9/1 이, 9/2 박, 9/3 김, 9/4 이, (9/5 토요일은 별도), 9/7 박, 9/8 김
  assert.strictEqual(s.byIso['2026-09-04'].preacher, '이');
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '토설');
  assert.strictEqual(s.byIso['2026-09-07'].preacher, '박');
  assert.strictEqual(s.byIso['2026-09-08'].preacher, '김');
});

test('토요 명단을 비워 두면 평일 명단으로 그냥 이어서 돈다', () => {
  const rot = { sermon: ['김', '이', '박'], satSermon: [], backup: [] };
  const withSat = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-08');
  const legacy = R.ceBuildSchedule(CFG, { sermon: ['김', '이', '박'], backup: [] }, [], '2026-09-08');
  assert.strictEqual(withSat.byIso['2026-09-05'].preacher, legacy.byIso['2026-09-05'].preacher);
  assert.strictEqual(withSat.byIso['2026-09-07'].preacher, legacy.byIso['2026-09-07'].preacher);
});

test('토요설교를 따로 두면 평일 설교 순번은 토요일을 건너뛰고 이어진다', () => {
  const rot = { sermon: ['김', '이', '박'], satSermon: ['토설'], backup: [] };
  const s = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-07');
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '토설');
  // 8/31 김, 9/1 이, 9/2 박, 9/3 김, 9/4 이, (9/5 토설), 9/7 박
  assert.strictEqual(s.byIso['2026-09-07'].preacher, '박');
});
test('기도 백업 요일을 하나만 두면 그 요일에만 들어간다', () => {
  const cfg = { anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6], backupDows: [4] };
  const rot = { sermon: ['김'], backup: ['A', 'B', 'C'] };
  const s = R.ceBuildSchedule(cfg, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.backupDays.map(d => d.iso), ['2026-09-03', '2026-09-10']);
  assert.deepStrictEqual(s.backupDays.map(d => d.backups), [['A', 'B'], ['C', 'A']]);
  // 현관안내도 그 요일 주마다
  assert.deepStrictEqual(s.usherWeeks.map(w => w.iso), ['2026-09-03', '2026-09-10']);
});

test('예전 설정(수·토 따로)도 합쳐서 받는다', () => {
  assert.deepStrictEqual(R.ceBackupDows({ doorDows: [3], praiseDows: [6] }), [3, 6]);
  assert.deepStrictEqual(R.ceBackupDows({}), [3, 6]);
  assert.deepStrictEqual(R.ceBackupDows({ backupDows: [6, 3, 3] }), [3, 6]);
  const old = { anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6], doorDows: [3], praiseDows: [6] };
  const s = R.ceBuildSchedule(old, { sermon: ['김'], backup: ['A', 'B'] }, [], '2026-09-05');
  assert.deepStrictEqual(s.byIso['2026-09-05'].backups, ['A', 'B']);
});

test("'휴일(기도백업)' 은 기도 백업만 비운다", () => {
  const rot = { sermon: ['김'], satSermon: [], backup: ['A', 'B', 'C', 'D'] };
  const ex = [{ name: '휴일', start: '2026-09-05', end: '2026-09-05', role: R.CE_ROLE.BACKUP }];
  const s = R.ceBuildSchedule(SAT_CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['A', 'B']);
  assert.strictEqual(s.byIso['2026-09-05'].backup, '');
  assert.strictEqual(s.byIso['2026-09-05'].offBackup, true);
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '김');                 // 설교는 그대로
  assert.deepStrictEqual(s.byIso['2026-09-12'].backups, ['C', 'D']);
});

test('빈칸이 명단 없음 때문인지 전원 예외 때문인지 구분한다', () => {
  const noList = R.ceBuildSchedule(SAT_CFG,
    { sermon: ['김'], satSermon: [], backup: [] },
    [], '2026-09-05');
  assert.strictEqual(noList.byIso['2026-09-05'].backup, '');
  assert.strictEqual(noList.byIso['2026-09-05'].gapBackup, false);   // 명단이 없으니 알릴 일이 아니다

  const allOut = R.ceBuildSchedule(SAT_CFG,
    { sermon: ['김'], satSermon: [], backup: ['A'] },
    [{ name: 'A', start: '2026-09-05', end: '2026-09-05', role: R.CE_ROLE.ALL }], '2026-09-05');
  assert.strictEqual(allOut.byIso['2026-09-05'].backup, '');
  assert.strictEqual(allOut.byIso['2026-09-05'].gapBackup, true);    // 이건 알려야 한다
  assert.strictEqual(allOut.byIso['2026-09-02'].gapBackup, true, '그 주 수요일도 같이 빈다');
});

test('예전 역할 이름(토요찬양 등)도 기도 백업으로 알아본다', () => {
  assert.strictEqual(R.ceNormalizeRole('토요찬양'), R.CE_ROLE.BACKUP);
  assert.strictEqual(R.ceNormalizeRole('찬양'), R.CE_ROLE.BACKUP);
});


/* ---------- 수요현관·토요찬양은 겹쳐도 그냥 순서대로 ---------- */



test('기도 백업이 그날 설교자와 겹쳐도 그대로 둔다', () => {
  const rot = { sermon: ['가', '나', '오'], satSermon: [], backup: ['오', '윤'] };
  const s = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-09');
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '오');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['오', '윤'], '겹쳐도 명단 순서 그대로');
});
test('토요일 기도 백업이 토요설교와 겹쳐도 그대로 둔다', () => {
  const rot = { sermon: ['김'], satSermon: ['강', '조'], backup: ['강', '서'] };
  const s = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-12');
  assert.strictEqual(s.byIso['2026-09-05'].preacher, '강');
  assert.deepStrictEqual(s.byIso['2026-09-05'].backups, ['강', '서'], '겹쳐도 명단 순서 그대로');
});

test('기도 백업 순번은 설교 순번과 따로 돈다', () => {
  const rot = { sermon: ['가', '나', '다'], satSermon: [], backup: ['A', 'B'] };
  const s = R.ceBuildSchedule(SAT_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.backupDays.map(d => d.backups), [['A', 'B'], ['A', 'B'], ['A', 'B'], ['A', 'B']]);
});


/* ---------- 휴일(설교) 명단 ---------- */

const HOL_CFG = {
  anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6],
  satDows: [6], backupDows: [3, 6]
};

test('휴일로 잡은 날은 휴일 명단에서 순서대로 들어간다', () => {
  const rot = {
    sermon: ['가', '나', '다'],
    holidaySermon: ['휴설1', '휴설2']
  };
  const ex = [
    { name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL },
    { name: '휴일', start: '2026-09-03', end: '2026-09-03', role: R.CE_ROLE.ALL }
  ];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-05');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '휴설1');
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '휴설2');
});

test('휴일 명단을 써도 평일 순번은 그대로 이어진다', () => {
  const rot = {
    sermon: ['가', '나', '다'],
    holidaySermon: ['휴설1']
  };
  const ex = [{ name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-04');
  assert.strictEqual(s.byIso['2026-08-31'].preacher, '가');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '휴설1');
  assert.strictEqual(s.byIso['2026-09-02'].preacher, '나', '휴일이 평일 순번을 쓰면 안 된다');
  assert.strictEqual(s.byIso['2026-09-03'].preacher, '다');
});

test('휴일 명단이 비어 있으면 예전처럼 빈칸으로 둔다', () => {
  const rot = { sermon: ['가', '나'], holidaySermon: [] };
  const ex = [{ name: '휴일', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-03');
  assert.strictEqual(s.byIso['2026-09-01'].preacher, '');
  assert.strictEqual(s.byIso['2026-09-01'].offSermon, true);
});

/* ---------- 현관안내 ---------- */

test('현관안내는 수요일이 있는 주마다 두 명씩 돌아간다', () => {
  const rot = {
    sermon: ['가'],
    usher: ['안1', '안2', '안3', '안4', '안5', '안6', '안7']
  };
  const s = R.ceBuildSchedule(HOL_CFG, rot, [], R.ceMonthGrid(2026, 9).endIso);
  assert.deepStrictEqual(s.usherWeeks.map(w => w.iso),
    ['2026-09-02', '2026-09-09', '2026-09-16', '2026-09-23', '2026-09-30']);
  assert.strictEqual(R.CE_USHER_PER_WEEK, 2);
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안1', '안2']);
  assert.deepStrictEqual(s.usherWeeks[1].ushers, ['안3', '안4']);
  assert.deepStrictEqual(s.usherWeeks[2].ushers, ['안5', '안6']);
  assert.deepStrictEqual(s.usherWeeks[3].ushers, ['안7', '안1']);
});

test('현관안내 명단이 두 명보다 적으면 있는 사람만 들어간다', () => {
  const rot = { sermon: ['가'], usher: ['안1'] };
  const s = R.ceBuildSchedule(HOL_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안1']);
  assert.strictEqual(s.usherWeeks[0].gapUsher, true);
});

test('현관안내 명단이 비면 빈 자리로 두고 이유를 남긴다', () => {
  const rot = { sermon: ['가'], usher: [] };
  const s = R.ceBuildSchedule(HOL_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, []);
  assert.strictEqual(s.usherWeeks[0].gapUsher, false, '명단이 없는 건 예외와 다르다');
});

test('현관안내 예외자는 건너뛰고 다음 사람이 들어간다', () => {
  const rot = { sermon: ['가'], usher: ['안1', '안2', '안3', '안4'] };
  const ex = [{ name: '안2', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안1', '안3']);
});

test("그냥 '휴일' 이면 현관안내는 비우지 않는다", () => {
  const rot = { sermon: ['가'], usher: ['안1', '안2', '안3'] };
  const ex = [{ name: '휴일', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안1', '안2']);
  assert.strictEqual(s.usherWeeks[0].offUsher, false);
});

test("'휴일(현관안내)' 이면 그 주 현관안내만 비운다", () => {
  const rot = { sermon: ['가'], usher: ['안1', '안2', '안3'] };
  const ex = [{ name: '휴일', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.USHER }];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, []);
  assert.strictEqual(s.usherWeeks[0].offUsher, true);
  assert.deepStrictEqual(s.usherWeeks[1].ushers, ['안1', '안2'], '순번은 소모되지 않는다');
});

/* ---------- 현관안내는 그 주 수요백업·토요백업과 겹치지 않는다 ---------- */

const USH_CFG = {
  anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6],
  satDows: [6], backupDows: [3, 6]
};

test('그 주 기도 백업으로 선 사람은 현관안내에 세우지 않는다', () => {
  const rot = { sermon: ['가'], backup: ['안1'], usher: ['안1', '안2', '안3', '안4', '안5'] };
  const s = R.ceBuildSchedule(USH_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['안1']);
  assert.deepStrictEqual(s.byIso['2026-09-05'].backups, ['안1']);
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안2', '안3']);
  assert.ok(s.usherWeeks[0].ushers.indexOf('안1') < 0);
});



test('그 주 기도 백업 두 사람 모두 현관안내에서 빠진다', () => {
  const rot = { sermon: ['가'], backup: ['안1', '안2'], usher: ['안1', '안2', '안3', '안4', '안5'] };
  const s = R.ceBuildSchedule(USH_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안3', '안4']);
  assert.deepStrictEqual(s.usherWeeks[0].busy, ['안1', '안2']);
});

test('겹쳐서 건너뛴 사람의 차례는 다음 주에 그대로 돌아온다', () => {
  const rot = {
    sermon: ['가'],
    backup: ['안1', '안2', '안3', '안4'],
    usher: ['안1', '안2', '안3', '안4', '안5']
  };
  const s = R.ceBuildSchedule(USH_CFG, rot, [], '2026-09-19');
  // 1주차 기도 백업 안1·안2 -> 둘을 건너뛰고 안3·안4
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['안1', '안2']);
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안3', '안4']);
  // 2주차 기도 백업 안3·안4 -> 건너뛰었던 안1·안2 가 먼저 선다
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, ['안3', '안4']);
  assert.deepStrictEqual(s.usherWeeks[1].ushers, ['안1', '안2']);
  // 3주차 기도 백업 안1·안2 -> 차례대로 안5, 그리고 안3 (안1·안2 는 건너뛰어 다음 주에 먼저)
  assert.deepStrictEqual(s.usherWeeks[2].ushers, ['안5', '안3']);
});

test('겹침을 빼고 나면 두 명이 안 되는 경우 있는 사람만 세우고 알려 준다', () => {
  const rot = { sermon: ['가'], backup: ['안1', '안2'], usher: ['안1', '안2', '안3'] };
  const s = R.ceBuildSchedule(USH_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안3']);
  assert.strictEqual(s.usherWeeks[0].gapUsher, true);
});

test('현관안내 전원이 그 주 백업과 겹치면 빈칸으로 두고 알려 준다', () => {
  const rot = { sermon: ['가'], backup: ['안1', '안2'], usher: ['안1', '안2'] };
  const s = R.ceBuildSchedule(USH_CFG, rot, [], '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, []);
  assert.strictEqual(s.usherWeeks[0].gapUsher, true);
});

test('겹침 규칙이 들어가도 달마다 따로 계산한 결과가 서로 같다', () => {
  const rot = {
    sermon: ['가', '나', '다'],
    satSermon: ['강'],
    backup: ['안1', '안2', '안3'],
    usher: ['안1', '안2', '안3', '안4', '안5', '안6', '안7']
  };
  const seen = {};
  [[2026, 9], [2026, 10], [2026, 11], [2026, 12]].forEach(ym => {
    const g = R.ceMonthGrid(ym[0], ym[1]);
    const s = R.ceBuildSchedule(USH_CFG, rot, [], g.endIso);
    s.usherWeeks.forEach(w => {
      if (seen[w.iso]) {
        assert.deepStrictEqual(w.ushers, seen[w.iso], w.iso + ' 의 현관안내가 달마다 다르다');
      }
      seen[w.iso] = w.ushers.slice();
    });
  });
});

test('현관안내 예외자와 백업 겹침이 함께 걸려도 된다', () => {
  const rot = {
    sermon: ['가'],
    backup: ['안1'],
    usher: ['안1', '안2', '안3', '안4', '안5']
  };
  const ex = [{ name: '안2', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(USH_CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, ['안3', '안4']);
});

test('그 주의 시작(월요일) 을 구한다', () => {
  assert.strictEqual(R.ceWeekStart('2026-09-02'), '2026-08-31');   // 수
  assert.strictEqual(R.ceWeekStart('2026-09-05'), '2026-08-31');   // 토
  assert.strictEqual(R.ceWeekStart('2026-08-31'), '2026-08-31');   // 월
  assert.strictEqual(R.ceWeekStart('2026-09-07'), '2026-09-07');
});

test('cePickNext 에 막을 사람을 넘길 수 있다', () => {
  const list = ['가', '나', '다'];
  const open = R.cePickNext(list, 0, '2026-09-01', R.CE_ROLE.ALL, []);
  assert.strictEqual(open.name, '가');
  const blocked = R.cePickNext(list, 0, '2026-09-01', R.CE_ROLE.ALL, [], ['가']);
  assert.strictEqual(blocked.name, '나');
  assert.strictEqual(blocked.ptr, 2, '막힌 사람의 차례는 소모되지 않는다');
  const allBlocked = R.cePickNext(list, 0, '2026-09-01', R.CE_ROLE.ALL, [], ['가', '나', '다']);
  assert.strictEqual(allBlocked.name, '');
  assert.strictEqual(allBlocked.ptr, 0);
});

test('현관안내 역할 이름 파싱', () => {
  assert.strictEqual(R.ceNormalizeRole('현관안내'), R.CE_ROLE.USHER);
  assert.strictEqual(R.ceNormalizeRole('안내'), R.CE_ROLE.USHER);
});

test('수요백업·토요백업 이름으로도 역할을 알아본다', () => {
  assert.strictEqual(R.ceNormalizeRole('수요백업'), R.CE_ROLE.BACKUP);
  assert.strictEqual(R.ceNormalizeRole('토요백업'), R.CE_ROLE.BACKUP);
  assert.strictEqual(R.CE_ROLE.DOOR, undefined);
  assert.strictEqual(R.CE_ROLE.PRAISE, undefined);
});

/* ---------- 계산 구간이 그 달에 휘둘리지 않는다 ---------- */

test('격자보다 한 달 더 계산할 구간을 함께 알려 준다', () => {
  assert.strictEqual(R.ceMonthGrid(2026, 9).buildEndIso, '2026-10-31');
  assert.strictEqual(R.ceMonthGrid(2026, 11).buildEndIso, '2026-12-31');
  assert.strictEqual(R.ceMonthGrid(2026, 12).buildEndIso, '2027-01-31');   // 해를 넘긴다
  assert.strictEqual(R.ceMonthGrid(2028, 1).buildEndIso, '2028-02-29');    // 윤년
});

test('현관안내는 그 주 설교자와는 겹쳐도 된다 (기도 백업과만 피한다)', () => {
  const cfg = { anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6], satDows: [6], backupDows: [3, 6] };
  // 설교 명단과 현관안내 명단이 같은 사람들 - 그 주 설교자여도 현관안내에 그대로 선다
  const rot = { sermon: ['가', '나', '다', '라', '마', '바', '사'], satSermon: ['토'],
    backup: ['백1', '백2'], usher: ['가', '나'] };
  const s = R.ceBuildSchedule(cfg, rot, [], '2026-09-30');
  const wk = s.usherWeeks.filter(w => w.iso === '2026-09-02')[0];
  assert.deepStrictEqual(wk.ushers, ['가', '나']);
  const preachers = s.dawnDays.filter(d => R.ceWeekStart(d.iso) === '2026-08-31').map(d => d.preacher);
  assert.ok(preachers.indexOf('가') >= 0 && preachers.indexOf('나') >= 0, preachers.join(','));
  // 기도 백업과는 여전히 겹치지 않는다
  const rot2 = Object.assign({}, rot, { usher: ['백1', '가', '백2', '나'] });
  const s2 = R.ceBuildSchedule(cfg, rot2, [], '2026-09-30');
  s2.usherWeeks.forEach(w => {
    const b = s2.backupDays.filter(d => R.ceWeekStart(d.iso) === R.ceWeekStart(w.iso))
      .reduce((a, d) => a.concat(d.backups), []);
    w.ushers.forEach(n => assert.ok(b.indexOf(n) < 0, w.iso + ' ' + n));
  });
});

/* ---------- 같은 요일 설교: 월요일 1번, 다른 요일 2번까지 ---------- */

const DOW_CFG = {
  anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6],
  satDows: [6], backupDows: [3, 6]
};

/** 평일 한 칸 */
function wd(iso, dow, preacher) {
  return { iso: iso, dow: dow, preacher: preacher, swapGroup: 'week' };
}
const fix = (days, ex) => R.ceEnforceSameDowLimit(days, 'preacher', R.CE_ROLE.SERMON, ex || []);

test('같은 요일 한도: 월요일 1번, 다른 요일 2번', () => {
  assert.strictEqual(R.ceSameDowMax(1), 1);
  [2, 3, 4, 5].forEach(d => assert.strictEqual(R.ceSameDowMax(d), 2, '요일 ' + d));
  assert.strictEqual(R.ceSameDowLimitText(), '월요일 1번, 다른 요일 2번');
});

test('한도 안이면 그대로 둔다 (화요일 두 번은 괜찮다)', () => {
  const days = [
    wd('2026-09-07', 1, '가'), wd('2026-09-08', 2, '나'),
    wd('2026-09-14', 1, '다'), wd('2026-09-15', 2, '나')
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '나', '다', '나']);
  days.forEach(d => assert.strictEqual(d.dowNoteSermon, undefined));
});

test('월요일 두 번째는 다음 날과 바꾼다', () => {
  const days = [
    wd('2026-09-07', 1, '가'), wd('2026-09-08', 2, '나'),
    wd('2026-09-14', 1, '가'),          // 월요일 두 번째
    wd('2026-09-15', 2, '다')           // 다음 날
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '나', '다', '가']);
  assert.strictEqual(days[2].dowNoteSermon, '가 님 월요일 설교가 두 번째라 2026-09-15 다 님과 순서 바꿈');
  assert.strictEqual(days[2].dowSkipSermon, undefined, '다음 날과 바꿨으면 이유를 따로 달지 않는다');
  assert.ok(days[3].dowNoteSermon.indexOf('2026-09-14') === 0, days[3].dowNoteSermon);
});

test('다른 요일은 세 번째에 다음 날과 바꾼다', () => {
  const days = [
    wd('2026-09-01', 2, '가'), wd('2026-09-08', 2, '가'),
    wd('2026-09-15', 2, '가'),          // 화요일 세 번째
    wd('2026-09-16', 3, '나')
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '가', '나', '가']);
  assert.ok(days[2].dowNoteSermon.indexOf('가 님 화요일 설교가 세 번째라') === 0, days[2].dowNoteSermon);
});

test('금요일이면 토요일을 건너 다음 월요일과 바꾼다', () => {
  const days = [
    wd('2026-09-04', 5, '가'), wd('2026-09-11', 5, '가'),
    wd('2026-09-18', 5, '가'),          // 금요일 세 번째
    { iso: '2026-09-19', dow: 6, preacher: '토', swapGroup: 'sat' },
    wd('2026-09-21', 1, '다')
  ];
  fix(days);
  assert.strictEqual(days[2].preacher, '다');
  assert.strictEqual(days[3].preacher, '토', '토요일은 따로 돈다');
  assert.strictEqual(days[4].preacher, '가');
});

test('같은 요일끼리는 바꾸지 않는다', () => {
  const days = [wd('2026-09-07', 1, '가'), wd('2026-09-14', 1, '가'), wd('2026-09-21', 1, '나')];
  fix(days);
  assert.strictEqual(days[1].preacher, '가', '월요일끼리 바꿔도 뜻이 없다');
  assert.ok(days[1].dowWarnSermon.indexOf('2번 이상') > 0, days[1].dowWarnSermon);
});

test('다음 날과 먼저 바꾸고, 그래서 다음 날이 넘치면 또 그다음 날과 바꾼다', () => {
  const days = [
    wd('2026-09-01', 2, '가'), wd('2026-09-08', 2, '가'),   // '가' 는 이미 화요일 두 번
    wd('2026-09-14', 1, '가'),          // 월요일... 은 처음이지만
    wd('2026-09-21', 1, '가'),          // 월요일 두 번째 → 다음 날(9/22)과 바꾼다
    wd('2026-09-22', 2, '나'),          // 옮겨 온 '가' 가 화요일 세 번째 → 다시 다음 날과
    wd('2026-09-23', 3, '다')
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '가', '가', '나', '다', '가']);
  assert.ok(days[4].dowNoteSermon.indexOf('2026-09-21') === 0 &&
    days[4].dowNoteSermon.indexOf('2026-09-23') > 0, days[4].dowNoteSermon);
});

test('다다음 날보다 다음 날이 먼저다', () => {
  const days = [
    wd('2026-09-07', 1, '가'), wd('2026-09-14', 1, '가'),
    wd('2026-09-15', 2, '나'), wd('2026-09-16', 3, '다')
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '나', '가', '다']);
});

test('데려오는 사람이 이 요일에서 넘치면 다음 날은 못 쓰고, 그다음으로 가까운 날과 바꾼다', () => {
  const days = [
    wd('2026-09-07', 1, '나'),          // '나' 는 이미 월요일에 한 번
    wd('2026-09-14', 1, '가'),
    wd('2026-09-21', 1, '가'),          // '가' 월요일 두 번째
    wd('2026-09-22', 2, '나'),          // '나' 를 월요일로 데려오면 '나' 가 넘친다 → 못 쓴다
    wd('2026-09-23', 3, '다')           // 그래서 여기와 바꾼다
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['나', '가', '다', '나', '가']);
  // 다음 날(9/22)을 건너뛴 이유가 메모와 안내용 칸에 남는다
  const why = '다음 날(9/22) 나 님은 이미 9/7 월요일에 서서 월요일로 옮기면 두 번째가 됨';
  assert.ok(days[2].dowNoteSermon.indexOf('(' + why + ')') > 0, days[2].dowNoteSermon);
  assert.strictEqual(days[2].dowSkipSermon, '9/23 과 바꿈 — ' + why);
});

test('다음 날을 못 쓴 이유: 휴가', () => {
  const days = [
    wd('2026-09-07', 1, '가'), wd('2026-09-14', 1, '가'),
    wd('2026-09-15', 2, '나'), wd('2026-09-16', 3, '다')
  ];
  fix(days, [{ name: '나', start: '2026-09-14', end: '2026-09-14', role: R.CE_ROLE.ALL }]);
  assert.strictEqual(days[1].dowSkipSermon, '9/16 과 바꿈 — 다음 날(9/15) 나 님이 9/14 에 빠지는 날이라');
  const days2 = [
    wd('2026-09-07', 1, '가'), wd('2026-09-14', 1, '가'),
    wd('2026-09-15', 2, '나'), wd('2026-09-16', 3, '다')
  ];
  fix(days2, [{ name: '가', start: '2026-09-15', end: '2026-09-15', role: R.CE_ROLE.ALL }]);
  assert.strictEqual(days2[1].dowSkipSermon, '9/16 과 바꿈 — 가 님이 다음 날(9/15) 에 빠지는 날이라');
});

test('다음 날을 못 쓴 이유: 그 달 마지막 평일', () => {
  const days = [wd('2026-09-02', 3, '나'), wd('2026-09-21', 1, '가'), wd('2026-09-28', 1, '가')];
  fix(days);
  assert.strictEqual(days[2].dowSkipSermon, '9/2 과 바꿈 — 그 달 마지막 평일이라 다음 날이 없어');
});

test('다음 날을 못 쓴 이유: 화~금은 두 번 선 날을 모두 적는다', () => {
  const days = [
    wd('2026-09-01', 2, '나'), wd('2026-09-02', 3, '다'),
    wd('2026-09-08', 2, '나'),          // '나' 는 화요일 두 번
    wd('2026-09-15', 2, '가'), wd('2026-09-22', 2, '가'),
    wd('2026-09-29', 2, '가'),          // '가' 화요일 세 번째
    wd('2026-09-30', 3, '나')           // '나' 를 화요일로 데려오면 세 번째 → 못 쓴다
  ];
  fix(days);
  assert.strictEqual(days[5].preacher, '다', '앞쪽 9/2 와 바꾼다');
  assert.strictEqual(days[5].dowSkipSermon,
    '9/2 과 바꿈 — 다음 날(9/30) 나 님은 이미 9/1, 9/8 화요일에 서서 화요일로 옮기면 세 번째가 됨');
});

test('바꿀 상대를 못 찾으면 경고에도 다음 날을 못 쓴 이유를 적는다', () => {
  const days = [wd('2026-09-21', 1, '가'), wd('2026-09-28', 1, '가'), wd('2026-10-01', 4, '나')];
  fix(days);
  assert.ok(days[1].dowWarnSermon.indexOf('그 달 마지막 평일이라') > 0, days[1].dowWarnSermon);
});

test('그날 휴가인 사람은 데려오지 않는다', () => {
  const days = [
    wd('2026-09-07', 1, '가'), wd('2026-09-14', 1, '가'),
    wd('2026-09-15', 2, '나'), wd('2026-09-16', 3, '다')
  ];
  fix(days, [{ name: '나', start: '2026-09-14', end: '2026-09-14', role: R.CE_ROLE.ALL }]);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '다', '나', '가']);
});

test('뒤가 막히면 앞쪽에서도 찾는다', () => {
  const days = [
    wd('2026-09-02', 3, '나'),
    wd('2026-09-21', 1, '가'),
    wd('2026-09-28', 1, '가')           // 월요일 두 번째인데 뒤에 평일이 없다
  ];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '가', '나']);
});

test('달을 넘기면서까지 찾지는 않는다', () => {
  const days = [wd('2026-09-21', 1, '가'), wd('2026-09-28', 1, '가'), wd('2026-10-01', 4, '나')];
  fix(days);
  assert.strictEqual(days[1].preacher, '가');
  assert.strictEqual(days[2].preacher, '나', '다음 달은 건드리지 않는다');
  assert.ok(days[1].dowWarnSermon);
});

test('달이 바뀌면 횟수를 다시 센다', () => {
  const days = [wd('2026-09-28', 1, '가'), wd('2026-10-05', 1, '가')];
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '가']);
  days.forEach(d => assert.strictEqual(d.dowNoteSermon, undefined));
});

test('토요일과 휴일은 이 규칙에서 뺀다', () => {
  const days = [
    ...['2026-09-05', '2026-09-12', '2026-09-19', '2026-09-26'].map(iso =>
      ({ iso: iso, dow: 6, preacher: '강', swapGroup: 'sat' })),
    { iso: '2026-09-07', dow: 1, preacher: '휴설', swapGroup: 'holiday' },
    { iso: '2026-09-14', dow: 1, preacher: '휴설', swapGroup: 'holiday' }
  ];
  fix(days);
  days.forEach(d => {
    assert.strictEqual(d.dowNoteSermon, undefined, d.iso + ' 를 건드렸다');
    assert.strictEqual(d.dowWarnSermon, undefined, d.iso + ' 에 경고를 남겼다');
  });
});

test('배정 전체에서 월요일 1번, 다른 요일 2번을 넘지 않는다', () => {
  [['설1', '설2', '설3', '설4', '설5'],
   ['김혜성', '이광현', '백주은', '이민희', '최세영', '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영']]
    .forEach(sermon => {
      for (let m = 9; m <= 12; m++) {
        const g = R.ceMonthGrid(2026, m);
        const s = R.ceBuildSchedule(DOW_CFG, { sermon: sermon, satSermon: ['토설'] }, [], g.buildEndIso);
        const ym = '2026-' + String(m).padStart(2, '0');
        const count = {};
        s.dawnDays.filter(d => d.iso.slice(0, 7) === ym && d.swapGroup === 'week').forEach(d => {
          assert.strictEqual(d.dowWarnSermon, undefined, d.iso + ' ' + d.dowWarnSermon);
          const k = d.dow + '/' + d.preacher;
          count[k] = (count[k] || 0) + 1;
          assert.ok(count[k] <= R.ceSameDowMax(d.dow),
            ym + ' ' + R.CE_DOW_NAMES[d.dow] + '요일 ' + d.preacher + ' 가 ' + count[k] + '번');
        });
      }
    });
});

test('같은 요일 규칙으로 바꿔도 그 달에 서는 횟수는 그대로다', () => {
  const sermon = ['가', '나', '다', '라', '마'];
  const g = R.ceMonthGrid(2026, 9);
  const s = R.ceBuildSchedule(DOW_CFG, { sermon: sermon, satSermon: ['토설'] }, [], g.buildEndIso);
  const week = s.dawnDays.filter(d => d.iso.slice(0, 7) === '2026-09' && d.swapGroup === 'week');
  assert.ok(week.some(d => d.dowNoteSermon), '바꾼 자리가 있어야 한다');
  const n = {};
  week.forEach(d => { n[d.preacher] = (n[d.preacher] || 0) + 1; });
  const counts = Object.values(n);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, JSON.stringify(n));
});

/* ---------- 달마다 순번을 이어받기 ---------- */

test('지난달 마지막에 선 사람의 다음 사람부터 잇는다 (이름으로)', () => {
  const list = ['가', '나', '다', '라'];
  assert.strictEqual(list[R.ceStartAfterServed(list, ['가', '나'])], '다');
  assert.strictEqual(list[R.ceStartAfterServed(list, ['다', '라'])], '가', '끝에서는 처음으로');
  // 근거가 없으면 -1
  assert.strictEqual(R.ceStartAfterServed(list, []), -1);
  assert.strictEqual(R.ceStartAfterServed([], ['가']), -1);
  assert.strictEqual(R.ceStartAfterServed(list, ['모르는사람']), -1);
});

test('명단이 바뀌어도 이름을 찾아 잇는다', () => {
  // 지난달은 옛 명단 [가,나,다,라,마] 로 돌았고 '다' 가 마지막
  const served = ['가', '나', '다'];
  // 앞에 사람이 빠져 자리가 밀려도 '다' 다음은 '라'
  assert.strictEqual(['나', '다', '라', '마'][R.ceStartAfterServed(['나', '다', '라', '마'], served)], '라');
  // 앞에 사람이 새로 들어와도 '다' 다음은 '라'
  const grown = ['새', '가', '나', '다', '라', '마'];
  assert.strictEqual(grown[R.ceStartAfterServed(grown, served)], '라');
});

test('마지막에 선 사람이 명단에서 빠지면 원래 다음 차례가 잇는다', () => {
  // [가,나,다,라] 로 돌다가 '다' 가 마지막이었는데 '다' 를 뺐다 → '라'
  const now = ['가', '나', '라'];
  assert.strictEqual(now[R.ceStartAfterServed(now, ['가', '나', '다'])], '라');
});

test('같은 이름이 여럿이면 앞에 선 사람들로 실제 자리를 가린다', () => {
  const list = ['김혜성', '이광현', '백주은', '이민희', '최세영',
    '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영'];
  // 최세영은 4번과 10번 두 곳. 앞에 선 사람을 거슬러 보면 갈린다
  const a = R.ceStartAfterServed(list, ['박소영', '이광현', '백주은', '이민희', '최세영']);
  const b = R.ceStartAfterServed(list, ['김혜성', '이광현', '백주은', '이민희', '최세영']);
  assert.strictEqual(a, 0, '10번 최세영 다음 → 0번 김혜성');
  assert.strictEqual(b, 5, '4번 최세영 다음 → 5번 김혜성');
  assert.strictEqual(list[a + 1], '이광현');
  assert.strictEqual(list[b + 1], '박소영', '같은 김혜성이라도 그 다음이 다르다');
});

test('휴가로 한두 사람 건너뛰어도 자리를 찾는다', () => {
  const list = ['김혜성', '이광현', '백주은', '이민희', '최세영',
    '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영'];
  // 박소영 다음 이광현이 휴가라 건너뛰고 백주은·이민희·최세영이 섰다
  const at = R.ceStartAfterServed(list, ['김혜성', '박소영', '백주은', '이민희', '최세영']);
  assert.strictEqual(at, 0, '10번 최세영으로 알아본다');
});

test('11월 마지막이 박소영이면 12월은 이광현부터, 같은 이름이 둘인 명단의 끝 사람이면 맨 앞부터', () => {
  // 바뀐 명단
  const sermon = ['김혜성', '이광현', '백주은', '이민희', '최세영',
    '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영'];
  const other = ['이광현', '최세영', '이민희', '백주은', '이다혜', '김혜성',
    '이광현', '최세영', '이민희', '백주은', '박소영', '김혜성'];
  // 11월은 옛 명단으로 돌았습니다 (김진혁이 있던 때)
  const novSermon = ['김진혁', '김혜성', '이광현', '백주은', '이민희', '최세영', '김진혁', '김혜성', '박소영'];
  const novOther = ['이다혜', '김혜성', '김진혁', '이광현', '최세영', '이민희', '백주은', '박소영', '김혜성'];
  const s = R.ceStartAfterServed(sermon, novSermon);
  const b = R.ceStartAfterServed(other, novOther);
  assert.strictEqual(sermon[s], '이광현');
  assert.strictEqual(other[b], '이광현');
  // 그 다음도 명단 순서 그대로
  assert.deepStrictEqual([1, 2, 3].map(k => sermon[(s + k) % sermon.length]), ['백주은', '이민희', '최세영']);
  assert.deepStrictEqual([1, 2, 3].map(k => other[(b + k) % other.length]), ['최세영', '이민희', '백주은']);
});

test('달이 시작할 때의 자리를 달마다 적어 둔다', () => {
  const cfg = { anchor: '2026-09-02', dawnDows: [1,2,3,4,5,6], satDows: [6], backupDows: [3, 6] };
  const rot = { sermon: ['가', '나', '다', '라', '마'] };
  const s = R.ceBuildSchedule(cfg, rot, [], R.ceMonthGrid(2026, 11).buildEndIso);
  const months = Object.keys(s.monthStart).sort();
  assert.deepStrictEqual(months, ['2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepStrictEqual(s.monthStart['2026-09'].sermon, { idx: 0, last: '' });
  // 그 달 첫날 직전에 선 사람과 다음 차례가 적힌다
  const oct = s.monthStart['2026-10'].sermon;
  assert.ok(oct.last, '마지막 사람이 적혀야 한다');
  assert.strictEqual(rot.sermon[(oct.idx - 1 + 5) % 5], oct.last);
});

test('적어 둔 자리가 있으면 그 달은 거기서 다시 시작한다', () => {
  const cfg = { anchor: '2026-09-02', dawnDows: [1,2,3,4,5,6], satDows: [6], backupDows: [3, 6] };
  const rot = { sermon: ['가', '나', '다', '라', '마'] };
  const end = R.ceMonthGrid(2026, 11).buildEndIso;

  const plain = R.ceBuildSchedule(cfg, rot, [], end);
  const forced = R.ceBuildSchedule(cfg, rot, [], end, { '2026-11': { sermon: 0 } });
  assert.notStrictEqual(plain.byIso['2026-11-02'].preacher, undefined);
  assert.strictEqual(forced.byIso['2026-11-02'].preacher, '가', '적어 둔 자리에서 시작한다');
  // 그 앞 달은 그대로다
  assert.strictEqual(forced.byIso['2026-10-01'].preacher, plain.byIso['2026-10-01'].preacher);
});

test('적어 둔 자리가 없는 달은 그냥 이어서 돈다', () => {
  const cfg = { anchor: '2026-09-02', dawnDows: [1,2,3,4,5,6], satDows: [6], backupDows: [3, 6] };
  const rot = { sermon: ['가', '나', '다'] };
  const end = R.ceMonthGrid(2026, 10).buildEndIso;
  const a = R.ceBuildSchedule(cfg, rot, [], end);
  const b = R.ceBuildSchedule(cfg, rot, [], end, {});
  assert.deepStrictEqual(Object.keys(b.byIso).map(k => b.byIso[k].preacher),
    Object.keys(a.byIso).map(k => a.byIso[k].preacher));
});


test('현관안내도 시트에서 읽은 그 달 시작 순번을 쓴다', () => {
  const cfg = { anchor: '2026-09-28', dawnDows: [1, 2, 3, 4, 5, 6], backupDows: [3, 6], usherDows: [3, 6] };
  const rot = { sermon: ['가'], backup: [], usher: ['A', 'B', 'C', 'D', 'E'] };
  const s = R.ceBuildSchedule(cfg, rot, [], '2026-11-30', { '2026-11': { usher: 3 } });
  const novWeek = s.usherWeeks.find(w => w.iso.slice(0, 7) === '2026-11');
  assert.deepStrictEqual(novWeek.ushers, ['D', 'E']);
  assert.strictEqual(s.monthStart['2026-11'].usher.idx, 3);
});

/* ---------- (하프) - 두 바퀴에 한 번만 ---------- */

test('(하프) 가 없으면 명단은 적은 그대로다', () => {
  assert.deepStrictEqual(R.ceExpandHalf(['가', '나', '다']), ['가', '나', '다']);
  assert.deepStrictEqual(R.ceExpandHalf([]), []);
});

test('(하프) 인 사람은 두 바퀴 중 첫 바퀴에만 든다', () => {
  assert.deepStrictEqual(R.ceExpandHalf(['가', '나(하프)', '다']), ['가', '나', '다', '가', '다']);
});

test('(하프) 는 모두 첫째 바퀴에 서고 둘째 바퀴에 쉰다', () => {
  assert.deepStrictEqual(R.ceExpandHalf(['가', '나(하프)', '다', '라(하프)']),
    ['가', '나', '다', '라', '가', '다']);
  assert.deepStrictEqual(R.ceExpandHalf(['나(하프)', '라(하프)', '가']),
    ['나', '라', '가', '가']);
});

test("'(하프)' 표기는 띄어쓰기·전각 괄호·half 도 받는다", () => {
  ['나(하프)', '나 (하프)', '나（하프）', '나( 하프 )', '나(half)', '나(Half)'].forEach(raw => {
    assert.deepStrictEqual(R.ceParseRosterName(raw), { name: '나', half: true }, raw);
  });
  assert.deepStrictEqual(R.ceParseRosterName('하프'), { name: '하프', half: false });
  assert.deepStrictEqual(R.ceParseRosterName('홍길동'), { name: '홍길동', half: false });
});

test('(하프) 인 사람은 배정에서도 두 바퀴에 한 번만 선다', () => {
  const cfg = { anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5], doorDows: [3] };
  const rot = { sermon: R.ceExpandHalf(['가', '나(하프)', '다']) };
  const s = R.ceBuildSchedule(cfg, rot, [], '2026-09-11');
  // 8/31 ~ 9/11 평일 10일: 가 나 다 | 가 다 | 가 나 다 | 가 다
  // (같은 요일 규칙으로 자리는 바뀔 수 있지만, 그 달 안에서 맞바꾸므로 횟수는 그대로입니다)
  const n = {};
  s.dawnDays.forEach(d => { n[d.preacher] = (n[d.preacher] || 0) + 1; });
  assert.deepStrictEqual(n, { 가: 4, 나: 2, 다: 4 });
  // 같은 요일 규칙을 걸지 않은 순서 그대로는 이렇게 돈다
  const order = [];
  for (let i = 0; i < 10; i++) order.push(rot.sermon[i % rot.sermon.length]);
  assert.deepStrictEqual(order, ['가', '나', '다', '가', '다', '가', '나', '다', '가', '다']);
});

test('(하프) 인 사람이 그날 빠지면 다음 사람이 서고, 그 바퀴 자리는 넘어간다', () => {
  const cfg = { anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5], doorDows: [3] };
  const rot = { sermon: R.ceExpandHalf(['가', '나(하프)', '다']) };
  const ex = [{ name: '나', start: '2026-09-01', end: '2026-09-01', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(cfg, rot, ex, '2026-09-04');
  assert.deepStrictEqual(s.dawnDays.map(d => d.preacher), ['가', '다', '가', '다', '가']);
});

test('(하프) 가 있는 명단도 지난달 마지막 사람을 보고 어느 바퀴인지 알아낸다', () => {
  const list = R.ceExpandHalf(['가', '나(하프)', '다']);      // 가 나 다 가 다
  // 첫 바퀴 끝(가 나 다) 다음은 둘째 바퀴의 가
  assert.strictEqual(R.ceStartAfterServed(list, ['다', '가', '나', '다']), 3);
  // 둘째 바퀴 끝(가 다) 다음은 첫 바퀴의 가, 그 다음이 나
  assert.strictEqual(R.ceStartAfterServed(list, ['나', '다', '가', '다']), 0);
});

test('현관안내는 그 주 토요일에 빠지는 사람도 세우지 않는다', () => {
  const rot = { sermon: ['가', '나', '다', '라', '마', '바', '사'], backup: ['A', 'B', 'C', 'D'],
    usher: ['안1', '안2', '안3', '안4', '안5'] };
  const plainRun = R.ceBuildSchedule(CFG, rot, [], '2026-09-30');
  assert.deepStrictEqual(plainRun.byIso['2026-09-02'].ushers, ['안1', '안2'], '전제: 첫 주는 안1·안2');
  // 안1 이 9/5(토)에만 빠짐 -> 9/2 주 현관안내에서 빠지고 다음 사람이 서며, 안1 은 다음 주에 먼저 선다
  const ex = [{ name: '안1', start: '2026-09-05', end: '2026-09-05', role: 'ALL' }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-09-30');
  assert.deepStrictEqual(s.byIso['2026-09-02'].ushers, ['안2', '안3']);
  assert.deepStrictEqual(s.byIso['2026-09-09'].ushers, ['안1', '안4']);
  assert.deepStrictEqual(s.byIso['2026-09-16'].ushers, ['안5', '안1']);
  // 현관안내만 콕 집어도 같다
  const ex2 = [{ name: '안1', start: '2026-09-05', end: '2026-09-05', role: 'USHER' }];
  assert.deepStrictEqual(R.ceBuildSchedule(CFG, rot, ex2, '2026-09-30').byIso['2026-09-02'].ushers, ['안2', '안3']);
});

test('맞바꾼 메모에 상대 이름도 적는다', () => {
  const days = [
    { iso: '2026-09-07', dow: 1, preacher: '가', swapGroup: 'week' },
    { iso: '2026-09-14', dow: 1, preacher: '가', swapGroup: 'week' },
    { iso: '2026-09-15', dow: 2, preacher: 'Janet 박', swapGroup: 'week' }
  ];
  R.ceEnforceSameDowLimit(days, 'preacher', R.CE_ROLE.SERMON, []);
  assert.strictEqual(days[1].dowNoteSermon, '가 님 월요일 설교가 두 번째라 2026-09-15 Janet 박 님과 순서 바꿈');
});

/* ---------- 다시 만들 때 지난 날짜를 그대로 두기 ---------- */

test('그대로 두는 지난 날은 같은 요일이 넘쳐도 옮기지 않고, 뒤에서 그날과 바꾸지도 않는다', () => {
  const days = [
    wd('2026-09-07', 1, '가'), wd('2026-09-08', 2, '나'),
    wd('2026-09-14', 1, '가'),          // 월요일 두 번째지만 이미 지난 날
    wd('2026-09-15', 2, '다')
  ];
  days[0].locked = days[1].locked = days[2].locked = true;
  fix(days);
  assert.deepStrictEqual(days.map(d => d.preacher), ['가', '나', '가', '다']);
  days.forEach(d => assert.strictEqual(d.dowNoteSermon, undefined));

  const tail = [
    wd('2026-09-07', 1, '가'), wd('2026-09-08', 2, '다'),
    wd('2026-09-14', 1, '가')           // 넘침. 바꿀 상대는 앞쪽 지난 날뿐
  ];
  tail[0].locked = tail[1].locked = true;
  fix(tail);
  assert.deepStrictEqual(tail.map(d => d.preacher), ['가', '다', '가'], '지난 날과 바꾸면 안 된다');
  assert.ok(tail[2].dowWarnSermon, '못 바꿨다고 알려야 한다');
});

test('엔진: 고정한 날은 적힌 이름 그대로, 그 다음 날부터 주어진 자리에서 잇는다', () => {
  const rot = { sermon: ['가', '나', '다', '라'], backup: ['A', 'B', 'C', 'D'], usher: ['u1', 'u2', 'u3', 'u4'] };
  const plainRun = R.ceBuildSchedule(CFG, rot, [], '2026-09-12', null, { snapAt: '2026-09-04' });
  assert.deepStrictEqual(plainRun.dawnDays.slice(0, 4).map(d => d.preacher), ['가', '나', '다', '라']);
  assert.strictEqual(plainRun.ptrAt.sermon, 0, '9/4 에는 다시 맨 위 차례');
  assert.strictEqual(plainRun.ptrAt.usher, 2, '9/9 주 현관안내는 셋째 사람부터');

  const s = R.ceBuildSchedule(CFG, rot, [], '2026-09-12', null, {
    fixed: { from: '2026-09-01', cut: '2026-09-03',
      preacher: { '2026-09-01': '외부', '2026-09-02': '다', '2026-09-03': '가' },
      notes: { '2026-09-02': '손으로 바꿈' },
      backup: { '2026-08-31': ['D', 'C'] }, usher: { '2026-08-31': ['u4', 'u3'] } },
    resume: { iso: '2026-09-04', ptr: { sermon: 1, backup: 0, usher: 0 } }
  });
  assert.deepStrictEqual(s.dawnDays.slice(0, 6).map(d => d.preacher), ['가', '외부', '다', '가', '나', '다']);
  assert.strictEqual(s.byIso['2026-09-02'].dowNoteSermon, '손으로 바꿈');
  assert.strictEqual(s.byIso['2026-09-02'].locked, true);
  assert.strictEqual(s.byIso['2026-09-04'].locked, false);
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['D', 'C']);
  assert.deepStrictEqual(s.byIso['2026-09-05'].backups, ['D', 'C'], '그 주 토요일도 같은 두 사람');
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, ['A', 'B'], '다음 주는 주어진 자리부터');
  assert.deepStrictEqual(s.byIso['2026-09-02'].ushers, ['u4', 'u3']);
  assert.deepStrictEqual(s.byIso['2026-09-09'].ushers, ['u1', 'u2']);
});

test('리셋한 달 1일이 주 중간이면 그 주를 1일 앞뒤로 나눈다', () => {
  const c = Object.assign({}, CFG, { backupDows: [3, 6] });
  assert.strictEqual(R.ceRestartSplitWeek(Object.assign({}, c, { restartYm: '2026-10' })), '2026-09-28', '10/1 목요일');
  assert.strictEqual(R.ceRestartSplitWeek(Object.assign({}, c, { restartYm: '2026-08' })), '2026-07-27', '8/1 토요일');
  assert.strictEqual(R.ceRestartSplitWeek(Object.assign({}, c, { restartYm: '2026-07' })), '', '7/1 수요일 - 그 주가 통째로 7월');
  assert.strictEqual(R.ceRestartSplitWeek(Object.assign({}, c, { restartYm: '2026-11' })), '', '11/1 일요일');
  assert.strictEqual(R.ceRestartSplitWeek(Object.assign({}, c, { restartYm: '2026-12' })), '', '12/1 화요일');
  assert.strictEqual(R.ceRestartSplitWeek(c), '', '리셋 안 함');
});

test('엔진: 리셋한 달 1일부터의 기도 백업·현관안내는 그 주라도 맨 위부터 새로 뽑는다', () => {
  const c = Object.assign({}, CFG, { backupDows: [3, 6], restartYm: '2026-10' });
  const rot = { sermon: ['가', '나', '다'], backup: ['A', 'B', 'C', 'D', 'E'], usher: ['A', 'u2', 'B', 'u4', 'u5'] };
  const top = { sermon: 0, satSermon: 0, backup: 0, holidaySermon: 0, usher: 0 };
  const s = R.ceBuildSchedule(c, rot, [], '2026-10-10', { '2026-10': top });
  const sep30 = s.byIso['2026-09-30'].backups;
  assert.strictEqual(sep30.length, 2);
  assert.notDeepStrictEqual(sep30, ['A', 'B'], '전제: 9/30 은 9월 차례 그대로');
  assert.deepStrictEqual(s.byIso['2026-10-03'].backups, ['A', 'B'], '10/3 은 맨 위부터');
  assert.deepStrictEqual(s.byIso['2026-10-07'].backups, ['C', 'D'], '다음 주는 그 뒤');
  assert.deepStrictEqual(s.byIso['2026-10-03'].ushers, ['u2', 'u4'], '10/3 기도 백업(A, B)은 현관안내로 세우지 않는다');
  assert.ok(s.byIso['2026-09-30'].ushers.length === 2, '9/30 현관안내는 9월 몫으로 따로 있다');
  assert.deepStrictEqual(s.byIso['2026-10-07'].ushers, ['A', 'B'], '건너뛴 A, B 가 다음 주에 먼저');
  assert.strictEqual(s.backupDays.filter(d => d.split).map(d => d.iso).join(','), '2026-10-03');
});

test('기도 백업이 2주마다 같은 짝으로 돌아도 현관안내에서 한 사람만 계속 빠지지 않는다', () => {
  const c = { anchor: '2026-09-02', dawnDows: [1, 2, 3, 4, 5, 6], satDows: [6], backupDows: [3, 6], restartYm: '2027-01' };
  const rot = { sermon: ['가', '나', '다'], satSermon: ['토'],
    backup: ['이민희', '백주은', '김혜성', '이광현'],
    usher: ['이광현', '이민희', 'Janet 박', '김혜성', '백주은'] };
  const top = { sermon: 0, satSermon: 0, backup: 0, holidaySermon: 0, usher: 0 };
  const s = R.ceBuildSchedule(c, rot, [], '2027-12-31', { '2027-01': top });
  const count = {};
  s.usherWeeks.filter(w => w.iso >= '2027-01-01').forEach(w => {
    w.ushers.forEach(n => { count[n] = (count[n] || 0) + 1; });
    const busy = s.byIso[w.iso].backups;
    assert.ok(!w.ushers.some(n => busy.indexOf(n) >= 0), w.iso + ' 기도 백업과 겹침');
  });
  const n = Object.keys(count).map(k => count[k]);
  assert.strictEqual(n.length, 5, JSON.stringify(count));
  assert.ok(Math.max.apply(null, n) - Math.min.apply(null, n) <= 1, JSON.stringify(count));
});

test("'휴일(현관안내)' 를 토요일에만 적어도 그 주 현관안내를 비운다", () => {
  const rot = { sermon: ['가'], usher: ['안1', '안2', '안3'] };
  const ex = [{ name: '휴일', start: '2026-09-05', end: '2026-09-05', role: R.CE_ROLE.USHER }];
  const s = R.ceBuildSchedule(HOL_CFG, rot, ex, '2026-09-12');
  assert.deepStrictEqual(s.usherWeeks[0].ushers, []);
  assert.strictEqual(s.usherWeeks[0].offUsher, true);
  assert.deepStrictEqual(s.usherWeeks[1].ushers, ['안1', '안2'], '순번은 소모되지 않는다');
  assert.strictEqual(s.usherWeeks[1].offUsher, false);
});

test('리셋으로 나뉜 주 앞쪽(9/30) 두 사람은 1일부터의 날(10/3)에 빠지는 것으로 건너뛰지 않는다', () => {
  const c = Object.assign({}, CFG, { restartYm: '2026-10' });
  const rot = { sermon: ['S1', 'S2', 'S3'], backup: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8'] };
  const base = R.ceBuildSchedule(c, rot, [], '2026-10-31');
  const pair = base.byIso['2026-09-30'].backups;
  assert.strictEqual(pair.length, 2);
  const ex = [{ name: pair[0], start: '2026-10-03', end: '2026-10-03', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(c, rot, ex, '2026-10-31');
  assert.deepStrictEqual(s.byIso['2026-09-30'].backups, pair, '9/30 은 그대로');
  assert.ok(s.byIso['2026-10-03'].backups.indexOf(pair[0]) < 0, '10/3 에는 빠진다');
  const exWed = [{ name: pair[0], start: '2026-09-30', end: '2026-09-30', role: R.CE_ROLE.ALL }];
  assert.ok(R.ceBuildSchedule(c, rot, exWed, '2026-10-31').byIso['2026-09-30'].backups.indexOf(pair[0]) < 0,
    '9/30 에 빠지면 건너뛴다');
});

test('기도 백업에서 건너뛴 사람은 다음 주에 먼저 서지 않고, 명단이 돌아 차례가 올 때 선다', () => {
  const rot = { sermon: ['S1', 'S2', 'S3'], backup: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8'] };
  const ex = [{ name: 'B1', start: '2026-09-05', end: '2026-09-05', role: R.CE_ROLE.ALL }];
  const s = R.ceBuildSchedule(CFG, rot, ex, '2026-10-31');
  assert.deepStrictEqual(s.byIso['2026-09-02'].backups, ['B2', 'B3'], 'B1 은 첫 주를 건너뜀');
  assert.deepStrictEqual(s.byIso['2026-09-09'].backups, ['B4', 'B5'], '다음 주에 먼저 서지 않는다');
  assert.ok(s.byIso['2026-09-23'].backups.indexOf('B1') >= 0, '한 바퀴 돌아 차례가 오면 선다');
  const rules = require('fs').readFileSync(require('path').join(__dirname, '../src/Setup.gs'), 'utf8');
  const line = rules.split('\n').filter(l => l.indexOf("['기도 백업',") >= 0)[0];
  assert.ok(line && line.indexOf('다음 주에 먼저') < 0, '규칙 안내도 그렇게 적는다: ' + line);
});

console.log('\n' + passed + ' passed');
