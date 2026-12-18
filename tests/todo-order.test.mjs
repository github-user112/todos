import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sortByCompletion,
  sortDayItems,
  reorderTodoIds,
  reorderTodoIdsByIndex,
  computeReorderUpdates,
} from '../src/utils/todoOrder.js';

const item = (id, isCompleted = false) => ({ id, isCompleted });

test('sortByCompletion: 未完成在前、已完成在后，组内保持原顺序', () => {
  const input = [item(1), item(2, true), item(3), item(4, true)];
  assert.deepEqual(
    sortByCompletion(input).map((i) => i.id),
    [1, 3, 2, 4],
  );
  // 不修改入参
  assert.deepEqual(input.map((i) => i.id), [1, 2, 3, 4]);
});

test('sortDayItems: 同一天内以 sort_order 为准，再按完成状态分组', () => {
  // 模拟真实场景：数组按锚点日期排（债 07-21 在 周 12-25 前），
  // 但用户手动把周拖到了前面（sort_order 更小）
  const items = [
    { id: 62, sort_order: 0, isCompleted: false, date: '2026-07-21' },
    { id: 39, sort_order: -10, isCompleted: false, date: '2026-12-25' },
    { id: 1, sort_order: 5, isCompleted: true },
  ];
  assert.deepEqual(
    sortDayItems(items).map((i) => i.id),
    [39, 62, 1],
  );
  // sort_order 相同则保持传入顺序（锚点日期顺序），且不修改入参
  const tied = [
    { id: 1, sort_order: 0 },
    { id: 2, sort_order: 0 },
  ];
  assert.deepEqual(
    sortDayItems(tied).map((i) => i.id),
    [1, 2],
  );
  assert.deepEqual(
    tied.map((i) => i.id),
    [1, 2],
  );
});

test('reorderTodoIds: 同段内向上/向下移动', () => {
  const items = [item(1), item(2), item(3)];
  assert.deepEqual(reorderTodoIds(items, 3, 1), {
    orderedIds: [3, 1, 2],
    movedId: 3,
  });
  assert.deepEqual(reorderTodoIds(items, 1, 3), {
    orderedIds: [2, 3, 1],
    movedId: 1,
  });
});

test('reorderTodoIds: 拖到已完成段会夹到未完成段末尾', () => {
  const items = [item(1), item(2), item(3, true)];
  assert.deepEqual(reorderTodoIds(items, 1, 3), {
    orderedIds: [2, 1, 3],
    movedId: 1,
  });
});

test('reorderTodoIds: 拖到未完成段会夹到已完成段开头', () => {
  const items = [item(1), item(2, true), item(3, true)];
  assert.deepEqual(reorderTodoIds(items, 3, 1), {
    orderedIds: [1, 3, 2],
    movedId: 3,
  });
});

test('reorderTodoIds: 无变化/无效目标返回 null', () => {
  const items = [item(1), item(2)];
  assert.equal(reorderTodoIds(items, 1, 1), null);
  assert.equal(reorderTodoIds(items, 1, 99), null);
});

test('reorderTodoIdsByIndex: 按指针插入位置重排', () => {
  const items = [item(1), item(2), item(3), item(4)];
  // 4 拖到最上面
  assert.deepEqual(reorderTodoIdsByIndex(items, 4, 0), {
    orderedIds: [4, 1, 2, 3],
    movedId: 4,
  });
  // 1 拖到 3 与 4 之间的空隙
  assert.deepEqual(reorderTodoIdsByIndex(items, 1, 3), {
    orderedIds: [2, 3, 1, 4],
    movedId: 1,
  });
  // 2 拖到列表末尾
  assert.deepEqual(reorderTodoIdsByIndex(items, 2, 4), {
    orderedIds: [1, 3, 4, 2],
    movedId: 2,
  });
});

test('reorderTodoIdsByIndex: 原位/相邻空隙返回 null', () => {
  const items = [item(1), item(2), item(3)];
  assert.equal(reorderTodoIdsByIndex(items, 2, 1), null);
  assert.equal(reorderTodoIdsByIndex(items, 2, 2), null);
  assert.equal(reorderTodoIdsByIndex(items, 99, 0), null);
});

test('reorderTodoIdsByIndex: 插入已完成段会夹到未完成段末尾', () => {
  const items = [item(1), item(2), item(3, true), item(4, true)];
  // 2 拖到 3 与 4 之间：目标在已完成段，未完成项夹到段末尾 → 原位
  assert.equal(reorderTodoIdsByIndex(items, 2, 3), null);
  // 1 拖到 4 之后：同样夹到未完成段末尾
  assert.deepEqual(reorderTodoIdsByIndex(items, 1, 4), {
    orderedIds: [2, 1, 3, 4],
    movedId: 1,
  });
});

test('computeReorderUpdates: 邻居之间有空隙时只更新被拖动项', () => {
  const orders = { 1: 0, 2: 20, 3: 30 };
  const updates = computeReorderUpdates({
    orderedIds: [1, 2, 3],
    movedId: 2,
    getOrder: (id) => orders[id],
  });
  // 2 原本 20，夹在 0 和 30 之间 → 15
  assert.deepEqual(updates, [{ id: 2, order: 15 }]);
});

test('computeReorderUpdates: 没有空隙时整段重排为 0,10,20…', () => {
  const orders = { 1: 0, 2: 0, 3: 0 };
  const updates = computeReorderUpdates({
    orderedIds: [1, 2, 3],
    movedId: 2,
    getOrder: (id) => orders[id],
  });
  assert.deepEqual(updates, [
    { id: 2, order: 10 },
    { id: 3, order: 20 },
  ]);
});

test('computeReorderUpdates: 移到顶部/底部', () => {
  const orders = { 1: 10, 2: 20, 3: 30 };
  assert.deepEqual(
    computeReorderUpdates({
      orderedIds: [3, 1, 2],
      movedId: 3,
      getOrder: (id) => orders[id],
    }),
    [{ id: 3, order: 0 }],
  );
  // 3 原本是 5，拖到 2 之后 → 20 + 10
  const bottomOrders = { 1: 10, 2: 20, 3: 5 };
  assert.deepEqual(
    computeReorderUpdates({
      orderedIds: [1, 2, 3],
      movedId: 3,
      getOrder: (id) => bottomOrders[id],
    }),
    [{ id: 3, order: 30 }],
  );
});
