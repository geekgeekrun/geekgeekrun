import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus, { ElTree } from 'element-plus'
import JobTypePickerDialog from './JobTypePickerDialog.vue'
import { gtagRenderer } from '@renderer/utils/gtag'
import { BOSS_POSITION_TYPES } from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-position-types.mjs'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
})

function mountPicker() {
  return mount(JobTypePickerDialog, {
    props: { modelValue: true },
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElDialog: {
          props: ['modelValue'],
          template:
            '<div v-if="modelValue" class="dialog-stub"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
}

interface PickerNodeForTest {
  name: string
  __pickerKey: number
  subLevelModelList?: PickerNodeForTest[]
}

/** 从 el-tree 的实际数据里取节点唯一键（BOSS 的 code 会跨分类复用，不能直接用）。 */
function findPickerNode(wrapper: ReturnType<typeof mountPicker>, name: string) {
  const data = wrapper.findComponent(ElTree).props('data') as PickerNodeForTest[]
  const walk = (nodes: PickerNodeForTest[]): PickerNodeForTest | null => {
    for (const node of nodes) {
      if (node.name === name) return node
      if (node.subLevelModelList) {
        const found = walk(node.subLevelModelList)
        if (found) return found
      }
    }
    return null
  }
  return walk(data)
}

describe('JobTypePickerDialog', () => {
  it('展示一级分类，并按勾选分类生成包含全部子类型的正则', async () => {
    const wrapper = mountPicker()
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('互联网/AI')
    expect(wrapper.text()).toContain('电子/电气/通信')

    const backend = findPickerNode(wrapper, '后端开发')
    expect(backend).toBeTruthy()
    const tree = wrapper.findComponent(ElTree)
    tree.vm.setCheckedKeys([backend!.__pickerKey])
    ;(wrapper.vm as unknown as { refreshSelected: () => void }).refreshSelected()
    await wrapper.vm.$nextTick()

    const pattern = String(
      (wrapper.vm as unknown as { previewPattern: string }).previewPattern ?? ''
    )
    expect(pattern.startsWith('^(?:')).toBe(true)
    const regExp = new RegExp(pattern, 'im')
    expect(regExp.test('Java')).toBe(true)
    expect(regExp.test('Golang')).toBe(true)
    expect(regExp.test('前端开发工程师')).toBe(false)
    expect(wrapper.text()).toContain('含子类型')

    const apply = wrapper.findAll('button').find((it) => it.text().includes('应用到职位类型正则'))!
    await apply.trigger('click')
    expect(wrapper.emitted('apply')?.[0]?.[0]).toBe(pattern)
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(false)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'job_type_picker_opened',
      expect.objectContaining({ scene: 'filter-authoring', surface: 'config' })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'job_type_picker_applied',
      expect.objectContaining({ scene: 'filter-authoring', surface: 'config', selected_count: expect.any(Number) })
    )
  })

  it('清空选择后不可应用；搜索只保留名称命中的节点', async () => {
    const wrapper = mountPicker()
    await wrapper.vm.$nextTick()

    const backend = findPickerNode(wrapper, '后端开发')
    expect(backend).toBeTruthy()
    const tree = wrapper.findComponent(ElTree)
    tree.vm.setCheckedKeys([backend!.__pickerKey])
    ;(wrapper.vm as unknown as { refreshSelected: () => void }).refreshSelected()
    await wrapper.vm.$nextTick()
    ;(wrapper.vm as unknown as { clearSelection: () => void }).clearSelection()
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as unknown as { selectedNames: string[] }).selectedNames).toEqual([])
    const apply = wrapper.findAll('button').find((it) => it.text().includes('应用到职位类型正则'))!
    expect(apply.attributes('disabled')).toBeDefined()

    const filterNode = (
      wrapper.vm as unknown as {
        filterNode: (value: string, data: { name: string }) => boolean
      }
    ).filterNode
    expect(filterNode('java', { name: 'Java' })).toBe(true)
    expect(filterNode('后端', { name: '后端开发' })).toBe(true)
    expect(filterNode('前端', { name: 'Java' })).toBe(false)
    expect(filterNode('', { name: 'Java' })).toBe(true)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'job_type_picker_cleared',
      expect.objectContaining({ scene: 'filter-authoring', surface: 'config' })
    )
  })

  it('顶层数据来自 BOSS 枚举且包含三级叶子', () => {
    expect(BOSS_POSITION_TYPES.length).toBeGreaterThan(20)
    expect(JSON.stringify(BOSS_POSITION_TYPES)).toContain('Java')
  })
})
