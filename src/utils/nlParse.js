/**
 * 自然语言待办解析（纯前端、零依赖）
 * ------------------------------------------------------------
 * 一句话 → 日期 / 时间 / 重复规则 / 节假日 / 提醒，其余当正文：
 *   parseTodoInput('明天下午三点 交水费 每月')
 *   → { text: '交水费', date: '2026-12-16', time: '15:00',
 *       repeatType: 'monthly', repeatInterval: 1, ... }
 *
 * 约定：
 *   1. 纯函数：today 从参数传入，不读系统时钟（可单测、可回放）；
 *   2. 先剥离再解释：每个抽取器只消费自己认识的片段，其余原样保留；
 *   3. 宁可不猜：歧义输入（如孤零零的「三点」）不填字段，
 *      记入 unrecognized 并降低 confidence，让 UI 提示用户确认；
 *   4. 日期推导复用 repeatAnchor（月末收敛、重复待办不早于今天）。
 */
import {
  addDaysStr,
  isValidDateStr,
  parseLocalDate,
  setMonthDayStr,
  setWeekdayStr,
  todayStr,
  toDateStr,
} from './repeatAnchor.js';
import { daysInMonth } from './quickJump.js';

// ---- 中文数字 ----

const CN_DIGIT = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/**
 * 中文/阿拉伯数字 → number：三 → 3、十五 → 15、二十三 → 23、两 → 2、'30' → 30。
 * 无法识别返回 NaN（调用方据此放弃解析，而不是填个 0）。
 */
export function cnToNum(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : NaN;
  const s = String(input ?? '').trim();
  if (!s) return NaN;
  if (/^\d+$/.test(s)) return Number(s);

  let section = 0;
  let num = 0;
  for (const ch of s) {
    if (ch in CN_DIGIT) {
      num = CN_DIGIT[ch];
    } else if (ch === '十') {
      section += (num || 1) * 10;
      num = 0;
    } else {
      return NaN;
    }
  }
  return section + num;
}

const WEEKDAY_CHARS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0, 七: 0 };
const CN_NUM = '[0-9一二两三四五六七八九十]+';
const PERIOD = '凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|夜间';

const pad2 = (n) => String(n).padStart(2, '0');

// ---- 日期推导（复用 repeatAnchor 的锚点规则） ----

/** 同一周内换星期；minDate 让结果落在今天或之后（默认今天） */
function resolveWeekday(today, weekday, weekOffset = 0, { allowPast = false } = {}) {
  const base = weekOffset ? addDaysStr(today, weekOffset * 7) : today;
  return (
    setWeekdayStr(base, weekday, allowPast ? {} : { minDate: today }) ?? today
  );
}

/** 相对某个月偏移的某一天；日号超出该月天数时收敛到月末 */
function monthDayAfter(today, monthOffset, day) {
  const d = parseLocalDate(today);
  if (!d) return null;
  const m = d.getMonth() + monthOffset;
  const y = d.getFullYear() + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  const dd = Math.min(day ?? d.getDate(), daysInMonth(y, mm));
  return toDateStr(new Date(y, mm, dd));
}

/**
 * 「X 月 Y 日」→ 今年（已过则明年）的最近合法日期；
 * 2/29 这类当年不存在的日子顺延到下一个有它的年份。
 */
function nextMonthDay(today, month, day) {
  const year = parseLocalDate(today)?.getFullYear();
  if (!year || month < 1 || month > 12) return null;
  for (let i = 0; i < 9; i += 1) {
    const iso = `${year + i}-${pad2(month)}-${pad2(day)}`;
    if (isValidDateStr(iso) && iso >= today) return iso;
  }
  return null;
}

// ---- 抽取器状态 ----

function createState(input, today) {
  return {
    rest: String(input ?? '')
      .normalize('NFKC'), // 全角数字/冒号 → 半角
    today,
    date: null,
    time: null,
    repeatType: null,
    repeatInterval: null,
    skipHolidays: null,
    reminder: null,
    ambiguous: false,
    matched: [],
    unrecognized: [],
  };
}

/** 消费一个正则命中：从 rest 里抠掉，并记入 matched */
function consumeToken(state, match, type, extra = {}) {
  const { index, 0: raw } = match;
  state.rest = `${state.rest.slice(0, index)} ${state.rest.slice(index + raw.length)}`;
  state.matched.push({ type, raw: raw.trim(), ...extra });
}

/** 消费 rest 开头的定长片段（用于「每周五」后面那个「五」） */
function consumePrefix(state, length) {
  state.rest = ` ${state.rest.slice(length)}`;
}

// ---- 各抽取器 ----

/** 重复：每天 / 每 3 天 / 每周五 / 每月 5 号 / 每年 */
function extractRepeat(state) {
  const m = new RegExp(
    `每(?:隔)?\\s*(${CN_NUM})?\\s*个?\\s*(天|日|周|星期|礼拜|月|年)`,
  ).exec(state.rest);
  if (!m) return;

  const interval = m[1] ? cnToNum(m[1]) : 1;
  const type = {
    天: 'daily',
    日: 'daily',
    周: 'weekly',
    星期: 'weekly',
    礼拜: 'weekly',
    月: 'monthly',
    年: 'yearly',
  }[m[2]];
  if (!type || !Number.isInteger(interval) || interval < 1) return;

  consumeToken(state, m, 'repeat', { value: type });
  state.repeatType = type;
  state.repeatInterval = interval;

  // 「每周五」：后面的星期几决定锚点
  if (type === 'weekly') {
    const run = /^\s*([一二三四五六日天七]+)/.exec(state.rest);
    if (run) {
      const chars = run[1];
      const weekday = WEEKDAY_CHARS[chars[0]];
      state.date = resolveWeekday(state.today, weekday);
      if (chars.length > 1) {
        // 「每周一三五」= 一天多条，当前数据模型表达不了 → 只取第一个并提示
        state.unrecognized.push(chars);
        state.ambiguous = true;
      }
      consumePrefix(state, run[0].length);
    }
  }

  // 「每月5号」「每月十五号」：日号决定锚点（月末自动收敛）
  if (type === 'monthly') {
    const dm = new RegExp(`^\\s*(\\d{1,2}|[一二两三四五六七八九十]+)\\s*[号日]`).exec(
      state.rest,
    );
    if (dm) {
      const day = cnToNum(dm[1]);
      if (day >= 1 && day <= 31) {
        state.date = setMonthDayStr(state.today, day, { minDate: state.today });
        consumePrefix(state, dm[0].length);
      }
    } else {
      // 「每月初/底」：月初=1 号，月底=31 号（不存在的月份由日历自动收敛到月末）
      const vague = /^\s*(初|底|末|最后一天)/.exec(state.rest);
      if (vague) {
        const day = vague[1] === '初' ? 1 : 31;
        state.date = setMonthDayStr(state.today, day, { minDate: state.today });
        consumePrefix(state, vague[0].length);
      }
    }
  }
}

/** 节假日开关：跳过节假日 / 不跳过节假日 */
function extractFlags(state) {
  let m = /不(?:再)?\s*(?:跳过|避开|绕开)\s*节假日/.exec(state.rest);
  if (m) {
    state.skipHolidays = false;
    consumeToken(state, m, 'flag', { value: false });
    return;
  }
  m = /(?:跳过|避开|绕开)\s*节假日|节假日\s*(?:顺延|跳过|避开)/.exec(state.rest);
  if (m) {
    state.skipHolidays = true;
    consumeToken(state, m, 'flag', { value: true });
  }
}

/** 提醒偏移：提前 10 分钟 / 提前半小时 / 1 天前 */
function extractReminder(state) {
  const m =
    new RegExp(`提前\\s*(${CN_NUM}|半)\\s*(分钟|小时|天|周)`).exec(state.rest) ||
    new RegExp(`(${CN_NUM}|半)\\s*(分钟|小时|天|周)\\s*(?:前|之前)`).exec(
      state.rest,
    );
  if (!m) return;

  const amount = m[1] === '半' ? 0.5 : cnToNum(m[1]);
  const unit = { 分钟: 1, 小时: 60, 天: 1440, 周: 10080 }[m[2]] ?? 1;
  const minutes = Math.round(amount * unit);
  if (!Number.isFinite(minutes) || minutes <= 0) return;

  consumeToken(state, m, 'reminder', { value: minutes });
  state.reminder = minutes;

  // 顺带吃掉紧跟的「提醒/提醒我」
  const tail = /^\s*提醒我?/.exec(state.rest);
  if (tail) consumePrefix(state, tail[0].length);
}

/** 12 小时制时段 → 24 小时制 */
function applyPeriod(hour, period) {
  if (!period) return hour;
  if (['下午', '傍晚', '晚上', '夜里', '夜间'].includes(period)) {
    return hour < 12 ? hour + 12 : hour;
  }
  if (period === '中午') return hour >= 1 && hour <= 5 ? hour + 12 : hour;
  if (period === '凌晨') return hour === 12 ? 0 : hour;
  return hour; // 上午/早上/早晨
}

function parseMinute(word, numStr) {
  if (word === '半') return 30;
  if (word === '一刻') return 15;
  if (word === '三刻') return 45;
  if (word === '整') return 0;
  if (numStr) return cnToNum(numStr);
  return 0;
}

function setTime(state, match, hour, minute) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return false;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return false;
  state.time = `${pad2(hour)}:${pad2(minute)}`;
  consumeToken(state, match, 'time', { value: state.time });
  return true;
}

/** 时间：15:30 / 下午三点半 / 晚上 8 点 / 15 点 */
function extractTime(state) {
  // 1) 冒号格式最明确
  let m = /(\d{1,2}):(\d{2})/.exec(state.rest);
  if (m && setTime(state, m, Number(m[1]), Number(m[2]))) return;

  // 2) 带时段前缀：下午三点、晚上八点半、上午 9 点 15 分
  m = new RegExp(
    `(${PERIOD})\\s*(${CN_NUM})\\s*[点时](?:(半|一刻|三刻|整)|\\s*(${CN_NUM})\\s*分?)?`,
  ).exec(state.rest);
  if (m) {
    const hour = applyPeriod(cnToNum(m[2]), m[1]);
    if (setTime(state, m, hour, parseMinute(m[3], m[4]))) return;
  }

  // 3) 裸点数：只接受 8-23 点；1-7 点歧义（凌晨还是下午？）宁可留给用户
  m = new RegExp(
    `(${CN_NUM})\\s*[点时](?:(半|一刻|三刻|整)|\\s*(${CN_NUM})\\s*分?)?`,
  ).exec(state.rest);
  if (m) {
    const hour = cnToNum(m[1]);
    if (hour >= 8 && hour <= 23) setTime(state, m, hour, parseMinute(m[2], m[3]));
  }
}

/** 日期：各种绝对/相对日期写法，命中即止 */
function extractDate(state) {
  const { today } = state;
  let m;

  // 2026-12-20 / 2026/12/20
  m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(state.rest);
  if (m) {
    const iso = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
    if (isValidDateStr(iso)) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  // 2026年12月20日
  m = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(state.rest);
  if (m) {
    const iso = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
    if (isValidDateStr(iso)) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  // 12月20日：今年已过 → 明年；2/29 这类不存在的日子顺延到下一个有它的年份
  m = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(state.rest);
  if (m) {
    const iso = nextMonthDay(today, Number(m[1]), Number(m[2]));
    if (iso) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  // 下下周三 / 下周三 / 这周三 / 周三
  m = /(下下|下|这|本)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天七])/.exec(
    state.rest,
  );
  if (m) {
    const weekday = WEEKDAY_CHARS[m[2]];
    const weekOffset = m[1] === '下下' ? 2 : m[1] === '下' ? 1 : 0;
    const allowPast = m[1] === '这' || m[1] === '本';
    const iso = resolveWeekday(today, weekday, weekOffset, { allowPast });
    state.date = iso;
    consumeToken(state, m, 'date', { value: iso });
    return;
  }

  // 今天 / 明天 / 后天 / 大后天
  m = /(大后天|后天|明天|明日|今天|今日)/.exec(state.rest);
  if (m) {
    const offset = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3 }[m[1]];
    const iso = addDaysStr(today, offset) ?? today;
    state.date = iso;
    consumeToken(state, m, 'date', { value: iso });
    return;
  }

  // N 天后 / N 周后 / N 个月后
  m = new RegExp(`(${CN_NUM})\\s*天(?:后|以后|之后)`).exec(state.rest);
  if (m) {
    const iso = addDaysStr(today, cnToNum(m[1]));
    if (iso) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  m = new RegExp(`(${CN_NUM})\\s*(?:周|星期|礼拜)(?:后|以后|之后)`).exec(
    state.rest,
  );
  if (m) {
    const iso = addDaysStr(today, cnToNum(m[1]) * 7);
    if (iso) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  m = new RegExp(`(${CN_NUM})\\s*个?月(?:后|以后|之后)`).exec(state.rest);
  if (m) {
    const iso = monthDayAfter(today, cnToNum(m[1]), parseLocalDate(today)?.getDate());
    if (iso) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  // 下个月5号 / 下个月底 / 下个月
  m = /下个?月(?:\s*(\d{1,2}|[一二两三四五六七八九十]+)\s*[号日]|([底末]))?/.exec(
    state.rest,
  );
  if (m) {
    const day = m[2]
      ? 31 // 月底：由 monthDayAfter 收敛到该月最后一天
      : m[1]
        ? cnToNum(m[1])
        : parseLocalDate(today)?.getDate();
    const iso = monthDayAfter(today, 1, day);
    if (iso) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
      return;
    }
  }

  // 月底 / 月初
  m = /(月底|月末|月初|月头)/.exec(state.rest);
  if (m) {
    const isEnd = m[1] === '月底' || m[1] === '月末';
    let iso = monthDayAfter(today, 0, isEnd ? 31 : 1);
    if (!isEnd && iso < today) iso = monthDayAfter(today, 1, 1);
    if (iso) {
      state.date = iso;
      consumeToken(state, m, 'date', { value: iso });
    }
  }
}

// ---- 收尾 ----

function cleanText(rest) {
  return rest
    .replace(/\s+/g, ' ')
    .replace(/^[\s，,、。.;；:：]+|[\s，,、。.;；:：]+$/g, '')
    .trim();
}

/** 抽完后仍像「日期/时间/模糊修饰」的残渣，提示用户手动确认 */
const SUSPICIOUS_RE =
  /(\d+|[一二两三四五六七八九十]+)\s*[点时号月年天周]|之前|以后|左右|大概|尽快|前后|工作日/g;

function collectUnrecognized(rest) {
  const found = [];
  let m;
  SUSPICIOUS_RE.lastIndex = 0;
  while ((m = SUSPICIOUS_RE.exec(rest))) found.push(m[0].trim());
  return found;
}

/**
 * 解析一句话。
 * @param {string} input 用户输入
 * @param {{today?: string}} [options] today 为 YYYY-MM-DD，默认今天（便于测试注入）
 * @returns {{
 *   text: string, date: string|null, time: string|null,
 *   repeatType: string|null, repeatInterval: number|null,
 *   skipHolidays: boolean|null, reminder: number|null,
 *   matched: Array<{type:string, raw:string, value?:any}>,
 *   unrecognized: string[], confidence: number
 * }}
 */
export function parseTodoInput(input, options = {}) {
  const today = options.today || todayStr();
  const state = createState(input, today);

  // 顺序有讲究：重复先剥离（「每月5号」不能被日期抽走「5号」），
  // 日期最后填（显式日期优先于重复规则推导出的锚点）。
  extractRepeat(state);
  extractFlags(state);
  extractReminder(state);
  extractTime(state);
  extractDate(state);

  const unrecognized = [
    ...new Set([...state.unrecognized, ...collectUnrecognized(state.rest)]),
  ];

  let confidence = 1 - 0.2 * unrecognized.length - (state.ambiguous ? 0.3 : 0);
  confidence = Math.round(Math.max(0, Math.min(1, confidence)) * 100) / 100;

  return {
    text: cleanText(state.rest),
    date: state.date,
    time: state.time,
    repeatType: state.repeatType,
    repeatInterval: state.repeatInterval,
    skipHolidays: state.skipHolidays,
    reminder: state.reminder,
    matched: state.matched,
    unrecognized,
    confidence,
  };
}
