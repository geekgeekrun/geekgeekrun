<template>
  <div class="geek-auto-start-run-with-boss__wrap">
    <div
      class="main__wrap"
      :style="{
        display: 'flex',
        flexDirection: 'column'
      }"
    >
      <div class="form-wrap geek-auto-start-run-with-boss">
        <el-form
          ref="formRef"
          :model="formContent"
          label-position="top"
          :rules="formRules"
          :validate-on-rule-change="false"
        >
          <el-card class="config-section">
            <div class="job-filter-mode-wrap">
              <!-- 历史记录 / 收藏的入口：点开抽屉，内容随当前选中的筛选方式（单选）切换 -->
              <div class="job-filter-mode-entries">
                <el-button
                  link
                  type="primary"
                  data-testid="open-filter-history"
                  @click="openAssetDrawer('history')"
                  >历史记录</el-button
                >
                <el-button
                  link
                  type="primary"
                  data-testid="open-filter-favorite"
                  @click="openAssetDrawer('favorite')"
                  >收藏</el-button
                >
              </div>
            <el-tabs
              v-model="formContent.jobFilterMatchType"
              @tab-click="handleJobFilterMatchTypeTabClick"
            >
              <el-tab-pane name="regex">
                <template #label>
                  <span class="job-filter-mode-label">
                    <span
                      class="job-filter-mode-radio"
                      :class="{ 'is-checked': formContent.jobFilterMatchType === 'regex' }"
                      data-testid="job-filter-mode-radio-regex"
                      aria-hidden="true"
                    />字符串/正则匹配
                  </span>
                </template>
                <PromptAuthoringPanel :form="formContent" section="rule" />
            <el-form-item mb0>
              <div font-size-16px>职位列表筛选条件</div>
            </el-form-item>
            <el-form-item prop="expectCompanies" mb0>
              <FilterStatusRow>
                <template #head>
              <div
                font-size-14px
                flex
                mb6px
                :style="{
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  width: '100%',
                  lineHeight: '1.25em'
                }"
              >
                <div class="pl-1.25em">
                  <FilterStatusDot
                    :status="filterStatusOf('expectCompanies')"
                    label="期望投递公司"
                    test-id="filter-status-expectCompanies"
                    reset-hint="双击清空"
                    @reset="resetFilterItem('expectCompanies')"
                  />期望投递公司&nbsp;<el-tooltip
                    effect="light"
                    placement="bottom-start"
                    @show="gtagRenderer('tooltip_show_about_expect_company_figure')"
                  >
                    <template #content>
                      <img block h-270px src="../resources/intro-of-job-entry.png" />
                    </template>
                    <el-button type="text" font-size-12px
                      ><span><QuestionFilled w-1em h-1em mr2px /></span
                      >公司信息UI位置图示</el-button
                    ></el-tooltip
                  ><br /><span font-size-12px
                    ><b color-orange>逗号分隔</b>，不区分大小写；输入框留空表示不筛选</span
                  >
                </div>
                <el-dropdown @command="handleExpectCompanyTemplateClicked">
                  <el-button size="small"
                    >公司列表模板 <el-icon class="el-icon--right"><arrow-down /></el-icon
                  ></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item
                        v-for="item in expectCompanyTemplateList"
                        :key="item.name"
                        :command="item"
                        >{{ item.name }}</el-dropdown-item
                      >
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
                </template>
              <div w-full>
                <el-input
                  v-model="formContent.expectCompanies"
                  :autosize="{ minRows: 4 }"
                  max-h-8lh
                  type="textarea"
                  placeholder="置空表示“不限公司，任意公司都可以投递”"
                  @focus="handleFilterInputFocus('expectCompanies')"
                  @blur="handleExpectCompaniesBlur"
                />
              </div>
              </FilterStatusRow>
            </el-form-item>
            <div class="h-1px bg-#f0f0f0" mt16px mb8px />
            <FilterStatusRow>
              <template #head>
            <div
              ref="blockCompanyNameRegExpSectionEl"
              font-size-14px
              flex
              :style="{
                justifyContent: 'space-between',
                alignItems: 'baseline',
                width: '100%',
                lineHeight: '1.25em'
              }"
            >
              <div mb6px class="pl-1.25em">
                <FilterStatusDot
                  :status="filterStatusOf('blockCompanyNameRegExpStr')"
                  label="不期望投递公司正则"
                  test-id="filter-status-blockCompanyNameRegExpStr"
                  @reset="resetFilterItem('blockCompanyNameRegExpStr')"
                />不期望投递公司<b color-orange>正则</b>&nbsp;<el-tooltip
                  effect="light"
                  placement="bottom-start"
                  @show="gtagRenderer('tooltip_show_about_expect_company_figure')"
                >
                  <template #content>
                    <img block h-270px src="../resources/intro-of-job-entry.png" />
                  </template>
                  <el-button type="text" font-size-12px
                    ><span><QuestionFilled w-1em h-1em mr2px /></span>公司信息UI位置图示</el-button
                  ></el-tooltip
                ><br /><span font-size-12px
                  ><b color-orange>正则表达式</b>，不区分大小写；输入框留空表示不筛选；<span
                    color-orange
                    >优先级高于上方“期望投递公司”</span
                  ><br />请<b color-red>小心验证</b
                  >你编写的正则，填写太过于宽泛的正则（例如`.*`）将导致任何职位都不会开聊</span
                >
              </div>
              <el-dropdown @command="handleBlockCompanyNameRegExpTemplateClicked">
                <el-button size="small"
                  >公司列表模板 <el-icon class="el-icon--right"><arrow-down /></el-icon
                ></el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="item in blockCompanyNameRegExpTemplateList"
                      :key="item.name"
                      :command="item"
                      >{{ item.name }}</el-dropdown-item
                    >
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
              </template>
            <div
              class="block-company-filter-wrap"
              :style="{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '10px'
              }"
            >
              <div w-full>
                <el-form-item prop="blockCompanyNameRegExpStr" mb0 w-full>
                  <el-input
                    v-model="formContent.blockCompanyNameRegExpStr"
                    :autosize="{ minRows: 4 }"
                    max-h-8lh
                    type="textarea"
                    placeholder="置空表示“不限公司，任意公司都不会被标记为不合适”"
                    @focus="handleFilterInputFocus('blockCompanyNameRegExpStr')"
                    @blur="handleBlockCompanyRegExpBlur"
                  />
                </el-form-item>
              </div>
              <div
                v-if="false"
                :style="{
                  width: '400px',
                  paddingLeft: '10px',
                  flex: `0 0 auto`,
                  ...(formContent.blockCompanyNameRegExpStr?.length
                    ? {
                        borderLeft: '1px solid var(--el-border-color-light)'
                      }
                    : {
                        borderLeft: '1px solid transparent',
                        visibility: 'hidden',
                        opacity: 0
                      })
                }"
              >
                <el-form-item
                  mb10px
                  :style="{
                    width: '100%'
                  }"
                >
                  <div font-size-12px>当前职位对应公司名称与不期望投递公司正则匹配时：</div>
                  <el-select
                    v-model="formContent.blockCompanyNameRegMatchStrategy"
                    @change="
                      (value) => gtagRenderer('block_company_match_strategy_changed', { value })
                    "
                  >
                    <el-option
                      v-for="op in strategyOptionWhenCurrentJobNotMatch"
                      :key="op.value"
                      :label="op.name"
                      :value="op.value"
                      >{{ op.name }}</el-option
                    >
                  </el-select>
                </el-form-item>
              </div>
            </div>
            </FilterStatusRow>
            <div class="h-1px bg-#f0f0f0" mt16px mb16px />
            <div mt16px>
              <FilterStatusRow>
                <template #head>
              <div font-size-14px mb8px class="pl-1.25em"><FilterStatusDot
                    :status="filterStatusOf('expectCityList')"
                    label="工作地"
                    test-id="filter-status-expectCityList"
                    @reset="resetFilterItem('expectCityList')"
                  />工作地</div>
                </template>
              <div
                :style="{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '10px'
                }"
              >
                <el-form-item prop="expectCityList" mb0 :style="{ flex: 1, minWidth: 0 }">
                  <div
                    font-size-12px
                    :style="{
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      width: '100%'
                    }"
                  >
                    <city-chooser v-model="formContent.expectCityList">
                      <template #default="{ modelValue, showDialog, clearValue }">
                        <div v-if="modelValue?.length">
                          <div>当前已选择城市：</div>
                          <div flex flex-wrap gap-10px>
                            <el-tag v-for="it in modelValue" :key="it">
                              {{ it }}
                            </el-tag>
                          </div>
                        </div>
                        <div v-else>
                          <div>当前未选择任何期望城市，将不会按照城市进行筛选</div>
                        </div>
                        <div
                          line-height-1
                          :style="{
                            marginTop: modelValue?.length ? '10px' : ''
                          }"
                        >
                          <el-button
                            size="small"
                            type="primary"
                            @click="
                              () => {
                                // isDialogVisible = true
                                showDialog()
                                gtagRenderer('choose_city_entry_button_clicked')
                              }
                            "
                            >选择城市</el-button
                          >
                          <el-button
                            v-if="modelValue?.length"
                            size="small"
                            type="danger"
                            @click="clearValue"
                            >清空已选择的所有城市</el-button
                          >
                        </div>
                      </template>
                    </city-chooser>
                  </div>
                </el-form-item>
              </div>
              </FilterStatusRow>
            </div>
            <div class="h-1px bg-#f0f0f0" mt16px mb16px />
            <div ref="salarySectionEl" mt16px>
              <FilterStatusRow>
                <template #head>
              <div font-size-14px mb8px class="pl-1.25em"><FilterStatusDot
                    :status="filterStatusOf('expectSalaryTypeList')"
                    label="薪资"
                    test-id="filter-status-expectSalaryTypeList"
                    @reset="resetFilterItem('expectSalaryTypeList')"
                  />薪资</div>
                </template>
              <div font-size-12px class="color-#999" mb8px>
                按页面薪酬文案的计时方式分别设置；未勾选的计薪方式不会投递。每种方式独立比较，不跨单位换算。
                AI 匹配模式下这些设置只作为生成 Prompt 的素材，运行时交给模型判断。
              </div>
              <el-form-item prop="expectSalaryTypeList" class="salary-type-form-item" mb10px>
                <div w-full>
                  <div font-size-12px mb6px>要投递的计薪方式（至少选择一项）</div>
                  <el-checkbox-group
                    v-model="formContent.expectSalaryTypeList"
                    class="flex flex-col gap-6px w400px"
                  >
                    <div
                      v-for="group in salaryTypeGroups"
                      :key="group.type"
                      :data-salary-type="group.type"
                      class="flex flex-col gap-6px"
                    >
                      <el-checkbox
                        :value="group.type"
                        @change="(checked) => handleSalaryTypeToggle(group.type, checked)"
                      >
                        {{ group.label }}
                      </el-checkbox>
                      <template v-if="group.type === SalaryType.MONTH_K">
                        <el-radio-group
                          v-model="formContent.expectSalaryCalculateWay"
                          class="ml24px leading-normal"
                          :disabled="!formContent.expectSalaryTypeList.includes(group.type)"
                          @change="handleExpectSalaryCalculateWayChanged"
                        >
                          <el-radio-button
                            v-for="op in expectSalaryCalculateWayOption"
                            :key="op.value"
                            :value="op.value"
                          >
                            {{ op.shortName }}
                          </el-radio-button>
                        </el-radio-group>
                      </template>
                      <div
                        class="ml-24px flex flex-wrap items-center gap-8px w-full"
                        :class="{ 'opacity-55': !formContent.expectSalaryTypeList.includes(group.type) }"
                      >
                        <!-- Element Plus 2.8 的 aria-disabled 只在挂载时写入；勾选状态变化时重挂载，避免可编辑输入被误判为禁用 -->
                        <el-input-number
                          class="flex-1"
                          :key="`salary-low-${group.type}-${formContent.expectSalaryTypeList.includes(group.type)}`"
                          v-model="formContent[group.lowKey]"
                          controls-position="right"
                          :min="0"
                          :step="group.step"
                          :disabled="!formContent.expectSalaryTypeList.includes(group.type)"
                          placeholder="不限"
                          @change="
                            () => {
                              gtagRenderer('expect_salary_low_changed')
                              ensureSalaryRangeGroupCorrect(group)
                            }
                          "
                        >
                          <template #prefix>下限</template>
                          <template #suffix>
                            <template v-if="formContent[group.lowKey]">{{
                              salaryUnitForGroup(group)
                            }}</template>
                          </template>
                        </el-input-number>
                        <i class="font-size-14px">-</i>
                        <el-input-number
                          class="flex-1"
                          :key="`salary-high-${group.type}-${formContent.expectSalaryTypeList.includes(group.type)}`"
                          v-model="formContent[group.highKey]"
                          controls-position="right"
                          :min="0"
                          :step="group.step"
                          :disabled="!formContent.expectSalaryTypeList.includes(group.type)"
                          placeholder="不限"
                          @change="
                            () => {
                              gtagRenderer('expect_salary_high_changed')
                              ensureSalaryRangeGroupCorrect(group)
                            }
                          "
                        >
                          <template #prefix>上限</template>
                          <template #suffix>
                            <template v-if="formContent[group.highKey]">{{
                              salaryUnitForGroup(group)
                            }}</template>
                          </template>
                        </el-input-number>
                      </div>
                      <div
                        v-if="
                          group.type === SalaryType.MONTH_K &&
                          formContent.expectSalaryTypeList.includes(group.type) &&
                          formContent.expectSalaryCalculateWay === SalaryCalculateWay.ANNUAL_PACKAGE &&
                          (formContent.expectSalaryLow || formContent.expectSalaryHigh)
                        "
                        class="ml-24px mt8px"
                        font-size-12px
                      >
                        <div font-size-12px lh-1.5em>薪资范围满足以下条件的职位将会被匹配</div>
                        <div>
                          <div flex flex-nowrap flex-items-start text-left mt16px>
                            <template
                              v-for="(mGroup, index) in [
                                [12, 13, 14, 15, 16, 17, 18],
                                [19, 20, 21, 22, 23, 24]
                              ]"
                              :key="index"
                            >
                              <table
                                class="flex-1"
                                :style="{
                                  lineHeight: '1.25em'
                                }"
                              >
                                <tr>
                                  <th
                                    v-for="(text, i) in ['月薪下限', '月薪上限', '']"
                                    :key="i"
                                    :style="{
                                      borderBottom: '2px solid var(--el-border-color-light)'
                                    }"
                                  >
                                    {{ text }}
                                  </th>
                                </tr>
                                <tr v-for="m in mGroup" :key="m">
                                  <td>
                                    {{
                                      formContent.expectSalaryLow
                                        ? ((formContent.expectSalaryLow / m) * 10).toFixed(2)
                                        : '无下限'
                                    }}<small
                                      v-if="formContent.expectSalaryLow"
                                      class="color-#999 ml-2px"
                                      >k</small
                                    >
                                  </td>
                                  <td>
                                    {{
                                      formContent.expectSalaryHigh
                                        ? ((formContent.expectSalaryHigh / m) * 10).toFixed(2)
                                        : '无上限'
                                    }}<small
                                      v-if="formContent.expectSalaryHigh"
                                      class="color-#999 ml-2px"
                                      >k</small
                                    >
                                  </td>
                                  <td>{{ m }}薪</td>
                                </tr>
                              </table>
                              <div
                                v-if="index !== 1"
                                class="bg-#f0f0f0 w-2px flex-self-stretch"
                              ></div>
                            </template>
                          </div>
                        </div>
                      </div>
                    </div>
                  </el-checkbox-group>
                </div>
              </el-form-item>
              </FilterStatusRow>
            </div>
            <div class="h-1px bg-#f0f0f0" mt16px mb16px />
            <div mt16px>
              <FilterStatusRow>
                <template #head>
              <div font-size-14px mb8px class="pl-1.25em"><FilterStatusDot
                    :status="filterStatusOf('expectWorkExpList')"
                    label="工作经验"
                    test-id="filter-status-expectWorkExpList"
                    @reset="resetFilterItem('expectWorkExpList')"
                  />工作经验</div>
                </template>
              <div
                :style="{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '10px'
                }"
              >
                <el-form-item prop="expectWorkExpList" mb0 :style="{ flex: 1, minWidth: 0 }">
                  <div font-size-12px>认为匹配的工作经验</div>
                  <div
                    font-size-12px
                    :style="{
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      width: '100%'
                    }"
                  >
                    <el-select
                      v-model="formContent.expectWorkExpList"
                      multiple
                      style="width: 50%"
                      placeholder="不限制，都匹配"
                      @change="(value) => gtagRenderer('expect_work_exp_list_changed', { value })"
                    >
                      <template v-for="op in conditions.experienceList" :key="op.code">
                        <el-option
                          v-if="!!op.code"
                          :label="op.name"
                          :value="op.name"
                        >
                          {{ op.name }}</el-option
                        >
                      </template>
                    </el-select>
                  </div>
                </el-form-item>
              </div>
              </FilterStatusRow>
            </div>
            <el-form-item mb0 mt20px>
              <div font-size-16px>职位详情筛选条件</div>
            </el-form-item>
            <div>
              <FilterStatusRow>
                <template #head>
              <div
                flex
                :style="{
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }"
              >
                <div font-size-14px class="pl-1.25em">
                  <FilterStatusDot
                    :status="filterStatusOf('expectJobInfo')"
                    label="期望职位"
                    test-id="filter-status-expectJobInfo"
                    @reset="resetFilterItem('expectJobInfo')"
                  />期望职位
                  <el-tooltip
                    effect="light"
                    placement="bottom"
                    @show="gtagRenderer('tooltip_show_about_expect_job_info_figure')"
                  >
                    <template #content>
                      <img block h-270px src="../resources/intro-of-job-info.png" />
                    </template>
                    <el-button type="text" font-size-12px
                      ><span><QuestionFilled w-1em h-1em mr2px /></span
                      >如下各信息位置图示</el-button
                    >
                  </el-tooltip>
                </div>
                <div>
                  <el-dropdown
                    ml20px
                    @command="handleExpectJobFilterTemplateClicked"
                  >
                    <el-button size="small"
                      >职位详情筛选模板（按职类区分）
                      <el-icon class="el-icon--right"><arrow-down /></el-icon
                    ></el-button>
                    <template #dropdown>
                      <el-dropdown-menu
                        :style="{
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr 1fr'
                        }"
                      >
                        <el-dropdown-item
                          v-for="item in expectJobFilterTemplateList"
                          :key="item.name"
                          :command="item"
                          >{{ item.name }}</el-dropdown-item
                        >
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
              </div>
                </template>
              <div
                :style="{
                  width: '100%',
                  display: 'flex',
                  gap: '10px'
                }"
              >
                <div flex-1>
                  <el-form-item
                    mb0
                    prop="expectJobNameRegExpStr"
                  >
                    <div font-size-12px>职位名称/类型/描述 正则匹配筛选逻辑</div>
                    <el-select
                      v-model="formContent.jobDetailRegExpMatchLogic"
                      @change="(value) => gtagRenderer('job_detail_re_ml_change', { value })"
                    >
                      <el-option
                        v-for="op in jobDetailRegExpMatchLogicOptions"
                        :key="op.value"
                        :label="op.name"
                        :value="op.value"
                        >{{ op.name }}</el-option
                      >
                    </el-select>
                  </el-form-item>
                  <div
                    :style="{
                      width: '100%',
                      height: '1px',
                      backgroundColor: 'var(--el-border-color-light)',
                      marginTop: '0.5lh'
                    }"
                  />
                  <div
                    :style="{
                      display: 'grid',
                      gridTemplateColumns: '2em 1fr',
                      gap: '5px',
                      flex: 1,
                      alignItems: 'end'
                    }"
                    class="job-detail-filter-wrap"
                  >
                    <div></div>
                    <el-tooltip
                      effect="light"
                      placement="bottom"
                      @show="gtagRenderer('tooltip_show_about_how_to_fill_df')"
                    >
                      <template #content>
                        <div w-800px>
                          <div style="margin-top: 4px; margin-bottom: 4px">
                            上方“职位名称/类型/描述
                            正则匹配筛选逻辑”配置，你可以自行决定如下三个正则“所有正则匹配时才认为职位匹配”还是“任一正则匹配时即认为职位匹配”。
                          </div>
                          <ul m0>
                            <li>
                              当选择“所有正则匹配时才认为职位匹配”规则时，如果你留空某个输入框，表示任何职位一定匹配这个条件。
                            </li>
                            <li>
                              当选择“任一正则匹配时即认为职位匹配”规则时，如果你留空某个输入框，表示任何职位一定不匹配这个条件。
                            </li>
                          </ul>
                          <b>请注意</b>，如果<span color-orange>三个输入框均留空</span
                          >，无论上方“职位名称/类型/描述 正则匹配筛选逻辑”配置是什么，都表示<span
                            color-orange
                            >列表中出现的任意职位都将认为同时匹配这三个条件（即不根据职位名称/类型/描述进行筛选）</span
                          >。<br />
                          因此，可以按照如下场景填写你对于期望职位的筛选条件：
                          <ul style="margin-top: 4px; margin-bottom: 4px">
                            <li>
                              如果你只考虑工作类型，请填写“职位类型正则”输入框，其余两个输入框清空。这可以确保求职方向基本正确。
                            </li>
                            <li>
                              如果你着重关注职位描述，请填写“职位描述正则”，其余两个输入框酌情填写。
                            </li>
                            <li>
                              如果你想开聊列表里的推荐的任意职位，不根据职位名称/类型/描述进行筛选，请清空这三个输入框。
                            </li>
                          </ul>
                          <div>
                            你可以在右侧"职位详情筛选模板"选择一个模板，并在选中模板基础上尝试修改
                          </div>
                          <div>
                            <b>“职位类型正则”填写过程中请注意</b
                            >，“职位类型”是由BOSS直聘预定义好的一系列职位分类，因此<b>请按照这个分类来编写正则</b>。<br />
                            这个分类可以在此找到：<br />
                            <img w-400px src="../resources/job-type-source-entry.png" />
                          </div>
                          <div>
                            关于误伤/误投的排查，<a
                              href="javascript:;"
                              style="color: var(--el-color-primary)"
                              @click.prevent="handleHowToFillDetailFilterClick"
                              >请参阅这个链接</a
                            >
                          </div>
                        </div>
                      </template>
                      <el-button
                        type="text"
                        font-size-12px
                        :style="{
                          width: 'fit-content',
                          padding: '0',
                          height: 'auto',
                          position: 'relative',
                          top: '6px'
                        }"
                        ><span><QuestionFilled w-1em h-1em mr2px /></span
                        >如下三个输入框工作机制是怎样的？怎样填写？误伤/误投如何排查？</el-button
                      >
                    </el-tooltip>
                    <div></div>
                    <el-form-item mb0 prop="expectJobNameRegExpStr">
                      <div font-size-12px>职位名称正则（不区分大小写）</div>
                      <el-input
                        v-model="formContent.expectJobNameRegExpStr"
                        type="textarea"
                        :placeholder="
                          getJobDetailRegExpMatchLogicConfig({ formContent }).inputPlaceholderText
                        "
                        :autosize="{ minRows: 2 }"
                        max-h-6lh
                        @focus="handleFilterInputFocus('expectJobInfo')"
                        @blur="handleJobDetailRegExpBlur('expectJobNameRegExpStr')"
                      />
                    </el-form-item>
                    <div
                      mb0px
                      font-size-12px
                      flex
                      flex-justify-center
                      fw-800
                      flex-self-start
                      position-relative
                      style="top: 42px"
                    >
                      {{
                        getJobDetailRegExpMatchLogicConfig({ formContent }).logicText
                      }}
                    </div>
                    <el-form-item mb0 prop="expectJobTypeRegExpStr">
                      <div ref="jobDetailRegExpSectionEl" font-size-12px flex items-center gap-6px>
                        <span>职位类型正则（推荐填写，不区分大小写）</span>
                        <el-button
                          type="primary"
                          size="small"
                          @click="jobTypePickerVisible = true"
                        >
                          从 BOSS 职位类型生成
                        </el-button>
                      </div>
                      <el-input
                        v-model="formContent.expectJobTypeRegExpStr"
                        type="textarea"
                        :placeholder="
                          getJobDetailRegExpMatchLogicConfig({ formContent }).inputPlaceholderText
                        "
                        :autosize="{ minRows: 2 }"
                        max-h-6lh
                        @focus="handleFilterInputFocus('expectJobInfo')"
                        @blur="handleJobDetailRegExpBlur('expectJobTypeRegExpStr')"
                      />
                    </el-form-item>
                    <div
                      mb0px
                      font-size-12px
                      flex
                      flex-justify-center
                      fw-800
                      flex-self-start
                      position-relative
                      style="top: 42px"
                    >
                      {{
                        getJobDetailRegExpMatchLogicConfig({ formContent }).logicText
                      }}
                    </div>
                    <el-form-item mb0 prop="expectJobDescRegExpStr">
                      <div font-size-12px>职位描述正则（不区分大小写）</div>
                      <el-input
                        v-model="formContent.expectJobDescRegExpStr"
                        type="textarea"
                        :placeholder="
                          getJobDetailRegExpMatchLogicConfig({ formContent }).inputPlaceholderText
                        "
                        :autosize="{ minRows: 2 }"
                        max-h-6lh
                        @focus="handleFilterInputFocus('expectJobInfo')"
                        @blur="handleJobDetailRegExpBlur('expectJobDescRegExpStr')"
                      />
                    </el-form-item>
                  </div>
                </div>
              </div>
              </FilterStatusRow>
            </div>
            <div class="h-1px bg-#f0f0f0" mt16px mb16px />
            <div mt16px>
              <FilterStatusRow>
                <template #head>
              <div mb0 lh-2em font-size-14px class="pl-1.25em"><FilterStatusDot
                    :status="filterStatusOf('markAsNotActiveSelectedTimeRange')"
                    label="活跃度"
                    test-id="filter-status-markAsNotActiveSelectedTimeRange"
                    @reset="resetFilterItem('markAsNotActiveSelectedTimeRange')"
                  />活跃度</div>
                </template>
              <el-form-item>
                <div font-size-12px>认为职位不活跃的时间范围：</div>
                <el-slider
                  v-model="formContent.markAsNotActiveSelectedTimeRange"
                  :marks="noActiveDefinitionMarks"
                  :max="10"
                  :step="1"
                  pl50px
                  pr50px
                  pb30px
                  class="no-active-definition-text-slider"
                  :format-tooltip="
                    (v) =>
                      typeof noActiveDefinitionMarks[v] === 'string'
                        ? noActiveDefinitionMarks[v]
                        : noActiveDefinitionMarks[v]?.label
                  "
                  @change="(value) => gtagRenderer('job_not_active_time_range_changed', { value })"
                />
              </el-form-item>
              <div
                :style="{
                  display: 'grid',
                  gridTemplateColumns: '1.25fr 0.75fr',
                  gap: '10px 0',
                  width: '100%',
                  alignItems: 'end'
                }"
              >
                <el-form-item v-if="false" mb0>
                  <div font-size-12px>当前职位活跃度在如上范围内（即不活跃）时：</div>
                  <el-select
                    v-model="formContent.jobNotActiveStrategy"
                    @change="(value) => gtagRenderer('job_not_active_strategy_changed', { value })"
                  >
                    <el-option
                      v-for="op in strategyOptionWhenCurrentJobNotMatch"
                      :key="op.value"
                      :label="op.name"
                      :value="op.value"
                      >{{ op.name }}</el-option
                    >
                  </el-select>
                </el-form-item>
              </div>
              </FilterStatusRow>
            </div>
            <NotSuitStrategyCard :form="formContent" mt16px />
              </el-tab-pane>
              <el-tab-pane name="ai">
                <template #label>
                  <span class="job-filter-mode-label">
                    <span
                      class="job-filter-mode-radio"
                      :class="{ 'is-checked': formContent.jobFilterMatchType === 'ai' }"
                      data-testid="job-filter-mode-radio-ai"
                      aria-hidden="true"
                    />AI匹配
                  </span>
                </template>
                <PromptAuthoringPanel :form="formContent" section="prompt" />
                <el-form-item prop="jobFilterLlmPrompt" mb0>
                  <div font-size-16px class="w100%">
                    AI 筛选 Prompt
                  </div>
                  <el-input
                    v-model="formContent.jobFilterLlmPrompt"
                    type="textarea"
                    :autosize="{ minRows: 4 }"
                    max-h-12lh
                    placeholder="例如：只要北京/上海的正式前端岗位，本科及以上，月薪 20K 以上；外包、驻场、需要频繁出差的不考虑。不符合且明确不符合我要求的，标记为不合适。"
                    @blur="
                      formContent.jobFilterLlmPrompt = formContent.jobFilterLlmPrompt?.trim() ?? ''
                    "
                  />
                </el-form-item>
                <el-form-item class="llm-list-batch-form-item mt10px">
                  <div class="flex items-center gap8px">
                    <el-input-number
                      v-model="formContent.jobFilterListBatchSize"
                      :step="1"
                      :precision="0"
                      controls-position="right"
                      size="small"
                      class="w120px"
                      data-testid="job-filter-list-batch-size"
                      @change="handleJobFilterListBatchSizeChange"
                    />
                    <div class="font-size-12px color-#6b827d">
                      每次分析职位数：列表筛选时一次发给大模型的职位数量；留空或无效时按 15
                      处理
                    </div>
                  </div>
                </el-form-item>
                <el-form-item class="resume-match-form-item mt10px">
                  <div>
                    <el-checkbox
                      v-model="formContent.jobFilterUseResume"
                      @change="handleJobFilterUseResumeChange"
                      >使用简历进行匹配</el-checkbox
                    >
                    <div class="mt2px ml22px">
                      把简历里的一部分内容将作为筛选条件发给AI大模型
                    </div>
                    <div
                      v-if="
                        formContent.jobFilterUseResume &&
                        resumeSummaryLoaded &&
                        !resumeSummary.hasValid
                      "
                      class="flex items-center mt4px ml22px"
                    >
                      <span class="color-#e6a23c mr8px">没有可用简历</span>
                      <el-button type="primary" size="small" @click="openResumeMaintenance"
                        >去维护简历</el-button
                      >
                    </div>
                  </div>
                </el-form-item>
              </el-tab-pane>
            </el-tabs>
            </div>
            <FilterAssetDrawer
              v-model="assetDrawerVisible"
              :scope="assetDrawerScope"
              :kind="assetDrawerKind"
              @use="handleAssetUse"
            />
          </el-card>
          <!-- <el-form-item
          label="钉钉机器人 AccessToken（用于记录开聊，请勿使用公司内部群）"
          prop="dingtalkRobotAccessToken"
        >
          <el-input v-model="formContent.dingtalkRobotAccessToken" />
        </el-form-item> -->

          <el-card class="config-section">
            <div class="search-conditions-toolbar">
              <el-button
                link
                type="primary"
                :loading="generatingSearchConditions"
                :disabled="generatingSearchConditions"
                data-testid="generate-search-conditions"
                @click="handleGenerateSearchConditions"
                >通过筛选条件生成搜索条件</el-button
              >
              <span class="search-conditions-toolbar__divider" aria-hidden="true" />
              <el-button
                link
                type="primary"
                data-testid="open-search-history"
                @click="openSearchAssetDrawer('history')"
                >历史记录</el-button
              >
              <el-button
                link
                type="primary"
                data-testid="open-search-favorite"
                @click="openSearchAssetDrawer('favorite')"
                >收藏</el-button
              >
            </div>
            <el-form-item class="job-source-form-item" prop="__jobSourceList">
              <div w-full>
                <div ref="jobSourceFormItemSectionEl" font-size-16px>
                  <div>
                    你想投递BOSS直聘上哪些列表里的职位？
                    <el-tooltip
                      effect="light"
                      placement="bottom-start"
                      @show="gtagRenderer('tooltip_show_about_job_source_ui')"
                    >
                      <template #content>
                        <div m0 line-height-1.5em w-fit-content>
                          <img block h-320px src="../resources/intro-of-job-source.png" />
                        </div>
                      </template>
                      <el-button type="text" font-size-12px
                        ><span><QuestionFilled w-1em h-1em mr2px /></span
                        >下方展示的各条目与BOSS直聘界面对应关系是怎样的？</el-button
                      >
                    </el-tooltip>
                  </div>
                </div>
                <div font-size-12px>
                  拖放条目前方的手柄以调整职位列表查找顺序；点击条目前方的开关以启用/禁用对应的职位列表
                </div>
                <JobSourceDragOrderer
                  v-model="formContent.__jobSourceList"
                  class="job-source-drag-orderer"
                />
              </div>
            </el-form-item>
            <el-form-item prop="filter" mt18px mb0px w-full>
              <div flex-1>
                <div font-size-16px>
                  你希望BOSS直聘为你筛选出什么样的职位？
                  <el-tooltip
                    effect="light"
                    placement="bottom-start"
                    @show="gtagRenderer('tooltip_show_about_wrongly_mark_not_suit')"
                  >
                    <template #content>
                      <ul m0 line-height-1.5em w-540px pl2em>
                        <li>
                          这个配置决定了下面列表中会展示哪些职位。查找职位时，会在BOSS直聘页面上自动组合上方设置的筛选条件。对应UI：<br />
                          <img h-270px src="../resources/intro-of-job-filter-auto-change.png" />
                        </li>
                        <li color-orange>
                          建议不要筛选过多条件，否则最终组合数会成为一个很大的数字。这将在当前职位中尝试太多筛选条件，不能及时进入下一个职位，且会增加命中风控的概率
                        </li>
                      </ul>
                    </template>
                    <el-button type="text" font-size-12px
                      ><span><QuestionFilled w-1em h-1em mr2px /></span
                      >这个配置是如何工作的？</el-button
                    >
                  </el-tooltip>
                </div>
                <div>
                  <div>
                    <div font-size-12px>筛选条件遍历方式</div>
                    <el-select
                      v-model="formContent.combineRecommendJobFilterType"
                      w-320px
                      @change="
                        (v) => {
                          gtagRenderer('crjf_type_changed', { v })
                        }
                      "
                    >
                      <el-option
                        v-for="op in combineRecommendJobFilterTypeOptions"
                        :key="op.value"
                        :value="op.value"
                        :label="op.name"
                        >{{ op.name }}</el-option
                      >
                    </el-select>
                  </div>
                  <div
                    v-if="
                      formContent.combineRecommendJobFilterType ===
                      CombineRecommendJobFilterType.STATIC_COMBINE
                    "
                    mt8px
                  >
                    <StaticCombineBossRecommendFilter
                      v-model="formContent.staticCombineRecommendJobFilterConditions"
                    />
                  </div>
                  <div v-else mt8px>
                    <AnyCombineBossRecommendFilter
                      v-model="formContent.anyCombineRecommendJobFilter"
                    />
                    <div mb0>
                      <el-checkbox
                        v-if="anyCombineBossRecommendFilterHasCondition"
                        v-model="formContent.isSkipEmptyConditionForCombineRecommendJobFilter"
                        @change="
                          (v) => {
                            gtagRenderer('is_skip_empty_condition_4crjf_changed', { v })
                          }
                        "
                      >
                        <span font-size-12px>跳过初始空条件，直接使用设置的条件查找职位</span>
                      </el-checkbox>
                      <el-checkbox v-else :model-value="false" disabled>
                        <span font-size-12px>跳过初始空条件，直接使用设置的条件查找职位</span>
                      </el-checkbox>
                    </div>
                  </div>
                </div>
                <div font-size-12px>
                  当前组合条件数：{{
                    currentAnyCombineRecommendJobFilterCombinationCount.toLocaleString()
                  }}
                  <span
                    v-if="currentAnyCombineRecommendJobFilterCombinationCount >= 5"
                    class="color-orange"
                    >不建议选择太多组合条件 -
                    否则将在当前职位中尝试太多筛选条件，不能及时进入下一个职位，且会增加命中风控的概率</span
                  >
                </div>
              </div>
            </el-form-item>
            <FilterAssetDrawer
              v-model="searchAssetDrawerVisible"
              :scope="searchAssetDrawerScope"
              kind="search"
              @use="handleSearchAssetUse"
            />
          </el-card>
          <el-card class="config-section">
            <div>
              <div font-size-14px>
                摸鱼模式
                <el-tooltip
                  effect="light"
                  placement="bottom-start"
                  @show="gtagRenderer('tooltip_show_about_sage_t')"
                >
                  <template #content>
                    <div>
                      本程序运行较长时间后，BOSS直聘会对账号进行风控，导致本程序不能继续执行。<br />
                      为此，加入摸鱼模式。通过此配置，主动减慢本程序的运行速度，降低潜在的被风控监测到的概率。<br />
                      你可以自定义开启摸鱼模式的频率 - 默认为操作100次后，暂停运行15分钟。
                    </div>
                  </template>
                  <el-button type="text" font-size-12px
                    ><span><QuestionFilled w-1em h-1em mr2px /></span
                    >这个配置会对本程序运行过程造成什么影响？</el-button
                  >
                </el-tooltip>
              </div>
              <div>
                <el-checkbox
                  v-model="formContent.isSageTimeEnabled"
                  @change="
                    (v) => {
                      gtagRenderer('sage_t_enable_changed', { v })
                    }
                  "
                >
                  启用摸鱼模式
                </el-checkbox>
              </div>
              <div pl-1.5em font-size-12px>
                <div
                  :style="{
                    color: formContent.isSageTimeEnabled ? '' : 'var(--el-text-color-disabled)'
                  }"
                >
                  当如下行为的次数总计达
                  <el-form-item mb0 inline-block prop="sageTimeOpTimes">
                    <el-input-number
                      v-model="formContent.sageTimeOpTimes"
                      :step="1"
                      step-strictly
                      :precision="0"
                      :min="1"
                      :disabled="!formContent.isSageTimeEnabled"
                      controls-position="right"
                      @change="
                        (v) => {
                          gtagRenderer('sage_t_op_times_changed', { v })
                        }
                      "
                    />
                  </el-form-item>
                  次时，暂停运行
                  <el-form-item mb0 inline-block prop="sageTimePauseMinute">
                    <el-input-number
                      v-model="formContent.sageTimePauseMinute"
                      :step="0.5"
                      step-strictly
                      :precision="1"
                      :min="0"
                      :disabled="!formContent.isSageTimeEnabled"
                      controls-position="right"
                      @change="
                        (v) => {
                          gtagRenderer('sage_t_pause_minute_changed', { v })
                        }
                      "
                    />
                  </el-form-item>
                  分钟：
                  <ul
                    pl-1em
                    mb0
                    mt14px
                    :style="{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 1fr',
                      lineHeight: '1.5em'
                    }"
                  >
                    <li>职位来源变更</li>
                    <li>职位列表滚动后发生加载</li>
                    <li>职位详情加载</li>
                    <li>职位被标记不合适</li>
                    <li>职位被开聊</li>
                  </ul>
                  <div mt14px>之后继续运行并重新计次，循环整个过程</div>
                </div>
              </div>
            </div>
          </el-card>
        </el-form>
      </div>
      <div class="bg-#f8f8f8 pb10px pt10px">
        <div
          :style="{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            maxWidth: '1000px',
            margin: '0 auto',
            paddingLeft: '20px',
            paddingRight: 'calc(20px + 16px)'
          }"
        >
          <div v-if="mockPreviewSupported" :style="{ display: 'flex', gap: '10px' }">
            <el-button @click="handleTestFilters">测试筛选条件</el-button>
            <el-button @click="handleSimulateRun">用当前配置模拟运行</el-button>
          </div>
          <div :style="{ display: 'flex', gap: '10px' }">
            <el-button @click="handleSave">仅保存配置</el-button>
            <el-button type="primary" @click="handleSubmit"> 保存配置，并开始求职！ </el-button>
          </div>
        </div>
      </div>
    </div>
    <JobTypePickerDialog
      v-model="jobTypePickerVisible"
      surface="config"
      @apply="applyJobTypeRegExp"
    />
    <div
      class="running-overlay__wrap"
      :style="{
        pointerEvents: 'none'
      }"
    >
      <RunningOverlay
        ref="runningOverlayRef"
        :worker-id="CURRENT_WORKER_ID"
        :run-record-id="runRecordId"
      >
        <template #op-buttons="{ currentRunningStatus }">
          <div>
            <template v-if="currentRunningStatus === RUNNING_STATUS_ENUM.RUNNING">
              <el-button
                type="danger"
                plain
                :loading="isStopButtonLoading"
                @click="handleStopButtonClick"
                >结束任务</el-button
              >
            </template>
            <template v-else>
              <el-button
                type="primary"
                @click="
                  () => {
                    runningOverlayRef?.hide?.()
                  }
                "
                >关闭</el-button
              >
            </template>
          </div>
        </template>
      </RunningOverlay>
    </div>
    <el-dialog
      v-model="resumeGateVisible"
      class="resume-gate-dialog"
      width="720px"
      :show-close="true"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      :before-close="handleResumeGateClose"
    >
      <div class="resume-gate-message font-size-14px">
        <div>你选择了使用简历进行匹配</div>
        <div class="mt12px">{{ resumeGateMessage }}</div>
      </div>
      <template #footer>
        <el-button @click="closeResumeGate('cancel')">取消</el-button>
        <el-button @click="onResumeGateEdit">好的，去编辑我的简历</el-button>
        <el-button
          type="primary"
          class="resume-gate-continue"
          autofocus
          @click="onResumeGateContinue"
          >{{ resumeGateContinueText }}</el-button
        >
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, onUnmounted, onMounted } from 'vue'
import { ElForm, ElMessage } from 'element-plus'
import { QuestionFilled, ArrowDown } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'
import AnyCombineBossRecommendFilter from '@renderer/features/AnyCombineBossRecommendFilter/index.vue'
import StaticCombineBossRecommendFilter from '@renderer/features/StaticCombineBossRecommendFilter/index.vue'
import { activeDescList } from '@geekgeekrun/geek-auto-start-chat-with-boss/constant.mjs'
import {
  calculateTotalCombinations,
  checkAnyCombineBossRecommendFilterHasCondition,
  formatStaticCombineFilters
} from '@geekgeekrun/geek-auto-start-chat-with-boss/combineCalculator.mjs'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { normalizeJobFilterListBatchSize } from '@geekgeekrun/geek-auto-start-chat-with-boss/job-filter-batch-size.mjs'
import { classifyLaunchError, alreadyRunningMessage } from '@renderer/utils/launch-feedback'
import {
  CombineRecommendJobFilterType,
  MarkAsNotSuitOp,
  StrategyScopeOptionWhenMarkJobNotMatch,
  SalaryCalculateWay,
  SalaryType,
  JobDetailRegExpMatchLogic
} from '@geekgeekrun/sqlite-plugin/src/enums'
import { debounce } from 'lodash'
import mittBus from '../../../utils/mitt'
import CityChooser from './components/CityChooser.vue'
import FilterStatusRow from './components/FilterStatusRow.vue'
import FilterStatusDot from './components/FilterStatusDot.vue'
import { FILTER_RESET_TO_DEFAULT, type FilterStatusKey } from './filter-defaults'
import { checkLlmConfigOrGuide, confirmLlmQuota } from './simulate-run-guard'
import PromptAuthoringPanel from '@renderer/features/filter-authoring/PromptAuthoringPanel.vue'
import FilterAssetDrawer from '@renderer/features/filter-authoring/FilterAssetDrawer.vue'
import JobTypePickerDialog from '@renderer/features/filter-authoring/JobTypePickerDialog.vue'
import NotSuitStrategyCard from '@renderer/features/filter-authoring/NotSuitStrategyCard.vue'
import {
  applyFilterRuleFields,
  parseFilterAssetContent,
  savePromptHistory,
  saveRegexHistory,
  saveSearchHistory,
  toIpcPlain
} from '@renderer/features/filter-authoring/filter-assets'
import type { FilterAsset, FilterAssetKind, FilterLibraryScope } from '@geekgeekrun/client-sdk'
import conditions from '@geekgeekrun/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json'
import JobSourceDragOrderer from '../../../features/JobSourceDragOrderer/index.vue'
import {
  formatJobSourceConfigToFormValue,
  formatJobSourceFormValueToConfig
} from '@renderer/features/JobSourceDragOrderer/job-source-model'
import {
  applyGeneratedSearchConditions,
  applySearchConditions,
  hasSearchConditions,
  pickSearchConditions
} from '@renderer/features/JobSourceDragOrderer/search-conditions'
import { classifySearchConditionsGenerateError } from '@renderer/features/filter-authoring/explanation-error'
import { summarizeSearchConditionGeneration } from '@renderer/features/filter-authoring/search-condition-analytics'
import {
  ANALYTICS_SCENES,
  SEARCH_AUTHORING_ANALYTICS_EVENTS
} from '../../../../../common/analyticsEvents'
import expectJobFilterTemplateList from './expectJobFilterTemplateList'
import RunningOverlay from '@renderer/features/RunningOverlay/index.vue'
import { RUNNING_STATUS_ENUM } from '../../../../../common/enums/auto-start-chat'
import { useTaskManagerStore } from '@renderer/store'
import {
  useRunningTaskAdoption,
  type RunningOverlayExposed
} from '@renderer/hooks/useRunningTaskAdoption'
import {
  getJobDetailRegExpMatchLogicConfig,
  isJobDetailRegExpEmpty,
  expectSalaryCalculateWayOption,
  ensureSalaryRangeCorrectForFields,
  getRuleOfExpectJobNameRegExpStr,
  getRuleOfExpectJobDescRegExpStr,
  getRuleOfBlockCompanyNameRegExpStr,
  expectCompanyTemplateList,
  blockCompanyNameRegExpTemplateList,
  getHandlerForExpectCompanyTemplateClicked,
  getHandlerForExpectJobFilterTemplateClicked,
  getHandlerForBlockCompanyNameRegExpTemplateClicked,
  getRuleOfExpectJobTypeRegExpStr,
  jobDetailRegExpMatchLogicOptions,
  getHandlerForExpectSalaryCalculateWayChanged,
  salaryTypeGroups,
  normalizeCommaSplittedStr
} from './common'
const { ipcRenderer } = window.electron
const gtagRenderer = (name, params?: object) => {
  return baseGtagRenderer(name, {
    scene: 'gascwb-config',
    ...params
  })
}

function reportSearchConditionGeneration(name: string, params: Record<string, unknown> = {}) {
  return gtagRenderer(name, {
    scene: ANALYTICS_SCENES.filterAuthoring,
    surface: 'config',
    ...params
  })
}

const router = useRouter()

const formContent = ref({
  dingtalkRobotAccessToken: '',
  expectCompanies: '',
  anyCombineRecommendJobFilter: {},
  combineRecommendJobFilterType: CombineRecommendJobFilterType.STATIC_COMBINE,
  staticCombineRecommendJobFilterConditions: [],
  expectJobNameRegExpStr: '',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  jobNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
  jobNotActiveStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
  markAsNotActiveSelectedTimeRange: 7,
  // city
  expectCityList: [],
  expectCityNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
  strategyScopeOptionWhenMarkJobCityNotMatch:
    StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB,
  // salary
  expectSalaryTypeList: [SalaryType.MONTH_K] as number[],
  expectSalaryCalculateWay: SalaryCalculateWay.MONTH_SALARY,
  expectSalaryNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
  strategyScopeOptionWhenMarkSalaryNotMatch:
    StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB,
  expectSalaryLow: null as number | null,
  expectSalaryHigh: null as number | null,
  expectSalaryMonthYuanLow: null as number | null,
  expectSalaryMonthYuanHigh: null as number | null,
  expectSalaryWeekYuanLow: null as number | null,
  expectSalaryWeekYuanHigh: null as number | null,
  expectSalaryDayYuanLow: null as number | null,
  expectSalaryDayYuanHigh: null as number | null,
  expectSalaryHourYuanLow: null as number | null,
  expectSalaryHourYuanHigh: null as number | null,
  // work exp
  expectWorkExpList: [],
  expectWorkExpNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
  strategyScopeOptionWhenMarkJobWorkExpNotMatch:
    StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB,
  jobDetailRegExpMatchLogic: JobDetailRegExpMatchLogic.EVERY,

  isSkipEmptyConditionForCombineRecommendJobFilter: false,
  __jobSourceList: formatJobSourceConfigToFormValue([
    {
      type: 'expect',
      enabled: true
    }
  ]),
  isSageTimeEnabled: true,
  sageTimeOpTimes: 100,
  sageTimePauseMinute: 15,
  blockCompanyNameRegExpStr: '',
  blockCompanyNameRegMatchStrategy: MarkAsNotSuitOp.NO_OP,
  jobFilterLlmPrompt: '',
  jobFilterMatchType: 'regex',
  jobFilterUseResume: false,
  jobFilterListBatchSize: 15
})

const salarySectionEl = ref()

type FilterStatus = 'idle' | 'active' | 'error'

const FILTER_LABELS: Record<FilterStatusKey, string> = {
  expectCompanies: '期望投递公司',
  blockCompanyNameRegExpStr: '不期望投递公司正则',
  expectCityList: '工作地',
  expectSalaryTypeList: '薪资',
  expectWorkExpList: '工作经验',
  expectJobInfo: '期望职位',
  markAsNotActiveSelectedTimeRange: '活跃度'
}

/** 正在编辑的输入型筛选项：编辑期间圆点显示为灰色，失焦后重新判定 */
const focusedFilterKey = ref<FilterStatusKey | null>(null)

function isValidFilterRegExp(value: unknown) {
  const source = String(value ?? '').trim()
  if (!source) return true
  try {
    new RegExp(source, 'ig')
    return true
  } catch {
    return false
  }
}

function regexFilterStatus(value: unknown): FilterStatus {
  if (!String(value ?? '').trim()) return 'idle'
  return isValidFilterRegExp(value) ? 'active' : 'error'
}

const filterStatus = computed<Record<FilterStatusKey, FilterStatus>>(() => {
  const jobInfoValues = [
    formContent.value.expectJobNameRegExpStr,
    formContent.value.expectJobTypeRegExpStr,
    formContent.value.expectJobDescRegExpStr
  ]
  const jobInfoInvalid = jobInfoValues.some(
    (value) => String(value ?? '').trim() && !isValidFilterRegExp(value)
  )
  return {
    expectCompanies: String(formContent.value.expectCompanies ?? '').trim() ? 'active' : 'idle',
    blockCompanyNameRegExpStr: regexFilterStatus(formContent.value.blockCompanyNameRegExpStr),
    expectCityList: formContent.value.expectCityList?.length ? 'active' : 'idle',
    // 计薪方式必须至少勾选一项，空选属于「有误」而不是「不筛选」
    expectSalaryTypeList: formContent.value.expectSalaryTypeList?.length ? 'active' : 'error',
    expectWorkExpList: formContent.value.expectWorkExpList?.length ? 'active' : 'idle',
    expectJobInfo: jobInfoInvalid
      ? 'error'
      : jobInfoValues.some((value) => String(value ?? '').trim())
        ? 'active'
        : 'idle',
    markAsNotActiveSelectedTimeRange:
      Number(formContent.value.markAsNotActiveSelectedTimeRange) > 0 ? 'active' : 'idle'
  }
})

function filterStatusOf(key: FilterStatusKey): FilterStatus {
  return focusedFilterKey.value === key ? 'idle' : filterStatus.value[key]
}

function handleFilterInputFocus(key: FilterStatusKey) {
  focusedFilterKey.value = key
}

function handleFilterInputBlur(key: FilterStatusKey) {
  if (focusedFilterKey.value === key) focusedFilterKey.value = null
}

function handleExpectCompaniesBlur() {
  formContent.value.expectCompanies = normalizeCommaSplittedStr(formContent.value.expectCompanies)
  handleFilterInputBlur('expectCompanies')
}

function handleBlockCompanyRegExpBlur() {
  formContent.value.blockCompanyNameRegExpStr =
    formContent.value.blockCompanyNameRegExpStr?.trim() ?? ''
  handleFilterInputBlur('blockCompanyNameRegExpStr')
}

function handleJobDetailRegExpBlur(
  field: 'expectJobNameRegExpStr' | 'expectJobTypeRegExpStr' | 'expectJobDescRegExpStr'
) {
  formContent.value[field] = formContent.value[field]?.trim() ?? ''
  handleFilterInputBlur('expectJobInfo')
}

function cloneFilterValue(value: unknown) {
  return value === null || typeof value !== 'object' ? value : JSON.parse(JSON.stringify(value))
}

function resetFilterItem(key: FilterStatusKey) {
  const defaults = FILTER_RESET_TO_DEFAULT[key]
  const fields = Object.keys(defaults)
  for (const field of fields) {
    formContent.value[field] = cloneFilterValue(defaults[field])
  }
  formRef.value?.clearValidate?.(fields)
  ElMessage.success({
    message:
      key === 'expectCompanies'
        ? `已清空“${FILTER_LABELS[key]}”`
        : `已恢复“${FILTER_LABELS[key]}”的默认值`,
    duration: 1500,
    grouping: true
  })
}

function salaryUnitForGroup(group) {
  if (group.type !== SalaryType.MONTH_K) return group.unit
  return formContent.value.expectSalaryCalculateWay === SalaryCalculateWay.ANNUAL_PACKAGE
    ? '万元'
    : '千元'
}

function ensureSalaryRangeGroupCorrect(group) {
  ensureSalaryRangeCorrectForFields(formContent.value, group.lowKey, group.highKey)
}

const anyCombineBossRecommendFilterHasCondition = computed(() => {
  return checkAnyCombineBossRecommendFilterHasCondition(
    formContent.value.anyCombineRecommendJobFilter
  )
})

const currentAnyCombineRecommendJobFilterCombinationCount = computed(() => {
  if (
    formContent.value.combineRecommendJobFilterType === CombineRecommendJobFilterType.STATIC_COMBINE
  ) {
    if (!formContent.value.staticCombineRecommendJobFilterConditions?.length) {
      return 1
    }
    return formatStaticCombineFilters(
      formContent.value.staticCombineRecommendJobFilterConditions
    )?.filter(Boolean).length
  }
  return calculateTotalCombinations(
    formContent.value.anyCombineRecommendJobFilter,
    anyCombineBossRecommendFilterHasCondition.value
      ? !formContent.value.isSkipEmptyConditionForCombineRecommendJobFilter
      : true
  )
})
watch(
  () => currentAnyCombineRecommendJobFilterCombinationCount.value,
  (v) => {
    const allCountMap = {}
    Object.entries(formContent.value.anyCombineRecommendJobFilter).forEach(([k, v]) => {
      allCountMap[k + 'Length'] = v?.length
    })
    gtagRenderer('any_combine_rjfc_count', {
      combinedAllCount: v,
      ...allCountMap
    })
  }
)

const unwatchAnyCombineRecommendJobFilter = ref<null | (() => void)>(null)
onBeforeUnmount(() => {
  unwatchAnyCombineRecommendJobFilter.value?.()
})
const pendingCommonConfigMigration = ref(false)
let configFetchSeq = 0
async function fetchConfigFileContent(): Promise<void> {
  const seq = ++configFetchSeq
  const res = await electron.ipcRenderer.invoke('fetch-config-file-content')
  if (seq !== configFetchSeq) return
  console.log(res)
  pendingCommonConfigMigration.value = Object.hasOwn(
    res.config['boss.json'] ?? {},
    'fieldsForUseCommonConfig'
  )
  formContent.value.dingtalkRobotAccessToken = res.config['dingtalk.json']['groupRobotAccessToken']
  formContent.value.expectCompanies = (res.config['boss.json']?.expectCompanies ?? []).join(',')
  formContent.value.anyCombineRecommendJobFilter = res.config['boss.json']
    ?.anyCombineRecommendJobFilter ?? {
    salaryList: [],
    experienceList: [],
    degreeList: [],
    scaleList: [],
    industryList: []
  }
  unwatchAnyCombineRecommendJobFilter.value?.()
  unwatchAnyCombineRecommendJobFilter.value = watch(
    () => formContent.value?.anyCombineRecommendJobFilter,
    debounce(() => {
      gtagRenderer('any_combine_filter_changed')
    }, 2000),
    {
      deep: true
    }
  )
  // 旧配置缺字段时仍按自由组合兜底，与运行时 index.mjs 的 ?? ANY_COMBINE 一致；
  // 新用户的默认值来自模板（固定组合），不受这里的兜底影响。
  formContent.value.combineRecommendJobFilterType =
    res.config['boss.json']?.combineRecommendJobFilterType ??
    CombineRecommendJobFilterType.ANY_COMBINE
  formContent.value.staticCombineRecommendJobFilterConditions = res.config['boss.json']
    ?.staticCombineRecommendJobFilterConditions?.length
    ? res.config['boss.json'].staticCombineRecommendJobFilterConditions
    : []
  if (
    res.config['boss.json']?.expectJobRegExpStr &&
    typeof res.config['boss.json']?.expectJobNameRegExpStr === 'undefined' &&
    typeof res.config['boss.json']?.expectJobTypeRegExpStr === 'undefined' &&
    typeof res.config['boss.json']?.expectJobDescRegExpStr === 'undefined'
  ) {
    res.config['boss.json'].expectJobNameRegExpStr = res.config['boss.json'].expectJobRegExpStr
    res.config['boss.json'].expectJobTypeRegExpStr = res.config['boss.json'].expectJobRegExpStr
    res.config['boss.json'].expectJobDescRegExpStr = res.config['boss.json'].expectJobRegExpStr
  }
  formContent.value.expectJobNameRegExpStr = res.config['boss.json'].expectJobNameRegExpStr?.trim()
  formContent.value.expectJobTypeRegExpStr = res.config['boss.json'].expectJobTypeRegExpStr?.trim()
  formContent.value.expectJobDescRegExpStr = res.config['boss.json'].expectJobDescRegExpStr?.trim()

  formContent.value.jobNotMatchStrategy = strategyOptionWhenCurrentJobNotMatch
    .map((it) => it.value)
    .includes(res.config['boss.json'].jobNotMatchStrategy)
    ? res.config['boss.json'].jobNotMatchStrategy
    : MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
  formContent.value.markAsNotActiveSelectedTimeRange = isNaN(
    parseInt(String(res.config['boss.json'].markAsNotActiveSelectedTimeRange))
  )
    ? 7
    : parseInt(String(res.config['boss.json'].markAsNotActiveSelectedTimeRange))

  formContent.value.jobNotActiveStrategy = strategyOptionWhenCurrentJobNotMatch
    .map((it) => it.value)
    .includes(res.config['boss.json'].jobNotActiveStrategy)
    ? res.config['boss.json'].jobNotActiveStrategy
    : MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS

  // city
  formContent.value.expectCityList = res.config['boss.json']?.expectCityList ?? []
  formContent.value.expectCityNotMatchStrategy = strategyOptionWhenCurrentJobNotMatch
    .map((it) => it.value)
    .includes(res.config['boss.json'].expectCityNotMatchStrategy)
    ? res.config['boss.json'].expectCityNotMatchStrategy
    : MarkAsNotSuitOp.NO_OP
  formContent.value.strategyScopeOptionWhenMarkJobCityNotMatch =
    res.config['boss.json']?.strategyScopeOptionWhenMarkJobCityNotMatch ??
    StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB

  // salary
  const rawSalaryTypeList = res.config['boss.json'].expectSalaryTypeList
  formContent.value.expectSalaryTypeList = Array.isArray(rawSalaryTypeList)
    ? rawSalaryTypeList
        .map(Number)
        .filter(
          (it) =>
            Number.isInteger(it) && it >= SalaryType.MONTH_K && it <= SalaryType.HOUR_YUAN
        )
    : [SalaryType.MONTH_K]
  formContent.value.expectSalaryCalculateWay =
    res.config['boss.json'].expectSalaryCalculateWay ?? SalaryCalculateWay.MONTH_SALARY
  formContent.value.expectSalaryNotMatchStrategy =
    res.config['boss.json'].expectSalaryNotMatchStrategy ?? MarkAsNotSuitOp.NO_OP
  formContent.value.strategyScopeOptionWhenMarkSalaryNotMatch =
    res.config['boss.json'].strategyScopeOptionWhenMarkSalaryNotMatch ??
    StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB
  for (const group of salaryTypeGroups) {
    formContent.value[group.lowKey] =
      parseFloat(res.config['boss.json'][group.lowKey]) || null
    formContent.value[group.highKey] =
      parseFloat(res.config['boss.json'][group.highKey]) || null
    ensureSalaryRangeCorrectForFields(formContent.value, group.lowKey, group.highKey)
  }

  // work exp
  formContent.value.expectWorkExpList =
    Array.isArray(res.config['boss.json'].expectWorkExpList) &&
    res.config['boss.json'].expectWorkExpList.length
      ? res.config['boss.json'].expectWorkExpList
      : []
  formContent.value.expectWorkExpList = [
    ...new Set([...(formContent.value?.expectWorkExpList ?? [])])
  ]
  formContent.value.expectWorkExpNotMatchStrategy =
    res.config['boss.json'].expectWorkExpNotMatchStrategy ?? MarkAsNotSuitOp.NO_OP
  formContent.value.strategyScopeOptionWhenMarkJobWorkExpNotMatch =
    res.config['boss.json'].strategyScopeOptionWhenMarkJobWorkExpNotMatch ??
    StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB
  formContent.value.jobDetailRegExpMatchLogic =
    res.config['boss.json'].jobDetailRegExpMatchLogic ?? JobDetailRegExpMatchLogic.EVERY
  formContent.value.isSkipEmptyConditionForCombineRecommendJobFilter =
    res.config['boss.json'].isSkipEmptyConditionForCombineRecommendJobFilter ?? false
  formContent.value.__jobSourceList = formatJobSourceConfigToFormValue(
    res.config['boss.json'].jobSourceList || []
  )
  formContent.value.isSageTimeEnabled = res.config['boss.json'].isSageTimeEnabled ?? true
  formContent.value.sageTimeOpTimes =
    isNaN(parseInt(res.config['boss.json'].sageTimeOpTimes)) ||
    parseInt(res.config['boss.json'].sageTimeOpTimes) < 1
      ? 100
      : parseInt(res.config['boss.json'].sageTimeOpTimes)
  formContent.value.sageTimePauseMinute =
    isNaN(parseFloat(res.config['boss.json'].sageTimePauseMinute)) ||
    parseFloat(res.config['boss.json'].sageTimePauseMinute) < 0
      ? 15
      : parseFloat(res.config['boss.json'].sageTimePauseMinute)
  formContent.value.blockCompanyNameRegExpStr =
    res.config['boss.json'].blockCompanyNameRegExpStr?.trim() ?? ''
  formContent.value.blockCompanyNameRegMatchStrategy =
    res.config['boss.json'].blockCompanyNameRegMatchStrategy ?? MarkAsNotSuitOp.NO_OP
  formContent.value.jobFilterLlmPrompt =
    res.config['boss.json']?.jobFilterLlmPrompt?.trim() ?? ''
  formContent.value.jobFilterMatchType =
    res.config['boss.json']?.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  formContent.value.jobFilterUseResume =
    res.config['boss.json']?.jobFilterUseResume === true
  // 无效值（非正整数、0、缺字段）回落默认 15
  formContent.value.jobFilterListBatchSize = normalizeJobFilterListBatchSize(
    res.config['boss.json']?.jobFilterListBatchSize
  )
}
void fetchConfigFileContent()

const jobSourceFormItemSectionEl = ref()
const jobDetailRegExpSectionEl = ref()
const blockCompanyNameRegExpSectionEl = ref()
// 「字符串/正则匹配」tab 专属的校验：切到 AI 匹配后这些字段不可见，
// 若仍参与校验，保存会被拦下而错误提示落在隐藏 tab 内，用户找不到可改的字段。
const regexTabFormRules = {
  expectJobNameRegExpStr: {
    trigger: 'blur',
    validator: getRuleOfExpectJobNameRegExpStr({ gtagRenderer, jobDetailRegExpSectionEl })
  },
  expectJobTypeRegExpStr: {
    trigger: 'blur',
    validator: getRuleOfExpectJobTypeRegExpStr({ gtagRenderer, jobDetailRegExpSectionEl })
  },
  expectJobDescRegExpStr: {
    trigger: 'blur',
    validator: getRuleOfExpectJobDescRegExpStr({ gtagRenderer, jobDetailRegExpSectionEl })
  },
  blockCompanyNameRegExpStr: {
    trigger: 'blur',
    validator: getRuleOfBlockCompanyNameRegExpStr({ gtagRenderer, blockCompanyNameRegExpSectionEl })
  }
}

const formRules = computed(() => ({
  expectSalaryTypeList: {
    trigger: 'change',
    validator(_, value, cb) {
      if (Array.isArray(value) && value.length > 0) {
        cb()
        return
      }
      cb(new Error('至少选择一种计薪方式'))
      salarySectionEl.value?.scrollIntoViewIfNeeded?.()
    }
  },
  __jobSourceList: {
    trigger: null,
    validator(_, value, cb) {
      if (!Array.isArray(value)) {
        cb()
        return
      }
      if (value.every((it) => !it.enabled)) {
        cb(new Error(`将上方任一来源设置为“启用”后才能继续`))
        return
      }
      const configMap = {}
      for (const config of value) {
        if (configMap[config.type]) {
          continue
        }
        configMap[config.type] = config
      }
      if (
        !configMap.expect.enabled &&
        !configMap.recommend.enabled &&
        configMap.search.enabled &&
        !configMap.search?.children?.some((it) => it.enabled && it.keyword?.trim())
      ) {
        cb(new Error(`将上方任一来源设置为“启用”后才能继续`))
        jobSourceFormItemSectionEl.value?.scrollIntoViewIfNeeded()
        return
      }
      cb()
    }
  },
  sageTimeOpTimes: {
    validator(_, value, cb) {
      if (!formContent.value.isSageTimeEnabled) {
        cb()
        return
      }
      if (value < 1 || isNaN(parseInt(value))) {
        cb(new Error(`最小值为1，请重试`))
        return
      }
      cb()
    }
  },
  sageTimePauseMinute: {
    validator(_, value, cb) {
      if (!formContent.value.isSageTimeEnabled) {
        cb()
        return
      }
      if (value < 0 || isNaN(parseFloat(value))) {
        cb(new Error(`最小值为0，请重试`))
        return
      }
      cb()
    }
  },
  ...(formContent.value.jobFilterMatchType === 'regex' ? regexTabFormRules : {})
}))

const formRef = ref<InstanceType<typeof ElForm>>()
const runRecordId = ref<number | null>(null)
const runningOverlayRef = ref<RunningOverlayExposed | null>(null)
const taskManagerStore = useTaskManagerStore()
const CURRENT_WORKER_ID = 'geekAutoStartWithBossMain'
// 接管不是本页启动的运行中任务（MCP / 定时任务 / 另一个窗口）：
// 轮询里出现同名 worker 就打开运行遮罩，并从运行态快照恢复 runRecordId。
useRunningTaskAdoption({
  workerId: CURRENT_WORKER_ID,
  runRecordId,
  overlayRef: runningOverlayRef
})
const mockPreviewSupported = ref(false)
const resumeSummary = ref({ count: 0, aliases: [] as string[], hasValid: false })
const resumeSummaryLoaded = ref(false)

async function fetchResumeSummary() {
  try {
    const summary = await electron.ipcRenderer.invoke('resume-library:enabled-summary')
    resumeSummary.value = {
      count: summary?.count ?? 0,
      aliases: summary?.aliases ?? [],
      hasValid: Boolean(summary?.hasValid)
    }
  } catch (err) {
    console.log(err)
    resumeSummary.value = { count: 0, aliases: [], hasValid: false }
  } finally {
    resumeSummaryLoaded.value = true
  }
}

async function openResumeMaintenance() {
  try {
    await electron.ipcRenderer.invoke('resume-edit')
  } catch (err) {
    // 用户关闭维护窗口
    console.log(err)
  }
  await fetchResumeSummary()
}
const previewOpened = ref(false)
let previewUpdateTimer: ReturnType<typeof setTimeout> | null = null
/** 模拟运行启动时记录的匹配方式，用于结束事件与 UI 匹配方式变更解耦。 */
const simulateRunMatchType = ref<'regex' | 'ai' | null>(null)

function handleWorkerExited(
  _event,
  payload: { workerId?: string; isSimulation?: boolean; restarting?: boolean }
) {
  if (payload?.workerId !== CURRENT_WORKER_ID) return
  // 「真实开聊」与「模拟运行」共用同一个 workerId，只有主进程知道这次是哪种。
  // 真实开聊结束（包括用户主动结束）不应提示「模拟运行结束」。
  if (!payload?.isSimulation || payload.restarting) return
  const finishedMatchType =
    simulateRunMatchType.value ??
    (formContent.value.jobFilterMatchType === 'ai' ? 'ai' : 'regex')
  simulateRunMatchType.value = null
  gtagRenderer('simulate_run_finished', { match_type: finishedMatchType })
  if (formContent.value.jobFilterMatchType === 'ai') {
    ElMessage.info({
      message: previewOpened.value
        ? 'AI 判定结果已更新到 mock 预览'
        : '模拟运行结束，可点「测试筛选条件」查看 AI 判定结果',
      grouping: true
    })
  }
}

let unsubscribeOobeCompleted: (() => void) | null = null
onMounted(async () => {
  unsubscribeOobeCompleted = window.api.oobe.onCompleted(() => {
    // 向导会整体覆盖 boss.json；主面板保持挂载（KeepAlive）时必须主动重读，
    // 否则匹配方式、筛选条件等仍是打开向导前的旧值。
    void fetchConfigFileContent()
  })
  electron.ipcRenderer.on('worker-exited', handleWorkerExited)
  electron.ipcRenderer.on('resume-library:updated', fetchResumeSummary)
  void fetchResumeSummary()
  electron.ipcRenderer
    .invoke('mock-preview:supported')
    .then((supported) => {
      mockPreviewSupported.value = Boolean(supported)
    })
    .catch(() => {
      mockPreviewSupported.value = false
    })
  // 运行浮层的接管由 useRunningTaskAdoption 负责（也覆盖「页面挂载之后
  // 任务才被外部启动」的情况，这里不再单独做一次 onMounted 判定）。
  await taskManagerStore.getRunningTasks()
})

onBeforeUnmount(() => {
  unsubscribeOobeCompleted?.()
})

// #region 简历匹配拦截对话框：10s 倒计时后自动继续（不使用简历）
type ResumeGateAction = 'cancel' | 'edit' | 'continue'
const RESUME_GATE_COUNTDOWN_SECONDS = 10
const resumeGateVisible = ref(false)
const resumeGateCountdown = ref(RESUME_GATE_COUNTDOWN_SECONDS)
const resumeGateCounting = ref(false)
const resumeGateMessage = ref('')
let resumeGateResolve: ((action: ResumeGateAction) => void) | null = null
let resumeGateTimer: ReturnType<typeof setInterval> | null = null
let resumeGateReason: 'no_enabled_resume' | 'invalid_resume' = 'no_enabled_resume'

const resumeGateContinueText = computed(() => {
  const base = '继续运行，但不使用简历进行匹配'
  return resumeGateCounting.value && resumeGateCountdown.value > 0
    ? `${base}(${resumeGateCountdown.value})`
    : base
})

function clearResumeGateTimer() {
  if (resumeGateTimer) {
    clearInterval(resumeGateTimer)
    resumeGateTimer = null
  }
  resumeGateCounting.value = false
}

function onResumeGateDocumentClick(event: MouseEvent) {
  if (!resumeGateVisible.value) return
  const target = event.target as HTMLElement | null
  if (target?.closest('.resume-gate-continue')) return
  // 点击按钮外任意位置：停止倒计时，不再自动继续
  clearResumeGateTimer()
}

function closeResumeGate(action: ResumeGateAction, auto = false) {
  if (!resumeGateVisible.value && !resumeGateResolve) return
  clearResumeGateTimer()
  document.removeEventListener('click', onResumeGateDocumentClick, true)
  resumeGateVisible.value = false
  gtagRenderer('resume_gate_action', {
    action: auto ? 'auto_continue' : action,
    reason: resumeGateReason
  })
  const resolve = resumeGateResolve
  resumeGateResolve = null
  resolve?.(action)
}

function openResumeGateDialog(
  secondLine: string,
  reason: 'no_enabled_resume' | 'invalid_resume'
): Promise<ResumeGateAction> {
  resumeGateReason = reason
  resumeGateMessage.value = secondLine
  resumeGateCountdown.value = RESUME_GATE_COUNTDOWN_SECONDS
  resumeGateCounting.value = true
  resumeGateVisible.value = true
  gtagRenderer('resume_gate_dialog_shown', { reason })
  document.removeEventListener('click', onResumeGateDocumentClick, true)
  document.addEventListener('click', onResumeGateDocumentClick, true)
  if (resumeGateTimer) clearInterval(resumeGateTimer)
  resumeGateTimer = setInterval(() => {
    if (!resumeGateCounting.value) return
    resumeGateCountdown.value = Math.max(0, resumeGateCountdown.value - 1)
    if (resumeGateCountdown.value === 0) {
      // 10s 无操作：自动选择「继续运行，但不使用简历进行匹配」
      closeResumeGate('continue', true)
    }
  }, 1000)
  return new Promise((resolve) => {
    resumeGateResolve = resolve
  })
}

function handleResumeGateClose() {
  closeResumeGate('cancel')
}

function onResumeGateEdit() {
  closeResumeGate('edit')
}

function onResumeGateContinue() {
  closeResumeGate('continue')
}

onBeforeUnmount(() => {
  if (resumeGateVisible.value) closeResumeGate('cancel')
})
// #endregion

type JobFilterValidationResult =
  | { ok: true }
  | {
      ok: false
      reason: 'prompt_missing' | 'resume_gate_cancelled' | 'resume_gate_edit'
    }

async function validateJobFilterMatchType(): Promise<JobFilterValidationResult> {
  if (
    formContent.value.jobFilterMatchType === 'ai' &&
    !formContent.value.jobFilterLlmPrompt?.trim()
  ) {
    ElMessage.error({
      message: 'AI 匹配模式需要填写 Prompt',
      grouping: true
    })
    return { ok: false, reason: 'prompt_missing' }
  }
  if (formContent.value.jobFilterMatchType === 'ai' && formContent.value.jobFilterUseResume) {
    // 运行前重新读一次启用摘要，避免页面展示过期
    await fetchResumeSummary()
    if (!resumeSummary.value.hasValid) {
      const reason = resumeSummary.value.count ? 'invalid_resume' : 'no_enabled_resume'
      const action = await openResumeGateDialog(
        resumeSummary.value.count
          ? '但目前简历内容无效；您需要编辑一下您的简历'
          : '但目前没有启用任何简历；您需要在简历维护中启用至少一份简历',
        reason
      )
      if (action === 'continue') {
        // 保留勾选：worker 发现没有有效简历时会自动按「不带简历」匹配。
        // 这样下次启动如果仍没有有效简历，这个提示还会再次出现；
        // 用户补全简历后，保留的勾选会自然生效。
        formContent.value.jobFilterUseResume = true
      } else {
        if (action === 'edit') await openResumeMaintenance()
        return {
          ok: false,
          reason: action === 'edit' ? 'resume_gate_edit' : 'resume_gate_cancelled'
        }
      }
    }
  }
  return { ok: true }
}

function buildMockConfigPayload(): string {
  const cloned = JSON.parse(JSON.stringify(formContent.value))
  cloned.expectJobRegExpStr = undefined
  cloned.expectCompanies = normalizeCommaSplittedStr(cloned.expectCompanies ?? '')
  cloned.jobFilterLlmPrompt = String(cloned.jobFilterLlmPrompt ?? '').trim()
  cloned.jobSourceList = formatJobSourceFormValueToConfig(cloned.__jobSourceList)
  delete cloned.__jobSourceList
  cloned.__completeCommonConfigMigration = pendingCommonConfigMigration.value
  return JSON.stringify(cloned)
}

type EnsureFormResult =
  | { ok: true }
  | {
      ok: false
      reason: 'form_invalid' | 'resume_gate_cancelled' | 'resume_gate_edit'
    }

async function ensureFormValidForRun(): Promise<EnsureFormResult> {
  const matchTypeResult = await validateJobFilterMatchType()
  if (!matchTypeResult.ok) {
    return {
      ok: false,
      reason:
        matchTypeResult.reason === 'prompt_missing' ? 'form_invalid' : matchTypeResult.reason
    }
  }
  try {
    await formRef.value!.validate()
  } catch (err) {
    ElMessage.error({
      message: '表单校验失败，请检查有误的内容',
      grouping: true
    })
    console.log(err)
    return { ok: false, reason: 'form_invalid' }
  }
  return { ok: true }
}

const handleTestFilters = async () => {
  const matchType = formContent.value.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  gtagRenderer('mock_preview_open_clicked', { match_type: matchType })
  try {
    await electron.ipcRenderer.invoke('mock-preview:open', buildMockConfigPayload())
    previewOpened.value = true
  } catch (err) {
    gtagRenderer('mock_preview_open_failed', {
      match_type: matchType,
      error_code: 'open_failed'
    })
    ElMessage.error({
      message: `打开 mock 筛选测试失败：${err instanceof Error ? err.message : err}`,
      duration: 8000,
      grouping: true
    })
  }
}

function isSimulationWorkerRunning(): boolean {
  return (taskManagerStore.runningTasks ?? []).some(
    (it) => (it as { workerId?: string } | null)?.workerId === CURRENT_WORKER_ID
  )
}

const handleSimulateRun = async () => {
  const matchType = formContent.value.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  gtagRenderer('simulate_run_clicked', { match_type: matchType })
  if (isSimulationWorkerRunning()) {
    gtagRenderer('simulate_run_blocked', { reason: 'already_running' })
    ElMessage.warning({
      message: alreadyRunningMessage('求职'),
      duration: 8000,
      grouping: true
    })
    return
  }
  const guard = await ensureFormValidForRun()
  if (!guard.ok) {
    gtagRenderer('simulate_run_blocked', { reason: guard.reason })
    return
  }
  const isAiMode = formContent.value.jobFilterMatchType === 'ai'
  if (isAiMode) {
    // 与「已读不回提醒器」一致：配置无效时引导打开模型配置，但本次不自动继续
    const llmReady = await checkLlmConfigOrGuide({
      invoke: (channel, ...args) => electron.ipcRenderer.invoke(channel, ...args),
      showError: (message) => ElMessage.error({ message, grouping: true })
    })
    if (!llmReady) {
      gtagRenderer('simulate_run_blocked', { reason: 'llm_config_invalid' })
      return
    }
    const quotaConfirmed = await confirmLlmQuota()
    if (!quotaConfirmed) {
      gtagRenderer('simulate_run_blocked', { reason: 'llm_quota_cancelled' })
      return
    }
  }
  try {
    // 模拟运行只启动 worker 的浏览器；不自动打开 Electron 预览。
    // 需要看 AI 结果时，用「测试筛选条件」单独打开预览（已打开时它会实时刷新）。
    runningOverlayRef.value?.show()
    const { runRecordId: rrId, isAlreadyRunning } = await electron.ipcRenderer.invoke(
      'simulate-geek-auto-start-chat-with-boss',
      buildMockConfigPayload()
    )
    runRecordId.value = rrId ?? 0
    if (isAlreadyRunning) {
      gtagRenderer('simulate_run_blocked', { reason: 'already_running' })
      ElMessage.warning({
        message: alreadyRunningMessage('求职'),
        duration: 8000,
        grouping: true
      })
    } else {
      simulateRunMatchType.value = matchType
      gtagRenderer('simulate_run_started', { match_type: matchType })
    }
  } catch (err) {
    runningOverlayRef.value?.hide()
    gtagRenderer('simulate_run_start_failed', {
      match_type: matchType,
      error_code: 'launch_failed'
    })
    ElMessage.error({
      message: `模拟运行启动失败：${err instanceof Error ? err.message : err}`,
      duration: 8000
    })
  }
}

watch(
  formContent,
  () => {
    if (!previewOpened.value) return
    if (previewUpdateTimer) clearTimeout(previewUpdateTimer)
    previewUpdateTimer = setTimeout(() => {
      previewUpdateTimer = null
      electron.ipcRenderer
        .invoke('mock-preview:update-config', buildMockConfigPayload())
        .catch(() => void 0)
    }, 300)
  },
  { deep: true }
)

onBeforeUnmount(() => {
  electron.ipcRenderer.removeListener('worker-exited', handleWorkerExited)
  electron.ipcRenderer.removeListener('resume-library:updated', fetchResumeSummary)
  if (previewUpdateTimer) {
    clearTimeout(previewUpdateTimer)
    previewUpdateTimer = null
  }
})

const jobTypePickerVisible = ref(false)

// 历史记录 / 收藏抽屉：展示哪一类由当前选中的筛选方式决定（regex → 正则，ai → Prompt）
const assetDrawerVisible = ref(false)
const assetDrawerScope = ref<FilterLibraryScope>('history')
const assetDrawerKind = computed<FilterAssetKind>(() =>
  formContent.value.jobFilterMatchType === 'ai' ? 'prompt' : 'regex'
)

function openAssetDrawer(scope: FilterLibraryScope) {
  assetDrawerScope.value = scope
  assetDrawerVisible.value = true
}

function handleAssetUse(asset: FilterAsset) {
  if (asset.kind === 'prompt') handlePromptAssetUse(asset)
  else if (asset.kind === 'search') handleSearchAssetUse(asset)
  else handleRegexAssetUse(asset)
}

// 搜索条件的历史记录 / 收藏抽屉
const searchAssetDrawerVisible = ref(false)
const searchAssetDrawerScope = ref<FilterLibraryScope>('history')

function openSearchAssetDrawer(scope: FilterLibraryScope) {
  searchAssetDrawerScope.value = scope
  searchAssetDrawerVisible.value = true
}

function handleSearchAssetUse(asset: FilterAsset) {
  const content = parseFilterAssetContent(asset)
  applySearchConditions(formContent.value as unknown as Record<string, unknown>, content)
}

const generatingSearchConditions = ref(false)

async function handleGenerateSearchConditions() {
  if (generatingSearchConditions.value) return
  reportSearchConditionGeneration(SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateRequested)
  let checkFailed = false
  const llmReady = await checkLlmConfigOrGuide({
    invoke: (channel, ...args) => electron.ipcRenderer.invoke(channel, ...args),
    showError: (message) => {
      checkFailed = true
      ElMessage.error({ message, grouping: true })
    }
  })
  if (!llmReady) {
    reportSearchConditionGeneration(SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateBlocked, {
      reason: checkFailed ? 'check_failed' : 'llm_config_invalid'
    })
    return
  }
  generatingSearchConditions.value = true
  const startedAt = Date.now()
  try {
    const result = await window.api.filterAuthoring.generateSearchConditions({
      form: toIpcPlain(formContent.value) as Record<string, unknown>
    })
    applyGeneratedSearchConditions(formContent.value as unknown as Record<string, unknown>, result)
    await saveSearchHistory(formContent.value as unknown as Record<string, unknown>)
    reportSearchConditionGeneration(
      SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateFinished,
      {
        duration_ms: Math.max(0, Date.now() - startedAt),
        ...summarizeSearchConditionGeneration(result)
      }
    )
    if (result.errors?.length) {
      const detail =
        result.errors.length > 3
          ? `${result.errors.slice(0, 3).join('；')} 等 ${result.errors.length} 项`
          : result.errors.join('；')
      ElMessage.warning({
        message: `已生成搜索条件，部分内容被忽略：${detail}`,
        duration: 8000,
        grouping: true
      })
    } else {
      ElMessage.success({ message: '已生成搜索条件', grouping: true })
    }
  } catch (err) {
    reportSearchConditionGeneration(
      SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateFailed,
      {
        duration_ms: Math.max(0, Date.now() - startedAt),
        error_code: classifySearchConditionsGenerateError(err)
      }
    )
    ElMessage.error({
      message: `生成搜索条件失败：${err instanceof Error ? err.message : String(err)}`,
      duration: 8000,
      grouping: true
    })
  } finally {
    generatingSearchConditions.value = false
  }
}

function applyJobTypeRegExp(pattern: string) {
  formContent.value.expectJobTypeRegExpStr = pattern
}

function handlePromptAssetUse(asset: FilterAsset) {
  const content = parseFilterAssetContent(asset)
  formContent.value.jobFilterLlmPrompt = String(content.prompt ?? '')
}

function handleRegexAssetUse(asset: FilterAsset) {
  const fields = parseFilterAssetContent(asset)
  applyFilterRuleFields(formContent.value as Record<string, unknown>, fields)
}

async function recordFilterHistory() {
  // 抽屉每次打开都会重新拉取，这里只负责写入，不必再手动刷新列表。
  //
  // 但调用方必须 `await` 它、并把它放在「保存成功」提示之前：抽屉只在挂载时拉一次
  // （FilterAssetList 的 onMounted(reload)），曾经的 `void recordFilterHistory()`
  // 让写入与提示赛跑——保存后立刻打开历史抽屉会看到「暂无记录」，且不点「刷新」
  // 就一直空着。e2e/auto-chat-config.spec.ts 的 Prompt 历史两条用例偶发失败即源于此。
  await Promise.allSettled([
    savePromptHistory(formContent.value.jobFilterLlmPrompt ?? ''),
    saveRegexHistory(formContent.value as Record<string, unknown>),
    saveSearchHistory(formContent.value as unknown as Record<string, unknown>)
  ])
}

const handleSubmit = async () => {
  gtagRenderer('save_config_and_launch_clicked', {
    has_dingtalk_robot_token: !!formContent.value?.dingtalkRobotAccessToken,
    has_expect_job_name_regex: Boolean(formContent.value?.expectJobNameRegExpStr?.trim()),
    has_expect_job_type_regex: Boolean(formContent.value?.expectJobTypeRegExpStr?.trim()),
    has_expect_job_desc_regex: Boolean(formContent.value?.expectJobDescRegExpStr?.trim()),
    has_custom_search_conditions: hasSearchConditions(pickSearchConditions(formContent.value)),
    expect_companies_count: String(formContent.value?.expectCompanies ?? '')
      .split(/[,，\n]/)
      .map((it) => it.trim())
      .filter(Boolean).length,
    crjf_type: formContent.value?.combineRecommendJobFilterType,
    crjf_cc: currentAnyCombineRecommendJobFilterCombinationCount.value?.toLocaleString?.(),
    sage_t_config: JSON.stringify({
      isEnabled: formContent.value.isSageTimeEnabled,
      pauseMinute: formContent.value.sageTimePauseMinute,
      opTimes: formContent.value.sageTimeOpTimes
    })
  })
  // remove the obsolete filter - expectJobRegExpStr
  formContent.value.expectJobRegExpStr = undefined
  formContent.value.jobFilterLlmPrompt = (formContent.value.jobFilterLlmPrompt ?? '').trim()
  if (!(await validateJobFilterMatchType()).ok) return
  try {
    await formRef.value!.validate()
  } catch (err) {
    ElMessage.error({
      message: '表单校验失败，请检查有误的内容',
      grouping: true
    })
    console.log(err)
    return
  }
  const clonedFormContent = JSON.parse(JSON.stringify(formContent.value))
  clonedFormContent.jobSourceList = formatJobSourceFormValueToConfig(
    clonedFormContent.__jobSourceList
  )
  delete clonedFormContent.__jobSourceList
  clonedFormContent.__completeCommonConfigMigration = pendingCommonConfigMigration.value
  await electron.ipcRenderer.invoke('save-config-file-from-ui', JSON.stringify(clonedFormContent))
  pendingCommonConfigMigration.value = false
  await recordFilterHistory()
  mittBus.emit('auto-start-chat-with-boss-config-saved')
  gtagRenderer('config_saved_and_launch_auto_start_chat', {
    has_dingtalk_robot_token: !!formContent.value?.dingtalkRobotAccessToken
  })

  try {
    runningOverlayRef.value?.show()
    const { runRecordId: rrId, isAlreadyRunning } = await electron.ipcRenderer.invoke(
      'run-geek-auto-start-chat-with-boss'
    )
    runRecordId.value = rrId
    if (isAlreadyRunning) {
      // 本次点击**什么也没启动**——已有一个同名任务在跑。必须说出来：
      // 否则界面只是弹出运行浮层而步骤停在第一步，看上去就是卡死。
      // 典型成因是上一轮任务卡住了却没退出（例如休眠后 Puppeteer 一直超时）。
      gtagRenderer('gascwb_already_running')
      ElMessage.warning({
        message: alreadyRunningMessage('求职'),
        duration: 8000,
        grouping: true
      })
    }
  } catch (err) {
    console.error(err)
    const failure = classifyLaunchError(err)
    if (failure.isCorrupt) {
      gtagRenderer('gascwb_cannot_run_for_corrupt')
      ElMessage.error({ message: failure.message })
      router.replace('/')
      return
    }
    // 启动失败必须可见。此前这里只 console.error + 埋点，而遮罩仍停在
    // 运行浮层——任何一种启动失败都表现为同一个「卡住」的画面。
    gtagRenderer('gascwb_cannot_run_for_unknown_error', { err })
    runningOverlayRef.value?.hide()
    ElMessage.error({ message: failure.message, duration: 8000 })
  }

  // {
  //   path: '/geekAutoStartChatWithBoss/prepareRun',
  //   query: { flow: 'geek-auto-start-chat-with-boss' }
  // }
}
const handleSave = async () => {
  gtagRenderer('save_config_clicked', {
    has_dingtalk_robot_token: !!formContent.value?.dingtalkRobotAccessToken,
    has_expect_job_name_regex: Boolean(formContent.value?.expectJobNameRegExpStr?.trim()),
    has_expect_job_type_regex: Boolean(formContent.value?.expectJobTypeRegExpStr?.trim()),
    has_expect_job_desc_regex: Boolean(formContent.value?.expectJobDescRegExpStr?.trim()),
    has_custom_search_conditions: hasSearchConditions(pickSearchConditions(formContent.value)),
    expect_companies_count: String(formContent.value?.expectCompanies ?? '')
      .split(/[,，\n]/)
      .map((it) => it.trim())
      .filter(Boolean).length,
    crjf_type: formContent.value?.combineRecommendJobFilterType,
    crjf_cc: currentAnyCombineRecommendJobFilterCombinationCount.value?.toLocaleString?.(),
    sage_t_config: JSON.stringify({
      isEnabled: formContent.value.isSageTimeEnabled,
      pauseMinute: formContent.value.sageTimePauseMinute,
      opTimes: formContent.value.sageTimeOpTimes
    })
  })
  formContent.value.expectCompanies = normalizeCommaSplittedStr(formContent.value.expectCompanies)
  formContent.value.jobFilterLlmPrompt = (formContent.value.jobFilterLlmPrompt ?? '').trim()
  if (!(await validateJobFilterMatchType()).ok) return
  try {
    await formRef.value!.validate()
  } catch (err) {
    ElMessage.error({
      message: '表单校验失败，请检查有误的内容',
      grouping: true
    })
    console.log(err)
    return
  }
  const clonedFormContent = JSON.parse(JSON.stringify(formContent.value))
  clonedFormContent.jobSourceList = formatJobSourceFormValueToConfig(
    clonedFormContent.__jobSourceList
  )
  delete clonedFormContent.__jobSourceList
  clonedFormContent.__completeCommonConfigMigration = pendingCommonConfigMigration.value
  await electron.ipcRenderer.invoke('save-config-file-from-ui', JSON.stringify(clonedFormContent))
  pendingCommonConfigMigration.value = false
  await recordFilterHistory()
  mittBus.emit('auto-start-chat-with-boss-config-saved')
  ElMessage.success('配置保存成功')
  gtagRenderer('config_saved')
}

const handleExpectCompanyTemplateClicked = getHandlerForExpectCompanyTemplateClicked({
  gtagRenderer,
  formContent
})

const handleExpectJobFilterTemplateClicked = getHandlerForExpectJobFilterTemplateClicked({
  gtagRenderer,
  formContent
})

const strategyOptionWhenCurrentJobNotMatch = [
  {
    name: '在BOSS直聘上标记不合适（推荐，这确保BOSS直聘推荐新职位来置换不合适职位）',
    value: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
  },
  {
    name: '在本地数据库中标记不合适，且7天内再遇到这个职位时直接跳过',
    value: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
  },
  {
    name: '仅在本次运行中记录不合适，且本次运行再遇到这个职位时直接跳过',
    value: MarkAsNotSuitOp.NO_OP
  }
]

const strategyScopeOptionWhenMarkJobNotMatch = [
  {
    name: '所有职位',
    value: StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB
  },
  {
    name: '仅和“期望投递公司”匹配的职位',
    value: StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB
  }
]

const handleExpectSalaryCalculateWayChanged = getHandlerForExpectSalaryCalculateWayChanged({
  gtagRenderer,
  formContent
})

const salaryMarkAsNotSuitLabelText = computed(() => {
  const textSeg = []
  if (formContent.value.expectSalaryLow) {
    textSeg.push('低于期望薪资下限')
  }
  if (formContent.value.expectSalaryHigh) {
    textSeg.push('高于期望薪资上限')
  }
  return textSeg.join(' / ')
})

const isShowSalaryMarkAsNotSuitStrategy = computed(() => {
  let flag = formContent.value.expectSalaryHigh || formContent.value.expectSalaryLow

  if (
    formContent.value.expectSalaryHigh &&
    formContent.value.expectSalaryLow &&
    formContent.value.expectSalaryHigh < formContent.value.expectSalaryLow
  ) {
    flag = false
  }

  return flag
})

const noActiveDefinitionMarks = computed(() => {
  let arr = [...activeDescList]
  arr.shift()
  arr.unshift('不筛选')
  arr = arr.map((it, index) => {
    if (index <= formContent.value.markAsNotActiveSelectedTimeRange) {
      if (formContent.value.markAsNotActiveSelectedTimeRange > 0 && index === 0) {
        return it
      }
      return {
        style: {
          color: '#1989FA',
          fontWeight: 700
        },
        label: it
      }
    }
    return it
  })
  return arr
})

function handleHowToFillDetailFilterClick() {
  gtagRenderer('click_linux_do_how_to_fill_df')
  electron.ipcRenderer.send(
    'open-external-link',
    'https://linux.do/t/topic/640626/74?u=geekgeekrun'
  )
}

// 职位来源列表的表单 ↔ 配置转换已抽到
// @renderer/features/JobSourceDragOrderer/job-source-model，配置向导的搜索条件步骤
// 复用同一套转换，保持类型与标签映射只有一份。

// 固定组合放在第一位，并作为新用户的默认遍历方式；数值含义不变，
// 旧配置的 combineRecommendJobFilterType 仍按原值回显。
const combineRecommendJobFilterTypeOptions = [
  {
    name: '使用固定组合条件进行遍历',
    value: CombineRecommendJobFilterType.STATIC_COMBINE
  },
  {
    name: '使用自由组合条件进行遍历',
    value: CombineRecommendJobFilterType.ANY_COMBINE
  }
]

/** 「每次分析职位数」输入无效（0、负数、清空）时回落到默认 15。 */
function handleJobFilterListBatchSizeChange(value: number | undefined) {
  formContent.value.jobFilterListBatchSize = normalizeJobFilterListBatchSize(value)
  gtagRenderer('job_filter_list_batch_size_changed', {
    value: formContent.value.jobFilterListBatchSize
  })
}

function handleSalaryTypeToggle(type: number, checked: unknown): void {
  const enabled =
    typeof checked === 'boolean'
      ? checked
      : formContent.value.expectSalaryTypeList.includes(type)
  gtagRenderer('expect_salary_type_toggled', { type, checked: enabled })
}

function handleJobFilterMatchTypeTabClick(pane: {
  paneName?: string | number
  props?: { name?: string | number }
}): void {
  const name = pane?.paneName ?? pane?.props?.name
  gtagRenderer('job_filter_match_type_changed', {
    value: name === 'ai' ? 'ai' : 'regex'
  })
}

function handleJobFilterUseResumeChange(checked: unknown): void {
  const enabled =
    typeof checked === 'boolean' ? checked : formContent.value.jobFilterUseResume === true
  gtagRenderer('job_filter_use_resume_toggled', { enabled })
}

const needToCheckRuntimeDependenciesHandler = () => {
  router.replace('/')
}
electron.ipcRenderer.on('need-to-check-runtime-dependencies', needToCheckRuntimeDependenciesHandler)
onUnmounted(() => {
  electron.ipcRenderer.removeListener(
    'need-to-check-runtime-dependencies',
    needToCheckRuntimeDependenciesHandler
  )
})

const isStopButtonLoading = ref(false)
const handleStopButtonClick = async () => {
  gtagRenderer('gascwb_stop_button_clicked')
  isStopButtonLoading.value = true
  try {
    await electron.ipcRenderer.invoke('stop-geek-auto-start-chat-with-boss')
    runningOverlayRef.value?.hide()
  } finally {
    isStopButtonLoading.value = false
  }
}

const handleBlockCompanyNameRegExpTemplateClicked =
  getHandlerForBlockCompanyNameRegExpTemplateClicked({
    gtagRenderer,
    formContent
  })

</script>

<style scoped lang="scss">
.geek-auto-start-run-with-boss__wrap {
  position: relative;
  .main__wrap {
    position: relative;
    z-index: 0;
    max-height: 100vh;
    .form-wrap {
      overflow: auto;
      padding-top: 20px;
      padding-left: 20px;
      padding-right: 20px;
      padding-bottom: 20px;
      .config-section + .config-section {
        margin-top: 10px;
      }
      :deep(.el-form) {
        max-width: 1000px;
        margin: 0 auto;
      }
      .last-form-item {
        :deep(.el-form-item__content) {
          margin-top: 0px;
          justify-content: flex-end;
        }
      }
    }
    .no-active-definition-text-slider {
      ::v-deep(.el-slider__marks-text) {
        font-size: 12px;
        margin-top: 22px;
        &::before {
          content: '';
          bottom: calc(100% - 6px);
          z-index: -1;
          left: 50%;
          transform: translateX(-50%);
          position: absolute;
          display: block;
          width: 2px;
          height: 20px;
          background-image: linear-gradient(var(--el-slider-runway-bg-color), transparent);
        }
      }
      ::v-deep(.el-slider__stop) {
        box-shadow: 0 0 0 2px rgba(52, 137, 255, 0.3);
      }
      ::v-deep(.el-slider__button) {
        transform: rotate(45deg);
        border-radius: 10px 10px 0px 10px;
        --el-slider-button-size: 18px;
      }
    }
  }
}


// 搜索条件卡片顶部的工具区：单独一行靠右排列，竖线分隔 AI 生成与历史/收藏入口。
.search-conditions-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-bottom: 8px;
  .search-conditions-toolbar__divider {
    width: 1px;
    height: 14px;
    background-color: var(--el-border-color);
    flex: none;
  }
  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

// 历史记录 / 收藏入口：绝对定位到选项卡标题行的右侧（el-tabs 没有右侧插槽）。
// 标题行高 40px，入口与标签文字垂直居中对齐。
.job-filter-mode-wrap {
  position: relative;
}
.job-filter-mode-entries {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
  height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
}

// 「筛选方式」是单选：标签标题里放一个与 el-radio 同款的圆点，标明当前生效的是哪一种。
// 点击仍由 el-tabs 接管（切标签即改 jobFilterMatchType），圆点只是状态指示。
.job-filter-mode-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.job-filter-mode-radio {
  box-sizing: border-box;
  flex: none;
  width: 14px;
  height: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 50%;
  background-color: var(--el-fill-color-blank);
  transition:
    border-color 0.15s,
    background-color 0.15s;
  &.is-checked {
    border: 4px solid var(--el-color-primary);
  }
}
</style>

<style lang="scss">
.form-wrap.geek-auto-start-run-with-boss {
  .el-form-item__error.el-form-item__error {
    font-size: 12px;
    line-height: 1.2em;
  }
  .job-detail-filter-wrap .el-form-item__error,
  .block-company-filter-wrap .el-form-item__error {
    position: static;
    word-break: break-word;
  }
  // 薪资组的提示落在最后一个计薪方式的输入行下面，绝对定位会压在输入项上
  .salary-type-form-item .el-form-item__error {
    position: static;
    margin-top: 10px;
    word-break: break-word;
  }
  .job-source-form-item {
    margin-bottom: 0;
    .job-source-drag-orderer {
      margin-top: 10px;
      background-color: var(--el-bg-color);
      padding: 20px;
      border: 1px solid var(--el-card-border-color);
      border-radius: 4px;
    }
    &.is-error {
      margin-bottom: 18px;
      .el-input__wrapper {
        box-shadow: 0 0 0 1px var(--el-border-color) inset;
      }
      .job-source-drag-orderer {
        background-color: var(--el-color-danger-light-9);
        border: 1px solid var(--el-color-danger);
      }
    }
  }
}

.running-overlay__wrap {
  position: absolute;
  inset: 0;
}

/* 仅「使用简历进行匹配」这一块：放宽行高，避免复选框与两行说明过紧 */
.resume-match-form-item .el-form-item__content {
  line-height: 1.5em;
}

</style>
