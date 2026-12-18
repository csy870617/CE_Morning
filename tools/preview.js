/* 시트 없이 배정 결과를 미리 봅니다.
   node tools/preview.js [YYYY-MM] */
const R = require('../src/Rotation.gs');
// 본문 배정표(Passages.gs)는 Rotation.gs 의 날짜 함수를 함께 씁니다
const passageCtx = Object.assign({}, R);
require('vm').runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '../src/Passages.gs'), 'utf8'), passageCtx);

const arg = process.argv[2] || '2026-09';
const [year, month] = arg.split('-').map(Number);

const cfg = {
  anchor: '2026-08-31', dawnDows: [1, 2, 3, 4, 5, 6],
  satDows: [6], backupDows: [3, 6]
};
// 로테이션 탭에 적는 그대로. '(하프)' 는 두 바퀴에 한 번만, 첫 바퀴에 섭니다.
const sheetLists = {
  sermon: ['김목사', '이목사', '박전도사(하프)', '최목사'],
  satSermon: ['강목사', '조전도사'],
  backup: ['오권사', '윤집사', '정집사', '서집사', '류집사', '한집사(하프)'],
  holidaySermon: ['한목사'],
  usher: ['고집사', '남집사', '도집사', '마집사', '배집사', '신집사', '양집사']
};
const rotations = {};
Object.keys(sheetLists).forEach(k => { rotations[k] = R.ceExpandHalf(sheetLists[k]); });
const exceptions = [
  { name: '이목사', start: '2026-09-07', end: '2026-09-12', role: R.CE_ROLE.ALL },
  { name: '정집사', start: '2026-09-02', end: '2026-09-02', role: R.CE_ROLE.BACKUP },
  { name: '휴일', start: '2026-09-16', end: '2026-09-17', role: R.CE_ROLE.ALL }
];

const grid = R.ceMonthGrid(year, month);
const sched = R.ceBuildSchedule(cfg, rotations, exceptions, grid.endIso);

const pad = (s, n) => {
  s = String(s == null ? '' : s);
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 0x2000 ? 2 : 1;
  return s + ' '.repeat(Math.max(0, n - w));
};

const ushersByWeek = {};
sched.usherWeeks.forEach(w => { ushersByWeek[w.iso] = w; });

console.log(`\n${year}년 ${month}월 새벽 설교자 및 백업   (기준일 ${cfg.anchor})\n`);
console.log(pad('', 10) + ['월', '화', '수', '목', '금', '토'].map(d => pad(d, 12)).join('') +
  '  |  ' + pad('기도백업(수,토)', 16) + '|  ' + '현관안내(수,토)');
for (const week of grid.weeks) {
  // 한 주 블록은 Date / 설교자 / 본문 세 줄 + 빈 줄, 기도 백업은 I열, 현관안내는 J열
  const rows = { Date: [], 설교자: [], 본문: [] };
  let firstIso = '';
  const days = [];
  const serving = [];
  let pair = [];
  for (const cell of week) {
    const a = sched.byIso[cell.iso] || {};
    rows.Date.push(cell.inMonth ? cell.day : `(${cell.day})`);
    rows['설교자'].push((a.preacher || '-') + (a.dowNoteSermon ? '*' : ''));
    rows['본문'].push(passageCtx.cePassageFor(cell.iso));
    if (R.ceBackupDows(cfg).includes(cell.dow)) {
      if (!firstIso) firstIso = cell.iso;
      days.push(cell.day);
      const subs = a.backups || [];
      if (subs.length) { serving.push(cell.day); if (!pair.length) pair = subs; }
    }
  }
  const w = ushersByWeek[firstIso] || { ushers: [] };
  const backupSide = [`(${(serving.length ? serving : days).join(',')})`].concat(pair.length ? pair.slice(0, 2) : ['-', '-']);
  const usherSide = [`(${days.join(',')})`].concat(w.ushers.length ? w.ushers : ['-', '-']);

  console.log('-'.repeat(110));
  Object.keys(rows).forEach((label, i) => {
    console.log(pad(label, 10) + rows[label].map(v => pad(v, 12)).join('') +
      '  |  ' + pad(backupSide[i] || '', 16) + '|  ' + (usherSide[i] || ''));
  });
  console.log('-'.repeat(110));
  console.log('');                // 주 사이 빈 줄
}
console.log('* 같은 요일 횟수(월요일 1번, 다른 요일 2번)를 넘어 다른 날과 순서를 바꾼 자리');
console.log('휴일로 잡은 날은 설교자를 휴일(설교) 명단에서 넣고, 기도 백업은 비워 둡니다 (한목사)');
console.log('토요일 설교는 토요설교 명단으로 따로 돕니다 (강목사·조전도사)');
console.log('기도 백업은 한 주에 두 사람이 수·토를 함께 맡고, 다음 주에 다음 두 사람으로 넘어갑니다');
console.log('(하프): 박전도사·한집사는 첫 바퀴에 서고, 두 번째 바퀴에서는 건너뜁니다');
console.log('현관안내는 수요일이 든 주마다 두 명씩 돌아갑니다 (그 주 기도 백업과 겹치지 않게)');
console.log('예외: 이목사 9/7~9/12 휴가, 정집사 9/2 기도백업 제외(그 주는 다음 사람에게), 9/16~9/17 휴일\n');
