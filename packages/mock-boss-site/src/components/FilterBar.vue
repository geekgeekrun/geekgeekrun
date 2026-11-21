<template>
  <div class="filter-condition-inner">
    <div
      class="city-label"
      :class="{ active: !!activeCity }"
      ka="switch_city_dialog_open"
      @click="cityDialogVisible = true"
    >
      <i class="ui-icon-location"></i>
      <span class="cur-city-label">{{ activeCity || '城市' }}</span>
    </div>

    <filter-select
      v-for="filter in filters"
      :key="filter.placeholder"
      :placeholder="filter.placeholder"
      :options="filter.options"
      ref="filterSelects"
      @change="$emit('change')"
    />

    <a class="clear-search-btn" ka="empty-filter" href="javascript:;" @click.prevent="clearAll">清空</a>

    <city-select-dialog
      v-if="cityDialogVisible"
      @select="onCitySelected"
      @close="cityDialogVisible = false"
    />
  </div>
</template>

<script>
import FilterSelect from './FilterSelect.vue'
import CitySelectDialog from './CitySelectDialog.vue'

const SALARY_OPTIONS = [
  { label: '不限', value: 0, ka: 'sel-job-rec-salary-0' },
  { label: '3K以下', value: 402, ka: 'sel-job-rec-salary-402' },
  { label: '3-5K', value: 403, ka: 'sel-job-rec-salary-403' },
  { label: '5-10K', value: 404, ka: 'sel-job-rec-salary-404' },
  { label: '10-20K', value: 405, ka: 'sel-job-rec-salary-405' },
  { label: '20-50K', value: 406, ka: 'sel-job-rec-salary-406' },
  { label: '50K以上', value: 407, ka: 'sel-job-rec-salary-407' }
]

const EXPERIENCE_OPTIONS = [
  { label: '不限', value: 0, ka: 'sel-job-rec-exp-0' },
  { label: '在校生', value: 108, ka: 'sel-job-rec-exp-108' },
  { label: '应届生', value: 102, ka: 'sel-job-rec-exp-102' },
  { label: '经验不限', value: 101, ka: 'sel-job-rec-exp-101' },
  { label: '1年以内', value: 103, ka: 'sel-job-rec-exp-103' },
  { label: '1-3年', value: 104, ka: 'sel-job-rec-exp-104' },
  { label: '3-5年', value: 105, ka: 'sel-job-rec-exp-105' },
  { label: '5-10年', value: 106, ka: 'sel-job-rec-exp-106' },
  { label: '10年以上', value: 107, ka: 'sel-job-rec-exp-107' }
]

const DEGREE_OPTIONS = [
  { label: '不限', value: 0, ka: 'sel-job-rec-degree-0' },
  { label: '初中及以下', value: 209, ka: 'sel-job-rec-degree-209' },
  { label: '中专/中技', value: 208, ka: 'sel-job-rec-degree-208' },
  { label: '高中', value: 206, ka: 'sel-job-rec-degree-206' },
  { label: '大专', value: 202, ka: 'sel-job-rec-degree-202' },
  { label: '本科', value: 203, ka: 'sel-job-rec-degree-203' },
  { label: '硕士', value: 204, ka: 'sel-job-rec-degree-204' },
  { label: '博士', value: 205, ka: 'sel-job-rec-degree-205' }
]

const INDUSTRY_OPTIONS = [
  { label: '不限', value: 0, ka: 'sel-industry-0' }
]

const SCALE_OPTIONS = [
  { label: '不限', value: 0, ka: 'sel-job-rec-scale-0' },
  { label: '0-20人', value: 301, ka: 'sel-job-rec-scale-301' },
  { label: '20-99人', value: 302, ka: 'sel-job-rec-scale-302' },
  { label: '100-499人', value: 303, ka: 'sel-job-rec-scale-303' },
  { label: '500-999人', value: 304, ka: 'sel-job-rec-scale-304' },
  { label: '1000-9999人', value: 305, ka: 'sel-job-rec-scale-305' },
  { label: '10000人以上', value: 306, ka: 'sel-job-rec-scale-306' }
]

export default {
  name: 'FilterBar',
  components: { FilterSelect, CitySelectDialog },
  data() {
    return {
      activeCity: '',
      cityDialogVisible: false,
      filters: [
        { placeholder: '薪资待遇', options: SALARY_OPTIONS },
        { placeholder: '工作经验', options: EXPERIENCE_OPTIONS },
        { placeholder: '学历要求', options: DEGREE_OPTIONS },
        { placeholder: '公司行业', options: INDUSTRY_OPTIONS },
        { placeholder: '公司规模', options: SCALE_OPTIONS }
      ]
    }
  },
  methods: {
    onCitySelected(city) {
      this.activeCity = city
      this.cityDialogVisible = false
      this.$emit('change')
    },
    clearAll() {
      this.activeCity = ''
      this.cityDialogVisible = false
      this.$refs.filterSelects?.forEach((it) => it.clear())
      this.$emit('change')
    }
  }
}
</script>
