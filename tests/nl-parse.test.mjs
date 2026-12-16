/**
 * 自然语言待办解析测试
 * ------------------------------------------------------------
 *   1. 中文数字（十 / 十五 / 二十三 / 两 / 阿拉伯数字）；
 *   2. 时间：时段前缀换算、冒号格式、裸点数只认 8-23 点；
 *   3. 日期：相对日期、星期、绝对月日（跨年、2/29 顺延）、N 天后、月底；
 *   4. 重复：每天 / 每 N 天 / 每周五 / 每月 N 号 / 每年；
 *   5. 节假日开关与提醒偏移；
 *   6. 整句：正文剥离、字段组合、歧义输入降置信度。
 *
 * 固定 TODAY = 2026-12-15（周二），today 由参数注入，不依赖系统时钟。
 *
 * 运行：npm test
 */
import './helpers/env.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cnToNum, parseTodoInput } from '../src/utils/nlParse.js';

const TODAY = '2026-12-15'; // 周二
const p = (input) => parseTodoInput(input, { today: TODAY });

describe('cnToNum · 中文数字', () => {
  it('个位与「两」', () => {
    assert.equal(cnToNum('三'), 3);
    assert.equal(cnToNum('两'), 2);
    assert.equal(cnToNum('九'), 9);
  });

  it('十位组合', () => {
    assert.equal(cnToNum('十'), 10);
    assert.equal(cnToNum('十五'), 15);
    assert.equal(cnToNum('二十'), 20);
    assert.equal(cnToNum('二十三'), 23);
    assert.equal(cnToNum('三十'), 30);
  });

  it('阿拉伯数字原样返回', () => {
    assert.equal(cnToNum('3'), 3);
    assert.equal(cnToNum('30'), 30);
    assert.equal(cnToNum(7), 7);
  });

  it('无法识别返回 NaN（而不是 0）', () => {
    assert.ok(Number.isNaN(cnToNum('')));
    assert.ok(Number.isNaN(cnToNum('下午')));
    assert.ok(Number.isNaN(cnToNum(null)));
  });
});

describe('时间解析', () => {
  it('时段前缀换算成 24 小时制', () => {
    assert.equal(p('下午三点 开会').time, '15:00');
    assert.equal(p('晚上八点 看电影').time, '20:00');
    assert.equal(p('晚上八点半 看电影').time, '20:30');
    assert.equal(p('上午9点15分 站会').time, '09:15');
    assert.equal(p('中午1点 吃饭').time, '13:00');
    assert.equal(p('中午12点 吃饭').time, '12:00');
    assert.equal(p('凌晨1点 值班').time, '01:00');
    assert.equal(p('下午3点一刻 喝茶').time, '15:15');
  });

  it('冒号格式最明确', () => {
    assert.equal(p('15:30 交材料').time, '15:30');
    assert.equal(p('9:05 打卡').time, '09:05');
  });

  it('裸点数只接受 8-23 点', () => {
    assert.equal(p('15点 开会').time, '15:00');
    assert.equal(p('8点半 出门').time, '08:30');
    // 1-7 点歧义（凌晨还是下午？）→ 不猜，留给用户
    assert.equal(p('3点 开会').time, null);
    assert.ok(p('3点 开会').unrecognized.includes('3点'));
  });

  it('时间从正文中剥离', () => {
    assert.equal(p('下午三点 开会').text, '开会');
  });
});

describe('日期解析', () => {
  it('相对日期', () => {
    assert.equal(p('今天 交水费').date, '2026-12-15');
    assert.equal(p('明天 交水费').date, '2026-12-16');
    assert.equal(p('后天 交水费').date, '2026-12-17');
    assert.equal(p('大后天 交水费').date, '2026-12-18');
  });

  it('星期：本周已过就顺延到下周', () => {
    assert.equal(p('周五 聚餐').date, '2026-12-18'); // 本周五
    assert.equal(p('周二 例会').date, '2026-12-15'); // 今天
    assert.equal(p('周一 例会').date, '2026-12-21'); // 本周一已过 → 下周一
    assert.equal(p('下周三 体检').date, '2026-12-23');
    assert.equal(p('下下周一 出差').date, '2026-12-28');
  });

  it('绝对月日：今年已过就明年', () => {
    assert.equal(p('12月20日 交报告').date, '2026-12-20');
    assert.equal(p('12月10日 交报告').date, '2027-12-10');
    assert.equal(p('2027-01-05 交报告').date, '2027-01-05');
    assert.equal(p('2027年3月5日 交报告').date, '2027-03-05');
  });

  it('2/29 顺延到下一个闰年', () => {
    assert.equal(p('2月29日 检查').date, '2028-02-29');
  });

  it('N 天 / 周 / 月后', () => {
    assert.equal(p('3天后 复查').date, '2026-12-18');
    assert.equal(p('2周后 复查').date, '2026-12-29');
    assert.equal(p('3个月后 复查').date, '2027-03-15');
  });

  it('下个月与月底', () => {
    assert.equal(p('下个月5号 交房租').date, '2027-01-05');
    assert.equal(p('月底 对账').date, '2026-12-31');
  });

  it('非法日期不硬填', () => {
    assert.equal(p('2026-02-30 交报告').date, null);
  });
});

describe('重复规则', () => {
  it('基础周期与间隔', () => {
    assert.equal(p('每天 喝水').repeatType, 'daily');
    assert.equal(p('每3天 浇水').repeatInterval, 3);
    assert.equal(p('每周 复盘').repeatType, 'weekly');
    assert.equal(p('每两周 复盘').repeatInterval, 2);
    assert.equal(p('每月 交房租').repeatType, 'monthly');
    assert.equal(p('每2个月 交房租').repeatInterval, 2);
    assert.equal(p('每年 体检').repeatType, 'yearly');
  });

  it('每周五：星期几同时作为锚点', () => {
    const r = p('每周五 开周会');
    assert.equal(r.repeatType, 'weekly');
    assert.equal(r.date, '2026-12-18');
    assert.equal(r.text, '开周会');
  });

  it('每月5号：日号同时作为锚点（已过则下月）', () => {
    const r = p('每月5号 交房租');
    assert.equal(r.repeatType, 'monthly');
    assert.equal(r.date, '2027-01-05');
    assert.equal(r.text, '交房租');
  });

  it('每周一三五：数据模型表达不了多选，只取第一个并提示', () => {
    const r = p('每周一三五 跑步');
    assert.equal(r.repeatType, 'weekly');
    assert.equal(r.date, '2026-12-21'); // 下周一
    assert.ok(r.unrecognized.includes('一三五'));
    assert.ok(r.confidence < 1);
  });
});

describe('节假日开关与提醒', () => {
  it('跳过 / 不跳过节假日', () => {
    assert.equal(p('跳过节假日 交水费').skipHolidays, true);
    assert.equal(p('避开节假日 交水费').skipHolidays, true);
    assert.equal(p('不跳过节假日 交水费').skipHolidays, false);
  });

  it('提醒偏移换算成分钟', () => {
    assert.equal(p('提前10分钟 开会').reminder, 10);
    assert.equal(p('提前半小时 开会').reminder, 30);
    assert.equal(p('提前一小时 开会').reminder, 60);
    assert.equal(p('提前一天 开会').reminder, 1440);
    assert.equal(p('10分钟前提醒 开会').reminder, 10);
  });

  it('提醒词不留在正文里', () => {
    assert.equal(p('提前10分钟提醒我 开会').text, '开会');
  });
});

describe('整句组合', () => {
  it('示例句：「明天下午三点 交水费 每月」', () => {
    const r = p('明天下午三点 交水费 每月');
    assert.equal(r.text, '交水费');
    assert.equal(r.date, '2026-12-16');
    assert.equal(r.time, '15:00');
    assert.equal(r.repeatType, 'monthly');
    assert.equal(r.repeatInterval, 1);
    assert.equal(r.confidence, 1);
    assert.deepEqual(
      r.matched.map((m) => m.type),
      ['repeat', 'time', 'date'],
    );
  });

  it('什么都没识别到：正文原样保留', () => {
    const r = p('买牛奶');
    assert.equal(r.text, '买牛奶');
    assert.equal(r.date, null);
    assert.equal(r.time, null);
    assert.equal(r.repeatType, null);
    assert.deepEqual(r.matched, []);
    assert.equal(r.confidence, 1);
  });

  it('多余空白会被折叠', () => {
    assert.equal(p('  明天   跑步  ').text, '跑步');
  });

  it('空输入不炸', () => {
    const r = p('');
    assert.equal(r.text, '');
    assert.equal(r.date, null);
    assert.equal(r.confidence, 1);
  });
});
