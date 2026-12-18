/* 구글 시트 API 를 아주 얇게 흉내 낸 껍데기.
   시트에 붙는 코드(Setup/Sheets/Calendar/Render)를 Node 에서 한 번 돌려 보기 위한 것입니다.
   값·메모·병합·배경색만 실제로 기억하고, 나머지 서식은 받아만 두고 버립니다.

   apiStats 는 시트에 보낸 호출 수를 셉니다. 실제 시트에서는 호출 하나하나가 서버를 다녀오고,
   쓰기 뒤에 읽기가 오면 그때까지 쌓인 쓰기를 먼저 보내느라 한 번 더 기다립니다(roundTrips). */
const apiStats = { calls: 0, roundTrips: 0, pendingWrites: false };
function countCall(name) {
  apiStats.calls++;
  const isRead = /^(get|is)/.test(name);
  if (isRead) {
    if (apiStats.pendingWrites) apiStats.roundTrips++;
    apiStats.pendingWrites = false;
  } else {
    apiStats.pendingWrites = true;
  }
}
function counted(obj, skip) {
  Object.keys(obj).forEach(k => {
    const f = obj[k];
    if (typeof f !== 'function' || k.charAt(0) === '_' || (skip && skip.indexOf(k) >= 0)) return;
    obj[k] = function () { countCall(k); return f.apply(this, arguments); };
  });
  return obj;
}

function makeRange(sheet, row, col, numRows, numCols) {
  const r = {
    getRow: () => row,
    getValue() { return sheet._get(row, col); },
    getValues() {
      const out = [];
      for (let i = 0; i < numRows; i++) {
        const line = [];
        for (let j = 0; j < numCols; j++) line.push(sheet._get(row + i, col + j));
        out.push(line);
      }
      return out;
    },
    setValue(v) { sheet._set(row, col, v); return r; },
    setValues(vals) {
      if (vals.length !== numRows) throw new Error(`setValues 행 수가 안 맞음: ${vals.length} vs ${numRows}`);
      for (let i = 0; i < numRows; i++) {
        if (vals[i].length !== numCols) {
          throw new Error(`setValues 열 수가 안 맞음: ${vals[i].length} vs ${numCols}`);
        }
        for (let j = 0; j < numCols; j++) sheet._set(row + i, col + j, vals[i][j]);
      }
      return r;
    },
    getSheet: () => sheet,
    getColumn: () => col,
    getNumRows: () => numRows,
    getNumColumns: () => numCols,
    setNote(v) { sheet.notes.set(`${row},${col}`, v); return r; },
    getNote() { const v = sheet.notes.get(`${row},${col}`); return v === undefined ? '' : v; },
    getNotes() {
      const out = [];
      for (let i = 0; i < numRows; i++) {
        const line = [];
        for (let j = 0; j < numCols; j++) {
          const v = sheet.notes.get(`${row + i},${col + j}`);
          line.push(v === undefined ? '' : v);
        }
        out.push(line);
      }
      return out;
    },
    setFormula(f) { sheet._set(row, col, f); return r; },
    setVerticalAlignment() { return r; },
    clearContent() {
      for (let i = 0; i < numRows; i++) {
        for (let j = 0; j < numCols; j++) sheet._set(row + i, col + j, '');
      }
      return r;
    },
    merge() {
      if (numRows === 1 && numCols === 1) return r;
      sheet.merges.push({ row, col, numRows, numCols });
      return r;
    },
    breakApart() { sheet.merges = []; return r; },
    setDataValidation(rule) { sheet.validations.set(`${row},${col}`, rule); return r; },
    clearDataValidations() {
      for (let i = 0; i < numRows; i++) {
        for (let j = 0; j < numCols; j++) {
          sheet.validations.delete(`${row + i},${col + j}`);
          sheet.checkboxes.delete(`${row + i},${col + j}`);
        }
      }
      return r;
    },
    insertCheckboxes() {
      for (let i = 0; i < numRows; i++) {
        for (let j = 0; j < numCols; j++) {
          sheet.checkboxes.add(`${row + i},${col + j}`);
          if (sheet._get(row + i, col + j) === '') sheet._set(row + i, col + j, false);
        }
      }
      return r;
    },
    getA1Notation() {
      const letter = n => { let out = '', k = n; while (k > 0) { out = String.fromCharCode(65 + (k - 1) % 26) + out; k = Math.floor((k - 1) / 26); } return out; },
        a = `${letter(col)}${row}`;
      return numRows === 1 && numCols === 1 ? a : `${a}:${letter(col + numCols - 1)}${row + numRows - 1}`;
    }
  };
  /* setBackground(null) 은 실제 시트에서 '기본 바탕색' 으로 되돌리는 것이라 지워서 흉내 냅니다. */
  r.setBackground = color => {
    for (let i = 0; i < numRows; i++) {
      for (let j = 0; j < numCols; j++) {
        const key = `${row + i},${col + j}`;
        if (color === null || color === undefined) sheet.backgrounds.delete(key);
        else sheet.backgrounds.set(key, color);
      }
    }
    return r;
  };
  r.getBackground = () => sheet.backgrounds.get(`${row},${col}`);
  r.setBackgrounds = colors => {
    if (colors.length !== numRows || colors.some(line => line.length !== numCols)) {
      throw new Error('setBackgrounds 크기가 안 맞음');
    }
    for (let i = 0; i < numRows; i++) {
      for (let j = 0; j < numCols; j++) {
        const key = `${row + i},${col + j}`;
        const c = colors[i][j];
        if (c === null || c === undefined || c === '') sheet.backgrounds.delete(key);
        else sheet.backgrounds.set(key, c);
      }
    }
    return r;
  };
  /* 표시 형식은 '@'(글자) 인지 확인할 수 있게 기억해 둡니다. */
  r.setNumberFormat = f => {
    for (let i = 0; i < numRows; i++) {
      for (let j = 0; j < numCols; j++) sheet.formats.set(`${row + i},${col + j}`, f);
    }
    return r;
  };
  ['setFontColor', 'setFontWeight', 'setFontSize', 'setFontStyle',
   'setHorizontalAlignment', 'setWrap', 'setBorder'].forEach(m => { r[m] = () => r; });
  ['setFontWeights', 'setHorizontalAlignments', 'setWraps'].forEach(m => {
    r[m] = grid => {
      if (grid.length !== numRows || grid.some(line => line.length !== numCols)) {
        throw new Error(m + ' 크기가 안 맞음');
      }
      return r;
    };
  });
  return counted(r, ['getSheet', 'getRow', 'getColumn', 'getNumRows', 'getNumColumns', 'getA1Notation']);
}

function makeSheet(name) {
  const sheet = {
    name,
    cells: new Map(),
    notes: new Map(),
    backgrounds: new Map(),
    formats: new Map(),
    validations: new Map(),
    checkboxes: new Set(),
    conditionalRules: [],
    merges: [],
    hidden: false,
    _key: (row, col) => `${row},${col}`,
    _get(row, col) { const v = sheet.cells.get(sheet._key(row, col)); return v === undefined ? '' : v; },
    _set(row, col, v) { sheet.cells.set(sheet._key(row, col), v === undefined || v === null ? '' : v); },
    getName: () => sheet.name,
    setName(n) { sheet.name = n; return sheet; },
    isSheetHidden: () => sheet.hidden,
    showSheet() { sheet.hidden = false; return sheet; },
    getMaxRows: () => 1000,
    getMaxColumns: () => 26,
    getLastRow() {
      let last = 0;
      for (const [k, v] of sheet.cells) {
        if (v === '') continue;
        last = Math.max(last, Number(k.split(',')[0]));
      }
      return last;
    },
    getLastColumn() {
      let last = 0;
      for (const [k, v] of sheet.cells) {
        if (v === '') continue;
        last = Math.max(last, Number(k.split(',')[1]));
      }
      return last;
    },
    getRange(row, col, numRows, numCols) {
      return makeRange(sheet, row, col, numRows === undefined ? 1 : numRows, numCols === undefined ? 1 : numCols);
    },
    insertColumnBefore(col) {
      const moved = new Map();
      for (const [k, v] of sheet.cells) {
        const [r, c] = k.split(',').map(Number);
        moved.set(c >= col ? `${r},${c + 1}` : k, v);
      }
      sheet.cells = moved;
      return sheet;
    },
    deleteRow(row) {
      const shift = m => {
        const moved = new Map();
        for (const [k, v] of m) {
          const [r, c] = k.split(',').map(Number);
          if (r === row) continue;
          moved.set(r > row ? `${r - 1},${c}` : k, v);
        }
        return moved;
      };
      sheet.cells = shift(sheet.cells);
      sheet.notes = shift(sheet.notes);
      sheet.backgrounds = shift(sheet.backgrounds);
      return sheet;
    },
    deleteColumn(col) {
      const shift = m => {
        const moved = new Map();
        for (const [k, v] of m) {
          const [r, c] = k.split(',').map(Number);
          if (c === col) continue;
          moved.set(c > col ? `${r},${c - 1}` : k, v);
        }
        return moved;
      };
      sheet.cells = shift(sheet.cells);
      sheet.notes = shift(sheet.notes);
      sheet.backgrounds = shift(sheet.backgrounds);
      return sheet;
    },
    clear() {
      sheet.cells.clear(); sheet.notes.clear(); sheet.checkboxes.clear();
      sheet.backgrounds.clear();
      return sheet;
    },
    setConditionalFormatRules(rules) { sheet.conditionalRules = rules.slice(); return sheet; },
    getConditionalFormatRules: () => sheet.conditionalRules.slice(),
    clearNotes() { sheet.notes.clear(); return sheet; },
    hiddenColumns: new Set(),
    hideColumns(c, n) { for (let k = 0; k < (n || 1); k++) sheet.hiddenColumns.add(c + k); },
    columnWidths: new Map(),
    rowHeights: new Map(),
    setColumnWidth(c, w) { sheet.columnWidths.set(c, w); return sheet; },
    setRowHeight(r, h) { sheet.rowHeights.set(r, h); return sheet; },
    setColumnWidths(c, n, w) { for (let i = 0; i < n; i++) sheet.columnWidths.set(c + i, w); return sheet; },
    setFrozenRows: () => sheet,
    setFrozenColumns: () => sheet,
    hideSheet() { sheet.hidden = true; return sheet; },
    protections: [],
    protect() {
      const p = { warningOnly: false, description: '' };
      p.setWarningOnly = v => { p.warningOnly = v; return p; };
      p.setDescription = v => { p.description = v; return p; };
      sheet.protections.push(p);
      return p;
    },
    getProtections() { return sheet.protections.slice(); }
  };
  return counted(sheet, ['getName', 'getRange', 'getMaxRows', 'getMaxColumns']);
}

function makeSpreadsheet() {
  const sheets = [];
  let active = null;
  return {
    sheets,
    getSpreadsheetTimeZone: () => 'America/Los_Angeles',
    getSheets: () => sheets.slice(),
    getSheetByName: n => sheets.filter(s => s.name === n)[0] || null,
    insertSheet(n) { const s = makeSheet(n); sheets.push(s); return s; },
    setActiveSheet(s) { active = s; return s; },
    deleteSheet(s) { const i = sheets.indexOf(s); if (i >= 0) sheets.splice(i, 1); },
    getActiveSheet: () => active,
    toasts: [],
    toast(msg, title) { this.toasts.push({ msg: String(msg), title: title }); },
    moveActiveSheet(pos) {
      if (!active) return;
      const i = sheets.indexOf(active);
      if (i < 0) return;
      sheets.splice(i, 1);
      sheets.splice(Math.max(0, Math.min(sheets.length, pos - 1)), 0, active);
    },
    /** 테스트에서 보이는 탭 순서를 확인할 때 씁니다. */
    visibleNames: () => sheets.filter(s => !s.hidden).map(s => s.name)
  };
}

function makeContext() {
  const ss = makeSpreadsheet();
  const shown = [];
  const alerts = [];
  const menus = [];
  /* 메뉴에서 ui.prompt 가 뜰 때 돌려줄 답. 테스트에서 바꿔 끼웁니다. */
  const promptAnswer = { button: 'OK', text: '' };
  /* 예/아니요 를 묻는 ui.alert 에 돌려줄 답, 그리고 물어본 글 */
  const confirmAnswer = { button: 'YES' };
  const confirms = [];
  /* 문서 잠금. busy 를 true 로 두면 다른 사람이 쥐고 있는 것처럼 굽니다. */
  const lockState = { busy: false, held: false, taken: 0 };
  const globalsRef = {};
  const ctx = {
    ss,
    shownDialogs: shown,
    alerts,
    menus,
    promptAnswer,
    confirmAnswer,
    confirms,
    lockState,
    globals: globalsRef
  };
  Object.assign(globalsRef, {
      console,
      SpreadsheetApp: {
        getActiveSpreadsheet: () => ss,
        /* 쌓인 쓰기를 화면에 내보냅니다. 테스트는 onFlush 로 그 순간 화면을 들여다봅니다. */
        flush() {
          apiStats.calls++;
          if (apiStats.pendingWrites) apiStats.roundTrips++;
          apiStats.pendingWrites = false;
          if (globalsRef.SpreadsheetApp.onFlush) globalsRef.SpreadsheetApp.onFlush();
        },
        newDataValidation: () => {
          let values = null;
          const builder = {
            requireValueInList(list) { values = list.slice(); return builder; },
            setAllowInvalid() { return builder; },
            build: () => ({ values })
          };
          return builder;
        },
        BorderStyle: { SOLID: 'SOLID' },
        ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
        newConditionalFormatRule: () => {
          const rule = { formula: null, background: null, fontColor: null, ranges: [] };
          const builder = {
            whenFormulaSatisfied(f) { rule.formula = f; return builder; },
            setBackground(c) { rule.background = c; return builder; },
            setFontColor(c) { rule.fontColor = c; return builder; },
            setRanges(rs) { rule.ranges = rs.map(r => r.getA1Notation()); return builder; },
            build: () => rule
          };
          return builder;
        },
        getUi: () => ({
          showModalDialog(html, title) { shown.push({ html: html.html, title: title }); },
          alert(a, b, buttons) {
            if (buttons === 'YES_NO') { confirms.push(String(b)); return confirmAnswer.button; }
            alerts.push(String(b === undefined ? a : b));
            return 'OK';
          },
          prompt(title, text) {
            shown.push({ prompt: true, title: title, text: String(text) });
            return {
              getSelectedButton: () => promptAnswer.button,
              getResponseText: () => promptAnswer.text
            };
          },
          ButtonSet: { OK_CANCEL: 'OK_CANCEL', OK: 'OK', YES_NO: 'YES_NO' },
          Button: { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO' },
          createMenu(name) {
            const menu = { name: name, items: [] };
            menus.push(menu);
            const builder = {
              addItem(label, fn) { menu.items.push({ label, fn }); return builder; },
              addSeparator() { menu.items.push({ separator: true }); return builder; },
              addToUi() { return builder; }
            };
            return builder;
          }
        })
      },
      LockService: {
        getDocumentLock: () => ({
          tryLock() {
            if (lockState.busy || lockState.held) return false;
            lockState.held = true; lockState.taken++;
            return true;
          },
          releaseLock() { lockState.held = false; }
        })
      },
      ScriptApp: {
        _triggers: [],
        getUserTriggers() { return globalsRef.ScriptApp._triggers; },
        deleteTrigger(t) {
          const list = globalsRef.ScriptApp._triggers;
          const i = list.indexOf(t);
          if (i >= 0) list.splice(i, 1);
        },
        getProjectTriggers() { return globalsRef.ScriptApp._triggers.slice(); },
        newTrigger(fn) {
          const t = { fn, kind: null, every: null, getHandlerFunction: () => fn };
          const builder = {
            forSpreadsheet() { t.kind = 'edit'; return builder; },
            onEdit() { return builder; },
            timeBased() { t.kind = 'time'; return builder; },
            everyMinutes(n) { t.every = n; return builder; },
            create() { globalsRef.ScriptApp._triggers.push(t); return t; }
          };
          return builder;
        }
      },
      /* 문서 속성. 테스트에서 들여다볼 수 있게 맵을 그대로 둡니다. */
      PropertiesService: (() => {
        const store = new Map();
        const docProps = {
          _map: store,
          getProperties() { const o = {}; for (const [k, v] of store) o[k] = v; return o; },
          getProperty(k) { return store.has(k) ? store.get(k) : null; },
          setProperty(k, v) { store.set(k, String(v)); return docProps; },
          deleteProperty(k) { store.delete(k); return docProps; }
        };
        return { getDocumentProperties: () => docProps };
      })(),
      HtmlService: {
        createHtmlOutput(html) {
          const o = { html, width: 0, height: 0, setWidth(w) { o.width = w; return o; }, setHeight(h) { o.height = h; return o; } };
          return o;
        }
      },
      Utilities: {
        /* 기다린 시간만 적어 둡니다. 테스트는 이 값으로 시계를 앞으로 돌립니다. */
        slept: [],
        sleep(ms) { globalsRef.Utilities.slept.push(ms); if (globalsRef.Utilities.onSleep) globalsRef.Utilities.onSleep(ms); },
        formatDate(d, tz, fmt) {
          const p = n => String(n).padStart(2, '0');
          const iso = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
          return fmt === 'yyyy-MM-dd' ? iso : `${iso} 00:00`;
        }
      }
  });
  return ctx;
}

module.exports = { makeContext, apiStats };
