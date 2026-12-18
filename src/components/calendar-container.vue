<template>
  <div :class="['calendar-container', { 'drawer-open': showTodoListDrawer }]">
    <CalendarHeader
      :currentYear="currentYear"
      :currentMonth="currentMonth"
      :animationType="animationType"
      :themeType="themeType"
      :viewMode="viewMode"
      :showTodoList="showTodoListDrawer"
      :showLunar="showLunar"
      @prevMonth="prevMonth"
      @nextMonth="nextMonth"
      @goToToday="goToToday"
      @jumpTo="jumpToDate"
      @changeAnimation="changeAnimation"
      @changeTheme="changeTheme"
      @changeViewMode="changeViewMode"
      @toggleTodoList="toggleTodoList"
      @changeShowLunar="changeShowLunar"
    />

    <Transition :name="resolvedAnimationType" mode="out-in">
      <CalendarGrid
        :key="`${currentYear}-${currentMonth}`"
        :weekdays="weekdays"
        :calendarDays="calendarRows"
        :weekNumbers="weekNumbers"
        :animationType="animationType"
        :weekCount="calendarWeekCount"
        :selectedDate="selectedDate"
        :todos="todos"
        :holidayData="holidayData"
        :completedInstances="completedInstances"
        :deletedInstances="deletedInstances"
        :showLunar="showLunar"
        @openAddTodoPopup="openAddTodoPopup"
        @openTodoActions="openTodoActions"
        @selectDate="handleSelectDate"
        @todoDrop="handleTodoDrop"
      />
    </Transition>

    <AddTodoPopup
      v-if="showAddTodoPopup"
      v-model:todoText="todoText"
      v-model:todoRepeat="todoRepeat"
      :selectedDate="selectedDate"
      :initialTodo="editingTodo"
      @close="closeAddTodoPopup"
      @save="saveTodo"
    />

    <TodoActionsMenu
      v-if="showTodoActions"
      ref="todoActionsMenuRef"
      :style="todoActionsStyle"
      @complete="completeTodo"
      @edit="editTodo"
      @delete="deleteTodo"
    />

    <TodoListDrawer
      :show="showTodoListDrawer"
      :todos="todos"
      :completedInstances="completedInstances"
      :deletedInstances="deletedInstances"
      :selectedDate="selectedDate"
      @close="showTodoListDrawer = false"
      @complete-todo="handleListComplete"
      @delete-todo="handleListDelete"
      @celebrate="handleCelebrate"
      @reorder-todo="handleListReorder"
      @move-todo-date="handleListMoveDate"
    />

    <!-- 完成待办彩蛋动效 — 放在始终挂载的 calendar-container 中，避免 drawer fragment 导致渲染异常 -->
    <CelebrationEffect
      :trigger="celebrationTrigger"
      :effect="celebrationEffect"
      :originX="celebrationX"
      :originY="celebrationY"
    />
  </div>
</template>

<script setup>
import {
  ref,
  computed,
  watch,
  onMounted,
  onUnmounted,
  nextTick,
} from 'vue';
import { showToast } from '../utils/toast.js';
import CalendarHeader from './calendar-header.vue';
import CalendarGrid from './calendar-grid.vue';
import AddTodoPopup from './add-todo-popup.vue';
import TodoActionsMenu from './todo-actions-menu.vue';
import TodoListDrawer from './TodoListDrawer.vue';
import CelebrationEffect from './CelebrationEffect.vue';
import { getCelebrationEffect } from '../utils/celebrationUtils';
import { formatDate, getWeekNumber } from '../utils/dateUtils';
import { jumpToYM } from '../utils/quickJump.js';
import { collectYears } from '../utils/holidayYears.js';
import {
  isDynamicBackgroundEnabled,
  applyDynamicBackground,
  startDynamicBackgroundRefresh,
  stopDynamicBackgroundRefresh,
} from '../utils/dynamicBackground';
import {
  getLunarDateStr,
  ensureLunarLoaded,
  isLunarLoaded,
} from '../utils/lunarUtils';
import { apiRequest } from '../utils/api';
import { confirmDialog } from '../utils/confirm.js';
import { t, tf } from '../utils/i18n.js';
import { normalizeTheme } from '../utils/theme-selection.js';

const props = defineProps({
  todos: { type: Array, required: true },
  completedInstances: { type: Array, required: true },
  deletedInstances: { type: Array, required: true },
  holidayData: { type: Object, required: true },
  userId: { type: String, required: true },
});

const emit = defineEmits([
  'fetch-calendar-data',
  'fetch-holiday-data',
  'add-todo',
  'update-todo',
  'complete-todo',
  'delete-todo',
  'moveTodoDate',
  'reorderTodos',
]);

// ---- 设置（从 API 加载，fallback localStorage） ----
const animationType = ref(
  localStorage.getItem('calendar_animation_type') || 'slide-left',
);
const resolvedAnimationType = computed(() => {
  if (animationType.value === 'random') {
    const types = ['slide-left', 'default', 'animate__bounce', 'animate__tada', 'fade-up', 'flip', 'scale-pop', 'skew', 'reveal', 'cube', 'depth-zoom', 'glass-flip', 'split', 'ripple', 'stagger'];
    return types[Math.floor(Math.random() * types.length)];
  }
  return animationType.value;
});
const themeType = ref(normalizeTheme(localStorage.getItem('calendar_theme_type') || 'default'));
localStorage.setItem('calendar_theme_type', themeType.value);

// 合法视图模式白名单（旧版本前端不识别 'auto' 时回退到默认值）
const VIEW_MODE_WHITELIST = ['today-priority', 'full-month', 'auto'];
const isValidViewMode = (v) => VIEW_MODE_WHITELIST.includes(v);

const viewMode = ref(
  (() => {
    const stored = localStorage.getItem('calendar_view_mode');
    return stored && isValidViewMode(stored)
      ? stored
      : 'today-priority';
  })(),
);

// 自动模式切换阈值：本月剩余天数（含今日）< 此值时切到「今日优先」
const AUTO_SWITCH_REMAINING_DAYS = 14;

// 响应式"今日"信号：页面常驻时按分钟刷新，确保跨零点/跨月后 effectiveViewMode 自动重算
const todayTick = ref(Date.now());
let todayTickTimer = null;

// 实际生效的视图模式：'auto' 时按规则自动计算，否则直接透传用户选择
// 注：auto 判定基于"真实今日"（todayTick），与正在浏览的月份（currentDate）无关
const effectiveViewMode = computed(() => {
  if (viewMode.value !== 'auto') return viewMode.value;
  const today = new Date(todayTick.value);
  const daysInMonth = new Date(
    today.getFullYear(),
    today.getMonth() + 1,
    0,
  ).getDate();
  const remaining = daysInMonth - today.getDate() + 1;
  return remaining < AUTO_SWITCH_REMAINING_DAYS
    ? 'today-priority'
    : 'full-month';
});
const showLunar = ref(localStorage.getItem('calendar_show_lunar') !== '0');
const lunarReady = ref(isLunarLoaded());
const webhookUrl = ref('');

// 从 API 加载用户设置
const loadUserSettings = async () => {
  try {
    const settings = await apiRequest('/api/user-settings');
    if (settings.animation_type) {
      animationType.value = settings.animation_type;
      localStorage.setItem('calendar_animation_type', settings.animation_type);
    }
    if (settings.theme_type) {
      themeType.value = normalizeTheme(settings.theme_type);
      localStorage.setItem('calendar_theme_type', themeType.value);
      applyTheme(themeType.value);
    }
    if (settings.view_mode && isValidViewMode(settings.view_mode)) {
      viewMode.value = settings.view_mode;
      localStorage.setItem('calendar_view_mode', settings.view_mode);
    }
    if (settings.show_todo_list !== undefined) {
      showTodoListDrawer.value = !!settings.show_todo_list;
      localStorage.setItem(
        'calendar_show_todo_list',
        settings.show_todo_list ? '1' : '0',
      );
    }
    if (settings.show_lunar !== undefined) {
      showLunar.value = !!settings.show_lunar;
      localStorage.setItem(
        'calendar_show_lunar',
        settings.show_lunar ? '1' : '0',
      );
    }
    if (settings.webhook_url !== undefined) {
      webhookUrl.value = settings.webhook_url;
    }
  } catch (e) {
    console.warn('加载用户设置失败，使用本地缓存:', e);
  }
};

// 保存设置到 API + localStorage
const saveUserSettings = async (field, value) => {
  const fieldMap = {
    animationType: 'animation_type',
    themeType: 'theme_type',
    viewMode: 'view_mode',
    showTodoList: 'show_todo_list',
    showLunar: 'show_lunar',
  };
  const localStorageMap = {
    animationType: 'calendar_animation_type',
    themeType: 'calendar_theme_type',
    viewMode: 'calendar_view_mode',
    showTodoList: 'calendar_show_todo_list',
    showLunar: 'calendar_show_lunar',
  };
  const apiValue =
    field === 'showTodoList' || field === 'showLunar' ? (value ? 1 : 0) : value;
  const localValue =
    field === 'showTodoList' || field === 'showLunar'
      ? value
        ? '1'
        : '0'
      : value;
  localStorage.setItem(localStorageMap[field], localValue);
  try {
    await apiRequest('/api/user-settings', 'PUT', {
      [fieldMap[field]]: apiValue,
    });
  } catch (e) {
    console.warn('保存用户设置到 API 失败:', e);
  }
};

// ---- 状态 ----
const currentDate = ref(new Date());
const currentYear = computed(() => currentDate.value.getFullYear());
const currentMonth = computed(() => currentDate.value.getMonth());
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];

// Popup
const showAddTodoPopup = ref(false);
const todoText = ref('');
const todoRepeat = ref('none');
// 默认选中「今天」：进入本页面即落在今天
const selectedDate = ref(formatDate(new Date()));

// 切回本页面（标签页可见）时回到今天 —— 复用「今天」按钮的回调
const handlePageShow = () => {
  if (document.visibilityState === 'visible') goToToday();
};
// 编辑模式：非空表示当前弹窗用于修改已有待办
const editingTodo = ref(null);
const editingTodoId = ref(null);

// Todo list drawer
const showTodoListDrawer = ref(false);

// Todo actions
const showTodoActions = ref(false);
const todoActionsStyle = ref({});
const todoActionsMenuRef = ref(null);
const selectedTodo = ref(null);
const selectedTodoDate = ref(null);

// 完成待办彩蛋动效
const celebrationTrigger = ref(0);
const celebrationEffect = ref(getCelebrationEffect());
const celebrationX = ref(50);
const celebrationY = ref(50);
// 记录打开操作菜单时的点击位置，用于动效起点
let lastActionRect = null;

// Touch
let touchStartTime = 0;
let touchStartX = 0;
let touchStartY = 0;

// ---- 日历计算 ----
const calendarWeekCount = computed(() => calendarRows.value.length);

const calendarDays = computed(() => {
  const today = new Date(todayTick.value);
  today.setHours(0, 0, 0, 0);
  const _ = lunarReady.value;

  let startDate;
  let totalDays;

  if (effectiveViewMode.value === 'today-priority') {
    const viewDate = new Date(currentDate.value);
    const viewDayOfWeek = viewDate.getDay();
    const offsetToMonday = viewDayOfWeek === 0 ? 6 : viewDayOfWeek - 1;
    const viewMonday = new Date(viewDate);
    viewMonday.setDate(viewDate.getDate() - offsetToMonday);
    viewMonday.setHours(0, 0, 0, 0);
    startDate = new Date(viewMonday);
    startDate.setDate(startDate.getDate() - 7);
    totalDays = 35;
  } else {
    const firstOfMonth = new Date(currentYear.value, currentMonth.value, 1);
    const dow = firstOfMonth.getDay() || 7;
    startDate = new Date(firstOfMonth);
    startDate.setDate(startDate.getDate() - (dow - 1));
    startDate.setHours(0, 0, 0, 0);
    const lastDay = new Date(currentYear.value, currentMonth.value + 1, 0);
    const lastDow = lastDay.getDay() || 7;
    totalDays = dow - 1 + lastDay.getDate() + (7 - lastDow);
  }

  const result = [];
  for (let i = 0; i < totalDays; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i);

    const isCurrentMonth =
      date.getMonth() === currentMonth.value &&
      date.getFullYear() === currentYear.value;
    const dateStr = formatDate(date);
    const isToday =
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear();

    result.push({
      dayNumber: date.getDate(),
      isOtherMonth: !isCurrentMonth,
      isToday,
      date,
      dateStr,
      lunarDate: getLunarDateStr(date),
      holiday: props.holidayData[dateStr] || '',
    });
  }
  return result;
});

const calendarRows = computed(() => {
  const flat = calendarDays.value;
  const rows = [];

  if (effectiveViewMode.value === 'full-month') {
    for (let i = 0; i < flat.length; i += 7) {
      rows.push(flat.slice(i, i + 7).map(d => d.isOtherMonth ? null : d));
    }
  } else {
    // 按 7 天一周切分，遇到月份边界拆行，保留每天的星期列位置
    for (let i = 0; i < flat.length; i += 7) {
      const week = flat.slice(i, i + 7);
      const monthsInWeek = [...new Set(week.map(d => d.date.getMonth()))];

      if (monthsInWeek.length === 1) {
        rows.push(week);
      } else {
        const byMonth = new Map();
        for (let j = 0; j < week.length; j++) {
          const m = week[j].date.getMonth();
          if (!byMonth.has(m)) byMonth.set(m, []);
          byMonth.get(m).push({ day: week[j], pos: j });
        }
        for (const entries of byMonth.values()) {
          const row = new Array(7).fill(null);
          for (const { day, pos } of entries) {
            row[pos] = day;
          }
          rows.push(row);
        }
      }
    }
  }

  return rows;
});

const weekNumbers = computed(() => {
  const weeks = [];
  let prev = null;
  for (const row of calendarRows.value) {
    const firstNonNull = row.find(d => d);
    if (!firstNonNull) { weeks.push(null); continue; }
    const dayOfWeek = firstNonNull.date.getDay();
    const offsetToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const monday = new Date(firstNonNull.date);
    monday.setDate(firstNonNull.date.getDate() - offsetToMonday);
    const wn = getWeekNumber(monday);
    weeks.push(wn === prev ? null : wn);
    prev = wn;
  }
  return weeks;
});

// 当前视图窗口覆盖到的年份（逗号串，便于 watch 做值比较）
// 「今日优先」窗口固定 35 天，年末会伸到次年 1 月，例如 2026 年 12 月的视图
// 覆盖 2026-12-07 ~ 2027-01-10，需要 2026、2027 两年的节假日数据。
const visibleHolidayYears = computed(() =>
  collectYears(calendarDays.value.map((day) => day.date)).join(','),
);

// ---- 导航 ----
const prevMonth = () => {
  const d = new Date(currentDate.value);
  d.setMonth(d.getMonth() - 1);
  currentDate.value = d;
};
const nextMonth = () => {
  const d = new Date(currentDate.value);
  d.setMonth(d.getMonth() + 1);
  currentDate.value = d;
};
const goToToday = () => {
  currentDate.value = new Date();
  selectedDate.value = formatDate(new Date());
};
/** 左上角快速跳转：切到指定年月，保留原来的“日”（月末自动收敛） */
const jumpToDate = ({ year, month }) => {
  currentDate.value = jumpToYM(currentDate.value, year, month);
};

watch(currentDate, (newDate) => {
  emit('fetch-calendar-data', newDate);
});

// 节假日按「视图窗口覆盖的年份」加载，而不是只比较 currentDate 的年份：
// 12 月的视图窗口会伸到次年 1 月，只比年份会漏掉元旦那份数据。
watch(visibleHolidayYears, (value) => {
  if (!value) return;
  emit(
    'fetch-holiday-data',
    value.split(',').map((year) => Number(year)),
  );
});

// ---- 设置 ----
const changeAnimation = (v) => {
  animationType.value = v;
  saveUserSettings('animationType', v);
};
const changeTheme = (v) => {
  themeType.value = normalizeTheme(v);
  applyTheme(themeType.value);
  saveUserSettings('themeType', themeType.value);
};
const changeViewMode = (v) => {
  viewMode.value = v;
  saveUserSettings('viewMode', v);
};
const changeShowLunar = (v) => {
  showLunar.value = v;
  saveUserSettings('showLunar', v);
};

const applyTheme = (theme) => {
  theme = normalizeTheme(theme);
  const root = document.documentElement;
  root.classList.remove(
    'classic-theme',
    'orange-theme',
    'green-theme',
    'rose-theme',
    'lavender-theme',
    'mint-theme',
    'amber-theme',
    'primrose-theme',
    'apple-theme',
    'apple2-theme',
    'glass-theme',
    'ios-glass-theme',
    'liquid-glass-theme',
    'ios26-glass-theme',
    'liquid-aurora-glass-theme',
    'fluid-glass-theme',
    'persimmon-glass-theme',
    'moonlight-glass-theme',
    'bamboo-glass-theme',
    'webgl-glass-theme',
    'dark-mode',
  );

  const map = {
    default: '',
    classic: 'classic-theme',
    orange: 'orange-theme',
    green: 'green-theme',
    rose: 'rose-theme',
    lavender: 'lavender-theme',
    mint: 'mint-theme',
    amber: 'amber-theme',
    primrose: 'primrose-theme',
    apple: 'apple-theme',
    apple2: 'apple2-theme',
    glass: 'glass-theme',
    'ios-glass': 'ios-glass-theme',
    'liquid-glass': 'liquid-glass-theme',
    'ios26-glass': 'ios26-glass-theme',
    'liquid-aurora-glass': 'liquid-aurora-glass-theme',
    // Fluid Glass：鼠标追光玻璃
    'fluid-glass': 'fluid-glass-theme',
    // 节气玻璃三套：霜柿 / 月白 / 竹青
    'persimmon-glass': 'persimmon-glass-theme',
    'moonlight-glass': 'moonlight-glass-theme',
    'bamboo-glass': 'bamboo-glass-theme',
    // WebGL 液态玻璃
    'webgl-glass': 'webgl-glass-theme',
    dark: 'dark-mode',
  };

  if (theme === 'auto') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (prefersDark) root.classList.add('dark-mode');
  } else if (map[theme]) {
    // 值可能携带空格分隔的多个类（如 ios26-glass-dark）
    map[theme].split(/\s+/).forEach((cls) => cls && root.classList.add(cls));
  }
};

const handleColorSchemeChange = () => {
  if (themeType.value === 'auto') {
    applyTheme('auto');
  }
};

// ---- Todo 弹窗 ----
const openAddTodoPopup = (date) => {
  selectedDate.value = date;
  editingTodo.value = null;
  editingTodoId.value = null;
  showAddTodoPopup.value = true;
  todoText.value = '';
  todoRepeat.value = 'none';
};
const closeAddTodoPopup = () => {
  showAddTodoPopup.value = false;
  editingTodo.value = null;
  editingTodoId.value = null;
};

const saveTodo = async (eventData) => {
  const text = todoText.value.trim();
  if (!text) return;
  try {
    if (editingTodoId.value) {
      await emit('update-todo', {
        id: editingTodoId.value,
        text,
        // 弹窗里可改锚点日期（每周五→每周日），没改就用当前选中日
        date: eventData?.date || selectedDate.value,
        repeatType: eventData?.repeatType || todoRepeat.value,
        repeatInterval: eventData?.repeatInterval || 1,
        endDate: eventData?.endDate,
        skipHolidays: eventData?.skipHolidays || false,
        reminder: eventData?.reminder || 0,
        todoTime: eventData?.todoTime || '09:00',
      });
      closeAddTodoPopup();
      return;
    }
    await emit('add-todo', {
      text,
      date: eventData?.date || selectedDate.value,
      repeatType: eventData?.repeatType || todoRepeat.value,
      repeatInterval: eventData?.repeatInterval || 1,
      endDate: eventData?.endDate,
      skipHolidays: eventData?.skipHolidays || false,
      reminder: eventData?.reminder || 0,
      todoTime: eventData?.todoTime || '09:00',
    });
    closeAddTodoPopup();
  } catch (error) {
    console.error('添加待办事项失败:', error);
  }
};

// ---- Todo 操作 ----
// 自适应定位：优先在待办下方弹出，底部空间不足时翻转到上方，并在视口内水平/垂直居中约束
// 注意：菜单必须先以 fixed（隐藏）渲染再测量，否则插入文档流会挤压日历、导致坐标失真
const positionTodoActions = (event) => {
  const target =
    event?.target?.closest?.('.todo-item') ||
    event?.target ||
    event?.currentTarget;
  if (!target) return false;

  const rect = target.getBoundingClientRect();
  lastActionRect = rect;

  const menu = todoActionsMenuRef.value?.$el || todoActionsMenuRef.value;
  if (!menu || typeof menu.getBoundingClientRect !== 'function') return false;

  const menuRect = menu.getBoundingClientRect();
  const gap = 6;
  const margin = 8;

  let top = rect.bottom + gap;
  // 下方放不下 → 向上弹出
  if (top + menuRect.height + margin > window.innerHeight) {
    top = rect.top - menuRect.height - gap;
  }
  top = Math.min(
    Math.max(margin, top),
    Math.max(margin, window.innerHeight - menuRect.height - margin),
  );

  const left = Math.min(
    Math.max(margin, rect.left),
    Math.max(margin, window.innerWidth - menuRect.width - margin),
  );

  todoActionsStyle.value = {
    position: 'fixed',
    visibility: 'visible',
    top: `${top}px`,
    left: `${left}px`,
  };
  return true;
};

const openTodoActions = async (todoId, todoDate, event) => {
  selectedTodo.value = todoId;
  selectedTodoDate.value = todoDate;

  if (window.innerWidth <= 768) {
    // 移动端为底部抽屉，无需定位
    lastActionRect = null;
    todoActionsStyle.value = {};
    showTodoActions.value = true;
    return;
  }

  // 先以 fixed + 隐藏渲染（不参与文档流），量完真实尺寸再一次性定位，避免闪烁与跳动
  todoActionsStyle.value = {
    position: 'fixed',
    top: '0px',
    left: '0px',
    visibility: 'hidden',
  };
  showTodoActions.value = true;
  await nextTick();
  if (!positionTodoActions(event)) {
    todoActionsStyle.value = { position: 'fixed', visibility: 'visible' };
  }
};

const editTodo = () => {
  const todo = props.todos.find((t) => t.id == selectedTodo.value);
  showTodoActions.value = false;
  if (!todo) return;

  editingTodoId.value = todo.id;
  editingTodo.value = { ...todo };
  selectedDate.value = todo.date;
  todoText.value = todo.text;
  todoRepeat.value = todo.repeat_type || 'none';
  showAddTodoPopup.value = true;
};

function triggerCelebration() {
  if (celebrationEffect.value === 'none') return;
  if (lastActionRect) {
    celebrationX.value =
      ((lastActionRect.left + lastActionRect.width / 2) / window.innerWidth) *
      100;
    celebrationY.value =
      ((lastActionRect.top + lastActionRect.height / 2) /
        window.innerHeight) *
      100;
  }
  celebrationTrigger.value++;
}

const completeTodo = async () => {
  if (!selectedTodo.value || !selectedTodoDate.value) return;
  // 记录完成前状态，用于判断是完成还是撤销
  const wasCompleted = props.completedInstances.some(
    (i) =>
      i.todo_id === selectedTodo.value && i.date === selectedTodoDate.value,
  );
  await emit('complete-todo', {
    todoId: selectedTodo.value,
    date: selectedTodoDate.value,
    allInstances: false,
  });
  showTodoActions.value = false;
  // 仅在「完成」时触发动效（撤销不触发）
  if (!wasCompleted) {
    triggerCelebration();
  }
};

const deleteTodo = async () => {
  if (!selectedTodo.value || !selectedTodoDate.value) return;
  const todo = props.todos.find((t) => t.id === selectedTodo.value);
  if (!todo) return;

  if (todo.repeat_type && todo.repeat_type !== 'none') {
    const choice = await confirmDialog({
      title: t('删除重复事件'),
      message: t('请选择操作范围'),
      buttons: [
        { text: t('仅删除当前事件'), variant: 'secondary', value: 'single' },
        { text: t('删除所有重复事件'), variant: 'danger', value: 'all' },
      ],
    });
    if (choice === null) return; // Esc / 点遮罩取消

    const allInstances = choice === 'all';
    await emit('delete-todo', {
      todoId: selectedTodo.value,
      date: selectedTodoDate.value,
      allInstances,
    });
    showToast(
      allInstances ? t('已删除所有重复事件') : t('已删除当前事件'),
      { type: 'success' },
    );
    showTodoActions.value = false;
    return;
  }

  await emit('delete-todo', {
    todoId: selectedTodo.value,
    date: selectedTodoDate.value,
    allInstances: false,
  });
  showTodoActions.value = false;
};

// ---- 选中日期 ----
const handleSelectDate = (dateStr) => {
  selectedDate.value = dateStr;
  if (!showTodoListDrawer.value) {
    showTodoListDrawer.value = true;
  }
  saveUserSettings('showTodoList', true);
};

const handleTodoDrop = async ({ type, source, targetDate, orderedIds, movedId }) => {
  if (type === 'moveDate') {
    emit('moveTodoDate', { todoId: source.id, newDate: targetDate });
  } else if (type === 'reorder' && Array.isArray(orderedIds)) {
    emit('reorderTodos', { orderedIds, movedId });
  }
};

// ---- 待办列表开关 ----
const toggleTodoList = () => {
  showTodoListDrawer.value = !showTodoListDrawer.value;
  saveUserSettings('showTodoList', showTodoListDrawer.value);
};

// ---- 待办列表抽屉操作 ----
const handleListComplete = async ({ todoId, date, allInstances }) => {
  await emit('complete-todo', { todoId, date, allInstances });
};
const handleListDelete = async ({ todoId, date, allInstances }) => {
  await emit('delete-todo', { todoId, date, allInstances });
};
const handleListReorder = ({ orderedIds, movedId }) => {
  emit('reorderTodos', { orderedIds, movedId });
};
const handleListMoveDate = ({ todoId, date }) => {
  emit('moveTodoDate', { todoId, newDate: date });
};

// 抽屉完成动效 — 接收点击位置并触发动效
const handleCelebrate = ({ x, y }) => {
  celebrationX.value = x;
  celebrationY.value = y;
  celebrationTrigger.value++;
};

// ---- 点击外部关闭 ----
const closeActionsOnOutsideClick = (event) => {
  if (
    !event.target.closest('.todo-item') &&
    !event.target.closest('.todo-actions')
  ) {
    showTodoActions.value = false;
  }
};

// ---- 触摸 ----
const handleTouchStart = (event) => {
  touchStartTime = Date.now();
  touchStartX = event.changedTouches[0].screenX;
  touchStartY = event.changedTouches[0].screenY;
};
const handleTouchEnd = async (event) => {
  const dt = Date.now() - touchStartTime;
  const dx = Math.abs(event.changedTouches[0].screenX - touchStartX);
  const dy = Math.abs(event.changedTouches[0].screenY - touchStartY);

  // 左右滑切换月份
  if (dx > 80 && dy < 40) {
    if (event.changedTouches[0].screenX < touchStartX) nextMonth();
    else prevMonth();
  }
};

function onCelebrationEffectChange(e) {
  if (e.detail) {
    celebrationEffect.value = e.detail;
  }
}

onMounted(() => {
  document.addEventListener('click', closeActionsOnOutsideClick);
  // 监听动效风格变化，与设置页同步
  window.addEventListener('celebration-effect-change', onCelebrationEffectChange);
  const calendarEl = document.querySelector('.calendar-grid');
  if (calendarEl) {
    calendarEl.addEventListener('touchstart', handleTouchStart, {
      passive: true,
    });
    calendarEl.addEventListener('touchend', handleTouchEnd, { passive: true });
  }
  applyTheme(themeType.value);
  loadUserSettings();

  ensureLunarLoaded().then(() => {
    lunarReady.value = true;
  });

  const colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)');
  colorSchemeMedia.addEventListener('change', handleColorSchemeChange);

  // 初始化动态背景
  if (isDynamicBackgroundEnabled()) {
    applyDynamicBackground();
    startDynamicBackgroundRefresh();
  }

  // 每分钟刷新"今日"信号，确保 auto 视图模式跨零点/跨月后自动重算
  todayTickTimer = setInterval(() => {
    todayTick.value = Date.now();
  }, 60_000);

  window.addEventListener('visibilitychange', handlePageShow);
});

onUnmounted(() => {
  clearInterval(todayTickTimer);
  window.removeEventListener('visibilitychange', handlePageShow);
});
</script>

<style>
.calendar-container {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 10px;
  margin: 0;
  box-sizing: border-box;
  background: var(--background-color);
  font-family:
    'Inter', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;
  color: var(--text-primary);
  overflow: hidden;
  transition:
    width 0.3s cubic-bezier(0.16, 1, 0.3, 1),
    margin-right 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

@media (min-width: 769px) {
  .calendar-container.drawer-open {
    width: calc(100vw - 340px);
  }
}

@media (max-width: 768px) {
  .calendar-container {
    padding: 6px 4px;
  }
}

@media (max-width: 380px) {
  .calendar-container {
    padding: 4px 3px;
  }
}
</style>
