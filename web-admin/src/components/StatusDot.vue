<template>
  <span class="status-dot-wrap" :class="[`tone-${tone}`, { subtle }]">
    <i class="status-dot" :class="`tone-${tone}`" :style="{ backgroundColor: dotColor }"></i>
    <span class="status-dot-label">{{ label }}</span>
  </span>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  tone: { type: String, default: 'neutral' }, // neutral / info / success / warning / error
  label: { type: String, default: '' },
  pulse: { type: Boolean, default: false },
  subtle: { type: Boolean, default: false },
})

const COLORS = {
  neutral: 'var(--t-text-3)',
  info: 'var(--t-accent)',
  success: 'var(--t-success)',
  warning: 'var(--t-warning)',
  error: 'var(--t-danger)',
}

const dotColor = computed(() => COLORS[props.tone] || COLORS.neutral)
</script>

<style lang="scss" scoped>
.status-dot-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px 3px 8px;
  border-radius: var(--t-radius-full);
  font-size: var(--t-fs-xs);
  font-weight: 500;
  line-height: 1.35;
  white-space: nowrap;
  background: var(--t-bg-alt);
  color: var(--t-text-2);
  border: 1px solid transparent;

  &.subtle {
    padding: 2px 9px 2px 7px;
  }

  &.tone-success {
    background: color-mix(in srgb, var(--t-success) 11%, transparent);
    color: var(--t-success-text);
  }

  &.tone-warning {
    background: color-mix(in srgb, var(--t-warning) 13%, transparent);
    color: var(--t-warning-text);
  }

  &.tone-error {
    background: color-mix(in srgb, var(--t-danger) 11%, transparent);
    color: var(--t-danger-text);
  }

  &.tone-info {
    background: var(--t-accent-bg);
    color: var(--t-accent-text);
  }

  &.tone-neutral {
    background: var(--t-bg-alt);
    color: var(--t-text-2);
  }
}

.status-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}
</style>
