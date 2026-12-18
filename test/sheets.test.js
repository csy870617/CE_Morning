/* 시트에 붙는 코드를 껍데기 시트 위에서 한 번 끝까지 돌려 봅니다.
   node test/sheets.test.js  */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeContext, apiStats } = require('./fakeSheets');

const FILES = ['Rotation.gs', 'Passages.gs', 'Sheets.gs', 'Calendar.gs', 'Render.gs', 'Setup.gs', 'Menu.gs'];

function load() {
  const made = makeContext();
  const { ss, globals } = made;
  const ctx = vm.createContext(globals);
  ctx.__dialogs = () => made.shownDialogs;
  ctx.__alerts = made.alerts;       // ui.alert 로 띄운 글
  ctx.__menus = made.menus;         // 상단 메뉴 구성
  ctx.__prompt = made.promptAnswer; // ui.prompt 에 돌려줄 답
  ctx.__confirm = made.confirmAnswer; // 예/아니요 창에 돌려줄 답
  ctx.__confirms = made.confirms;    // 예/아니요 창에 띄운 글
  ctx.__lock = made.lockState;       // 문서 잠금 상태
  FILES.forEach(f => {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'), ctx, { filename: f });
  });
  return { ctx, ss };
}

/* vm 안에서 만들어진 배열·객체는 프로토타입이 달라 deepStrictEqual 이 걸립니다. */
const plain = v => JSON.parse(JSON.stringify(v));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('  FAIL  ' + name + '\n        ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n        ') : e));
    process.exitCode = 1;
  }
}

/** 초기 설정 + 명단 입력까지 끝낸 시트를 만들어 돌려줍니다. */
function prepared(rotationColumns) {
  const { ctx, ss } = load();
  ctx.ceSetupAll();

  const settings = ss.getSheetByName('설정');
  for (let r = 1; r <= settings.getLastRow(); r++) {
    if (String(settings._get(r, 1)).trim() === '로테이션 시작일') settings._set(r, 2, '2026-08-31');
  }

  const rot = ss.getSheetByName('로테이션');
  const headers = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0];
  Object.keys(rotationColumns).forEach(header => {
    const col = headers.indexOf(header) + 1;
    assert.ok(col > 0, '머리글을 못 찾음: ' + header);
    rotationColumns[header].forEach((name, i) => rot._set(2 + i, col, name));
  });
  return { ctx, ss };
}

/**
 * 안내가 하나도 뜨지 않을 만큼 넉넉히 채운 명단.
 */
function fullRotations() {
  return {
    '설교': ['설1', '설2', '설3', '설4', '설5', '설6', '설7'],
    '토요설교': ['토설1', '토설2'],
    '기도 백업': ['백1', '백2', '백3'],
    '휴일(설교)': ['휴설1', '휴설2'],
    '현관안내': ['안1', '안2', '안3', '안4', '안5', '안6', '안7']
  };
}

/* 월별 표 한 주 블록: Date / 설교자 / 본문 / 빈 줄. 기도 백업은 I열, 현관안내는 J열 */
const BLK = 4;                   // 블록 줄 수 (주 사이 빈 줄 포함)
const PAS = 2;                   // 블록 안 본문 줄 (base + 2)
const BCOL = 9;                  // I열 - 기도백업(수,토)
const UCOL = 10;                 // J열 - 현관안내(수,토)
const blk = w => 3 + w * BLK;    // w번째(0부터) 주 블록의 Date 줄
const tableEnd = weeks => blk(weeks - 1) + PAS;   // 마지막 주 본문 줄 (그 아래 빈 줄 하나 뒤에 이름 체크 목록)

/** 그 주(블록 Date 줄 base)의 기도 백업 두 사람 */
function backupsAt(sh, base) {
  return [String(sh._get(base + 1, BCOL)), String(sh._get(base + 2, BCOL))];
}

/** 월별 시트에서 한 줄을 읽어 옵니다. base 는 그 주 블록의 Date 줄. */
function readRow(sheet, base, offset) {
  return sheet.getRange(base + offset, 2, 1, 6).getValues()[0].map(v => String(v));
}

test('초기 설정이 필요한 탭과 열을 모두 만든다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  ['설정', '로테이션', '달력(예외자)'].forEach(n => assert.ok(ss.getSheetByName(n), n + ' 탭이 없다'));
  const rot = ss.getSheetByName('로테이션');
  const headers = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0];
  assert.deepStrictEqual(plain(headers.slice(0, 5)), ['설교', '토요설교', '기도 백업', '휴일(설교)', '현관안내']);
  // 방송실도, 수·토를 나눈 기도 백업도 이제 없습니다
  ['방송', '토요방송', '휴일(백업)', '기도 백업(수)', '기도 백업(토)']
    .forEach(h => assert.ok(headers.indexOf(h) < 0, h + ' 열이 남았다'));
  // (하프) 안내가 머리글 메모와 안내 문구에 있다
  assert.ok(String(rot.notes.get('1,1')).indexOf('(하프)') >= 0, rot.notes.get('1,1'));
});

test('설정 탭에 새 항목이 다 들어간다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const cfg = ctx.ceReadConfig();
  assert.deepStrictEqual(plain(cfg.dawnDows), [1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(plain(cfg.satDows), [6]);
  assert.deepStrictEqual(plain(cfg.backupDows), [3, 6]);
  const set = ss.getSheetByName('설정');
  const keys = [];
  for (let r = 2; r <= set.getLastRow(); r++) if (set._get(r, 1)) keys.push(String(set._get(r, 1)));
  assert.deepStrictEqual(keys, ['로테이션 시작일', '새벽예배 요일', '토요 별도 요일', '기도 백업 요일', '처음부터 시작하는 달']);
  assert.strictEqual(String(set._get(6, 2)), '', '리셋할 달은 처음엔 비어 있다');
  assert.strictEqual(ctx.ceReadConfig().restartYm, '');
  assert.strictEqual(String(set._get(5, 2)), '수,토');
});

test('명단을 머리글 이름으로 읽는다 (열 순서를 바꿔도)', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const rot = ss.getSheetByName('로테이션');
  rot.clear();
  // 일부러 순서를 뒤집고 사이에 빈 열을 둡니다
  rot._set(1, 1, '기도백업'); rot._set(2, 1, '서집사'); rot._set(3, 1, '오권사');
  rot._set(1, 3, '설교'); rot._set(2, 3, '김목사'); rot._set(3, 3, '이목사');
  rot._set(1, 4, '방송실'); rot._set(2, 4, '정집사');     // 이제 없는 명단 - 읽지 않는다
  rot._set(1, 5, '토요찬양'); rot._set(2, 5, '임집사');   // 예전 토요일 쪽 명단 - 읽지 않는다
  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.sermon), ['김목사', '이목사']);
  assert.strictEqual(read.broadcast, undefined);
  assert.deepStrictEqual(plain(read.backup), ['서집사', '오권사']);
  assert.strictEqual(read.door, undefined);
  assert.strictEqual(read.praise, undefined);
  assert.strictEqual(read.oldSatBackup, undefined);
  assert.deepStrictEqual(plain(read.satSermon), []);
});

test('예전 3열짜리 로테이션 탭에 빠진 열을 덧붙인다', () => {
  const { ctx, ss } = load();
  const rot = ss.insertSheet('로테이션');
  rot._set(1, 1, '설교'); rot._set(2, 1, '김목사');
  rot._set(1, 2, '방송'); rot._set(2, 2, '정집사');
  rot._set(1, 3, '수요현관'); rot._set(2, 3, '오권사');

  const up = ctx.ceUpgradeRotation();
  assert.deepStrictEqual(plain(up.added), ['토요설교', '휴일(설교)', '현관안내']);
  assert.deepStrictEqual(plain(up.renamed), ['수요현관 → 기도 백업']);
  assert.strictEqual(rot.getRange(1, 3).getValue(), '기도 백업', '예전 머리글은 새 이름으로 바뀐다');

  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.sermon), ['김목사']);
  assert.deepStrictEqual(plain(read.backup), ['오권사'], '기존 수요현관이 다른 명단으로 잘못 읽히면 안 된다');
  assert.deepStrictEqual(plain(read.satSermon), []);
});

test('예전 머리글은 새 이름으로 바꾸고, 그냥 다르게 쓴 이름은 그대로 둔다', () => {
  const { ctx, ss } = load();
  const rot = ss.insertSheet('로테이션');
  rot._set(1, 1, '설교자'); rot._set(2, 1, '김목사');   // 변형 이름 - 그대로 둔다
  rot._set(1, 2, '수요백업'); rot._set(2, 2, '정집사'); // 예전 이름 - 바꾼다
  rot._set(1, 3, '수요현관'); rot._set(2, 3, '오권사'); // 더 예전 이름 - 같은 명단의 둘째 열
  rot._set(1, 4, '토요백업'); rot._set(2, 4, '서집사'); // 이제 안 쓰는 토요일 쪽 명단

  const up = ctx.ceUpgradeRotation();
  assert.deepStrictEqual(plain(up.renamed), ['수요백업 → 기도 백업']);
  assert.strictEqual(rot.getRange(1, 1).getValue(), '설교자', '쓰시던 이름은 건드리지 않는다');
  assert.strictEqual(rot.getRange(1, 2).getValue(), '기도 백업');
  const headers = [];
  for (let c = 1; c <= rot.getLastColumn(); c++) headers.push(String(rot.getRange(1, c).getValue()));
  assert.ok(headers.indexOf('수요현관') >= 0, '같은 명단의 둘째 열은 읽지 않으므로 건드리지 않는다: ' + headers);
  assert.ok(headers.indexOf('토요백업') < 0, '이제 안 쓰는 토요일 열은 지운다: ' + headers);
  assert.deepStrictEqual(plain(up.removed), ['[토요백업] 열(D열)']);

  // 적어 둔 이름은 그대로 읽힌다
  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.backup), ['정집사']);
});

test('머리글 메모를 최신 설명으로 맞춘다', () => {
  const { ctx, ss } = load();
  const rot = ss.insertSheet('로테이션');
  rot._set(1, 1, '설교'); rot._set(2, 1, '김목사');
  rot._set(1, 2, '수요현관'); rot._set(2, 2, '오권사');
  rot.notes.set('1,2', '수요저녁 백업 명단. 표 넷째 줄 수요일 칸에 들어갑니다.');  // 예전 메모

  ctx.ceUpgradeRotation();
  assert.ok(String(rot.notes.get('1,1')).indexOf('평일 새벽 설교자') >= 0, rot.notes.get('1,1'));
  assert.ok(String(rot.notes.get('1,2')).indexOf('겹쳐도') >= 0,
    '예전 메모가 최신 설명으로 바뀐다: ' + rot.notes.get('1,2'));
  // 새로 끼워 넣은 열에도 메모가 붙는다
  const cols = ctx.ceReadRotations()._columns;
  assert.ok(String(rot.notes.get('1,' + cols.usher)).indexOf('두 명씩') >= 0,
    rot.notes.get('1,' + cols.usher));
});

test('새 명단 열은 기존 명단 바로 옆에 들어간다 (안내 문구 뒤로 밀리지 않게)', () => {
  const { ctx, ss } = load();
  // 예전 버전이 만들던 모습 그대로: A~C 명단, E열에 안내 문구
  const rot = ss.insertSheet('로테이션');
  rot._set(1, 1, '설교'); rot._set(2, 1, '김목사');
  rot._set(1, 2, '방송'); rot._set(2, 2, '정집사');
  rot._set(1, 3, '수요현관'); rot._set(2, 3, '오권사');
  rot._set(1, 5, '2행부터 한 줄에 한 명씩, 설 순서대로 적으세요.');
  rot._set(2, 5, '위에서 아래로 돌아갑니다.');

  ctx.ceUpgradeRotation();

  const headers = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0];
  assert.deepStrictEqual(plain(headers.slice(0, 6)),
    ['설교', '방송', '기도 백업', '토요설교', '휴일(설교)', '현관안내']);
  // 안내 문구는 오른쪽으로 밀렸을 뿐 사라지지 않는다
  assert.ok(String(rot._get(1, 7)).indexOf('2행부터') === 0, '안내 문구가 보존되어야 한다');
  // 기존 이름도 그대로
  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.sermon), ['김목사']);
  assert.deepStrictEqual(plain(read.backup), ['오권사']);
});

test('토요 명단이 비어 있으면 평일 명단으로 돌았다고 알려 준다', () => {
  const { ctx } = prepared({ '설교': ['김목사', '이목사'] });
  const out = ctx.ceGenerateMonth(2026, 9);
  const joined = out.notes.join('\n');
  assert.ok(joined.indexOf('[토요설교]') >= 0, '토요설교 안내가 있어야 한다');
  assert.ok(joined.indexOf('[토요방송]') < 0, '없어진 방송 명단은 안내하지 않는다');
  assert.ok(joined.indexOf('[기도 백업] 열(C열)에 이름이 없습니다') >= 0, joined);
  assert.ok(joined.indexOf('기도 백업(') < 0, '수·토를 나눈 이름은 나오지 않는다');
});

test('명단을 다 채우면 안내가 사라진다', () => {
  const { ctx } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);          // 달력을 배정할 달로 맞춰 둔다
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.deepStrictEqual(plain(out.notes), []);
});

test("예전 '수요저녁 요일' 설정을 그대로 알아본다", () => {
  const { ctx, ss } = load();
  const set = ss.insertSheet('설정');
  set._set(1, 1, '항목'); set._set(1, 2, '값');
  set._set(2, 1, '로테이션 시작일'); set._set(2, 2, '2026-08-31');
  set._set(3, 1, '새벽예배 요일'); set._set(3, 2, '월,화,수,목,금,토');
  set._set(4, 1, '수요저녁 요일'); set._set(4, 2, '수');

  const cfg = ctx.ceReadConfig();
  assert.deepStrictEqual(plain(cfg.backupDows), [3, 6], '토요일 쪽은 없으니 기본값(토)과 합친다');

  const up = ctx.ceUpgradeSettings();
  assert.ok(up.added.indexOf('기도 백업 요일') < 0, '예전 이름이 있으면 새 이름을 또 만들지 않는다');
  assert.ok(up.added.indexOf('토요 별도 요일') >= 0);
  assert.strictEqual(set.getRange(4, 1).getValue(), '기도 백업 요일');
  assert.strictEqual(set.getRange(4, 2).getValue(), '수', '적혀 있던 값만 옮긴다');
  assert.ok(up.renamed.indexOf('수요저녁 요일 → 기도 백업 요일') >= 0, plain(up.renamed).join(', '));
});

test("예전 수·토 두 항목은 '기도 백업 요일' 한 줄로 합친다", () => {
  const { ctx, ss } = load();
  const set = ss.insertSheet('설정');
  set._set(1, 1, '항목'); set._set(1, 2, '값');
  set._set(2, 1, '로테이션 시작일'); set._set(2, 2, '2026-08-31');
  set._set(3, 1, '기도 백업(수) 요일'); set._set(3, 2, '수');
  set._set(4, 1, '기도 백업(토) 요일'); set._set(4, 2, '토');
  set._set(5, 1, '새벽예배 요일'); set._set(5, 2, '월,화,수,목,금,토');

  assert.deepStrictEqual(plain(ctx.ceReadConfig().backupDows), [3, 6]);

  const up = ctx.ceUpgradeSettings();
  assert.ok(up.added.indexOf('기도 백업 요일') < 0, '예전 이름이 있으면 새 이름을 또 만들지 않는다');
  assert.strictEqual(set.getRange(3, 1).getValue(), '기도 백업 요일');
  assert.strictEqual(set.getRange(3, 2).getValue(), '수,토', '두 항목의 요일을 합친다');
  assert.strictEqual(set.getRange(4, 1).getValue(), '새벽예배 요일', '필요 없어진 토요일 줄은 지운다');
  assert.ok(up.renamed.indexOf('기도 백업(수) 요일·기도 백업(토) 요일 → 기도 백업 요일') >= 0,
    plain(up.renamed).join(', '));
  assert.deepStrictEqual(plain(ctx.ceReadConfig().backupDows), [3, 6]);
  assert.deepStrictEqual(plain(ctx.ceReadConfig().dawnDows), [1, 2, 3, 4, 5, 6]);

  // 더 예전 이름(수요현관·토요찬양)도 같다
  const b = load();
  const s2 = b.ss.insertSheet('설정');
  s2._set(1, 1, '항목'); s2._set(2, 1, '로테이션 시작일'); s2._set(2, 2, '2026-08-31');
  s2._set(3, 1, '수요현관 요일'); s2._set(3, 2, '목');
  s2._set(4, 1, '토요찬양 요일'); s2._set(4, 2, '토');
  assert.deepStrictEqual(plain(b.ctx.ceReadConfig().backupDows), [4, 6]);
  b.ctx.ceUpgradeSettings();
  assert.strictEqual(s2.getRange(3, 2).getValue(), '목,토');
});

test('설정 설명은 코드가 바뀌면 다시 눌러 최신으로 맞춘다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const set = ss.getSheetByName('설정');

  // 설명 칸을 예전 문구로 되돌려 놓고
  let row = 0;
  for (let r = 1; r <= set.getLastRow(); r++) {
    if (String(set._get(r, 1)).trim() === '기도 백업 요일') row = r;
  }
  assert.ok(row > 0);
  set._set(row, 3, '수요저녁 현관 담당을 배정할 요일');
  const keep = set._get(row, 2);

  const up = ctx.ceUpgradeSettings();
  assert.ok(up.refreshed.indexOf('기도 백업 요일') >= 0, plain(up.refreshed).join(', '));
  assert.ok(String(set._get(row, 3)).indexOf('현관안내') >= 0, set._get(row, 3));
  assert.strictEqual(set._get(row, 2), keep, '값은 건드리지 않는다');
  assert.deepStrictEqual(plain(up.added), [], '없는 항목을 또 만들지 않는다');
});

test('고칠 게 없으면 아무것도 바뀌지 않았다고 한다', () => {
  const { ctx } = load();
  ctx.ceSetupAll();
  const up = ctx.ceUpgradeSettings();
  assert.deepStrictEqual(plain(up.added), []);
  assert.deepStrictEqual(plain(up.refreshed), []);
});

test('월별 표를 끝까지 그린다', () => {
  const { ctx, ss } = prepared(fullRotations());

  ctx.ceRenderCalendar(2026, 9);
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.strictEqual(out.sheetName, '2026-09');
  assert.deepStrictEqual(plain(out.warnings), []);

  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(sh.getRange(1, 1).getValue(), '2026년 9월 새벽 설교자 및 백업');
  assert.deepStrictEqual(plain(sh.getRange(2, 2, 1, 6).getValues()[0]), ['월', '화', '수', '목', '금', '토']);

  // 첫 주 블록: 3행 Date / 4행 설교자 / 5행 본문. 기도 백업은 I열, 현관안내는 J열
  assert.strictEqual(sh.getRange(3, 1).getValue(), 'Date');
  assert.strictEqual(sh.getRange(4, 1).getValue(), '설교자');
  assert.strictEqual(sh.getRange(5, 1).getValue(), '본문');
  // 6행은 주 사이를 띄우는 빈 줄
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(c => String(sh._get(6, c) || '')), ['', '', '', '', '', '', '', '', '', ''], '6행은 빈 줄');
  assert.strictEqual(sh.getRange(7, 1).getValue(), 'Date', '다음 블록은 7행부터');
  for (let r = 1; r <= 17; r++) {
    assert.ok(String(sh._get(r, 1)).indexOf('기도 백업') < 0, '날짜 칸에 기도 백업 줄이 남았다: ' + r);
  }
  for (let r = 1; r <= 30; r++) {
    assert.ok(String(sh._get(r, 1)).indexOf('방송') < 0, '방송실 줄이 남았다: ' + r);
  }
  assert.deepStrictEqual(plain(readRow(sh, 3, 0)), ['31', '1', '2', '3', '4', '5']);

  const preachers = readRow(sh, 3, 1);
  assert.deepStrictEqual(plain(preachers.slice(0, 5)), ['설1', '설2', '설3', '설4', '설5']);
  assert.strictEqual(preachers[5], '토설1', '토요일은 토요설교 명단');

  assert.deepStrictEqual(plain(readRow(sh, 3, PAS)), ['', '', '', '', '', ''], '2026년은 본문 배정표 전이라 비어 있다');
  // I열: 머리글 '기도백업(수,토)', 블록 Date 줄에 그 주 수·토 날짜, 아래 두 칸에 한 사람씩
  assert.strictEqual(String(sh._get(2, BCOL)), '기도백업(수,토)');
  assert.strictEqual(String(sh._get(3, BCOL)), '(2,5)');
  assert.deepStrictEqual(plain(backupsAt(sh, 3)), ['백1', '백2'], '한 칸에 한 사람');
  assert.strictEqual(String(sh._get(2, UCOL)), '현관안내(수,토)', '현관안내는 한 칸 오른쪽 J열');
  // 어느 칸에도 쉼표로 두 이름이 들어가지 않는다
  for (let r = 3; r < 20; r++) {
    for (let c = 2; c <= UCOL; c++) {
      if (String(sh._get(r, 1)) === 'Date' && c >= BCOL) continue;   // I·J열 Date 줄은 '(2, 5)' 같은 날짜
      assert.ok(String(sh._get(r, c)).indexOf(',') < 0, r + ',' + c + ' 칸에 이름이 둘');
    }
  }
});

/* ---------- 기도 백업: 한 주 두 사람이 수·토를 함께 ---------- */

/** 월별 시트의 주 블록마다 I열 기도 백업을 읽어 [수요일 두 사람, 토요일 두 사람] 으로 돌려줍니다.
 *  I열 머리 칸의 날짜에 그 요일이 없으면 그날은 빈 두 칸입니다. */
function backupPairs(sh) {
  const out = [];
  let base = 3;
  while (String(sh._get(base, 1)) === 'Date') {
    const days = String(sh._get(base, BCOL)).match(/\d+/g) || [];
    const names = backupsAt(sh, base);
    const on = col => days.indexOf(String(Number(sh._get(base, col)))) >= 0 ? names : ['', ''];
    out.push({ date: String(sh._get(base, 4)), label: String(sh._get(base, BCOL)), wed: on(4), sat: on(7) });
    base += BLK;
  }
  return out;
}

test('기도 백업은 한 주 두 사람이 수·토를 같이 맡고, 다음 주는 다음 두 사람', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const weeks = backupPairs(ss.getSheetByName('2026-09'));
  // 9/2, 9/9, 9/16, 9/23, 9/30 (9/30 주의 토요일 10/3 도 같은 두 사람)
  assert.deepStrictEqual(plain(weeks.map(w => w.wed)),
    [['백1', '백2'], ['백3', '백1'], ['백2', '백3'], ['백1', '백2'], ['백3', '백1']]);
  weeks.forEach(w => assert.deepStrictEqual(plain(w.sat), plain(w.wed), w.date + '일 주'));
});

test('달을 걸친 주(9/30·10/3)는 10월 표에서도 같은 두 사람이고, 10월 둘째 주부터 이어진다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  const oct = backupPairs(ss.getSheetByName('2026-10'));
  assert.strictEqual(oct[0].date, '30');
  assert.deepStrictEqual(plain(oct[0].wed), ['백3', '백1']);
  assert.deepStrictEqual(plain(oct[0].sat), ['백3', '백1'], '10/3 은 9월 마지막 주 두 사람');
  assert.deepStrictEqual(plain(oct[1].wed), ['백2', '백3'], '10/7 은 그다음 두 사람');
  assert.deepStrictEqual(plain(oct[1].sat), ['백2', '백3']);
});

test('토요일에 빠지는 사람은 그 주를 통째로 다음 사람에게 넘긴다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 5);          // 9/5(토)
  cal._set(c.row, c.col, '백1');
  ctx.ceGenerateMonth(2026, 9);
  const weeks = backupPairs(ss.getSheetByName('2026-09'));
  assert.deepStrictEqual(plain(weeks[0].wed), ['백2', '백3']);
  assert.deepStrictEqual(plain(weeks[0].sat), ['백2', '백3']);
  assert.deepStrictEqual(plain(weeks[1].wed), ['백1', '백2'], '빠졌던 사람은 다음 주에 먼저 선다');
});

/* ---------- 휴일 명단 ---------- */

test("달력에 '휴일' 을 적으면 휴일 명단에서 순서대로 들어간다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c1 = findDayCell(cal, 16);
  cal._set(c1.row, c1.col, '휴일');

  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  // 9/16 은 수요일 -> 셋째 블록의 D열
  assert.strictEqual(String(sh.getRange(blk(2), 4).getValue()), '16');
  assert.strictEqual(String(sh.getRange(blk(2) + 1, 4).getValue()), '휴설1');
  // 휴일에는 기도 백업을 비워 둡니다: I열 날짜에 16 이 빠지고 토요일 19 만 남는다
  assert.strictEqual(String(sh._get(blk(2), BCOL)), '(19)');
  assert.deepStrictEqual(plain(subsOn(sh, '2026-09', '2026-09-16')), ['', '']);
  assert.ok(String(sh.notes.get(blk(2) + ',' + BCOL)).indexOf('9/16(수)') >= 0, sh.notes.get(blk(2) + ',' + BCOL));
});

test('휴일 칸은 따로 색칠하지 않고 메모만 남긴다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c1 = findDayCell(cal, 16);
  cal._set(c1.row, c1.col, '휴일');

  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  // 9/16(수) 은 셋째 블록: 같은 줄 9/15(화) 칸과 바탕색이 같다 (설교자 줄은 회색 띠, 본문 줄은 바탕 없음)
  for (const r of [blk(2) + 1, blk(2) + PAS]) {
    assert.strictEqual(sh.getRange(r, 4).getBackground(), sh.getRange(r, 3).getBackground(), r + '줄 9/16 칸 색');
  }
  assert.strictEqual(sh.getRange(blk(2) + 1, 4).getBackground(), '#efefef');
  assert.strictEqual(sh.notes.get((blk(2) + 1) + ',4'), '휴일 — 직접 입력하세요');
  assert.strictEqual(sh.notes.get(blk(2) + ',4'), undefined, 'Date 칸에는 같은 메모를 또 붙이지 않는다');
  // I열 기도 백업 칸도 빨갛게 칠하지 않는다 (토요일 두 사람은 그대로)
  assert.notStrictEqual(sh.getRange(blk(2) + 1, BCOL).getBackground(), '#ea9999');
  assert.notStrictEqual(sh.getRange(blk(2) + 2, BCOL).getBackground(), '#ea9999');
});

test('휴일 명단을 비워 두면 그 날은 빈 칸으로 남는다', () => {
  const rots = fullRotations();
  rots['휴일(설교)'] = [];
  const { ctx, ss } = prepared(rots);
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c1 = findDayCell(cal, 16);
  cal._set(c1.row, c1.col, '휴일');

  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(String(sh.getRange(blk(2) + 1, 4).getValue()), '');
  assert.strictEqual(sh.notes.get((blk(2) + 1) + ',4'), '휴일 — 직접 입력하세요');
});

test('요일 칸은 현관안내 칸과 같은 폭이다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const usher = sh.columnWidths.get(9);
  assert.ok(usher > 0 && usher <= 120, '현관안내 칸 폭 ' + usher);
  for (let c = 2; c <= 7; c++) assert.strictEqual(sh.columnWidths.get(c), usher, c + '열 폭');
});

test('달력 설명은 짧은 세 줄이다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const help = String(ss.getSheetByName('달력(예외자)')._get(2, 1));
  const lines = help.split('\n');
  assert.strictEqual(lines.length, 3, help);
  lines.forEach(l => assert.ok(l.length <= 60, '너무 긴 줄: ' + l));
  ['김집사(설교)', '휴일', '[휴일(설교)]', '빈칸', '빈칸(설교)'].forEach(w =>
    assert.ok(help.indexOf(w) >= 0, w + ' 설명이 없다:\n' + help));
});

/* ---------- (하프) ---------- */

test("이름 옆 '(하프)' 는 두 바퀴에 한 번만 선다", () => {
  const rots = fullRotations();
  rots['설교'] = ['가', '나(하프)', '다'];
  const { ctx, ss } = prepared(rots);

  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.sermon), ['가', '나', '다', '가', '다'], '두 바퀴를 한 묶음으로');
  assert.strictEqual(read._people.sermon, 3, '사람 수는 셋');

  const out = ctx.ceGenerateMonth(2026, 9);
  const notes = plain(out.notes).join('\n');
  assert.ok(notes.indexOf('[설교] 명단에 (하프)') >= 0, notes);

  const sh = ss.getSheetByName('2026-09');
  // 8/31(월)부터 평일: 가 나 다 가 다 / 가 나 다 가 다 ...
  // 같은 요일 규칙으로 9월 안에서 자리는 바뀌어도, 9월에 서는 횟수는 이 순서 그대로입니다.
  const cycle = ['가', '나', '다', '가', '다'];
  const want = {}, got = {};
  for (let i = 1; i <= 22; i++) want[cycle[i % 5]] = (want[cycle[i % 5]] || 0) + 1;   // 9월 평일 22일
  [0, 1, 2, 3, 4].map(blk).forEach(base => readRow(sh, base, 1).slice(0, 5).forEach((n, c) => {
    const day = Number(readRow(sh, base, 0)[c]);
    const other = (base === blk(0) && day > 7) || (base === blk(4) && day < 7);     // 8/31, 10/1·10/2 는 빼고
    if (!other) got[n] = (got[n] || 0) + 1;
  }));
  assert.strictEqual(String(readRow(sh, 3, 1)[0]), '가', '8/31');
  assert.deepStrictEqual(got, want);
  assert.ok(got['나'] < got['가'] && got['나'] < got['다'], '(하프) 는 덜 선다: ' + JSON.stringify(got));
  // 표와 이름 칸 어디에도 '(하프)' 글자는 나오지 않는다
  for (let r = 1; r <= sh.getLastRow(); r++) {
    for (let c = 1; c <= UCOL; c++) {
      assert.ok(String(sh._get(r, c)).indexOf('하프') < 0, r + ',' + c + ' 칸에 (하프) 가 보인다');
    }
  }
});

test("'(하프)' 가 여럿이면 모두 첫째 바퀴에 선다", () => {
  const rots = fullRotations();
  rots['기도 백업'] = ['가', '나(하프)', '다', '라 (하프)'];
  const { ctx } = prepared(rots);
  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.backup), ['가', '나', '다', '라', '가', '다']);
  assert.strictEqual(read._people.backup, 4);
});

test("'(하프)' 명단도 달을 넘어가며 바퀴를 잃지 않는다", () => {
  const rots = fullRotations();
  rots['설교'] = ['가', '나(하프)', '다', '라', '마(하프)', '바'];
  rots['기도 백업'] = ['수1', '수2(하프)', '수3'];
  // 지난달 시트를 차례로 만들고 이어 간 12월과, 처음부터 한 번에 계산한 12월이 같아야 한다
  const a = prepared(rots);
  [[2026, 9], [2026, 10], [2026, 11], [2026, 12]].forEach(mm => a.ctx.ceGenerateMonth(mm[0], mm[1]));
  const b = prepared(rots);
  b.ctx.ceGenerateMonth(2026, 12);
  assert.strictEqual(snapshot(a.ss, '2026-12'), snapshot(b.ss, '2026-12'));
});

test("'(하프)' 가 없으면 안내도 없다", () => {
  const { ctx } = prepared(fullRotations());
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.ok(plain(out.notes).join('\n').indexOf('(하프)') < 0, plain(out.notes).join('\n'));
});

/* ---------- 기도 백업 (I열) · 현관안내 (J열) ---------- */

test("I열 머리글은 '기도백업(수,토)', J열 머리글은 '현관안내(수,토)' 이고, 블록마다 수·토 날짜가 붙는다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(sh.getRange(2, BCOL).getValue(), '기도백업(수,토)');
  assert.strictEqual(sh.getRange(2, UCOL).getValue(), '현관안내(수,토)');
  const labels = col => [0, 1, 2, 3, 4].map(blk).map(r => String(sh.getRange(r, col).getValue()));
  assert.deepStrictEqual(labels(BCOL), ['(2,5)', '(9,12)', '(16,19)', '(23,26)', '(30,3)']);
  assert.deepStrictEqual(labels(UCOL), ['(2,5)', '(9,12)', '(16,19)', '(23,26)', '(30,3)']);
  // '(2)' 처럼 날이 하나일 때 숫자로 바뀌지 않도록 글자 서식
  assert.strictEqual(sh.formats.get(blk(0) + ',' + BCOL), '@');
});

test('J열에는 블록마다 현관안내 두 명이 순서대로 들어간다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  // 블록이 세 줄이라 이름 칸은 둘
  assert.deepStrictEqual(plain(ushersAt(sh, blk(0))), ['안1', '안2']);
  assert.deepStrictEqual(plain(ushersAt(sh, blk(1))), ['안3', '안4']);
  assert.deepStrictEqual(plain(ushersAt(sh, blk(2))), ['안5', '안6']);
});

test('I·J열 칸 색은 표와 같다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  // 머리글 줄과 블록 세 줄 모두 B열(표) 과 같은 바탕색
  [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach(r => {
    [BCOL, UCOL].forEach(c => {
      assert.strictEqual(sh.backgrounds.get(r + ',' + c), sh.backgrounds.get(r + ',2'),
        r + '행 ' + c + '열 색이 표와 다르다');
    });
  });
});

test('J열 현관안내에 그 주 기도 백업 이름이 들어가지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  [0, 1, 2, 3, 4].map(blk).forEach(base => {
    const special = backupsAt(sh, base).filter(Boolean);
    const ushers = ushersAt(sh, base);
    special.forEach(name => {
      assert.ok(ushers.indexOf(name) < 0,
        base + '행 블록: ' + name + ' 이 수요/토요 서브와 현관안내에 함께 들어갔다');
    });
  });
});

test('겹침을 빼서 두 명을 못 채우면 그 칸에 이유를 적는다', () => {
  const rots = fullRotations();
  rots['기도 백업'] = ['안1', '안2'];
  rots['현관안내'] = ['안1', '안2', '안3'];
  const { ctx, ss } = prepared(rots);
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  assert.strictEqual(String(sh.getRange(4, UCOL).getValue()), '안3');
  assert.strictEqual(String(sh.getRange(5, UCOL).getValue()), '');
  const note = String(sh.notes.get('5,' + UCOL) || '');
  assert.ok(note.indexOf('두 명 다 채우지 못했습니다') >= 0, note);
  assert.ok(note.indexOf('기도 백업') >= 0, '왜 못 채웠는지 적어야 한다: ' + note);
  assert.strictEqual(sh.getRange(5, UCOL).getBackground(), '#ea9999');
});

test('현관안내 명단이 비면 안내만 하고 표는 그린다', () => {
  const rots = fullRotations();
  rots['현관안내'] = [];
  const { ctx, ss } = prepared(rots);
  const out = ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(sh.getRange(2, UCOL).getValue(), '현관안내(수,토)');
  assert.strictEqual(String(sh.getRange(4, UCOL).getValue()), '');
  assert.ok(out.notes.join(' ').indexOf('현관안내') >= 0, plain(out.notes).join(' '));
});

test('마지막 주까지 다섯 블록이 다 그려진다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  // 5주 x 4줄(빈 줄 포함), 3행부터 -> 마지막 블록의 Date 줄은 19행
  assert.deepStrictEqual(plain(readRow(sh, blk(4), 0)), ['28', '29', '30', '1', '2', '3']);
  assert.ok(String(sh.getRange(blk(4) + 1, 2).getValue()).length > 0);
  assert.notStrictEqual(String(sh.getRange(blk(5), 1).getValue()), 'Date', '여섯째 블록은 없다');
});

test('같은 달을 두 번 그려도 결과가 같다', () => {
  const { ctx, ss } = prepared({
    '설교': ['김목사', '이목사', '박전도사'],
    '토요설교': ['강목사'],
    '기도 백업': ['오권사', '서집사']
  });
  ctx.ceGenerateMonth(2026, 9);
  const first = ss.getSheetByName('2026-09').getRange(3, 1, 20, 7).getValues();
  ctx.ceGenerateMonth(2026, 9);
  const second = ss.getSheetByName('2026-09').getRange(3, 1, 20, 7).getValues();
  assert.deepStrictEqual(plain(second), plain(first));
});

test('달력에 적은 휴가가 배정에 반영된다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사', '박전도사'] });
  ctx.ceRenderCalendar(2026, 9);

  // 9/1 은 화요일 -> 첫 주(8/30~9/5) 이름 줄에서 화요일 칸
  const cal = ss.getSheetByName('달력(예외자)');
  const dateRow = 4;
  let col = 0;
  for (let c = 1; c <= 7; c++) if (String(cal._get(dateRow, c)) === '1') col = c;
  assert.ok(col > 0, '9/1 칸을 찾지 못함');
  cal._set(dateRow + 1, col, '이목사');

  const out = ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const preachers = readRow(sh, 3, 1);
  assert.strictEqual(preachers[0], '김목사');           // 8/31
  assert.strictEqual(preachers[1], '박전도사');         // 9/1 이목사 건너뜀
  assert.strictEqual(preachers[2], '김목사');           // 9/2
});

test("달력에 '휴일' 을 적으면 그 날 칸이 비고 순번이 유지된다", () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사', '박전도사'] });
  ctx.ceRenderCalendar(2026, 9);

  const cal = ss.getSheetByName('달력(예외자)');
  let col = 0;
  for (let c = 1; c <= 7; c++) if (String(cal._get(4, c)) === '1') col = c;
  cal._set(5, col, '휴일');

  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const preachers = readRow(sh, 3, 1);
  assert.strictEqual(preachers[0], '김목사');   // 8/31
  assert.strictEqual(preachers[1], '');         // 9/1 휴일
  assert.strictEqual(preachers[2], '이목사');   // 순번이 소모되지 않았다
  assert.strictEqual(sh.notes.get(`${4},${2 + 1}`), '휴일 — 직접 입력하세요');
});

/** 달력 격자에서 그 날짜가 들어 있는 이름 칸 좌표를 찾습니다. */
function findDayCell(cal, day) {
  for (let r = 4; r <= 20; r += 2) {
    for (let c = 1; c <= 7; c++) {
      if (String(cal._get(r, c)) === String(day)) return { row: r + 1, col: c };
    }
  }
  throw new Error(day + '일 칸을 찾지 못했습니다');
}

test('달을 옮겼다 돌아오면 적어 둔 내용이 그대로 있다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');

  const sep1 = findDayCell(cal, 1);
  cal._set(sep1.row, sep1.col, '김목사');

  ctx.ceRenderCalendar(2026, 10);
  const oct1 = findDayCell(cal, 1);
  assert.strictEqual(String(cal._get(oct1.row, oct1.col)), '', '적은 적 없는 달은 비어 있다');
  cal._set(oct1.row, oct1.col, '정집사');

  ctx.ceRenderCalendar(2026, 9);
  const back = findDayCell(cal, 1);
  assert.strictEqual(String(cal._get(back.row, back.col)), '김목사', '9월 내용이 돌아와야 한다');

  ctx.ceRenderCalendar(2026, 10);
  const back10 = findDayCell(cal, 1);
  assert.strictEqual(String(cal._get(back10.row, back10.col)), '정집사', '10월 내용도 남아 있어야 한다');
});

test('역할을 적은 것도 그대로 돌아온다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c1 = findDayCell(cal, 2);
  cal._set(c1.row, c1.col, '김목사, 정집사(기도백업)');

  ctx.ceRenderCalendar(2026, 10);
  ctx.ceRenderCalendar(2026, 9);
  const back = findDayCell(cal, 2);
  assert.strictEqual(String(cal._get(back.row, back.col)), '김목사, 정집사(기도백업)');

  // 예전 이름(수요기도백업)으로 적어도 기도 백업으로 알아보고, 새 이름으로 다시 적는다
  const c2 = findDayCell(cal, 3);
  cal._set(c2.row, c2.col, '정집사(수요기도백업)');
  ctx.ceRenderCalendar(2026, 10);
  ctx.ceRenderCalendar(2026, 9);
  const back2 = findDayCell(cal, 3);
  assert.strictEqual(String(cal._get(back2.row, back2.col)), '정집사(기도백업)');
});

test('다른 달을 보고 있어도 그 달 예외가 배정에 반영된다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사', '박전도사'] });
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c1 = findDayCell(cal, 1);
  cal._set(c1.row, c1.col, '이목사');

  ctx.ceRenderCalendar(2026, 10);          // 달력은 10월을 보고 있지만
  const out = ctx.ceGenerateMonth(2026, 9);  // 9월을 배정한다

  const sh = ss.getSheetByName('2026-09');
  const preachers = readRow(sh, 3, 1);
  assert.strictEqual(preachers[1], '박전도사', '9/1 이목사가 건너뛰어져야 한다');
  // 달력이 다른 달을 보고 있다는 이유로 경고하지 않는다
  assert.ok(out.notes.every(n => n.indexOf('보고 있습니다') < 0), out.notes.join(' / '));
});

test('달력 저장용 숨김 탭이 생기고 숨겨져 있다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const store = ss.getSheetByName('_달력저장');
  assert.ok(store, '저장 탭이 있어야 한다');
  assert.strictEqual(store.hidden, true);
  assert.deepStrictEqual(plain(ss.visibleNames()), ['달력(예외자)', '로테이션', '설정']);
});

test('명단이 비어 있으면 안내와 함께 멈춘다', () => {
  const { ctx } = load();
  ctx.ceSetupAll();
  assert.throws(() => ctx.ceGenerateMonth(2026, 9), /설교\] 명단이 비어 있습니다/);
});

test('기준일보다 앞선 달은 안내와 함께 멈춘다', () => {
  const { ctx } = prepared({ '설교': ['김목사'] });
  assert.throws(() => ctx.ceGenerateMonth(2026, 1), /로테이션 시작일/);
});


/* ---------- 머리글이 조금 달라도 알아보는지 ---------- */

test('머리글이 조금 달라도 명단을 알아본다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const rot = ss.getSheetByName('로테이션');
  rot.clear();
  rot._set(1, 1, '설교자'); rot._set(2, 1, '김목사');
  rot._set(1, 2, '방송실'); rot._set(2, 2, '정집사');
  rot._set(1, 3, '토요 설교'); rot._set(2, 3, '강목사');
  rot._set(1, 4, '토요 방송실'); rot._set(2, 4, '임집사');
  rot._set(1, 5, '기도백업 (수)'); rot._set(2, 5, '오권사');
  rot._set(1, 6, '기도 백업（토）'); rot._set(2, 6, '서집사');   // 예전 토요일 열: 이제 읽지 않는다
  rot._set(1, 7, '휴일(설교)'); rot._set(2, 7, '휴설A');
  rot._set(1, 8, '휴일(백업)'); rot._set(2, 8, '휴백A');
  rot._set(1, 9, '현관안내'); rot._set(2, 9, '안내1');

  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.sermon), ['김목사']);
  assert.deepStrictEqual(plain(read.satSermon), ['강목사']);
  assert.deepStrictEqual(plain(read.backup), ['오권사']);
  assert.strictEqual(read.door, undefined);
  assert.strictEqual(read.praise, undefined);
  assert.deepStrictEqual(plain(read.holidaySermon), ['휴설A']);
  assert.deepStrictEqual(plain(read.usher), ['안내1']);
  // 방송실·휴일(백업) 열은 이제 읽지 않는다
  assert.strictEqual(read.broadcast, undefined);
  assert.strictEqual(read.satBroadcast, undefined);
  assert.strictEqual(read.holidayBroadcast, undefined);
});

test('안내 문구는 머리글로 오인되지 않는다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const rot = ss.getSheetByName('로테이션');
  rot.clear();
  rot._set(1, 1, '설교'); rot._set(2, 1, '김목사');
  // '수' 나 '설' 이 들어간 긴 안내 문구
  rot._set(1, 2, '명단마다 인원 수는 서로 달라도 됩니다. 빈 칸은 알아서 건너뜁니다.');
  rot._set(2, 2, '위에서 아래로 돌아갑니다');
  const read = ctx.ceReadRotations();
  assert.deepStrictEqual(plain(read.sermon), ['김목사']);
  assert.deepStrictEqual(plain(read.backup), []);
});

test('열을 못 찾으면 비어 있는 것과 다르게 알려 준다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();

  const settings = ss.getSheetByName('설정');
  for (let r = 1; r <= settings.getLastRow(); r++) {
    if (String(settings._get(r, 1)).trim() === '로테이션 시작일') settings._set(r, 2, '2026-08-31');
  }

  const rot = ss.getSheetByName('로테이션');
  rot.clear();
  rot._set(1, 1, '설교'); rot._set(2, 1, '김목사');
  rot._set(1, 2, '방송'); rot._set(2, 2, '정집사');
  rot._set(1, 3, '토요설교');            // 열은 있는데 이름이 없음

  const out = ctx.ceGenerateMonth(2026, 9);
  const joined = out.notes.join('\n');
  assert.ok(joined.indexOf('[토요설교] 열(C열)에 이름이 없습니다') >= 0, joined);
  assert.ok(joined.indexOf('[기도 백업] 열을') >= 0 && joined.indexOf('찾지 못했습니다') >= 0, joined);
});


test("새벽예배 요일에 '토' 가 없으면 그 이유를 알려 준다", () => {
  const { ctx, ss } = prepared({
    '설교': ['김목사'],
    '토요설교': ['강목사'],
    '기도 백업': ['오권사', '서집사']
  });
  const settings = ss.getSheetByName('설정');
  for (let r = 1; r <= settings.getLastRow(); r++) {
    if (String(settings._get(r, 1)).trim() === '새벽예배 요일') settings._set(r, 2, '월,화,수,목,금');
  }

  const out = ctx.ceGenerateMonth(2026, 9);
  assert.ok(out.notes.join('\n').indexOf('[새벽예배 요일] 에 토요일이 없습니다') >= 0, out.notes.join('\n'));

  // 실제로 토요일 칸이 비어 있는지도 확인
  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(String(sh.getRange(4, 7).getValue()), '', '토요일 설교자 칸');
  // 기도 백업은 새벽예배와 무관하므로 그대로 들어간다 (수요일과 같은 두 사람)
  assert.strictEqual(String(sh._get(3, BCOL)), '(2,5)');
  assert.deepStrictEqual(plain(backupsAt(sh, 3)), ['오권사', '서집사']);
});


/* ---------- 탭 이름·순서, 누적 기록 ---------- */

test("예전 '달력' 탭은 '달력(예외자)' 로 이름이 바뀐다", () => {
  const { ctx, ss } = load();
  const old = ss.insertSheet('달력');
  old._set(1, 1, '연월');
  old._set(1, 2, '2026-09');

  const renamed = ctx.ceRenameLegacyTabs();
  assert.deepStrictEqual(plain(renamed), ['달력 → 달력(예외자)']);
  assert.ok(ss.getSheetByName('달력(예외자)'), '새 이름 탭이 있어야 한다');
  assert.strictEqual(ss.getSheetByName('달력'), null);
  assert.strictEqual(String(old._get(1, 2)), '2026-09', '내용은 그대로여야 한다');
});

test('탭 순서가 표 → 달력(예외자) → 로테이션 → 설정 이 된다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  assert.deepStrictEqual(plain(ss.visibleNames()),
    ['2026-09', '달력(예외자)', '로테이션', '설정']);
});

test('달이 여러 개면 최근 달이 앞에, 방금 만든 달이 맨 앞에 온다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 11);
  ctx.ceGenerateMonth(2026, 10);        // 마지막으로 만든 것이 맨 앞
  assert.deepStrictEqual(plain(ss.visibleNames()),
    ['2026-10', '2026-11', '2026-09', '달력(예외자)', '로테이션', '설정']);
});

test('쓰지 않는 기록 탭을 만들지 않는다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  assert.strictEqual(ss.getSheetByName('_기록'), null, '기록 탭은 더 이상 만들지 않는다');
  assert.deepStrictEqual(plain(ss.visibleNames()),
    ['2026-09', '달력(예외자)', '로테이션', '설정']);
});


/* ---------- 달력 연월 드롭다운 ---------- */

test('달력 연월 목록은 이번 달이 맨 위, 앞뒤 6개월', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const rule = ss.getSheetByName('달력(예외자)').validations.get('1,2');
  assert.ok(rule, 'B1 에 목록이 있어야 한다');
  assert.strictEqual(rule.values.length, 13, '이번 달 + 다음 6 + 지난 6');
  assert.ok(rule.values.every(v => /^\d{4}-\d{2}$/.test(v)), rule.values.slice(0, 3).join(','));

  const now = new Date();
  const p = n => String(n).padStart(2, '0');
  const at = off => {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + off, 1));
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}`;
  };
  assert.strictEqual(rule.values[0], at(0), '맨 위가 이번 달');
  assert.strictEqual(rule.values[1], at(1), '그 다음이 다음 달');
  assert.strictEqual(rule.values[6], at(6));
  assert.strictEqual(rule.values[7], at(-1), '다음 달들 뒤에 지난 달');
  assert.strictEqual(rule.values[12], at(-6));
});

test('달력을 다시 그리지 않아도 시트를 열면 목록이 걸린다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  const cal = ss.getSheetByName('달력(예외자)');
  cal.validations.clear();
  ctx.ceEnsureCalendarDropdown();
  const rule = cal.validations.get('1,2');
  assert.ok(rule);
  assert.strictEqual(rule.values.length, 13);
});

test('달력 탭이 없으면 목록 걸기를 조용히 넘어간다', () => {
  const { ctx } = load();
  assert.strictEqual(ctx.ceEnsureCalendarDropdown(), false);
});

test('B1 을 바꾸면 그 달 달력이 그려지고, 보던 달 내용은 저장된다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');

  const sep1 = findDayCell(cal, 1);
  cal._set(sep1.row, sep1.col, '김목사');

  // 드롭다운에서 10월을 고른 상황: B1 이 먼저 바뀌고 onEdit 이 뒤따른다
  cal._set(1, 2, '2026-10');
  ctx.onEdit({ range: cal.getRange(1, 2) });

  assert.deepStrictEqual(plain(ctx.ceStoreGetShownMonth()), { year: 2026, month: 10 });
  const oct1 = findDayCell(cal, 1);
  assert.strictEqual(String(cal._get(oct1.row, oct1.col)), '', '10월은 비어 있어야 한다');

  // 저장된 9월 내용이 9/1 로 들어갔는지 (10/1 로 잘못 들어가면 안 된다)
  const stored = plain(ctx.ceReadStoredExceptions());
  assert.deepStrictEqual(stored, [{ name: '김목사', start: '2026-09-01', end: '2026-09-01', role: 'ALL' }]);
});

test('달력 아닌 칸을 고쳐도 onEdit 이 아무 일도 하지 않는다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  let col = 0;
  for (let c = 1; c <= 7; c++) if (String(cal._get(4, c)) === '1') col = c;
  cal._set(5, col, '김목사');

  ctx.onEdit({ range: cal.getRange(5, col) });          // 이름 칸을 고친 경우
  assert.strictEqual(String(cal._get(5, col)), '김목사', '달력이 다시 그려지면 안 된다');

  const rot = ss.getSheetByName('로테이션');
  ctx.onEdit({ range: rot.getRange(1, 2) });            // 다른 탭
  assert.deepStrictEqual(plain(ctx.ceCalendarYearMonth()), { year: 2026, month: 9 });
});

test('B1 에 알아볼 수 없는 값을 넣으면 달력을 건드리지 않는다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사'] });
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');

  const snapshot = () => cal.getRange(3, 1, 14, 7).getValues().map(r => r.map(String));
  const before = plain(snapshot());

  cal._set(1, 2, '아무거나');
  ctx.onEdit({ range: cal.getRange(1, 2) });

  assert.deepStrictEqual(plain(snapshot()), before, '격자가 그대로여야 한다');
});


/* ---------- 명단에 없는 이름(오타) 알림 ---------- */

test('달력에 명단에 없는 이름이 있으면 배정 안내로 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 1);
  cal._set(c.row, c.col, '김목사님');          // 명단에는 '김목사'

  const out = ctx.ceGenerateMonth(2026, 9);
  const joined = out.notes.join('\n');
  assert.ok(joined.indexOf('김목사님') >= 0, joined);
  assert.ok(joined.indexOf('명단에 없는 이름') >= 0, joined);
});

test('이름이 맞으면 아무 말도 하지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 1);
  cal._set(c.row, c.col, '설1');

  const out = ctx.ceGenerateMonth(2026, 9);
  assert.deepStrictEqual(plain(out.notes), []);
});

test("'휴일' 은 명단에 없어도 알리지 않는다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 1);
  cal._set(c.row, c.col, '휴일');

  const out = ctx.ceGenerateMonth(2026, 9);
  assert.deepStrictEqual(plain(out.notes), []);
});

test('다른 달에 적힌 오타는 이번 달 배정에서 알리지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 11);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 10);
  cal._set(c.row, c.col, '없는사람');

  const out = ctx.ceGenerateMonth(2026, 9);
  assert.deepStrictEqual(plain(out.notes), [], out.notes.join(' / '));
});


/* ---------- 이름 체크박스로 강조하기 ---------- */

function pickerRows(sh, lastTableRow) {
  // 표 아래 안내줄 다음부터 이름/체크박스 줄이 짝으로 이어집니다.
  return { label: lastTableRow + 2, firstName: lastTableRow + 3, firstCheck: lastTableRow + 4 };
}

test('표 아래에 이름과 체크박스가 깔린다', () => {
  const { ctx, ss } = prepared({
    '설교': ['김목사', '이목사'],
    '토요설교': ['강목사'],
    '기도 백업': ['오권사', '서집사']
  });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  const lastTableRow = tableEnd(5);            // 5주
  const p = pickerRows(sh, lastTableRow);
  assert.ok(String(sh.getRange(p.label, 1).getValue()).indexOf('설교는 노랑') >= 0,
    String(sh.getRange(p.label, 1).getValue()));

  // 이름 줄에 표에 나온 사람들이 있어야 한다
  const shown = [];
  for (let r = p.firstName; r <= p.firstName + 6; r += 2) {
    for (let c = 2; c <= 7; c++) {
      const v = String(sh._get(r, c)).trim();
      if (v && v !== 'false' && v !== 'true') shown.push(v);
    }
  }
  ['김목사', '이목사', '강목사', '오권사', '서집사']
    .forEach(n => assert.ok(shown.indexOf(n) >= 0, n + ' 이 목록에 없다'));

  // 이름 바로 아래 칸은 체크박스여야 한다
  assert.ok(sh.checkboxes.has(`${p.firstCheck},2`), '첫 이름 아래에 체크박스가 있어야 한다');
});

test('이름은 가나다 순이고 중복이 없다', () => {
  const { ctx, ss } = prepared({
    '설교': ['한목사', '김목사'],
    '기도 백업': ['박집사', '김목사']   // 김목사가 두 명단에 있음
  });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const p = pickerRows(sh, tableEnd(5));

  const shown = [];
  for (let c = 2; c <= 7; c++) {
    const v = String(sh._get(p.firstName, c)).trim();
    if (v) shown.push(v);
  }
  assert.deepStrictEqual(plain(shown), ['김목사', '박집사', '한목사']);
});

test('설교자 줄은 노랑, 기도 백업(I열)은 하늘색, 현관안내(J열)는 연한 초록 규칙이 걸린다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  const rules = sh.getConditionalFormatRules();
  assert.strictEqual(rules.length, 5, '색깔별 규칙 셋 + 본문 칸 규칙 하나 + 곧 풀릴 체크를 흐리게 하는 규칙');

  const yellow = rules[0], green = rules[1], blue = rules[2], passage = rules[3], stale = rules[4];
  assert.strictEqual(stale.fontColor, '#cccccc', '곧 풀릴 체크박스는 흐린 회색 글자색');
  assert.ok(!stale.background, '체크박스 칸 바탕은 칠하지 않는다');
  // 이름 체크박스 줄(이름 둘: 김목사·이목사 → B~C)
  assert.deepStrictEqual(plain(stale.ranges), ['B25:C25']);
  assert.strictEqual(yellow.background, '#ffe599', '노랑 규칙이 있어야 한다');
  assert.strictEqual(green.background, '#d9ead3', '연한 초록 규칙이 있어야 한다');
  assert.strictEqual(blue.background, '#cfe2f3', '하늘색 규칙이 있어야 한다');
  assert.strictEqual(passage.background, '#ffe599', '본문 칸은 설교 노랑');

  // 설교자 줄은 각 주 블록의 두 번째 줄: 4, 8, 12, 16, 20
  ['B4:G4', 'B8:G8', 'B12:G12', 'B16:G16', 'B20:G20'].forEach(r => {
    assert.ok(yellow.ranges.indexOf(r) >= 0, r + ' 이 노랑 규칙에 없다');
    assert.ok(green.ranges.indexOf(r) < 0, r + ' 이 초록에도 걸렸다');
    assert.ok(blue.ranges.indexOf(r) < 0, r + ' 이 하늘색에도 걸렸다');
  });
  // 기도 백업은 I열 두 칸
  ['I4:I5', 'I8:I9', 'I12:I13', 'I16:I17', 'I20:I21'].forEach(r => {
    assert.ok(blue.ranges.indexOf(r) >= 0, r + ' 이 하늘색 규칙에 없다');
    assert.ok(green.ranges.indexOf(r) < 0 && yellow.ranges.indexOf(r) < 0, r + ' 이 다른 색에도 걸렸다');
  });
  // 현관안내는 J열 두 칸
  ['J4:J5', 'J8:J9', 'J12:J13', 'J16:J17', 'J20:J21'].forEach(r => {
    assert.ok(green.ranges.indexOf(r) >= 0, r + ' 이 초록 규칙에 없다');
    assert.ok(blue.ranges.indexOf(r) < 0 && yellow.ranges.indexOf(r) < 0, r + ' 이 다른 색에도 걸렸다');
  });
  // 본문 줄은 이름 칸 규칙에는 걸리지 않고, 본문 칸 규칙에만 걸린다
  ['B5:G5', 'B9:G9', 'B21:G21'].forEach(r => {
    [yellow, green, blue].forEach(rule => assert.ok(rule.ranges.indexOf(r) < 0, r + ' 이 이름 색 규칙에 걸렸다'));
    assert.ok(passage.ranges.indexOf(r) >= 0, r + ' 이 본문 칸 규칙에 없다');
  });
});

test('조건식이 자리에 휘둘리지 않도록 지금 칸을 가리킨다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const rules = ss.getSheetByName('2026-09').getConditionalFormatRules();
  rules.slice(0, 3).forEach(r => {
    assert.ok(r.formula.indexOf('INDIRECT(ADDRESS(ROW(),COLUMN()))') > 0, r.formula);
  });
  rules.slice(0, 4).forEach(r => {
    assert.ok(r.formula.indexOf('COUNTIFS') > 0, r.formula);
    assert.ok(r.formula.indexOf('TRUE') > 0, r.formula);
    // 체크가 둘 이상이면 숨긴 K1 칸의 '바로 전 이름' 은 칠하지 않는다
    assert.ok(r.formula.indexOf('$K$1') > 0, r.formula);
  });
  assert.ok(rules[4].formula.indexOf('$K$1') > 0 && rules[4].formula.indexOf('ROW()-1') > 0, rules[4].formula);
  // 이름 칸 세 규칙의 조건은 같고 색만 다르다
  assert.strictEqual(rules[0].formula, rules[1].formula);
  assert.strictEqual(rules[0].formula, rules[2].formula);
  // 본문 칸은 바로 위(설교자) 칸만 가리킨다
  assert.ok(rules[3].formula.indexOf('INDIRECT(ADDRESS(ROW()-1,COLUMN()))') > 0, rules[3].formula);
  assert.ok(rules[3].formula.indexOf('ROW()+') < 0, rules[3].formula);
});

/**
 * 조건부 서식을 시트에서처럼 계산해 '칠해지는 칸 → 색' 을 돌려줍니다. (한 칸에 규칙이 둘이면 앞 규칙)
 * fonts(Map) 를 주면 글자색만 바꾸는 규칙(곧 풀릴 체크박스 흐리게)이 걸리는 칸도 담아 줍니다.
 * 이 프로그램이 쓰는 꼴(AND / OR / COUNTIFS / COUNTIF / INDIRECT(ADDRESS(ROW()±n,COLUMN())) / $K$1 / = / <>)만 압니다.
 */
function paintedCells(sh, fonts) {
  const colNum = l => [...l].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const cellsOf = a1 => {
    const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(a1);
    const c1 = colNum(m[1]), r1 = Number(m[2]), c2 = m[3] ? colNum(m[3]) : c1, r2 = m[4] ? Number(m[4]) : r1;
    const out = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push([r, c]);
    return out;
  };
  const toJs = f => f.slice(1)
    .replace(/INDIRECT\(ADDRESS\(ROW\(\)([+-]\d+)?,COLUMN\(\)\)\)/g, (_, off) => 'V(r' + (off || '') + ',c)')
    .replace(/COUNTIFS\(\$([A-Z]+)\$(\d+):\$([A-Z]+)\$\d+,(V\([^)]*\)),\$[A-Z]+\$(\d+):\$[A-Z]+\$\d+,TRUE\)/g,
      (_, a, nameRow, b, v, checkRow) => 'CI(' + colNum(a) + ',' + colNum(b) + ',' + nameRow + ',' + checkRow + ',' + v + ')')
    .replace(/COUNTIF\(\$([A-Z]+)\$(\d+):\$([A-Z]+)\$\d+,TRUE\)/g, (_, a, row, b) => 'CT(' + colNum(a) + ',' + colNum(b) + ',' + row + ')')
    .replace(/\$([A-Z]+)\$(\d+)/g, (_, a, row) => 'V(' + row + ',' + colNum(a) + ')')
    .replace(/<>/g, '!==')
    .replace(/([^!<>=])=([^=])/g, '$1===$2')
    .replace(/TRUE/g, '"true"');
  const V = (r, c) => String(sh._get(r, c) === undefined ? '' : sh._get(r, c));
  const CI = (a, b, nameRow, checkRow, v) => {
    let n = 0;
    for (let c = a; c <= b; c++) if (String(sh._get(nameRow, c)) === v && sh._get(checkRow, c) === true) n++;
    return n;
  };
  const CT = (a, b, row) => {
    let n = 0;
    for (let c = a; c <= b; c++) if (sh._get(row, c) === true) n++;
    return n;
  };
  const AND = (...xs) => xs.every(Boolean), OR = (...xs) => xs.some(Boolean);
  const out = new Map();
  for (const rule of sh.getConditionalFormatRules()) {
    if (!rule.background) continue;            // 글자색만 바꾸는 규칙은 fadedChecks 에서
    const test = new Function('V', 'CI', 'CT', 'AND', 'OR', 'r', 'c', 'return ' + toJs(rule.formula) + ';');
    for (const a1 of rule.ranges) {
      for (const [r, c] of cellsOf(a1)) {
        const key = r + ',' + c;
        if (!out.has(key) && test(V, CI, CT, AND, OR, r, c)) out.set(key, rule.background);
      }
    }
  }
  if (fonts) {
    for (const rule of sh.getConditionalFormatRules()) {
      if (!rule.fontColor) continue;
      const test = new Function('V', 'CI', 'CT', 'AND', 'OR', 'r', 'c', 'return ' + toJs(rule.formula) + ';');
      for (const a1 of rule.ranges) {
        for (const [r, c] of cellsOf(a1)) if (test(V, CI, CT, AND, OR, r, c)) fonts.set(r + ',' + c, rule.fontColor);
      }
    }
  }
  return out;
}

/** 이름 목록에서 그 사람 체크박스를 켭니다 (다른 체크는 끕니다) */
function checkPerson(sh, name) {
  for (const k of sh.checkboxes) { const [r, c] = k.split(',').map(Number); if (sh._get(r, c) === true) sh._set(r, c, false); }
  for (let r = 1; r <= sh.getLastRow(); r++) {
    for (let c = 2; c <= 7; c++) {
      if (String(sh._get(r, c)) === name && sh.checkboxes.has((r + 1) + ',' + c)) { sh._set(r + 1, c, true); return; }
    }
  }
  throw new Error(name + ' 체크박스를 못 찾았다');
}

test('이름을 체크하면 그날 본문 칸도 노랑으로 칠해지고, 기도 백업은 I열만 하늘색', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2027, 1);
  const sh = ss.getSheetByName('2027-01');
  const cells = plain(ctx.ceReadMonthCellsNow('2027-01'));
  const isoAt = (w, c) => { const t = Date.UTC(2026, 11, 28) + (w * 7 + c - 2) * 86400000; return new Date(t).toISOString().slice(0, 10); };
  const blocks = [];
  for (let w = 0; String(sh._get(blk(w), 1)) === 'Date'; w++) blocks.push(w);

  // 아무도 체크 안 하면 아무 칸도 안 칠해진다
  assert.strictEqual(paintedCells(sh).size, 0);

  // 설교자 한 사람: 그 사람이 선 날 설교자 칸과 바로 아래 본문 칸이 노랑, 다른 본문 칸은 그대로
  const preacher = cells.days['2027-01-04'].preacher;
  checkPerson(sh, preacher);
  let paint = paintedCells(sh);
  let sermonDays = 0;
  blocks.forEach(w => {
    for (let c = 2; c <= 7; c++) {
      const mine = cells.days[isoAt(w, c)].preacher === preacher;
      assert.strictEqual(paint.get((blk(w) + PAS) + ',' + c), mine ? '#ffe599' : undefined, isoAt(w, c) + ' 본문 칸');
      if (mine) { sermonDays++; assert.strictEqual(paint.get((blk(w) + 1) + ',' + c), '#ffe599', isoAt(w, c) + ' 설교자 칸'); }
    }
  });
  assert.ok(sermonDays >= 2, '전제: 1월에 두 번 이상 설교');
  assert.strictEqual(paint.get((blk(1) + PAS) + ',2'), '#ffe599', '1/4 본문(창 1장) 칸');

  // 기도 백업 한 사람: I열 그 사람 칸만 하늘색, 날짜 칸(본문 포함)은 칠하지 않는다
  const backup = backupsAt(sh, blk(1))[0];
  assert.ok(backup, '전제: 1/6 주 기도 백업');
  const preachesToo = Object.keys(cells.days).some(iso => cells.days[iso].preacher === backup);
  assert.ok(!preachesToo, '전제: 기도 백업만 서는 사람');
  checkPerson(sh, backup);
  paint = paintedCells(sh);
  assert.strictEqual(paint.get((blk(1) + 1) + ',' + BCOL), '#cfe2f3', '1/6 주 기도 백업 칸');
  [...paint.keys()].forEach(k => {
    const [r, c] = k.split(',').map(Number);
    if (c >= 2 && c <= 7 && r < blk(blocks.length)) assert.fail(k + ' 날짜 칸이 칠해졌다');
  });
  assert.ok([...paint.keys()].some(k => Number(k.split(',')[1]) === BCOL));
});

test('이름 칸은 설교자와 같은 노랑으로 물든다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const rules = sh.getConditionalFormatRules();
  const yellow = rules.filter(r => r.background === '#ffe599')[0];
  const green = rules.filter(r => r.background === '#d9ead3')[0];
  // 5주 x 4줄 표(3~21행, 마지막 빈 줄 22행) 아래 설명줄 23행, 이름 줄 24행. 이름은 둘이라 B~C
  assert.ok(yellow.ranges.indexOf('B24:C24') >= 0, plain(yellow.ranges).join(','));
  assert.ok(green.ranges.indexOf('B24:C24') < 0, '이름 칸이 초록에도 걸렸다');
});

test('다시 만들면 규칙이 겹쳐 쌓이지 않는다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(sh.getConditionalFormatRules().length, 5);
});

test('아래 설명줄은 이름 목록보다 뒤에 온다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  let footRow = 0;
  for (let r = 20; r <= 40; r++) {
    if (String(sh._get(r, 1)).indexOf('자동 생성') === 0) footRow = r;
  }
  assert.ok(footRow > 0, '설명줄을 찾지 못했다');
  const p = pickerRows(sh, tableEnd(5));
  assert.ok(footRow > p.firstCheck, '설명줄이 이름 목록 아래여야 한다');
});


test('배정표에 아이디나 비밀번호가 들어가지 않는다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const dump = ss.getSheetByName('2026-09').getRange(1, 1, 60, 7).getValues().join(' ').toLowerCase();
  // 아이디·비밀번호 글자 자체는 저장소에 남기지 않고, 길이와 SHA-256 지문으로만 찾습니다.
  const crypto = require('crypto');
  const secrets = [
    { len: 14, sha: '6a86226e18aed28207b50f8e710e2f9f0294619df08fb653b9f3bf3d7e51e97d' },
    { len: 9, sha: 'df2eac0a1f437c8212a495d1cf5b3fd918207bac78347362afc7fa097165c1fe' }
  ];
  secrets.forEach((sec, n) => {
    for (let i = 0; i + sec.len <= dump.length; i++) {
      const piece = dump.slice(i, i + sec.len);
      const sha = crypto.createHash('sha256').update(piece, 'utf8').digest('hex');
      assert.ok(sha !== sec.sha, (n === 0 ? '아이디' : '비밀번호') + ' 가 배정표에 들어가 있다');
    }
  });
});


test('예전 체크박스 자리에 글자가 들어가도 규칙이 남지 않는다', () => {
  const { ctx, ss } = prepared({ '설교': ['김목사', '이목사'] });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const footRow = () => { for (let r = 1; r <= 80; r++) if (String(sh._get(r, 1)).indexOf('자동 생성') === 0) return r; return 0; };
  const row = footRow();
  assert.ok(row > 0, '설명줄을 찾지 못했다');

  // 예전 버전이 A열에 체크박스를 두었던 상황을 흉내 냅니다
  sh.getRange(row, 1).insertCheckboxes();
  assert.ok(sh.checkboxes.has(`${row},1`));

  ctx.ceGenerateMonth(2026, 9);      // 다시 그리면
  const after = footRow();
  assert.ok(!sh.checkboxes.has(`${after},1`), '글자가 들어갈 자리에 체크박스 규칙이 남으면 안 된다');
});

test('이름이 줄어들어 체크박스 줄이 짧아져도 규칙이 남지 않는다', () => {
  const { ctx, ss } = prepared({
    '설교': ['가목사', '나목사', '다목사', '라목사', '마목사']
  });
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const before = [];
  sh.checkboxes.forEach(k => before.push(k));
  assert.ok(before.length > 4, '처음엔 체크박스가 여럿이어야 한다');

  // 명단을 줄이고 다시 그린다
  const rot = ss.getSheetByName('로테이션');
  const headers = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0];
  const sermonCol = headers.indexOf('설교') + 1;
  for (let r = 2; r <= 6; r++) rot._set(r, sermonCol, '');
  rot._set(2, sermonCol, '가목사');

  ctx.ceGenerateMonth(2026, 9);
  sh.checkboxes.forEach(k => {
    const [r, c] = k.split(',').map(Number);
    const value = sh._get(r, c);
    assert.ok(value === false || value === true,
      `${k} 에 체크박스 규칙이 남았는데 값은 ${JSON.stringify(value)} 이다`);
  });
});

/* ---------- 바뀐 자리에 붙는 메모 ---------- */

/** 실제로 쓰고 계신 명단 (기준일 2026-09-02). */
function realRotations() {
  return {
    '설교': ['김진혁', '김혜성', '이광현', '백주은', '이민희', '최세영', '김진혁',
      '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영'],
    '토요설교': ['손창민'],
    '기도 백업': ['이민희', '백주은', '박소영', '김혜성', '김진혁', '이광현']
  };
}

function preparedReal() {
  const made = prepared(realRotations());
  const settings = made.ss.getSheetByName('설정');
  for (let r = 1; r <= settings.getLastRow(); r++) {
    if (String(settings._get(r, 1)).trim() === '로테이션 시작일') settings._set(r, 2, '2026-09-02');
  }
  return made;
}

test('바꾼 자리가 없으면 그 줄이 나오지 않는다', () => {
  const { ctx } = prepared(fullRotations());
  const out = ctx.ceGenerateMonth(2026, 9);
  const notes = plain(out.notes).join('\n');
  assert.ok(notes.indexOf('순서를 바꾼 날') < 0, notes);
  assert.ok(notes.indexOf('검은 삼각형') < 0, notes);
});

/* ---------- 이름 체크는 한 사람씩만 ---------- */

/** 월별 표의 체크박스 칸 좌표를 모두 찾습니다. */
function checkboxCells(sh) {
  return [...sh.checkboxes].map(k => {
    const [row, col] = k.split(',').map(Number);
    return { row, col, name: String(sh._get(row - 1, col) || '') };
  }).sort((a, b) => a.row - b.row || a.col - b.col);
}

/** 사람이 칸을 체크한 것처럼 onEdit 을 부릅니다. */
function clickCheckbox(ctx, sh, cell, on) {
  sh._set(cell.row, cell.col, on === undefined ? true : on);
  ctx.onEdit({ range: sh.getRange(cell.row, cell.col) });
}

test('다른 사람을 체크하는 즉시(스크립트가 먼저 체크를 풀기 전에도) 색은 새 사람으로 바뀌고, 먼저 체크는 흐려진다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  assert.ok(sh.hiddenColumns.has(11), 'K열(바로 전 이름 칸)은 숨긴다');
  const boxes = checkboxCells(sh);
  const a = boxes.find(b => b.name === '설1');
  const b = boxes.find(b => b.name === '설2');
  const cellsOf = (name, paint) => [...paint.keys()].filter(k => {
    const [r, c] = k.split(',').map(Number);
    return r < tableEnd(5) + 2 && String(sh._get(r, c)) === name;
  });

  clickCheckbox(ctx, sh, a);                       // 설1 체크 (onEdit 까지)
  assert.strictEqual(String(sh._get(1, 11)), '설1', 'K1 에 지금 체크한 이름');
  let paint = paintedCells(sh);
  assert.ok(cellsOf('설1', paint).length > 0, '설1 칸이 칠해진다');

  // 설2 를 체크한 순간: onEdit 이 아직 안 돌아 둘 다 켜져 있어도
  sh._set(b.row, b.col, true);
  const fonts = new Map();
  paint = paintedCells(sh, fonts);
  assert.strictEqual(cellsOf('설1', paint).length, 0, '먼저 사람 색은 곧바로 사라진다');
  assert.ok(cellsOf('설2', paint).length > 0, '새 사람 색은 곧바로 나온다');
  assert.strictEqual(fonts.get(a.row + ',' + a.col), '#cccccc', '먼저 체크박스는 곧바로 흐려진다');
  assert.strictEqual(fonts.get(b.row + ',' + b.col), undefined, '새 체크박스는 그대로');

  // 이어서 onEdit 이 돌면 먼저 체크가 풀리고, 색은 그대로 새 사람
  ctx.onEdit({ range: sh.getRange(b.row, b.col), value: 'TRUE' });
  assert.strictEqual(sh._get(a.row, a.col), false);
  assert.strictEqual(String(sh._get(1, 11)), '설2');
  const fonts2 = new Map();
  paint = paintedCells(sh, fonts2);
  assert.strictEqual(cellsOf('설1', paint).length, 0);
  assert.ok(cellsOf('설2', paint).length > 0);
  assert.strictEqual(fonts2.size, 0, '흐린 체크박스가 남지 않는다');
});

test('체크를 다 풀었다가 바로 전 사람을 다시 체크해도 칠해진다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const a = checkboxCells(sh).find(b => b.name === '설1');
  clickCheckbox(ctx, sh, a);
  clickCheckbox(ctx, sh, a, false);                // 같은 칸을 다시 눌러 풂
  assert.strictEqual(paintedCells(sh).size, 0);
  sh._set(a.row, a.col, true);                     // 다시 체크한 순간 (onEdit 전)
  assert.ok([...paintedCells(sh).values()].length > 0, 'K1 에 같은 이름이 남아 있어도 하나만 켜져 있으면 칠한다');
});

test('빠르게 두 번 눌러 앞선 onEdit 이 이미 푼 체크면, 늦게 온 onEdit 은 아무것도 바꾸지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const boxes = checkboxCells(sh);
  const [a, b] = [boxes[0], boxes[1]];
  sh._set(a.row, a.col, true);
  sh._set(b.row, b.col, true);
  ctx.onEdit({ range: sh.getRange(b.row, b.col), value: 'TRUE' });   // b 의 onEdit 이 a 를 풂
  ctx.onEdit({ range: sh.getRange(a.row, a.col), value: 'TRUE' });   // 늦게 온 a 의 onEdit
  assert.strictEqual(sh._get(b.row, b.col), true, 'b 는 그대로 켜져 있다');
  assert.strictEqual(sh._get(a.row, a.col), false);
  assert.strictEqual(String(sh._get(1, 11)), b.name);
});

test('다른 사람을 체크하면 먼저 체크한 것이 풀린다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const boxes = checkboxCells(sh);
  assert.ok(boxes.length >= 3, '체크박스가 여러 개 있어야 한다');

  clickCheckbox(ctx, sh, boxes[0]);
  assert.strictEqual(sh._get(boxes[0].row, boxes[0].col), true);

  clickCheckbox(ctx, sh, boxes[1]);
  assert.strictEqual(sh._get(boxes[1].row, boxes[1].col), true, '새로 누른 것은 켜져 있다');
  assert.strictEqual(sh._get(boxes[0].row, boxes[0].col), false, '먼저 누른 것은 풀린다');

  // 켜진 것이 언제나 하나뿐이다
  assert.strictEqual(boxes.filter(b => sh._get(b.row, b.col) === true).length, 1);
});

test('줄이 달라도 한 사람씩만 체크된다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const boxes = checkboxCells(sh);
  const rows = boxes.map(b => b.row).filter((v, i, a) => a.indexOf(v) === i);
  assert.ok(rows.length >= 2, '체크박스 줄이 두 줄 이상이어야 한다: ' + rows.join(','));

  const first = boxes.filter(b => b.row === rows[0])[0];
  const second = boxes.filter(b => b.row === rows[1])[0];
  clickCheckbox(ctx, sh, first);
  clickCheckbox(ctx, sh, second);
  assert.strictEqual(sh._get(second.row, second.col), true);
  assert.strictEqual(sh._get(first.row, first.col), false, '윗줄 체크가 풀려야 한다');
});

test('체크를 풀 때는 다른 칸을 건드리지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const boxes = checkboxCells(sh);

  clickCheckbox(ctx, sh, boxes[0]);
  clickCheckbox(ctx, sh, boxes[0], false);     // 같은 칸을 다시 눌러 해제
  assert.strictEqual(boxes.filter(b => sh._get(b.row, b.col) === true).length, 0);
});

test('표의 다른 칸을 고쳐도 체크가 풀리지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const boxes = checkboxCells(sh);
  clickCheckbox(ctx, sh, boxes[0]);

  // 설교자 칸을 손으로 고치는 경우
  sh._set(4, 2, '손으로 적은 이름');
  ctx.onEdit({ range: sh.getRange(4, 2) });
  assert.strictEqual(sh._get(boxes[0].row, boxes[0].col), true, '체크는 그대로여야 한다');
  assert.strictEqual(sh._get(4, 2), '손으로 적은 이름');
});

test('다른 탭의 체크박스는 건드리지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const boxes = checkboxCells(sh);
  clickCheckbox(ctx, sh, boxes[0]);

  // 월별 표가 아닌 탭에서 체크하면 월별 표 체크는 그대로다
  const other = ss.insertSheet('내 메모');
  other._set(2, 2, true);
  ctx.onEdit({ range: other.getRange(2, 2) });
  assert.strictEqual(sh._get(boxes[0].row, boxes[0].col), true);
  assert.strictEqual(other._get(2, 2), true);
});

test('달이 둘이면 서로 다른 표의 체크는 서로 간섭하지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  const sep = ss.getSheetByName('2026-09');
  const oct = ss.getSheetByName('2026-10');

  const sepBox = checkboxCells(sep)[0];
  const octBox = checkboxCells(oct)[0];
  clickCheckbox(ctx, sep, sepBox);
  clickCheckbox(ctx, oct, octBox);

  assert.strictEqual(sep._get(sepBox.row, sepBox.col), true, '9월 체크는 남아 있어야 한다');
  assert.strictEqual(oct._get(octBox.row, octBox.col), true);
});

test('설명줄에는 색깔만 적고 괄호 설명은 붙이지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  let text = '';
  for (let r = 1; r <= sh.getLastRow(); r++) {
    const v = String(sh._get(r, 1) || '');
    if (v.indexOf('이름을 체크하면') === 0) text = v;
  }
  assert.ok(text, '설명줄을 찾지 못했다');
  assert.ok(text.indexOf('노랑') >= 0 && text.indexOf('연한 초록') >= 0 && text.indexOf('기도 백업은 하늘색') >= 0, text);
  assert.ok(text.indexOf('(') < 0, '괄호 설명이 남아 있다: ' + text);
  assert.ok(text.indexOf('여러 명') < 0, text);
  assert.ok(text.indexOf('한 사람씩만') < 0, text);
});

/* ---------- 같은 요일 설교: 월요일 1번, 다른 요일 2번까지 ---------- */

/** 평일이 주 5칸이라 명단이 5명이면 매주 같은 요일에 같은 사람이 섭니다. */
function fiveSermons() {
  const r = fullRotations();
  r['설교'] = ['설1', '설2', '설3', '설4', '설5'];
  return r;
}

test('표에서도 월요일 1번, 다른 요일 2번을 넘지 않는다', () => {
  const { ctx, ss } = prepared(fiveSermons());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  // 첫 블록 월요일부터 날짜를 되살려 그 달 칸만 셉니다
  const first = new Date(Date.UTC(2026, 8, 1));
  const start = new Date(first.getTime() - (first.getUTCDay() - 1) * 86400000);
  const count = {};
  let base = 3, w = 0;
  while (String(sh._get(base, 1)) === 'Date') {
    for (let c = 2; c <= 6; c++) {           // 월~금만 (토요일은 명단이 따로 돕니다)
      const iso = new Date(start.getTime() + (w * 7 + (c - 2)) * 86400000).toISOString().slice(0, 10);
      if (iso.slice(0, 7) !== '2026-09') continue;
      const name = String(sh._get(base + 1, c) || '');   // 설교자 줄
      if (!name) continue;
      const k = c + '/' + name;
      count[k] = (count[k] || 0) + 1;
      const max = c === 2 ? 1 : 2;           // B열 = 월요일
      assert.ok(count[k] <= max,
        iso + ' 설교 ' + name + ' 가 그 요일에 ' + count[k] + '번 (' + max + '번까지여야 한다)');
    }
    base += BLK; w++;
  }
  assert.ok(Object.keys(count).length > 0, '센 칸이 없다');
});

test('바꾼 칸에 메모가 붙고 배정 직후에도 알려 준다', () => {
  const { ctx, ss } = prepared(fiveSermons());
  const out = ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  // 설교자 줄(Date+1)에 메모가 붙는다
  const pick = rows => [...sh.notes.entries()]
    .filter(([k]) => rows.indexOf(Number(k.split(',')[0])) >= 0)
    .map(([, v]) => String(v));
  const sermonNotes = pick([0, 1, 2, 3, 4].map(w => blk(w) + 1));
  assert.ok(sermonNotes.some(n => n.indexOf('설교가 두 번째라') >= 0), sermonNotes.join(' | '));
  assert.ok(sermonNotes.every(n => n.indexOf('방송실') < 0), sermonNotes.join(' | '));

  const summary = plain(out.notes).join('\n');
  assert.ok(summary.indexOf('같은 요일 횟수(월요일 1번, 다른 요일 2번)를 넘어 순서를 바꾼 날') >= 0, summary);
  assert.ok(summary.indexOf('방송실') < 0, summary);
  assert.deepStrictEqual(plain(out.warnings), [], '풀렸으면 경고가 없어야 한다');
});

test('못 풀면 진한 빨강과 함께 이유를 알려 준다', () => {
  // 설교 명단이 한 명뿐이면 매일 그 사람이라 요일을 바꿔도 소용이 없다
  const { ctx, ss } = prepared({ '설교': ['설1'] });
  const out = ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');

  assert.ok(out.warnings.join(' ').indexOf('2번 이상입니다') >= 0, plain(out.warnings).join(' '));
  assert.ok(out.notes.join(' ').indexOf('명단에 사람을 더 넣으면') >= 0, plain(out.notes).join(' '));
  // 두 번째가 되는 칸이 진한 빨강
  let painted = 0;
  [0, 1, 2, 3, 4].map(w => blk(w) + 1).forEach(r => {
    for (let c = 2; c <= 6; c++) if (sh.getRange(r, c).getBackground() === '#ea9999') painted++;
  });
  assert.ok(painted > 0, '못 푼 칸을 진한 빨강으로 표시해야 한다');
});

test('다음 날이 아닌 날과 바꾸면 그 이유를 메모와 안내창에 보여 준다', () => {
  // 12월 명단 그대로. 12/21(월)이 월요일 두 번째인데, 다음 날(12/22) 사람은 이미 12/7 월요일에 섰다
  const { ctx, ss } = preparedReal();
  setList(ss, '설교', ['김혜성', '이광현', '백주은', '이민희', '최세영', '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영']);
  const out = ctx.ceGenerateMonth(2026, 12);
  const summary = plain(out.notes).join('\n');
  assert.ok(summary.indexOf('다음 날이 아닌 날과 바꾼 이유:') >= 0, summary);
  const line = summary.split('\n').filter(l => l.indexOf('12/21(월) →') >= 0)[0] || '';
  assert.ok(/12\/2\d 과 바꿈 — 다음 날\(12\/22\) .+ 님은 이미 .+ 월요일에 서서 월요일로 옮기면 두 번째가 됨/.test(line),
    summary);
  // 그 칸 메모에도 같은 이유가 붙는다
  const sh = ss.getSheetByName('2026-12');
  const notes = [...sh.notes.values()].map(String);
  assert.ok(notes.some(n => n.indexOf('다음 날(12/22)') >= 0), notes.join(' | '));
});

test('토요일 설교가 되풀이되어도 경고하지 않는다', () => {
  // 토요설교가 한 명이면 그 달 토요일마다 같은 사람입니다. 바꿀 방법이 없으니 알리지 않습니다.
  const { ctx } = prepared(fullRotations());
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.ok(out.warnings.join(' ').indexOf('번 이상입니다') < 0, plain(out.warnings).join(' '));
});

/* ---------- 명단이 바뀌어도 지난달은 흔들리지 않는다 ---------- */

/** 한 명단의 이름을 통째로 바꿔 끼웁니다. */
function setList(ss, header, names) {
  const rot = ss.getSheetByName('로테이션');
  const H = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0];
  const col = H.indexOf(header) + 1;
  assert.ok(col > 0, header + ' 열을 못 찾음');
  for (let r = 2; r <= 40; r++) rot._set(r, col, '');
  names.forEach((n, i) => rot._set(2 + i, col, n));
}

/** 그 시트의 Date 줄과 설교자 줄을 통째로 찍어 비교용으로 씁니다. */
function snapshot(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh) return null;
  const rows = [];
  let base = 3;
  while (String(sh._get(base, 1)) === 'Date') {
    rows.push([2, 3, 4, 5, 6, 7].map(c =>
      [1, 2].map(k => String(sh._get(base + k, c) || '')).join('/')).join(' ') + ' | ' +
      [BCOL, UCOL].map(c => [0, 1, 2].map(k => String(sh._get(base + k, c) || '')).join('/')).join(' '));
    base += BLK;
  }
  return rows.join('\n');
}

test('명단에서 한 명을 빼도 이미 만들어 둔 달은 그대로다', () => {
  const { ctx, ss } = prepared(fullRotations());
  [[2026, 9], [2026, 10], [2026, 11]].forEach(mm => ctx.ceGenerateMonth(mm[0], mm[1]));
  const before = {
    '2026-09': snapshot(ss, '2026-09'),
    '2026-10': snapshot(ss, '2026-10'),
    '2026-11': snapshot(ss, '2026-11')
  };

  // 설교 명단 가운데에서 한 명을 뺀다
  setList(ss, '설교', ['설1', '설2', '설4', '설5', '설6', '설7']);
  ctx.ceGenerateMonth(2026, 12);

  Object.keys(before).forEach(ym => {
    assert.strictEqual(snapshot(ss, ym), before[ym], ym + ' 표가 바뀌었다');
  });
});

test('새 달은 지난달 마지막 사람 다음부터 새 명단으로 이어 간다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  const nov = ss.getSheetByName('2026-11');

  // 11월 마지막 평일(11/30 월) 설교자
  let base = 3, lastName = '';
  while (String(nov._get(base, 1)) === 'Date') {
    for (let c = 2; c <= 7; c++) {
      if (String(nov._get(base, c)) === '30' && base > 3) lastName = String(nov._get(base + 1, c) || '');
    }
    base += BLK;
  }
  assert.ok(lastName, '11/30 설교자를 못 찾았다');

  // 11/30 에 선 사람 '다음 차례' 가 누구였는지 옛 명단에서 집어 둔다
  const was = fullRotations()['설교'];
  const nextUp = was[(was.indexOf(lastName) + 1) % was.length];

  // 그 '다음 차례' 가 아닌 다른 사람을 명단에서 뺀다
  const removed = was.filter(n => n !== lastName && n !== nextUp)[0];
  const list = was.filter(n => n !== removed);
  setList(ss, '설교', list);
  ctx.ceGenerateMonth(2026, 12);
  const dec = ss.getSheetByName('2026-12');

  let first = '';
  for (let c = 2; c <= 7; c++) {
    if (String(dec._get(3, c)) === '1') first = String(dec._get(4, c) || '');
  }
  assert.strictEqual(first, nextUp,
    '11/30 이 ' + lastName + ' 였으니 12/1 은 그 다음인 ' + nextUp + ' 이어야 한다 (' +
    removed + ' 를 뺀 뒤)');
});

test('지난달 마지막 사람 바로 뒤에 새 사람을 넣으면 새 달은 그 사람부터', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  const before = snapshot(ss, '2026-11');
  const nov = ss.getSheetByName('2026-11');
  let base = 3, lastName = '';
  while (String(nov._get(base, 1)) === 'Date') {
    for (let c = 2; c <= 7; c++) {
      if (String(nov._get(base, c)) === '30' && base > 3) lastName = String(nov._get(base + 1, c) || '');
    }
    base += BLK;
  }
  const was = fullRotations()['설교'];
  const at = was.indexOf(lastName);
  const list = was.slice(0, at + 1).concat(['새사람'], was.slice(at + 1));
  setList(ss, '설교', list);
  ctx.ceGenerateMonth(2026, 12);
  const dec = ss.getSheetByName('2026-12');
  let first = '';
  for (let c = 2; c <= 7; c++) {
    if (String(dec._get(3, c)) === '1') first = String(dec._get(4, c) || '');
  }
  assert.strictEqual(first, '새사람', lastName + ' 다음에 넣은 사람부터 12월이 시작해야 한다');
  assert.strictEqual(snapshot(ss, '2026-11'), before, '11월 표는 그대로');
});

test('지난달 마지막 사람이 명단에서 빠지면 그 다음 차례가 이어받는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  const nov = ss.getSheetByName('2026-11');

  let base = 3, lastName = '';
  while (String(nov._get(base, 1)) === 'Date') {
    for (let c = 2; c <= 7; c++) {
      if (String(nov._get(base, c)) === '30' && base > 3) lastName = String(nov._get(base + 1, c) || '');
    }
    base += BLK;
  }
  const was = fullRotations()['설교'];
  const nextUp = was[(was.indexOf(lastName) + 1) % was.length];

  // 마지막에 선 사람을 빼 버린다
  setList(ss, '설교', was.filter(n => n !== lastName));
  ctx.ceGenerateMonth(2026, 12);
  const dec = ss.getSheetByName('2026-12');
  let first = '';
  for (let c = 2; c <= 7; c++) {
    if (String(dec._get(3, c)) === '1') first = String(dec._get(4, c) || '');
  }
  assert.strictEqual(first, nextUp,
    lastName + ' 를 뺐으니 12/1 은 그 다음이던 ' + nextUp + ' 이어야 한다');
});

test('앞뒤 달 칸은 그 달 시트에서 그대로 읽어 온다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  const nov = ss.getSheetByName('2026-11');
  // 11/30 은 11월 시트 마지막 블록, 12월 시트 첫 블록에 함께 나온다
  const novAt30 = (() => {
    let base = 3;
    while (String(nov._get(base, 1)) === 'Date') {
      for (let c = 2; c <= 7; c++) {
        if (String(nov._get(base, c)) === '30' && base > 3) {
          return [1, 2].map(k => String(nov._get(base + k, c) || ''));
        }
      }
      base += BLK;
    }
    return null;
  })();
  assert.ok(novAt30);

  setList(ss, '설교', ['설1', '설2', '설4', '설5', '설6', '설7']);
  ctx.ceGenerateMonth(2026, 12);
  const dec = ss.getSheetByName('2026-12');
  let decAt30 = null;
  for (let c = 2; c <= 7; c++) {
    if (String(dec._get(3, c)) === '30') decAt30 = [1, 2].map(k => String(dec._get(3 + k, c) || ''));
  }
  assert.ok(decAt30, '12월 시트 첫 블록에서 11/30 을 못 찾았다');
  assert.deepStrictEqual(decAt30, novAt30, '같은 날짜인데 두 시트가 다르다');
});

test('순번은 숨김 탭에 저장하지 않고 지난달 표의 이름으로 잇는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  assert.strictEqual(ss.getSheetByName('_순번저장'), null, '_순번저장 탭을 만들면 안 된다');
});

test('지난달을 다시 만들려고 하면 알려 준다', () => {
  const { ctx } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  const back = ctx.ceGenerateMonth(2026, 10);
  assert.ok(back.notes.join(' ').indexOf('뒤 달') >= 0, plain(back.notes).join(' | '));
  // 맨 뒤 달을 만들 때는 그런 말이 없다
  const fresh = ctx.ceGenerateMonth(2027, 3);
  assert.ok(fresh.notes.join(' ').indexOf('뒤 달') < 0, plain(fresh.notes).join(' | '));
});

/* ---------- 달력에 '빈칸' 이라고 적으면 ---------- */

test("'빈칸' 은 휴일 명단을 쓰지 않고 칸을 비운다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 11);
  const cal = ss.getSheetByName('달력(예외자)');
  const a = findDayCell(cal, 11), b = findDayCell(cal, 12);
  cal._set(a.row, a.col, '휴일');
  cal._set(b.row, b.col, '빈칸');

  const out = ctx.ceGenerateMonth(2026, 11);
  const sh = ss.getSheetByName('2026-11');
  const at = day => {
    let base = 3;
    while (String(sh._get(base, 1)) === 'Date') {
      for (let c = 2; c <= 7; c++) {
        if (String(sh._get(base, c)) === String(day) && base > 3) {
          return { row: base + 1, col: c, sermon: String(sh._get(base + 1, c) || '') };
        }
      }
      base += BLK;
    }
    return null;
  };
  const hol = at(11), blank = at(12);
  assert.strictEqual(hol.sermon, '휴설1', '휴일은 휴일 명단에서 채운다');
  assert.strictEqual(blank.sermon, '', '빈칸은 아무도 세우지 않는다');
  assert.strictEqual(sh.notes.get(blank.row + ',' + blank.col), '빈칸 — 직접 입력하세요');
  assert.strictEqual(sh.notes.get((blank.row - 1) + ',' + blank.col), undefined, '빈칸 메모는 설교자 칸에만');
  assert.strictEqual(sh.notes.get((hol.row - 1) + ',' + hol.col), undefined, '휴일 메모는 설교자 칸에만');
  assert.strictEqual(sh.getRange(blank.row, blank.col).getBackground(), '#efefef', '빈칸도 따로 칠하지 않는다 (설교자 줄 회색 띠 그대로)');
  // '전원 예외' 로 잘못 알리지 않는다
  assert.ok(out.warnings.join(' ').indexOf('2026-11-12') < 0, plain(out.warnings).join(' | '));
});

test("'빈칸' 만 쓰면 휴일 명단이 비었다고 하지 않는다", () => {
  const rots = fullRotations();
  rots['휴일(설교)'] = [];
  const { ctx, ss } = prepared(rots);
  ctx.ceRenderCalendar(2026, 11);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 12);
  cal._set(c.row, c.col, '빈칸');

  const out = ctx.ceGenerateMonth(2026, 11);
  assert.ok(out.notes.join(' ').indexOf('휴일(설교)') < 0, plain(out.notes).join(' | '));
});

test("'빈칸' 은 명단에 없는 이름이라고 알리지 않는다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 11);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 12);
  cal._set(c.row, c.col, '빈칸, 없음, 직접입력');
  const out = ctx.ceGenerateMonth(2026, 11);
  assert.ok(out.notes.join(' ').indexOf('명단에 없는 이름') < 0, plain(out.notes).join(' | '));
});

/* ---------- 전체 점검에서 찾아 고친 것들 ---------- */

test('앞뒤 달 시트가 겹치는 날짜에서 같은 이름을 쓴다', () => {
  const { ctx, ss } = preparedReal();
  const seen = {}, seenWeek = {};
  let y = 2026, m = 9;
  for (let i = 0; i < 14; i++) {
    const out = ctx.ceGenerateMonth(y, m);
    const sh = ss.getSheetByName(out.sheetName);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const back = first.getUTCDay() === 0 ? 6 : first.getUTCDay() - 1;
    const start = new Date(first.getTime() - back * 86400000);
    let base = 3, w = 0;
    while (String(sh._get(base, 1)) === 'Date') {
      for (let c = 2; c <= 7; c++) {
        const iso = new Date(start.getTime() + (w * 7 + (c - 2)) * 86400000).toISOString().slice(0, 10);
        const cur = [1, 2].map(k => String(sh._get(base + k, c) || '')).join('|');
        if (seen[iso] && seen[iso].v !== cur) {
          assert.fail(iso + ' 가 ' + seen[iso].m + ' 시트와 ' + out.sheetName + ' 시트에서 다르다\n' +
            '  ' + seen[iso].m + ': ' + seen[iso].v + '\n  ' + out.sheetName + ': ' + cur);
        }
        seen[iso] = { m: out.sheetName, v: cur };
      }
      // 그 주 I열(기도 백업)·J열(현관안내)도 두 시트에서 같다
      const wk = new Date(start.getTime() + w * 7 * 86400000).toISOString().slice(0, 10);
      const side = [BCOL, UCOL].map(col => [0, 1, 2].map(k => String(sh._get(base + k, col) || '')).join('|')).join(' / ');
      if (seenWeek[wk] && seenWeek[wk].v !== side) {
        assert.fail(wk + ' 주 기도 백업·현관안내가 ' + seenWeek[wk].m + ' 시트와 ' + out.sheetName + ' 시트에서 다르다\n' +
          '  ' + seenWeek[wk].m + ': ' + seenWeek[wk].v + '\n  ' + out.sheetName + ': ' + side);
      }
      seenWeek[wk] = { m: out.sheetName, v: side };
      base += BLK; w++;
    }
    m++; if (m > 12) { m = 1; y++; }
  }
  assert.ok(Object.keys(seen).length > 300, '비교한 날이 ' + Object.keys(seen).length + '일');
});

test('11월 마지막 설교가 박소영이면, 바뀐 명단으로 12/1 은 이광현부터', () => {
  const { ctx, ss } = preparedReal();
  ctx.ceGenerateMonth(2026, 11);
  const nov = ss.getSheetByName('2026-11');
  let base = 3, last = 3;
  while (String(nov._get(base, 1)) === 'Date') { last = base; base += BLK; }
  assert.strictEqual(String(nov._get(last, 2)), '30', '11월 마지막 블록은 11/30(월)부터');
  nov._set(last + 1, 2, '박소영');

  setList(ss, '설교', ['김혜성', '이광현', '백주은', '이민희', '최세영', '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영']);
  setList(ss, '기도 백업', ['이민희', '백주은', '김혜성', '이광현']);
  setList(ss, '현관안내', ['백주은', '이광현', 'Janet 박', '이민희', '박소영', '김혜성']);
  const out = ctx.ceGenerateMonth(2026, 12);
  const dec = ss.getSheetByName('2026-12');

  // 첫 블록: 11/30(월) 1(화) 2(수) ...
  assert.deepStrictEqual(plain(readRow(dec, 3, 0)).slice(0, 3), ['30', '1', '2']);
  assert.strictEqual(String(dec._get(4, 2)), '박소영', '11/30 은 11월 시트 그대로');
  assert.strictEqual(String(dec._get(4, 3)), '이광현', '12/1 설교는 박소영 다음 이광현');
  assert.ok(plain(out.notes).join('\n').indexOf('방송') < 0, plain(out.notes).join('\n'));

  // 12/2·12/5 현관안내는 12월 몫이라 비지 않는다 (11/30 월요일 주라도)
  assert.strictEqual(String(dec._get(3, UCOL)), '(2,5)');
  assert.ok(String(dec._get(4, UCOL)).length > 0, '첫 주 현관안내가 비었다');
  assert.ok(String(dec._get(5, UCOL)).length > 0, '첫 주 현관안내 둘째가 비었다');
  assert.strictEqual(String(dec._get(3, BCOL)), '(2,5)');
  assert.ok(backupsAt(dec, 3).every(Boolean), '첫 주 기도 백업이 비었다');
});

test('예전 모양 지난달 시트(방송실 줄이 있는 표)도 이름으로 읽어 잇는다', () => {
  // 같은 11월을 지금 모양(세 줄 + I·J열)과 예전 모양들로 두고 12월 결과가 같은지 봅니다.
  // 예전 모양은 모두 기도 백업을 날짜 칸 아래 줄에, 현관안내를 I열에 두었습니다.
  //   'five'   - Date / 설교자 / 본문 / 기도 백업 / (둘째 칸)    — I열로 옮기기 바로 전 모양
  //   'four'   - Date / 설교자 / 기도 백업 / (둘째 칸)           — 본문 줄이 생기기 전 모양
  //   'comma'  - Date / 설교자 / 방송실 / 수요/토요(한 칸에 '이름, 이름')
  //   'cast5'  - Date / 설교자 / 방송실 / 수요/토요 서브 / (둘째 칸)
  function decWith(layout) {
    const { ctx, ss } = preparedReal();
    ctx.ceGenerateMonth(2026, 11);
    if (layout) {
      const nov = ss.getSheetByName('2026-11');
      const rows = [];
      let base = 3;
      while (String(nov._get(base, 1)) === 'Date') {
        // 1~8열은 그대로, 9열(I)에는 지금 J열 현관안내를 옮겨 둡니다
        const r = k => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(c => c === 9 ? (k <= 2 ? nov._get(base + k, UCOL) : '') : nov._get(base + k, c));
        const days = String(nov._get(base, BCOL)).match(/\d+/g) || [];
        const pair = backupsAt(nov, base);
        // 날짜 칸 아래 기도 백업 줄 (k 번째 사람)
        const sub = (k, label) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(c =>
          c === 1 ? label : (c <= 7 && days.indexOf(String(Number(nov._get(base, c)))) >= 0 ? pair[k] : ''));
        const cast = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(c => c === 1 ? '방송실' : c === 9 ? '' : '방송' + c);
        if (layout === 'five') {
          rows.push(r(0), r(1), r(2), sub(0, '기도 백업'), sub(1, ''));
        } else if (layout === 'four') {
          rows.push(r(0), r(1), sub(0, '기도 백업'), sub(1, ''));
        } else if (layout === 'comma') {
          const one = sub(0, '수요/토요'), two = sub(1, '');
          const both = one.map((v, i) => i === 0 || i === 8 ? v : [v, two[i]].filter(Boolean).join(', '));
          const cast4 = cast.slice(); cast4[8] = r(2)[8];
          rows.push(r(0), r(1), cast4, both);
        } else {
          const cast5 = cast.slice(); cast5[8] = r(2)[8];
          rows.push(r(0), r(1), cast5, sub(0, '수요/토요 서브'), sub(1, ''));
        }
        base += BLK;
      }
      const lastUshers = plain(ushersAt(nov, base - BLK)).filter(Boolean);
      const lastBackups = plain(backupsAt(nov, base - BLK)).filter(Boolean);
      ss.deleteSheet(nov);
      const old = ss.insertSheet('2026-11');
      old._set(2, 9, '현관안내(수,토)');
      rows.forEach((row, i) => row.forEach((v, j) => old._set(3 + i, 1 + j, v)));
      // 예전 표를 이름 그대로 읽는다
      const cells = plain(ctx.ceReadMonthCellsNow('2026-11'));
      assert.deepStrictEqual(cells.ushers['2026-11-30'], lastUshers, layout + ' 현관안내');
      assert.deepStrictEqual(cells.backups['2026-11-30'], lastBackups, layout + ' 기도 백업');
      assert.strictEqual(cells.backupLabels['2026-11-30'], '(2,5)', layout + ' 기도 백업 날');
      assert.deepStrictEqual(cells.days['2026-12-05'].subs, lastBackups, layout + ' 12/5 기도 백업');
      assert.deepStrictEqual(cells.days['2026-12-03'].subs, [], layout + ' 12/3 은 기도 백업 날이 아니다');
    }
    setList(ss, '설교', ['김혜성', '이광현', '백주은', '이민희', '최세영', '김혜성', '박소영', '이광현', '백주은', '이민희', '최세영']);
    setList(ss, '기도 백업', ['이민희', '백주은', '김혜성', '이광현']);
    ctx.ceGenerateMonth(2026, 12);
    return snapshot(ss, '2026-12');
  }
  const now = decWith('');
  assert.strictEqual(decWith('five'), now, '기도 백업 줄이 날짜 칸 아래 있던 다섯 줄짜리 표');
  assert.strictEqual(decWith('four'), now, '본문 줄이 없던 네 줄짜리 표');
  assert.strictEqual(decWith('comma'), now, '네 줄짜리 예전 표');
  assert.strictEqual(decWith('cast5'), now, '방송실이 있던 다섯 줄짜리 예전 표');
  assert.ok(now.indexOf('방송') < 0, '방송실 줄 이름이 섞여 들어왔다');
});

test("'휴일(현관안내)' 가 달력을 오가도 역할을 잃지 않는다", () => {
  const { ctx, ss } = preparedReal();
  ctx.ceRenderCalendar(2026, 11);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 18);
  cal._set(c.row, c.col, '휴일(현관안내)');

  ctx.ceRenderCalendar(2026, 12);
  ctx.ceRenderCalendar(2026, 11);
  const back = findDayCell(ss.getSheetByName('달력(예외자)'), 18);
  assert.strictEqual(String(cal._get(back.row, back.col)), '휴일(현관안내)',
    '역할이 날아가 그냥 휴일이 되면 안 된다');

  // 그 주 J열만 비고 설교는 그대로다
  ctx.ceGenerateMonth(2026, 11);
  const sh = ss.getSheetByName('2026-11');
  let base = 3, ushers = null, sermon = '';
  while (String(sh._get(base, 1)) === 'Date') {
    for (let col = 2; col <= 7; col++) {
      if (String(sh._get(base, col)) === '18') {
        ushers = ushersAt(sh, base);
        sermon = String(sh._get(base + 1, col) || '');
      }
    }
    base += BLK;
  }
  assert.ok(ushers, '18일을 못 찾았다');
  assert.strictEqual(ushers.join(''), '', '현관안내가 비어야 한다');
  assert.ok(sermon, '설교자는 그대로 있어야 한다');
});

test('역할 이름을 저장할 때 새 이름으로 적는다', () => {
  const { ctx } = load();
  assert.strictEqual(ctx.ceRoleLabel(ctx.CE_ROLE.BACKUP), '기도백업');
  assert.strictEqual(ctx.ceRoleLabel(ctx.CE_ROLE.USHER), '현관안내');
  assert.strictEqual(ctx.CE_ROLE.DOOR, undefined, '수요·토요를 따로 두지 않는다');
  assert.strictEqual(ctx.CE_ROLE.PRAISE, undefined, '수요·토요를 따로 두지 않는다');
  // 적은 것을 그대로 다시 읽을 수 있다
  [ctx.CE_ROLE.SERMON, ctx.CE_ROLE.BACKUP, ctx.CE_ROLE.USHER].forEach(role => {
    assert.strictEqual(ctx.ceNormalizeRole(ctx.ceRoleLabel(role)), role,
      ctx.ceRoleLabel(role) + ' 를 다시 읽지 못한다');
  });
  // 예전 이름도 여전히 읽힌다
  ['수요현관', '토요찬양', '수요백업', '기도 백업(수)', '기도 백업(토)', '수요기도백업', '토요기도백업']
    .forEach(old => assert.strictEqual(ctx.ceNormalizeRole(old), ctx.CE_ROLE.BACKUP, old));
  assert.strictEqual(ctx.CE_ROLE.BROADCAST, undefined, '방송실 역할은 없다');
});

test('그 달이 통째로 기준일 앞이면 막는다', () => {
  const { ctx } = preparedReal();            // 기준일 2026-09-02
  // 8월 격자에는 9/2~9/5 가 섞여 있지만, 8월은 통째로 기준일 앞이다
  assert.throws(() => ctx.ceGenerateMonth(2026, 8), /로테이션 시작일/);
  assert.throws(() => ctx.ceGenerateMonth(2026, 1), /로테이션 시작일/);
  // 기준일이 든 달은 만들 수 있다
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.strictEqual(out.sheetName, '2026-09');
});

test('요일 설정에 오타가 나면 빈 표를 만들지 않고 알려 준다', () => {
  const { ctx, ss } = preparedReal();
  const set = ss.getSheetByName('설정');
  const rowOf = key => {
    for (let r = 1; r <= set.getLastRow(); r++) {
      if (String(set._get(r, 1)).trim() === key) return r;
    }
    return 0;
  };
  const row = rowOf('새벽예배 요일');
  assert.ok(row > 0);

  set._set(row, 2, 'Mon,Tue');
  assert.throws(() => ctx.ceReadConfig(), /알아볼 수 없습니다/);
  set._set(row, 2, '일');
  assert.throws(() => ctx.ceReadConfig(), /월~토 중 하나는 있어야/);

  // 주일이 섞여 있으면 빼고 읽는다 (표가 월~토만 보여 주므로)
  set._set(row, 2, '일,월,화,수,목,금,토');
  assert.deepStrictEqual(plain(ctx.ceReadConfig().dawnDows), [1, 2, 3, 4, 5, 6]);

  // 비어 있으면 기본값
  set._set(row, 2, '');
  assert.deepStrictEqual(plain(ctx.ceReadConfig().dawnDows), [1, 2, 3, 4, 5, 6]);
});

/* ---------- 초기 설정 만들기 안내창 ---------- */

/** 8월 버전 시트를 그대로 만들어 둡니다 (예전 이름·예전 설명·_기록 탭). */
function oldVersionSheet() {
  const { ctx, ss } = load();
  const set = ss.insertSheet('설정');
  [['항목', '값', '설명'],
   ['로테이션 시작일', '2026-09-02', '이 날짜에 각 명단의 첫 번째 사람이 섭니다.'],
   ['새벽예배 요일', '월,화,수,목,금,토', '설교자와 방송실을 배정할 요일'],
   ['수요저녁 요일', '수', '수요저녁 현관 담당을 배정할 요일'],
   ['토요찬양 요일', '토', '토요찬양 담당을 배정할 요일. 같은 넷째 줄에 들어갑니다.']
  ].forEach((row, r) => row.forEach((v, c) => set._set(r + 1, c + 1, v)));

  const rot = ss.insertSheet('로테이션');
  [['설교', '김목사'], ['방송', '정집사'], ['수요현관', '오권사'], ['토요찬양', '서집사']]
    .forEach((col, c) => { rot._set(1, c + 1, col[0]); rot._set(2, c + 1, col[1]); });

  ss.insertSheet('_기록')._set(1, 1, '날짜');
  return { ctx, ss, set, rot };
}

test('예전 버전 시트를 올리면 무엇을 고쳤는지 알려 준다', () => {
  const { ctx } = oldVersionSheet();
  ctx.ceMenuSetup();
  const msg = ctx.__alerts ? ctx.__alerts.join('\n') : '';
  assert.ok(msg.indexOf('보완한 내용') >= 0, msg);
  assert.ok(msg.indexOf('수요저녁 요일·토요찬양 요일 → 기도 백업 요일') >= 0, msg);
  assert.ok(msg.indexOf('수요현관 → 기도 백업') >= 0, msg);
  // 예전 토요일 열은 지우고 지웠다고 알린다
  assert.ok(msg.indexOf('[토요찬양] 열(D열) 삭제') >= 0, msg);
  assert.ok(msg.indexOf('휴일(설교)') >= 0, msg);
  assert.ok(msg.indexOf('설명') >= 0, '설명을 맞췄다고 알려야 한다:\n' + msg);
  assert.ok(msg.indexOf('_기록') >= 0, '쓰지 않는 탭도 알려야 한다:\n' + msg);
});

test('값은 그대로 두고 이름과 설명만 바꾼다', () => {
  const { ctx, set, rot } = oldVersionSheet();
  ctx.ceMenuSetup();
  // 설정: 이름·설명은 바뀌고 값은 그대로
  // 수·토 두 줄이 '기도 백업 요일' 한 줄로 합쳐지고 값도 합쳐진다
  assert.strictEqual(set._get(4, 1), '기도 백업 요일');
  assert.strictEqual(set._get(4, 2), '수,토');
  assert.ok(String(set._get(4, 3)).indexOf('현관안내') >= 0, set._get(4, 3));
  for (let r = 1; r <= set.getLastRow(); r++) {
    assert.notStrictEqual(String(set._get(r, 1)), '토요찬양 요일', '합친 뒤 예전 줄은 남지 않는다');
  }
  // 로테이션: 머리글은 바뀌고 적어 둔 이름은 그대로
  assert.strictEqual(rot._get(1, 3), '기도 백업');
  assert.strictEqual(rot._get(2, 3), '오권사');
  // 예전 토요일 열은 지워지고, 그 오른쪽 열이 한 칸 당겨진다
  for (let c = 1; c <= rot.getLastColumn(); c++) {
    assert.notStrictEqual(String(rot._get(1, c)), '토요찬양', c + '열');
    assert.notStrictEqual(String(rot._get(2, c)), '서집사', c + '열');
  }
  assert.strictEqual(rot._get(1, 4), '토요설교', '지운 자리에 새 명단 열이 들어온다');
  // 설정 값이 살아 있으니 배정도 그대로 된다
  const cfg = ctx.ceReadConfig();
  assert.strictEqual(cfg.anchor, '2026-09-02');
  assert.deepStrictEqual(plain(cfg.backupDows), [3, 6]);
  assert.deepStrictEqual(plain(ctx.ceReadRotations().backup), ['오권사']);
});

test('두 번 눌러도 고칠 게 없다고 한다', () => {
  const { ctx } = oldVersionSheet();
  ctx.ceMenuSetup();
  ctx.__alerts.length = 0;
  ctx.ceMenuSetup();
  const msg = ctx.__alerts.join('\n');
  assert.ok(msg.indexOf('보완한 내용') < 0, '두 번째에는 고칠 게 없어야 한다:\n' + msg);
  assert.ok(msg.indexOf('이미 모두 있고') >= 0, msg);
  assert.ok(msg.indexOf('삭제') < 0, msg);
});

test('바로 전 버전(기도 백업 수·토 따로) 시트를 올리면 하나로 합친다', () => {
  const { ctx, ss } = load();
  const set = ss.insertSheet('설정');
  [['항목', '값', '설명'],
   ['로테이션 시작일', '2026-09-02', ''],
   ['새벽예배 요일', '월,화,수,목,금,토', ''],
   ['토요 별도 요일', '토', ''],
   ['기도 백업(수) 요일', '수', ''],
   ['기도 백업(토) 요일', '토', '']
  ].forEach((row, r) => row.forEach((v, c) => set._set(r + 1, c + 1, v)));
  const rot = ss.insertSheet('로테이션');
  [['설교', '김목사'], ['토요설교', '강목사'], ['기도 백업(수)', '오권사'], ['기도 백업(토)', '서집사'],
   ['휴일(설교)', '한목사'], ['현관안내', '고집사']]
    .forEach((col, c) => { rot._set(1, c + 1, col[0]); rot._set(2, c + 1, col[1]); });

  ctx.ceMenuSetup();
  const msg = ctx.__alerts.join('\n');
  assert.ok(msg.indexOf('기도 백업(수) 요일·기도 백업(토) 요일 → 기도 백업 요일') >= 0, msg);
  assert.ok(msg.indexOf('기도 백업(수) → 기도 백업') >= 0, msg);
  assert.ok(msg.indexOf('[기도 백업(토)] 열(D열) 삭제') >= 0, msg);
  assert.strictEqual(set._get(5, 1), '기도 백업 요일');
  assert.strictEqual(set._get(5, 2), '수,토');
  assert.strictEqual(String(set._get(6, 1) || ''), '처음부터 시작하는 달', '토요일 줄은 합쳐져 없어지고 새 항목이 그 아래 붙는다');
  assert.strictEqual(String(set._get(7, 1) || ''), '');
  assert.strictEqual(rot._get(1, 3), '기도 백업');
  assert.deepStrictEqual(plain(ctx.ceReadRotations().backup), ['오권사']);
  assert.deepStrictEqual(plain(ctx.ceReadConfig().backupDows), [3, 6]);
  // 토요일 열은 지워지고 나머지 명단은 그대로 읽힌다
  assert.deepStrictEqual(plain([1, 2, 3, 4, 5].map(c => rot._get(1, c))),
    ['설교', '토요설교', '기도 백업', '휴일(설교)', '현관안내']);
  assert.deepStrictEqual(plain(ctx.ceReadRotations().holidaySermon), ['한목사']);
  assert.deepStrictEqual(plain(ctx.ceReadRotations().usher), ['고집사']);
  // 머리글 메모도 열과 함께 옮겨 간다
  assert.ok(String(rot.notes.get('1,5') || '').indexOf('현관안내') >= 0 ||
    String(rot.notes.get('1,5') || '').length > 0, '현관안내 머리글 메모');
});

test('설정 탭 오른쪽에 배정 규칙을 한눈에 보여 준다', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const set = ss.getSheetByName('설정');
  assert.strictEqual(set._get(1, 5), '배정 규칙');
  const rules = {};
  for (let r = 2; r <= 20; r++) if (set._get(r, 5)) rules[set._get(r, 5)] = String(set._get(r, 6));
  ['차례', '설교', '기도 백업', '현관안내', '(하프)', '빠지는 사람', '휴일', '빈칸'].forEach(k =>
    assert.ok(rules[k], k + ' 규칙이 없다'));
  assert.ok(rules['설교'].indexOf('월요일은 1번, 다른 요일은 2번까지') >= 0, rules['설교']);
  assert.ok(rules['현관안내'].indexOf('설교자와는 겹쳐도') >= 0, rules['현관안내']);
  // 규칙 칸은 설정 항목으로 읽히지 않는다
  const cfg = ctx.ceReadConfig();
  assert.deepStrictEqual(plain(cfg.backupDows), [3, 6]);
  assert.strictEqual(set._get(1, 4) || '', '', 'D열은 비워 띄운다');
});

test('예전 설정 탭에도 배정 규칙을 붙이고, 다시 눌러도 그대로다', () => {
  const { ctx, ss } = oldVersionSheet();
  ctx.ceMenuSetup();
  const set = ss.getSheetByName('설정');
  assert.strictEqual(set._get(1, 5), '배정 규칙');
  assert.ok(ctx.__alerts.join('\n').indexOf('설명') >= 0);
  // 규칙 안내가 설정 값을 밀어내지 않는다
  assert.strictEqual(set._get(2, 1), '로테이션 시작일');
  assert.strictEqual(set._get(2, 2), '2026-09-02');
  // 새 항목이 생겨도 규칙 안내 아래가 아니라 설정 항목 바로 아래에 붙는다
  for (let r = 2; r <= 6; r++) assert.ok(set._get(r, 1), r + '행 A열이 비었다');
  assert.strictEqual(String(set._get(7, 1) || ''), '');
  // 누가 규칙 문구를 지워도 다시 누르면 되살아난다
  set._set(5, 6, '');
  ctx.__alerts.length = 0;
  ctx.ceMenuSetup();
  assert.ok(String(set._get(5, 6)).length > 10);
  assert.ok(ctx.__alerts.join('\n').indexOf('설명 1개를 최신 내용으로') >= 0, ctx.__alerts.join('\n'));
});

/* ---------- 리셋: 로테이션을 처음부터 다시 ---------- */

/** 월별 표에서 그 달 평일 설교자를 날짜 순으로 읽습니다. */
function sermonsOf(sh, ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const back = first.getUTCDay() === 0 ? 6 : first.getUTCDay() - 1;
  const start = new Date(first.getTime() - back * 86400000);
  const out = [];
  let base = 3, w = 0;
  while (String(sh._get(base, 1)) === 'Date') {
    for (let c = 2; c <= 7; c++) {
      const iso = new Date(start.getTime() + (w * 7 + (c - 2)) * 86400000).toISOString().slice(0, 10);
      if (iso.slice(0, 7) === ym) out.push({ iso, dow: c - 1, name: String(sh._get(base + 1, c) || '') });
    }
    base += BLK; w++;
  }
  return out;
}

test('리셋한 달은 모든 명단이 맨 위 사람부터 시작한다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  // 그냥 이어 가면 11월 첫날은 맨 위 사람이 아니다
  ctx.ceGenerateMonth(2026, 11);
  const plainNov = sermonsOf(ss.getSheetByName('2026-11'), '2026-11');
  assert.notStrictEqual(plainNov[0].name, '설1', '이어서 돌 때는 설1 부터가 아니다 (테스트 전제)');

  assert.strictEqual(ctx.ceSetRestartMonth(2026, 11), '2026-11');
  assert.strictEqual(ctx.ceReadConfig().restartYm, '2026-11');
  const out = ctx.ceGenerateMonth(2026, 11);
  const sh = ss.getSheetByName('2026-11');
  const nov = sermonsOf(sh, '2026-11');
  // 11/2(월)이 평일 첫날 → 설1, 이어서 설2 …
  assert.deepStrictEqual(plain(nov.filter(d => d.dow <= 5).slice(0, 5).map(d => d.name)), ['설1', '설2', '설3', '설4', '설5']);
  assert.strictEqual(nov.filter(d => d.dow === 6)[0].name, '토설1', '토요설교도 맨 위부터');
  // 기도 백업·현관안내도 맨 위부터
  // 11월 첫 기도 백업 주는 11/4(수) 블록 (첫 블록은 10/28 이 든 10월 몫)
  const base = blk(1);
  assert.strictEqual(String(sh._get(base, 4)), '4');
  assert.deepStrictEqual(plain(backupsAt(sh, base)), ['백1', '백2']);
  assert.strictEqual(String(sh._get(base, BCOL)), '(4,7)');
  assert.strictEqual(String(sh._get(base + 1, UCOL)), '안1', '현관안내도 맨 위부터');
  assert.ok(plain(out.notes).join('\n').indexOf('맨 위 사람부터 다시 시작했습니다') >= 0, plain(out.notes).join('\n'));
});

test('리셋한 달 표에는 지난달 순서자가 보이지 않는다 (날짜는 흐리게 남는다)', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  ctx.ceSetRestartMonth(2026, 11);
  ctx.ceGenerateMonth(2026, 11);
  const sh = ss.getSheetByName('2026-11');
  // 11/1 이 일요일이라 첫 블록(3~5줄)은 10/26 ~ 10/31 지난달 칸뿐입니다.
  assert.deepStrictEqual(plain([2, 3, 4, 5, 6, 7].map(c => String(sh._get(3, c)))), ['26', '27', '28', '29', '30', '31'], '날짜는 남는다');
  for (let c = 2; c <= 7; c++) {
    assert.strictEqual(String(sh._get(4, c)), '', '4줄 ' + c + '열 지난달 이름이 보인다');
  }
  assert.strictEqual(String(sh._get(3, BCOL)), '(28,31)', '기도 백업 머리글 날짜는 남는다');
  assert.strictEqual(String(sh._get(3, UCOL)), '(28,31)', '현관안내 머리글 날짜는 남는다');
  for (let r = 4; r <= 5; r++) {
    assert.strictEqual(String(sh._get(r, BCOL)), '', '지난달 몫 기도 백업이 보인다');
    assert.strictEqual(String(sh._get(r, UCOL)), '', '지난달 몫 현관안내가 보인다');
  }
  // 11월 칸은 그대로 채워진다
  assert.strictEqual(String(sh._get(blk(1) + 1, 2)), '설1');
  // 10월 표는 그대로 이름이 있다
  const oct = ss.getSheetByName('2026-10');
  assert.ok(sermonsOf(oct, '2026-10').every(d => d.name), '10월 표는 그대로');
});

test('리셋한 달 첫 주가 두 달에 걸치면 지난달 날만 비운다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 10);
  const sh = ss.getSheetByName('2026-10');
  // 첫 블록: 9/28(월) 9/29 9/30 | 10/1(목) 10/2 10/3
  assert.deepStrictEqual(plain([2, 3, 4, 5, 6, 7].map(c => String(sh._get(3, c)))), ['28', '29', '30', '1', '2', '3']);
  for (let c = 2; c <= 4; c++) {
    assert.strictEqual(String(sh._get(4, c)), '', '9월 칸 4줄 ' + c + '열');
  }
  assert.strictEqual(String(sh._get(4, 5)), '설1', '10/1 은 맨 위 사람');
  assert.ok(String(sh._get(4, 6)) && String(sh._get(4, 7)), '10월 칸은 채워진다');
  // 그 주 기도 백업·현관안내는 10/3(토) 몫만 이 달이 맨 위부터 세운다 (9/30 몫은 9월 표에)
  assert.strictEqual(String(sh._get(3, BCOL)), '(3)');
  assert.deepStrictEqual(plain(backupsAt(sh, 3)), ['백1', '백2']);
  assert.strictEqual(String(sh._get(3, UCOL)), '(3)');
  assert.deepStrictEqual(plain(ushersAt(sh, 3)), ['안1', '안2']);
  // 리셋하지 않은 다음 달은 지난달(10월) 칸 이름을 그대로 보여 준다
  ctx.ceGenerateMonth(2026, 11);
  ctx.ceGenerateMonth(2026, 12);
  const dec = ss.getSheetByName('2026-12');
  assert.strictEqual(String(dec._get(3, 2)), '30');
  assert.ok(String(dec._get(4, 2)), '12월 표의 11/30 칸은 이름이 보인다');
  const nov = ss.getSheetByName('2026-11');
  let last = 3;
  while (String(nov._get(last + BLK, 1)) === 'Date') last += BLK;
  assert.strictEqual(String(nov._get(last, 2)), '30');
  assert.strictEqual(String(dec._get(4, 2)), String(nov._get(last + 1, 2)), '11/30 은 두 표에서 같은 이름');
});

test('리셋한 달 다음 달은 리셋한 달에 이어서 돈다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 11);
  const oct = sermonsOf(ss.getSheetByName('2026-10'), '2026-10').filter(d => d.dow <= 5);
  const nov = sermonsOf(ss.getSheetByName('2026-11'), '2026-11').filter(d => d.dow <= 5);
  const list = ['설1', '설2', '설3', '설4', '설5', '설6', '설7'];
  // 10월 마지막 평일 설교자 다음 사람이 11월 첫 평일 (같은 요일 규칙으로 바뀐 경우는 순서 기준)
  const lastIdx = (oct.length) % list.length;           // 10월 평일 수만큼 돌았다
  assert.strictEqual(oct[0].name, '설1');
  const novFirst = nov[0].name;
  assert.strictEqual(novFirst, list[lastIdx], '11월은 10월에 이어서: ' + novFirst);
  // 9월 표는 그대로
  assert.ok(ss.getSheetByName('2026-09'));
});

test('리셋한 달 표가 아직 없어도 그 뒤 달은 리셋 기준으로 이어 간다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  // 10월은 만들지 않고 11월부터 만든다
  ctx.ceGenerateMonth(2026, 11);
  const a = sermonsOf(ss.getSheetByName('2026-11'), '2026-11').map(d => d.name).join(',');
  // 10월을 만든 뒤 11월을 만든 결과와 같아야 한다
  const two = prepared(fullRotations());
  two.ctx.ceGenerateMonth(2026, 9);
  two.ctx.ceSetRestartMonth(2026, 10);
  two.ctx.ceGenerateMonth(2026, 10);
  two.ctx.ceGenerateMonth(2026, 11);
  const b = sermonsOf(two.ss.getSheetByName('2026-11'), '2026-11').map(d => d.name).join(',');
  assert.strictEqual(a, b);
});

test('리셋한 달보다 앞 달은 그대로 지난달에 이어서 만든다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  const before = sermonsOf(ss.getSheetByName('2026-10'), '2026-10').map(d => d.name).join(',');
  ctx.ceSetRestartMonth(2026, 11);
  const out = ctx.ceGenerateMonth(2026, 10);
  const after = sermonsOf(ss.getSheetByName('2026-10'), '2026-10').map(d => d.name).join(',');
  assert.strictEqual(after, before);
  assert.ok(plain(out.notes).join('\n').indexOf('리셋과 상관없이') >= 0, plain(out.notes).join('\n'));
});

test('리셋한 달 앞 달 표의 마지막 줄(리셋한 달 날짜)도 같은 이름이다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  ctx.ceSetRestartMonth(2026, 12);
  ctx.ceGenerateMonth(2026, 11);          // 마지막 줄이 11/30 ~ 12/5
  ctx.ceGenerateMonth(2026, 12);
  const nov = ss.getSheetByName('2026-11');
  const dec = ss.getSheetByName('2026-12');
  let last = 3;
  while (String(nov._get(last + BLK, 1)) === 'Date') last += BLK;
  assert.strictEqual(String(nov._get(last, 3)), '1', '11월 표 마지막 줄 화요일이 12/1');
  assert.strictEqual(String(nov._get(last + 1, 3)), '설1', '12/1 은 맨 위 사람');
  assert.strictEqual(String(dec._get(3, 3)), '1');
  for (let c = 3; c <= 7; c++) {
    assert.strictEqual(String(nov._get(last + 1, c)), String(dec._get(4, c)), c + '열 설교자가 두 표에서 다르다');
  }
});

test('리셋 칸을 비우면 다시 지난달에 이어서 돈다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  const plainNov = (ctx.ceGenerateMonth(2026, 11), sermonsOf(ss.getSheetByName('2026-11'), '2026-11').map(d => d.name).join(','));
  ctx.ceSetRestartMonth(2026, 11);
  ctx.ceGenerateMonth(2026, 11);
  const set = ss.getSheetByName('설정');
  for (let r = 1; r <= set.getLastRow(); r++) if (set._get(r, 1) === '처음부터 시작하는 달') set._set(r, 2, '');
  ctx.ceGenerateMonth(2026, 11);
  assert.strictEqual(sermonsOf(ss.getSheetByName('2026-11'), '2026-11').map(d => d.name).join(','), plainNov);
});

test('리셋 칸에 알아볼 수 없는 값이 있으면 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  const set = ss.getSheetByName('설정');
  for (let r = 1; r <= set.getLastRow(); r++) if (set._get(r, 1) === '처음부터 시작하는 달') set._set(r, 2, '다음달');
  assert.throws(() => ctx.ceReadConfig(), /처음부터 시작하는 달\] 을 알아볼 수 없습니다/);
});

test('리셋 메뉴는 달을 물어 설정에 적고 안내한다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.__prompt.text = '2027-01';
  ctx.ceMenuRestart();
  assert.strictEqual(ctx.ceReadConfig().restartYm, '2027-01');
  const msg = ctx.__alerts.join('\n');
  assert.ok(msg.indexOf('[2027-01] 부터 로테이션을 처음부터 다시 시작') >= 0, msg);
});

test('메뉴에는 배정표 만들기, 리셋, 초기 설정 만들기가 있다', () => {
  const { ctx } = load();
  ctx.onOpen();
  assert.strictEqual(ctx.__menus.length, 1);
  const labels = ctx.__menus[0].items.filter(i => !i.separator).map(i => i.label);
  assert.deepStrictEqual(plain(labels), ['새벽설교 배정표 만들기', '로테이션 처음부터 다시 시작 (리셋)', '초기 설정 만들기']);
});

/* ---------- 코드 점검에서 고친 것들 ---------- */

/** 로테이션 탭의 그 머리글 열에 이름을 다시 적습니다. */
function putList(ss, header, names) {
  const rot = ss.getSheetByName('로테이션');
  const H = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0];
  const col = H.indexOf(header) + 1;
  assert.ok(col > 0, header + ' 열을 못 찾음');
  for (let r = 2; r <= 40; r++) rot._set(r, col, '');
  names.forEach((n, i) => rot._set(2 + i, col, n));
}

/** 그 시트의 마지막 블록 Date 줄 번호 */
function lastBlock(sh) {
  let last = 3;
  while (String(sh._get(last + BLK, 1)) === 'Date') last += BLK;
  return last;
}

test('리셋할 달을 미리 적어 두어도 그 앞 달은 지난달 표에 이어서 만든다', () => {
  function octWeekdays(withReset) {
    const { ctx, ss } = prepared(fullRotations());
    ctx.ceGenerateMonth(2026, 9);
    putList(ss, '설교', ['새1', '설1', '설2', '설3', '설4', '설5', '설6', '설7']);
    if (withReset) ctx.ceSetRestartMonth(2026, 12);
    const out = ctx.ceGenerateMonth(2026, 10);
    return { names: sermonsOf(ss.getSheetByName('2026-10'), '2026-10').map(d => d.name).join(','), notes: plain(out.notes).join('\n') };
  }
  const a = octWeekdays(false);
  const b = octWeekdays(true);
  assert.strictEqual(b.names, a.names, '12월 리셋을 적어 두었다고 10월이 달라지면 안 된다');
  assert.ok(b.notes.indexOf('리셋과 상관없이') >= 0, b.notes);
});

test('리셋한 달이 목요일에 시작하면 첫 토요일 기도 백업·현관안내를 맨 위부터 채운다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 10);
  const sh = ss.getSheetByName('2026-10');
  // 첫 블록 9/28 ~ 10/3. 9/30(수)은 9월 날이라 비우고, 10/3(토)부터는 10월이 맨 위부터 세운다
  assert.strictEqual(String(sh._get(3, 7)), '3');
  assert.strictEqual(String(sh._get(3, BCOL)), '(3)', '기도 백업 머리글은 이 달 날짜만 (9/30 은 지난달 순서자라 안 보인다)');
  assert.deepStrictEqual(plain(subsOn(sh, '2026-10', '2026-09-30')), ['', '']);
  assert.deepStrictEqual(plain(backupsAt(sh, 3)), ['백1', '백2'], '10/3 기도 백업');
  assert.strictEqual(String(sh._get(4, 7)), '토설1', '10/3 설교자는 맨 위부터');
  assert.strictEqual(String(sh._get(3, UCOL)), '(3)', '현관안내 머리글은 이 달 날짜만');
  assert.deepStrictEqual(plain(ushersAt(sh, 3)), ['안1', '안2'], '10/3 현관안내');
  // 다음 주는 그 뒤를 잇는다
  const b1 = blk(1);
  assert.deepStrictEqual(plain(backupsAt(sh, b1)), ['백3', '백1']);
  assert.deepStrictEqual(plain(ushersAt(sh, b1)), ['안3', '안4']);
});

test('배정 후 안내에는 이 달 날짜만 나온다 (흐린 앞뒤 달 날짜는 빼고)', () => {
  const rots = fullRotations();
  rots['설교'] = ['설1', '설2'];               // 같은 요일이 다 못 풀리게
  const { ctx, ss } = prepared(rots);
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  ctx.ceSetRestartMonth(2026, 11);
  const out = ctx.ceGenerateMonth(2026, 11);
  const warnings = plain(out.warnings);
  assert.ok(warnings.length > 0, '전제: 11월에도 못 푼 자리가 있다');
  warnings.forEach(w => assert.ok(w.indexOf('2026-11') === 0, '다른 달 날짜가 나왔다: ' + w));
  const notes = plain(out.notes).join('\n');
  assert.ok(!/(^|[ ,])10\/\d+\(/.test(notes), '10월 날짜가 안내에 나왔다: ' + notes);
});

test('두 달에 걸친 주의 기도 백업은 그 주 수요일 달의 표를 따른다 (명단을 바꿔도)', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  putList(ss, '기도 백업', ['새1', '백1', '백2', '백3']);
  ctx.ceGenerateMonth(2026, 10);
  const sep = ss.getSheetByName('2026-09');
  const oct = ss.getSheetByName('2026-10');
  // 그 주 I열: 머리글 날짜 + 두 사람
  const pair = (sh, base) => String(sh._get(base, BCOL)) + ' ' + backupsAt(sh, base).join('/');
  const sb = lastBlock(sep);
  assert.strictEqual(String(oct._get(3, 7)), '3');
  // 10월 표: 같은 주 수요일(9/30)과 토요일(10/3)이 같은 두 사람
  assert.strictEqual(String(oct._get(3, BCOL)), '(30,3)');
  assert.ok(backupsAt(oct, 3).every(Boolean), pair(oct, 3));
  // 9월 표와도 같다
  assert.strictEqual(pair(oct, 3), pair(sep, sb), '두 표의 9/30 주가 다르다');
  // 9월 표를 다시 만들어도 (10월 표가 있어도) 그 주는 두 사람이 수·토를 같이 맡는다.
  // (지난달을 지금 명단으로 다시 만드는 것이라 이름 자체는 바뀔 수 있습니다 — 안내창이 알려 줍니다.)
  ctx.ceGenerateMonth(2026, 9);
  assert.strictEqual(String(sep._get(sb, BCOL)), '(30,3)');
  assert.ok(backupsAt(sep, sb).every(Boolean), pair(sep, sb));
  // 10월 몫인 다음 주는 바뀐 명단으로
  assert.ok(pair(oct, blk(1)).indexOf('새1') >= 0 || pair(oct, blk(2)).indexOf('새1') >= 0, '바뀐 명단이 10월 몫 주에 안 쓰였다');
});

test('달 끝에 같은 요일 때문에 순서를 바꾼 뒤 명단을 바꿔도 한 사람이 또 서지 않는다', () => {
  // 5명이면 같은 요일이 자주 겹쳐 1월 말에 순서를 바꿉니다 (1/28 설5, 1/29 설4).
  function febFirst(change) {
    const r = fullRotations();
    r['설교'] = ['설1', '설2', '설3', '설4', '설5'];
    const { ctx, ss } = prepared(r);
    for (const [y, m] of [[2026, 9], [2026, 10], [2026, 11], [2026, 12], [2027, 1]]) ctx.ceGenerateMonth(y, m);
    const jan = sermonsOf(ss.getSheetByName('2027-01'), '2027-01').filter(d => d.dow <= 5);
    if (change) putList(ss, '설교', ['설1', '설2', '설3', '설4', '설5', '새사람']);
    ctx.ceGenerateMonth(2027, 2);
    const feb = sermonsOf(ss.getSheetByName('2027-02'), '2027-02').filter(d => d.dow <= 5);
    return { jan, first: feb[0].name };
  }
  const same = febFirst(false);
  assert.deepStrictEqual(plain(same.jan.slice(-2).map(d => d.name)), ['설5', '설4'], '전제: 1월 끝에 순서를 바꿨다');
  const changed = febFirst(true);
  // 명단 끝(설5 다음)에 새사람을 넣었으니, 이어서 돌면 설1 차례였던 자리에 새사람이 먼저 섭니다.
  const expected = same.first === '설1' ? '새사람' : same.first;
  assert.strictEqual(changed.first, expected, '명단을 바꾸면 2/1 은 ' + expected + ' 여야 한다');
  assert.ok(changed.jan.slice(-2).map(d => d.name).indexOf(changed.first) < 0, '1월 끝에 선 사람이 2/1 에 또 선다');
});

test('메모가 가리키는 칸을 손으로 고쳤으면 순서 되돌리기를 하지 않는다', () => {
  const cells = { days: {
    '2026-11-27': { preacher: '이민희', subs: [] },
    '2026-11-30': { preacher: '박소영', subs: [] }       // 손으로 고침 (원래 맞바꿔 들어온 사람이 아님)
  }, ushers: {}, swaps: [{ a: '2026-11-30', b: '2026-11-27', who: '이민희', partner: '손창민' }] };
  const { ctx } = load();
  const sched = { dawnDays: [
    { iso: '2026-11-27', smGroup: 'sermon' }, { iso: '2026-11-30', smGroup: 'sermon' }
  ], backupDays: [], usherWeeks: [] };
  const served = ctx.ceServedFromCells('2026-11', cells, sched, true);
  assert.deepStrictEqual(plain(served.sermon), ['이민희', '박소영'], '표에 보이는 순서 그대로');
  // 메모와 맞으면 되돌린다
  cells.days['2026-11-30'].preacher = '손창민';
  assert.deepStrictEqual(plain(ctx.ceServedFromCells('2026-11', cells, sched, true).sermon), ['손창민', '이민희']);
  // 표에 보이는 순서가 필요할 때는 그대로
  assert.deepStrictEqual(plain(ctx.ceServedFromCells('2026-11', cells, sched).sermon), ['이민희', '손창민']);
});

test('초기 설정은 예전 이름 그대로인 토요일 열만 지운다 (찬양인도 같은 다른 열은 둔다)', () => {
  const { ctx, ss } = load();
  ctx.ceSetupAll();
  const rot = ss.getSheetByName('로테이션');
  const lastCol = rot.getLastColumn();
  rot._set(1, lastCol + 1, '찬양인도'); rot._set(2, lastCol + 1, '김찬양');
  rot._set(1, lastCol + 2, '토요 백업 메모'); rot._set(2, lastCol + 2, '메모1');
  const out = ctx.ceSetupAll();
  const headers = plain(rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0]);
  assert.ok(headers.indexOf('찬양인도') >= 0, '찬양인도 열이 지워졌다: ' + headers);
  assert.ok(headers.indexOf('토요 백업 메모') >= 0, '토요 백업 메모 열이 지워졌다: ' + headers);
  assert.strictEqual(String(rot._get(2, headers.indexOf('찬양인도') + 1)), '김찬양');
  assert.ok(plain(out.updated).join('\n').indexOf('삭제') < 0, plain(out.updated).join('\n'));
  // 명단으로 읽지도 않는다
  const read = ctx.ceReadRotations();
  assert.ok(plain(read.backup).indexOf('메모1') < 0 && plain(read.backup).indexOf('김찬양') < 0);
});

/* ---------- 실제로 쓸 때 꼬이기 쉬운 경우 ---------- */

/** 월별 시트에서 그 날짜 설교자 칸 좌표 */
function preacherCell(ym, iso) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const back = first.getUTCDay() === 0 ? 6 : first.getUTCDay() - 1;
  const start = new Date(first.getTime() - back * 86400000);
  const diff = Math.round((Date.parse(iso + 'T00:00:00Z') - start.getTime()) / 86400000);
  return { row: blk(Math.floor(diff / 7)) + 1, col: 2 + diff % 7 };
}

/** 그 날짜 칸의 기도 백업 두 사람 */
function subsOn(sh, ym, iso) {
  const p = preacherCell(ym, iso);
  const base = p.row - 1;
  const day = String(Number(iso.slice(8, 10)));
  const days = (String(sh._get(base, BCOL)).match(/\d+/g) || []);
  if (days.indexOf(day) < 0) return ['', ''];
  return backupsAt(sh, base);
}

/** 그 주(블록 Date 줄 base)의 현관안내 */
function ushersAt(sh, base) {
  return [String(sh._get(base + 1, UCOL)), String(sh._get(base + 2, UCOL))];
}

test('이미 있는 표를 새로 만들면, 이름이 바뀌는 칸을 먼저 보여 주고 묻는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceTodayIso = () => '2026-09-15';
  const sh = ss.getSheetByName('2026-09');
  const p = preacherCell('2026-09', '2026-09-22');
  const was = String(sh._get(p.row, p.col));
  sh._set(p.row, p.col, '외부강사');                 // 손으로 고친 칸

  ctx.__confirm.button = 'NO';
  ctx.ceRunGenerate(2026, 9);
  assert.strictEqual(ctx.__confirms.length, 1, '물어봐야 한다');
  assert.ok(ctx.__confirms[0].indexOf('9/22(화) 설교자: 외부강사 → ' + was) >= 0, ctx.__confirms[0]);
  assert.strictEqual(String(sh._get(p.row, p.col)), '외부강사', '아니요면 그대로 둔다');
  assert.ok(ctx.__alerts.some(a => a.indexOf('새로 만들지 않았습니다') >= 0));

  ctx.__confirm.button = 'YES';
  ctx.ceRunGenerate(2026, 9);
  assert.strictEqual(String(sh._get(p.row, p.col)), was, '예면 새로 쓴다');

  // 바뀌는 칸이 없으면 묻지 않는다
  const before = ctx.__confirms.length;
  ctx.ceRunGenerate(2026, 9);
  assert.strictEqual(ctx.__confirms.length, before);
});

test('이번 달을 다시 만들 때 오늘까지의 날짜는 표에 적힌 그대로 두고 이어서 배정한다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const before = sermonsOf(sh, '2026-09');
  const beforeSubs = subsOn(sh, '2026-09', '2026-09-09');
  const beforeUsher = ushersAt(sh, blk(1));            // 9/7 주

  // 9/15 에 명단 셋째 자리에 새 사람이 들어왔다
  putList(ss, '설교', ['설1', '설2', '새사람', '설3', '설4', '설5', '설6', '설7']);
  ctx.ceTodayIso = () => '2026-09-15';
  ctx.__confirm.button = 'YES';
  ctx.ceRunGenerate(2026, 9);
  const after = sermonsOf(sh, '2026-09');

  const past = before.filter(d => d.iso <= '2026-09-15');
  past.forEach((d, i) => assert.strictEqual(after[i].name, d.name, d.iso + ' 가 바뀌었다'));
  assert.deepStrictEqual(subsOn(sh, '2026-09', '2026-09-09'), beforeSubs, '지난 주 기도 백업');
  assert.deepStrictEqual(ushersAt(sh, blk(1)), beforeUsher, '지난 주 현관안내');

  // 9/16 은 9/15 에 선 사람 다음 사람 (새 명단 순서)
  const list = ['설1', '설2', '새사람', '설3', '설4', '설5', '설6', '설7'];
  const last = past.filter(d => d.dow <= 5).slice(-1)[0].name;
  const next = after.filter(d => d.iso > '2026-09-15' && d.dow <= 5)[0];
  assert.strictEqual(next.name, list[(list.indexOf(last) + 1) % list.length], next.iso);
  assert.ok(ctx.__alerts.slice(-1)[0].indexOf('9/15 까지는 지금 표에 적힌 이름을 그대로') >= 0, ctx.__alerts.slice(-1)[0]);
});

test('명단을 안 바꾸고 다시 만들면, 지난 날짜를 그대로 두어도 처음부터 만든 것과 같다', () => {
  function sept(withKeep) {
    const { ctx, ss } = prepared(fullRotations());
    ctx.ceGenerateMonth(2026, 9);
    // 9/22 설교자가 나중에 빠지게 되었다
    const sh = ss.getSheetByName('2026-09');
    const p = preacherCell('2026-09', '2026-09-22');
    const who = String(sh._get(p.row, p.col));
    ctx.ceRenderCalendar(2026, 9);
    const cal = ss.getSheetByName('달력(예외자)');
    const c = findDayCell(cal, 22);
    cal._set(c.row, c.col, who);
    if (withKeep) {
      ctx.ceTodayIso = () => '2026-09-15';
      ctx.__confirm.button = 'YES';
      ctx.ceRunGenerate(2026, 9);
    } else {
      ctx.ceGenerateMonth(2026, 9);
    }
    return { rows: sermonsOf(sh, '2026-09').map(d => d.iso + d.name), who };
  }
  const a = sept(true);
  const b = sept(false);
  assert.deepStrictEqual(a.rows, b.rows);
  assert.ok(a.rows.indexOf('2026-09-22' + a.who) < 0, '빠진 사람이 9/22 에 그대로 있다');
});

test('같은 요일 때문에 맞바꾼 두 날 사이에서 자르지 않는다 (한 사람이 빠지거나 두 번 서지 않는다)', () => {
  const five = { ...fullRotations(), '설교': ['설1', '설2', '설3', '설4', '설5'] };
  let checked = 0;
  for (const [y, m] of [[2026, 9], [2026, 10], [2026, 11], [2026, 12]]) {
    const { ctx, ss } = prepared(five);
    for (let mm = 9; mm <= m; mm++) ctx.ceGenerateMonth(2026, mm);
    const ym = y + '-' + String(m).padStart(2, '0');
    const sh = ss.getSheetByName(ym);
    const cells = ctx.ceReadMonthCells(ym);
    const pairs = plain(cells.swapPairs).filter(p => p[0].slice(0, 7) === ym && p[1].slice(0, 7) === ym);
    if (!pairs.length) continue;
    const lo = pairs.map(p => p[0] < p[1] ? p[0] : p[1]).sort()[0];
    const before = sermonsOf(sh, ym).map(d => d.name).sort();
    ctx.ceTodayIso = () => lo;              // 맞바꾼 앞날이 오늘
    ctx.__confirm.button = 'YES';
    ctx.ceRunGenerate(y, m);
    const after = sermonsOf(sh, ym).map(d => d.name).sort();
    assert.deepStrictEqual(after, before, ym + ' 에서 설교한 사람 묶음이 달라졌다');
    checked++;
  }
  assert.ok(checked > 0, '맞바꾼 달을 하나도 못 찾았다');
});

test('리셋하기 전에 만든 표를 리셋한 뒤 다시 만들면, 지난 날짜까지 맨 위부터 새로 쓴다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceTodayIso = () => '2026-10-14';
  ctx.__confirm.button = 'YES';
  ctx.ceRunGenerate(2026, 10);
  const sh = ss.getSheetByName('2026-10');
  const first = sermonsOf(sh, '2026-10').filter(d => d.dow <= 5)[0];
  assert.strictEqual(first.name, '설1', '리셋한 달은 첫날부터 맨 위 사람');
  // 리셋한 뒤에 만든 표를 다시 만들면 이번에는 지난 날짜를 그대로 둔다
  const p = preacherCell('2026-10', '2026-10-05');
  sh._set(p.row, p.col, '대신선분');
  ctx.ceRunGenerate(2026, 10);
  assert.strictEqual(String(sh._get(p.row, p.col)), '대신선분');
});

test('달 마지막 날을 손으로 다른 날과 맞바꿔도 다음 달은 원래 차례대로 시작한다', () => {
  const base = prepared(fullRotations());
  base.ctx.ceGenerateMonth(2026, 9);
  base.ctx.ceGenerateMonth(2026, 10);
  const want = sermonsOf(base.ss.getSheetByName('2026-10'), '2026-10').slice(0, 6).map(d => d.name);

  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const a = preacherCell('2026-09', '2026-09-08');
  const b = preacherCell('2026-09', '2026-09-30');
  const va = sh._get(a.row, a.col);
  const vb = sh._get(b.row, b.col);
  assert.notStrictEqual(String(va), String(vb));
  sh._set(a.row, a.col, vb);
  sh._set(b.row, b.col, va);
  ctx.ceGenerateMonth(2026, 10);
  assert.deepStrictEqual(sermonsOf(ss.getSheetByName('2026-10'), '2026-10').slice(0, 6).map(d => d.name), want);
});

test('지난달 표 이름이 바뀌었거나 없으면 알려 준다 (처음 만드는 달은 조용히)', () => {
  const { ctx, ss } = prepared(fullRotations());
  const sep = ctx.ceGenerateMonth(2026, 9);
  assert.ok(!plain(sep.notes).some(n => n.indexOf('지난달') >= 0), plain(sep.notes).join('\n'));
  ctx.ceGenerateMonth(2026, 10);
  ss.getSheetByName('2026-10').setName('2026-10 사본');
  const nov = ctx.ceGenerateMonth(2026, 11);
  assert.ok(plain(nov.notes).some(n => n.indexOf('[2026-10 사본] 시트가 지난달 표라면') >= 0), plain(nov.notes).join('\n'));

  ss.deleteSheet(ss.getSheetByName('2026-10 사본'));
  const nov2 = ctx.ceGenerateMonth(2026, 11);
  assert.ok(plain(nov2.notes).some(n => n.indexOf('지난달 [2026-10] 표를 찾지 못해') >= 0), plain(nov2.notes).join('\n'));
});

test('지난달이 아직 안 만든 리셋한 달이면 표가 없다고 알리지 않는다', () => {
  const { ctx } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  const nov = ctx.ceGenerateMonth(2026, 11);
  assert.ok(!plain(nov.notes).some(n => n.indexOf('찾지 못해') >= 0), plain(nov.notes).join('\n'));
});

test('숨긴 저장 탭에는 지우지 말라는 글과 경고 보호가 걸린다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const store = ss.getSheetByName('_달력저장');
  assert.ok(store, '저장 탭이 있어야 한다');
  assert.ok(String(store._get(1, 8)).indexOf('지우거나 고치면') >= 0);
  assert.strictEqual(store.protections.length, 1);
  assert.strictEqual(store.protections[0].warningOnly, true);
  ctx.ceRenderCalendar(2026, 10);
  assert.strictEqual(store.protections.length, 1, '보호를 겹쳐 걸지 않는다');
});

test('달력을 그리다 도중에 멈춰도 그 전 달에 적어 둔 기록은 남는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const d = findDayCell(cal, 15);
  cal._set(d.row, d.col, '설3');
  ctx.ceRenderCalendar(2026, 10);
  ctx.ceRenderCalendar(2026, 9);

  const orig = ctx.ceDrawCalendarWeeks;
  ctx.ceDrawCalendarWeeks = () => { throw new Error('Service timed out'); };
  assert.throws(() => ctx.ceRenderCalendar(2026, 10));
  ctx.ceDrawCalendarWeeks = orig;

  // 멈춘 상태에서 배정표를 만들면 다시 고르라고 알려 준다
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.ok(plain(out.notes).some(n => n.indexOf('다 그려지지 않은 채로') >= 0), plain(out.notes).join('\n'));

  ctx.ceRenderCalendar(2026, 10);             // 다시 고름
  const kept = plain(ctx.ceReadStoredExceptions()).map(e => e.start + ' ' + e.name);
  assert.ok(kept.indexOf('2026-09-15 설3') >= 0, kept.join(', '));
});

test('달력 연월 칸과 그려진 달이 다르면 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  ss.getSheetByName('달력(예외자)')._set(1, 2, '2026-10');    // 다시 그리기가 안 돈 경우
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.ok(plain(out.notes).some(n => n.indexOf('그려져 있는 달력은 2026-09') >= 0), plain(out.notes).join('\n'));
});

test('배정표를 한 번 만드는 동안 지난 달 시트는 한 번씩만, 한 장을 한꺼번에 읽는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  for (let m = 9; m <= 12; m++) ctx.ceGenerateMonth(2026, m);
  const reads = {};
  const orig = ctx.ceReadMonthCellsNow;
  ctx.ceReadMonthCellsNow = ym => { reads[ym] = (reads[ym] || 0) + 1; return orig(ym); };
  let ranges = 0;
  const sh = ss.getSheetByName('2026-10');
  const og = sh.getRange;
  sh.getRange = function () { ranges++; return og.apply(this, arguments); };
  ctx.ceGenerateMonth(2027, 1);
  Object.keys(reads).forEach(ym => assert.strictEqual(reads[ym], 1, ym + ' 를 ' + reads[ym] + '번 읽었다'));
  assert.ok(reads['2026-10'] === 1 && ranges <= 2, '2026-10 을 읽는 데 ' + ranges + '번');
  // 다 만든 뒤에는 모아 둔 것을 비운다 (그 사이 고친 시트를 다음에 새로 읽도록)
  assert.strictEqual(ctx.ceCellsCache, null);
});

test('다른 사람이 배정표를 만드는 중이면 기다리라고 하고 아무것도 쓰지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.__lock.busy = true;
  ctx.ceRunGenerate(2026, 9);
  assert.strictEqual(ss.getSheetByName('2026-09'), null);
  assert.ok(ctx.__alerts.slice(-1)[0].indexOf('다른 분이 지금') >= 0);
  ctx.__lock.busy = false;
  ctx.ceRunGenerate(2026, 9);
  assert.ok(ss.getSheetByName('2026-09'));
  assert.strictEqual(ctx.__lock.held, false, '끝나면 잠금을 푼다');
});

/* ---- 달력을 빨리 띄우기 ---- */

function pickMonth(ctx, ss, ym) {
  const cal = ss.getSheetByName('달력(예외자)');
  cal._set(1, 2, ym);
  ctx.onEdit({ range: cal.getRange(1, 2), value: ym });
}
function countCalls(fn) {
  apiStats.calls = 0; apiStats.roundTrips = 0; apiStats.pendingWrites = false;
  fn();
  return { calls: apiStats.calls, roundTrips: apiStats.roundTrips };
}

test('달을 고르면 시트에 보내는 호출이 적고, 쓰는 도중에 다시 읽느라 기다리지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const d = findDayCell(cal, 15);
  cal._set(d.row, d.col, '설3');
  const moved = countCalls(() => pickMonth(ctx, ss, '2026-10'));
  assert.ok(moved.calls <= 20, '달을 옮기는 데 ' + moved.calls + '번');
  assert.strictEqual(moved.roundTrips, 1, '불러오는 중 안내를 내보낼 때 한 번만 기다린다');
  assert.ok(ss.toasts.slice(-1)[0].msg.indexOf('2026-10 달력을 불러왔습니다') >= 0);
  const back = countCalls(() => pickMonth(ctx, ss, '2026-09'));
  assert.ok(back.calls <= 20, '돌아오는 데 ' + back.calls + '번');
  assert.strictEqual(cal._get(d.row, d.col), '설3', '적어 둔 이름이 다시 나온다');
});

test('달력에서 바뀐 것이 없으면 저장 탭에 다시 쓰지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const d = findDayCell(cal, 15);
  cal._set(d.row, d.col, '설3');
  let writes = 0;
  const orig = ctx.ceStoreRows;
  ctx.ceStoreRows = list => { writes++; return orig(list); };
  ctx.ceRenderCalendar(2026, 10);
  assert.strictEqual(writes, 1, '새로 적은 것은 저장한다');
  ctx.ceRenderCalendar(2026, 9);
  ctx.ceRenderCalendar(2026, 10);
  ctx.ceRenderCalendar(2026, 11);
  assert.strictEqual(writes, 1, '그냥 넘겨 본 달은 저장하지 않는다');
  ctx.ceStoreRows = orig;
  const stored = plain(ctx.ceReadStoredExceptions()).map(e => e.start + ' ' + e.name);
  assert.deepStrictEqual(stored, ['2026-09-15 설3']);
});

test('6주인 달 → 4주인 달로 옮기면 아래 두 주 칸이 비고, 돌아오면 6주째 이름이 그대로다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 8);                        // 2026-08 은 6주
  const cal = ss.getSheetByName('달력(예외자)');
  const d31 = findDayCell(cal, 31);
  assert.strictEqual(d31.row, 15, '8/31 은 6주째 줄');
  cal._set(d31.row, d31.col, '김집사(설교)');
  ctx.ceRenderCalendar(2026, 2);                        // 2026-02 는 딱 4주
  for (let r = 12; r <= 15; r++) {
    for (let c = 1; c <= 7; c++) {
      assert.strictEqual(cal._get(r, c), '', r + '행 ' + c + '열이 비어야 한다');
      assert.strictEqual(cal.backgrounds.get(r + ',' + c), undefined, r + '행 ' + c + '열 바탕색');
    }
  }
  assert.strictEqual(String(cal._get(4, 1)), '1', '2/1 은 첫 주 일요일');
  assert.strictEqual(String(cal._get(10, 7)), '28');
  ctx.ceRenderCalendar(2026, 8);
  assert.strictEqual(cal._get(d31.row, d31.col), '김집사(설교)');
  assert.strictEqual(cal.backgrounds.get('14,' + (d31.col + 1)), '#efefef', '8월 뒤 9월 칸은 회색');
});

test('예전 모양으로 그려진 달력은 한 번만 틀부터 다시 그리고, 그 뒤로는 날짜 칸만 고친다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const store = ss.getSheetByName('_달력저장');
  const cal = ss.getSheetByName('달력(예외자)');
  store._set(1, 10, '');                                // 예전 코드로 그린 달력
  let frames = 0;
  const orig = ctx.ceDrawCalendarFrame;
  ctx.ceDrawCalendarFrame = sh => { frames++; return orig(sh); };
  ctx.ceRenderCalendar(2026, 10);
  assert.strictEqual(frames, 1);
  assert.strictEqual(store._get(1, 10), '달력틀 2');
  ctx.ceRenderCalendar(2026, 11);
  ctx.ceRenderCalendar(2026, 12);
  assert.strictEqual(frames, 1, '틀은 다시 그리지 않는다');
  cal._set(3, 1, '');                                   // 누가 머리글을 지웠다
  ctx.ceRenderCalendar(2026, 9);
  assert.strictEqual(frames, 2, '틀이 흐트러지면 다시 그린다');
  assert.strictEqual(cal._get(3, 1), '일');
  assert.strictEqual(cal._get(1, 2), '2026-09');
  ctx.ceDrawCalendarFrame = orig;
});

test('연월 칸에 2026년 9월 처럼 적어도 그 달로 그리고 연월 칸을 2026-09 로 맞춘다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 10);
  pickMonth(ctx, ss, '2026년 9월');
  const cal = ss.getSheetByName('달력(예외자)');
  assert.strictEqual(cal._get(1, 2), '2026-09');
  assert.deepStrictEqual(plain(ctx.ceStoreGetShownMonth()), { year: 2026, month: 9 });
});

test('달력 탭을 지운 채로 배정표를 만들어도 그 달에 적어 둔 기록은 지워지지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const d = findDayCell(cal, 15);
  cal._set(d.row, d.col, '설3');
  ctx.ceRenderCalendar(2026, 10);
  ctx.ceRenderCalendar(2026, 9);
  ss.deleteSheet(cal);
  ctx.ceGenerateMonth(2026, 9);
  const stored = plain(ctx.ceReadStoredExceptions()).map(e => e.start + ' ' + e.name);
  assert.deepStrictEqual(stored, ['2026-09-15 설3']);
});

test('달을 고르면 그리는 동안 불러오는 중 안내가 먼저 보이고, 다 그리면 원래 안내로 돌아온다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const seen = [];
  ctx.SpreadsheetApp.onFlush = () => seen.push({ c1: String(cal._get(1, 3)), day1: String(cal._get(4, 3)) });
  pickMonth(ctx, ss, '2026-10');
  assert.strictEqual(seen.length, 1);
  assert.ok(seen[0].c1.indexOf('2026-10 달력을 불러오는 중') >= 0, seen[0].c1);
  assert.strictEqual(seen[0].day1, '1', '안내가 보일 때는 아직 9월 달력 (9/1 은 화요일)');
  assert.ok(ss.toasts[ss.toasts.length - 2].msg.indexOf('불러오는 중') >= 0, '토스트도 먼저 띄운다');
  assert.ok(String(cal._get(1, 3)).indexOf('◀ 이 칸을 눌러') === 0, '다 그리면 원래 안내');
  assert.strictEqual(String(cal._get(4, 5)), '1', '10/1 은 목요일');

  // 처음 그리거나 틀부터 다시 그릴 때도 안내를 먼저 보여 준다
  seen.length = 0;
  ss.getSheetByName('_달력저장')._set(1, 10, '');
  pickMonth(ctx, ss, '2026-11');
  assert.strictEqual(seen.length, 1);
  assert.ok(seen[0].c1.indexOf('2026-11 달력을 불러오는 중') >= 0, seen[0].c1);
  assert.ok(String(cal._get(1, 3)).indexOf('◀ 이 칸을 눌러') === 0);

  // 그 뒤로는 다시 빠른 길로 간다 (안내 글이 틀 검사에 걸리지 않는다)
  let frames = 0;
  const orig = ctx.ceDrawCalendarFrame;
  ctx.ceDrawCalendarFrame = (sh, t) => { frames++; return orig(sh, t); };
  pickMonth(ctx, ss, '2026-12');
  assert.strictEqual(frames, 0);
  ctx.ceDrawCalendarFrame = orig;
  ctx.SpreadsheetApp.onFlush = null;
});

test('메뉴(초기 설정)에서 달력을 그릴 때는 불러오는 중 안내를 쓰지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  let flushed = 0;
  ctx.SpreadsheetApp.onFlush = () => { flushed++; };
  ctx.ceRenderCalendar(2026, 10);
  assert.strictEqual(flushed, 0);
  ctx.SpreadsheetApp.onFlush = null;
  assert.ok(String(ss.getSheetByName('달력(예외자)')._get(1, 3)).indexOf('◀ 이 칸을 눌러') === 0);
});

/* ---- 리셋한 달 1일이 주 중간일 때 ---- */

test('리셋한 달 다음 달은 나뉜 주까지 이어서 돈다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 10);
  const nov = ctx.ceGenerateMonth(2026, 11);
  assert.strictEqual(plain(nov.warnings).length, 0);
  const sh = ss.getSheetByName('2026-11');
  // 10월: 10/3 백1·2, 10/7 백3·1, 10/14 백2·3, 10/21 백1·2, 10/28 백3·1 → 11/4 는 백2·3
  assert.deepStrictEqual(plain(backupsAt(sh, blk(1))), ['백2', '백3']);
  // 현관안내: 10/3 안1·2 ... 10/28 안2·3 → 11/4 주는 안4·5
  assert.deepStrictEqual(plain(ushersAt(sh, blk(1))), ['안4', '안5']);
});

test('리셋 전에 만든 지난달 표와 나뉜 날 이름이 다르면 알려 주고, 지난달을 다시 만들면 맞춰진다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  const oct = ctx.ceGenerateMonth(2026, 10);
  const note = plain(oct.notes).filter(n => n.indexOf('10/3(토) 기도 백업과 현관안내도 맨 위부터') === 0)[0];
  assert.ok(note, plain(oct.notes).join('\n'));
  assert.ok(note.indexOf('9/30(수) 은 [2026-09] 표 그대로') >= 0, note);
  assert.ok(note.indexOf('[2026-09] 도 다시 만들어 주세요') >= 0, note);

  ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30' });
  const sep = ss.getSheetByName('2026-09');
  let last = 3;
  while (String(sep._get(last + BLK, 1)) === 'Date') last += BLK;
  assert.strictEqual(String(sep._get(last, 7)), '3');
  // 9월 표 I·J열은 9/30 몫만 남는다 (10/3 은 10월 표가 맨 위부터 세운 사람)
  assert.strictEqual(String(sep._get(last, BCOL)), '(30)', '9월 표 기도 백업은 9/30 몫만');
  assert.ok(backupsAt(sep, last).every(Boolean), '9/30 기도 백업은 그대로');
  assert.strictEqual(String(sep._get(last, UCOL)), '(30)', '9월 표 현관안내는 9/30 몫만');

  const again = ctx.ceGenerateMonth(2026, 10);
  const note2 = plain(again.notes).filter(n => n.indexOf('10/3(토)') === 0)[0];
  assert.ok(note2 && note2.indexOf('다시 만들어 주세요') < 0, note2);
});

test('나뉜 날에 빠지는 사람이 있으면 그 사람을 건너뛰어 채운다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceWriteStoredExceptions([
    { name: '백1', start: '2026-10-03', end: '2026-10-03', role: ctx.CE_ROLE.ALL },
    { name: '안1', start: '2026-10-03', end: '2026-10-03', role: ctx.CE_ROLE.ALL }
  ]);
  ctx.ceGenerateMonth(2026, 10);
  const sh = ss.getSheetByName('2026-10');
  const pair = backupsAt(sh, 3);
  assert.ok(pair.indexOf('백1') < 0 && pair[0] && pair[1], pair.join(','));
  const ush = ushersAt(sh, 3);
  assert.ok(ush.indexOf('안1') < 0 && ush[0] && ush[1], ush.join(','));
});

test('리셋한 달이 수요일·월요일에 시작하면 그 주는 나누지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  for (let m = 9; m <= 12; m++) ctx.ceGenerateMonth(2026, m);
  ctx.ceGenerateMonth(2027, 1);
  ctx.ceSetRestartMonth(2027, 2);                    // 2027-02-01 월요일
  const feb = ctx.ceGenerateMonth(2027, 2);
  assert.ok(!plain(feb.notes).some(n => n.indexOf('맨 위부터 새로 세웠습니다') >= 0));
  const sh = ss.getSheetByName('2027-02');
  assert.strictEqual(String(sh._get(3, 2)), '1');
  assert.deepStrictEqual(plain(backupsAt(sh, 3)), ['백1', '백2']);
  assert.strictEqual(String(sh._get(3, BCOL)), '(3,6)');
  assert.strictEqual(String(sh._get(3, UCOL)), '(3,6)');
});

test('리셋한 달 나뉜 날 기도 백업·현관안내를 손으로 고쳤으면 다시 만들어도 지난 날이라 그대로 둔다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 10);
  const sh = ss.getSheetByName('2026-10');
  sh._set(4, BCOL, '백3'); sh._set(5, BCOL, '백2');     // 10/3 기도 백업을 손으로 바꿈
  sh._set(4, UCOL, '안5'); sh._set(5, UCOL, '안6');     // 그날 현관안내도
  ctx.ceGenerateMonth(2026, 10, { keepUntil: '2026-10-05' });
  assert.deepStrictEqual(plain(backupsAt(sh, 3)), ['백3', '백2']);
  assert.strictEqual(String(sh._get(3, BCOL)), '(3)');
  assert.deepStrictEqual(plain(ushersAt(sh, 3)), ['안5', '안6']);
  // 다음 주는 손으로 바꾼 사람 중 마지막(백2) 다음부터 잇는다
  assert.deepStrictEqual(plain(backupsAt(sh, blk(1))), ['백3', '백1']);
  assert.deepStrictEqual(plain(ushersAt(sh, blk(1))), ['안7', '안1']);
});

/* ---- 현관안내: 건너뛴 사람은 다음 주에 먼저 ---- */

test('현관안내에서 건너뛴 사람은 다음 주에 먼저 서고, 두 달에 걸친 주는 두 표가 같다', () => {
  const rots = { '설교': ['설1', '설2', '설3', '설4', '설5'], '토요설교': ['토설1'],
    '기도 백업': ['이민희', '백주은', '김혜성', '이광현'], '휴일(설교)': [],
    '현관안내': ['이광현', '이민희', 'Janet 박', '김혜성', '백주은'] };
  const { ctx, ss } = prepared(rots);
  ctx.ceSetRestartMonth(2027, 1);
  ctx.ceGenerateMonth(2027, 1);
  ctx.ceGenerateMonth(2027, 2);
  ctx.ceGenerateMonth(2027, 3);
  const blocks = ym => {
    const sh = ss.getSheetByName(ym);
    const out = [];
    for (let b = 3; String(sh._get(b, 1)) === 'Date'; b += BLK) {
      out.push({ head: String(sh._get(b, 9)), first: String(sh._get(b, 2)),
        ushers: [String(sh._get(b + 1, 9)), String(sh._get(b + 2, 9))] });
    }
    return out;
  };
  const jan = blocks('2027-01');
  const feb = blocks('2027-02');
  const mar = blocks('2027-03');
  const lk = jan.map(b => b.ushers.indexOf('이광현') >= 0);
  assert.ok(lk.filter(Boolean).length >= 2, '1월에 이광현이 두 번 이상: ' + JSON.stringify(jan));
  assert.deepStrictEqual(plain(jan[jan.length - 1].ushers), plain(feb[0].ushers), '1월 표 마지막 주 = 2월 표 첫 주');
  assert.deepStrictEqual(plain(feb[feb.length - 1].ushers), plain(mar[0].ushers), '2월 표 마지막 주 = 3월 표 첫 주');
});

test('현관안내 머리글은 글자로 적어 (2) 가 -2 로 바뀌지 않게 한다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceSetRestartMonth(2027, 1);                       // 2027-01-01 금요일 → 첫 주 머리글 (2)
  ctx.ceGenerateMonth(2027, 1);
  const sh = ss.getSheetByName('2027-01');
  assert.strictEqual(String(sh._get(3, 9)), '(2)');
  assert.strictEqual(sh.formats.get('3,9'), '@');
});

/* ---- 이름 체크 1분 뒤 저절로 풀기 ---- */

function checkName(ctx, sh, nth) {
  const key = Array.from(sh.checkboxes).sort()[nth || 0];
  const [row, col] = key.split(',').map(Number);
  sh._set(row, col, true);
  ctx.onEdit({ range: sh.getRange(row, col), value: 'TRUE' });
  return { row, col };
}
function withClock(ctx) {
  const clock = { now: 1000000 };
  ctx.ceNowMs = () => clock.now;
  ctx.Utilities.slept.length = 0;
  ctx.Utilities.onSleep = ms => { clock.now += ms; };
  return clock;
}

test('초기 설정은 1분마다 도는 시간 트리거를 하나만 걸고, 배정표 만들기도 없으면 건다', () => {
  const { ctx } = prepared(fullRotations());
  const mine = () => ctx.ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'ceAutoUncheckNames');
  assert.strictEqual(mine().length, 1);
  assert.strictEqual(mine()[0].kind, 'time');
  assert.strictEqual(mine()[0].every, 1);
  const again = ctx.ceSetupAll();
  assert.strictEqual(mine().length, 1, '겹쳐 걸지 않는다');
  assert.ok(!plain(again.updated).some(u => u.indexOf('1분') >= 0), '이미 걸려 있으면 알리지 않는다');
  ctx.ScriptApp.deleteTrigger(mine()[0]);
  ctx.ceGenerateMonth(2026, 9);
  assert.strictEqual(mine().length, 1);
});

test('체크한 지 1분이 지나면 시간 트리거가 체크를 풀고, 그 전에는 그대로 둔다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const clock = withClock(ctx);
  const c = checkName(ctx, sh);
  assert.ok(ctx.PropertiesService.getDocumentProperties().getProperty('cePick|2026-09'));

  clock.now += 30 * 1000;
  assert.strictEqual(ctx.ceAutoUncheckNames(), 0);
  assert.strictEqual(sh._get(c.row, c.col), true, '30초 뒤에는 그대로');
  assert.strictEqual(ctx.Utilities.slept.length, 0, '30초나 남았으면 기다리지 않고 다음 차례로 넘긴다');

  clock.now += 31 * 1000;
  assert.strictEqual(ctx.ceAutoUncheckNames(), 1);
  assert.strictEqual(sh._get(c.row, c.col), false, '1분 뒤에는 풀린다');
  assert.strictEqual(ctx.PropertiesService.getDocumentProperties().getProperty('cePick|2026-09'), null);
});

test('1분까지 조금 남았으면 기다렸다가 1분이 되는 때 바로 푼다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const clock = withClock(ctx);
  const c = checkName(ctx, sh);
  clock.now += 45 * 1000;
  assert.strictEqual(ctx.ceAutoUncheckNames(), 1);
  assert.deepStrictEqual(plain(ctx.Utilities.slept), [15 * 1000]);
  assert.strictEqual(sh._get(c.row, c.col), false);
});

test('기다리는 사이에 다른 이름을 새로 체크하면 그 체크는 풀지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const clock = withClock(ctx);
  checkName(ctx, sh, 0);
  clock.now += 50 * 1000;
  let second = null;
  ctx.Utilities.onSleep = ms => { second = checkName(ctx, sh, 1); clock.now += ms; };
  assert.strictEqual(ctx.ceAutoUncheckNames(), 0);
  assert.strictEqual(sh._get(second.row, second.col), true, '방금 체크한 이름은 그대로');
  ctx.Utilities.onSleep = ms => { clock.now += ms; };
  clock.now += 60 * 1000;
  assert.strictEqual(ctx.ceAutoUncheckNames(), 1);
  assert.strictEqual(sh._get(second.row, second.col), false);
});

test('체크한 것이 없으면 시간 트리거는 시트를 열어 보지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  withClock(ctx);
  const used = countCalls(() => ctx.ceAutoUncheckNames());
  assert.strictEqual(used.calls, 0);
});

test('체크해 둔 표를 지웠으면 적어 둔 시각만 치운다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const clock = withClock(ctx);
  checkName(ctx, sh);
  ss.deleteSheet(sh);
  clock.now += 70 * 1000;
  assert.strictEqual(ctx.ceAutoUncheckNames(), 0);
  assert.strictEqual(ctx.PropertiesService.getDocumentProperties().getProperty('cePick|2026-09'), null);
});

/* ---------- 점검에서 찾은 문제들 ---------- */

function sheetRows(sh, from, to, cols) {
  const out = [];
  for (let r = from; r <= to; r++) out.push(sh.getRange(r, 1, 1, cols).getValues()[0].map(String));
  return out;
}
function lastWeekRow(sh) {
  let last = 3;
  while (String(sh._get(last + BLK, 1)) === 'Date') last += BLK;
  return last;
}

test('달력 탭 줄을 지워 칸이 밀려도 적어 둔 기록이 날짜 숫자로 바뀌지 않고, 그렇다고 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  assert.strictEqual(String(cal._get(6, 3)), '8', '전제: 9/8(화) 날짜 칸');
  cal._set(7, 3, '설2');
  ctx.ceRenderCalendar(2026, 10);
  ctx.ceRenderCalendar(2026, 9);
  const sept = () => plain(ctx.ceReadStoredExceptions()).filter(e => e.start.slice(0, 7) === '2026-09');
  assert.deepStrictEqual(sept().map(e => e.name), ['설2']);

  cal.deleteRow(2);                                   // 안내 줄을 지움 → 아래 칸이 한 줄씩 올라감
  const out = ctx.ceGenerateMonth(2026, 9);
  assert.deepStrictEqual(sept().map(e => e.name), ['설2'], '배정표를 만들어도 기록이 그대로');
  assert.ok(plain(out.notes).some(n => n.indexOf('줄이나 칸이 옮겨져') >= 0), plain(out.notes).join('\n'));

  pickMonth(ctx, ss, '2026-10');
  assert.deepStrictEqual(sept().map(e => e.name), ['설2'], '달을 옮겨도 기록이 그대로');
  assert.ok(ss.toasts[ss.toasts.length - 1].msg.indexOf('저장하지 못했습니다') >= 0, ss.toasts[ss.toasts.length - 1].msg);

  pickMonth(ctx, ss, '2026-09');                      // 새로 그린 달력에는 기록이 제자리에 나온다
  assert.strictEqual(String(cal._get(6, 3)), '8');
  assert.strictEqual(String(cal._get(7, 3)), '설2');
  assert.ok(ss.toasts[ss.toasts.length - 1].msg.indexOf('불러왔습니다') >= 0);
});

test('배정표 앞쪽에 열을 끼워 넣으면 이름을 밀려 읽지 않고, 새로 만들기 전에 꼭 묻는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const before = sheetRows(ss.getSheetByName('2026-09'), 3, 22, 9);
  ss.getSheetByName('2026-09').insertColumnBefore(2);
  assert.strictEqual(ctx.ceReadMonthCellsNow('2026-09'), null, '날짜가 B~G 에 없으면 읽지 않는다');

  let info = null;
  const no = ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-15', confirm: (ch, i) => { info = plain(i); return false; } });
  assert.ok(no.cancelled);
  assert.strictEqual(info.unreadable, true);
  assert.strictEqual(String(ss.getSheetByName('2026-09')._get(3, 3)), '31', '아니요 → 표는 그대로');

  const yes = ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-15', confirm: () => true });
  assert.deepStrictEqual(sheetRows(ss.getSheetByName('2026-09'), 3, 22, 9), before, '이름이 하루씩 밀리지 않는다');
  assert.ok(plain(yes.notes).some(n => n.indexOf('표의 모양이 달라져') >= 0));

  let msg = '';
  const ui = { alert: (t, m) => { msg = m; return 'YES'; }, ButtonSet: { YES_NO: 1 }, Button: { YES: 'YES' } };
  assert.strictEqual(ctx.ceConfirmOverwrite(ui, [], { sheetName: '2026-09', keep: null, unreadable: true }, '2026-09-15'), true);
  assert.ok(msg.indexOf('모양이 달라져서') >= 0 && msg.indexOf('지난 날짜까지') >= 0, msg);
});

test('배정표 첫 블록 Date 줄 이름을 고쳐 읽지 못해도, 새로 만들기 전에 묻는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ss.getSheetByName('2026-09')._set(3, 1, '날짜');
  let asked = false;
  const out = ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-15', confirm: () => { asked = true; return false; } });
  assert.ok(asked && out.cancelled);
  assert.strictEqual(String(ss.getSheetByName('2026-09')._get(3, 1)), '날짜', '표는 그대로');
});

test('현관안내 열 앞에 열을 끼워 넣어도 현관안내 이름을 머리글로 찾아 읽는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const want = plain(ctx.ceReadMonthCellsNow('2026-09'));
  assert.ok(want.ushers['2026-09-07'].length === 2, '전제: 현관안내 두 명');
  ss.getSheetByName('2026-09').insertColumnBefore(8);   // H열 → 기도 백업·현관안내가 J·K열로 밀림
  assert.deepStrictEqual(plain(ctx.ceReadMonthCellsNow('2026-09')), want);
});

test('리셋한 달 바로 앞 달을 그 달 끝까지 그대로 두고 다시 만들어도, 리셋한 달 날짜는 맨 위부터 센다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  // 명단 순서를 바꿔 9월 표에 적힌 이름이 지금 계산과 달라지게 합니다 (그래야 표에서 이어 갈 자리를 셉니다).
  const rot = ss.getSheetByName('로테이션');
  const bcol = rot.getRange(1, 1, 1, rot.getLastColumn()).getValues()[0].indexOf('기도 백업') + 1;
  assert.deepStrictEqual([rot._get(2, bcol), rot._get(3, bcol)].map(String), ['백1', '백2']);
  rot._set(2, bcol, '백2');
  rot._set(3, bcol, '백1');
  ctx.ceSetRestartMonth(2026, 10);                   // 10월 표는 아직 없음
  ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30' });
  const sep = ss.getSheetByName('2026-09');
  const last = lastWeekRow(sep);
  assert.strictEqual(String(sep._get(last, 7)), '3');
  assert.strictEqual(String(sep._get(last, BCOL)), '(30)', '9월 표 기도 백업은 9/30 몫만 (10/3 은 리셋한 10월 몫)');
  assert.strictEqual(String(sep._get(last, UCOL)), '(30)');

  const oct = ctx.ceGenerateMonth(2026, 10);
  const o = ss.getSheetByName('2026-10');
  assert.strictEqual(String(o._get(3, BCOL)), '(3)');
  assert.deepStrictEqual(plain(backupsAt(o, 3)), ['백2', '백1'], '10/3 은 바뀐 명단 맨 위부터');
  const note = plain(oct.notes).filter(n => n.indexOf('10/3(토)') === 0)[0];
  assert.ok(note && note.indexOf('다시 만들어 주세요') < 0, note);
});

test('리셋한 달 표의 나뉜 토요일 기도 백업을 손으로 고쳐도, 앞 달 표는 9/30 몫만 보여 주고 다시 만들라고 하지 않는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceSetRestartMonth(2026, 10);
  ctx.ceGenerateMonth(2026, 10, { keepUntil: '2026-09-30' });
  ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30' });
  const sep = ss.getSheetByName('2026-09');
  const last = lastWeekRow(sep);
  const before = plain(backupsAt(sep, last));
  const o = ss.getSheetByName('2026-10');
  assert.strictEqual(String(o._get(3, BCOL)), '(3)', '전제: 10월 표 첫 주는 10/3 몫');
  o._set(4, BCOL, '백3');
  o._set(5, BCOL, '백2');
  const out = ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30' });
  assert.strictEqual(String(sep._get(last, BCOL)), '(30)', '기도 백업은 9/30 몫만');
  assert.deepStrictEqual(plain(backupsAt(sep, last)), before, '9/30 두 사람은 9월 표 그대로');
  assert.strictEqual(String(sep._get(last, UCOL)), '(30)', '현관안내는 9/30 몫만');
  // 10월 표를 다시 만들어도 손으로 고친 10/3 은 지난 날이라 그대로, 9월 표를 다시 만들라는 말도 없다
  const again = ctx.ceGenerateMonth(2026, 10, { keepUntil: '2026-10-05' });
  assert.deepStrictEqual(plain(backupsAt(o, 3)), ['백3', '백2']);
  assert.ok(!plain(again.notes).some(n => n.indexOf('다시 만들어 주세요') >= 0), plain(again.notes).join('\n'));
  assert.ok(plain(out.warnings).length === 0, plain(out.warnings).join('\n'));
});

/* ---------- 마지막 점검(시나리오 시험)에서 찾은 문제들 ---------- */

test('달력 날짜 칸 하나를 지우거나 그 칸에 이름을 적어도, 그 달에 적은 다른 이름은 저장된다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  for (const d of [3, 10, 17]) { const c = findDayCell(cal, d); cal._set(c.row, c.col, '설4'); }
  const c15 = findDayCell(cal, 15);
  cal._set(c15.row - 1, c15.col, '설2');            // 날짜 칸(15)에 이름을 잘못 적음
  const c22 = findDayCell(cal, 22);
  cal._set(c22.row - 1, c22.col, '');               // 날짜 칸(22)을 지움
  pickMonth(ctx, ss, '2026-10');
  const stored = plain(ctx.ceReadStoredExceptions()).map(e => e.start.slice(8) + e.name);
  assert.deepStrictEqual(stored, ['03설4', '10설4', '17설4']);
  assert.ok(ss.toasts[ss.toasts.length - 1].msg.indexOf('불러왔습니다') >= 0, '어긋났다고 하지 않는다');
  pickMonth(ctx, ss, '2026-09');
  assert.strictEqual(String(cal._get(c15.row - 1, c15.col)), '15', '날짜 칸은 다시 그려진다');
  assert.strictEqual(String(cal._get(c22.row - 1, c22.col)), '22');
});

test('달력 맨 위에 줄을 끼워 연월 칸이 밀려나도, 그 칸에서 달을 고르면 달력이 제자리로 다시 그려진다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const shift = m => { const out = new Map(); for (const [k, v] of m) { const [r, c] = k.split(',').map(Number); out.set((r + 1) + ',' + c, v); } return out; };
  cal.cells = shift(cal.cells); cal.validations = shift(cal.validations);   // 1줄 위에 줄 하나 끼움
  assert.strictEqual(ctx.ceSaveCalendar(), -1, '전제: 어긋남');
  cal._set(2, 2, '2026-09');
  ctx.onEdit({ range: cal.getRange(2, 2), value: '2026-09' });
  assert.strictEqual(String(cal._get(1, 2)), '2026-09');
  assert.deepStrictEqual([...cal.validations.keys()], ['1,2'], '드롭다운은 B1 하나만');
  assert.ok(ctx.ceSaveCalendar() >= 0, '다시 제자리');
});

test('배정표 블록 안 줄 하나를 지우면 다음 주 날짜를 이름으로 읽지 않고, 새로 만들기 전에 묻는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ss.getSheetByName('2026-09').deleteRow(14);       // 셋째 주 '기도 백업' 둘째 줄
  assert.strictEqual(ctx.ceReadMonthCellsNow('2026-09'), null);
  let info = null;
  ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30', confirm: (ch, i) => { info = plain(i); return false; } });
  assert.ok(info && info.unreadable);
});

test("다음 달 달력에 그 주 토요일 '휴일(현관안내)' 를 적어도, 지난달 표에 적힌 두 사람이 다음 주에 또 서지 않는다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceWriteStoredExceptions([{ name: '휴일', start: '2026-10-03', end: '2026-10-03', role: ctx.CE_ROLE.USHER }]);
  const out = ctx.ceGenerateMonth(2026, 10);
  const oct = ss.getSheetByName('2026-10');
  const wk = b => ushersAt(oct, b).join(',');
  assert.strictEqual(wk(blk(0)), '안2,안3', '9/28 주는 9월 표 그대로');
  assert.strictEqual(wk(blk(1)), '안4,안5', '다음 주는 그 다음 두 사람');
  assert.ok(plain(out.notes).some(n => n.indexOf('9/30 주 현관안내는 [2026-09] 표에 적힌 사람을 그대로') === 0), plain(out.notes).join('\n'));
});

test('리셋한 달이 월요일·화요일에 시작해도, 앞 달 표 마지막 줄에 남은 예전 이름을 알려 준다', () => {
  for (const [y, m, prev, days] of [[2026, 12, '2026-11', '12/1~12/5'], [2027, 2, '2027-01', '2/1~2/6']]) {
    const { ctx } = prepared(fullRotations());
    for (let k = 9; k <= 12; k++) ctx.ceGenerateMonth(2026, k);
    if (y === 2027) ctx.ceGenerateMonth(2027, 1);
    ctx.ceSetRestartMonth(y, m);
    const out = ctx.ceGenerateMonth(y, m);
    const note = plain(out.notes).filter(n => n.indexOf('[' + prev + '] 표 마지막 줄의 ' + days + ' 칸에는 예전(리셋 전) 이름') === 0)[0];
    assert.ok(note && note.indexOf('[' + prev + '] 도 다시 만들어 주세요') > 0, plain(out.notes).join('\n'));
    ctx.ceGenerateMonth(Number(prev.slice(0, 4)), Number(prev.slice(5, 7)), { keepUntil: prev + '-15' });
    const again = ctx.ceGenerateMonth(y, m);
    assert.ok(!plain(again.notes).some(n => n.indexOf('표 마지막 줄') >= 0), '앞 달을 다시 만들면 알림이 없어진다');
  }
});

test('다음 달을 다시 만들어 그 달 첫 주가 바뀌면, 앞 달 표 마지막 줄도 다시 만들라고 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  const sep = ss.getSheetByName('2026-09');
  const last = lastWeekRow(sep);
  const who = String(sep._get(last + 1, 5));          // 10/1(목) 설교자 (9월 표 마지막 줄)
  ctx.ceWriteStoredExceptions([{ name: who, start: '2026-10-01', end: '2026-10-01', role: ctx.CE_ROLE.ALL }]);
  const oct = ctx.ceGenerateMonth(2026, 10, { keepUntil: '2026-09-30' });
  const now = String(ss.getSheetByName('2026-10')._get(4, 5));
  assert.notStrictEqual(now, who, '전제: 10월 표의 10/1 이 바뀜');
  assert.ok(plain(oct.notes).some(n => n.indexOf('[2026-09] 표 마지막 줄의 10/1') === 0 &&
    n.indexOf('이 표와 다른 예전 이름') > 0 && n.indexOf('[2026-09] 도 다시 만들어 주세요') > 0), plain(oct.notes).join('\n'));
  ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30' });
  assert.strictEqual(String(sep._get(lastWeekRow(sep) + 1, 5)), now, '9월 표도 10월 표를 따른다');
  const again = ctx.ceGenerateMonth(2026, 10, { keepUntil: '2026-09-30' });
  assert.ok(!plain(again.notes).some(n => n.indexOf('표 마지막 줄') >= 0), plain(again.notes).join('\n'));
});

test('이름 체크 목록은 표에 실제로 적은 이름으로 만든다 (이웃 달 표에서 따온 칸 포함)', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  ctx.ceGenerateMonth(2026, 10);
  const oct = ss.getSheetByName('2026-10');
  oct._set(4, 7, '손님');                             // 10/3(토) 설교자를 손으로 바꿈 (10월 표가 주인)
  ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-30' });
  const sep = ss.getSheetByName('2026-09');
  const last = lastWeekRow(sep);
  assert.strictEqual(String(sep._get(last + 1, 7)), '손님', '9월 표의 10/3 은 10월 표를 따른다');
  const listed = [];
  for (let r = last + BLK; r < last + 30; r++) for (let c = 2; c <= 7; c++) listed.push(String(sep._get(r, c)));
  assert.ok(listed.indexOf('손님') >= 0, '표에 보이는 이름은 체크 목록에도 있다');
});

test('그 주 수요일이 지나 그 주 기도 백업을 그대로 둘 때, 토요일에 빠진다고 적힌 사람이 있으면 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sep = ss.getSheetByName('2026-09');
  assert.strictEqual(String(sep._get(blk(1), BCOL)), '(9,12)');
  const who = backupsAt(sep, blk(1))[0];                         // 9/12(토) 기도 백업 첫 사람
  ctx.ceWriteStoredExceptions([{ name: who, start: '2026-09-12', end: '2026-09-12', role: ctx.CE_ROLE.ALL }]);
  const out = ctx.ceGenerateMonth(2026, 9, { keepUntil: '2026-09-10' });
  assert.ok(plain(out.notes).some(n => n.indexOf('9/12(토) 기도 백업 ' + who + ' 님은 달력에 빠진다고') === 0), plain(out.notes).join('\n'));
});

test('리셋 전에 만든 앞 달 표의 나뉜 주 현관안내 머리글이 1일 뒤 날까지 적혀 있으면, 앞 달도 다시 만들라고 알려 준다', () => {
  const { ctx, ss } = prepared(fullRotations());
  for (let k = 9; k <= 12; k++) ctx.ceGenerateMonth(2026, k);
  const dec = ss.getSheetByName('2026-12');
  const last = lastWeekRow(dec);
  assert.strictEqual(String(dec._get(last, UCOL)), '(30,2)', '전제: 리셋 전 12월 표는 1/2 까지 맡음');
  assert.strictEqual(String(dec._get(last, BCOL)), '(30,2)');
  ctx.ceSetRestartMonth(2027, 1);
  const jan = ctx.ceGenerateMonth(2027, 1);
  assert.ok(plain(jan.notes).some(n => /\[2026-12\] 표 마지막 줄의 [^칸]*1\/2 칸에는 예전\(리셋 전\) 이름/.test(n)), plain(jan.notes).join('\n'));
  ctx.ceGenerateMonth(2026, 12, { keepUntil: '2026-12-17' });
  assert.strictEqual(String(dec._get(lastWeekRow(dec), UCOL)), '(30)');
  assert.strictEqual(String(dec._get(lastWeekRow(dec), BCOL)), '(30)');
  const again = ctx.ceGenerateMonth(2027, 1);
  assert.ok(!plain(again.notes).some(n => n.indexOf('표 마지막 줄') >= 0), plain(again.notes).join('\n'));
});

test('달력 한 칸에 같은 이름을 두 번 적어도 한 번만 저장한다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 8);
  cal._set(c.row, c.col, '설3, 설3, 설3(설교)');
  pickMonth(ctx, ss, '2026-10');
  const stored = plain(ctx.ceReadStoredExceptions()).map(e => e.start.slice(8) + e.name + e.role);
  assert.deepStrictEqual(stored, ['08설3ALL', '08설3SERMON']);
});

test('맞바꾼 두 날이 오늘을 사이에 두었을 때, 그 사이 날에 휴가를 적으면 그날은 그대로 두지 않고 새로 배정한다', () => {
  const lists = { '설교': ['설1(하프)', '설2', '설3'], '토요설교': ['토1'], '기도 백업': ['백1', '백2'],
    '휴일(설교)': ['휴1'], '현관안내': ['안5', '안2', '안1', '안3', '백1', '안4', '안6', '백2'] };
  const { ctx, ss } = prepared(lists);
  pickMonth(ctx, ss, '2026-08');
  ctx.ceWriteStoredExceptions([{ name: '설2', start: '2026-12-16', end: '2026-12-16', role: ctx.CE_ROLE.SERMON }]);
  for (let k = 9; k <= 12; k++) ctx.ceGenerateMonth(2026, k);
  const cells = plain(ctx.ceReadMonthCellsNow('2026-12'));
  assert.ok(cells.swapPairs.some(p => p[0] === '2026-12-16' && p[1] === '2026-12-21'), '전제: 12/16 과 12/21 을 맞바꿈');
  // 아무것도 안 바꾸면 맞바꾼 날(12/21)까지 그대로 둡니다
  const same = ctx.ceGenerateMonth(2026, 12, { keepUntil: '2026-12-17', confirm: () => { throw new Error('바뀌는 칸 없어야 함'); } });
  assert.ok(plain(same.notes)[0].indexOf('12/21 까지는') === 0, plain(same.notes)[0]);
  const who = cells.days['2026-12-21'].preacher;
  ctx.ceWriteStoredExceptions(plain(ctx.ceReadStoredExceptions())
    .concat([{ name: who, start: '2026-12-21', end: '2026-12-21', role: ctx.CE_ROLE.ALL }]));
  ctx.ceGenerateMonth(2026, 12, { keepUntil: '2026-12-17', confirm: () => true });
  const now = plain(ctx.ceReadMonthCellsNow('2026-12'));
  assert.notStrictEqual(now.days['2026-12-21'].preacher, who, '휴가 적은 사람은 12/21 에 남지 않는다');
  assert.strictEqual(now.days['2026-12-17'].preacher, cells.days['2026-12-17'].preacher, '오늘까지는 그대로');
});

/* ---------- 본문 줄 (리딩지저스 52주 4년 주기) ---------- */

test('본문 배정표는 52주 x 6일, 칸마다 1~4년차 네 본문이다', () => {
  const { ctx } = prepared(fullRotations());
  assert.strictEqual(ctx.CE_PASSAGE_WEEKS.length, 52);
  ctx.CE_PASSAGE_WEEKS.forEach((week, w) => {
    assert.strictEqual(week.length, 6, (w + 1) + '주 날 수');
    week.forEach((day, d) => {
      const parts = day.split('|');
      assert.strictEqual(parts.length, 4, (w + 1) + '주 ' + (d + 1) + '일: ' + day);
      parts.forEach(t => assert.ok(t.trim().length > 0, (w + 1) + '주 ' + (d + 1) + '일 빈 본문'));
    });
  });
});

test('날짜마다 본문: 2027-01-04 이 1년차 1주 1일, 해마다 다음 년차, 2031 년은 다시 1년차', () => {
  const { ctx } = prepared(fullRotations());
  const P = iso => ctx.cePassageFor(iso);
  // 1년차 (2027) — 1주는 1/4(월) ~ 1/9(토)
  assert.strictEqual(P('2027-01-04'), '창 1장');
  assert.strictEqual(P('2027-01-05'), '창 5장');
  assert.strictEqual(P('2027-01-09'), '창 21장');
  assert.strictEqual(P('2027-12-11'), '유다서');
  assert.strictEqual(P('2028-01-01'), '시 147장', '2028-01-01(토) 은 2027년 52주');
  // 2년차·3년차·4년차의 1주 1일
  assert.strictEqual(P('2028-01-03'), '창 2장');
  assert.strictEqual(P('2029-01-01'), '창 3장');
  assert.strictEqual(P('2029-12-31'), '창 4장', '2029-12-31(월) 은 2030년 1주');
  assert.strictEqual(P('2030-12-28'), '시 150장', '4년차 마지막 날');
  // 2031 년은 다시 1년차
  assert.strictEqual(P('2030-12-30'), '창 1장');
  assert.strictEqual(P('2031-01-06'), P('2027-01-11'));
  // 배정표 앞 날짜, 주일, 53주는 비운다
  ['2026-12-17', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-10', '2032-12-27'].forEach(iso => {
    assert.strictEqual(P(iso), '', iso + ' 은 비어야 한다');
  });
  // 2027 ~ 2030 월~토는 하루도 빠짐없이 본문이 있다
  for (let t = Date.UTC(2027, 0, 4); t < Date.UTC(2031, 0, 1); t += 86400000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0) assert.strictEqual(P(iso), '', iso);
    else assert.ok(P(iso), iso + ' 본문이 비었다');
  }
});

test('월별 표 설교자 아래 본문 줄에 그날 본문이 들어간다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2027, 1);
  const sh = ss.getSheetByName('2027-01');
  assert.strictEqual(String(sh._get(blk(0) + PAS, 1)), '본문');
  assert.strictEqual(String(sh._get(blk(1) + PAS, 1)), '본문');
  // 첫 주 12/28 ~ 1/2 은 배정표(1/4 시작) 앞이라 비어 있다
  for (let c = 2; c <= 7; c++) assert.strictEqual(String(sh._get(blk(0) + PAS, c)), '', c + '열');
  // 1/4 ~ 1/9
  assert.deepStrictEqual([2, 3, 4, 5, 6, 7].map(c => String(sh._get(blk(1) + PAS, c))),
    ['창 1장', '창 5장', '창 9장', '창 13장', '창 17장', '창 21장']);
  // 설교자 줄과 I열 기도 백업은 그대로
  assert.ok(String(sh._get(blk(1) + 1, 2)).length > 0, '1/4 설교자');
  assert.ok(backupsAt(sh, blk(1))[0].length > 0, '1/6 주 기도 백업');
  // 본문 칸은 글자 서식이라 '1-2' 같은 글이 날짜로 바뀌지 않는다
  assert.strictEqual(sh.formats.get((blk(1) + PAS) + ',2'), '@');
  // 다시 읽으면 본문은 이름이 아니다
  const cells = plain(ctx.ceReadMonthCellsNow('2027-01'));
  assert.strictEqual(cells.days['2027-01-04'].passage, '창 1장');
  assert.ok(cells.days['2027-01-04'].preacher.indexOf('창') < 0, cells.days['2027-01-04'].preacher);
  assert.ok(cells.days['2027-01-06'].subs.every(n => n.indexOf('창') < 0), cells.days['2027-01-06'].subs.join(','));
});

test('손으로 고친 본문은 다시 만들어도 그대로 두고, 지운 칸은 배정표대로 다시 채운다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2027, 1);
  const sh = ss.getSheetByName('2027-01');
  const before = sermonsOf(sh, '2027-01').map(d => d.name);
  sh._set(blk(1) + PAS, 3, '창 5장 1-15절');      // 1/5 본문을 손으로 고침
  sh._set(blk(1) + PAS, 4, '');                    // 1/6 본문을 지움
  ctx.ceGenerateMonth(2027, 1);
  assert.strictEqual(String(sh._get(blk(1) + PAS, 3)), '창 5장 1-15절');
  assert.strictEqual(String(sh._get(blk(1) + PAS, 4)), '창 9장');
  assert.strictEqual(String(sh._get(blk(1) + PAS, 2)), '창 1장');
  assert.deepStrictEqual(sermonsOf(sh, '2027-01').map(d => d.name), before, '설교자는 그대로');
});

test('본문 줄이 없던 예전 표도 다시 만들면 본문 줄이 생기고 이름은 그대로다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2027, 1);
  let sh = ss.getSheetByName('2027-01');
  const before = sermonsOf(sh, '2027-01').map(d => d.name);
  const beforeBackups = [];
  for (let base = 3; String(sh._get(base, 1)) === 'Date'; base += BLK) beforeBackups.push(backupsAt(sh, base).join(','));
  // 본문 줄을 뺀 네 줄 모양(기도 백업은 날짜 칸 아래 두 줄, 현관안내는 I열)으로 다시 씁니다
  const title = sh._get(1, 1);
  const old = [];
  for (let base = 3; String(sh._get(base, 1)) === 'Date'; base += BLK) {
    const days = String(sh._get(base, BCOL)).match(/\d+/g) || [];
    const pair = backupsAt(sh, base);
    const r = k => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(c => c === 9 ? sh._get(base + k, UCOL) : sh._get(base + k, c));
    const sub = (k, label) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(c =>
      c === 1 ? label : (c <= 7 && days.indexOf(String(Number(sh._get(base, c)))) >= 0 ? pair[k] : ''));
    old.push(r(0), r(1), sub(0, '기도 백업'), sub(1, ''));
  }
  ss.deleteSheet(sh);
  sh = ss.insertSheet('2027-01');
  sh._set(1, 1, title);
  sh._set(2, 2, '월'); sh._set(2, 3, '화'); sh._set(2, 4, '수'); sh._set(2, 5, '목'); sh._set(2, 6, '금'); sh._set(2, 7, '토');
  sh._set(2, 9, '현관안내(수,토)');
  old.forEach((row, i) => row.forEach((v, j) => sh._set(3 + i, 1 + j, v)));
  assert.strictEqual(String(sh._get(3 + 4, 1)), 'Date', '전제: 네 줄짜리 표');
  const cells = plain(ctx.ceReadMonthCellsNow('2027-01'));
  assert.ok(cells && cells.days['2027-01-04'].passage === undefined, '예전 표에는 본문이 없다');
  ctx.ceGenerateMonth(2027, 1);
  sh = ss.getSheetByName('2027-01');
  assert.strictEqual(String(sh._get(blk(1), 1)), 'Date');
  assert.strictEqual(String(sh._get(blk(1) + PAS, 1)), '본문');
  assert.strictEqual(String(sh._get(blk(1) + PAS, 2)), '창 1장');
  assert.deepStrictEqual(sermonsOf(sh, '2027-01').map(d => d.name), before);
  const afterBackups = [];
  for (let base = 3; String(sh._get(base, 1)) === 'Date'; base += BLK) afterBackups.push(backupsAt(sh, base).join(','));
  assert.deepStrictEqual(afterBackups, beforeBackups, '기도 백업은 I열로 옮겨 그대로');
  assert.strictEqual(String(sh._get(2, BCOL)), '기도백업(수,토)');
});

test('앞뒤 달과 겹치는 날 본문은 그 날짜 달 표에 적힌 것을 따른다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2027, 3);
  ctx.ceGenerateMonth(2027, 4);
  const mar = ss.getSheetByName('2027-03');
  const apr = ss.getSheetByName('2027-04');
  const last = lastWeekRow(mar);                       // 3/29 ~ 4/3 주
  assert.strictEqual(String(mar._get(last, 2)), '29', '전제: 3월 표 마지막 주');
  assert.strictEqual(String(apr._get(3, 2)), '29', '전제: 4월 표 첫 주');
  assert.strictEqual(String(apr._get(3 + PAS, 2)), '왕하 1장');
  assert.strictEqual(String(mar._get(last + PAS, 5)), '왕하 13장', '3월 표의 4/1');
  mar._set(last + PAS, 2, '왕하 1장 1-8절');           // 3월 표에서 3/29 를 고침
  apr._set(3 + PAS, 5, '왕하 13장 14-21절');           // 4월 표에서 4/1 을 고침
  ctx.ceGenerateMonth(2027, 4);
  assert.strictEqual(String(apr._get(3 + PAS, 2)), '왕하 1장 1-8절', '4월 표의 3/29 는 3월 표를 따른다');
  assert.strictEqual(String(apr._get(3 + PAS, 5)), '왕하 13장 14-21절', '4월 표의 4/1 은 그대로');
  ctx.ceGenerateMonth(2027, 3);
  assert.strictEqual(String(mar._get(last + PAS, 5)), '왕하 13장 14-21절', '3월 표의 4/1 은 4월 표를 따른다');
  assert.strictEqual(String(mar._get(last + PAS, 2)), '왕하 1장 1-8절', '3월 표의 3/29 는 그대로');
});

/* ---------- 기도 백업 I열: 휴일·빈칸·못 채운 주·이웃 달 ---------- */

test('기도 백업 주의 수·토가 모두 휴일이면 I열 두 칸을 비우고 메모를 남긴다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  for (const d of [16, 19]) { const c = findDayCell(cal, d); cal._set(c.row, c.col, '휴일'); }
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const base = blk(2);
  assert.strictEqual(String(sh._get(base, BCOL)), '(16,19)', '날짜는 남는다');
  assert.deepStrictEqual(plain(backupsAt(sh, base)), ['', '']);
  assert.strictEqual(sh.notes.get((base + 1) + ',' + BCOL), '휴일 — 직접 입력하세요');
  // 비운 주는 순서를 쓰지 않는다: 다음 주가 그 순서를 이어받는다
  assert.deepStrictEqual(plain(backupsAt(sh, blk(1))), ['백3', '백1']);
  assert.deepStrictEqual(plain(backupsAt(sh, blk(3))), ['백2', '백3']);
});

test("수요일을 '빈칸' 으로 두면 기도 백업 머리글에 토요일만 남고, 머리 칸 메모에 이유를 적는다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceRenderCalendar(2026, 9);
  const cal = ss.getSheetByName('달력(예외자)');
  const c = findDayCell(cal, 9);
  cal._set(c.row, c.col, '빈칸');
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  assert.strictEqual(String(sh._get(blk(1), BCOL)), '(12)');
  assert.strictEqual(sh.formats.get(blk(1) + ',' + BCOL), '@', "'(12)' 가 -12 로 바뀌지 않게 글자 서식");
  assert.ok(backupsAt(sh, blk(1)).every(Boolean), '토요일 두 사람은 선다');
  assert.ok(String(sh.notes.get(blk(1) + ',' + BCOL)).indexOf('9/9(수) 은 빈칸이라') >= 0, sh.notes.get(blk(1) + ',' + BCOL));
  // 다시 읽으면 9/9 는 기도 백업이 없고 9/12 는 있다
  const cells = plain(ctx.ceReadMonthCellsNow('2026-09'));
  assert.deepStrictEqual(cells.days['2026-09-09'].subs, []);
  assert.deepStrictEqual(cells.days['2026-09-12'].subs, plain(backupsAt(sh, blk(1))));
});

test('그 주 기도 백업 명단 전원이 빠지면 I열 빈 칸을 진한 빨강으로 표시하고 이유를 적는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  // 저장 탭은 하루에 한 줄: 9/16(수)·9/19(토) 둘 다 셋 모두 빠짐
  const ex = [];
  for (const day of ['2026-09-16', '2026-09-19']) for (const n of ['백1', '백2', '백3']) ex.push({ name: n, start: day, end: day, role: ctx.CE_ROLE.ALL });
  ctx.ceWriteStoredExceptions(ex);
  const out = ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  const base = blk(2);
  assert.deepStrictEqual(plain(backupsAt(sh, base)), ['', '']);
  for (const r of [base + 1, base + 2]) {
    assert.strictEqual(sh.getRange(r, BCOL).getBackground(), '#ea9999', r + '줄');
    assert.strictEqual(sh.notes.get(r + ',' + BCOL), '배정할 사람이 없습니다 (전원 예외)');
  }
  assert.ok(plain(out.warnings).join('\n').indexOf('2026-09-16') >= 0, plain(out.warnings).join('\n'));
});

test('앞 달 표 I열에서 손으로 고친 두 사람은 다음 달 표의 같은 주에도 그대로 보인다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sep = ss.getSheetByName('2026-09');
  const last = lastWeekRow(sep);
  assert.strictEqual(String(sep._get(last, BCOL)), '(30,3)');
  sep._set(last + 1, BCOL, '손님');
  ctx.ceGenerateMonth(2026, 10);
  const oct = ss.getSheetByName('2026-10');
  assert.strictEqual(String(oct._get(3, BCOL)), '(30,3)');
  assert.deepStrictEqual(plain(backupsAt(oct, 3)), plain(backupsAt(sep, last)));
  assert.deepStrictEqual(plain(subsOn(oct, '2026-10', '2026-10-03')), plain(backupsAt(sep, last)));
});

test("I열 머리글을 '기도 백업(수,토)' 로 띄어 써도 기도 백업 열로 읽는다", () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const want = plain(ctx.ceReadMonthCellsNow('2026-09'));
  ss.getSheetByName('2026-09')._set(2, BCOL, '기도 백업(수,토)');
  assert.deepStrictEqual(plain(ctx.ceReadMonthCellsNow('2026-09')), want);
});

test('I·J열 머리글(2행)을 지워도 기도 백업·현관안내를 제자리에서 읽는다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const want = plain(ctx.ceReadMonthCellsNow('2026-09'));
  const sh = ss.getSheetByName('2026-09');
  sh._set(2, BCOL, '');
  sh._set(2, UCOL, '');
  assert.deepStrictEqual(plain(ctx.ceReadMonthCellsNow('2026-09')), want);
});

test('주마다 본문 아래 빈 줄이 하나씩 들어가고, 그 줄은 글도 색도 없다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 9);
  const sh = ss.getSheetByName('2026-09');
  for (let w = 0; w < 5; w++) {
    const gap = blk(w) + 3;
    assert.strictEqual(String(sh._get(blk(w) + PAS, 1)), '본문');
    for (let c = 1; c <= UCOL; c++) {
      assert.strictEqual(String(sh._get(gap, c) || ''), '', gap + '행 ' + c + '열에 글이 있다');
      assert.ok(!sh.backgrounds.get(gap + ',' + c), gap + '행 ' + c + '열에 바탕색이 있다');
    }
  }
  // 이름 체크 목록은 마지막 주 빈 줄 다음 줄부터
  assert.ok(String(sh._get(tableEnd(5) + 2, 1)).indexOf('이름을 체크하면') === 0, String(sh._get(tableEnd(5) + 2, 1)));
});

test('빈 줄 없이 세 줄짜리로 만든 표도 그대로 읽고, 다시 만들면 빈 줄이 생긴다', () => {
  const { ctx, ss } = prepared(fullRotations());
  ctx.ceGenerateMonth(2026, 11);
  ctx.ceGenerateMonth(2026, 12);
  const want = plain(ctx.ceReadMonthCellsNow('2026-11'));
  const before = snapshot(ss, '2026-12');
  // 11월 표를 빈 줄 없는 세 줄 모양(바로 전 버전)으로 다시 씁니다
  let nov = ss.getSheetByName('2026-11');
  const rows = [];
  for (let r = 1; r <= 2; r++) rows.push([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(c => nov._get(r, c)));
  for (let base = 3; String(nov._get(base, 1)) === 'Date'; base += BLK) {
    for (let k = 0; k < 3; k++) rows.push([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(c => nov._get(base + k, c)));
  }
  ss.deleteSheet(nov);
  nov = ss.insertSheet('2026-11');
  rows.forEach((row, i) => row.forEach((v, j) => nov._set(1 + i, 1 + j, v)));
  assert.strictEqual(String(nov._get(6, 1)), 'Date', '전제: 세 줄짜리 표');
  assert.deepStrictEqual(plain(ctx.ceReadMonthCellsNow('2026-11')), want, '세 줄짜리 표도 같게 읽는다');
  // 12월은 그 표에 이어서 같은 결과
  ctx.ceGenerateMonth(2026, 12);
  assert.strictEqual(snapshot(ss, '2026-12'), before);
  // 11월을 다시 만들면 빈 줄이 들어간 모양이 된다
  ctx.ceGenerateMonth(2026, 11, { keepUntil: '2026-11-30' });
  nov = ss.getSheetByName('2026-11');
  assert.strictEqual(String(nov._get(blk(1), 1)), 'Date');
  assert.strictEqual(String(nov._get(blk(0) + 3, 1) || ''), '');
  assert.deepStrictEqual(plain(ctx.ceReadMonthCellsNow('2026-11')), want, '다시 만들어도 이름은 그대로');
});

console.log('\n' + passed + ' passed');
