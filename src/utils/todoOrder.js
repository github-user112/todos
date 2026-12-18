/**
 * 待办实例排序 / 拖动重排的纯函数工具。
 *
 * 数据模型：todos 行上只有一个全局 sort_order（后端按 date, sort_order 排序），
 * 重复待办的每个实例共享同一个 sort_order。这里的所有计算都只依赖传入的
 * 实例数组，方便单测。
 */

/**
 * 未完成在前、已完成在后；同一组内保持传入顺序（稳定排序）。
 * 传入顺序已由后端按 sort_order 排好，所以同组内就是用户的手动顺序。
 */
export function sortByCompletion(items) {
  return [...items].sort(
    (a, b) => (a.isCompleted ? 1 : 0) - (b.isCompleted ? 1 : 0),
  );
}

/**
 * 单日展示顺序：先按手动 sort_order，再按完成状态分组。
 *
 * 待办行是按锚点日期排序返回的，重复待办的实例落在同一天时锚点日期可能
 * 各不相同；若直接沿用数组顺序，拖动写入的 sort_order 不会改变显示，
 * 看起来就是「同一天不能拖动排序」。这里以 sort_order 为准（稳定排序，
 * 相同值保持原顺序），保证拖动结果立即可见。
 */
export function sortDayItems(items) {
  return sortByCompletion(
    [...items].sort(
      (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0),
    ),
  );
}

/**
 * 把 sourceId 拖到 targetId 的位置，返回重排后的 id 顺序。
 *
 * - 只在「未完成 / 已完成」同一段内移动；
 * - 拖到另一段时夹到边界（未完成 → 该段末尾；已完成 → 该段开头）；
 * - 顺序没有变化时返回 null。
 */
export function reorderTodoIds(items, sourceId, targetId) {
  const pending = items.filter((i) => !i.isCompleted).map((i) => i.id);
  const done = items.filter((i) => i.isCompleted).map((i) => i.id);
  const source = items.find((i) => i.id == sourceId);
  const target = items.find((i) => i.id == targetId);
  if (!source || !target || source.id == target.id) return null;

  const sourceDone = !!source.isCompleted;
  const section = sourceDone ? done : pending;
  const from = section.findIndex((id) => id == source.id);
  if (from < 0) return null;

  let to;
  if (!!target.isCompleted === sourceDone) {
    to = section.findIndex((id) => id == target.id);
    if (to < 0) return null;
  } else {
    to = sourceDone ? 0 : section.length;
  }

  const reordered = section.slice();
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);

  const orderedIds = sourceDone
    ? [...pending, ...reordered]
    : [...reordered, ...done];
  const original = [...pending, ...done];
  if (orderedIds.every((id, i) => id === original[i])) return null;

  return { orderedIds, movedId: moved };
}

/**
 * 按「目标插入下标」重排（拖到列表空白处、行与行之间时用）。
 *
 * insertAt 是相对当前展示顺序（未完成在前、已完成在后）的插入位置，
 * 取值 0..items.length，语义与拖放时指针所在的行间空隙一致。
 * 内部复用 reorderTodoIds，所以跨「未完成/已完成」段时同样会夹到段边界。
 */
export function reorderTodoIdsByIndex(items, sourceId, insertAt) {
  const sourceIndex = items.findIndex((i) => i.id == sourceId);
  if (sourceIndex < 0) return null;
  const clamped = Math.max(0, Math.min(insertAt, items.length));
  // 落在自身所在位置（原位或紧邻的下一个空隙）不产生变化
  if (clamped === sourceIndex || clamped === sourceIndex + 1) return null;
  const target = clamped <= sourceIndex ? items[clamped] : items[clamped - 1];
  if (!target) return null;
  return reorderTodoIds(items, sourceId, target.id);
}

/**
 * 拖动后计算需要写库的 sort_order 变更。
 *
 * 优先只给被拖动的项分配一个夹在前后邻居之间的整数；没有空隙时
 * （例如初始全是 0）再整段重排为 0,10,20…，把请求次数压到最少。
 */
export function computeReorderUpdates({ orderedIds, movedId, getOrder }) {
  const ids = orderedIds.filter((id) => id !== undefined && id !== null);
  const idx = ids.findIndex((id) => id == movedId);
  if (idx < 0) return [];

  const orderOf = (id) => Number(getOrder(id) ?? 0);
  const prev = idx > 0 ? ids[idx - 1] : null;
  const next = idx < ids.length - 1 ? ids[idx + 1] : null;
  const prevOrder = prev === null ? null : orderOf(prev);
  const nextOrder = next === null ? null : orderOf(next);

  let targetOrder = null;
  if (prevOrder !== null && nextOrder !== null) {
    if (nextOrder - prevOrder >= 2) {
      targetOrder = Math.floor((prevOrder + nextOrder) / 2);
    }
  } else if (prevOrder !== null) {
    targetOrder = prevOrder + 10;
  } else if (nextOrder !== null) {
    targetOrder = nextOrder - 10;
  } else {
    targetOrder = 0;
  }

  const collides =
    targetOrder !== null &&
    ids.some((id) => id != movedId && orderOf(id) === targetOrder);

  if (targetOrder !== null && !collides && targetOrder !== orderOf(movedId)) {
    return [{ id: movedId, order: targetOrder }];
  }
  if (targetOrder !== null && !collides && targetOrder === orderOf(movedId)) {
    return [];
  }

  return ids
    .map((id, i) => ({ id, order: i * 10 }))
    .filter(({ id, order }) => orderOf(id) !== order);
}
