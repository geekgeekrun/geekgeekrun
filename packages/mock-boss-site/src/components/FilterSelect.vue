<template>
  <div
    class="condition-filter-select"
    :class="{ 'is-select': selected.length > 0 }"
    :data-placeholder="placeholder"
  >
    <div class="current-select">
      <span class="placeholder-text">{{ displayText }}</span>
    </div>
    <div class="filter-select-dropdown">
      <ul>
        <li
          v-for="option in options"
          :key="option.ka"
          :ka="option.ka"
          :class="{ active: selected.includes(option.value) }"
          @click="toggle(option)"
        >
          {{ option.label }}<i class="ui-icon-check"></i>
        </li>
      </ul>
    </div>
  </div>
</template>

<script>
export default {
  name: 'FilterSelect',
  props: {
    // 自动化脚本按 placeholder 查找下拉组件，不能改名
    placeholder: {
      type: String,
      required: true
    },
    options: {
      type: Array,
      default: () => []
    }
  },
  data() {
    return {
      selected: []
    }
  },
  computed: {
    displayText() {
      if (!this.selected.length) return this.placeholder
      return this.options
        .filter((it) => this.selected.includes(it.value))
        .map((it) => it.label)
        .join('、')
    }
  },
  methods: {
    toggle(option) {
      const index = this.selected.indexOf(option.value)
      if (index >= 0) {
        this.selected.splice(index, 1)
      } else {
        this.selected.push(option.value)
      }
      this.$emit('change', this.selected.slice())
    },
    clear() {
      this.selected = []
    }
  }
}
</script>
