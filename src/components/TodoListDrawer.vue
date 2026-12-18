<template>
  <!-- 移动端 -->
  <Transition name="drawer-overlay">
    <div
      v-if="show && isMobile"
      class="drawer-overlay"
      @click.self="$emit('close')"
    >
      <Transition name="drawer-slide">
        <div v-if="show" class="mobile-panel">
          <div class="drawer-header">
            <span class="drawer-title">{{ t('📋 待办列表') }}</span>
            <button class="today-jump-btn" @click="jumpToToday">{{ t('今天') }}</button>
            <button class="drawer-close" @click="$emit('close')">✕</button>
          </div>
          <!-- 每日宜忌 - 固定在顶部不随列表滚动 -->
          <div v-if="almanac" class="almanac-card">
            <div class="almanac-title">{{ t('📜 今日黄历') }}</div>
            <div class="almanac-row">
              <span class="almanac-label almanac-yi-label">{{ t('宜') }}</span>
              <span class="almanac-content">{{ almanac.yi.join('、') }}</span>
            </div>
            <div class="almanac-row">
              <span class="almanac-label almanac-ji-label">{{ t('忌') }}</span>
              <span class="almanac-content">{{ almanac.ji.join('、') }}</span>
            </div>
            <div class="almanac-footer">
              <span class="almanac-lucky">🍀 {{ almanac.fortune }}</span>
            </div>
          </div>
          <div class="drawer-body" ref="scrollBody" @scroll="onScroll">
            <!-- <div class="load-zone" v-if="hasMorePast"></div> -->
            <div
              v-for="(group, gi) in groupedTodos"
              :key="'m' + gi"
              class="todo-group"
              @dragover.prevent
              @drop.prevent="onGroupDrop($event, group)"
            >
              <div
                :class="[
                  'section-divider',
                  { 'today-divider': group.isToday || group.isBase },
                ]"
                :ref="
                  (el) => {
                    if (group.isToday) todayEl = el;
                    if (group.isBase) baseEl = el;
                  }
                "
              >
                {{ group.label }}
              </div>
              <div
                v-for="item in group.items"
                :key="item.id + '-' + item.date"
                :class="[
                  'todo-row',
                  {
                    completed: item.isCompleted,
                    dragging: draggingKey === rowKey(item),
                    'drag-over': dragOverKey === rowKey(item),
                    'drop-after':
                      dragOverKey === rowKey(item) && dragOverAfter,
                  },
                ]"
                draggable="true"
                :data-date="group.date"
                :data-key="rowKey(item)"
                @dragstart="onRowDragStart($event, item)"
                @dragover.prevent="onRowDragOver($event, group, item)"
                @dragleave="onRowDragLeave"
                @dragend="onRowDragEnd"
                @drop.stop.prevent="onRowDrop($event, group, item)"
              >
                <div class="todo-row-left">
                  <span class="todo-drag-handle" :title="t('拖动排序')"
                    >⠿</span
                  >
                  <span
                    v-if="!group.isToday && !group.isBase"
                    :class="[
                      'todo-date-tag',
                      item.date < todayKey ? 'past' : 'future',
                    ]"
                    >{{ fmtShort(item.date) }}</span
                  >
                  <span class="todo-row-text">{{ item.text }}</span>
                  <span
                    v-if="item.reminder"
                    class="todo-row-reminder"
                    :title="getReminderTooltip(item)"
                    >🔔</span
                  >
                </div>
                <div class="todo-row-actions">
                  <button
                    class="row-action-btn complete"
                    @click="handleComplete(item, $event)"
                    :title="item.isCompleted ? t('撤销') : t('完成')"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      :stroke="
                        item.isCompleted
                          ? 'var(--success-color)'
                          : 'currentColor'
                      "
                      stroke-width="3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </button>
                  <button
                    class="row-action-btn delete"
                    @click="handleDelete(item)"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <polyline points="3 6 5 6 21 6" />
                      <path
                        d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
            <!-- <div class="load-zone" v-if="hasMoreFuture"></div> -->
            <div v-if="!groupedTodos.length" class="empty-state">
              <div class="empty-icon">🎉</div>
              <div class="empty-text">{{ t('暂无待办事项') }}</div>
            </div>
          </div>
          <div class="drawer-footer">
            <span class="todo-summary">{{ tf('共 {n} 项待办', { n: totalCount }) }}</span>
          </div>
        </div>
      </Transition>
    </div>
  </Transition>

  <!-- PC 端 -->
  <Transition name="pc-slide">
    <div v-if="show && !isMobile" class="pc-panel">
      <div class="drawer-header">
        <span class="drawer-title">{{ t('📋 待办列表') }}</span>
        <button class="today-jump-btn" @click="jumpToToday">{{ t('今天') }}</button>
        <button class="drawer-close" @click="$emit('close')">✕</button>
      </div>
      <!-- 每日宜忌 - 固定在顶部不随列表滚动 -->
      <div v-if="almanac" class="almanac-card">
        <div class="almanac-title">{{ t('📜 今日黄历') }}</div>
        <div class="almanac-row">
          <span class="almanac-label almanac-yi-label">{{ t('宜') }}</span>
          <span class="almanac-content">{{ almanac.yi.join('、') }}</span>
        </div>
        <div class="almanac-row">
          <span class="almanac-label almanac-ji-label">{{ t('忌') }}</span>
          <span class="almanac-content">{{ almanac.ji.join('、') }}</span>
        </div>
        <div class="almanac-footer">
          <span class="almanac-lucky">🍀 {{ almanac.fortune }}</span>
        </div>
      </div>
      <div class="drawer-body" ref="scrollBody2" @scroll="onScroll">
        <!-- <div class="load-zone" v-if="hasMorePast"></div> -->
        <div
          v-for="(group, gi) in groupedTodos"
          :key="'p' + gi"
          class="todo-group"
          @dragover.prevent
          @drop.prevent="onGroupDrop($event, group)"
        >
          <div
            :class="[
              'section-divider',
              { 'today-divider': group.isToday || group.isBase },
            ]"
            :ref="
              (el) => {
                if (group.isToday) todayEl = el;
                if (group.isBase) baseEl = el;
              }
            "
          >
            {{ group.label }}
          </div>
          <div
            v-for="item in group.items"
            :key="item.id + 'p-' + item.date"
            :class="[
              'todo-row',
              {
                completed: item.isCompleted,
                dragging: draggingKey === rowKey(item),
                'drag-over': dragOverKey === rowKey(item),
                'drop-after': dragOverKey === rowKey(item) && dragOverAfter,
              },
            ]"
            draggable="true"
            :data-date="group.date"
            :data-key="rowKey(item)"
            @dragstart="onRowDragStart($event, item)"
            @dragover.prevent="onRowDragOver($event, group, item)"
            @dragleave="onRowDragLeave"
            @dragend="onRowDragEnd"
            @drop.stop.prevent="onRowDrop($event, group, item)"
          >
            <div class="todo-row-left">
              <span class="todo-drag-handle" :title="t('拖动排序')"
                >⠿</span
              >
              <span
                v-if="!group.isToday && !group.isBase"
                :class="[
                  'todo-date-tag',
                  item.date < todayKey ? 'past' : 'future',
                ]"
                >{{ fmtShort(item.date) }}</span
              >
              <span class="todo-row-text">{{ item.text }}</span>
              <span
                v-if="item.reminder"
                class="todo-row-reminder"
                :title="getReminderTooltip(item)"
                >🔔</span
              >
            </div>
            <div class="todo-row-actions">
              <button
                class="row-action-btn complete"
                @click="handleComplete(item, $event)"
                :title="item.isCompleted ? t('撤销') : t('完成')"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  :stroke="
                    item.isCompleted ? 'var(--success-color)' : 'currentColor'
                  "
                  stroke-width="3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
              <button class="row-action-btn delete" @click="handleDelete(item)">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path
                    d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
        <!-- <div class="load-zone" v-if="hasMoreFuture"></div> -->
        <div v-if="!groupedTodos.length" class="empty-state">
          <div class="empty-icon">🎉</div>
          <div class="empty-text">{{ t('暂无待办事项') }}</div>
        </div>
      </div>
      <div class="drawer-footer">
        <span class="todo-summary">{{ tf('共 {n} 项待办', { n: totalCount }) }}</span>
      </div>
    </div>
  </Transition>

</template>

<script setup>
import { computed, ref, watch, nextTick, inject, onMounted, onUnmounted } from 'vue';
import { t, tf } from '../utils/i18n.js';
import { showToast } from '../utils/toast.js';
import { confirmDialog } from '../utils/confirm.js';
import { formatDate } from '../utils/dateUtils';
import { shouldShowRepeatingTodo } from '../utils/repeatUtils';
import { formatReminderDesc } from '../utils/reminderManager';
import { ensureLunarLoaded } from '../utils/lunarUtils';
import { getDailyAlmanac, getCompletionFeedback } from '../utils/almanacUtils';
import { sortByCompletion, reorderTodoIds } from '../utils/todoOrder';
import {
  isHoliday,
  isWorkday,
  findLastWorkday,
} from '../utils/holidayAdjustment';

const props = defineProps({
  show: { type: Boolean, required: true },
  todos: { type: Array, required: true },
  completedInstances: { type: Array, required: true },
  deletedInstances: { type: Array, required: true },
  selectedDate: { type: String, default: '' },
});

const emit = defineEmits([
  'close',
  'complete-todo',
  'delete-todo',
  'celebrate',
  'reorder-todo',
  'move-todo-date',
]);

const scrollBody = ref(null);
const scrollBody2 = ref(null);
const todayEl = ref(null);
const baseEl = ref(null);
const isMobile = ref(window.innerWidth <= 768);
const onResize = () => {
  isMobile.value = window.innerWidth <= 768;
};
onMounted(() => {
  window.addEventListener('resize', onResize);
  loadAlmanac();
});
onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  clearTimeout(scrollTimer);
  clearTimeout(almanacRetryTimer);
});

const PAGE_SIZE = 15;
const pastOffset = ref(0);
const futureOffset = ref(PAGE_SIZE);
const loading = ref(false);

// 每日宜忌数据
const almanac = ref(null);

defineExpose({
  isOpen: computed(() => props.show),
});

const loadAlmanac = async () => {
  try {
    // 尝试加载农历模块（失败也不影响宜忌展示，只是没有农历信息）
    try {
      await ensureLunarLoaded();
    } catch (e) {
      console.warn('农历模块加载失败，宜忌将不显示农历信息:', e);
    }
    almanac.value = getDailyAlmanac(new Date());
  } catch (e) {
    console.warn('加载今日宜忌失败:', e);
    // 兜底：3秒后重试一次
    almanacRetryTimer = setTimeout(() => {
      if (!almanac.value) {
        try {
          almanac.value = getDailyAlmanac(new Date());
        } catch {}
      }
    }, 3000);
  }
};

const holidayData = inject('holidayData', ref({}));
const hasHolidayData = computed(
  () =>
    holidayData.value && Object.keys(holidayData.value).length > 0,
);

const todayKey = computed(() => formatDate(new Date()));
const baseDate = computed(() => props.selectedDate || todayKey.value);
// 点击"今天"按钮时的锚点日期，优先于 baseDate 作为列表起点，
// 确保今天的待办排在第一个（紧贴今日黄历下方）
const anchorDate = ref(null);
const rangeBase = computed(() => anchorDate.value || baseDate.value);

let cachedRange = ''
let cachedResult = null
function getCachedTodosInRange(start, end) {
  const key = `${start}|${end}|${JSON.stringify(props.todos)}|${JSON.stringify(props.completedInstances)}|${JSON.stringify(props.deletedInstances)}`
  if (key !== cachedRange) {
    cachedRange = key
    cachedResult = generateTodosInRange(start, end)
  }
  return cachedResult
}

const todayStr = computed(() => {
  const d = new Date();
  return `${d.getMonth() + 1}月${d.getDate()}日`;
});

function parseLocalDate(str) {
  const p = str.split('-');
  return new Date(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2]));
}

function generateTodosInRange(startDate, endDate) {
  const result = [];
  const seen = new Set();
  const rangeStart = parseLocalDate(startDate);
  const rangeEnd = parseLocalDate(endDate);
  props.todos.forEach((todo) => {
    if (todo.completed) return;
    const todoDate = parseLocalDate(todo.date);
    const skipHolidays = todo.skip_holidays ?? todo.skipHolidays;
    for (
      let d = new Date(rangeStart);
      d <= rangeEnd;
      d.setDate(d.getDate() + 1)
    ) {
      const dateStr = formatDate(d);
      const key = `${todo.id}-${dateStr}`;
      if (seen.has(key)) continue;
      if (isInstanceDeleted(todo.id, dateStr)) continue;
      let match = false;
      let adjusted = false;
      let originalDate = null;
      if (!todo.repeat_type || todo.repeat_type === 'none') {
        if (todo.date === dateStr) {
          if (
            skipHolidays &&
            hasHolidayData.value &&
            isHoliday(todo.date, holidayData.value)
          ) {
            const adj = findLastWorkday(todo.date, holidayData.value);
            if (adj === dateStr) {
              match = true;
              adjusted = true;
              originalDate = todo.date;
            }
          } else {
            match = true;
          }
        }
      } else if (todo.repeat_type && todo.repeat_type !== 'none') {
        const interval = todo.repeat_interval || 1;
        match = shouldShowRepeatingTodo(
          todoDate,
          parseLocalDate(dateStr),
          todo.repeat_type,
          interval,
          todo.end_date ? parseLocalDate(todo.end_date) : null,
        );
        if (
          match &&
          skipHolidays &&
          hasHolidayData.value &&
          isHoliday(dateStr, holidayData.value)
        ) {
          match = false;
        }
      }
      if (match) {
        seen.add(key);
        result.push({
          ...todo,
          date: dateStr,
          isCompleted: isInstanceCompleted(todo.id, dateStr),
          isHolidayAdjusted: adjusted,
          originalDate,
        });
      } else if (isInstanceCompleted(todo.id, dateStr)) {
        // 历史完成：不再是当前规则的实例，但当天完成过 → 照常列出来（与日历格子一致）
        seen.add(key);
        result.push({
          ...todo,
          date: dateStr,
          isCompleted: true,
          isHistorical: true,
          isHolidayAdjusted: false,
          originalDate: dateStr,
        });
      }
      if (
        todo.repeat_type &&
        todo.repeat_type !== 'none' &&
        skipHolidays &&
        hasHolidayData.value &&
        match === false &&
        isWorkday(dateStr, holidayData.value)
      ) {
        for (let i = 1; i <= 14; i++) {
          const checkDate = new Date(d);
          checkDate.setDate(checkDate.getDate() + i);
          const checkDateStr = formatDate(checkDate);
          if (
            isWorkday(checkDateStr, holidayData.value) &&
            !isHoliday(checkDateStr, holidayData.value)
          ) {
            break;
          }
          if (isHoliday(checkDateStr, holidayData.value)) {
            if (
              findLastWorkday(checkDateStr, holidayData.value) === dateStr
            ) {
              const checkDateObj = new Date(checkDate);
              const interval = todo.repeat_interval || 1;
              if (
                shouldShowRepeatingTodo(
                  todoDate,
                  checkDateObj,
                  todo.repeat_type,
                  interval,
                  todo.end_date
                    ? parseLocalDate(todo.end_date)
                    : null,
                )
              ) {
                const absKey = `${todo.id}-${dateStr}`;
                if (!seen.has(absKey)) {
                  seen.add(absKey);
                  result.push({
                    ...todo,
                    date: dateStr,
                    isCompleted: isInstanceCompleted(todo.id, dateStr),
                    isHolidayAdjusted: true,
                    originalDate: checkDateStr,
                  });
                }
              }
            }
          }
        }
      }
    }
  });
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

const visibleRange = computed(() => {
  const base = parseLocalDate(rangeBase.value);
  const start = new Date(base);
  start.setDate(start.getDate() - pastOffset.value);
  const end = new Date(base);
  end.setDate(end.getDate() + futureOffset.value);
  return { start: formatDate(start), end: formatDate(end) };
});

const allInRange = computed(() =>
  getCachedTodosInRange(visibleRange.value.start, visibleRange.value.end),
);
const hasMorePast = computed(() => pastOffset.value < 365);
const hasMoreFuture = computed(() => futureOffset.value < 365);
const totalCount = computed(
  () =>
    getCachedTodosInRange(
      formatDate(new Date(Date.now() - 365 * 86400000)),
      formatDate(new Date(Date.now() + 365 * 86400000)),
    ).length,
);

const groupedTodos = computed(() => {
  const groups = [];
  const map = new Map();
  allInRange.value.forEach((item) => {
    if (!map.has(item.date)) map.set(item.date, []);
    map.get(item.date).push(item);
  });
  for (const [date, items] of map) {
    const isToday = date === todayKey.value;
    const isBase = date === baseDate.value && !isToday;
    let label;
    if (isToday) {
      label = tf('🌟 今天 {date}', { date: todayStr.value });
    } else if (isBase) {
      const p = date.split('-');
      label = tf('📍 {month}月{day}日', { month: parseInt(p[1]), day: parseInt(p[2]) });
    } else {
      const p = date.split('-');
      label = tf('{month}月{day}日', { month: parseInt(p[1]), day: parseInt(p[2]) });
    }
    groups.push({ date, label, items: sortByCompletion(items), isToday, isBase });
  }
  return groups;
});

function isInstanceCompleted(todoId, dateStr) {
  return props.completedInstances.some(
    (i) => i.todo_id === todoId && i.date === dateStr,
  );
}
function isInstanceDeleted(todoId, dateStr) {
  return props.deletedInstances.some(
    (i) => i.todo_id === todoId && i.date === dateStr,
  );
}
function fmtShort(dateStr) {
  const p = dateStr.split('-');
  return parseInt(p[1]) + '/' + parseInt(p[2]);
}

// ---- 拖动排序 / 跨日期移动（鼠标，PC 端） ----
const draggingKey = ref('');
const dragOverKey = ref('');
const dragOverAfter = ref(false);
const rowKey = (item) => `${item.id}-${item.date}`;

function readDragData(e) {
  const types = e.dataTransfer?.types || [];
  const raw = types.includes('application/json')
    ? e.dataTransfer.getData('application/json')
    : '';
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {}
  }
  // Safari 等可能拿不到自定义 MIME，退回 text/plain（内容是同一份 JSON）
  const plain = e.dataTransfer?.getData('text/plain') || '';
  if (!plain) return null;
  try {
    const parsed = JSON.parse(plain);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  return { id: plain };
}

function onRowDragStart(e, item) {
  draggingKey.value = rowKey(item);
  dragOverKey.value = '';
  dragOverAfter.value = false;
  e.dataTransfer.effectAllowed = 'move';
  const payload = JSON.stringify({ id: item.id, date: item.date });
  e.dataTransfer.setData('application/json', payload);
  // Firefox 需要设置 text/plain 才会开始拖动；内容与 JSON 一致，兼容 Safari 读取
  e.dataTransfer.setData('text/plain', payload);
}

function onRowDragOver(e, group, item) {
  if (!draggingKey.value || draggingKey.value === rowKey(item)) return;
  e.dataTransfer.dropEffect = 'move';
  dragOverKey.value = rowKey(item);
  // 往下拖时插到目标后面，指示线画在目标底部，跟最终落点一致
  const from = group.items.findIndex((i) => rowKey(i) === draggingKey.value);
  const to = group.items.findIndex((i) => i.id == item.id);
  dragOverAfter.value = from >= 0 && to >= 0 && from < to;
}

function onRowDragLeave() {
  dragOverKey.value = '';
  dragOverAfter.value = false;
}

function onRowDragEnd() {
  draggingKey.value = '';
  dragOverKey.value = '';
  dragOverAfter.value = false;
}

function onRowDrop(e, group, targetItem) {
  const data = readDragData(e);
  onRowDragEnd();
  if (!data) return;

  if (data.date && data.date !== group.date) {
    emit('move-todo-date', { todoId: data.id, date: group.date });
    return;
  }

  const result = reorderTodoIds(group.items, data.id, targetItem.id);
  if (result) {
    emit('reorder-todo', { date: group.date, ...result });
  }
}

// 拖到行与行之间的空白 / 日期分隔区域：按指针位置插入，不要求正好落在某一行上
function onGroupDrop(e, group) {
  const data = readDragData(e);
  if (!data) return;

  if (data.date && data.date !== group.date) {
    emit('move-todo-date', { todoId: data.id, date: group.date });
    return;
  }

  const rows = [...e.currentTarget.querySelectorAll('.todo-row')];
  const y = e.clientY;
  let insertAt = rows.length;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].getBoundingClientRect();
    if (y < r.top + r.height / 2) {
      insertAt = i;
      break;
    }
  }

  const sourceIndex = group.items.findIndex((i) => i.id == data.id);
  if (sourceIndex < 0) return;
  const ids = group.items.map((i) => i.id);
  const [moved] = ids.splice(sourceIndex, 1);
  if (sourceIndex < insertAt) insertAt -= 1;
  ids.splice(insertAt, 0, moved);
  const original = group.items.map((i) => i.id);
  if (ids.every((id, i) => id === original[i])) return;
  emit('reorder-todo', { date: group.date, orderedIds: ids, movedId: moved });
}

function getReminderTooltip(item) {
  const todoTime = item.todo_time || item.todoTime || '09:00';
  const reminderDesc = formatReminderDesc(item.reminder);
  return `${todoTime} ${reminderDesc} ${t('提醒')}`;
}

function handleComplete(item, event) {
  // 完成待办前先记录状态，用于反馈
  const wasCompleted = item.isCompleted;
  emit('complete-todo', {
    todoId: item.id,
    date: item.date,
    allInstances: false,
  });
  // 仅在「完成」时反馈（撤销完成不反馈）
  if (!wasCompleted) {
    showCompletionFeedback(item.text);
    // 通知父组件触发动效，传递点击位置
    let x = 80, y = 50;
    if (event && event.target) {
      const target = event.target;
      const rect = (target.closest?.('.row-action-btn') || target).getBoundingClientRect?.();
      if (rect) {
        x = ((rect.left + rect.width / 2) / window.innerWidth) * 100;
        y = ((rect.top + rect.height / 2) / window.innerHeight) * 100;
      }
    }
    emit('celebrate', { x, y });
  }
}

function showCompletionFeedback(todoText) {
  let feedback = t('🎉 完成一项待办！');
  try {
    feedback = getCompletionFeedback(todoText, almanac.value);
  } catch {}
  showToast(feedback, { duration: 3000, type: 'success' });
}

async function handleDelete(item) {
  const isRepeat = item.repeat_type && item.repeat_type !== 'none';
  if (isRepeat) {
    const choice = await confirmDialog({
      title: t('删除重复事件'),
      message: tf('确定要删除「{text}」吗？请选择删除范围：', { text: item.text }),
      buttons: [
        { text: t('仅删除当前事件'), variant: 'secondary', value: 'single' },
        { text: t('删除所有重复事件'), variant: 'danger', value: 'all' },
      ],
    });
    if (choice === null) return; // Esc / 点遮罩取消

    const allInstances = choice === 'all';
    emit('delete-todo', {
      todoId: item.id,
      date: item.date,
      allInstances,
    });
    showToast(
      allInstances ? t('已删除所有重复事件') : t('已删除当前事件'),
      { type: 'success' },
    );
  } else {
    const confirmed = await confirmDialog({
      title: t('确认删除'),
      message: tf('确定要删除「{text}」吗？此操作不可撤销。', { text: item.text }),
      buttons: [
        { text: t('取消'), variant: 'secondary', value: false },
        { text: t('删除'), variant: 'danger', value: true },
      ],
    });
    if (confirmed !== true) return;

    emit('delete-todo', {
      todoId: item.id,
      date: item.date,
      allInstances: false,
    });
    showToast(t('已删除'), { type: 'success' });
  }
}

let scrollTimer = null;
let almanacRetryTimer = null;
function onScroll(e) {
  if (loading.value) return;
  const el = e.target;
  if (el.scrollTop <= 60 && hasMorePast.value && !anchorDate.value) {
    loading.value = true;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const oldH = el.scrollHeight;
      pastOffset.value += PAGE_SIZE;
      nextTick(() => {
        el.scrollTop = el.scrollHeight - oldH + el.scrollTop;
        loading.value = false;
      });
    }, 100);
  }
  if (
    el.scrollHeight - el.scrollTop - el.clientHeight <= 60 &&
    hasMoreFuture.value
  ) {
    loading.value = true;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      futureOffset.value += PAGE_SIZE;
      nextTick(() => {
        loading.value = false;
      });
    }, 100);
  }
}

// 精确滚动到目标元素：让其紧贴 drawer-body 顶部（黄历卡片下方）
function scrollToTarget(el) {
  const scrollEl = scrollBody.value || scrollBody2.value;
  if (!scrollEl || !el) return;
  const scrollRect = scrollEl.getBoundingClientRect();
  const targetRect = el.getBoundingClientRect();
  const offset = targetRect.top - scrollRect.top + scrollEl.scrollTop;
  scrollEl.scrollTo({ top: Math.max(0, offset - 4), behavior: 'smooth' });
}

function jumpToToday() {
  // 以今天为列表起点，确保今天的待办排在第一个（紧贴今日黄历下方）
  anchorDate.value = todayKey.value;
  pastOffset.value = 0;
  futureOffset.value = PAGE_SIZE;
  nextTick(() => {
    // 今天已排第一，直接回到顶部即可，不依赖 todayEl（避免 ref 时机问题）
    const scrollEl = scrollBody.value || scrollBody2.value;
    if (scrollEl) scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

async function scrollToBase() {
  await nextTick();
  setTimeout(() => {
    if (baseEl.value) {
      scrollToTarget(baseEl.value);
    } else if (todayEl.value) {
      scrollToTarget(todayEl.value);
    }
  }, 300);
}

watch(
  () => props.show,
  (val) => {
    if (val) {
      anchorDate.value = null;
      pastOffset.value = 0;
      futureOffset.value = PAGE_SIZE;
      scrollToBase();
    }
  },
);
watch(
  () => props.selectedDate,
  () => {
    if (props.show) {
      anchorDate.value = null;
      pastOffset.value = 0;
      futureOffset.value = PAGE_SIZE;
      scrollToBase();
    }
  },
);
</script>

<style scoped>
.drawer-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(4px);
  z-index: 2500;
  display: flex;
  justify-content: flex-end;
}
.mobile-panel {
  width: 100%;
  height: 100%;
  background: var(--card-background);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  z-index: 2501;
}
.pc-panel {
  position: fixed;
  right: 0;
  top: 0;
  bottom: 0;
  width: 340px;
  background: var(--card-background);
  box-shadow: var(--shadow-lg);
  border-left: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  z-index: 2500;
}

.drawer-header {
  display: flex;
  align-items: center;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
  gap: 8px;
}
.drawer-title {
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--text-primary);
  flex: 1;
}
.today-jump-btn {
  padding: 5px 12px;
  border-radius: 999px;
  border: none;
  font-size: 0.75rem;
  font-weight: 600;
  color: #fff;
  background: var(--button-primary-bg);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.today-jump-btn:hover {
  background: var(--button-primary-hover-bg);
}
.today-jump-btn:active {
  background: var(--button-primary-hover-bg);
  transform: scale(0.95);
}
.drawer-close {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  font-size: 0.95rem;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.drawer-close:hover {
  background: var(--hover-color);
}
.drawer-body {
  flex: 1;
  overflow-y: scroll;
  padding: 10px 12px;
  -webkit-overflow-scrolling: touch;
}
.drawer-footer {
  padding: 10px 18px;
  border-top: 1px solid var(--border-color);
  flex-shrink: 0;
}
.todo-summary {
  font-size: 0.78rem;
  color: var(--text-secondary);
}

/* 每日宜忌卡片 - 固定区域，不随列表滚动 */
.almanac-card {
  background: var(--card-background);
  border-bottom: 1px solid var(--border-color);
  box-shadow: var(--shadow-sm);
  padding: 10px 14px;
  flex-shrink: 0;
}

.almanac-title {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 4px;
}

.almanac-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 6px;
}

.almanac-label {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.72rem;
  font-weight: 700;
  color: #fff;
  line-height: 1;
}

.almanac-yi-label {
  background: var(--success-color);
}

.almanac-ji-label {
  background: var(--danger-color);
}

.almanac-content {
  font-size: 0.78rem;
  color: var(--text-primary);
  line-height: 1.5;
  flex: 1;
  padding-top: 1px;
}

.almanac-footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--border-color);
}

.almanac-lucky {
  font-size: 0.74rem;
  color: var(--text-secondary);
  font-weight: 500;
}
.load-zone {
  text-align: center;
  padding: 12px;
}

.section-divider {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-secondary);
  padding: 10px 8px 6px;
  letter-spacing: 0.05em;
}
.today-divider {
  color: var(--primary-color);
}

.todo-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  margin: 2px 0;
  border-radius: 10px;
  background: var(--todo-item-bg);
  border-left: 3px solid var(--todo-item-border-left);
  transition: background 0.15s ease;
  cursor: default;
}
.todo-row:hover {
  background: var(--todo-item-hover-bg);
}
.todo-row[draggable='true'] {
  cursor: grab;
}
.todo-row[draggable='true']:active {
  cursor: grabbing;
}
.todo-row.dragging {
  opacity: 0.45;
}
.todo-row.drag-over {
  box-shadow: inset 0 2px 0 var(--primary-color);
}
.todo-row.drag-over.drop-after {
  box-shadow: inset 0 -2px 0 var(--primary-color);
}
.todo-drag-handle {
  flex-shrink: 0;
  font-size: 0.8rem;
  line-height: 1;
  color: var(--text-secondary);
  opacity: 0.45;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}
.todo-row:hover .todo-drag-handle {
  opacity: 0.8;
}
/* 触屏设备没有 HTML5 拖放，隐藏手柄避免误导 */
@media (hover: none) {
  .todo-drag-handle {
    display: none;
  }
}
.todo-row.completed {
  border-left-color: var(--todo-item-completed-border-left);
  background: var(--todo-item-completed-bg);
}
.todo-row.completed .todo-row-text {
  text-decoration: line-through;
  color: var(--todo-item-completed-text);
}
.todo-row-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}
.todo-date-tag {
  flex-shrink: 0;
  font-size: 0.68rem;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 999px;
  line-height: 1.3;
}
.todo-date-tag.past {
  background: color-mix(in srgb, var(--danger-color) 12%, transparent);
  color: var(--danger-color);
}
.todo-date-tag.future {
  background: var(--primary-light);
  color: var(--primary-color);
}
.todo-row-text {
  font-size: 0.85rem;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.todo-row-reminder {
  font-size: 0.7rem;
  flex-shrink: 0;
  opacity: 0.6;
  cursor: help;
}
.todo-row-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  margin-left: 8px;
}
.row-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    color 0.15s ease,
    background 0.15s ease;
}
.row-action-btn:hover {
  background: var(--hover-color);
}
.row-action-btn.complete:hover {
  color: var(--success-color);
}
.row-action-btn.delete:hover {
  color: var(--danger-color);
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  gap: 12px;
}
.empty-icon {
  font-size: 2.5rem;
}
.empty-text {
  font-size: 0.9rem;
  color: var(--text-secondary);
}

.drawer-overlay-enter-active,
.drawer-overlay-leave-active {
  transition: opacity 0.3s ease;
}
.drawer-overlay-enter-from,
.drawer-overlay-leave-to {
  opacity: 0;
}
.drawer-slide-enter-active {
  transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}
.drawer-slide-leave-active {
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.drawer-slide-enter-from,
.drawer-slide-leave-to {
  transform: translateX(100%);
}
.pc-slide-enter-active {
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
.pc-slide-leave-active {
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.pc-slide-enter-from,
.pc-slide-leave-to {
  transform: translateX(100%);
}
</style>
