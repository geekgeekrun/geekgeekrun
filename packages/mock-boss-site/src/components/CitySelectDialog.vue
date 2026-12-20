<template>
  <div class="city-select-dialog">
    <div class="dialog-mask" @click="$emit('close')"></div>
    <div class="dialog-panel">
      <div class="dialog-header">
        <h3>请选择城市</h3>
        <span class="dialog-close" @click="$emit('close')">×</span>
      </div>
      <div class="dialog-body city-select-wrapper">
        <div class="city-group">
          <span class="city-group-label">热门城市</span>
          <ul class="city-list-hot">
            <li v-for="city in hotCities" :key="city" @click="choose(city)">{{ city }}</li>
          </ul>
        </div>
        <div class="city-group">
          <span class="city-group-label">按字母</span>
          <ul class="city-char-list">
            <li v-for="letter in letters" :key="letter">{{ letter }}</li>
          </ul>
          <div class="list-select-list">
            <a v-for="city in allCities" :key="city" href="javascript:;" @click.prevent="choose(city)">{{ city }}</a>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
const HOT_CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '南京', '武汉', '西安', '苏州', '天津', '重庆', '长沙', '郑州', '青岛']

export default {
  name: 'CitySelectDialog',
  data() {
    return {
      hotCities: HOT_CITIES,
      allCities: HOT_CITIES,
      letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
    }
  },
  methods: {
    choose(city) {
      this.$emit('select', city)
    }
  }
}
</script>
