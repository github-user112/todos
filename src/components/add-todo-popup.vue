<template>
  <Transition name="popup">
    <div
      class="add-todo-popup todo-form-popup"
      @click.self="$emit('close')"
    >
      <div class="popup-card">
        <div class="drag-bar"></div>

        <div class="popup-header">
          <h2>{{ initialTodo ? t('编辑待办') : t('添加待办') }}</h2>
          <button class="close-btn" @click="$emit('close')">✕</button>
        </div>

        <!-- 锚点日期：重复待办的「哪天/周几/几号」在这里改 -->
        <div class="date-section">
          <div class="date-row">
            <button
              class="date-step"
              :aria-label="t('前一天')"
              @click="stepDay(-1)"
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
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <input
              type="date"
              class="date-main-input"
              :value="anchorDate"
              :aria-label="t('日期')"
              @change="onDateInput($event.target.value)"
            />
            <button
              class="date-step"
              :aria-label="t('后一天')"
              @click="stepDay(1)"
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
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>
          <p v-if="anchorSummary" class="date-summary">{{ anchorSummary }}</p>
          <p v-if="anchorError" class="date-error">{{ anchorError }}</p>
          <p v-else-if="anchorAdjusted" class="date-hint">
            {{
              tf('已自动调整到 {date}（重复待办不能早于今天）', {
                date: anchorDate,
              })
            }}
          </p>
        </div>

        <input
          ref="inputRef"
          type="text"
          :value="todoText"
          @input="$emit('update:todoText', $event.target.value)"
          :placeholder="t('输入待办事项...')"
          class="todo-input"
          @keydown.enter="handleSave"
          enterkeyhint="done"
        />

        <!-- 自然语言填充：从这句话里认出日期/时间/重复，剩下的当正文 -->
        <div class="nl-row">
          <button type="button" class="nl-fill-btn" @click="applySmartFill">
            ✨ {{ t('智能填充') }}
          </button>
          <span v-if="nlMatched.length" class="nl-chips">
            <span v-for="(chip, i) in nlMatched" :key="i" class="nl-chip">{{
              chip
            }}</span>
          </span>
        </div>
        <p v-if="nlTried && !nlMatched.length" class="nl-hint">
          {{ t('没有识别到日期、时间或重复规则') }}
        </p>
        <p v-if="nlUnrecognized.length" class="nl-warn">
          {{ tf('未能识别：{items}', { items: nlUnrecognized.join('、') }) }}
        </p>

        <div class="repeat-section">
          <label class="section-label">{{ t('🔄 重复') }}</label>
          <div class="repeat-chips">
            <button
              v-for="opt in repeatOptions"
              :key="opt.value"
              :class="['repeat-chip', { active: todoRepeat === opt.value }]"
              @click="updateRepeatType(opt.value)"
            >
              {{ t(opt.label) }}
            </button>
          </div>

          <div v-if="todoRepeat !== 'none'" class="interval-row">
            <span class="interval-prefix">{{ t('每') }}</span>
            <input
              type="number"
              inputmode="numeric"
              pattern="[0-9]*"
              v-model.number="intervals[todoRepeat]"
              :min="1"
              :max="INTERVAL_LIMITS[todoRepeat]?.max"
              class="interval-input"
              @blur="validateInterval(todoRepeat)"
            />
            <span class="interval-suffix">{{
              t(INTERVAL_LIMITS[todoRepeat]?.unit)
            }}</span>
            <span class="interval-hint"
              >{{ INTERVAL_LIMITS[todoRepeat]?.min }}-{{
                INTERVAL_LIMITS[todoRepeat]?.max
              }}{{ t(INTERVAL_LIMITS[todoRepeat]?.unit) }}</span
            >
          </div>

          <!-- 每周：选星期几（「每周五」改成「每周日」就点这里） -->
          <div v-if="todoRepeat === 'weekly'" class="anchor-row">
            <span class="interval-prefix">{{ t('星期') }}</span>
            <div class="anchor-chips">
              <button
                v-for="wd in WEEKDAYS"
                :key="wd.value"
                :class="['repeat-chip', { active: anchorWeekday === wd.value }]"
                @click="pickWeekday(wd.value)"
              >
                {{ t(wd.label) }}
              </button>
            </div>
          </div>

          <!-- 每月：几号（31 号在 2 月自动按月末） -->
          <div v-if="todoRepeat === 'monthly'" class="anchor-row">
            <span class="interval-prefix">{{ t('几号') }}</span>
            <div class="stepper">
              <button class="stepper-btn" :aria-label="t('前一天')" @click="stepMonthDay(-1)">
                ‹
              </button>
              <span class="stepper-value">{{ anchorDay }}</span>
              <button class="stepper-btn" :aria-label="t('后一天')" @click="stepMonthDay(1)">
                ›
              </button>
            </div>
            <span v-if="monthDayClamped" class="interval-hint">
              {{ tf('该月无 {d} 号，按月末', { d: anchorDay }) }}
            </span>
          </div>

          <!-- 每年：几月 + 几号 -->
          <template v-if="todoRepeat === 'yearly'">
            <div class="anchor-row">
              <span class="interval-prefix">{{ t('几月') }}</span>
              <div class="anchor-chips month-chips">
                <button
                  v-for="m in 12"
                  :key="m"
                  :class="['repeat-chip', { active: anchorMonth === m }]"
                  @click="pickMonth(m)"
                >
                  {{ tMonth(m - 1) }}
                </button>
              </div>
            </div>
            <div class="anchor-row">
              <span class="interval-prefix">{{ t('几号') }}</span>
              <div class="stepper">
                <button class="stepper-btn" :aria-label="t('前一天')" @click="stepYearDay(-1)">
                  ‹
                </button>
                <span class="stepper-value">{{ anchorDay }}</span>
                <button class="stepper-btn" :aria-label="t('后一天')" @click="stepYearDay(1)">
                  ›
                </button>
              </div>
            </div>
          </template>

          <div v-if="todoRepeat !== 'none'" class="interval-row">
            <label class="interval-prefix" for="end-date">{{ t('结束') }}</label>
            <input
              type="date"
              id="end-date"
              v-model="endDate"
              class="interval-input date-input"
            />
            <span class="interval-hint">{{ t('可选') }}</span>
          </div>

          <div class="holiday-section">
            <label class="section-label">{{ t('⛔ 避开节假日') }}</label>
            <label class="switch-label">
              <input
                type="checkbox"
                v-model="skipHolidays"
                class="holiday-switch"
              />
              <span class="switch-slider"></span>
              <span class="switch-text">{{
                skipHolidays ? t('已开启') : t('未开启')
              }}</span>
            </label>
            <p v-if="skipHolidays" class="holiday-hint">
              {{ t('节假日将自动调整至前一工作日，并提前一天提醒') }}
            </p>
          </div>

          <div class="reminder-section">
            <label class="section-label">{{ t('🔔 提醒') }}</label>
            <div class="time-row" @click="showReminderOptions = true">
              <span class="time-label">{{ t('待办时间') }}</span>
              <input
                type="time"
                v-model="todoTime"
                class="time-input"
                @focus="showReminderOptions = true"
              />
            </div>
            <template v-if="showReminderOptions">
              <div class="reminder-chips">
                <button
                  v-for="opt in reminderOptions"
                  :key="opt.value"
                  :class="['repeat-chip', { active: reminder === opt.value }]"
                  @click="selectReminder(opt.value)"
                >
                  {{ t(opt.label) }}
                </button>
              </div>
              <div v-if="reminder > 0" class="reminder-detail">
                <p class="reminder-hint">
                  {{ tf('将在 {time} 发送提醒通知', { time: computedReminderTime }) }}
                </p>
                <p
                  v-if="notificationPermission === 'denied'"
                  class="reminder-warning"
                >
                  {{ t('⚠️ 浏览器通知已被禁止，请在浏览器设置中允许通知') }}
                </p>
                <p
                  v-else-if="notificationPermission !== 'granted'"
                  class="reminder-action"
                  @click="requestNotifyPermission"
                >
                  {{ t('👆 点击授权浏览器通知') }}
                </p>
              </div>
            </template>
          </div>
        </div>

        <div v-if="todoRepeat !== 'none'" class="preview-section">
          <button
            type="button"
            @click="showPreview = !showPreview"
            class="preview-toggle"
          >
            {{ showPreview ? t('▲ 隐藏预览') : t('▼ 显示未来日期') }}
          </button>
          <RepeatPreview
            v-if="showPreview"
            :showPreview="showPreview"
            :baseDate="anchorDate"
            :repeatType="todoRepeat"
            :repeatInterval="currentInterval"
            :endDate="endDate"
            @close="showPreview = false"
          />
        </div>

        <div class="popup-actions">
          <button class="btn-cancel" @click="$emit('close')">{{ t('取消') }}</button>
          <button class="btn-save" @click="handleSave">{{ t('保存') }}</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, watch } from 'vue';
import { t, tf, tMonth } from '../utils/i18n.js';
import {
  addDaysStr,
  applyAnchorPatch,
  isMonthEndClamped,
  parseLocalDate,
  stepDateStr,
  todayStr,
  validateAnchor,
} from '../utils/repeatAnchor.js';
import { parseTodoInput } from '../utils/nlParse.js';
import RepeatPreview from './RepeatPreview.vue';

const props = defineProps({
  todoText: { type: String, required: true },
  todoRepeat: { type: String, required: true },
  selectedDate: { type: String, default: '' },
  // 编辑模式：传入要修改的待办，用于回填重复/提醒等设置
  initialTodo: { type: Object, default: null },
});

const emit = defineEmits([
  'update:todoText',
  'update:todoRepeat',
  'save',
  'close',
]);

const inputRef = ref(null);
const showPreview = ref(false);
// 智能填充的反馈：识别到的片段 / 没认出来的残渣
const nlMatched = ref([]);
const nlUnrecognized = ref([]);
const nlTried = ref(false);
// 锚点日期：编辑重复待办时改它 = 改「哪天/周几/几号」。
// 用户没动过就不做下限收敛，保留历史待办本来的日期（可能早于今天）。
const anchorDate = ref(props.initialTodo?.date || props.selectedDate || todayStr());
const anchorAdjusted = ref(false);

/** 每周的星期 chip（0=周日） */
const WEEKDAYS = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 0, label: '日' },
];

const anchorDateObj = computed(() => parseLocalDate(anchorDate.value));
const anchorWeekday = computed(() => anchorDateObj.value?.getDay() ?? -1);
const anchorDay = computed(() => anchorDateObj.value?.getDate() ?? 1);
const anchorMonth = computed(() => (anchorDateObj.value?.getMonth() ?? 0) + 1);
const monthDayClamped = computed(() =>
  props.todoRepeat === 'monthly' ? isMonthEndClamped(anchorDate.value, anchorDay.value) : false,
);

/** 一句话说明当前规则，所见即所得 */
const anchorSummary = computed(() => {
  const interval = currentInterval.value;
  const wdLabel = WEEKDAYS.find((w) => w.value === anchorWeekday.value)?.label ?? '';
  switch (props.todoRepeat) {
    case 'daily':
      return t('每天执行，日期只作为起始日');
    case 'weekly':
      return interval > 1
        ? tf('每 {n} 周的{wd}执行', { n: interval, wd: t(wdLabel) })
        : tf('每周{wd}执行', { wd: t(wdLabel) });
    case 'monthly':
      return interval > 1
        ? tf('每 {n} 个月的 {d} 号', { n: interval, d: anchorDay.value })
        : tf('每月 {d} 号', { d: anchorDay.value });
    case 'yearly':
      return tf('每年 {m} 月 {d} 日', { m: anchorMonth.value, d: anchorDay.value });
    default:
      return t('仅这一天执行');
  }
});

/** 重复待办的锚点不能早于今天；不重复待办不受限 */
const anchorLimit = computed(() =>
  props.todoRepeat === 'none' ? '' : todayStr(),
);

const anchorCheck = computed(() =>
  validateAnchor(anchorDate.value, {
    endDate: endDate.value,
    repeatType: props.todoRepeat,
    minDate: anchorLimit.value,
  }),
);

const ANCHOR_ERROR_TEXT = {
  INVALID_DATE: '日期无效',
  END_BEFORE_START: '结束日期不能早于开始日期',
  BEFORE_TODAY: '重复待办的日期不能早于今天',
};

const anchorError = computed(() =>
  anchorCheck.value.valid
    ? ''
    : t(ANCHOR_ERROR_TEXT[anchorCheck.value.code] || '日期无效'),
);

/**
 * 套用补丁并按重复类型收敛下限；返回是否被自动调整过。
 * repeatType 可覆盖：智能填充时 props 还没刷新，直接用解析结果判断。
 */
const setAnchor = (patch, repeatType = props.todoRepeat) => {
  const limit = repeatType === 'none' ? '' : todayStr();
  const raw = applyAnchorPatch(anchorDate.value, patch, { repeatType: 'none' });
  const next = applyAnchorPatch(anchorDate.value, patch, {
    repeatType,
    minDate: limit,
  });
  anchorAdjusted.value = next !== raw;
  anchorDate.value = next;
};

const onDateInput = (value) => {
  if (!value) return;
  setAnchor({ dateStr: value });
};

const stepDay = (delta) => {
  const raw = addDaysStr(anchorDate.value, delta);
  if (!raw) return;
  anchorDate.value = stepDateStr(anchorDate.value, delta, { minDate: anchorLimit.value });
  anchorAdjusted.value = anchorDate.value !== raw;
};

const pickWeekday = (weekday) => setAnchor({ weekday });

const stepMonthDay = (delta) => {
  const day = Math.min(31, Math.max(1, anchorDay.value + delta));
  setAnchor({ monthDay: day });
};

const pickMonth = (month) => setAnchor({ month });

const stepYearDay = (delta) => {
  const day = Math.min(31, Math.max(1, anchorDay.value + delta));
  setAnchor({ day });
};
const endDate = ref('');
const skipHolidays = ref(true);
const reminder = ref(0);
const todoTime = ref('09:00');
const showReminderOptions = ref(false);
const intervals = ref({ daily: 1, weekly: 1, monthly: 1, yearly: 1 });
const notificationPermission = ref(
  'Notification' in window ? Notification.permission : 'denied',
);

const reminderOptions = [
  { value: 0, label: '不提醒' },
  { value: 5, label: '5分钟前' },
  { value: 10, label: '10分钟前' },
  { value: 15, label: '15分钟前' },
  { value: 30, label: '30分钟前' },
  { value: 60, label: '1小时前' },
  { value: 120, label: '2小时前' },
  { value: 1440, label: '1天前' },
  { value: 2880, label: '2天前' },
  { value: 4320, label: '3天前' },
  { value: 10080, label: '1周前' },
];

const computedReminderTime = computed(() => {
  if (reminder.value === 0 || !todoTime.value) return '';
  const [h, m] = todoTime.value.split(':').map(Number);
  const totalMinutes = h * 60 + m - reminder.value;
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setMinutes(totalMinutes);

  const isPreviousDay = totalMinutes < 0;
  const displayHours = (date.getHours() + 24) % 24;
  const displayMinutes = date.getMinutes();
  const timeStr = `${String(displayHours).padStart(2, '0')}:${String(displayMinutes).padStart(2, '0')}`;

  if (isPreviousDay) {
    return tf('前一天 {time}', { time: timeStr });
  }
  return timeStr;
});

const selectReminder = (value) => {
  reminder.value = value;
  if (value > 0 && notificationPermission.value !== 'granted') {
    requestNotifyPermission();
  }
};

const requestNotifyPermission = async () => {
  if (!('Notification' in window)) return;
  const result = await Notification.requestPermission();
  notificationPermission.value = result;
};

/**
 * 智能填充：解析输入框里的自然语言，把结果写回各控件。
 * 只填识别到的字段，不猜歧义；正文剥离后回写输入框。
 */
const applySmartFill = () => {
  const raw = props.todoText || '';
  if (!raw.trim()) return;

  const parsed = parseTodoInput(raw, { today: todayStr() });
  nlTried.value = true;
  nlMatched.value = parsed.matched.map((m) => m.raw);
  nlUnrecognized.value = parsed.unrecognized;

  if (parsed.text && parsed.text !== raw) {
    emit('update:todoText', parsed.text);
  }

  if (parsed.repeatType) {
    emit('update:todoRepeat', parsed.repeatType);
    if (parsed.repeatInterval) {
      intervals.value[parsed.repeatType] = parsed.repeatInterval;
    }
  }
  if (parsed.date) {
    setAnchor({ dateStr: parsed.date }, parsed.repeatType || props.todoRepeat);
  }
  if (parsed.time) todoTime.value = parsed.time;
  if (parsed.reminder != null) {
    reminder.value = parsed.reminder;
    showReminderOptions.value = true;
  }
  if (parsed.skipHolidays != null) skipHolidays.value = parsed.skipHolidays;
};

// 编辑模式：回填已有待办的重复/结束/节假日/提醒设置
const applyInitialTodo = () => {
  const todo = props.initialTodo;
  if (!todo) return;

  const repeat = todo.repeat_type || 'none';
  if (repeat !== 'none' && todo.repeat_interval) {
    intervals.value[repeat] = todo.repeat_interval;
  }
  endDate.value =
    !todo.end_date || todo.end_date === '2039-12-31' ? '' : todo.end_date;
  skipHolidays.value = !!todo.skip_holidays;
  reminder.value = Number(todo.reminder) || 0;
  todoTime.value = todo.todo_time || '09:00';
  showReminderOptions.value = reminder.value > 0;
};

const resetForm = () => {
  skipHolidays.value = false;
  endDate.value = '';
  showPreview.value = false;
  reminder.value = 0;
  todoTime.value = '09:00';
  showReminderOptions.value = false;
  nlMatched.value = [];
  nlUnrecognized.value = [];
  nlTried.value = false;
  anchorDate.value = props.initialTodo?.date || props.selectedDate || todayStr();
  anchorAdjusted.value = false;
  applyInitialTodo();
};

// 组件随弹窗挂载，setup 时即回填
applyInitialTodo();

const handleSave = () => {
  if (!props.todoText?.trim()) return;
  if (props.todoRepeat !== 'none') validateInterval(props.todoRepeat);
  if (!anchorCheck.value.valid) return; // 界面已提示具体原因
  emit('save', {
    repeatType: props.todoRepeat,
    repeatInterval: currentInterval.value,
    endDate: endDate.value || undefined,
    skipHolidays: skipHolidays.value,
    reminder: reminder.value,
    todoTime: todoTime.value,
    date: anchorDate.value,
  });
  resetForm();
};

watch(
  () => props.selectedDate,
  () => {
    resetForm();
  },
);

const INTERVAL_LIMITS = {
  daily: { min: 1, max: 3650, unit: '天' },
  weekly: { min: 1, max: 520, unit: '周' },
  monthly: { min: 1, max: 120, unit: '个月' },
  yearly: { min: 1, max: 100, unit: '年' },
};

const repeatOptions = [
  { value: 'none', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'yearly', label: '每年' },
];

const currentInterval = computed(() =>
  props.todoRepeat === 'none' ? 1 : intervals.value[props.todoRepeat],
);

const updateRepeatType = (type) => {
  emit('update:todoRepeat', type);
  showPreview.value = false;
};

const validateInterval = (type) => {
  const limit = INTERVAL_LIMITS[type];
  if (intervals.value[type] < limit.min) intervals.value[type] = limit.min;
  if (intervals.value[type] > limit.max) intervals.value[type] = limit.max;
};

onMounted(() => {
  nextTick(() => inputRef.value?.focus());
});
</script>

<style scoped>
.holiday-section {
  margin: 10px 0 0;
  padding: 10px 12px;
  background: var(--hover-color);
  border-radius: 10px;
}

.switch-label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.holiday-switch {
  display: none;
}

.switch-slider {
  position: relative;
  width: 40px;
  height: 22px;
  background: var(--border-color);
  border-radius: 11px;
  transition: background 0.3s;
  flex-shrink: 0;
}

.switch-slider::before {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  background: white;
  border-radius: 50%;
  transition: transform 0.3s;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}

.holiday-switch:checked + .switch-slider {
  background: var(--primary-color);
}

.holiday-switch:checked + .switch-slider::before {
  transform: translateX(18px);
}

.switch-text {
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.holiday-hint {
  margin: 6px 0 0;
  font-size: 0.72rem;
  color: var(--other-month-text);
}

.reminder-section {
  margin: 10px 0 0;
  padding: 10px 12px;
  background: var(--hover-color);
  border-radius: 10px;
}

.time-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.time-label {
  font-size: 0.78rem;
  color: var(--text-secondary);
  font-weight: 500;
  flex-shrink: 0;
}

.time-input {
  padding: 6px 10px;
  border: 1.5px solid var(--border-color);
  border-radius: 8px;
  font-size: 0.85rem;
  background: var(--card-background);
  color: var(--text-primary);
  -webkit-appearance: none;
}

.time-input:focus {
  outline: none;
  border-color: var(--form-input-focus-border);
  box-shadow: 0 0 0 3px var(--form-input-focus-shadow);
}

.reminder-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.reminder-detail {
  margin-top: 6px;
}

.reminder-hint {
  margin: 0;
  font-size: 0.72rem;
  color: var(--other-month-text);
}

.reminder-warning {
  margin: 4px 0 0;
  font-size: 0.72rem;
  color: var(--danger-color);
  font-weight: 500;
}

.reminder-action {
  margin: 4px 0 0;
  font-size: 0.75rem;
  color: var(--primary-color);
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.reminder-action:active {
  opacity: 0.7;
}

.add-todo-popup {
  position: fixed;
  inset: 0;
  background: rgba(23, 28, 45, 0.45);
  backdrop-filter: blur(6px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
  padding: 16px;
}

.popup-card {
  background: var(--card-background);
  border-radius: 16px;
  width: 100%;
  max-width: 420px;
  max-height: 85vh;
  overflow-y: auto;
  box-shadow: var(--shadow-xl);
  border: 1px solid var(--border-color);
  -webkit-overflow-scrolling: touch;
}

.drag-bar {
  display: none;
  width: 36px;
  height: 4px;
  border-radius: 2px;
  background: var(--border-color);
  margin: 8px auto 0;
}

.popup-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18px 18px 0;
}
.popup-header h2 {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-primary);
}

.close-btn {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  font-size: 1rem;
  -webkit-tap-highlight-color: transparent;
}
.close-btn:active {
  background: var(--hover-color);
}

/* ---- 锚点日期：前后一天 + 日期输入 + 规则说明 ---- */
.date-section {
  margin: 10px 18px 0;
}
.date-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.date-step {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 38px;
  flex-shrink: 0;
  border: 1.5px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-background);
  color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease, transform 0.1s ease;
  -webkit-tap-highlight-color: transparent;
}
.date-step:hover {
  background: var(--hover-color);
  color: var(--primary-color);
}
.date-step:active {
  transform: scale(0.92);
}
.date-main-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 8px 10px;
  border: 1.5px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-background);
  color: var(--text-primary);
  font-size: 0.88rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.date-main-input:focus {
  outline: none;
  border-color: var(--form-input-focus-border);
  box-shadow: 0 0 0 3px var(--form-input-focus-shadow);
}
.date-summary {
  margin: 7px 2px 0;
  font-size: 0.76rem;
  color: var(--primary-color);
  font-weight: 600;
}
.date-hint {
  margin: 4px 2px 0;
  font-size: 0.72rem;
  color: var(--other-month-text);
}
.date-error {
  margin: 4px 2px 0;
  font-size: 0.74rem;
  color: var(--danger-color);
  font-weight: 600;
}

/* ---- 语义化锚点选择：星期 chip / 月 chip / 日号步进器 ---- */
.anchor-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.anchor-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.anchor-chips .repeat-chip {
  min-width: 32px;
  text-align: center;
}
.month-chips .repeat-chip {
  min-width: 40px;
  padding: 7px 6px;
}
.stepper {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1.5px solid var(--border-color);
  border-radius: 10px;
  background: var(--card-background);
}
.stepper-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  color: var(--text-secondary);
  font-size: 0.95rem;
  line-height: 1;
  transition: background 0.15s ease, color 0.15s ease;
}
.stepper-btn:hover {
  background: var(--hover-color);
  color: var(--primary-color);
}
.stepper-value {
  min-width: 34px;
  text-align: center;
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.todo-input {
  display: block;
  width: calc(100% - 36px);
  margin: 14px 18px;
  padding: 12px 14px;
  border: 1px solid var(--form-input-border);
  border-radius: 12px;
  font-size: 0.95rem;
  background: var(--card-background);
  color: var(--text-primary);
  -webkit-appearance: none;
}
.todo-input:focus {
  outline: none;
  border-color: var(--form-input-focus-border);
  box-shadow: 0 0 0 3px var(--form-input-focus-shadow);
}
.todo-input::placeholder {
  color: var(--other-month-text);
}

/* ---- 智能填充：按钮 + 识别片段 + 未识别提示 ---- */
.nl-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: -6px 18px 12px;
}
.nl-fill-btn {
  padding: 6px 11px;
  border: 1.5px dashed var(--border-color);
  border-radius: 16px;
  background: var(--card-background);
  color: var(--primary-color);
  font-size: 0.76rem;
  font-weight: 600;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.15s ease, transform 0.1s ease;
}
.nl-fill-btn:hover {
  background: var(--hover-color);
}
.nl-fill-btn:active {
  transform: scale(0.95);
}
.nl-chips {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
.nl-chip {
  padding: 3px 8px;
  border-radius: 10px;
  background: var(--hover-color);
  color: var(--text-secondary);
  font-size: 0.7rem;
}
.nl-hint,
.nl-warn {
  margin: -6px 18px 10px;
  font-size: 0.7rem;
  color: var(--other-month-text);
}
.nl-warn {
  color: var(--warning-color);
}

.repeat-section {
  margin: 0 18px 14px;
  padding: 12px;
  background: var(--hover-color);
  border-radius: 10px;
}
.section-label {
  display: block;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}

.repeat-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.repeat-chip {
  padding: 7px 12px;
  border-radius: 18px;
  border: 1.5px solid var(--border-color);
  background: var(--card-background);
  color: var(--text-secondary);
  font-size: 0.78rem;
  font-weight: 500;
  -webkit-tap-highlight-color: transparent;
}
.repeat-chip:active {
  transform: scale(0.95);
}
.repeat-chip.active {
  background: var(--primary-color);
  border-color: var(--primary-color);
  color: white;
  font-weight: 600;
}

.interval-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.interval-prefix {
  font-size: 0.82rem;
  color: var(--text-secondary);
  font-weight: 500;
  min-width: 26px;
}
.interval-input {
  width: 58px;
  padding: 7px 8px;
  border: 1.5px solid var(--border-color);
  border-radius: 8px;
  text-align: center;
  font-size: 0.85rem;
  background: var(--card-background);
  color: var(--text-primary);
  -webkit-appearance: none;
}
.interval-input:focus {
  outline: none;
  border-color: var(--form-input-focus-border);
  box-shadow: 0 0 0 3px var(--form-input-focus-shadow);
}
.date-input {
  width: auto;
  flex: 1;
}
.interval-suffix {
  font-size: 0.82rem;
  color: var(--text-secondary);
}
.interval-hint {
  font-size: 0.7rem;
  color: var(--other-month-text);
  margin-left: auto;
}

.preview-section {
  margin: 0 18px 14px;
}
.preview-toggle {
  width: 100%;
  padding: 9px;
  background: var(--preview-bg);
  border: 1px solid var(--preview-border);
  border-radius: 8px;
  color: var(--preview-text);
  font-size: 0.8rem;
  -webkit-tap-highlight-color: transparent;
}
.preview-toggle:active {
  background: var(--preview-hover-bg);
}

.popup-actions {
  display: flex;
  gap: 8px;
  padding: 0 18px 18px;
}
.btn-cancel,
.btn-save {
  flex: 1;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 0.9rem;
  font-weight: 600;
  -webkit-tap-highlight-color: transparent;
}
.btn-cancel {
  background: var(--button-secondary-bg);
  color: var(--text-secondary);
  border: 1px solid var(--border-color);
}
.btn-cancel:active {
  background: var(--button-secondary-hover-bg);
}
.btn-save {
  background: var(--button-primary-bg);
  color: #fff;
  box-shadow: 0 3px 10px -3px var(--form-input-focus-shadow);
  transition: background 0.15s ease, transform 0.1s ease;
}
.btn-save:hover {
  background: var(--button-primary-hover-bg);
}
.btn-save:active {
  background: var(--button-primary-hover-bg);
  transform: scale(0.97);
}

.popup-enter-active {
  transition: opacity 0.25s ease;
}
.popup-enter-active .popup-card {
  transition:
    transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.25s ease;
}
.popup-leave-active {
  transition: opacity 0.2s ease;
}
.popup-leave-active .popup-card {
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
}
.popup-enter-from {
  opacity: 0;
}
.popup-enter-from .popup-card {
  transform: scale(0.95) translateY(10px);
  opacity: 0;
}
.popup-leave-to {
  opacity: 0;
}
.popup-leave-to .popup-card {
  transform: scale(0.95);
  opacity: 0;
}

@media (max-width: 768px) {
  .add-todo-popup {
    align-items: flex-end;
    padding: 0;
  }
  .popup-card {
    max-height: 92vh;
    max-height: 92dvh;
    border-radius: 18px 18px 0 0;
    max-width: 100%;
    width: 100%;
  }
  .drag-bar {
    display: block;
  }
  .popup-header {
    padding: 10px 16px 0;
  }
  .popup-header h2 {
    font-size: 1.05rem;
  }
  .date-section {
    margin: 8px 16px 0;
  }
  .date-step {
    width: 40px;
    height: 42px;
  }
  .date-main-input {
    height: 42px;
    font-size: 0.95rem;
  }
  .anchor-chips .repeat-chip {
    min-width: 38px;
  }
  .month-chips .repeat-chip {
    min-width: 44px;
  }
  .stepper-btn {
    width: 34px;
    height: 34px;
  }
  .todo-input {
    width: calc(100% - 32px);
    margin: 12px 16px;
    padding: 14px 14px;
    font-size: 1rem;
  }
  .nl-row,
  .nl-hint,
  .nl-warn {
    margin-left: 16px;
    margin-right: 16px;
  }
  .nl-fill-btn {
    min-height: 34px;
  }
  .repeat-section {
    margin: 0 16px 10px;
    padding: 10px;
  }
  .repeat-chip {
    padding: 8px 12px;
    font-size: 0.78rem;
    min-height: 36px;
  }
  .preview-section {
    margin: 0 16px 10px;
  }
  .preview-toggle {
    min-height: 44px;
  }
  .popup-actions {
    padding: 0 16px 14px;
    padding-bottom: max(14px, env(safe-area-inset-bottom));
    gap: 10px;
  }
  .btn-cancel,
  .btn-save {
    padding: 14px 14px;
    font-size: 0.95rem;
    min-height: 48px;
  }
}

@media (max-width: 380px) {
  .popup-card {
    max-height: 95vh;
    max-height: 95dvh;
  }
  .repeat-chips {
    gap: 4px;
  }
  .repeat-chip {
    padding: 7px 10px;
    font-size: 0.75rem;
    min-height: 34px;
  }
  .interval-input {
    width: 54px;
    padding: 8px 8px;
    font-size: 0.85rem;
    min-height: 36px;
  }
  .interval-prefix,
  .interval-suffix {
    font-size: 0.82rem;
  }
}
</style>
