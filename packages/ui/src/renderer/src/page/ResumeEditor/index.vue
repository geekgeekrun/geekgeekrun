<template>
  <div class="resume-editor-page">
    <div v-if="loadError" class="resume-load-error">
      <el-alert
        type="error"
        :closable="false"
        title="简历文件无法读取"
        :description="loadError"
        show-icon
      />
      <div class="resume-load-error__actions">
        <el-button type="primary" @click="loadLibrary">重试</el-button>
      </div>
    </div>
    <template v-else>
      <div class="resume-editor-layout">
        <aside class="resume-sidebar">
          <div ref="sidebarListRef" class="resume-sidebar__list">
            <div
              v-for="entry in entries"
              :key="entry.id"
              class="resume-sidebar__item"
              :class="{ 'is-active': entry.id === selectedId }"
              @click="selectEntry(entry.id)"
            >
              <el-switch
                class="resume-sidebar__enabled"
                size="small"
                title="是否参与 AI 匹配筛选与已读不回生成"
                :model-value="entry.enabled"
                @click.stop
                @update:model-value="(value) => toggleEntryEnabled(entry, Boolean(value))"
              />
              <span class="resume-sidebar__alias" :title="entry.alias">{{ entry.alias }}</span>
              <span v-if="isDirty(entry)" class="resume-sidebar__dot" title="有未保存的修改" />
              <el-button
                class="resume-sidebar__icon"
                link
                :icon="EditPen"
                title="设置别名"
                @click.stop="renameEntry(entry)"
              />
              <el-button
                class="resume-sidebar__icon"
                link
                :icon="Delete"
                title="删除简历"
                @click.stop="deleteEntry(entry)"
              />
            </div>
            <div class="resume-sidebar__actions">
              <el-button
                class="resume-sidebar__action"
                size="small"
                :icon="Plus"
                @click="addEntry"
                ><span class="resume-sidebar__action-text">新增简历</span></el-button
              >
              <el-button
                class="resume-sidebar__action"
                size="small"
                type="primary"
                :icon="Upload"
                @click="importDialogVisible = true"
                ><span class="resume-sidebar__action-text">从文件解析简历内容</span></el-button
              >
            </div>
          </div>
        </aside>
        <div class="resume-main-column">
          <main class="resume-main">
          <div class="resume-main__head">
            <span class="resume-main__title">简历维护</span>
          </div>
          <template v-if="selectedEntry">
          <el-alert type="info" :closable="false" class="mb20px line-height-1.25em">
            <ul class="pl16px m0">
              <li>
                此简历将作为提示词的一部分提交给语言大模型，仅在匹配职位、生成已读不回提醒消息时使用；
                姓名、工作年限、期望职位、个人优势、工作与项目经历、教育经历会提交，
                联系方式、生日、性别、籍贯、政治面貌与期望薪资<strong>仅保存在本地</strong>。
              </li>
              <li>期望薪资仅作匹配职位使用，不会用作生成已读不回提醒消息</li>
            </ul>
          </el-alert>
          <el-form
            ref="formRef"
            :model="formContentForElForm"
            :rules="formRulesForElForm"
            label-position="top"
            class="resume-editor-form"
            :validate-on-rule-change="false"
          >
            <div class="resume-grid">
              <el-form-item label="姓名">
                <el-input v-model="formContent.name" />
              </el-form-item>
              <el-form-item label="生日">
                <el-date-picker
                  v-model="formContent.birthday"
                  type="month"
                  value-format="YYYY-MM"
                  placeholder="选择年月"
                  class="w100%"
                />
              </el-form-item>
              <el-form-item label="期望职位">
                <el-input v-model="formContent.expectJob" />
              </el-form-item>
              <el-form-item label="期望城市">
                <el-select
                  v-model="formContent.expectCity"
                  filterable
                  allow-create
                  default-first-option
                  clearable
                  placeholder="选择或输入城市"
                  class="w100%"
                >
                  <el-option v-for="city in cityOptions" :key="city" :label="city" :value="city" />
                </el-select>
              </el-form-item>
              <el-form-item label="期望薪资（k）">
                <div class="resume-grid resume-grid--2">
                  <el-input v-model="formContent.expectSalary[0]" placeholder="下限" />
                  <el-input v-model="formContent.expectSalary[1]" placeholder="上限" />
                </div>
              </el-form-item>
              <el-form-item label="工作年限">
                <el-input v-model="formContent.workYearDesc" placeholder="例如：5 年" />
              </el-form-item>
              <el-form-item label="参加工作时间">
                <el-date-picker
                  v-model="formContent.workStartYearMon"
                  type="month"
                  value-format="YYYY-MM"
                  placeholder="选择年月"
                  class="w100%"
                />
              </el-form-item>
              <el-form-item label="性别">
                <el-select v-model="formContent.gender" clearable placeholder="请选择" class="w100%">
                  <el-option v-for="item in genderOptions" :key="item" :label="item" :value="item" />
                </el-select>
              </el-form-item>
              <el-form-item label="邮箱">
                <el-input v-model="formContent.email" placeholder="请输入邮箱" />
              </el-form-item>
              <el-form-item label="电话">
                <el-input v-model="formContent.phone" placeholder="请输入电话" />
              </el-form-item>
              <el-form-item label="微信号">
                <el-input v-model="formContent.wechat" placeholder="请输入微信号" />
              </el-form-item>
              <el-form-item label="籍贯">
                <el-input v-model="formContent.hometown" placeholder="请输入籍贯" />
              </el-form-item>
              <el-form-item label="政治面貌">
                <el-select
                  v-model="formContent.politicalStatus"
                  clearable
                  placeholder="请选择"
                  class="w100%"
                >
                  <el-option
                    v-for="item in politicalStatusOptions"
                    :key="item"
                    :label="item"
                    :value="item"
                  />
                </el-select>
              </el-form-item>
            </div>

            <el-form-item>
              <AiTextField v-model="formContent.userDescription" field-label="个人优势" />
            </el-form-item>

            <el-form-item>
              <div class="resume-section">
              <div
                class="resume-section-label"
                :class="{ 'is-empty': !formContent.geekWorkExpList.length }"
              >
                <span>工作经历</span>
                <el-button size="small" :icon="Plus" @click="addWorkExp">新增一条</el-button>
              </div>
              <div v-for="(exp, index) in formContent.geekWorkExpList" :key="index">
                <div class="resume-exp-row">
                  <div class="resume-exp-actions">
                    <el-button
                      :disabled="index <= 0"
                      class="m0"
                      circle
                      size="small"
                      :icon="ArrowUp"
                      @click="moveWorkExpUp(index)"
                    />
                    <el-button
                      :disabled="index >= formContent.geekWorkExpList.length - 1"
                      class="m0"
                      circle
                      size="small"
                      :icon="ArrowDown"
                      @click="moveWorkExpDown(index)"
                    />
                    <el-button
                      :disabled="1 >= formContent.geekWorkExpList.length"
                      class="m0"
                      circle
                      size="small"
                      :icon="Delete"
                      @click="removeWorkExp(index)"
                    />
                  </div>
                  <div class="resume-exp-body">
                    <div class="resume-exp-grid">
                      <el-form-item
                        label="公司名称"
                        class="mb18px"
                        :prop="`geekWorkExpList_${index}_company`"
                      >
                        <el-input v-model="exp.company" />
                      </el-form-item>
                      <el-form-item label="任职时间" class="mb18px">
                        <div class="resume-grid resume-grid--2">
                          <el-date-picker
                            v-model="exp.startYearMon"
                            type="month"
                            value-format="YYYY-MM"
                            placeholder="开始月份"
                            class="w100%"
                          />
                          <el-date-picker
                            v-model="exp.endYearMon"
                            type="month"
                            value-format="YYYY-MM"
                            placeholder="结束月份"
                            class="w100%"
                          />
                        </div>
                      </el-form-item>
                      <el-form-item label="职务" class="mb18px">
                        <el-input v-model="exp.positionName" />
                      </el-form-item>
                    </div>
                    <el-form-item class="mb18px">
                      <AiTextField
                        v-model="exp.workDescription"
                        field-label="工作描述"
                        :context="{
                          公司: exp.company,
                          职务: exp.positionName,
                          时间: formatRangeText(exp.startYearMon, exp.endYearMon)
                        }"
                      />
                    </el-form-item>
                    <el-form-item>
                      <AiTextField
                        v-model="exp.performance"
                        field-label="工作业绩"
                        :context="{
                          公司: exp.company,
                          职务: exp.positionName,
                          时间: formatRangeText(exp.startYearMon, exp.endYearMon)
                        }"
                      />
                    </el-form-item>
                    <div
                      v-if="index !== formContent.geekWorkExpList.length - 1"
                      class="resume-sep"
                    />
                  </div>
                </div>
              </div>
              </div>
            </el-form-item>

            <el-form-item>
              <div class="resume-section">
              <div
                class="resume-section-label"
                :class="{ 'is-empty': !formContent.geekProjExpList.length }"
              >
                <span>项目经历</span>
                <el-button size="small" :icon="Plus" @click="addProjExp">新增一条</el-button>
              </div>
              <div v-for="(proj, index) in formContent.geekProjExpList" :key="index">
                <div class="resume-exp-row">
                  <div class="resume-exp-actions">
                    <el-button
                      :disabled="index <= 0"
                      class="m0"
                      circle
                      size="small"
                      :icon="ArrowUp"
                      @click="moveProjExpUp(index)"
                    />
                    <el-button
                      :disabled="index >= formContent.geekProjExpList.length - 1"
                      class="m0"
                      circle
                      size="small"
                      :icon="ArrowDown"
                      @click="moveProjExpDown(index)"
                    />
                    <el-button
                      :disabled="1 >= formContent.geekProjExpList.length"
                      class="m0"
                      circle
                      size="small"
                      :icon="Delete"
                      @click="removeProjExp(index)"
                    />
                  </div>
                  <div class="resume-exp-body">
                    <div class="resume-exp-grid resume-exp-grid--proj">
                      <el-form-item
                        label="项目名称"
                        class="mb18px"
                        :prop="`geekProjExpList_${index}_name`"
                      >
                        <el-input v-model="proj.name" />
                      </el-form-item>
                      <el-form-item label="项目时间" class="mb18px">
                        <div class="resume-grid resume-grid--2">
                          <el-date-picker
                            v-model="proj.startYearMon"
                            type="month"
                            value-format="YYYY-MM"
                            placeholder="开始月份"
                            class="w100%"
                          />
                          <el-date-picker
                            v-model="proj.endYearMon"
                            type="month"
                            value-format="YYYY-MM"
                            placeholder="结束月份"
                            class="w100%"
                          />
                        </div>
                      </el-form-item>
                      <el-form-item label="项目角色" class="mb18px">
                        <el-input v-model="proj.roleName" />
                      </el-form-item>
                    </div>
                    <el-form-item class="mb18px">
                      <AiTextField
                        v-model="proj.projectDescription"
                        field-label="项目描述"
                        :context="{
                          项目名称: proj.name,
                          项目角色: proj.roleName,
                          时间: formatRangeText(proj.startYearMon, proj.endYearMon)
                        }"
                      />
                    </el-form-item>
                    <el-form-item>
                      <AiTextField
                        v-model="proj.performance"
                        field-label="项目业绩"
                        :context="{
                          项目名称: proj.name,
                          项目角色: proj.roleName,
                          时间: formatRangeText(proj.startYearMon, proj.endYearMon)
                        }"
                      />
                    </el-form-item>
                    <div
                      v-if="index !== formContent.geekProjExpList.length - 1"
                      class="resume-sep"
                    />
                  </div>
                </div>
              </div>
              </div>
            </el-form-item>

            <el-form-item>
              <div class="resume-section">
              <div
                class="resume-section-label"
                :class="{ 'is-empty': !(formContent.educationList?.length ?? 0) }"
              >
                <span>教育经历</span>
                <el-button size="small" :icon="Plus" @click="addEducation">新增一条</el-button>
              </div>
              <div v-for="(edu, index) in formContent.educationList ?? []" :key="index">
                <div class="resume-exp-row">
                  <div class="resume-exp-actions">
                    <el-button
                      :disabled="index <= 0"
                      class="m0"
                      circle
                      size="small"
                      :icon="ArrowUp"
                      @click="moveEducationUp(index)"
                    />
                    <el-button
                      :disabled="index >= (formContent.educationList?.length ?? 0) - 1"
                      class="m0"
                      circle
                      size="small"
                      :icon="ArrowDown"
                      @click="moveEducationDown(index)"
                    />
                    <el-button
                      class="m0"
                      circle
                      size="small"
                      :icon="Delete"
                      @click="removeEducation(index)"
                    />
                  </div>
                  <div class="resume-exp-body">
                    <div class="resume-edu-grid">
                      <el-form-item label="学校" class="mb18px">
                        <el-input v-model="edu.school" />
                      </el-form-item>
                      <el-form-item label="学历" class="mb18px">
                        <el-select v-model="edu.degree" clearable placeholder="请选择">
                          <el-option
                            v-for="item in degreeOptions"
                            :key="item"
                            :label="item"
                            :value="item"
                          />
                        </el-select>
                      </el-form-item>
                      <el-form-item label="就读时间" class="mb18px">
                        <div class="resume-grid resume-grid--2">
                          <el-date-picker
                            v-model="edu.startYear"
                            type="year"
                            value-format="YYYY"
                            placeholder="开始年份"
                            class="w100%"
                          />
                          <el-date-picker
                            v-model="edu.endYear"
                            type="year"
                            value-format="YYYY"
                            placeholder="结束年份"
                            class="w100%"
                          />
                        </div>
                      </el-form-item>
                      <el-form-item label="专业" class="mb18px">
                        <el-input v-model="edu.major" />
                      </el-form-item>
                    </div>
                    <el-form-item label="在校经历" class="resume-inschool-item">
                      <el-input
                        v-model="edu.inSchoolDescription"
                        type="textarea"
                        :autosize="{ minRows: 4, maxRows: 8 }"
                      />
                    </el-form-item>
                    <div
                      v-if="index !== (formContent.educationList?.length ?? 0) - 1"
                      class="resume-sep"
                    />
                  </div>
                </div>
              </div>
              </div>
            </el-form-item>
          </el-form>
          </template>
          <div v-else class="resume-empty">
            <div class="resume-empty__title">还没有简历</div>
            <div class="resume-empty__hint">
              点击左侧「新增简历」或「从文件解析简历内容」开始
            </div>
          </div>
          </main>
          <footer v-if="selectedEntry">
            <div class="resume-footer">
              <el-button :disabled="!canRestore" @click="restoreCurrent">
                恢复到上次保存的内容
              </el-button>
              <el-button type="primary" :loading="saving" @click="saveCurrent">保存</el-button>
            </div>
          </footer>
        </div>
      </div>
    </template>

    <el-dialog
      v-model="importDialogVisible"
      title="从文件解析简历内容"
      width="640px"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      :show-close="!parsing"
    >
      <div
        class="import-dropzone"
        :class="{ 'is-disabled': parsing }"
        @dragover.prevent
        @drop.prevent="handleImportDrop"
        @click="openImportPicker"
      >
        <div>把简历文件拖到这里，或点击选择文件</div>
        <div class="import-dropzone__hint">
          支持 PDF / DOCX / Markdown / PPTX / PNG / JPEG；一次只能选择一个文件（不超过 20MB）
        </div>
        <input
          ref="importInputRef"
          class="import-dropzone__input"
          type="file"
          accept=".pdf,.docx,.md,.markdown,.pptx,.png,.jpg,.jpeg"
          @click.stop
          @change="handleImportInputChange"
        />
      </div>
      <div v-if="importFiles.length" class="import-file-list">
        <div
          v-for="(file, index) in importFiles"
          :key="`${file.name}-${index}`"
          class="import-file"
        >
          <span class="import-file__name">{{ file.name }}</span>
          <el-button link :disabled="parsing" @click.stop="removeImportFile(index)">移除</el-button>
        </div>
      </div>
      <el-alert v-if="importError" type="error" :closable="false" :title="importError" show-icon />
      <div v-if="parsing" class="import-progress">正在解析，请稍候…</div>
      <template #footer>
        <el-button :disabled="parsing" @click="closeImportDialog">取消</el-button>
        <el-button
          type="primary"
          :loading="parsing"
          :disabled="!importFiles.length"
          @click="startImport"
          >开始解析</el-button
        >
      </template>
    </el-dialog>

    <el-dialog
      v-model="unsavedDialogVisible"
      title="有未保存的修改"
      width="560px"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      :show-close="false"
    >
      <div class="unsaved-tip">以下简历有未保存的修改：{{ dirtyAliases }}</div>
      <template #footer>
        <div class="unsaved-actions">
          <el-button type="danger" plain @click="discardAndClose">放弃未保存的内容</el-button>
          <div>
            <el-button @click="jumpToDirty">跳转到未保存的条目</el-button>
            <el-button type="primary" @click="saveAllAndClose">保存所有内容</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { ElForm, ElButton, ElAlert, ElMessageBox, ElMessage } from 'element-plus'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { ArrowUp, ArrowDown, Delete, Plus, EditPen, Upload } from '@element-plus/icons-vue'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import {
  MAX_RESUME_ALIAS_LENGTH,
  MAX_RESUME_COUNT,
  createResumeId,
  normalizeResumeContent,
  resumeContentEnoughDetect,
  type ResumeContent,
  type ResumeEntry,
  type ResumeImportMeta
} from '../../../../common/utils/resume'
import { BOSS_CITY_NAMES } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import {
  MAX_IMPORT_FILE_SIZE,
  isSupportedResumeFile,
  resumeAliasFromFileName
} from '../../../../common/utils/resume-import'
import AiTextField from './AiTextField.vue'
import { classifyResumeImportError } from './import-error'

interface EditorEntry {
  id: string
  alias: string
  content: ResumeContent
  enabled: boolean
  saved: boolean
  baselineAlias: string
  baselineContent: ResumeContent | null
  baselineKey: string
  createdAt: number
  updatedAt: number
  source: ResumeEntry['source']
  importMeta?: ResumeImportMeta
}

const gtagRenderer = (name, params?: object) => {
  return baseGtagRenderer(name, {
    scene: 'resume-editor',
    ...params
  })
}

const cityOptions = BOSS_CITY_NAMES
const genderOptions = ['男', '女', '其他']
const degreeOptions = ['大专', '本科', '硕士', '博士', '其他']
const politicalStatusOptions = [
  '中共党员',
  '中共预备党员',
  '共青团员',
  '群众',
  '民主党派',
  '无党派人士',
  '其他'
]

// 城市清单只用于便捷选择；导入值不在清单时仍可显示与保存
const formRef = ref<InstanceType<typeof ElForm>>()
const entries = ref<EditorEntry[]>([])
const selectedId = ref('')
const loadError = ref('')
const saving = ref(false)
const unsavedDialogVisible = ref(false)
const importDialogVisible = ref(false)
const importFiles = ref<File[]>([])
const importError = ref('')
const parsing = ref(false)
const importInputRef = ref<HTMLInputElement | null>(null)
const sidebarListRef = ref<HTMLElement | null>(null)

/** 新增/导入后把新条目滚动到可视区域（列表本身是滚动容器） */
async function scrollSelectedIntoView() {
  await nextTick()
  const active = sidebarListRef.value?.querySelector('.resume-sidebar__item.is-active')
  active?.scrollIntoView?.({ block: 'nearest' })
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
const keyOf = (alias: string, content: ResumeContent) =>
  JSON.stringify({ alias, content })

function formatRangeText(start?: string | null, end?: string | null) {
  const from = (start ?? '').trim()
  const to = (end ?? '').trim()
  if (from && to) return `${from} 至 ${to}`
  if (from) return `${from} 至今`
  if (to) return `至 ${to}`
  return ''
}

function getNewWorkExpItem() {
  return {
    company: '',
    endYearMon: '',
    positionName: '',
    startYearMon: '',
    performance: '',
    workDescription: ''
  }
}
function getNewProjExpItem() {
  return {
    name: '',
    endYearMon: '',
    roleName: '',
    startYearMon: '',
    performance: '',
    projectDescription: ''
  }
}
function getNewEducationItem() {
  return {
    school: '',
    degree: '',
    startYear: '',
    endYear: '',
    major: '',
    inSchoolDescription: ''
  }
}

const getEmptyFormContent = (): ResumeContent => ({
  name: '',
  workYearDesc: '',
  expectJob: '',
  userDescription: '',
  expectSalary: ['', ''],
  geekWorkExpList: [getNewWorkExpItem()],
  geekProjExpList: [getNewProjExpItem()],
  birthday: '',
  expectCity: '',
  email: '',
  phone: '',
  workStartYearMon: '',
  gender: '',
  wechat: '',
  hometown: '',
  politicalStatus: '',
  educationList: []
})

const formContent = ref<ResumeContent>(getEmptyFormContent())

const selectedEntry = computed(
  () => entries.value.find((entry) => entry.id === selectedId.value) ?? null
)

const dirtyAliases = computed(() =>
  entries.value
    .filter(isDirty)
    .map((entry) => entry.alias)
    .join('、')
)

const canRestore = computed(() => Boolean(selectedEntry.value?.saved))

const formContentForElForm = computed(() => {
  const valueMap = {}
  formContent.value.geekWorkExpList?.forEach((item, i) => {
    valueMap[`geekWorkExpList_${i}_company`] = item.company
  })
  formContent.value.geekProjExpList?.forEach((item, i) => {
    valueMap[`geekProjExpList_${i}_name`] = item.name
  })
  return valueMap
})

const formRulesForElForm = computed(() => {
  const valueMap = {}
  formContent.value.geekWorkExpList.forEach((_, i) => {
    valueMap[`geekWorkExpList_${i}_company`] = [
      { required: true, message: '请输入公司名称' },
      {
        trigger: 'blur',
        validator(_, value, cb) {
          if (!value?.trim()) cb('请输入公司名称')
          else cb()
        }
      }
    ]
  })
  formContent.value.geekProjExpList.forEach((_, i) => {
    valueMap[`geekProjExpList_${i}_name`] = [
      { required: true, message: '请输入项目名称' },
      {
        trigger: 'blur',
        validator(_, value, cb) {
          if (!value?.trim()) cb('请输入项目名称')
          else cb()
        }
      }
    ]
  })
  return valueMap
})

const hasText = (value: unknown) => typeof value === 'string' && value.trim() !== ''

function hasContent(content: ResumeContent): boolean {
  const basicFields = [
    content.name,
    content.workYearDesc,
    content.expectJob,
    content.userDescription,
    content.birthday,
    content.expectCity,
    content.email,
    content.phone,
    content.workStartYearMon,
    content.gender,
    content.wechat,
    content.hometown,
    content.politicalStatus
  ]
  if (basicFields.some(hasText)) return true
  if ((content.expectSalary ?? []).some(hasText)) return true
  const listFields = [
    ...(content.geekWorkExpList ?? []),
    ...(content.geekProjExpList ?? []),
    ...(content.educationList ?? [])
  ]
  return listFields.some((item) =>
    Object.values(item as Record<string, unknown>).some(hasText)
  )
}

function isDirty(entry: EditorEntry): boolean {
  if (!entry.saved) return hasContent(entry.content)
  return keyOf(entry.alias, entry.content) !== entry.baselineKey
}

function toEditorEntry(entry: ResumeEntry): EditorEntry {
  const content = normalizeResumeContent(entry.content)
  return {
    id: entry.id,
    alias: entry.alias,
    content,
    enabled: entry.enabled !== false,
    saved: true,
    baselineAlias: entry.alias,
    baselineContent: clone(content),
    baselineKey: keyOf(entry.alias, content),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    source: entry.source,
    importMeta: entry.importMeta
  }
}

function toResumeEntry(entry: EditorEntry): ResumeEntry {
  return {
    schemaVersion: 2,
    id: entry.id,
    alias: entry.alias,
    name: entry.alias,
    enabled: entry.enabled !== false,
    content: clone(entry.content),
    createdAt: entry.createdAt,
    updatedAt: Date.now(),
    source: entry.source,
    ...(entry.importMeta ? { importMeta: clone(entry.importMeta) } : {})
  }
}

function nextAlias(): string {
  const used = new Set(entries.value.map((entry) => entry.alias))
  let index = 1
  while (used.has(`简历${index}`)) index += 1
  return `简历${index}`
}

function createBlankDraft(alias = nextAlias()): EditorEntry {
  const content = getEmptyFormContent()
  return {
    id: createResumeId(),
    alias,
    content,
    enabled: true,
    saved: false,
    baselineAlias: alias,
    baselineContent: null,
    baselineKey: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    source: 'manual'
  }
}

function selectEntry(id: string) {
  if (id === selectedId.value) return
  const entry = entries.value.find((item) => item.id === id)
  if (!entry) return
  selectedId.value = id
  formContent.value = entry.content
  gtagRenderer('resume_switched')
}

async function loadLibrary() {
  loadError.value = ''
  try {
    const list = (await electron.ipcRenderer.invoke('resume-library:list')) as ResumeEntry[]
    entries.value = (list ?? []).map(toEditorEntry)
  } catch (err) {
    loadError.value = `原文件不会被修改或删除，请检查 ~/.geekgeekrun/config/resumes.json。${
      err instanceof Error ? err.message : String(err)
    }`
    gtagRenderer('resume_library_load_failed')
    return
  }
  const initialEntry = entries.value[0] ?? null
  selectedId.value = initialEntry?.id ?? ''
  formContent.value = initialEntry?.content ?? getEmptyFormContent()
}

function applySavedList(list: ResumeEntry[], savedIds: string[]) {
  const byId = new Map((list ?? []).map((entry) => [entry.id, entry]))
  const savedIdSet = new Set(savedIds)
  entries.value.forEach((entry) => {
    if (!savedIdSet.has(entry.id)) return
    const saved = byId.get(entry.id)
    if (!saved) return
    entry.saved = true
    entry.alias = saved.alias
    entry.enabled = saved.enabled !== false
    entry.updatedAt = saved.updatedAt
    // 用磁盘上归一化后的内容回填，保证 baseline 与内存内容的键序一致，
    // 否则保存后 isDirty 仍为 true（蓝点不消失、关窗误弹未保存确认）
    entry.content = clone(saved.content)
    entry.baselineAlias = saved.alias
    entry.baselineContent = clone(saved.content)
    entry.baselineKey = keyOf(saved.alias, entry.content)
    if (entry.id === selectedId.value) formContent.value = entry.content
  })
}

function validateEntryContent(entry: EditorEntry): string | null {
  const workIndex = (entry.content.geekWorkExpList ?? []).findIndex(
    (item) => !item.company?.trim()
  )
  if (workIndex >= 0) return `工作经历第 ${workIndex + 1} 条缺少公司名称`
  const projIndex = (entry.content.geekProjExpList ?? []).findIndex((item) => !item.name?.trim())
  if (projIndex >= 0) return `项目经历第 ${projIndex + 1} 条缺少项目名称`
  return null
}

async function confirmContentEnough(content: ResumeContent): Promise<boolean> {
  if (resumeContentEnoughDetect({ content })) return true
  try {
    gtagRenderer('rc_not_enough_dialog_show')
    await ElMessageBox.confirm(
      `简历内容可能不够充足（各个部分内容长度相加 <800 字）<br />对于自动开聊-AI筛选开启-使用简历进行匹配：开聊/标记不合适可能不准<br />对于已读不回自动提醒：后续大模型根据简历生成的内容将会有较大概率不符合预期（例如相同内容重复生成、生成预期之外的内容）<br /><br />要继续保存吗？`,
      {
        cancelButtonText: '不，我再改改',
        confirmButtonText: '是的，继续保存',
        closeOnClickModal: false,
        closeOnPressEscape: false,
        dangerouslyUseHTMLString: true
      }
    )
    return true
  } catch {
    return false
  }
}

async function requestClose() {
  await electron.ipcRenderer.invoke('resume-editor:confirm-close')
}

async function saveCurrent(): Promise<boolean> {
  const entry = selectedEntry.value
  if (!entry) return false
  try {
    await formRef.value?.validate()
  } catch {
    return false
  }
  gtagRenderer('submit_clicked')
  if (!(await confirmContentEnough(entry.content))) return false
  saving.value = true
  try {
    const list = (await electron.ipcRenderer.invoke(
      'resume-library:save-entry',
      toResumeEntry(entry)
    )) as ResumeEntry[]
    applySavedList(list, [entry.id])
    gtagRenderer('submit_done')
  } catch (err) {
    console.error(err)
    ElMessage.error({ message: '保存失败，请重试', grouping: true })
    return false
  } finally {
    saving.value = false
  }
  // 保存只落盘，不关闭窗口；关闭只走右上角按钮的未保存守卫
  ElMessage.success({ message: '保存成功', grouping: true })
  return true
}

async function saveAllAndClose() {
  const dirty = entries.value.filter(isDirty)
  for (const entry of dirty) {
    const error = validateEntryContent(entry)
    if (error) {
      unsavedDialogVisible.value = false
      selectEntry(entry.id)
      nextTick(() => formRef.value?.validate?.().catch(() => void 0))
      ElMessage.error({ message: error, grouping: true })
      return
    }
  }
  saving.value = true
  try {
    const list = (await electron.ipcRenderer.invoke(
      'resume-library:save-all',
      entries.value.map(toResumeEntry)
    )) as ResumeEntry[]
    applySavedList(
      list,
      entries.value.map((item) => item.id)
    )
    unsavedDialogVisible.value = false
    await requestClose()
  } catch (err) {
    console.error(err)
    ElMessage.error({ message: '保存失败，请重试', grouping: true })
  } finally {
    saving.value = false
  }
}

function discardAndClose() {
  gtagRenderer('discard_unsaved_clicked')
  unsavedDialogVisible.value = false
  void requestClose()
}

function jumpToDirty() {
  gtagRenderer('jump_to_dirty_clicked')
  const first = entries.value.find(isDirty)
  if (first) {
    selectEntry(first.id)
    nextTick(() => formRef.value?.clearValidate?.())
  }
  unsavedDialogVisible.value = false
}

async function handleRequestClose() {
  if (!entries.value.some(isDirty)) {
    await requestClose()
    return
  }
  unsavedDialogVisible.value = true
}

function restoreCurrent() {
  const entry = selectedEntry.value
  if (!entry?.saved || !entry.baselineContent) return
  // 别名是即时保存的库级操作，这里只恢复内容
  entry.content = clone(entry.baselineContent)
  formContent.value = entry.content
  nextTick(() => formRef.value?.clearValidate?.())
  gtagRenderer('restore_current_clicked')
}

function addEntry() {
  if (entries.value.length >= MAX_RESUME_COUNT) {
    ElMessage.warning({ message: `最多保存 ${MAX_RESUME_COUNT} 份简历，请先删除不需要的` })
    return
  }
  const draft = createBlankDraft()
  entries.value.push(draft)
  selectEntry(draft.id)
  void scrollSelectedIntoView()
  gtagRenderer('resume_added')
}

async function renameEntry(entry: EditorEntry) {
  try {
    const { value } = await ElMessageBox.prompt('请输入别名', '设置别名', {
      inputValue: entry.alias,
      inputValidator: (input: string) => {
        const text = (input ?? '').trim()
        if (!text) return '别名不能为空'
        if (text.length > MAX_RESUME_ALIAS_LENGTH) {
          return `别名不超过 ${MAX_RESUME_ALIAS_LENGTH} 个字符`
        }
        return true
      },
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      closeOnClickModal: false,
      closeOnPressEscape: false
    })
    const alias = value.trim()
    if (entry.saved) {
      // 已保存简历：别名立即落盘，不属于「未保存内容」
      try {
        await electron.ipcRenderer.invoke('resume-library:rename', {
          id: entry.id,
          alias
        })
        entry.alias = alias
        entry.baselineAlias = alias
        if (entry.baselineContent) {
          entry.baselineKey = keyOf(alias, entry.baselineContent)
        }
      } catch (err) {
        console.error(err)
        ElMessage.error({ message: '别名保存失败，请重试', grouping: true })
        return
      }
    } else {
      // 新草稿：本地立即生效，首次保存时落盘
      entry.alias = alias
    }
    gtagRenderer('resume_alias_changed')
  } catch {
    // 取消
  }
}

async function deleteEntry(entry: EditorEntry) {
  try {
    await ElMessageBox.confirm(
      `确定删除简历「${entry.alias}」吗？删除后不可恢复。`,
      '删除简历',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
  } catch {
    return
  }
  if (entry.saved) {
    try {
      await electron.ipcRenderer.invoke('resume-library:delete', entry.id)
    } catch (err) {
      console.error(err)
      ElMessage.error({ message: '删除失败，请重试', grouping: true })
      return
    }
  }
  entries.value = entries.value.filter((item) => item.id !== entry.id)
  if (entries.value.length === 0) {
    // 允许删空：不自动创建草稿，主区显示空态
    selectedId.value = ''
    formContent.value = getEmptyFormContent()
  } else if (selectedId.value === entry.id) {
    selectEntry(entries.value[0].id)
  }
  gtagRenderer('resume_deleted')
}

async function toggleEntryEnabled(entry: EditorEntry, value: boolean) {
  if (!entry.saved) {
    entry.enabled = value
    gtagRenderer('resume_enabled_toggled')
    return
  }
  try {
    await electron.ipcRenderer.invoke('resume-library:set-enabled', {
      id: entry.id,
      enabled: value
    })
    entry.enabled = value
    gtagRenderer('resume_enabled_toggled')
  } catch (err) {
    console.error(err)
    ElMessage.error({ message: '保存启用状态失败，请重试', grouping: true })
  }
}

// #region 文件导入

function openImportPicker() {
  if (parsing.value) return
  importInputRef.value?.click()
}

function addImportFiles(files: File[]) {
  importError.value = ''
  if (!files.length) return
  if (files.length > 1) {
    ElMessage.warning({ message: '一次只能导入一个文件，已使用第一个', grouping: true })
  }
  const file = files[0]
  if (!isSupportedResumeFile(file.name)) {
    importError.value = `不支持的文件类型：${file.name}（支持 PDF、DOCX、Markdown、PPTX、PNG、JPEG）`
    return
  }
  if (file.size > MAX_IMPORT_FILE_SIZE) {
    importError.value = `文件过大（上限 20MB）：${file.name}`
    return
  }
  importFiles.value = [file]
}

function handleImportInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  addImportFiles(Array.from(input.files ?? []))
  input.value = ''
}

function handleImportDrop(event: DragEvent) {
  if (parsing.value) return
  addImportFiles(Array.from(event.dataTransfer?.files ?? []))
}

function removeImportFile(index: number) {
  importFiles.value.splice(index, 1)
}

function closeImportDialog() {
  if (parsing.value) return
  importDialogVisible.value = false
  importError.value = ''
  importFiles.value = []
}

function mapImportError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (message.includes('LLM_CONFIG_MISSING')) {
    return '没有可用的大语言模型配置，请先在「全局设置 → 配置大语言模型」中配置'
  }
  if (message.includes('NO_CONTENT')) {
    return '没有从文件中提取到可用内容；扫描件 PDF 请导出为 PNG/JPEG 后再导入'
  }
  if (message.includes('INVALID_FILE_PAYLOAD')) return '文件读取失败，请重试'
  if (message.includes('IMAGE_INPUT_FAILED')) {
    return '当前模型可能不支持图片输入，请更换支持视觉的模型，或改用文本类文件'
  }
  if (message.includes('EMPTY_RESUME')) {
    return '解析失败：未从文件中识别到简历内容（不会编造内容），请确认文件包含简历或更换文件'
  }
  if (message.includes('INVALID_RESUME_JSON')) {
    return '模型返回的内容无法解析，请重试或更换模型'
  }
  if (message.includes('INSUFFICIENT_BALANCE')) {
    return '模型账户余额不足或额度已用完，请充值或更换模型'
  }
  if (message.includes('AUTH_FAILED')) {
    return '模型密钥无效或没有权限，请检查「全局设置 → 配置大语言模型」'
  }
  if (message.includes('RATE_LIMITED')) {
    return '模型请求过于频繁，请稍后重试'
  }
  if (message.includes('SERVER_UNAVAILABLE')) {
    return '模型服务商暂时不可用，请稍后重试'
  }
  if (message.includes('NETWORK_ERROR')) {
    return '网络连接失败，请检查网络后重试'
  }
  if (
    message.includes('UNSUPPORTED_FILE') ||
    message.includes('TOO_MANY_FILES') ||
    message.includes('FILE_TOO_LARGE') ||
    message.includes('NO_FILES')
  ) {
    return message.replace(/^.*?Error:\s*/, '')
  }
  return `解析失败：${message}`
}

function applyImportedResume(
  result: { content: unknown; warnings?: string[]; fileNames?: string[]; model?: string },
  firstFileName: string
) {
  const content = normalizeResumeContent(result.content)
  const fileNames = result.fileNames ?? []
  const alias = resumeAliasFromFileName(fileNames[0] ?? firstFileName, nextAlias())
  const importMeta: ResumeImportMeta = {
    fileNames,
    parsedAt: Date.now(),
    model: result.model ?? ''
  }
  const current = selectedEntry.value
  if (current && !current.saved && !hasContent(current.content)) {
    // 当前是空白未保存草稿：直接复用它，避免留下两份空草稿
    current.alias = alias
    current.content = content
    current.source = 'import'
    current.importMeta = importMeta
    formContent.value = content
  } else {
    if (entries.value.length >= MAX_RESUME_COUNT) {
      throw new Error('TOO_MANY_RESUMES')
    }
    const draft: EditorEntry = {
      ...createBlankDraft(alias),
      content,
      source: 'import',
      importMeta
    }
    entries.value.push(draft)
    selectEntry(draft.id)
  }
  void scrollSelectedIntoView()
  gtagRenderer('resume_imported')
}

async function startImport() {
  if (!importFiles.value.length || parsing.value) return
  parsing.value = true
  importError.value = ''
  gtagRenderer('resume_import_started', { file_count: importFiles.value.length })
  try {
    const files = await Promise.all(
      importFiles.value.map(async (file) => ({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer())
      }))
    )
    const result = (await electron.ipcRenderer.invoke('resume-library:parse-files', {
      files
    })) as {
      content: unknown
      warnings?: string[]
      fileNames?: string[]
      model?: string
    }
    applyImportedResume(result, importFiles.value[0]?.name ?? '')
    importDialogVisible.value = false
    importFiles.value = []
    if (result.warnings?.length) {
      ElMessage.warning({ message: result.warnings.join('；'), duration: 8000, grouping: true })
    } else {
      ElMessage.success({ message: '简历解析完成，请检查后保存', grouping: true })
    }
  } catch (err) {
    console.error(err)
    importError.value = mapImportError(err)
    gtagRenderer('resume_import_failed', { error_code: classifyResumeImportError(err) })
  } finally {
    parsing.value = false
  }
}

// #endregion

// #region 工作经历

function addWorkExp() {
  formContent.value.geekWorkExpList.push(getNewWorkExpItem())
  gtagRenderer('resume_work_exp_added')
}
function moveWorkExpUp(index) {
  ;[formContent.value.geekWorkExpList[index], formContent.value.geekWorkExpList[index - 1]] = [
    formContent.value.geekWorkExpList[index - 1],
    formContent.value.geekWorkExpList[index]
  ]
  gtagRenderer('resume_work_exp_moved_up')
}
function moveWorkExpDown(index) {
  ;[formContent.value.geekWorkExpList[index], formContent.value.geekWorkExpList[index + 1]] = [
    formContent.value.geekWorkExpList[index + 1],
    formContent.value.geekWorkExpList[index]
  ]
  gtagRenderer('resume_work_exp_moved_down')
}
function removeWorkExp(index) {
  formContent.value.geekWorkExpList.splice(index, 1)
  gtagRenderer('resume_work_exp_removed')
}

// #endregion

// #region 项目经历

function addProjExp() {
  formContent.value.geekProjExpList.push(getNewProjExpItem())
  gtagRenderer('resume_proj_exp_added')
}
function moveProjExpUp(index) {
  ;[formContent.value.geekProjExpList[index], formContent.value.geekProjExpList[index - 1]] = [
    formContent.value.geekProjExpList[index - 1],
    formContent.value.geekProjExpList[index]
  ]
  gtagRenderer('resume_proj_exp_moved_up')
}
function moveProjExpDown(index) {
  ;[formContent.value.geekProjExpList[index], formContent.value.geekProjExpList[index + 1]] = [
    formContent.value.geekProjExpList[index + 1],
    formContent.value.geekProjExpList[index]
  ]
  gtagRenderer('resume_proj_exp_moved_down')
}
function removeProjExp(index) {
  formContent.value.geekProjExpList.splice(index, 1)
  gtagRenderer('resume_proj_exp_removed')
}

// #endregion

// #region 教育经历

function addEducation() {
  formContent.value.educationList = formContent.value.educationList ?? []
  formContent.value.educationList.push(getNewEducationItem())
  gtagRenderer('resume_education_added')
}
function moveEducationUp(index) {
  const list = formContent.value.educationList ?? []
  ;[list[index], list[index - 1]] = [list[index - 1], list[index]]
  gtagRenderer('resume_education_moved_up')
}
function moveEducationDown(index) {
  const list = formContent.value.educationList ?? []
  ;[list[index], list[index + 1]] = [list[index + 1], list[index]]
  gtagRenderer('resume_education_moved_down')
}
function removeEducation(index) {
  formContent.value.educationList?.splice(index, 1)
  gtagRenderer('resume_education_removed')
}

// #endregion

onMounted(async () => {
  electron.ipcRenderer.on('resume-editor:request-close', handleRequestClose)
  await loadLibrary()
  gtagRenderer('resume_editor_mounted')
})

onUnmounted(() => {
  electron.ipcRenderer.removeListener('resume-editor:request-close', handleRequestClose)
})
</script>

<style lang="scss" scoped>
.resume-editor-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;

  .resume-editor-layout {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .resume-sidebar {
    display: flex;
    flex-direction: column;
    width: 300px;
    flex-shrink: 0;
    border-right: 1px solid var(--app-resume-sidebar-border);
    background-color: var(--app-resume-sidebar-bg);
    padding: 12px 8px;
    gap: 8px;
  }

  .resume-sidebar__list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow: auto;
    flex: 1;
  }

  .resume-sidebar__actions {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    padding: 6px 0 2px;

    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }

  .resume-sidebar__action {
    flex: 1 1 0;
    min-width: 0;
    margin-left: 0;
    padding-left: 4px;
    padding-right: 4px;
  }

  .resume-sidebar__action-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .resume-sidebar__item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 6px;
    cursor: pointer;
    min-height: 32px;

    /* 小蓝点与两个操作按钮使用同一间距 */
    :deep(.el-button + .el-button) {
      margin-left: 0;
    }

    &:hover {
      background-color: var(--app-resume-item-hover-bg);
    }

    &.is-active {
      background-color: var(--app-resume-item-active-bg);
    }
  }

  .resume-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 320px;
    color: var(--el-text-color-secondary);
  }

  .resume-empty__title {
    font-size: 16px;
    color: var(--el-text-color-regular);
  }

  .resume-empty__hint {
    font-size: 13px;
  }

  .resume-sidebar__enabled {
    flex-shrink: 0;
    margin-right: 2px;
  }

  .resume-sidebar__alias {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .resume-sidebar__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--el-color-primary);
    flex-shrink: 0;
  }

  .resume-sidebar__icon {
    padding: 0;
  }

  .resume-main-column {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }

  .resume-main {
    flex: 1;
    overflow: auto;
    padding: 12px 20px 20px;
  }

  .resume-main__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  .resume-main__title {
    font-size: 16px;
    font-weight: 600;
  }

  .resume-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 10px;
  }

  /* w100% 不是 UnoCSS 的有效写法；日期选择器默认 220px 会撑出横向滚动条 */
  :deep(.el-date-editor) {
    width: 100%;
    box-sizing: border-box;
  }

  /* 只统一「项目业绩」这类 AI 字段头与「在校经历」这一处 label 的间距 */
  :deep(.resume-inschool-item .el-form-item__label) {
    margin-top: 8px;
    margin-bottom: 0;
  }

  .resume-grid--2 {
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    width: 100%;
  }

  .resume-exp-row {
    display: flex;
    gap: 12px;
  }

  .resume-exp-actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
    height: fit-content;
    margin-top: 0;

    /* Element Plus 会给相邻 el-button 加 12px margin-left，纵向排列时会左右错位 */
    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }

  .resume-exp-body {
    flex: 1;
    min-width: 0;
  }

  .resume-exp-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 220px minmax(0, 1fr);
    gap: 10px;
  }

  .resume-exp-grid--proj {
    grid-template-columns: minmax(0, 1fr) 220px minmax(0, 1fr);
  }

  .resume-edu-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
    grid-auto-rows: auto;
  }

  .resume-section {
    width: 100%;
    min-width: 0;
  }

  .resume-section-label {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    font-size: 14px;
    line-height: 22px;
    color: var(--el-text-color-regular);

    /* 没有条目时，新增按钮放到标签下方 */
    &.is-empty {
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
  }

  .resume-sep {
    height: 1px;
    background-color: var(--app-border-divider);
    margin: 20px 0;
  }

  .resume-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-sizing: border-box;
    padding: 10px 20px;
    width: 100%;
  }

  footer {
    background-color: var(--app-fill-subtle);
    flex-shrink: 0;
    margin-left: 0;
  }

  /* 左侧栏通底：布局占满整个窗口高度，footer 只属于右侧内容列 */
  .resume-editor-layout {
    flex: 1;
    min-height: 0;
  }

  .resume-load-error {
    padding: 40px;
  }

  .resume-load-error__actions {
    margin-top: 16px;
  }

  .unsaved-tip {
    line-height: 1.6;
  }

  .unsaved-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .import-dropzone {
    border: 1px dashed #c0c4cc;
    border-radius: 8px;
    padding: 24px;
    text-align: center;
    cursor: pointer;
    color: var(--el-text-color-regular);

    &:hover {
      border-color: var(--el-color-primary);
    }

    &.is-disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
  }

  .import-dropzone__hint {
    margin-top: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    line-height: 1.5;
  }

  .import-dropzone__input {
    display: none;
  }

  .import-file-list {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .import-file {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background-color: var(--app-resume-import-file-bg);
    border-radius: 4px;
    padding: 4px 8px;
  }

  .import-file__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .import-progress {
    margin-top: 12px;
    text-align: center;
    color: var(--el-color-primary);
  }
}

.resume-editor-form.el-form {
  .el-form-item__error--inline {
    margin-left: 0;
    margin-top: 10px;
  }
}
</style>

<style lang="scss">
/* 简历维护窗口只有这一页：去掉最外层（html/body）的滚动条，
   滚动只发生在侧栏列表与右侧表单内部 */
html,
body {
  height: 100%;
  margin: 0;
  overflow: hidden;
}
</style>
