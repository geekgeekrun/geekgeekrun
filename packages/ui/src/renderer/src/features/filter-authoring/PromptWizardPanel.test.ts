import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessage } from 'element-plus'
import PromptWizardPanel from './PromptWizardPanel.vue'
import { NOT_SUIT_CONFIG_DEFAULTS } from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

/** 城市选择器是现成组件（自带大弹窗），这里只验证向导确实用了它并接上 v-model。 */
const CityChooserStub = {
  name: 'CityChooser',
  // 与真实组件一致：multiple 是 Boolean 属性（模板里写裸的 multiple 才会是 true）
  props: { modelValue: { type: Array, default: null }, multiple: { type: Boolean, default: true } },
  emits: ['update:modelValue'],
  template:
    '<div class="city-chooser-stub"><slot :model-value="modelValue" :show-dialog="() => {}" :clear-value="() => $emit(\'update:modelValue\', [])" /></div>'
}

function mountWizard(props: Record<string, unknown> = {}) {
  return mount(PromptWizardPanel, {
    props: { showCompanyDescription: true, ...props },
    global: {
      plugins: [ElementPlus],
      stubs: { CityChooser: CityChooserStub }
    }
  })
}

const button = (wrapper: ReturnType<typeof mountWizard>, text: string) =>
  wrapper.findAll('button').find((it) => it.text() === text)!

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('PromptWizardPanel', () => {
  it('七步：工作地 → 工作经验 → 薪资 → 公司与关键词 → 活跃度 → 不合适处理 → 查看生成结果', async () => {
    const wrapper = mountWizard()
    const vm = wrapper.vm as any
    expect(wrapper.text()).toContain('工作地')
    expect(wrapper.text()).toContain('选择城市')
    expect(wrapper.text()).not.toContain('想找要求几年工作经验的职位')

    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(1)
    expect(wrapper.text()).toContain('想找要求几年工作经验的职位')

    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(2)
    expect(wrapper.text()).toContain('要投递的计薪方式（至少选择一项）')

    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(3)
    expect(wrapper.text()).toContain('期望公司描述')
    expect(wrapper.text()).toContain('职位关键词')

    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(4)
    expect(wrapper.text()).toContain('活跃度')
    expect(button(wrapper, '下一步')).toBeTruthy()

    // 默认勾选全职计薪方式，所以「不合适处理」步骤会出现
    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(5)
    expect(wrapper.text()).toContain('不合适处理')

    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(6)
    expect(wrapper.text()).toContain('生成结果')
    expect(button(wrapper, '完成')).toBeTruthy()

    await button(wrapper, '上一步').trigger('click')
    expect(vm.step).toBe(5)
  })

  it('结果页展示将要生成的 Prompt，返回修改后同步更新', async () => {
    const wrapper = mountWizard()
    const vm = wrapper.vm as any
    vm.state.cities = ['杭州']
    vm.state.keywordsText = '前端'
    vm.step = 6
    await flushPromises()

    const reviewText = () =>
      (wrapper.find('.wizard-review textarea').element as HTMLTextAreaElement).value
    expect(reviewText()).toContain('工作城市：杭州')
    expect(reviewText()).toContain('职位关键词：前端')

    await button(wrapper, '上一步').trigger('click')
    expect(vm.step).toBe(5)
    await button(wrapper, '上一步').trigger('click')
    expect(vm.step).toBe(4)
    vm.state.keywordsText = '后端'
    await button(wrapper, '下一步').trigger('click')
    await button(wrapper, '下一步').trigger('click')
    await flushPromises()
    expect(reviewText()).toContain('职位关键词：后端')
  })

  it('不再有学历；公司只有一个「期望公司描述」，没有单独的屏蔽公司', async () => {
    const wrapper = mountWizard()
    const vm = wrapper.vm as any
    for (let i = 0; i < 4; i += 1) {
      expect(wrapper.text()).not.toContain('学历')
      vm.step += 1
      await flushPromises()
    }
    expect(wrapper.text()).not.toContain('学历')
    vm.step = 3
    await flushPromises()
    expect(wrapper.text()).toContain('期望公司描述')
    expect(wrapper.text()).not.toContain('屏蔽公司')
  })

  it('城市用现成的 CityChooser（多选）并回写', async () => {
    const wrapper = mountWizard()
    const chooser = wrapper.findComponent({ name: 'CityChooser' })
    expect(chooser.exists()).toBe(true)
    expect(chooser.props('multiple')).toBe(true)

    await chooser.vm.$emit('update:modelValue', ['北京', '上海'])
    await flushPromises()
    expect((wrapper.vm as any).state.cities).toEqual(['北京', '上海'])
    expect(wrapper.text()).toContain('北京')
    expect(wrapper.text()).toContain('上海')
  })

  describe('薪资：单位随计算方式切换', () => {
    it('月薪 / 总包使用与配置页相同的分段单选按钮', async () => {
      const wrapper = mountWizard()
      ;(wrapper.vm as any).step = 2
      await flushPromises()
      expect(wrapper.text()).toContain('月薪（K）')
      expect(wrapper.text()).toContain('总包（万元/年）')
      expect(wrapper.findAllComponents({ name: 'ElRadioButton' })).toHaveLength(2)
      // el-checkbox-group 设置了 line-height: 0，单选组必须重置行高
      const radioGroup = wrapper.findComponent({ name: 'ElRadioGroup' })
      expect(radioGroup.exists()).toBe(true)
      expect(radioGroup.classes()).toContain('leading-normal')
    })

    it('单位只在该侧有值时显示，类型 1 为千元 / 万元', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [1]
      await flushPromises()
      const group = wrapper.find('[data-salary-type="1"]')
      expect(group.find('.el-input__suffix').text()).toBe('')

      vm.state.salaryLow = 20
      await flushPromises()
      expect(group.find('.el-input__suffix').text()).toBe('千元')

      vm.state.salaryCalculateWay = 2
      await flushPromises()
      expect(group.find('.el-input__suffix').text()).toBe('万元')
    })

    it('切换计算方式时已填的数字按 12 个月折算（与配置页一致）', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryLow = 25
      vm.state.salaryHigh = 50
      await flushPromises()
      const group = wrapper.findComponent({ name: 'ElRadioGroup' })

      // 月薪 → 总包：K × 12 ÷ 10
      vm.state.salaryCalculateWay = 2
      await group.vm.$emit('change', 2)
      expect(vm.state.salaryLow).toBe(30)
      expect(vm.state.salaryHigh).toBe(60)

      // 总包 → 月薪：万 × 10 ÷ 12
      vm.state.salaryCalculateWay = 1
      await group.vm.$emit('change', 1)
      expect(vm.state.salaryLow).toBe(25)
      expect(vm.state.salaryHigh).toBe(50)
    })

    it('没填的一侧切换后仍是空', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryLow = 20
      await flushPromises()
      const group = wrapper.findComponent({ name: 'ElRadioGroup' })
      vm.state.salaryCalculateWay = 2
      await group.vm.$emit('change', 2)
      expect(vm.state.salaryLow).toBe(24)
      expect(vm.state.salaryHigh).toBeUndefined()
    })

    it('预览句带正确单位', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [1]
      vm.state.salaryLow = 30
      vm.state.salaryHigh = 50
      vm.state.salaryCalculateWay = 2
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：只投递计薪方式为「月薪 K」的职位；薪资范围：年包 30万-50万')
    })

    it('支持日薪类型并写出对应单位', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [4]
      vm.state.salaryDayYuanLow = 1000
      vm.state.salaryDayYuanHigh = 1200
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：只投递计薪方式为「元/天」的职位；薪资范围：1000-1200元/天')
    })

    it.each([
      {
        type: 2,
        label: '元/月',
        lowKey: 'salaryMonthYuanLow',
        highKey: 'salaryMonthYuanHigh',
        low: 10000,
        high: 15000
      },
      {
        type: 3,
        label: '元/周',
        lowKey: 'salaryWeekYuanLow',
        highKey: 'salaryWeekYuanHigh',
        low: 1000,
        high: 1200
      },
      {
        type: 5,
        label: '元/时',
        lowKey: 'salaryHourYuanLow',
        highKey: 'salaryHourYuanHigh',
        low: 100,
        high: 500
      }
    ])('支持$label类型并写出对应单位', async ({ type, label, lowKey, highKey, low, high }) => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [type]
      vm.state[lowKey] = low
      vm.state[highKey] = high
      await flushPromises()
      expect(wrapper.text()).toContain(`将描述为：只投递计薪方式为「${label}」的职位；薪资范围：${low}-${high}${label}`)
    })

    it('多选五种类型时按固定顺序拼接完整范围', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [1, 2, 3, 4, 5]
      vm.state.salaryLow = 20
      vm.state.salaryHigh = 35
      vm.state.salaryMonthYuanLow = 10000
      vm.state.salaryMonthYuanHigh = 15000
      vm.state.salaryWeekYuanLow = 1000
      vm.state.salaryWeekYuanHigh = 1200
      vm.state.salaryDayYuanLow = 1000
      vm.state.salaryDayYuanHigh = 1200
      vm.state.salaryHourYuanLow = 100
      vm.state.salaryHourYuanHigh = 500
      await flushPromises()
      expect(wrapper.text()).toContain(
        '将描述为：只投递计薪方式为「月薪 K、元/月、元/周、元/天、元/时」的职位；薪资范围：' +
          '月薪 20K-35K、10000-15000元/月、1000-1200元/周、' +
          '1000-1200元/天、100-500元/时'
      )
    })

    it('只选元/周并填范围也算有筛选条件，不合适处理步骤可见', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.state.salaryTypeList = [3]
      vm.state.salaryWeekYuanLow = 1000
      vm.state.salaryWeekYuanHigh = 1200
      vm.step = 5
      await flushPromises()
      expect(wrapper.text()).toContain('不合适处理')
      expect(wrapper.text()).toContain('当前职位薪资与期望薪资不匹配时')
    })

    it('不勾选任何计薪方式时薪资摘要为空', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [] // 默认勾选的是全职，先清空
      vm.state.salaryLow = 20
      await flushPromises()
      expect(wrapper.text()).not.toContain('将描述为：')
    })
  })

  describe('工作经验：多选 + 输入年限', () => {
    it('默认不勾选「不筛选」，也没有选中任何经验类型，摘要为不筛选', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      await flushPromises()
      expect(vm.state.expNoFilter).toBe(false)
      expect(vm.state.expKinds).toEqual([])
      expect(wrapper.text()).toContain('不筛选，无论标什么经验都可以')
      expect(wrapper.text()).toContain('将描述为：不筛选，无论标什么经验都可以')
      expect(wrapper.find('.wizard-exp__divider').exists()).toBe(true)
      const inputs = wrapper.findAllComponents({ name: 'ElInputNumber' })
      expect(inputs[0].props('disabled')).toBe(true)
      expect(inputs[1].props('disabled')).toBe(true)
    })

    it('勾选「不筛选」后隐藏其余内容，并忽略已选类型', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['intern']
      vm.state.expNoFilter = true
      await flushPromises()
      expect(wrapper.text()).not.toContain('快速填入：')
      expect(wrapper.text()).not.toContain('实习')
      // 勾选「不筛选」时连「将描述为」和分割线都不展示
      expect(wrapper.text()).not.toContain('将描述为：')
      expect(wrapper.find('.wizard-exp__divider').exists()).toBe(false)
      expect(vm.state.salaryTypeList).toEqual([1])
    })

    it('实习 / 应届 / 经验不限可多选，描述按选择顺序拼接', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['intern', 'fresh']
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：在校生（实习岗位）、应届生')

      vm.state.expKinds = ['intern', 'fresh', 'any']
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：在校生（实习岗位）、应届生、经验不限')
    })

    it('选「输入年限」后可编辑；只填最少 = N 年以上，只填最多 = N 年以内', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['custom']
      vm.state.expMin = 5
      vm.state.expMax = 0
      await flushPromises()
      const inputs = wrapper.findAllComponents({ name: 'ElInputNumber' })
      expect(inputs[0].props('disabled')).toBe(false)
      expect(wrapper.text()).toContain('将描述为：5 年以上')

      vm.state.expMin = 0
      vm.state.expMax = 2
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：2 年以内')

      vm.state.expMin = 3
      vm.state.expMax = 5
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：3-5 年')
    })

    it('「输入年限」填 0-0 是无效值：不进入描述，也不产生经验条件', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['custom']
      vm.state.expMin = 0
      vm.state.expMax = 0
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：不筛选，无论标什么经验都可以')

      vm.state.salaryTypeList = []
      vm.step = 5
      await flushPromises()
      expect(wrapper.text()).not.toContain('当前职位工作经验')
    })

    it('0-0 的「输入年限」不会混进其它已选类型', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['intern', 'custom']
      vm.state.expMin = 0
      vm.state.expMax = 0
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：在校生（实习岗位）')
    })

    it('清空输入框后回落为 0；再勾选「经验不限」会同时保留两类选择', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['custom']
      vm.state.expMin = 3
      vm.state.expMax = 5
      await flushPromises()
      const inputs = wrapper.findAllComponents({ name: 'ElInputNumber' })
      vm.state.expMin = undefined
      inputs[0].vm.$emit('change', undefined)
      await flushPromises()
      expect(vm.state.expMin).toBe(0)

      vm.state.expKinds.push('any')
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：5 年以内、经验不限')
    })

    it('快速填入：勾上「输入年限」并填好年数；上下不设限用 0 表示', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      await flushPromises()
      const chip = wrapper.findAll('.wizard-chip').find((it) => it.text() === '3-5年')!
      await chip.trigger('click')
      expect(vm.state.expKinds).toEqual(['custom'])
      expect(vm.state.expMin).toBe(3)
      expect(vm.state.expMax).toBe(5)

      const over10 = wrapper.findAll('.wizard-chip').find((it) => it.text() === '10年以上')!
      await over10.trigger('click')
      expect(vm.state.expMin).toBe(10)
      expect(vm.state.expMax).toBe(0)
      await flushPromises()
      expect(wrapper.text()).toContain('将描述为：10 年以上')
    })

    it('最少大于最多：不让进入下一步', async () => {
      const warn = vi.spyOn(ElMessage, 'warning').mockImplementation((() => {}) as never)
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['custom']
      vm.state.expMin = 8
      vm.state.expMax = 3
      await flushPromises()
      await button(wrapper, '下一步').trigger('click')
      expect(vm.step).toBe(1)
      expect(warn).toHaveBeenCalled()
    })

    it('勾选实习后：薪资中的按日计薪被自动勾选且不可取消', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 1
      vm.state.expKinds = ['intern']
      await flushPromises()
      expect(vm.state.salaryTypeList).toContain(4)

      vm.step = 2
      await flushPromises()
      const dayType = wrapper.find('[data-salary-type="4"]')
      const dayCheckbox = dayType.findComponent({ name: 'ElCheckbox' })
      expect(dayCheckbox.props('disabled')).toBe(true)
      expect(
        (dayType.find('input[type="checkbox"]').element as HTMLInputElement).checked
      ).toBe(true)
      expect(wrapper.text()).toContain('按日计薪方式为必选项')

      // 其它计薪方式仍可自由勾选
      const weekCheckbox = wrapper
        .find('[data-salary-type="3"]')
        .findComponent({ name: 'ElCheckbox' })
      expect(weekCheckbox.props('disabled')).toBe(false)
    })
  })

  describe('期望公司描述', () => {
    it('常用描述点击后追加，不重复追加', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 3
      await flushPromises()
      const chip = (text: string) =>
        wrapper.findAll('.wizard-chip').find((it) => it.text() === text)!
      await chip('世界500强').trigger('click')
      await chip('不要外包').trigger('click')
      await chip('世界500强').trigger('click')
      expect(vm.state.companyDescription).toBe('世界500强；不要外包')
    })
  })

  describe('职位关键词：普通输入框', () => {
    it('是文本输入框，不是下拉选择', async () => {
      const wrapper = mountWizard()
      ;(wrapper.vm as any).step = 3
      await flushPromises()
      const input = wrapper.find('.wizard-keywords input')
      expect(input.exists()).toBe(true)
      expect(input.attributes('placeholder')).toBe('例如：前端、Vue、TypeScript')
      expect(wrapper.findComponent({ name: 'ElSelect' }).exists()).toBe(false)
    })

    it('不识别关键词数量，分隔与理解都交给模型', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 3
      vm.state.keywordsText = Array.from({ length: 11 }, (_, i) => `词${i}`).join('、')
      await flushPromises()
      expect(wrapper.text()).not.toContain('将识别为')
      expect(wrapper.text()).not.toContain('最多 10 个关键词')
      await button(wrapper, '下一步').trigger('click')
      expect(vm.step).toBe(4)
    })
  })

  it('有筛选条件时展示「不合适处理」步骤，没有条件时跳过', async () => {
    const empty = mountWizard()
    const emptyVm = empty.vm as any
    // 默认勾选的全职计薪方式也算条件；清空它才能回到“没有条件”的状态
    emptyVm.state.salaryTypeList = []
    emptyVm.step = 4
    await flushPromises()
    expect(empty.text()).not.toContain('不合适处理')
    await button(empty, '下一步').trigger('click')
    expect(emptyVm.step).toBe(5)
    expect(empty.text()).toContain('生成结果')

    const wrapper = mountWizard()
    const vm = wrapper.vm as any
    vm.state.cities = ['杭州']
    await flushPromises()
    expect(wrapper.text()).toContain('不合适处理')
    vm.step = 5
    await flushPromises()
    // 默认勾选的全职计薪方式也是一项条件，所以城市之外还有薪资行
    const rows = wrapper.findAll('.wizard-not-suit-item')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('当前职位工作地')
    expect(rows[0].findAllComponents({ name: 'ElSelect' })[0].props('disabled')).toBe(false)
    expect(rows[0].findAllComponents({ name: 'ElSelect' })[1].props('disabled')).toBe(true)
    expect(rows[1].text()).toContain('当前职位薪资')
    vm.state.keywordsText = '前端'
    await flushPromises()
    const rowsAfter = wrapper.findAll('.wizard-not-suit-item')
    expect(rowsAfter).toHaveLength(3)
    expect(rowsAfter[0].text()).toContain('当前职位工作地')
    expect(rowsAfter[1].text()).toContain('当前职位薪资')
    expect(rowsAfter[2].text()).toContain('当前职位名称/类型/描述')
    expect(rowsAfter[2].findAllComponents({ name: 'ElSelect' })[0].props('disabled')).toBe(false)
    expect(wrapper.text()).not.toContain('当前职位工作经验')
    expect(wrapper.text()).not.toContain('当前职位活跃度')
  })

  it('不合适处理按条件各占一行，右侧范围仅在标记策略时可用', async () => {
    const wrapper = mountWizard()
    const vm = wrapper.vm as any
    vm.state.cities = ['杭州']
    vm.state.salaryTypeList = [1]
    vm.state.salaryLow = 20
    vm.state.expKinds = ['custom']
    vm.state.expMin = 3
    vm.state.keywordsText = '前端'
    vm.state.activeRange = 7
    vm.step = 5
    await flushPromises()

    const rows = wrapper.findAll('.wizard-not-suit-item')
    expect(rows).toHaveLength(5)
    expect(rows[0].text()).toContain('当前职位工作地')
    expect(rows[1].text()).toContain('当前职位薪资')
    expect(rows[2].text()).toContain('当前职位工作经验')
    expect(rows[3].text()).toContain('当前职位名称/类型/描述')
    expect(rows[4].text()).toContain('当前职位活跃度')
    expect(wrapper.text()).toContain('标记不合适针对的职位范围：')
    const citySelects = () =>
      wrapper.findAll('.wizard-not-suit-item')[0].findAllComponents({ name: 'ElSelect' })
    expect(citySelects()).toHaveLength(2)
    expect(citySelects()[0].props('disabled')).toBe(false)
    // 默认城市策略是“仅本次运行跳过”，右侧范围禁用且为空
    expect(citySelects()[1].props('disabled')).toBe(true)
    expect(citySelects()[1].props('modelValue')).toBeUndefined()
    vm.state.notSuit.expectCityNotMatchStrategy = 1
    await flushPromises()
    expect(citySelects()[1].props('disabled')).toBe(false)
    expect(citySelects()[1].props('modelValue')).toBe(2)
  })

  it('不合适处理初值取当前表单，完成后随条件返回', async () => {
    const wrapper = mountWizard({
      initialNotSuitConfig: {
        jobNotMatchStrategy: 2,
        expectCityNotMatchStrategy: 1,
        strategyScopeOptionWhenMarkJobCityNotMatch: 1
      }
    })
    const vm = wrapper.vm as any
    expect(vm.state.notSuit.jobNotMatchStrategy).toBe(2)
    expect(vm.state.notSuit.expectCityNotMatchStrategy).toBe(1)

    vm.state.cities = ['杭州']
    vm.state.notSuit.expectCityNotMatchStrategy = 2
    vm.step = 5
    await flushPromises()
    expect(wrapper.text()).toContain('标记不合适针对的职位范围：')
    expect(wrapper.findAll('.wizard-not-suit-item')[0].findAll('.el-select')).toHaveLength(2)
    await button(wrapper, '下一步').trigger('click')
    expect(vm.step).toBe(6)
    await button(wrapper, '完成').trigger('click')
    const conditions = wrapper.emitted('finish')?.[0]?.[0] as any
    expect(conditions.notSuit).toMatchObject({
      jobNotMatchStrategy: 2,
      expectCityNotMatchStrategy: 2,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1
    })
  })

  describe('活跃度拉杆（与配置页同款）', () => {
    it('初值沿用配置页当前值（默认 7 = 本月活跃）', async () => {
      const wrapper = mountWizard({ initialActiveRange: 7 })
      ;(wrapper.vm as any).step = 4
      await flushPromises()
      expect((wrapper.vm as any).state.activeRange).toBe(7)
      expect(wrapper.text()).toContain('半年前活跃～本月活跃')
    })

    it('拉杆刻度是 BOSS 原文案，且 0 = 不筛选', async () => {
      const wrapper = mountWizard()
      ;(wrapper.vm as any).step = 4
      await flushPromises()
      const slider = wrapper.findComponent({ name: 'ElSlider' })
      expect(slider.exists()).toBe(true)
      expect(slider.props('max')).toBe(10)
      const marks = slider.props('marks') as Record<number, any>
      const label = (index: number) =>
        typeof marks[index] === 'string' ? marks[index] : marks[index].label
      expect(label(0)).toBe('不筛选')
      expect(label(1)).toBe('半年前活跃')
      expect(label(7)).toBe('本月活跃')
      expect(label(10)).toBe('3日内活跃')
      expect(wrapper.text()).toContain('将描述为：不筛选活跃度')
    })

    it('拉到某个值：高亮「视为不活跃」的范围，并给出文字说明（不出现“档”）', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 4
      vm.state.activeRange = 7
      await flushPromises()
      const marks = wrapper.findComponent({ name: 'ElSlider' }).props('marks') as Record<
        number,
        any
      >
      expect(marks[3].style.color).toBe('#1989FA') // 在范围内的刻度高亮
      expect(typeof marks[8]).toBe('string') // 范围之外不高亮
      expect(wrapper.text()).toContain('半年前活跃～本月活跃')
      expect(wrapper.text()).toContain('至少「2周内活跃」才算活跃')
      expect(wrapper.text()).not.toContain('档')
    })
  })

  describe('取值约束', () => {
    it('薪资按计薪方式取量级上限，失焦后收敛到两位小数', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      await flushPromises()
      const numbers = () => wrapper.findAllComponents({ name: 'ElInputNumber' })
      expect(numbers()[0].props('max')).toBe(300) // 月薪 K
      expect(numbers()[2].props('max')).toBe(200000) // 元/月

      vm.state.salaryCalculateWay = 2
      await flushPromises()
      expect(numbers()[0].props('max')).toBe(200) // 总包万元

      vm.state.salaryLow = 20.3333
      await flushPromises()
      numbers()[0].vm.$emit('change', 20.3333)
      expect(vm.state.salaryLow).toBe(20.33)
    })

    it('月薪换成总包后超过新年包上限时被钳制', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      await flushPromises()
      vm.state.salaryLow = 300
      const group = wrapper.findComponent({ name: 'ElRadioGroup' })
      vm.state.salaryCalculateWay = 2
      await group.vm.$emit('change', 2)
      // 300K × 12 ÷ 10 = 360 万，超过年包上限 200 万
      expect(vm.state.salaryLow).toBe(200)
    })

    it('下限大于上限：拦住下一步且不改动输入', async () => {
      const warn = vi.spyOn(ElMessage, 'warning').mockImplementation((() => {}) as never)
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [1]
      vm.state.salaryLow = 30
      vm.state.salaryHigh = 20
      await flushPromises()
      await button(wrapper, '下一步').trigger('click')
      expect(vm.step).toBe(2)
      expect(warn).toHaveBeenCalledWith('月薪的下限不能大于上限')
      expect(vm.state.salaryLow).toBe(30)
      expect(vm.state.salaryHigh).toBe(20)
    })

    it('未勾选的计薪方式不参与薪资区间校验', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.step = 2
      vm.state.salaryTypeList = [1]
      vm.state.salaryDayYuanLow = 1200
      vm.state.salaryDayYuanHigh = 1000
      await flushPromises()
      await button(wrapper, '下一步').trigger('click')
      expect(vm.step).toBe(3)
    })

    it('只勾计薪方式不填范围也算薪资条件，展示薪资行', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.state.salaryTypeList = [4]
      vm.step = 5
      await flushPromises()
      expect(wrapper.text()).toContain('当前职位薪资与期望薪资不匹配时')
    })

    it('公司描述的多行在生成结果里折叠成一行', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.state.companyDescription = '世界500强\n不要外包'
      vm.step = 6
      await flushPromises()
      const text = (wrapper.find('.wizard-review textarea').element as HTMLTextAreaElement).value
      expect(text).toContain('期望的公司：世界500强；不要外包')
    })
  })

  describe('完成', () => {
    it('默认勾选全职：完成时带出计薪方式、不带范围', async () => {
      const wrapper = mountWizard()
      ;(wrapper.vm as any).step = 6
      await flushPromises()
      expect(
        (wrapper.find('.wizard-review textarea').element as HTMLTextAreaElement).value
      ).toContain('只投递计薪方式为「月薪 K」的职位')
      await button(wrapper, '完成').trigger('click')
      expect(wrapper.emitted('finish')?.[0]?.[0]).toEqual({
        cities: [],
        salaryTypeList: [1],
        salaryLow: null,
        salaryHigh: null,
        salaryCalculateWay: 1,
        salaryMonthYuanLow: null,
        salaryMonthYuanHigh: null,
        salaryWeekYuanLow: null,
        salaryWeekYuanHigh: null,
        salaryDayYuanLow: null,
        salaryDayYuanHigh: null,
        salaryHourYuanLow: null,
        salaryHourYuanHigh: null,
        workExpKinds: [],
        workExpYears: { min: null, max: null },
        companyDescription: '',
        keywords: [],
        activeRange: 0,
        notSuit: { ...NOT_SUIT_CONFIG_DEFAULTS }
      })
    })

    it('清空计薪方式后：不能进入下一步，也不能完成', async () => {
      const warn = vi.spyOn(ElMessage, 'warning').mockImplementation((() => {}) as never)
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.state.salaryTypeList = []
      vm.step = 2
      await flushPromises()
      await button(wrapper, '下一步').trigger('click')
      expect(vm.step).toBe(2)
      expect(warn).toHaveBeenCalledWith('请至少选择一种计薪方式')

      vm.step = 6
      await flushPromises()
      await button(wrapper, '完成').trigger('click')
      expect(wrapper.emitted('finish')).toBeUndefined()
    })

    it('抛出结构化条件并关闭向导', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.state.cities = ['杭州']
      vm.state.salaryTypeList = [1]
      vm.state.salaryCalculateWay = 2
      vm.state.salaryLow = 30
      vm.state.salaryHigh = 50
      vm.state.expKinds = ['custom']
      vm.state.expMin = 3
      vm.state.expMax = 5
      vm.state.companyDescription = '  世界500强  '
      vm.state.keywordsText = '前端、Vue'
      vm.state.activeRange = 7
      vm.step = 6
      await flushPromises()
      expect(
        (wrapper.find('.wizard-review textarea').element as HTMLTextAreaElement).value
      ).toContain('半年前活跃～本月活跃')
      await button(wrapper, '完成').trigger('click')

      expect(wrapper.emitted('finish')?.[0]?.[0]).toEqual({
        cities: ['杭州'],
        salaryTypeList: [1],
        salaryLow: 30,
        salaryHigh: 50,
        salaryCalculateWay: 2,
        salaryMonthYuanLow: null,
        salaryMonthYuanHigh: null,
        salaryWeekYuanLow: null,
        salaryWeekYuanHigh: null,
        salaryDayYuanLow: null,
        salaryDayYuanHigh: null,
        salaryHourYuanLow: null,
        salaryHourYuanHigh: null,
        workExpKinds: ['custom'],
        workExpYears: { min: 3, max: 5 },
        companyDescription: '世界500强',
        keywords: ['前端', 'Vue'],
        activeRange: 7,
        notSuit: { ...NOT_SUIT_CONFIG_DEFAULTS }
      })
      // 不带「不符合时」的处理方式
      expect(Object.keys(wrapper.emitted('finish')![0][0] as object)).not.toContain(
        'markNotSuitStrategy'
      )
    })

    it('五种计薪方式及其范围都进入 finish 条件', async () => {
      const wrapper = mountWizard()
      const vm = wrapper.vm as any
      vm.state.salaryTypeList = [1, 2, 3, 4, 5]
      vm.state.salaryLow = 20
      vm.state.salaryHigh = 35
      vm.state.salaryCalculateWay = 2
      vm.state.salaryMonthYuanLow = 10000
      vm.state.salaryMonthYuanHigh = 15000
      vm.state.salaryWeekYuanLow = 1000
      vm.state.salaryWeekYuanHigh = 1200
      vm.state.salaryDayYuanLow = 1000
      vm.state.salaryDayYuanHigh = 1200
      vm.state.salaryHourYuanLow = 100
      vm.state.salaryHourYuanHigh = 500
      vm.step = 6
      await flushPromises()
      await button(wrapper, '完成').trigger('click')

      expect(wrapper.emitted('finish')?.[0]?.[0]).toMatchObject({
        salaryTypeList: [1, 2, 3, 4, 5],
        salaryLow: 20,
        salaryHigh: 35,
        salaryCalculateWay: 2,
        salaryMonthYuanLow: 10000,
        salaryMonthYuanHigh: 15000,
        salaryWeekYuanLow: 1000,
        salaryWeekYuanHigh: 1200,
        salaryDayYuanLow: 1000,
        salaryDayYuanHigh: 1200,
        salaryHourYuanLow: 100,
        salaryHourYuanHigh: 500
      })
    })

    it('取消：只抛出取消事件，不带条件', async () => {
      const wrapper = mountWizard()
      await button(wrapper, '取消').trigger('click')
      expect(wrapper.emitted('finish')).toBeUndefined()
      expect(wrapper.emitted('cancel')).toHaveLength(1)
    })
  })
})
