/* Task-oriented UI migrated from the accepted prototype. All execution uses native IPC. */
import { toast } from "../../features/Toast";
import { isSuccessfulTaskExit } from "@geekgeekrun/pm/task-exit.cjs";
import { checkpointRecovery, assertCheckpointCanResume } from "../../../../common/task-recovery.mjs";
import { taskRecoveryGuidance } from "../../../../common/task-recovery-guidance.mjs";
import { actualRunFacts } from "../../../../common/run-config-facts.mjs";
import { sourceRotationLabel } from "../../../../common/source-rotation-options.mjs";
import { reorderEnabledSources } from "../../../../common/source-order.mjs";
import SourceOrderList from "./SourceOrderList.vue";
import { experienceSelectionLabels, experienceSelectionCodes, matchesExperience, escapeKeyword, keywordPattern, allKeywordPattern, normalizeRequiredJobConditions, requiredJobConditionReasons, JOB_NATURE_OPTIONS, DEGREE_OPTIONS } from "@geekgeekrun/geek-auto-start-chat-with-boss/job-filter-config.mjs";
import { parseSalaryDetails, matchesSalaryDetails } from "@geekgeekrun/utils/job-values.cjs";
import { normalizeCitySelection, matchesCitySelection } from "@geekgeekrun/geek-auto-start-chat-with-boss/city-filter.mjs";
import { exportTemplates, parseTemplateFile, uniqueName } from "./template-io.js";
import { normalizeCompanyBrandId, describeCompanySource } from "@geekgeekrun/geek-auto-start-chat-with-boss/company-source.mjs";
import { parseMarkdown } from "./markdown.js";
import {
  REPOSITORY_URL,
  RELEASES_URL,
  releaseTag,
} from "../../../../common/repository.mjs";
// notes of each released version, written into the repository by the release workflow
import releaseNotesByVersion from "../../../../common/release-notes.json";
import * as Vue from "vue";
import {
  modelPair,
  DEFAULT_MODEL,
  AI_REQUEST_DEFAULTS,
  AI_TIMEOUT_SECONDS_RANGE,
  AI_MAX_RETRIES_RANGE,
} from "../../../../common/model-config.mjs";
import { followIssues } from "../../../../common/ux-validation.mjs";
import {
  ElMessageBox, ElCascader, ElAlert, ElButton, ElCheckbox, ElDialog, ElDrawer, ElIcon,
  ElInput, ElInputNumber, ElOption, ElPopover, ElProgress, ElRadio, ElRadioButton,
  ElRadioGroup, ElSelect, ElStep, ElSteps, ElSwitch, ElTabPane, ElTabs, ElTag, ElTooltip,
} from "element-plus";
import { lazyComponent } from "../../features/lazy-component";
import { positionOptions, normalizePositionCodes, hasSearchCriteria, describeSearchSource } from "@geekgeekrun/geek-auto-start-chat-with-boss/search-source.mjs";
const JobLibrary = lazyComponent(() => import("../MainLayout/JobLibrary.vue"));
const RunDataTable = lazyComponent(() => import("../../features/RunDataTable/index.vue"));
import { runDataStatsPresets } from "../../features/RunDataTable/stats-presets";
import { toDbDate, formatSalary } from "../../features/RunDataTable/format";
import { EXIT_CODE_LABELS } from "../../../../common/task-labels";
const BossLibrary = lazyComponent(() => import("../MainLayout/BossLibrary.vue"));
const CompanyLibrary = lazyComponent(() => import("../MainLayout/CompanyLibrary.vue"));
const StartChatRecord = lazyComponent(() => import("../MainLayout/StartChatRecord.vue"));
const MarkAsNotSuitRecord = lazyComponent(() => import("../MainLayout/MarkAsNotSuitRecord.vue"));
const FavoriteJobs = lazyComponent(() => import("../MainLayout/FavoriteJobs.vue"));
const ElImageViewer = lazyComponent(() => import("element-plus/es/components/image-viewer/index.mjs"));
const ElTable = lazyComponent(() => import("element-plus/es/components/table/index.mjs"));
const ElTableColumn = lazyComponent(() => import("element-plus/es/components/table/index.mjs").then(module => module.ElTableColumn));
const uxElements = {
  ElAlert, ElButton, ElCheckbox, ElDialog, ElDrawer, ElIcon, ElInput, ElInputNumber,
  ElOption, ElPopover, ElProgress, ElRadio, ElRadioButton, ElRadioGroup, ElSelect,
  ElStep, ElSteps, ElSwitch, ElTabPane, ElTable, ElTableColumn, ElTabs, ElTag, ElTooltip,
};
import {
  Fold,
  Expand,
  DArrowLeft,
  DArrowRight,
  ChatDotRound,
  Bell,
  Document,
  Collection,
  List,
  Setting,
  Compass,
  TopRight,
  QuestionFilled,
  Close,
  ArrowRight,
  View,
} from "@element-plus/icons-vue";
import { getAutoStartChatSteps } from "../../../../common/prerequisite-step-by-step-check";
import {
  useTaskManagerStore,
  useUpdateStore,
  useRunDataJumpStore,
} from "../../store";
import buildInfo from "../../../../common/build-info.json";
import "./filter-data.js";
import "./keyword-examples.js";
import "./ux.css";
import { refractionMap } from "./glass.js";
import { sidebarGlassPresentation } from "./glass-support.js";
import RunPolicySettings from "./RunPolicySettings.vue";
import { RUN_PROFILES, normalizeRunPolicy, policyRunConfig, estimateRun, ACCOUNT_DAILY_CHAT_LIMIT } from "@geekgeekrun/geek-auto-start-chat-with-boss/run-policy.mjs";
import {
  missingJobFields,
  scopedMarkStrategy,
} from "@geekgeekrun/geek-auto-start-chat-with-boss/job-safety.mjs";
import {
  readRunSettings,
  waitSeconds,
  DEFAULT_JOB_LIST_LOAD_WAIT_SECONDS,
  DEFAULT_JOB_DETAIL_VIEW_WAIT_SECONDS,
  MAX_WAIT_SECONDS,
  DEFAULT_PER_SOURCE_SUCCESS_LIMIT,
  DEFAULT_NO_MATCH_STREAK_LIMIT,
  DEFAULT_FILTER_COMBINATION_LIMIT,
  MAX_FILTER_COMBINATION_LIMIT,
  filterCombinationLimit,
  DEFAULT_RUN_BUDGET,
  MAX_RUN_BUDGET,
  normalizeRunBudget,
} from "@geekgeekrun/geek-auto-start-chat-with-boss/run-settings.mjs";
import {
  DEFAULT_POSTER_HR_TITLE_REG_EXP_STR,
} from "@geekgeekrun/geek-auto-start-chat-with-boss/poster-title-filter.mjs";
import {
  createNativeState,
  validModelList,
  followErrors,
  normalizeCache,
} from "./native-state.js";
import {
  isSearchRotationEnabled,
  searchOptionsForRun,
  countPlatformCombinations,
  potentialSourceCount,
  positionCascaderProps,
  emptyPositionCodes,
  ensureCompanySource,
} from "./search-settings.js";

export default Vue.defineComponent({
  name: "UxWorkspace",
  async setup() {
    const R = { ...Vue, message: toast },
      h = R.h,
      ref = R.ref;
    const clone = (x) => JSON.parse(JSON.stringify(x));
    let native;
    const [request, restoreContext] = Vue.withAsyncContext(() =>
      createNativeState(),
    );
    try {
      native = await request;
      restoreContext();
    } catch {
      restoreContext();
      return () =>
        h("section", { class: "ux-card" }, [
          h("h1", "配置加载失败"),
          h("p", "请检查数据目录是否可读。原有配置不会被替换。"),
          h("button", { onClick: () => location.reload() }, "重新加载"),
        ]);
    }
    const initial = native.state();
    const taskStore = useTaskManagerStore(),
      updateStore = useUpdateStore();
    const activeLabels = [
      "",
      "半年前活跃",
      "近半年活跃",
      "5月内活跃",
      "4月内活跃",
      "3月内活跃",
      "2月内活跃",
      "本月活跃",
      "2周内活跃",
      "本周活跃",
      "3日内活跃",
      "昨日活跃",
      "今日活跃",
      "刚刚活跃",
    ];
    const defaults = {
      titles: [],
      cities: [],
      salary: false,
      unit: null,
      low: null,
      high: null,
      extra: [],
      companies: [],
      excluded: [],
      experience: [],
      requiredConditions: normalizeRequiredJobConditions(),
      categories: [],
      description: [],
      hr: false,
      activity: "不限",
      source: "search",
      sourceWords: [],
      independentWords: false,
      moreSources: [],
      pause: true,
      actions: 100,
      minutes: 15,
      perSourceSuccessLimit: null,
      noMatchStreakLimit: null,
      runBudget: { ...DEFAULT_RUN_BUDGET },
      runInBackground: true,
      strategy: 3,
      overrides: {},
      scopes: {},
      inherit: false,
      inheritedFields: [
        "titles",
        "cities",
        "salary",
        "companies",
        "excluded",
        "categories",
        "description",
        "hr",
      ],
      regexMode: false,
      regexTitle: "",
      regexType: "",
      regexDesc: "",
      regexExclude: "",
      regexLogic: 1,
    };
    const cached = normalizeCache(initial.uxState);
    const original = initial.config["boss.json"];
    // Existing expressions are never silently interpreted as ordinary keywords.
    const adopted = {
      ...defaults,
      titles: [],
      cities: original.expectCityList || [],
      requiredConditions: clone(original.requiredJobConditions || defaults.requiredConditions),
      salary:
        original.expectSalaryLow != null || original.expectSalaryHigh != null,
      low:
        original.expectSalaryLow == null
          ? null
          : original.expectSalaryLow *
            (Number(original.expectSalaryCalculateWay ?? 1) === 1 ? 1000 : 1),
      high:
        original.expectSalaryHigh == null
          ? null
          : original.expectSalaryHigh *
            (Number(original.expectSalaryCalculateWay ?? 1) === 1 ? 1000 : 1),
      unit: ({ 1: "month", 2: "year", 3: "day", 4: "hour" })[original.expectSalaryCalculateWay || 1],
      pause: original.isSageTimeEnabled,
      actions: original.sageTimeOpTimes,
      minutes: original.sageTimePauseMinute,
      runBudget: { ...DEFAULT_RUN_BUDGET },
      runInBackground: true,
      perSourceSuccessLimit:
        original.autoChatPerSourceSuccessLimit == null
          ? null
          : original.autoChatPerSourceSuccessLimit,
      noMatchStreakLimit:
        original.autoChatNoMatchStreakLimit == null
          ? null
          : original.autoChatNoMatchStreakLimit,
      companies: initial.config["target-company-list.json"] || [],
      hr: original.isPosterHrFilterEnabled,
      hrRule: original.posterHrTitleRegExpStr,
      experience: experienceSelectionLabels(original.expectWorkExpList || []),
      activity:
        original.markAsNotActiveSelectedTimeRange > 0
          ? activeLabels[original.markAsNotActiveSelectedTimeRange + 1] ||
            "不限"
          : "不限",
      legacySources: original.jobSourceList.some((s) => s.enabled),
      regexMode: Boolean(
        original.expectJobNameRegExpStr ||
          original.expectJobTypeRegExpStr ||
          original.expectJobDescRegExpStr ||
          original.blockCompanyNameRegExpStr,
      ),
      regexTitle: original.expectJobNameRegExpStr,
      regexType: original.expectJobTypeRegExpStr,
      regexDesc: original.expectJobDescRegExpStr,
      regexExclude: original.blockCompanyNameRegExpStr,
      regexLogic: original.jobDetailRegExpMatchLogic,
      overrides: {
        title: original.jobNotMatchStrategy,
        city: original.expectCityNotMatchStrategy,
        salary: original.expectSalaryNotMatchStrategy,
        experience: original.expectWorkExpNotMatchStrategy,
        company: original.blockCompanyNameRegMatchStrategy,
        hr: original.posterHrNotMatchStrategy,
        activity: original.jobNotActiveStrategy,
      },
      scopes: {
        city: original.strategyScopeOptionWhenMarkJobCityNotMatch,
        salary: original.strategyScopeOptionWhenMarkSalaryNotMatch,
        experience: original.strategyScopeOptionWhenMarkJobWorkExpNotMatch,
      },
    };
    const common = initial.config["common-job-condition-config.json"];
    // Materialize the original shared-field bindings before retiring the duplicate preference UI.
    if (!cached?.draft) {
      const flags = original.fieldsForUseCommonConfig || {};
      if (flags.city) adopted.cities = clone(common.expectCityList || []);
      if (flags.requiredConditions) adopted.requiredConditions = clone(common.requiredJobConditions || defaults.requiredConditions);
      if (flags.expectCompanies)
        adopted.companies = clone(common.expectCompanies || []);
      if (flags.salary) {
        adopted.low =
          common.expectSalaryLow == null
            ? null
            : common.expectSalaryLow *
              (Number(common.expectSalaryCalculateWay ?? 1) === 1 ? 1000 : 1);
        adopted.high =
          common.expectSalaryHigh == null
            ? null
            : common.expectSalaryHigh *
              (Number(common.expectSalaryCalculateWay ?? 1) === 1 ? 1000 : 1);
        adopted.unit = ({ 1: "month", 2: "year", 3: "day", 4: "hour" })[common.expectSalaryCalculateWay || 1];
        adopted.salary = adopted.low != null || adopted.high != null;
      }
      if (flags.jobDetail) {
        for (const [raw, key] of [
          ["expectJobNameRegExpStr", "regexTitle"],
          ["expectJobTypeRegExpStr", "regexType"],
          ["expectJobDescRegExpStr", "regexDesc"],
          ["jobDetailRegExpMatchLogic", "regexLogic"],
        ])
          adopted[key] = common[raw];
        adopted.hr = common.isPosterHrFilterEnabled;
        adopted.hrRule = common.posterHrTitleRegExpStr;
      }
      if (flags.blockCompanyNameRegExpStr)
        adopted.regexExclude = common.blockCompanyNameRegExpStr;
      adopted.regexMode = Boolean(
        adopted.regexTitle ||
          adopted.regexType ||
          adopted.regexDesc ||
          adopted.regexExclude,
      );
    }
    const commonDraft = {
      ...clone(defaults),
      cities: common.expectCityList || [],
      companies: common.expectCompanies || [],
      requiredConditions: clone(common.requiredJobConditions || defaults.requiredConditions),
      regexMode: Boolean(
        common.expectJobNameRegExpStr ||
          common.expectJobTypeRegExpStr ||
          common.expectJobDescRegExpStr ||
          common.blockCompanyNameRegExpStr,
      ),
      regexTitle: common.expectJobNameRegExpStr,
      regexType: common.expectJobTypeRegExpStr,
      regexDesc: common.expectJobDescRegExpStr,
      regexExclude: common.blockCompanyNameRegExpStr,
      regexLogic: common.jobDetailRegExpMatchLogic,
      hr: common.isPosterHrFilterEnabled,
      hrRule: common.posterHrTitleRegExpStr,
      low:
        common.expectSalaryLow == null
          ? null
          : common.expectSalaryLow *
            (Number(common.expectSalaryCalculateWay ?? 1) === 1 ? 1000 : 1),
      high:
        common.expectSalaryHigh == null
          ? null
          : common.expectSalaryHigh *
            (Number(common.expectSalaryCalculateWay ?? 1) === 1 ? 1000 : 1),
      salary: common.expectSalaryLow != null || common.expectSalaryHigh != null,
      unit: ({ 1: "month", 2: "year", 3: "day", 4: "hour" })[common.expectSalaryCalculateWay || 1],
    };
    const draft = ref(cached?.draft || adopted),
      shared = ref(cached?.shared || commonDraft);
    draft.value.requiredConditions ??= clone(adopted.requiredConditions);
    shared.value.requiredConditions ??= clone(commonDraft.requiredConditions);
    // Run settings were added after drafts could be cached; fill them from the saved config.
    {
      const runSettings = readRunSettings({ ...original, autoChatRunBudget: DEFAULT_RUN_BUDGET, autoChatRunInBackground: true });
      for (const key of Object.keys(runSettings))
        if (draft.value[key] === undefined) draft.value[key] = runSettings[key];
    }
    // Previously unchecked salary fields were inactive drafts, not constraints.
    for (const d of [draft.value, shared.value])
      if (!d.salary) {
        d.low = null;
        d.high = null;
        d.unit = null;
      }
    if (!draft.value.sourceList) {
      const d = draft.value;
      d.sourceList = d.legacySources
        ? clone(original.jobSourceList)
        : [d.source, ...d.moreSources.filter((x) => x !== d.source)].map(
            (type) => ({
              type,
              enabled: true,
              ...(type === "search"
                ? {
                    children: (d.independentWords
                      ? d.sourceWords
                      : d.titles
                    ).map((keyword) => ({
                      type: "search-kw",
                      enabled: true,
                      keyword,
                    })),
                  }
                : {}),
            }),
          );
      for (const type of ["search", "expect", "recommend"])
        if (!d.sourceList.some((s) => s.type === type))
          d.sourceList.push({
            type,
            enabled: false,
            ...(type === "search" ? { children: [] } : {}),
          });
    }
    ensureCompanySource(draft.value);
    if (
      !draft.value.sourceList.find((s) => s.type === "search").children?.length
    )
      draft.value.sourceList.find((s) => s.type === "search").children = [
        { type: "search-kw", enabled: true, keyword: "" },
      ];
    draft.value.platformFilters ??= clone(
      original.anyCombineRecommendJobFilter || {
        cityList: [],
        salaryList: [],
        experienceList: [],
        degreeList: [],
        industryList: [],
        scaleList: [],
      },
    );
    draft.value.platformMode ??= original.combineRecommendJobFilterType || 1;
    draft.value.platformCombos ??= clone(
      original.staticCombineRecommendJobFilterConditions || [],
    );
    draft.value.skipEmpty ??=
      original.isSkipEmptyConditionForCombineRecommendJobFilter;
    const follow = ref(
      cached?.follow || {
        source:
          original.autoReminder.rechatContentSource === 2 ? "ai" : "emotion",
        opening: original.autoReminder.openContentSource === 2 ? "ai" : "fixed",
        openingText: original.autoReminder.constantOpenContent || "",
        days: original.autoReminder.rechatLimitDay,
        interval: original.autoReminder.throttleIntervalMinutes,
        roleOnly: original.autoReminder.onlyRemindBossWithExpectJobType,
        exclude: original.autoReminder.onlyRemindBossWithoutBlockCompanyName,
        context: original.autoReminder.recentMessageQuantityForLlm,
        fallback:
          original.autoReminder.rechatLlmFallback === 2 ? "stop" : "emotion",
      },
    );
    if (follow.value.source === "fixed") follow.value.source = "emotion";
    if (follow.value.opening === "platform") follow.value.opening = "fixed";
    if (!["emotion", "stop"].includes(follow.value.fallback))
      follow.value.fallback = "stop";
    const route = ref("auto"),
      dirty = ref(
        Boolean(
          initial.pendingDraft?.autoDirty || initial.pendingDraft?.followDirty,
        ),
      ),
      savedAt = ref(cached?.savedAt || ""),
      errors = ref([]);
    const validationAttempted = ref(false);
    let validationTask = "auto";
    const draftSaveState = ref(dirty.value ? "修改已保留，尚未保存" : "已保存"),
      draftSaveError = ref("");
    let draftSaveTimer;
    const preview = ref(null),
      previewBusy = ref(false),
      imagePreview = ref(null),
      modal = ref(""),
      modalTitle = ref(""),
      modalRoute = ref("");
    let previewRequest = 0;
    const tasksTab = ref("current"),
      jumpStore = useRunDataJumpStore();
    const recordTab = ref("chat"),
      libraryTab = ref("jobs"),
      settingTab = ref("account");
    const platformOpen = ref(false),
      searchRotationOpen = ref(false),
      sourceSwitchOpen = ref(false),
      runBudgetOpen = ref(false),
      platformFiltersOpen = ref(false),
      extraConditionsOpen = ref(false),
      companyConditionsOpen = ref(false),
      browserOptionsOpen = ref(false),
      runModeSelectionKey = ref(0),
      policyExceptionsOpen = ref(false),
      activeAutoSection = ref("job-run-mode");
    // the 找岗位 configuration is a step-by-step form; this is the step on screen
    const autoStep = ref("job-run-mode"),
      // the single run pace (设置 → 运行节奏); paceForm is its edit copy
      globalPace = ref(null),
      paceForm = ref(null),
      paceSaving = ref(false);
    const globalPolicy = ref(null), dailyInfo = ref(null), scheduledRuns = ref([]);
    const startupChoice = ref("now"), scheduledTime = ref(""), scheduleError = ref(""), schedulePage = ref(1);
    const companyEditor = ref(null),
      companyKey = ref("companies"),
      companyBusy = ref(false),
      companyError = ref("");
    let companyHost;
    const templates = ref(cached?.templates || []),
      activeTemplate = ref(cached?.activeTemplate || ""),
      templateBaseline = ref(cached?.templateBaseline || "");
    const templateName = ref(""),
      templateError = ref(""),
      templateDrafts = ref(cached?.templateDrafts || {});
    const templatePickerOpen = ref(false),
      templateMenu = ref(""),
      templateRename = ref(""),
      renameName = ref(""),
      renameError = ref(""),
      templateDelete = ref("");
    const running = ref({ auto: false, follow: false }),
      // waiting in the daemon's task queue (BOSS tasks run one at a time)
      queued = ref({ auto: false, follow: false }),
      checks = ref(""),
      preparing = ref(false),
      runtimeSteps = ref([]),
      starting = ref(false),
      stopping = ref(false),
      taskPanel = ref(false),
      shortResume = ref(false);
    const taskProgress = ref({ auto: null, follow: null }),
      progressClock = ref(Date.now());
    const progressTimer = setInterval(() => {
      progressClock.value = Date.now();
    }, 1000);
    const requestedStop = { auto: false, follow: false };
    const login = ref(initial.cookie.length > 0),
      browser = ref(Boolean(initial.browser?.executablePath));
    // empty entries (e.g. a fresh install's llm.json) show the default model in the form only;
    // the run itself still treats them as unconfigured until saved
    const formModels = (list) =>
      modelPair(list).map((m) =>
        !m.model && !m.providerCompleteApiUrl ? { ...m, ...DEFAULT_MODEL } : m,
      );
    const modelForm = ref(
      formModels(initial.modelDraft || initial.config["llm.json"]),
    );
    const otherModelsOpen = ref(false),
      browserForm = ref({ path: initial.browser?.executablePath || "" }),
      browserBusy = ref(false),
      dingtalkForm = ref({ token: "" }),
      // model ids fetched from each model's API, keyed by role
      modelLists = ref({}),
      modelListLoading = ref({}),
      modelListError = ref({}),
      dingtalkBusy = ref(false),
      browserError = ref("");
    const promptKind = ref("rechat"),
      promptText = ref("");
    const nav = [
      ["auto", "找岗位"],
      ["follow", "消息跟进"],
      ["records", "求职记录"],
      ["library", "资料库"],
      ["tasks", "任务列表"],
      ["settings", "设置"],
    ];
    // groups of the left navigation; "browse" is the 自己逛 action, not a page
    const navGroups = [
      ["逛BOSS", ["auto", "follow", "browse", "zhijue"]],
      ["数据", ["records", "library"]],
      ["系统", ["tasks", "settings"]],
    ];
    function navLink(key, taskCount) {
      const label = nav.find((n) => n[0] === key)[1];
      return h(
        "a",
        {
          href: "#/ux/" + key,
          "data-v-e836690d": "",
          class: route.value === key ? "router-link-active" : "",
          "aria-current": route.value === key ? "page" : undefined,
          "aria-label": navCollapsed.value ? label : undefined,
          title: navCollapsed.value ? label : undefined,
          onClick: (e) => {
            e.preventDefault();
            // the navigation entry opens the list, not the last task looked at
            if (key === "tasks") taskDetailId.value = null;
            navigate(key);
          },
        },
        [
          E("ElIcon", { class: "ux-nav-icon", size: 16 }, () => h(navIcons[key])),
          h("span", { class: "ux-nav-label" }, label),
          key === "tasks" && taskCount
            ? h(
                "span",
                {
                  class: "ux-nav-badge",
                  "aria-label": taskCount + " 个任务运行或排队中",
                },
                String(taskCount),
              )
            : null,
        ],
      );
    }
    // 自己逛: the user's own BOSS session in a browser; what they view, chat and mark is
    // still recorded in the library
    function browseLink() {
      return h(
        "a",
        {
          href: "#",
          "data-v-e836690d": "",
          class: "ux-nav-browse",
          "aria-label": navCollapsed.value ? "自己逛（打开BOSS直聘）" : undefined,
          title: navCollapsed.value
            ? "自己逛"
            : "打开已登录的BOSS直聘自己浏览；浏览、开聊、标记都会记录到资料库",
          onClick: (e) => {
            e.preventDefault();
            browseBossSelf();
          },
        },
        [
          E("ElIcon", { class: "ux-nav-icon", size: 16 }, () => h(Compass)),
          h("span", { class: "ux-nav-label" }, "自己逛"),
          E("ElIcon", { class: "ux-nav-label ux-nav-external", size: 12 }, () =>
            h(TopRight),
          ),
        ],
      );
    }
    function zhijueLink() {
      return h("a", {
        href: "#",
        "data-v-e836690d": "",
        "aria-label": "职决 AI",
        title: "用当前 BOSS 账号登录职决 AI",
        onClick: async (event) => {
          event.preventDefault();
          try {
            await window.electron.ipcRenderer.invoke("open-zhijue-ai");
          } catch (error) {
            toast.error(error?.message || "职决 AI 无法打开，请检查网络后重试。");
          }
        },
      }, [
        E("ElIcon", { class: "ux-nav-icon", size: 16 }, () => h(ChatDotRound)),
        h("span", { class: "ux-nav-label" }, "职决 AI"),
        E("ElIcon", { class: "ux-nav-label ux-nav-external", size: 12 }, () => h(TopRight)),
      ]);
    }
    const navIcons = {
      auto: ChatDotRound,
      follow: Bell,
      records: Document,
      library: Collection,
      tasks: List,
      settings: Setting,
    };
    // collapsed side bars are a per-device preference
    const readFlag = (key) => {
      try {
        return localStorage.getItem(key) === "1";
      } catch {
        return false;
      }
    };
    const writeFlag = (key, value) => {
      try {
        localStorage.setItem(key, value ? "1" : "0");
      } catch {
        // storage unavailable: the choice lasts for this session only
      }
    };
    const navCollapsed = ref(readFlag("ux-nav-collapsed")),
      // the section rail starts folded; only a rail the user opened stays open
      railCollapsed = ref(!readFlag("ux-rail-expanded"));
    function toggleNav() {
      navCollapsed.value = !navCollapsed.value;
      writeFlag("ux-nav-collapsed", navCollapsed.value);
    }
    function toggleRail() {
      railCollapsed.value = !railCollapsed.value;
      writeFlag("ux-rail-expanded", !railCollapsed.value);
    }
    const allowedShared = [
      "titles",
      "cities",
      "salary",
      "companies",
      "excluded",
      "categories",
      "description",
      "hr",
    ];
    const cityOptions = [
      "全国",
      "北京",
      "上海",
      "深圳",
      "广州",
      "杭州",
      "成都",
      "武汉",
      "南京",
      "苏州",
      "西安",
      "天津",
      "重庆",
      "长沙",
      "郑州",
      "东莞",
      "佛山",
    ];
    const roleOptions = [
      "软件工程师",
      "销售专员",
      "会计",
      "机械工程师",
      "电商运营",
      "行政专员",
      "护士",
      "物流专员",
      "产品经理",
      "设计师",
    ];
    const companyExamples = [
      { label: "互联网公司示例", keywords: ["腾讯", "网易", "百度"] },
      { label: "制造业公司示例", keywords: ["美的", "海尔", "比亚迪"] },
      { label: "零售与物流公司示例", keywords: ["京东", "顺丰", "永辉"] },
    ];
    const optional = [
      ["companies", "只看这些公司"],
      ["excluded", "不看这些公司"],
      ["experience", "岗位经验要求"],
      ["categories", "职位分类关键词"],
      ["description", "岗位描述包含"],
      ["hr", "只看人事发布的岗位"],
      ["activity", "招聘者最近活跃"],
    ];
    function E(name, props = {}, children) {
      return h(
        uxElements[name],
        props,
        typeof children === "function"
          ? { default: children }
          : children == null
            ? undefined
            : // an object of slot functions, e.g. { prepend, append } of ElInput
              !Array.isArray(children) &&
                typeof children === "object" &&
                !children.__v_isVNode &&
                Object.values(children).length &&
                Object.values(children).every((slot) => typeof slot === "function")
              ? children
              : { default: () => children },
      );
    }
    const button = (text, onClick, props = {}) =>
      E(
        "ElButton",
        {
          onClick: async (...args) => {
            try {
              await onClick(...args);
            } catch (error) {
              R.message({
                type: "error",
                message: "操作未完成：" + error.message,
              });
            }
          },
          ...props,
        },
        text,
      );
    const hint = (text) => h("p", { class: "ux-hint" }, text);
    const explain = (text) => h("p", { class: "ux-explanation" }, text);
    // the explanation stays behind a small "?" until the pointer or keyboard focus is on it
    const tip = (text, label = "说明") =>
      E(
        "ElTooltip",
        { content: text, placement: "top", showAfter: 150, popperClass: "ux-tip-popper" },
        () =>
          h(
            "span",
            { class: "ux-tip", tabindex: 0, role: "img", "aria-label": label + "：" + text },
            h(QuestionFilled),
          ),
      );
    // a control (checkbox, radio group…) followed by its explanation as a tip
    const withTip = (node, text, label) =>
      h("div", { class: "ux-with-tip" }, [node, tip(text, label)]);
    const metric = (value) =>
      h("strong", { class: "ux-metric" }, String(value));
    const alert = (text, type = "info") =>
      E("ElAlert", { title: text, type, closable: false, showIcon: true });
    // props.tip: the card's explanation, shown as a "?" after its title
    const card = (title, children, { tip: cardTip, ...props } = {}) =>
      h("section", { class: "ux-card", ...props }, [
        h("h2", cardTip ? [title, tip(cardTip, title)] : title),
        ...children,
      ]);
    // a collapsible section; the whole header row toggles it, its tip sits right after the title
    function disclosure(title, state, id, children, titleTip, summary) {
      const toggle = () => (state.value = !state.value);
      return h(
        "section",
        { class: ["ux-disclosure", state.value ? "is-open" : ""] },
        [
          h("div", { class: "ux-disclosure-head", onClick: toggle }, [
            // the button is what keyboard and screen readers use; its click reaches the header
            h(
              "button",
              {
                type: "button",
                id: id + "-toggle",
                class: "ux-disclosure-toggle",
                "aria-expanded": state.value,
                "aria-controls": id,
                "aria-describedby": summary ? id + "-summary" : undefined,
              },
              [
                h(
                  "svg",
                  {
                    viewBox: "0 0 24 24",
                    width: 18,
                    height: 18,
                    "aria-hidden": "true",
                  },
                  [
                    h("path", {
                      d: "m9 5 7 7-7 7",
                      fill: "none",
                      stroke: "currentColor",
                      "stroke-width": 2,
                    }),
                  ],
                ),
                h("span", title),
              ],
            ),
            titleTip
              ? h("span", { class: "ux-disclosure-tip", onClick: (e) => e.stopPropagation() }, [
                  tip(titleTip, title),
                ])
              : null,
            h(
              "span",
              { class: "ux-disclosure-state", "aria-hidden": "true" },
              state.value ? "已展开，收起" : "已收起，展开",
            ),
          ]),
          summary ? h("p", { id: id + "-summary", class: "ux-disclosure-summary" }, summary) : null,
          state.value
            ? h(
                "div",
                {
                  id,
                  role: "region",
                  "aria-labelledby": id + "-toggle",
                  class: "ux-disclosure-body",
                },
                children,
              )
            : null,
        ],
      );
    }
    let imageTrigger;
    function imageButton(src, title) {
      return h(
        "button",
        {
          type: "button",
          class: "ux-image-preview",
          "aria-label": "放大查看" + title,
          onClick: (event) => {
            imageTrigger = event.currentTarget;
            imagePreview.value = { src, title };
          },
        },
        [h("img", { src, alt: title })],
      );
    }
    function closeImagePreview() {
      imagePreview.value = null;
      R.nextTick(() => imageTrigger?.isConnected && imageTrigger.focus());
    }
    function sourceTitle() {
      return inline([
        h("span", "从哪里找岗位"),
        E(
          "ElPopover",
          { trigger: "click", width: 360, placement: "bottom-start" },
          {
            reference: () =>
              button("?", () => {}, {
                circle: true,
                size: "small",
                "aria-label": "职位来源说明",
              }),
            default: () => [
              h("strong", "BOSS页面上的三个入口"),
              ...Object.values(sourceInfo).map(([name, text]) =>
                h("p", [h("strong", name + "："), text]),
              ),
              withTip(
                imageButton(
                "assets/intro-of-job-source-B4GbQdJp.png",
                "职位来源位置示意图",
              ),
                "点图片可以放大，用滚轮或下面的按钮缩放。",
              ),
            ],
          },
        ),
      ]);
    }
    let autoDirty = Boolean(initial.pendingDraft?.autoDirty),
      followDirty = Boolean(initial.pendingDraft?.followDirty);
    const modelDirty = ref(Boolean(initial.modelDraft)),
      modelBusy = ref(false),
      modelTesting = ref(false),
      modelResults = ref([]);
    function changed(scope) {
      preview.value = null;
      if (validationAttempted.value && ["auto", "follow"].includes(route.value))
        errors.value = taskErrors(validationTask);
      if (route.value === "settings") {
        modelDirty.value = true;
        modelResults.value = [];
        return;
      }
      if (scope === "follow" || (!scope && route.value === "follow"))
        followDirty = true;
      else autoDirty = true;
      dirty.value = true;
      draftSaveState.value = "保存中…";
      clearTimeout(draftSaveTimer);
      draftSaveTimer = setTimeout(() => persist(), 250);
    }
    function update(obj, key, value) {
      if (Array.isArray(value))
        value = [
          ...new Set(
            value
              .map((v) => (typeof v === "string" ? v.trim() : v))
              .filter((v) => v !== ""),
          ),
        ];
      obj[key] = value;
      // standalone settings forms with their own save buttons; don't mark the AI form dirty
      if (
        obj === browserForm.value ||
        obj === dingtalkForm.value ||
        obj === paceForm.value
      )
        return;
      if (["low", "high"].includes(key))
        obj.salary = obj.low != null || obj.high != null;
      if (
        obj.legacyNeedsReview?.includes(key) &&
        Array.isArray(value) &&
        value.length
      )
        obj.legacyNeedsReview = obj.legacyNeedsReview.filter((k) => k !== key);
      if (obj.legacyPatterns?.[key] && Array.isArray(value))
        delete obj.legacyPatterns[key];
      if (
        obj === draft.value &&
        ["source", "sourceWords", "moreSources", "independentWords"].includes(
          key,
        )
      )
        obj.legacySources = false;
      if (obj === companyEditor.value) return;
      changed(obj === follow.value ? "follow" : undefined);
    }
    const select = (obj, key, options, props = {}) =>
      E(
        "ElSelect",
        {
          modelValue: obj[key],
          "onUpdate:modelValue": (v) => update(obj, key, v),
          filterable: true,
          ...props,
        },
        options.map((o) =>
          E("ElOption", {
            label: Array.isArray(o) ? o[1] : o,
            value: Array.isArray(o) ? o[0] : o,
          }),
        ),
      );
    const tags = (obj, key, options, props = {}) =>
      select(obj, key, options, {
        multiple: true,
        allowCreate: true,
        defaultFirstOption: true,
        clearable: true,
        onClear: () => {
          obj.legacyNeedsReview = obj.legacyNeedsReview?.filter(
            (k) => k !== key,
          );
          update(obj, key, []);
        },
        placeholder: "输入后按回车添加，可选择多个",
        ...props,
      });
    const input = (obj, key, props = {}) =>
      E("ElInput", {
        modelValue: obj[key],
        "onUpdate:modelValue": (v) => update(obj, key, v),
        ...props,
      });
    const number = (obj, key, props = {}) =>
      E("ElInputNumber", {
        modelValue: obj[key],
        "onUpdate:modelValue": (v) => update(obj, key, v),
        min: 1,
        controlsPosition: "right",
        ...props,
      });
    const check = (obj, key, text, props = {}) =>
      E(
        "ElCheckbox",
        {
          modelValue: obj[key],
          "onUpdate:modelValue": (v) => update(obj, key, v),
          ...props,
        },
        text,
      );
    function fieldErrors(key) {
      return key ? errors.value.filter((issue) => issue.field === key) : [];
    }
    function requiredNote(key) {
      if (key === "source-selection") return "必选，至少一项";
      if (/^ai-(primary|backup)-(model|url)$/.test(key)) return "必填";
      if (key === "template-name") return "创建时必填";
      if (key === "source") return "启用搜索后必填";
      if (key === "salary" && effective().salary) return "单位必选";
      if (["follow-days", "follow-interval", "follow-context"].includes(key))
        return "必填";
      if (key === "follow-categories" && follow.value.roleOnly)
        return "启用后需设置分类";
      if (key === "companies" && needsCompanyList(effective()))
        return "当前处理方式必填";
      return "";
    }
    function requiredBadge(key) {
      const note = requiredNote(key);
      return note ? h("span", { class: "ux-required" }, note) : null;
    }
    function inlineErrors(key) {
      const issues = fieldErrors(key);
      return issues.length
        ? h(
            "p",
            { id: "error-" + key, class: "ux-field-error" },
            issues.map((e) => e.text).join(" "),
          )
        : null;
    }
    function validationArea(key, children, props = {}) {
      const invalid = fieldErrors(key).length > 0;
      return h(
        "div",
        {
          ...props,
          id: "field-" + key,
          class: [
            props.class,
            "ux-validation-area",
            invalid ? "ux-field--invalid" : "",
          ],
          "data-validation-field": key,
          "data-required": Boolean(requiredNote(key)),
          "aria-invalid": invalid ? "true" : undefined,
        },
        [...children, inlineErrors(key)],
      );
    }
    function field(label, control, help = "", wide = false, id = "") {
      return h(
        "div",
        {
          class: [
            "ux-field",
            wide ? "ux-wide" : "",
            fieldErrors(id).length ? "ux-field--invalid" : "",
          ],
          id: id ? "field-" + id : undefined,
          "data-validation-field": id || undefined,
          "data-required": Boolean(requiredNote(id)),
        },
        [
          h("label", { for: id || undefined }, [
            label,
            typeof help === "string" && help ? tip(help, typeof label === "string" ? label : "说明") : null,
            requiredBadge(id),
          ]),
          control,
          inlineErrors(id),
          help && typeof help !== "string" ? hint(help) : null,
        ],
      );
    }
    const inline = (children) => h("div", { class: "ux-inline" }, children);
    const escape = escapeKeyword;
    const regex = keywordPattern;
    function decodeKeywords(pattern) {
      if (!pattern) return [];
      const out = [""];
      for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === "\\") {
          const next = pattern[++i];
          if (!next || !".*+?^${}()|[]\\".includes(next)) return null;
          out[out.length - 1] += next;
        } else if (c === "|") out.push("");
        else if (".*+?^${}()[]".includes(c)) return null;
        else out[out.length - 1] += c;
      }
      return out.every(Boolean) && regex(out) === pattern ? out : null;
    }
    function keywordDraft(d) {
      ensureCompanySource(d);
      const search = d.sourceList?.find((s) => s.type === "search");
      if (search && !search.children?.length)
        search.children = [{ type: "search-kw", enabled: true, keyword: "" }];
      if (!d.regexMode) return d;
      d.legacyRulesBackup ??= clone({
        regexTitle: d.regexTitle,
        regexType: d.regexType,
        regexDesc: d.regexDesc,
        regexExclude: d.regexExclude,
        regexLogic: d.regexLogic,
      });
      d.legacyNeedsReview = [];
      for (const [key, raw] of [
        ["titles", "regexTitle"],
        ["categories", "regexType"],
        ["description", "regexDesc"],
        ["excluded", "regexExclude"],
      ]) {
        const words = decodeKeywords(d[raw] || "");
        if (words && (key !== "description" || words.length <= 1))
          d[key] = words;
        else {
          d[key] = [];
          d.legacyNeedsReview.push(key);
        }
      }
      d.regexMode = false;
      return d;
    }
    function effective() {
      const value = clone(draft.value);
      if (value.inherit)
        for (const key of value.inheritedFields) {
          if (key === "salary")
            for (const x of ["salary", "low", "high", "unit"])
              value[x] = shared.value[x];
          else value[key] = clone(shared.value[key]);
        }
      // Preserve each inherited expression, including partial overrides of the backend group.
      const group = ["titles", "categories", "description"];
      if (
        value.inherit &&
        shared.value.regexMode &&
        [...group, "excluded"].some((k) => value.inheritedFields.includes(k))
      )
        value.regexMode = true;
      if (value.inherit && value.regexMode) {
        for (const [key, pattern] of [
          ["titles", "regexTitle"],
          ["categories", "regexType"],
          ["description", "regexDesc"],
          ["excluded", "regexExclude"],
        ]) {
          const src = value.inheritedFields.includes(key)
            ? shared.value
            : draft.value;
          value[pattern] = src.regexMode
            ? src[pattern]
            : key === "description"
              ? src.description
                  .map(escape)
                  .map((v) => `(?=[\\s\\S]*${v})`)
                  .join("")
              : regex(src[key]);
        }
        if (group.every((k) => value.inheritedFields.includes(k)))
          value.regexLogic = shared.value.regexLogic;
      }
      value.salary = value.low != null || value.high != null;
      return value;
    }
    // Retire the second preference entry without dropping previously inherited values.
    if (draft.value.inherit) {
      draft.value = effective();
      draft.value.inherit = false;
      draft.value.inheritedFields = [];
    }
    keywordDraft(draft.value);
    keywordDraft(shared.value);
    function templateSnapshot() {
      const d = effective();
      d.inherit = false;
      d.inheritedFields = [];
      for (const key of ["runBudget", "runInBackground", "runPolicy", "pause", "actions", "minutes", "jobListLoadWaitSeconds", "jobDetailViewWaitSeconds"]) delete d[key];
      return d;
    }
    function templateModified() {
      return (
        Boolean(activeTemplate.value) &&
        JSON.stringify(templateSnapshot()) !== templateBaseline.value
      );
    }
    async function writeTemplateState(
      items,
      id,
      baseline,
      nextDraft = draft.value,
      nextTemplateDrafts = templateDrafts.value,
    ) {
      try {
        await native.saveUx({
          draft: nextDraft,
          shared: shared.value,
          follow: follow.value,
          savedAt: savedAt.value,
          templates: items,
          activeTemplate: id,
          templateBaseline: baseline,
          templateDrafts: nextTemplateDrafts,
        });
        return true;
      } catch (error) {
        templateError.value = "模板未保存：" + error.message;
        R.message({
          type: "error",
          offset: 70,
          customClass: "ux-template-feedback",
          message: templateError.value,
        });
        return false;
      }
    }
    function clearTemplateActions() {
      templateMenu.value = "";
      templateRename.value = "";
      templateDelete.value = "";
      renameError.value = "";
      templateError.value = "";
    }
    function openTemplate() {
      templatePickerOpen.value = false;
      clearTemplateActions();
      templateName.value = "";
      modal.value = "template";
    }
    async function restoreTemplate(record) {
      if (!(await flushDraft())) return;
      if (templates.value.some((t) => t.id === record.item.id)) {
        R.message({ message: "此模板已恢复", type: "info" });
        return;
      }
      if (templates.value.some((t) => t.name === record.item.name)) {
        R.message({
          message: "已有同名模板，请先改名后再撤销删除",
          type: "error",
        });
        return;
      }
      const items = clone(templates.value);
      items.splice(Math.min(record.index, items.length), 0, record.item);
      const reselect =
        record.selected &&
        !activeTemplate.value &&
        JSON.stringify(templateSnapshot()) === record.draft;
      const id = reselect ? record.item.id : activeTemplate.value,
        baseline = reselect ? record.baseline : templateBaseline.value;
      const drafts = clone(templateDrafts.value);
      if (record.pendingDraft) drafts[record.item.id] = record.pendingDraft;
      if (!(await writeTemplateState(items, id, baseline, draft.value, drafts)))
        return;
      templates.value = items;
      activeTemplate.value = id;
      templateBaseline.value = baseline;
      templateDrafts.value = drafts;
      R.message({
        type: "success",
        offset: 70,
        customClass: "ux-template-feedback",
        message: "已恢复模板“" + record.item.name + "”",
      });
      return true;
    }
    function templateNameError(name, target = "") {
      if (!name || name.length > 40) return "请输入1—40个字符的模板名。";
      if (templates.value.some((t) => t.name === name && t.id !== target))
        return "已有同名模板，请换一个名称。";
      return "";
    }
    let templateSaving = false;
    async function commitTemplate(
      action = "new",
      name = templateName.value.trim(),
      target = activeTemplate.value,
    ) {
      if (templateSaving) return;
      if (!(await flushDraft())) {
        templateError.value = "当前草稿保存失败，请重试后管理模板。";
        return;
      }
      if (running.value.auto) return;
      const items = clone(templates.value),
        current = items.find((t) => t.id === target),
        drafts = clone(templateDrafts.value);
      if (["new", "rename"].includes(action)) {
        templateError.value = templateNameError(
          name,
          action === "rename" ? target : "",
        );
        if (templateError.value) return;
      }
      let id = activeTemplate.value,
        baseline = templateBaseline.value;
      if (action === "new") {
        if (id && templateModified()) drafts[id] = templateSnapshot();
        id =
          globalThis.crypto?.randomUUID?.() ||
          "template-" + Date.now() + "-" + Math.random().toString(36).slice(2);
        const snapshot = templateSnapshot();
        items.push({ id, name, snapshot });
        baseline = JSON.stringify(snapshot);
      } else if (!current) {
        templateError.value = "请先选择一个模板。";
        return;
      } else if (action === "rename") current.name = name;
      else if (action === "update") {
        current.snapshot = templateSnapshot();
        baseline = JSON.stringify(current.snapshot);
        delete drafts[current.id];
      }
      let deleted;
      if (action === "delete") {
        const index = items.findIndex((t) => t.id === current.id);
        deleted = {
          item: clone(current),
          index,
          selected: id === current.id,
          baseline,
          draft: JSON.stringify(templateSnapshot()),
          pendingDraft:
            id === current.id && templateModified()
              ? templateSnapshot()
              : drafts[current.id],
        };
        items.splice(index, 1);
        delete drafts[current.id];
        if (id === current.id) {
          id = "";
          baseline = "";
        }
      }
      templateSaving = true;
      let written;
      try {
        written = await writeTemplateState(
          items,
          id,
          baseline,
          draft.value,
          drafts,
        );
      } finally {
        templateSaving = false;
      }
      if (!written) return;
      templates.value = items;
      activeTemplate.value = id;
      templateBaseline.value = baseline;
      templateDrafts.value = drafts;
      clearTemplateActions();
      if (action === "new") modal.value = "";
      if (deleted) {
        let undoToast;
        undoToast = R.message({
          type: "success",
          duration: 8000,
          message: "已删除模板“" + deleted.item.name + "”",
          action: {
            label: "撤销",
            onClick: async () => {
              if (await restoreTemplate(deleted)) undoToast?.close();
            },
          },
        });
      } else
        R.message({
          type: "success",
          offset: 70,
          customClass: "ux-template-feedback",
          message:
            action === "rename"
              ? "模板已重命名"
              : action === "update"
                ? "当前模板已保存"
                : "模板已创建并保存；后续修改后再保存模板",
        });
      return true;
    }
    async function applyTemplate(id) {
      if (!(await flushDraft())) return;
      const t = templates.value.find((x) => x.id === id);
      if (!t || running.value.auto) return;
      const drafts = clone(templateDrafts.value);
      if (activeTemplate.value) {
        if (templateModified())
          drafts[activeTemplate.value] = templateSnapshot();
        else delete drafts[activeTemplate.value];
      }
      const saved = keywordDraft(clone(t.snapshot)),
        next = keywordDraft(clone(drafts[id] || saved));
      // templates saved before the run settings existed keep the current values
      for (const target of [saved, next])
        for (const key of Object.keys(readRunSettings({})))
          if (target[key] === undefined) target[key] = draft.value[key];
      const baseline = JSON.stringify(saved);
      if (
        !(await writeTemplateState(templates.value, id, baseline, next, drafts))
      )
        return;
      draft.value = next;
      activeTemplate.value = id;
      templateBaseline.value = baseline;
      templateDrafts.value = drafts;
      changed();
      R.message({
        type: "success",
        offset: 70,
        customClass: "ux-template-feedback",
        message: drafts[id]
          ? "已恢复“" + t.name + "”的未保存修改"
          : "已选中“" + t.name + "”，可直接修改下面的条件",
      });
    }
    function selectTemplate(id) {
      templatePickerOpen.value = false;
      clearTemplateActions();
      if (id !== activeTemplate.value) applyTemplate(id);
    }
    function saveTemplate() {
      document.activeElement?.blur();
      templateError.value = "";
      commitTemplate("update");
    }
    function templateItemMenu(t) {
      return button(
        "⋯",
        () => {
          const next = templateMenu.value === t.id ? "" : t.id;
          clearTemplateActions();
          templateMenu.value = next;
        },
        {
          link: true,
          "data-template-id": t.id,
          "aria-label": "管理模板" + t.name,
          "aria-expanded": templateMenu.value === t.id,
          disabled: running.value.auto,
        },
      );
    }
    function focusTemplateMenu(id) {
      R.nextTick(() =>
        [...document.querySelectorAll("[data-template-id]")]
          .find((el) => el.getAttribute("data-template-id") === id)
          ?.focus(),
      );
    }
    function cancelTemplateRename(t) {
      templateRename.value = "";
      renameError.value = "";
      focusTemplateMenu(t.id);
    }
    function startTemplateRename(t) {
      templateRename.value = t.id;
      templateDelete.value = "";
      renameName.value = t.name;
      renameError.value = "";
      R.nextTick(() => {
        const el = document.querySelector(".ux-template-rename input");
        el?.focus();
        el?.select();
      });
    }
    async function saveTemplateName(t) {
      renameError.value = templateNameError(renameName.value.trim(), t.id);
      if (renameError.value) return;
      if (await commitTemplate("rename", renameName.value.trim(), t.id))
        focusTemplateMenu(t.id);
      else renameError.value = templateError.value;
    }
    function templateIcon(kind) {
      return h(
        "svg",
        {
          viewBox: "0 0 24 24",
          width: 14,
          height: 14,
          fill: "none",
          stroke: "currentColor",
          "stroke-width": 1.8,
          "aria-hidden": "true",
        },
        kind === "rename"
          ? [
              h("path", {
                d: "m15 5 4 4M4 20l4-1 12-12a3 3 0 0 0-4-4L5 16l-1 4Z",
              }),
            ]
          : [
              h("path", {
                d: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
              }),
            ],
      );
    }
    function templateActions(t) {
      if (templateRename.value === t.id)
        return h(
          "form",
          {
            class: "ux-template-rename",
            onSubmit: (e) => {
              e.preventDefault();
              saveTemplateName(t);
            },
            onKeydown: (e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cancelTemplateRename(t);
              }
            },
          },
          [
            h("label", { for: "template-rename-name" }, "模板名称"),
            h("div", { class: "ux-template-rename-controls" }, [
              E("ElInput", {
                id: "template-rename-name",
                modelValue: renameName.value,
                "onUpdate:modelValue": (v) => {
                  renameName.value = v;
                  renameError.value = "";
                },
                onBlur: () =>
                  (renameError.value = templateNameError(
                    renameName.value.trim(),
                    t.id,
                  )),
                maxlength: 40,
                "aria-label": "新的模板名称",
                "aria-invalid": Boolean(renameError.value),
                "aria-describedby": renameError.value
                  ? "template-rename-error"
                  : undefined,
              }),
              button("保存", () => {}, {
                nativeType: "submit",
                size: "small",
                type: "primary",
                "aria-label": "保存模板名称",
              }),
              button("取消", () => cancelTemplateRename(t), {
                size: "small",
                "aria-label": "取消重命名",
              }),
            ]),
            renameError.value
              ? h(
                  "p",
                  {
                    id: "template-rename-error",
                    class: "ux-error",
                    role: "alert",
                  },
                  renameError.value,
                )
              : null,
          ],
        );
      if (templateDelete.value === t.id)
        return h(
          "div",
          {
            class: "ux-template-delete",
            role: "group",
            "aria-label": "删除模板" + t.name + "确认",
          },
          [
            h("p", "删除模板“" + t.name + "”？"),
            hint("只删除此模板，当前页面条件和其他模板保留。"),
            h("div", { class: "ux-template-item-actions" }, [
              button(
                "取消",
                () => {
                  templateDelete.value = "";
                  templateError.value = "";
                  focusTemplateMenu(t.id);
                },
                { size: "small", "aria-label": "取消删除模板" },
              ),
              button("确认删除", () => commitTemplate("delete", "", t.id), {
                size: "small",
                type: "danger",
                "aria-label": "确认删除模板" + t.name,
              }),
            ]),
            templateError.value
              ? h(
                  "p",
                  { class: "ux-error", role: "alert" },
                  templateError.value,
                )
              : null,
          ],
        );
      return h("div", { class: "ux-template-item-actions" }, [
        button(
          [templateIcon("rename"), h("span", "重命名")],
          () => startTemplateRename(t),
          {
            size: "small",
            "aria-label": "重命名模板" + t.name,
          },
        ),
        button(
          [templateIcon("delete"), h("span", "删除模板")],
          () => {
            templateDelete.value = t.id;
            templateError.value = "";
          },
          {
            size: "small",
            type: "danger",
            plain: true,
            "aria-label": "删除模板" + t.name,
          },
        ),
      ]);
    }
    function templateItem(t) {
      return h("div", { role: "listitem", key: t.id }, [
        h(
          "div",
          {
            class: [
              "ux-template-item",
              t.id === activeTemplate.value ? "is-selected" : "",
            ],
          },
          [
            button(t.name, () => selectTemplate(t.id), {
              link: true,
              class: "ux-template-name",
              "aria-label": "使用模板" + t.name,
              disabled: running.value.auto,
            }),
            t.id === activeTemplate.value
              ? h("span", { class: "ux-hint" }, "当前")
              : null,
            templateItemMenu(t),
          ],
        ),
        templateMenu.value === t.id ? templateActions(t) : null,
      ]);
    }
    function templatePicker() {
      return h(
        "div",
        {
          class: "el-popper is-light el-popover ux-template-picker",
          role: "dialog",
          "aria-label": "配置模板列表",
        },
        [
          h("p", { class: "ux-template-picker-title" }, [
            "选择要使用的模板",
            tip("选中一个模板后，直接在下面改条件就行；点模板右边的“⋯”可以改名或删除。", "选择要使用的模板"),
          ]),
          templates.value.length
            ? h(
                "div",
                { class: "ux-template-list", role: "list" },
                templates.value.map(templateItem),
              )
            : hint("还没有模板。先新建并命名，再修改下面的条件。"),
        ],
      );
    }
    function templateBar() {
      return h("div", { class: "ux-template-bar" }, [
        h("span", { class: "ux-template-label" }, [
          h("label", { id: "template-label" }, "配置模板"),
          E(
            "ElPopover",
            { trigger: "click", width: 320, placement: "bottom-start" },
            {
              reference: () =>
                button("?", () => {}, {
                  circle: true,
                  size: "small",
                  "aria-label": "模板包含哪些设置",
                }),
              default: () => [
                h("p", "模板保存运行方式、职位筛选与来源、处理方式。"),
                hint("选择模板不会切换消息跟进、消息内容或AI配置。"),
              ],
            },
          ),
        ]),
        h("span", { class: "ux-template-trigger" }, [
          button(
            [
              h(
                "span",
                templates.value.find((t) => t.id === activeTemplate.value)
                  ?.name ||
                  (templates.value.length ? "选择模板" : "先新建一个模板"),
              ),
              h(
                "svg",
                {
                  width: 14,
                  height: 14,
                  viewBox: "0 0 24 24",
                  "aria-hidden": "true",
                },
                [
                  h("path", {
                    d: "m6 9 6 6 6-6",
                    fill: "none",
                    stroke: "currentColor",
                    strokeWidth: 2,
                  }),
                ],
              ),
            ],
            () => {
              templatePickerOpen.value = !templatePickerOpen.value;
              if (!templatePickerOpen.value) clearTemplateActions();
            },
            {
              class: "ux-template-select",
              disabled: running.value.auto,
              "aria-label": "选择配置模板",
              "aria-haspopup": "dialog",
              "aria-expanded": templatePickerOpen.value,
            },
          ),
          templatePickerOpen.value ? templatePicker() : null,
        ]),
        h(
          "span",
          { class: "ux-template-status", role: "status" },
          activeTemplate.value
            ? templateModified()
              ? "模板待保存"
              : "模板已保存"
            : "未选择",
        ),
        button("新建模板", openTemplate, {
          size: "small",
          type: undefined,
          plain: true,
          disabled: running.value.auto,
        }),
        button("保存模板", saveTemplate, {
          size: "small",
          type: "primary",
          disabled:
            running.value.auto || !activeTemplate.value || !templateModified(),
          "aria-label": "保存当前模板",
        }),
      ]);
    }
    async function persist() {
      const stamp = new Date().toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const captured = {
        draft: clone(draft.value),
        shared: clone(shared.value),
        follow: clone(follow.value),
        savedAt: stamp,
        templates: clone(templates.value),
        activeTemplate: activeTemplate.value,
        templateBaseline: templateBaseline.value,
        templateDrafts: clone(templateDrafts.value),
      };
      const patch = {};
      let pending = false;
      if (autoDirty) {
        if (!validation(captured.draft).length)
          Object.assign(patch, configForDraft(captured.draft));
        else pending = true;
      }
      if (followDirty) {
        if (!followErrors(captured.follow).length)
          Object.assign(
            patch,
            configForFollowOnly(captured.follow, captured.draft, {
              ...native.state().config["boss.json"],
              ...patch,
            }),
          );
        else pending = true;
      }
      try {
        await native.saveUx(captured, Object.keys(patch).length ? patch : null);
      } catch (error) {
        draftSaveState.value = "保存失败";
        draftSaveError.value = "保存失败，请保留页面并重试：" + error.message;
        return false;
      }
      savedAt.value = stamp;
      dirty.value =
        JSON.stringify(captured.draft) !== JSON.stringify(draft.value) ||
        JSON.stringify(captured.follow) !== JSON.stringify(follow.value);
      draftSaveState.value = pending
        ? "草稿已保存（条件待完善）"
        : "已自动保存";
      draftSaveError.value = "";
      if (!dirty.value) {
        autoDirty = false;
        followDirty = false;
      }
      return true;
    }
    // settings every run uses, whatever the run mode; the pace is the single global one
    // (设置 → 运行节奏), reloaded in begin() before each run starts
    function runConfig(d) {
      const pace = globalPace.value || d;
      return {
        autoChatRunMode: d.runMode === "collect" ? "collect" : "chat",
        autoChatRunInBackground: true,
        collectOnlyMatchingJobs: d.collectOnlyMatchingJobs !== false,
        skipUnparseableSalaryJob: d.skipUnparseableSalaryJob !== false,
        // null keeps the runtime defaults; 0 disables that rotation trigger
        autoChatPerSourceSuccessLimit: d.perSourceSuccessLimit ?? null,
        autoChatNoMatchStreakLimit: d.noMatchStreakLimit ?? null,
        autoChatFilterCombinationLimit: filterCombinationLimit(d.filterCombinationLimit),
        autoChatRunBudget: policyRunConfig(globalPolicy.value).autoChatRunBudget,
        isSageTimeEnabled: pace.pause,
        ...(pace.pause
          ? { sageTimeOpTimes: pace.actions, sageTimePauseMinute: pace.minutes }
          : {}),
        jobListLoadWaitSeconds: waitSeconds(
          pace.jobListLoadWaitSeconds,
          DEFAULT_JOB_LIST_LOAD_WAIT_SECONDS,
        ),
        jobDetailViewWaitSeconds: waitSeconds(
          pace.jobDetailViewWaitSeconds,
          DEFAULT_JOB_DETAIL_VIEW_WAIT_SECONDS,
        ),
      };
    }
    function basicToConfig(d) {
      // collecting every job uses no conditions: the saved ones stay as they are and are
      // checked again once a mode that uses them is chosen
      if (isCollectAll(d)) return runConfig(d);
      if (d.legacyNeedsReview?.length)
        throw new Error("请重新填写或确认旧筛选条件，避免扩大筛选范围。");
      const hasSalary = d.low != null || d.high != null;
      if (hasSalary && !["month", "year", "day", "hour"].includes(d.unit))
        throw new Error("填写薪资金额后，请选择薪资单位。");
      return {
        expectCityList: normalizeCitySelection(d.cities),
        expectSalaryCalculateWay: ({ month: 1, year: 2, day: 3, hour: 4 })[d.unit] || 1,
        requiredJobConditions: clone(d.requiredConditions || {}),
        expectSalaryLow:
          hasSalary && d.low != null
            ? d.low / (d.unit === "month" ? 1000 : 1)
            : null,
        expectSalaryHigh:
          hasSalary && d.high != null
            ? d.high / (d.unit === "month" ? 1000 : 1)
            : null,
        expectCompanies: clone(d.companies),
        blockCompanyNameRegExpStr: d.regexMode
          ? d.regexExclude
          : d.legacyPatterns?.excluded || regex(d.excluded),
        expectJobNameRegExpStr: d.regexMode
          ? d.regexTitle
          : d.legacyPatterns?.titles || regex(d.titles),
        expectJobTypeRegExpStr: d.regexMode
          ? d.regexType
          : d.legacyPatterns?.categories || regex(d.categories),
        expectJobDescRegExpStr: d.regexMode
          ? d.regexDesc
          : d.legacyPatterns?.description ||
            allKeywordPattern(d.description),
        jobDetailRegExpMatchLogic: d.regexLogic || 1,
        isPosterHrFilterEnabled: d.hr,
        posterHrTitleRegExpStr:
          d.hrRule ??
          (original.fieldsForUseCommonConfig?.jobDetail ? common : original)
            .posterHrTitleRegExpStr,
        ...runConfig(d),
        expectWorkExpList: experienceSelectionCodes(d.experience),
        jobNotMatchStrategy: d.overrides.title || d.strategy,
        expectCityNotMatchStrategy: d.overrides.city || d.strategy,
        expectSalaryNotMatchStrategy: d.overrides.salary || d.strategy,
        expectWorkExpNotMatchStrategy: d.overrides.experience || d.strategy,
        blockCompanyNameRegMatchStrategy: d.overrides.company || d.strategy,
        posterHrNotMatchStrategy: d.overrides.hr || d.strategy,
        jobNotActiveStrategy: d.overrides.activity || d.strategy,
        markAsNotActiveSelectedTimeRange:
          d.activity === "不限"
            ? 0
            : Math.max(0, activeLabels.indexOf(d.activity) - 1),
        fieldsForUseCommonConfig: {
          city: false,
          salary: false,
          expectCompanies: false,
          blockCompanyNameRegExpStr: false,
          jobDetail: false,
          requiredConditions: false,
        },
        strategyScopeOptionWhenMarkJobCityNotMatch: d.scopes.city || 2,
        strategyScopeOptionWhenMarkSalaryNotMatch: d.scopes.salary || 2,
        strategyScopeOptionWhenMarkJobWorkExpNotMatch: d.scopes.experience || 2,
      };
    }
    function configForDraft(d) {
      return {
        ...basicToConfig(d),
        jobSourceList: clone(d.sourceList).map((s) => ({
          ...s,
          ...(s.type === "search"
            ? {
                children: searchOptionsForRun(d, s),
              }
            : {}),
        })),
        anyCombineRecommendJobFilter: clone(d.platformFilters),
        combineRecommendJobFilterType: d.platformMode,
        staticCombineRecommendJobFilterConditions: clone(d.platformCombos),
        isSkipEmptyConditionForCombineRecommendJobFilter: d.skipEmpty,
      };
    }
    function configForFollow(f) {
      return {
        ...original.autoReminder,
        rechatLimitDay: f.days,
        throttleIntervalMinutes: f.interval,
        recentMessageQuantityForLlm: f.context,
        onlyRemindBossWithExpectJobType: f.roleOnly,
        onlyRemindBossWithoutBlockCompanyName: f.exclude,
        rechatContentSource: f.source === "ai" ? 2 : 1,
        openContentSource: f.opening === "ai" ? 2 : 1,
        constantOpenContent: f.openingText,
        rechatLlmFallback: f.fallback === "emotion" ? 1 : 2,
      };
    }
    function configForFollowOnly(f, d, bossOverride) {
      const current = native.state().config,
        boss = bossOverride || current["boss.json"],
        common = current["common-job-condition-config.json"],
        flags = { ...(boss.fieldsForUseCommonConfig || {}) };
      const patch = { autoReminder: configForFollow(f) };
      if (f.roleOnly && !d.legacyNeedsReview?.includes("categories")) {
        const source = flags.jobDetail ? common : boss;
        for (const key of [
          "expectJobNameRegExpStr",
          "expectJobDescRegExpStr",
          "jobDetailRegExpMatchLogic",
          "isPosterHrFilterEnabled",
          "posterHrTitleRegExpStr",
        ])
          patch[key] = source[key];
        patch.expectJobTypeRegExpStr =
          d.legacyPatterns?.categories || regex(d.categories);
        flags.jobDetail = false;
      }
      if (f.exclude && !d.legacyNeedsReview?.includes("excluded")) {
        patch.blockCompanyNameRegExpStr =
          d.legacyPatterns?.excluded || regex(d.excluded);
        flags.blockCompanyNameRegExpStr = false;
      }
      patch.fieldsForUseCommonConfig = flags;
      return patch;
    }
    async function save(
      show = true,
      task = route.value === "follow" ? "follow" : "auto",
    ) {
      clearTimeout(draftSaveTimer);
      const errs = taskErrors(task);
      if (errs.length) {
        presentErrors(errs, task);
        return false;
      }
      if (task === "auto") autoDirty = true;
      else followDirty = true;
      const ok = await persist();
      if (ok && show) R.message({ type: "success", message: "当前配置已保存" });
      return ok;
    }

    function needsCompanyList(d) {
      if (d.runMode === "collect") return false;
      return ["city", "salary", "experience"].some(
        (key) =>
          (key === "city"
            ? normalizeCitySelection(d.cities).length
            : key === "salary"
              ? d.salary
              : d.experience.length) &&
          (d.overrides[key] || d.strategy) === 1 &&
          (d.scopes[key] || 2) === 2,
      );
    }
    function taskErrors(task) {
      if (task === "auto") return validation(effective());
      const issues = followIssues(follow.value),
        d = effective();
      if (
        follow.value.roleOnly &&
        ((!d.categories.length && !d.legacyPatterns?.categories) ||
          d.legacyNeedsReview?.includes("categories"))
      )
        issues.push({
          field: "follow-categories",
          text: "请设置职位分类，或关闭“只跟进这些职位分类”。",
        });
      if (follow.value.exclude && d.legacyNeedsReview?.includes("excluded"))
        issues.push({
          field: "follow-excluded",
          text: "请确认排除公司条件，或关闭公司排除。",
        });
      return issues;
    }
    function presentErrors(issues, task) {
      validationAttempted.value = true;
      validationTask = task;
      errors.value = issues;
      if (!issues.length) return;
      R.message.closeAll?.();
      R.message({
        type: "error",
        message: "还不能开始：" + issues[0].text,
        duration: 5000,
        showClose: true,
      });
      focusError(issues[0]);
    }
    // collect mode without "只收集符合求职条件的岗位" saves every job: conditions and the
    // not-matching policy don't apply
    const isCollectAll = (d) =>
      d.runMode === "collect" && d.collectOnlyMatchingJobs === false;
    function validation(d) {
      const a = [];
      if (!isCollectAll(d)) conditionIssues(d, a);
      sourceIssues(d, a);
      return a;
    }
    function conditionIssues(d, a) {
      try { normalizeRequiredJobConditions(d.requiredConditions); }
      catch (error) { a.push({ field: "requiredConditions", text: error.message }); }
      for (const field of d.legacyNeedsReview || [])
        a.push({
          field,
          text: "旧筛选条件已备份，请填写关键词或明确取消该项限制。",
        });
      if (d.regexMode) {
        for (const [key, label] of [
          ["regexTitle", "岗位名称"],
          ["regexType", "岗位类别"],
          ["regexDesc", "岗位描述"],
          ["regexExclude", "排除公司"],
        ])
          if (d[key])
            try {
              new RegExp(d[key], "i");
            } catch {
              a.push({
                field: key,
                text: `${label}正则格式错误，请检查括号或转义符。`,
              });
            }
      }
      if (needsCompanyList(d) && !d.companies.length)
        a.push({
          field: "companies",
          text: "只标记指定公司需要公司名单。请填写“只看这些公司”，或改为略过岗位。",
        });
      if (d.hr && d.hrRule)
        try {
          new RegExp(d.hrRule, "i");
        } catch {
          a.push({
            field: "hrRule",
            text: "招聘者身份规则格式错误，请检查括号或转义符。",
          });
        }
      for (const [key, pattern] of Object.entries(d.legacyPatterns || {}))
        try {
          new RegExp(pattern, "im");
        } catch {
          a.push({ field: key, text: "原有规则格式无效，请改用关键词。" });
        }
      for (const key of ["low", "high"])
        if (d[key] != null && (!Number.isFinite(d[key]) || d[key] < 0))
          a.push({ field: "salary", text: "薪资须为非负数。" });
      if (d.salary && d.low != null && d.high != null && d.low > d.high)
        a.push({
          field: "salary",
          text: "薪资上限不能低于下限，请修改上限或下限。",
        });
      if (d.salary && !["month", "year", "day", "hour"].includes(d.unit))
        a.push({ field: "salary", text: "填写薪资金额后，请选择薪资单位。" });
    }
    function sourceIssues(d, a) {
      if (d.sourceList) {
        if (!d.sourceList.some((s) => s.enabled))
          a.push({
            field: "source-selection",
            text: "请选择至少一个职位来源。",
          });
        const search = d.sourceList.find(
          (s) => s.type === "search" && s.enabled,
        );
        const searchRows = searchOptionsForRun(d, search);
        const company = d.sourceList.find(s => s.type === 'company' && s.enabled);
        if (company) {
          const rows = (company.children || []).filter(row => row.enabled);
          if (!rows.length) a.push({ field: 'company-source', text: '请添加至少一家启用的公司。' });
          for (const row of rows) {
            try { normalizeCompanyBrandId(row.brandId); }
            catch (error) { a.push({ field: 'company-source', text: error.message }); }
            if (String(row.keyword || '').trim().length > 50) a.push({ field: 'company-source', text: '公司内搜索词最多50个字符。' });
          }
        }
        if (search && !searchRows.some((c) => c.enabled && hasSearchCriteria(c)))
          a.push({
            field: "source",
            text: "请输入搜索内容或选择平台职位类目，或取消搜索结果来源。",
          });
        if (
          search &&
          searchRows.some((c) => c.enabled && c.keyword.length > 50)
        )
          a.push({ field: "source", text: "每个搜索词最多50个字符。" });
        for (const row of searchRows.filter((row) => row.enabled)) {
          try { normalizePositionCodes(row.positionCodes); }
          catch (error) { a.push({ field: "source", text: error.message }); }
        }
      } else {
        if (
          d.source === "search" &&
          d.independentWords &&
          !d.sourceWords.length
        )
          a.push({ field: "source", text: "请输入搜索内容。" });
        if (
          d.source === "search" &&
          d.regexMode &&
          !d.titles.length &&
          !d.sourceWords.length
        )
          a.push({ field: "source", text: "请输入用于BOSS搜索的普通关键词。" });
      }
    }
    function focusError(e) {
      if (e.field === "run-budget") runBudgetOpen.value = true;
      if (["requiredConditions", "hrRule", "regexType", "regexDesc", "categories", "description"].includes(e.field))
        extraConditionsOpen.value = true;
      if (["regexExclude", "excluded"].includes(e.field)) companyConditionsOpen.value = true;
      if (e.action === "model") {
        navigate("settings");
        settingTab.value = "ai";
        return;
      }
      if (e.action === "resume") {
        openLegacy("简历编辑", "/resumeEditor");
        return;
      }
      if (e.action === "prompt") {
        openPrompt(e.prompt || "rechat");
        return;
      }
      if (e.field === "companies") {
        openCompanies("companies");
        companyError.value = e.text;
        return;
      }
      if (route.value === "auto" && stepOfField(e.field)) {
        autoStep.value = stepOfField(e.field);
        activeAutoSection.value = autoStep.value;
      }
      const extra = {
        regexTitle: "titles",
        regexType: "categories",
        regexDesc: "description",
        regexExclude: "excluded",
        categories: "categories",
        description: "description",
        excluded: "excluded",
      }[e.field];
      R.nextTick(() => {
        const target =
          document.getElementById("field-" + e.field) ||
          document.getElementById(e.field) ||
          (extra &&
            (document.getElementById("field-" + extra) ||
              document.querySelector('[data-condition="' + extra + '"]'))) ||
          document.getElementById("validation-summary");
        target?.scrollIntoView({ block: "center", behavior: "auto" });
        spotlight(target);
        const control = target?.querySelector(
          e.field?.startsWith("follow-") &&
            ["follow-categories", "follow-excluded"].includes(e.field)
            ? "button:not(:disabled)"
            : 'input:not(:disabled):not([type="checkbox"]),textarea:not(:disabled),button:not(:disabled),input:not(:disabled)',
        );
        (control || target)?.focus({ preventScroll: true });
      });
    }
    // Marks the field an unfinished item points to until the user starts on it, so it is
    // obvious where to fill in after the page has scrolled there.
    let spotlit = null,
      spotlightTimer;
    function clearSpotlight() {
      clearTimeout(spotlightTimer);
      spotlit?.classList.remove("ux-spotlight");
      spotlit?.removeAttribute("data-spotlight");
      spotlit = null;
    }
    function spotlight(el, label = "在这里填写") {
      if (!el || el.id === "validation-summary") return;
      clearSpotlight();
      // restart the pulse when the same field is pointed at again
      void el.offsetWidth;
      el.classList.add("ux-spotlight");
      el.setAttribute("data-spotlight", label);
      spotlit = el;
      for (const type of ["input", "change", "click"])
        el.addEventListener(type, () => spotlit === el && clearSpotlight(), {
          once: true,
          capture: true,
        });
      spotlightTimer = setTimeout(clearSpotlight, 10 * 1000);
    }
    function syncValidationAccessibility() {
      document.querySelectorAll("[data-validation-field]").forEach((area) => {
        const key = area.dataset.validationField,
          invalid = fieldErrors(key).length > 0;
        area
          .querySelectorAll('input,textarea,[role="combobox"]')
          .forEach((control) => {
            control.setAttribute("aria-invalid", String(invalid));
            const ids = (control.getAttribute("aria-describedby") || "")
              .split(/\s+/)
              .filter((id) => id && !id.startsWith("error-"));
            if (invalid) ids.push("error-" + key);
            if (ids.length)
              control.setAttribute("aria-describedby", ids.join(" "));
            else control.removeAttribute("aria-describedby");
            if (key !== "source-selection") {
              const required =
                Boolean(requiredNote(key)) &&
                (key !== "salary" ||
                  control.getAttribute("role") === "combobox");
              control.setAttribute("aria-required", String(required));
            }
          });
      });
    }
    R.watchPostEffect(() => {
      errors.value;
      route.value;
      modal.value;
      draft.value.salary;
      follow.value.source;
      syncValidationAccessibility();
    });
    function problems(items) {
      return items.length
        ? h(
            "div",
            {
              role: "alert",
              id: "validation-summary",
              class: "ux-problems",
              tabIndex: -1,
            },
            [
              alert("还有 " + items.length + " 项需要完善", "error"),
              ...items.map((e) =>
                button(
                  e.label ? e.text + "（" + e.label + "）" : e.text,
                  () => focusError(e),
                  {
                    link: true,
                    type: "danger",
                  },
                ),
              ),
            ],
          )
        : null;
    }
    async function openLegacy(title, path) {
      const channels = {
        "/cookieAssistant": "login-with-cookie-assistant",
        "/resumeEditor": "resume-edit",
        "/browserAssistant": "config-with-browser-assistant",
        "/llmConfig": "llm-config",
      };
      const channel = channels[path];
      if (!channel) return;
      try {
        await window.electron.ipcRenderer.invoke(channel);
        if (path === "/cookieAssistant") refreshLoginStatus();
      } catch (error) {
        if (!/cancel/i.test(error.message))
          R.message({ type: "error", message: "未完成设置：" + error.message });
      } finally {
        try {
          const s = await native.refresh();
          login.value = s.cookie.length > 0;
          browser.value = Boolean(s.browser?.executablePath);
          browserForm.value.path = s.browser?.executablePath || "";
          if (!modelDirty.value)
            modelForm.value = formModels(s.config["llm.json"]);
        } catch {
          R.message({ type: "warning", message: "无法重新读取设置，请重试。" });
        }
      }
    }
    const dataComponents = {
      JobLibrary,
      BossLibrary,
      CompanyLibrary,
      StartChatRecord,
      MarkAsNotSuitRecord,
      FavoriteJobs,
    };
    function legacyFrame(path, key = "legacy") {
      const name = path.split("/").pop();
      return dataComponents[name]
        ? h(dataComponents[name], { key, class: "ux-native-data" })
        : null;
    }
    function fieldLocation(key, label) {
      const company = ["companies", "excluded"].includes(key),
        category = key === "categories";
      const src =
        "assets/" +
        (company
          ? "intro-of-job-entry-CigFWFYM.png"
          : category
            ? "job-type-source-entry-CB34JKuE.png"
            : "intro-of-job-info-PO2RohzI.png");
      const text = company
        ? "对应BOSS职位卡片中，Logo旁的公司品牌名称，不是招聘者姓名。"
        : category
          ? "在BOSS顶部“职位类型”筛选中查看分类；它与岗位详情里的职位名称不同。"
          : key === "description"
            ? "对应右侧岗位详情中的“职位描述”正文，不是职位标题。"
            : "对应右侧岗位详情上方的职位名称。";
      return E(
        "ElPopover",
        {
          trigger: "click",
          width: Math.min(520, innerWidth - 32),
          placement: "bottom-start",
          popperClass: "ux-location-popover",
        },
        {
          reference: () =>
            button("?", () => {}, {
              circle: true,
              size: "small",
              "aria-label": label + "位置图示",
            }),
          default: () => [
            h("strong", label + "看哪里"),
            h("p", text),
            withTip(
              imageButton(src, label + "位置示意图"),
              "点图片可以放大，用滚轮或下面的按钮缩放。",
            ),
          ],
        },
      );
    }
    function addExampleWords(obj, key, words) {
      const merged = [...obj[key]];
      for (const word of words)
        if (!merged.some((v) => v.toLowerCase() === word.toLowerCase()))
          merged.push(word);
      update(obj, key, merged);
    }
    function companySummary(obj, key) {
      const words = obj[key] || [];
      const legacy =
        obj.legacyPatterns?.[key] || obj.legacyNeedsReview?.includes(key);
      return h(
        "div",
        { class: "ux-company-summary", "data-company-preview": key },
        [
          h(
            "p",
            { class: "ux-company-count" },
            words.length
              ? ["已设置 ", metric(words.length), " 个公司关键词"]
              : legacy
                ? "保留原有公司规则"
                : key === "companies"
                  ? "不限公司"
                  : "未排除公司",
          ),
          words.length
            ? h(
                "p",
                { class: "ux-company-names", title: words.join("、") },
                words.slice(0, 3).join("、") + (words.length > 3 ? " 等" : ""),
              )
            : null,
        ],
      );
    }
    function clearCompanyList(obj, key) {
      obj.legacyNeedsReview = (obj.legacyNeedsReview || []).filter(
        (item) => item !== key,
      );
      if (obj.legacyPatterns) delete obj.legacyPatterns[key];
      if (key === "excluded") obj.regexExclude = "";
      update(obj, key, []);
      preview.value = null;
    }
    async function clearSavedCompanyList(obj, key) {
      clearCompanyList(obj, key);
      if (await flushDraft())
        R.message({
          type: "success",
          message:
            key === "companies"
              ? "只看公司名单已清空，不再限制公司"
              : "排除公司名单已清空",
        });
    }
    function openCompanies(key, host = draft.value) {
      companyHost = host;
      companyEditor.value = clone(host);
      companyKey.value = key;
      companyError.value = "";
      modal.value = "companies";
    }
    async function applyCompanies() {
      if (companyBusy.value) return;
      companyBusy.value = true;
      companyError.value = "";
      try {
        for (const key of ["companies", "excluded"])
          companyHost[key] = clone(companyEditor.value[key]);
        const oldNeeds = (companyHost.legacyNeedsReview || []).filter(
          (key) => key !== "excluded",
        );
        companyHost.legacyNeedsReview =
          companyEditor.value.legacyNeedsReview?.includes("excluded")
            ? [...oldNeeds, "excluded"]
            : oldNeeds;
        companyHost.legacyPatterns ??= {};
        if (companyEditor.value.legacyPatterns?.excluded)
          companyHost.legacyPatterns.excluded =
            companyEditor.value.legacyPatterns.excluded;
        else delete companyHost.legacyPatterns.excluded;
        if (route.value === "follow") followDirty = true;
        changed("auto");
        if (!(await flushDraft())) {
          companyError.value = draftSaveError.value || "保存未完成，请重试。";
          return;
        }
        modal.value = "";
        R.message({ type: "success", message: "公司名单已应用" });
      } finally {
        companyBusy.value = false;
      }
    }
    function inlineExamples(obj, key, label, words) {
      return h("div", { class: "ux-keyword-examples" }, [
        h("span", "示例："),
        ...words.map((word) =>
          button(word, () => addExampleWords(obj, key, [word]), {
            plain: true,
            size: "small",
            "aria-label": "添加" + label + "示例：" + word,
          }),
        ),
      ]);
    }
    function prefs(d, sharedMode = false) {
      const inherited = !sharedMode && d.inherit;
      const useField = (key) => inherited && d.inheritedFields.includes(key);
      const v = (key) => (useField(key) ? shared.value : d);
      function sourceHint(key) {
        return useField(key)
          ? "沿用已保存偏好；修改请先选择“仅本次覆盖”。"
          : sharedMode
            ? "保存后会更新沿用此项的自动开聊规则。"
            : "本次独立条件";
      }
      function override(key) {
        return inherited
          ? button(
              useField(key) ? "仅本次覆盖" : "恢复沿用",
              () => {
                if (useField(key)) {
                  if (key === "salary")
                    for (const k of ["salary", "unit", "low", "high"])
                      d[k] = shared.value[k];
                  else {
                    d[key] = clone(shared.value[key]);
                    if (
                      [
                        "titles",
                        "categories",
                        "description",
                        "excluded",
                      ].includes(key)
                    ) {
                      d.regexMode = shared.value.regexMode;
                      d.regexLogic = shared.value.regexLogic;
                      for (const k of [
                        "regexTitle",
                        "regexType",
                        "regexDesc",
                        "regexExclude",
                      ])
                        d[k] = shared.value[k];
                    }
                  }
                  d.inheritedFields = d.inheritedFields.filter(
                    (k) => k !== key,
                  );
                } else d.inheritedFields.push(key);
                changed();
              },
              { link: true, type: "primary" },
            )
          : null;
      }
      const requiredHost = v("requiredConditions");
      requiredHost.requiredConditions ??= normalizeRequiredJobConditions();
      const required = requiredHost.requiredConditions;
      const target = v("titles"),
        city = v("cities"),
        sal = v("salary");
      function review(obj, key) {
        return obj.legacyNeedsReview?.includes(key)
          ? h("div", { class: "ux-migration-note" }, [
              h(
                "p",
                "旧条件不能直接转换为关键词，已保留备份。可以继续沿用，或填写关键词替换。",
              ),
              button(
                "沿用原有条件",
                () => {
                  obj.legacyPatterns ??= {};
                  obj.legacyPatterns[key] =
                    obj.legacyRulesBackup[
                      {
                        titles: "regexTitle",
                        categories: "regexType",
                        description: "regexDesc",
                        excluded: "regexExclude",
                      }[key]
                    ];
                  obj.legacyNeedsReview = obj.legacyNeedsReview.filter(
                    (k) => k !== key,
                  );
                  changed();
                },
                { link: true, type: "primary" },
              ),
              key !== "titles"
                ? button(
                    "本项不限制",
                    () => {
                      obj[key] = [];
                      obj.legacyNeedsReview = obj.legacyNeedsReview.filter(
                        (k) => k !== key,
                      );
                      changed();
                    },
                    { link: true, type: "primary" },
                  )
                : null,
            ])
          : obj.legacyPatterns?.[key]
            ? hint("正在沿用原有条件；添加关键词将替换此项，其他条件不变。")
            : null;
      }
      const salaryChildren = [
        override("salary"),
        h("div", { class: "ux-salary" }, [
          select(
            sal,
            "unit",
            [
              ["month", "元 / 月"],
              ["year", "万元 / 年"],
              ["day", "元 / 天"],
              ["hour", "元 / 小时"],
            ],
            {
              disabled: useField("salary"),
              placeholder: "选择单位",
              clearable: true,
              "aria-label": "薪资计算方式",
            },
          ),
          number(sal, "low", {
            min: 0,
            controls: false,
            placeholder: "下限",
            disabled: useField("salary"),
            "aria-label": "薪资下限",
            id: "salary-low",
          }),
          h("span", "—"),
          number(sal, "high", {
            min: 0,
            controls: false,
            placeholder: "上限",
            disabled: useField("salary"),
            "aria-label": "薪资上限",
          }),
        ]),
      ];
      const content = [
        h("div", { class: "ux-form-row" }, [
          field(
            h("span", { class: "ux-filter-heading" }, [
              h("span", "想找什么岗位"),
              fieldLocation("titles", "岗位名称"),
            ]),
            h("div", [
              override("titles"),
              tags(target, "titles", roleOptions, {
                disabled: useField("titles"),
                id: "titles",
                "aria-label": "目标岗位",
                placeholder: "输入岗位关键词，如工程师、销售、会计；回车添加",
              }),
              review(target, "titles"),
            ]),
            "选填，不填则不限岗位名称。包含任一关键词即可，如“工程师”可匹配不同工程师岗位。",
            false,
            "titles",
          ),
          field(
            "工作城市",
            inline([
              tags(city, "cities", cityOptions, {
                disabled: useField("cities"),
                id: "cities",
                "aria-label": "工作城市",
              }),
              override("cities"),
            ]),
            city.cities.length
              ? (city.cities.includes("全国") ? "全国范围，不限制岗位城市。" : "接受以上任一城市。") + sourceHint("cities")
              : "未选择表示不限城市，可输入列表外的城市。",
            false,
            "cities",
          ),
          field(
            "期望薪资",
            h("div", salaryChildren),
            "留空不限；支持只填下限或上限。",
            false,
            "salary",
          ),
        ]),
        // a run setting kept in this task's own config, so it binds to the draft even when
        // salary is shared with the common conditions; not part of the common-condition editor
        sharedMode
          ? null
          : h("div", { class: "ux-wide ux-skip-unparseable-salary" }, [
              withTip(
                check(
                  draft.value,
                  "skipUnparseableSalaryJob",
                  "跳过面议或无法识别薪资的岗位",
                ),
                "日薪、时薪可以识别；它们不会换算为月薪。关闭后允许面议等岗位继续检查；设置了期望薪资时仍需能够比较。",
              ),
            ]),
      ];
      const basicFilters = [],
        keywordFilters = [],
        companyFilters = [],
        moreFilters = [];
      for (const [key, label] of optional.filter(
        ([key]) => !sharedMode || allowedShared.includes(key),
      )) {
        const obj = v(key);
        let ctl,
          help = "";
        if (key === "hr") {
          moreFilters.push(
            h("div", { class: "ux-hr-rule ux-wide", "data-condition": key }, [
              withTip(
                check(obj, key, "只看人事发布的岗位", {
                  disabled: useField(key),
                }),
                "业务负责人自己发的岗位也可能被排除掉。",
              ),
              obj.hr
                ? validationArea("hrRule", [
                    h("div", { class: "ux-hr-rule-editor" }, [
                      input(obj, "hrRule", {
                        type: "textarea",
                        autosize: { minRows: 1, maxRows: 3 },
                        placeholder: DEFAULT_POSTER_HR_TITLE_REG_EXP_STR,
                        disabled: useField(key),
                        "aria-label": "招聘者身份匹配规则",
                      }),
                      button(
                        "恢复默认",
                        () => {
                          update(obj, "hrRule", "");
                        },
                        { link: true, type: "primary", size: "small" },
                      ),
                    ]),
                    hint("招聘者头衔含任一关键词才算人事，不区分大小写；留空使用上面的默认规则。"),
                  ])
                : null,
            ]),
          );
          continue;
        } else if (["companies", "excluded"].includes(key)) {
          companyFilters.push(
            validationArea(
              key,
              [
                h("div", { class: "ux-filter-heading" }, [
                  h("label", label),
                  requiredBadge(key),
                  fieldLocation(key, label),
                  override(key),
                ]),
                h("div", { class: "ux-company-preview" }, [
                  companySummary(obj, key),
                  h("div", { class: "ux-company-actions" }, [
                    button("设置", () => openCompanies(key, obj), {
                      plain: true,
                      size: "small",
                      disabled: useField(key),
                      "aria-label":
                        key === "companies" ? "设置只看公司" : "设置排除公司",
                    }),
                    button("清空", () => clearSavedCompanyList(obj, key), {
                      plain: true,
                      size: "small",
                      disabled:
                        useField(key) ||
                        !(
                          obj[key]?.length ||
                          obj.legacyPatterns?.[key] ||
                          obj.legacyNeedsReview?.includes(key)
                        ),
                      "aria-label":
                        key === "companies"
                          ? "清空只看这些公司"
                          : "清空不看这些公司",
                    }),
                  ]),
                ]),
              ],
              { class: "ux-field", "data-condition": key },
            ),
          );
          continue;
        } else if (key === "activity") {
          const opts = ["不限", ...activeLabels.slice(1, 11).reverse()];
          if (!opts.includes(obj[key]))
            opts.push([obj[key], obj[key] + "（原有设置）"]);
          ctl = select(obj, key, opts, { "aria-label": label });
          help = "接受所选活跃状态及更新的状态。";
        } else {
          const opts =
            key === "experience"
              ? [
                  "经验不限",
                  "在校生",
                  "应届生",
                  "1年以内",
                  "1-3年",
                  "3-5年",
                  "5-10年",
                  "10年以上",
                ]
              : key === "categories"
                ? [
                    ...new Set(
                      initial.datasets.jobLibrary
                        .map((r) => r.positionName)
                        .filter(Boolean),
                    ),
                  ]
                : key === "companies" || key === "excluded"
                  ? ["腾讯", "字节跳动", "阿里巴巴", "美团", "网易"]
                  : [];
          const placeholders = {
            companies: "例如：腾讯。输入公司名后按回车添加…",
            excluded: "例如：某某外包。输入后按回车添加…",
            categories: "例如：软件开发、销售、财务…",
            description: "输入岗位要求的技能或工作内容，回车添加…",
            experience: "选择你接受的岗位要求…",
          };
          ctl = h("div", [
            tags(obj, key, opts, {
              disabled: useField(key),
              "aria-label": label,
              allowCreate: key !== "experience",
              placeholder: placeholders[key],
              ...(["companies", "excluded"].includes(key)
                ? {
                    collapseTags: true,
                    collapseTagsTooltip: true,
                    maxCollapseTags: 2,
                  }
                : {}),
            }),
            review(obj, key),
          ]);
          help =
            key === "excluded"
              ? ""
              : key === "description"
                ? "岗位描述必须包含你添加的每个词。"
                : key === "companies"
                  ? ""
                  : key === "experience"
                    ? "招聘岗位要求的经验，不是你的工作年限。"
                    : "匹配BOSS职位分类；包含任一关键词即可。";
        }
        const company = ["companies", "excluded"].includes(key),
          exampleWords =
            key === "categories"
              ? ["软件开发", "销售", "财务"]
              : key === "description"
                ? [
                    "Python",
                    "客户开发",
                    "财务报表",
                    "设备维护",
                    "内容运营",
                    "需求分析",
                  ]
                : null;
        const item = h("div", { class: "ux-field", "data-condition": key }, [
          h("div", { class: "ux-filter-heading" }, [
            h("label", label),
            help ? tip(help, label) : null,
            ["companies", "excluded", "categories", "description"].includes(key)
              ? fieldLocation(key, label)
              : null,
            override(key),
          ]),
          ctl,
          exampleWords && !useField(key)
            ? inlineExamples(obj, key, label, exampleWords)
            : null,
        ]);
        (key === "experience"
          ? basicFilters
          : ["categories", "description"].includes(key)
            ? keywordFilters
            : company
              ? companyFilters
              : moreFilters
        ).push(item);
      }
      const keywordLogic = field(
        "以上岗位条件如何匹配",
        select(
          target,
          "regexLogic",
          [
            [1, "全部已填写条件都满足"],
            [2, "满足其中一项即可"],
          ],
          { disabled: useField("titles"), "aria-label": "职位条件关系" },
        ),
        "仅控制名称、分类和描述；城市、薪资、公司仍需符合。",
      );
      const [titleField, ...otherFields] = content[0].children;
      const skipUnparseableSalary = content[1];
      const group = (title, items, note) =>
        h("div", { class: "ux-preference-group" }, [
          h("h3", note ? [title, tip(note, title)] : title),
          h("div", { class: "ux-form-row" }, items),
        ]);
      const summaryDraft = sharedMode ? d : effective();
      const facts = Object.fromEntries(templateFacts(summaryDraft));
      const extraSummary = [
        ...["职位分类", "岗位描述包含", "求职类型", "公司人数", "学历要求", "必需行业", "融资阶段", "岗位/JD屏蔽词", "招聘者活跃"]
          .filter(key => !["不限", "无", undefined].includes(facts[key]))
          .map(key => key + "：" + facts[key]),
        summaryDraft.hr ? "只看人事发布" : "",
        summaryDraft.regexLogic === 2 ? "名称、分类和描述满足其中一项即可" : "",
        (summaryDraft.regexMode && (summaryDraft.regexType || summaryDraft.regexDesc)) ||
          summaryDraft.legacyPatterns?.categories || summaryDraft.legacyPatterns?.description
          ? "正在沿用高级分类或描述规则" : "",
        !sharedMode && draft.value.skipUnparseableSalaryJob !== false ? "跳过面议或无法识别薪资的岗位" : "",
        summaryDraft.legacyNeedsReview?.length ? "有旧条件待确认" : "",
      ].filter(Boolean).join("；");
      const companySummaryText = [
        ...[["只看公司", summaryDraft.companies], ["排除公司", summaryDraft.excluded]]
          .filter(([key]) => !["不限", "无", undefined].includes(facts[key]))
          .map(([key, values]) => key + "：" + (values?.length
            ? values.slice(0, 3).join("、") + (values.length > 3 ? ` 等 ${values.length} 家` : "") : facts[key])),
        summaryDraft.regexMode && summaryDraft.regexExclude ? "排除公司沿用高级规则" : "",
      ].filter(Boolean).join("；");
      return [
        group("基本条件", [titleField, ...otherFields, ...basicFilters]),
        disclosure("更多筛选条件", extraConditionsOpen, "extra-conditions", [
          group("岗位关键词", [...keywordFilters, keywordLogic]),
          group("必须符合的条件", [
          field("求职类型", tags(required, "jobNatures", JOB_NATURE_OPTIONS, { allowCreate: false, "aria-label": "求职类型" }),
            "留空不限；选定后，类型不符合或无法确认的岗位会略过。", false, "requiredConditions"),
          field("公司人数", inline([
            number(required, "companyScaleMin", { min: 0, precision: 0, controls: false, placeholder: "至少人数", "aria-label": "公司最少人数" }),
            h("span", "—"),
            number(required, "companyScaleMax", { min: 0, precision: 0, controls: false, placeholder: "至多人数", "aria-label": "公司最多人数" }),
          ]), "留空不限；岗位给出的人数范围须完全符合。"),
          field("接受的学历要求", tags(required, "degrees", DEGREE_OPTIONS, { allowCreate: false, "aria-label": "接受的学历要求" }), "留空不限，选择你接受的岗位学历要求。"),
          field("公司行业", tags(required, "industries", [], { "aria-label": "必需公司行业", placeholder: "输入行业关键词，回车添加" }), "包含任一关键词即可。"),
          field("融资阶段", tags(required, "financingStages", ["未融资", "不需要融资", "天使轮", "A轮", "B轮", "C轮", "D轮及以上", "已上市"], { "aria-label": "必需融资阶段" }), "按岗位给出的阶段匹配。"),
          field("岗位/JD屏蔽词", tags(required, "excludedWords", [], { "aria-label": "岗位和描述屏蔽词", placeholder: "输入不接受的词，回车添加" }), "岗位名称或描述包含任一词就略过；按字面匹配，忽略大小写。不受上方“满足其中一项”影响。"),
          ], "这些条件会在打招呼或按条件收集前逐条核对；不符合或信息缺失时只略过，不在BOSS标记。"),
          group("其他偏好", [...moreFilters, skipUnparseableSalary]),
        ], "收起后已设置的条件仍然生效。", extraSummary || "学历、求职类型、行业、屏蔽词等，按需设置。"),
        disclosure("公司偏好", companyConditionsOpen, "company-conditions", companyFilters,
          "公司名按关键词匹配；“不看”优先，留空不限制。", companySummaryText || "不限公司；可设置想看或不看的公司。"),
      ];
    }
    // 开始前确认: one line on what the run will do, then only the settings this run mode uses
    function checkLead() {
      if (checks.value === "follow")
        return ["确认开始后将向已读未回复的招聘者发送跟进消息。", "warning"];
      const d = draft.value;
      if (d.runMode !== "collect")
        return [
          "确认开始后将向符合条件的招聘者打招呼，不符合的岗位按处理方式处理（可能在BOSS标记不合适）。",
          "warning",
        ];
      return [
        isCollectAll(d)
          ? "确认开始后将浏览岗位并把全部岗位保存到资料库；不会打招呼，也不会标记不合适。"
          : "确认开始后将浏览岗位，只把符合求职条件的岗位保存到资料库；不会打招呼，也不会标记不合适。",
        "info",
      ];
    }
    // one-line summary of the source rotation settings; null when there is nothing to rotate
    function rotationFact(d) {
      if (potentialSourceCount(d) < 2) return null;
      return sourceRotationLabel(d);
    }
    function budgetFact(d) {
      try {
        const b = normalizeRunBudget(d.runBudget);
        return `岗位接口 ${b.requests || "不限"} 次；详情 ${b.detailRequests || "不限"} 次；累计运行 ${b.activeMinutes || "不限"} 分钟`;
      } catch { return "运行预算配置无效，请重新设置"; }
    }
    function checkFactRows() {
      if (checks.value === "follow") {
        const f = follow.value;
        return [
          ["会话范围", (f.days === 0 ? "不限时间" : "最近" + f.days + "天") + "的已读未回复会话"],
          ["消息来源", f.source === "emotion" ? "期待回复表情" : "AI生成"],
          ["发送间隔", "每次间隔 " + f.interval + " 分钟"],
        ];
      }
      const d = effective();
      const facts = Object.fromEntries(templateFacts(d));
      const g = globalPace.value;
      const pace = g
        ? g.pause
          ? `每运行 ${g.workMinutes} 分钟休息 ${g.minutes} 分钟`
          : "不定时休息"
        : "读取中…";
      const keys = isCollectAll(d)
        ? ["运行方式", "浏览器窗口", "职位来源", "组合预算", "运行预算", ...(potentialSourceCount(d) > 1 ? ["来源切换"] : [])]
        : [
            "运行方式",
            "浏览器窗口",
            "职位来源",
            "组合预算",
            "运行预算",
            ...(potentialSourceCount(d) > 1 ? ["来源切换"] : []),
            "目标岗位",
            "工作城市",
            "期望薪资",
            ...[
              "职位分类",
              "岗位描述包含",
              "工作经验",
              "求职类型",
              "公司人数",
              "学历要求",
              "必需行业",
              "融资阶段",
              "岗位/JD屏蔽词",
              "只看公司",
              "排除公司",
              "招聘者活跃",
            ].filter((k) => !["不限", "无"].includes(facts[k])),
            ...(d.runMode === "collect" ? [] : ["默认处理方式"]),
          ];
      return [
        ...keys.filter(k => k !== "运行预算" && k !== "浏览器窗口").map((k) => [k, facts[k]]),
        ...(d.runMode === "chat"
          ? [["发送内容", "BOSS账号设置的招呼语"]]
          : []),
        ["运行偏好", RUN_PROFILES[globalPolicy.value?.profile || "safe"].label],
        ["定时休息", pace],
        ...(d.runMode === "chat" ? [["每日自动目标", `每个账号每天最多${globalPolicy.value?.dailyLimit || 100}人；跨任务累计，不等于平台余量`]] : []),
      ];
    }
    function checkFacts() {
      const rows = checkFactRows();
      const mainKeys = checks.value === "follow"
        ? ["会话范围", "消息来源", "发送间隔"]
        : ["职位来源", "目标岗位", "工作城市", "期望薪资", "默认处理方式"];
      const mainRows = rows.filter(([key]) => mainKeys.includes(key));
      const otherRows = rows.filter(([key]) => !mainKeys.includes(key) && key !== "运行方式");
      const list = values => h("dl", values.flatMap(([key, value]) => [h("dt", key), h("dd", value || "—")]));
      return h("div", { class: "ux-check-overview" }, [
        list(mainRows),
        otherRows.length ? h("details", { class: "ux-check-facts" }, [
          h("summary", [
            h("span", "其他条件与运行设置"),
            h("span", { class: "ux-hint" }, otherRows.length + " 项，展开核对"),
          ]),
          list(otherRows),
        ]) : null,
      ]);
    }
    const strategies = [
      [3, "略过该岗位，下次仍可查看"],
      [2, "7天内不再查看该岗位"],
      [1, "在BOSS标记“不合适”"],
    ];
    const strategyLabel = (n) =>
      strategies.find((x) => x[0] === n)?.[1] || "沿用默认";
    const sourceInfo = {
      search: ["搜索结果", "BOSS顶部搜索框找到的岗位。"],
      recommend: ["推荐职位", "BOSS“推荐”列表中的岗位。"],
      expect: ["按BOSS求职期望推荐", "BOSS已设置的求职期望对应的岗位。"],
      company: ["指定公司的岗位", "粘贴BOSS公司主页链接，查找这家公司发布的岗位。"],
    };
    function moveItem(list, index, delta) {
      const next = index + delta;
      if (next < 0 || next >= list.length) return;
      [list[index], list[next]] = [list[next], list[index]];
      changed();
    }
    function orderButtons(list, index, label) {
      return inline([
        button("提前", () => moveItem(list, index, -1), {
          size: "small",
          disabled: index === 0,
          "aria-label": label + "提前",
        }),
        button("后移", () => moveItem(list, index, 1), {
          size: "small",
          disabled: index === list.length - 1,
          "aria-label": label + "后移",
        }),
      ]);
    }
    function sourceControls() {
      const d = draft.value,
        search = d.sourceList.find((s) => s.type === "search"),
        company = d.sourceList.find((s) => s.type === "company"),
        rotate = isSearchRotationEnabled(d),
        enabledSources = d.sourceList.filter((source) => source.enabled),
        searchRows = searchOptionsForRun(d, search),
        activeSearchCount = new Set(
          searchRows
            .filter((row) => row.enabled && hasSearchCriteria(row))
            .map((row) => describeSearchSource(row)),
        ).size;
      const searchRow = (c, index) =>
        h("div", { class: "ux-search-row" }, [
          check(c, "enabled", "使用", {
            "aria-label": "使用搜索条件 " + (index + 1),
          }),
          input(c, "keyword", {
            "aria-label": "搜索内容 " + (index + 1),
            placeholder: "搜索内容，如会计；选择类目后可留空",
          }),
          h(ElCascader, {
            modelValue: c.positionCodes || emptyPositionCodes,
            options: positionOptions,
            props: positionCascaderProps,
            clearable: true,
            filterable: true,
            collapseTags: true,
            collapseTagsTooltip: true,
            placeholder: "平台职位类目（可选）",
            "aria-label": "平台职位类目 " + (index + 1),
            style: { width: "280px", maxWidth: "100%" },
            "onUpdate:modelValue": (value) => update(c, "positionCodes", normalizePositionCodes(value)),
          }),
          index > 0
            ? orderButtons(search.children, index, "搜索词 " + (index + 1))
            : null,
          index > 0
            ? button(
                "删除",
                () => {
                  search.children.splice(index, 1);
                  changed();
                },
                {
                  size: "small",
                  type: "danger",
                  plain: true,
                  "aria-label": "删除搜索词 " + (index + 1),
                },
              )
            : null,
        ]);
      return [
        field(
          "职位来源",
          h(
            "div",
            {
              class: "ux-source-options",
              role: "group",
              "aria-label": "职位来源（至少选一项）",
            },
            d.sourceList.map((s) =>
              h("div", [
                withTip(
                  check(s, "enabled", sourceInfo[s.type]?.[0] || s.type),
                  sourceInfo[s.type]?.[1] || "保留已有来源。",
                ),
              ]),
            ),
          ),
          "",
          false,
          "source-selection",
        ),
        search.enabled
          ? field(
              ["BOSS搜索条件", tip("搜索词和平台职位类目一起限制BOSS搜索范围；选择类目后搜索词可以留空。搜出来的岗位仍会按求职条件筛选。", "BOSS搜索条件")],
              h("div", [
                searchRow(search.children[0], 0),
                rotate
                  ? explain([
                      "已开启轮换：",
                      metric(activeSearchCount),
                      " 组搜索条件。",
                    ])
                  : null,
              ]),
              "",
              false,
              "source",
            )
          : null,
        company?.enabled ? field('公司主页', h('div', [
          ...(company.children || []).map((row, index) => h('div', { class: 'ux-search-row' }, [
            check(row, 'enabled', '使用', { 'aria-label': '使用公司 ' + (index + 1) }),
            input(row, 'brandId', { placeholder: '粘贴BOSS公司主页链接', 'aria-label': '公司主页或品牌ID ' + (index + 1) }),
            input(row, 'label', { placeholder: '备注名称（可选）', 'aria-label': '公司备注 ' + (index + 1) }),
            input(row, 'keyword', { placeholder: '公司内搜索（可选）', 'aria-label': '公司内搜索 ' + (index + 1) }),
            orderButtons(company.children, index, '公司 ' + (index + 1)),
            button('删除', () => { company.children.splice(index, 1); changed(); }, { size: 'small', plain: true, type: 'danger' }),
          ])),
          button('添加公司', () => { (company.children ||= []).push({ enabled: true, brandId: '', keyword: '', label: '' }); changed(); }, { size: 'small', plain: true }),
          hint('城市、薪资、经验和学历按公司页面筛选；行业与规模按该品牌资料核验。求职条件和只收集规则继续生效。'),
        ]), '自动核对公司身份；也支持已有的品牌 ID。备注名称只用于展示。', true, 'company-source') : null,
        disclosure(
          "BOSS页面筛选（已设置 " +
            (d.platformMode === 2
              ? d.platformCombos.length + " 个组合"
              : Object.values(d.platformFilters).filter(
                  (values) => Array.isArray(values) && values.length,
                ).length + " 项") +
            "）",
          platformFiltersOpen,
          "platform-filters",
          platformControls(),
          "这只改变BOSS页面上列出哪些岗位，不会代替你的求职条件。",
        ),
        search.enabled
          ? disclosure("自动轮换搜索", searchRotationOpen, "search-rotation", [
              withTip(
                check(d, "searchRotation", "启用自动轮换搜索", {
                  modelValue: rotate,
                }),
                "一组搜索词和职位类目的结果处理完后，换下一组。不开时只使用第一组，其余配置会保留。",
              ),
              ...(rotate
                ? search.children
                    .slice(1)
                    .map((c, index) => searchRow(c, index + 1))
                : []),
              rotate
                ? button(
                    "添加轮换搜索内容",
                    () => {
                      search.children.push({
                        type: "search-kw",
                        enabled: true,
                        keyword: "",
                        positionCodes: [],
                      });
                      changed();
                    },
                    { size: "small", plain: true },
                  )
                : null,
            ])
          : null,
        enabledSources.length > 1
          ? disclosure("来源切换顺序", platformOpen, "source-order", [
              h(SourceOrderList, { items: enabledSources, labels: Object.fromEntries(Object.entries(sourceInfo).map(([type, info]) => [type, info[0]])),
                onReorder: order => { d.sourceList = reorderEnabledSources(d.sourceList, order); changed(); },
              }),
            ], "拖动右侧六点手柄调整顺序。运行中的任务仍按启动时保存的顺序执行。")
          : null,
        potentialSourceCount(d) > 1 ? sourceRotationControls(d) : null,
      ];
    }
    function sourceRotationControls(d) {
      const collect = d.runMode === "collect";
      return h("div", { class: "ux-source-rotation" }, [disclosure("来源切换条件", sourceSwitchOpen, "source-switch-conditions", [
        h("div", { class: "ux-source-switch-row" }, [
          h("span", collect ? "每收集" : "每成功打招呼"),
          number(d, "perSourceSuccessLimit", { min: 0, max: 9999, precision: 0, placeholder: String(DEFAULT_PER_SOURCE_SUCCESS_LIMIT), "aria-label": "每个来源最多处理岗位数" }),
          h("span", "个岗位后切换来源"),
          tip(`只计算${collect ? "已收集" : "成功打招呼"}的岗位。填0不按数量切换，留空默认${DEFAULT_PER_SOURCE_SUCCESS_LIMIT}。`, "每个来源的数量"),
        ]),
        h("div", { class: "ux-source-switch-row" }, [
          h("span", "连续不符合条件"),
          number(d, "noMatchStreakLimit", { min: 0, max: 9999, precision: 0, placeholder: String(DEFAULT_NO_MATCH_STREAK_LIMIT), "aria-label": "连续不合适岗位数" }),
          h("span", "个岗位后切换来源"),
          tip(`只计算连续不符合筛选条件的岗位，遇到合适岗位重新计数。填0关闭，留空默认${DEFAULT_NO_MATCH_STREAK_LIMIT}。`, "连续不符合条件的数量"),
        ]),
      ], "数量只在当前来源内累计，切换后重新计数。任一条件达到就切到下一个来源；来源没有可用岗位也会切换。填0关闭对应条件，留空采用默认值。")]);
    }
    function budgetControls() {
      const d = draft.value;
      const b = d.runBudget;
      if (!b || typeof b !== "object" || Array.isArray(b))
        return h("section", { class: "ux-run-mode-option", role: "alert" }, [
          h("h3", "自动暂停上限需重新设置"),
          hint("运行预算配置无效，请重新设置后开始。"),
          button("重置运行预算", () => { d.runBudget = { ...DEFAULT_RUN_BUDGET }; changed(); }, { plain: true }),
        ]);
      return disclosure("自动暂停上限", runBudgetOpen, "run-budget", [
        ...[
          ["requests", "岗位接口请求上限", "次（含详情）"],
          ["detailRequests", "其中详情请求上限", "次"],
          ["activeMinutes", "累计运行时间上限", "分钟"],
        ].map(([key, label, unit]) => field(label, inline([
          h("input", { type: "number", class: "ux-budget-input", min: 0, max: MAX_RUN_BUDGET[key], step: 1,
            value: b[key] ?? "", placeholder: String(DEFAULT_RUN_BUDGET[key]), "aria-label": label,
            onInput: event => update(d, "runBudget", { ...d.runBudget,
              [key]: event.target.validity.badInput ? "invalid" : event.target.value === "" ? null : Number(event.target.value),
            }),
          }), unit,
        ]))),
        explain("失败、重试和重复请求也计入。0 表示不限制，留空使用默认值；达到任一上限即暂停，调整上限后可恢复，累计用量不会归零。"),
        explain("运行时间包含等待和定时休息，不含手动暂停、排队、安全验证及浏览器重启间隔。"),
      ], budgetFact(d), (() => {
        try {
          const limits = normalizeRunBudget(b);
          return [limits.activeMinutes ? `累计最多运行 ${limits.activeMinutes} 分钟` : "不限制运行时间",
            limits.requests || limits.detailRequests ? "读取量达到上限也会暂停" : "",
            "暂停后保留已收集的岗位和进度。"].filter(Boolean).join("；");
        } catch { return "上限设置有误，请展开修改。"; }
      })());
    }
    function platformControls() {
      const d = draft.value,
        dict = window.__ggrFilterData,
        combinationStats = countPlatformCombinations(
          d.platformFilters,
          d.skipEmpty,
        );
      const options = (key) =>
        key === "industry"
          ? dict.industries.flatMap((g) => g.subLevelModelList || [])
          : dict.conditions[key + "List"];
      const names = [
        ["city", "城市"],
        ["salary", "薪资"],
        ["experience", "经验"],
        ["degree", "学历"],
        ["industry", "行业"],
        ["scale", "公司规模"],
      ];
      const control = (obj, key, multi) =>
        key === "city"
          ? tags(obj, multi ? "cityList" : "city", cityOptions, {
              multiple: multi,
              "aria-label": "平台城市",
              allowCreate: true,
              clearable: true,
              placeholder: "不限",
            })
          : select(
              obj,
              key + (multi ? "List" : ""),
              options(key)
                .filter((o) => o.code !== 0)
                .map((o) => [o.code, o.name]),
              {
                multiple: multi,
                clearable: true,
                placeholder: "不限",
                "aria-label": "平台" + names.find((n) => n[0] === key)[1],
              },
            );
      const form = (obj, multi) =>
        h(
          "div",
          { class: "ux-platform-grid" },
          names.map(([key, label]) => field(label, control(obj, key, multi))),
        );
      return [
        field(
          "如何组合平台条件",
          select(
            d,
            "platformMode",
            [
              [1, "自动轮换筛选组合（包含不限项）"],
              [2, "逐条设置固定组合"],
            ],
            { "aria-label": "平台条件组合方式" },
          ),
          d.platformMode === 2
            ? "按保存顺序查看组合；达到处理数量或连续不符的换源条件时，也会提前换源。"
            : "会自动轮换各种筛选组合，包括“不限”。想固定筛选范围的话，改选“逐条设置固定组合”。",
        ),
        d.platformMode === 1
          ? form(d.platformFilters, true)
          : h("div", [
              ...d.platformCombos.map((row, index) =>
                h("section", { class: "ux-combo-row" }, [
                  inline([
                    h("h3", "组合 " + (index + 1)),
                    orderButtons(
                      d.platformCombos,
                      index,
                      "组合 " + (index + 1),
                    ),
                    button(
                      "删除组合",
                      () => {
                        d.platformCombos.splice(index, 1);
                        changed();
                      },
                      { plain: true, size: "small", type: "danger" },
                    ),
                  ]),
                  form(row, false),
                ]),
              ),
              button(
                "添加组合",
                () => {
                  d.platformCombos.push({
                    city: "",
                    salary: null,
                    experience: null,
                    degree: null,
                    industry: null,
                    scale: null,
                  });
                  changed();
                },
                { plain: true },
              ),
            ]),
        d.platformMode === 1
          ? check(d, "skipEmpty", "跳过“所有筛选都不限”的列表", {
              disabled: !combinationStats.hasConditions,
              modelValue: Boolean(
                d.skipEmpty && combinationStats.hasConditions,
              ),
            })
          : null,
        d.platformMode === 1
          ? explain(
              combinationStats.hasConditions
                ? "跳过完全不限的列表；部分条件不限的组合仍会查看。"
                : "未设置页面筛选，查看BOSS默认列表；仍按求职条件筛选。",
            )
          : null,
        d.platformMode === 1 && combinationStats.hasConditions
          ? explain([
              "共有 ",
              metric(combinationStats.total.toLocaleString("zh-CN")),
              " 种组合，每个来源最多查看 ",
              metric(String(filterCombinationLimit(d.filterCombinationLimit))),
              " 种，优先使用已选条件。达到预算后换源；固定组合不受此预算限制。",
            ])
          : null,
        d.platformMode === 1
          ? field(
              "每个来源的组合上限",
              number(d, "filterCombinationLimit", {
                min: 1, max: MAX_FILTER_COMBINATION_LIMIT, precision: 0,
                placeholder: String(DEFAULT_FILTER_COMBINATION_LIMIT),
                "aria-label": "每来源组合上限",
              }),
              `留空使用 ${DEFAULT_FILTER_COMBINATION_LIMIT} 种；只限制页面筛选切换次数，不改变投递条件。`,
            )
          : null,
      ];
    }
    function policyControls() {
      const d = draft.value;
      const exceptionCount = Object.values(d.overrides).filter(
        (value) => value && value !== d.strategy,
      ).length;
      const markRisk = ["city", "salary", "experience"].some(
        (key) =>
          (d.overrides[key] || d.strategy) === 1 && (d.scopes[key] || 2) === 2,
      );
      return [
        field(
          "不符合条件时，默认怎么处理",
          select(d, "strategy", strategies, {
            "aria-label": "默认不匹配处理",
            "onUpdate:modelValue": (value) => {
              for (const key of Object.keys(d.overrides))
                if (d.overrides[key] === d.strategy) d.overrides[key] = 0;
              update(d, "strategy", value);
            },
          }),
          "单独设置的例外优先。",
        ),
        markRisk && !effective().companies.length
          ? alert(
              "名单为空，不会标记任何公司。请设置公司名单，或改为略过岗位。",
              "warning",
            )
          : markRisk
            ? explain([
                "标记名单：",
                metric(effective().companies.length),
                " 家公司（来自“只看这些公司”）。",
              ])
            : null,
        markRisk
          ? button("查看公司名单", () => openCompanies("companies"), {
              link: true,
              type: "primary",
            })
          : null,
        disclosure(
          "单独处理某种情况（已设置 " + exceptionCount + " 项）",
          policyExceptionsOpen,
          "policy-exceptions",
          [
            ...[
              ["title", "岗位不符合"],
              ["company", "公司需排除"],
              ["city", "城市不符合"],
              ["salary", "薪资不符合"],
              ["experience", "经验不符合"],
              ["hr", "招聘者身份不符"],
              ["activity", "招聘者不活跃"],
            ].map(([key, label]) =>
              h("div", { class: "ux-policy-row" }, [
                h("span", label),
                select(
                  d.overrides,
                  key,
                  [[0, "使用默认处理方式"], ...strategies],
                  {
                    modelValue:
                      d.overrides[key] === d.strategy
                        ? 0
                        : d.overrides[key] || 0,
                    "aria-label": label + "处理",
                  },
                ),
                ["city", "salary", "experience"].includes(key) &&
                (d.overrides[key] || d.strategy) === 1
                  ? select(
                      d.scopes,
                      key,
                      [
                        [2, "只标记指定公司"],
                        [1, "标记所有公司"],
                      ],
                      { "aria-label": label + "标记范围" },
                    )
                  : null,
              ]),
            ),
          ],
          "“只标记指定公司”用的是求职条件里“只看这些公司”的名单。",
        ),
      ];
    }
    function rhythmControls(d = draft.value, key = "rhythm") {
      return [
        validationArea(key, [
          inline([
            check(d, "pause", "定时休息"),
            tip(
              "“操作”包括加载列表、看岗位详情和打招呼，不是打招呼成功的次数。休息也不能保证不被平台限制。",
              "定时休息",
            ),
            requiredBadge(key),
          ]),
          d.pause
            ? h("div", { class: "ux-rhythm-line" }, [
                h("span", "每操作"),
                number(d, "actions", { "aria-label": "休息前操作次数" }),
                h("span", "次，休息"),
                number(d, "minutes", { min: 0, "aria-label": "休息分钟数" }),
                h("span", "分钟"),
              ])
            : null,
        ]),
        h("div", { class: "ux-field", "data-condition": "pace" }, [
          h("label", "操作节奏"),
          h("div", { class: "ux-rhythm-line" }, [
            h("span", "加载下一批岗位后等待"),
            number(d, "jobListLoadWaitSeconds", {
              min: 0,
              max: MAX_WAIT_SECONDS,
              step: 0.5,
              precision: 1,
              "aria-label": "加载下一批岗位后等待秒数",
            }),
            h("span", "秒"),
          ]),
          h("div", { class: "ux-rhythm-line" }, [
            h("span", "查看岗位详情后等待"),
            number(d, "jobDetailViewWaitSeconds", {
              min: 0,
              max: MAX_WAIT_SECONDS,
              step: 0.5,
              precision: 1,
              "aria-label": "查看岗位详情后等待秒数",
            }),
            h("span", "秒，另加 0–1 秒随机时间"),
            tip(
              `默认分别是 ${DEFAULT_JOB_LIST_LOAD_WAIT_SECONDS} 秒和 ${DEFAULT_JOB_DETAIL_VIEW_WAIT_SECONDS} 秒。调短会快一些，但更容易被平台限制；不填就用默认值。`,
            ),
          ]),
        ]),
      ];
    }
    function evaluate(originalRow, d) {
      const collect = d.runMode === "collect";
      const row = {
        ...originalRow,
        companyName: originalRow.companyBrandName ?? originalRow.companyName,
        jobDescription: originalRow.postDescription || originalRow.description,
        jobTypeName: originalRow.positionName,
        cityName:
          originalRow.cityName ||
          cityOptions.find((c) => (originalRow.address || "").startsWith(c)),
      };
      if (collect && d.collectOnlyMatchingJobs === false) return {
        ...row, result: "匹配", reason: "只收集全部岗位，不应用求职条件",
        actionLabels: ["可收集"], action: "开始任务后仅保存岗位，不发送、不标记",
      };
      const parsedPay = row.salaryDesc ? parseSalaryDetails(row.salaryDesc) : {
        low: row.salaryLow == null ? null : row.salaryLow * 1000,
        high: row.salaryHigh == null ? null : row.salaryHigh * 1000,
        unit: "month", month: row.salaryMonth,
        status: row.salaryLow == null || row.salaryHigh == null ? "unknown" : "parsed",
      };
      const hardReasons = requiredJobConditionReasons({
        jobInfo: { degreeName: row.degreeName, jobNatureName: row.jobNatureName,
          jobName: row.jobName, postDescription: row.jobDescription },
        brandComInfo: {
          scaleName: row.companyScaleLow != null && row.companyScaleHigh != null
            ? `${row.companyScaleLow}-${row.companyScaleHigh}人`
            : row.companyScaleLow != null ? `${row.companyScaleLow}人以上` : "",
          industryName: row.companyIndustryName, stageName: row.companyStageName,
        },
      }, d.requiredConditions);
      if (hardReasons.length) return {
        ...row, result: hardReasons.some(reason => reason.includes("信息不足")) ? "信息不足" : "不匹配",
        reason: hardReasons.join("；"), actionLabels: ["跳过"],
        action: "必需条件未满足，本次跳过；不发送、不标记",
      };
      const reasons = [],
        unknown = missingJobFields({ ...row, salaryLow: parsedPay.low, salaryHigh: parsedPay.high }, {
          title: d.regexMode
            ? d.regexTitle
            : d.titles.length || d.legacyPatterns?.titles,
          category: d.regexMode
            ? d.regexType
            : d.categories.length || d.legacyPatterns?.categories,
          description: d.regexMode
            ? d.regexDesc
            : d.description.length || d.legacyPatterns?.description,
          city: normalizeCitySelection(d.cities).length,
          company:
            d.companies.length ||
            d.excluded.length ||
            d.legacyPatterns?.excluded ||
            d.regexExclude,
          experience: d.experience.length,
          hr: d.hr,
          salary: d.salary,
        }),
        reasonKeys = [];
      function reject(key, text) {
        reasonKeys.push(key);
        reasons.push(text);
      }
      function test(pattern, value, label) {
        if (!pattern) return true;
        if (value == null || value === "") {
          unknown.push(label + "信息不足");
          return false;
        }
        return new RegExp(pattern, "im").test(value);
      }
      if (d.regexMode) {
        const tests = [
          ["regexTitle", row.jobName, "岗位名称"],
          ["regexType", row.jobTypeName, "岗位类别"],
          ["regexDesc", row.jobDescription, "岗位描述"],
        ]
          .filter(([k]) => d[k])
          .map(([k, v, l]) => test(d[k], v, l));
        if (
          tests.length &&
          !(d.regexLogic === 2 ? tests.some(Boolean) : tests.every(Boolean))
        )
          reject("title", "高级岗位规则未命中");
      } else {
        const tests = [];
        if (d.legacyPatterns?.titles || d.titles.length)
          tests.push([
            d.legacyPatterns?.titles
              ? test(d.legacyPatterns.titles, row.jobName, "岗位名称")
              : d.titles.some((t) => test(escape(t), row.jobName, "岗位名称")),
            "岗位名称未包含目标词",
          ]);
        if (d.legacyPatterns?.categories || d.categories.length)
          tests.push([
            d.legacyPatterns?.categories
              ? test(d.legacyPatterns.categories, row.jobTypeName, "岗位类别")
              : d.categories.some((t) =>
                  test(escape(t), row.jobTypeName, "岗位类别"),
                ),
            "岗位类别未命中",
          ]);
        if (d.legacyPatterns?.description || d.description.length)
          tests.push([
            d.legacyPatterns?.description
              ? test(
                  d.legacyPatterns.description,
                  row.jobDescription,
                  "岗位描述",
                )
              : d.description.every((t) =>
                  test(escape(t), row.jobDescription, "岗位描述"),
                ),
            "描述未包含全部关键词",
          ]);
        if (
          tests.length && !(d.regexLogic === 2
            ? tests.some((t) => t[0])
            : tests.every((t) => t[0]))
        )
          reject(
            "title",
            tests
              .filter((t) => !t[0])
              .map((t) => t[1])
              .join("；"),
          );
      }
      if (!matchesCitySelection(d.cities, row.cityName))
        reject("city", "工作城市不匹配");
      if (
        d.companies.length &&
        !d.companies.some((t) => test(escape(t), row.companyName, "公司"))
      )
        reject("company", "公司不在目标名单");
      if (
        d.regexMode
          ? test(d.regexExclude, row.companyName, "公司") &&
            Boolean(d.regexExclude)
          : d.legacyPatterns?.excluded
            ? test(d.legacyPatterns.excluded, row.companyName, "公司")
            : d.excluded.some((t) => test(escape(t), row.companyName, "公司"))
      )
        reject("company", "命中排除公司");
      if (!d.salary && d.skipUnparseableSalaryJob !== false && parsedPay.status !== "parsed")
        unknown.push("薪资无法识别或面议");
      if (d.salary && !matchesSalaryDetails(parsedPay, {
        low: d.low == null ? null : d.low / (d.unit === "month" ? 1000 : 1),
        high: d.high == null ? null : d.high / (d.unit === "month" ? 1000 : 1),
        unit: ({ month: 1, year: 2, day: 3, hour: 4 })[d.unit],
      })) reject("salary", parsedPay.status === "parsed" ? "薪资单位不同或区间无交集" : "薪资信息不足");
      if (d.experience.length && !matchesExperience(d.experience, row.experienceName))
        reject("experience", "经验要求不匹配");
      if (d.hr) {
        const rules =
          d.hrRule?.trim() ||
          "HR|HRBP|HRG|Recruiter|Talent Acquisition|招聘|人事|人力|人资";
        if (!row.bossTitle) unknown.push("招聘者身份无法确认");
        else if (!test(rules, row.bossTitle, "招聘者身份"))
          reject("hr", "招聘者身份不符合");
      }
      if (d.activity !== "不限") {
        let info = {};
        try {
          info =
            typeof row.extInfo === "string"
              ? JSON.parse(row.extInfo)
              : row.extInfo || {};
        } catch {}
        // same as the run: a missing or unrecognised status is not treated as inactive
        const active = row.bossActiveTimeDesc || info.bossActiveTimeDesc;
        const index =
            active == null ? -1 : activeLabels.indexOf(active || "半年前活跃"),
          threshold = Math.max(0, activeLabels.indexOf(d.activity) - 1);
        if (index > 0 && index <= threshold)
          reject("activity", "招聘者活跃状态较旧");
      }
      const actionCodes = [
        ...new Set(
          reasonKeys.map((key, index) => {
            if (key === "company" && reasons[index] === "公司不在目标名单")
              return 3;
            const code = d.overrides[key] || d.strategy;
            return ["city", "salary", "experience"].includes(key)
              ? scopedMarkStrategy(
                  code,
                  d.scopes[key] || 2,
                  d.companies,
                  row.companyName,
                )
              : code;
          }),
        ),
      ];
      const actions = actionCodes.map(strategyLabel);
      return {
        ...row,
        result: unknown.length
          ? "信息不足"
          : reasons.length
            ? "不匹配"
            : "匹配",
        reason:
          [...reasons, ...new Set(unknown)].join("；") || "全部已设置条件通过",
        actionLabels: unknown.length || (collect && reasons.length)
          ? ["跳过"]
          : reasons.length
            ? actionCodes.map(
                (code) => ({ 1: "标记不合适", 2: "7天冷却", 3: "跳过" })[code],
              )
            : [collect ? "可收集" : "可打招呼"],
        action: unknown.length
          ? "信息不足，本次跳过；不发送、不标记"
          : reasons.length
            ? collect ? "求职条件未满足，本次跳过；不发送、不标记" : actions.join(" / ") + "（计划，受作用范围限制）"
            : collect ? "符合条件；开始任务后仅保存岗位，不发送、不标记" : "符合条件；开始任务后才执行开聊",
      };
    }
    async function previewMatches() {
      const d = effective(), issues = [];
      if (!isCollectAll(d)) conditionIssues(d, issues);
      if (issues.length) { presentErrors(issues, "auto"); return; }
      const request = ++previewRequest;
      previewBusy.value = true;
      preview.value = null;
      modal.value = "preview";
      try {
        const data = await native.jobs();
        if (request !== previewRequest || modal.value !== "preview") return;
        preview.value = { total: data.total, rows: data.rows.map(row => evaluate(row, d)) };
      } catch (error) {
        R.message({ type: "error", message: "读取预览失败：" + error.message });
      } finally {
        if (request === previewRequest) previewBusy.value = false;
      }
    }
    function previewControls() {
      return h("div", { class: "ux-preview-actions" }, [
        button("预览筛选结果", previewMatches, { type: "primary", plain: true, icon: View, class: "ux-preview-button", loading: previewBusy.value,
          title: "根据资料库中已保存的岗位预览当前筛选条件" }),
      ]);
    }
    const workerIds = {
      auto: "geekAutoStartWithBossMain",
      follow: "readNoReplyAutoReminderMain",
    };
    // every task that takes a turn in the daemon's BOSS task queue
    const queuedTaskLabels = {
      geekAutoStartWithBossMain: "找岗位",
      readNoReplyAutoReminderMain: "消息跟进",
      jobStatusPollMain: "检查收藏职位状态",
    };
    const exitCodeLabels = EXIT_CODE_LABELS;
    const queueDetail = (position, yielded = false) =>
      (yielded ? "已让出给排队的任务；" : "其他任务运行中；") +
      `排在队列第 ${position || 1} 位，轮到时自动${yielded ? "继续" : "开始"}`;
    const runIds = ref({ auto: null, follow: null });
    // ---- live state of every BOSS task, for the task dashboard and the page curtain ----
    // workerId -> { runRecordId, progress, base (counts from before a restart), log, steps, firstStartedAt }
    const liveTasks = ref({});
    // the task whose dashboard the 任务列表 page shows
    const taskDetailId = ref(null);
    // runs for which the user chose to keep editing under the curtain
    const curtainDismissed = ref({ auto: null, follow: null });
    const COUNTERS = ["viewed", "collected", "sent", "skipped", "marked"];
    const isCountedKind = (kind) => COUNTERS.includes(kind);
    function mergeLive(workerId, runRecordId, progress, steps) {
      if (!(workerId in queuedTaskLabels) || !progress) return;
      const cur = liveTasks.value[workerId];
      const sameRun = cur && String(cur.runRecordId) === String(runRecordId);
      // a task restarted after making way for another run starts its counters again
      const restarted =
        sameRun && cur.progress?.startedAt && cur.progress.startedAt !== progress.startedAt;
      const base = !sameRun
        ? {}
        : restarted
          ? Object.fromEntries(
              COUNTERS.map((k) => [k, (cur.base?.[k] || 0) + (cur.progress?.[k] || 0)]),
            )
          : cur.base || {};
      const log = sameRun ? cur.log.slice() : [];
      const seen = new Set(log.map((e) => e.at + "|" + e.text));
      for (const e of progress.log || []) {
        if (seen.has(e.at + "|" + e.text)) continue;
        const last = log[log.length - 1];
        // a repeated status line moves forward instead of piling up
        if (last && !isCountedKind(e.kind) && last.kind === e.kind && last.text === e.text) {
          last.at = Math.max(last.at, e.at);
          continue;
        }
        log.push({ ...e });
        seen.add(e.at + "|" + e.text);
      }
      log.sort((a, b) => a.at - b.at);
      if (log.length > 1000) log.splice(0, log.length - 1000);
      liveTasks.value = {
        ...liveTasks.value,
        [workerId]: {
          runRecordId,
          progress,
          base,
          log,
          steps: steps || cur?.steps || null,
          firstStartedAt: sameRun ? cur.firstStartedAt : progress.startedAt,
        },
      };
    }
    // A 找岗位 run that stopped without being terminated is paused: it stays in 当前任务 and can be
    // resumed (main/features/task-resume.ts). Only terminated runs go to the task history.
    const autoResume = ref(null), resumeReadError = ref(""), resumeReadIssue = ref(""), resumeLoading = ref(false);
    let resumeReadPromise = null;
    async function refreshResume() {
      // Serialize refreshes. A late response must not replace newer task information.
      if (resumeReadPromise) {
        await resumeReadPromise;
        return refreshResume();
      }
      resumeLoading.value = true;
      const operation = (async () => {
        let stage = "service";
        try {
          await taskStore.getRunningTasks();
          stage = "checkpoint";
          const next = await window.electron.ipcRenderer.invoke("get-auto-chat-resume");
          autoResume.value = next;
          resumeReadError.value = "";
          resumeReadIssue.value = "";
          const r = pausedAutoRun();
          if (r && String(liveTasks.value[workerIds.auto]?.runRecordId) !== String(r.runRecordId))
            mergeLive(workerIds.auto, r.runRecordId, r.progress);
          return true;
        } catch {
          resumeReadIssue.value = stage;
          resumeReadError.value = stage === "service" ? "暂时无法连接任务服务，已保留上次已知状态。"
            : "暂时无法读取最新任务进度，已保留上次已知状态。";
          return false;
        }
      })();
      resumeReadPromise = operation;
      try { return await operation; }
      finally {
        if (resumeReadPromise === operation) { resumeReadPromise = null; resumeLoading.value = false; }
      }
    }
    R.watch(
      [() => route.value, () => taskStore.ready, () => taskStore.taskHistory.length,
        () => taskStore.taskHistory.find(t => t.workerId === workerIds.auto)?.id,
        () => running.value.auto, () => queued.value.auto],
      refreshResume,
      { immediate: true },
    );
    /** the paused 找岗位 run, if any: saved, not running or queued, and the latest one */
    function pausedAutoRun() {
      const r = autoResume.value;
      if (!r || running.value.auto || queued.value.auto) return null;
      const last = taskStore.taskHistory.find((t) => t.workerId === workerIds.auto);
      return !last || String(last.runRecordId) === String(r.runRecordId) ? r : null;
    }
    // why it is paused: the way its last part ended
    function autoRecovery(r = pausedAutoRun()) {
      return checkpointRecovery(r, { history: taskStore.taskHistory });
    }
    function recoveryGuide(task = "auto", checkpoint = task === "auto" ? pausedAutoRun() : null) {
      const last = taskStore.taskHistory.find(t => t.workerId === workerIds[task] &&
        (!checkpoint || Number(t.runRecordId) === Number(checkpoint.runRecordId)));
      const progress = checkpoint?.progress || taskProgress.value[task] || {};
      return taskRecoveryGuidance({ task, checkpoint, history: taskStore.taskHistory,
        code: progress.exitCode ?? last?.code ?? null, progress,
        active: Boolean(running.value[task] || queued.value[task]),
        currentMode: draft.value.runMode, runBudget: policyRunConfig(globalPolicy.value).autoChatRunBudget,
        readError: task === "auto" && resumeReadError.value ? resumeReadIssue.value : false });
    }
    function runningMode(task) {
      if (task !== "auto") return null;
      const entry = [...taskStore.runningTasks, ...taskStore.taskQueue].find(t => t.workerId === workerIds.auto);
      const mode = entry?.args?.find(arg => String(arg).startsWith("--run-mode="))?.split("=")[1];
      if (["chat", "collect"].includes(mode)) return mode;
      const id = entry?.args?.find(arg => String(arg).startsWith("--run-record-id="))?.split("=")[1]
        || taskProgress.value.auto?.runRecordId;
      if (id && Number(autoResume.value?.runRecordId) === Number(id)) return autoResume.value.runMode;
      return taskStore.taskHistory.find(t => t.workerId === workerIds.auto && (!id || Number(t.runRecordId) === Number(id)))?.runMode
        || draft.value.runMode;
    }
    async function resumeTask(dailyConfirmed = false) {
      if (preparing.value || starting.value || stopping.value) return;
      const selectedRunId = pausedAutoRun()?.runRecordId;
      preparing.value = true;
      try {
        if (!(await refreshResume())) return;
        const r = pausedAutoRun();
        if (!r || (selectedRunId && Number(r.runRecordId) !== Number(selectedRunId))) {
          R.message({ type: "info", message: "任务信息已更新，请查看当前任务状态。" });
          return;
        }
        assertCheckpointCanResume(r, { runRecordId: r.runRecordId, runMode: draft.value.runMode, history: taskStore.taskHistory });
        const guide = recoveryGuide("auto", r);
        if (!guide?.canContinue && !(dailyConfirmed === true && guide?.primaryAction === "daily-quota")) {
          R.message({ type: "warning", message: guide?.nextStep || "请先检查任务状态。" });
          return;
        }
        if (!(await ensureBossLogin("auto"))) return;
        if (r.runMode !== "collect" && !(await confirmBox(
          "继续后会按当前条件向符合要求的招聘者打招呼，累计统计和用量保留。", "继续找岗位", "继续运行"))) return;
        if (!(await save(false, "auto"))) return;
        await startTask("auto", true, r.runRecordId);
        await refreshResume();
      } catch (error) {
        R.message({ type: "warning", message: error.message });
      } finally {
        preparing.value = false;
      }
    }
    // pause keeps the run for 恢复; terminate ends it and moves it to the history
    async function pauseTask() {
      requestedStop.auto = "pause";
      await stop("auto", "pause");
      await refreshResume();
    }
    async function terminateTask(task) {
      if (stopping.value) return;
      if (task !== "auto") {
        if (await confirmBox("结束后将停止本次消息跟进，已发送的消息和记录会保留。", "结束消息跟进任务", "结束任务", { danger: true }))
          return stop(task);
        return;
      }
      if (
        !(await confirmBox(
          "结束后这次运行会移到历史记录，不能再恢复；已产生的数据会保留。之后可以按当前配置重新开始。",
          "结束找岗位任务",
          "结束任务",
          { danger: true },
        ))
      )
        return;
      requestedStop.auto = "terminate";
      stopping.value = true;
      try {
        await window.electron.ipcRenderer.invoke("terminate-auto-chat");
        await taskStore.getRunningTasks();
        await taskStore.getTaskHistory?.();
        running.value.auto = taskStore.runningTasks.some((t) => t.workerId === workerIds.auto);
        queued.value.auto = taskStore.taskQueue.some((t) => t.workerId === workerIds.auto);
        await refreshResume();
        R.message({ type: "success", message: "找岗位任务已终止，已移到历史记录。" });
      } catch (error) {
        R.message({ type: "error", message: "终止失败：" + error.message });
      } finally {
        stopping.value = false;
      }
    }
    // a new run with the current settings, after the usual checks and 开始前确认
    function restartTask(task) {
      navigate(task);
      R.nextTick(() => begin(task));
    }
    function endTaskButton(task, options = {}) {
      return button("结束任务", () => terminateTask(task), {
        ...options, type: "danger", plain: true, text: false, link: false,
        class: ["ux-task-end-button", options.class], disabled: stopping.value || options.disabled,
      });
    }
    /** buttons for a task by its state: running, paused or ended */
    function taskControls(task, { size, running: isRunning, paused, curtain = false } = {}) {
      const small = size ? { size, link: true } : {};
      if (curtain && isRunning)
        return [
          ...(task === "auto" ? [button("暂停", pauseTask, {
            class: "ux-task-curtain-pause", loading: stopping.value, disabled: stopping.value,
          })] : []),
          endTaskButton(task, { class: "ux-task-curtain-end" }),
        ];
      if (isRunning)
        return task === "auto"
          ? [
              button("暂停", pauseTask, { ...small, plain: !size, loading: stopping.value }),
              endTaskButton(task, small),
            ]
          : [endTaskButton(task, { ...small, loading: stopping.value })];
      if (paused) {
        const guide = recoveryGuide();
        const busy = preparing.value || starting.value || stopping.value || resumeLoading.value;
        return [
          guide?.primaryAction ? button(guide.primaryLabel, () => recoveryAction(guide.primaryAction, task), {
            ...small, type: "primary", disabled: busy, loading: preparing.value || starting.value,
          }) : null,
          guide?.canContinue && guide.primaryAction !== "continue"
            ? button(guide.continueLabel || "处理后继续运行", resumeTask, { ...small, plain: !size, disabled: busy }) : null,
          resumeReadError.value ? null : endTaskButton(task, { ...small, disabled: busy }),
        ];
      }
      return [
        button("重新启动", () => restartTask(task), {
          ...small,
          type: size ? "primary" : undefined,
          title: "按当前配置开始一次新的运行",
        }),
      ];
    }
    async function openBossForRecovery() {
      await window.electron.ipcRenderer.invoke("open-site-with-boss-cookie", { url: "https://www.zhipin.com/web/geek/chat" });
      R.message({ type: "info", message: "请在BOSS会话中核对上次发送结果。这次任务保持停止，已保存的数据会保留。" });
    }
    async function recoveryAction(action, task = "auto") {
      if (action === "acknowledge-daily") return acknowledgeDaily();
      if (action === "daily-quota") return addTodayQuota(true);
      if (action === "results") {
        await navigate("tasks");
        if (selectedTask.value) detailTab.value = "data";
        return;
      }
      if (action === "limits") { settingTab.value = "pace"; await navigate("settings"); await loadGlobalPace(); return; }
      if (action === "continue") return task === "auto" ? resumeTask() : restartTask(task);
      if (action === "restart") return restartTask(task);
      if (action === "reload") return refreshResume();
      if (action === "boss-chat") return openBossForRecovery();
      if (action === "boss-site") return window.electron.ipcRenderer.invoke("open-site-with-boss-cookie", { url: "https://www.zhipin.com/" });
      if (action === "feedback") return window.electron.ipcRenderer.send("send-feed-back-to-github-issue");
      if (action === "restore-mode") {
        const r = pausedAutoRun();
        if (r) await switchRunMode(draft.value, r.runMode);
        return;
      }
      closeTaskDetail();
      if (action === "login") {
        if (await goToLoginSetup()) {
          await navigate(task === "follow" ? "follow" : "auto");
          await refreshResume();
          R.message({ type: "success", message: "登录已更新，请核对任务后继续。" });
        }
        return;
      }
      const settings = { browser: "browser", data: "data", ai: "ai" };
      if (settings[action]) {
        settingTab.value = settings[action];
        await navigate("settings");
        return;
      }
      await navigate("auto");
      goStep(action === "display" ? "job-run-mode" : "job-preferences");
      if (action === "filters") platformFiltersOpen.value = true;
      if (action === "limits") runBudgetOpen.value = true;
      if (action === "display") browserOptionsOpen.value = true;
      const target = { filters: "platform-filters", limits: "run-budget", display: "browser-options",
        sources: "field-source-selection", preferences: "job-preferences" }[action];
      R.nextTick(() => {
        const element = document.getElementById(target);
        element?.scrollIntoView({ block: "center", behavior: "auto" });
        (element?.querySelector("input,button") || element)?.focus({ preventScroll: true });
      });
    }
    function recoveryCard(task = "auto", detail = false, guide = recoveryGuide(task)) {
      if (!guide) return null;
      const checkpoint = task === "auto" ? pausedAutoRun() : null;
      const p = checkpoint?.progress || taskProgress.value[task] || {};
      const collect = task === "auto" && (checkpoint?.runMode || runningMode(task)) === "collect";
      const knownCounts = Number.isFinite(p.viewed);
      const busy = preparing.value || starting.value || stopping.value || resumeLoading.value;
      const actions = task === "auto" && checkpoint ? taskControls(task, { paused: true }) : [
        guide.primaryAction ? button(guide.primaryLabel, () => recoveryAction(guide.primaryAction, task), {
          type: "primary", loading: resumeLoading.value, disabled: busy,
        }) : null,
        guide.canRestart ? button("处理后重新开始", () => restartTask(task), { plain: true, disabled: busy }) : null,
      ];
      if (guide.secondaryAction) actions.push(button(guide.secondaryLabel, () => recoveryAction(guide.secondaryAction, task), { plain: true, disabled: busy }));
      return h("section", { class: ["ux-recovery-card", task === "auto" && !detail ? "ux-paused-banner" : ""],
        role: "status", "aria-label": "任务下一步" }, [
        h("h2", guide.title),
        h("p", { class: "ux-recovery-message" }, guide.message),
        h("p", { class: "ux-recovery-next" }, [h("strong", "下一步："), guide.nextStep]),
        knownCounts ? h("p", { class: "ux-recovery-counts" },
          `${resumeReadError.value ? "上次保存：" : ""}${task === "follow" ? "已检查会话" : "已查看"} ${p.viewed} · ${collect ? "已收集 " + (p.collected || 0) : (task === "follow" ? "已确认跟进 " : "已确认打招呼 ") + (p.sent || 0)} · 已跳过 ${p.skipped || 0}`) : null,
        checkpoint?.runMode === "collect" ? h("p", { class: "ux-hint" }, resumeReadError.value
          ? "上次已知任务为只收集；请先重新读取并核对任务状态。"
          : "这次任务为只收集；继续时仍不发送消息、不标记不合适。") : null,
        guide.kind === "send-unconfirmed" ? h("p", { class: "ux-hint" }, "待核对的发送未计入已确认数量。") : null,
        inline([...actions,
          guide.kind === "send-unconfirmed" && task === "auto" ? button("去BOSS查看", openBossForRecovery, { plain: true }) : null,
          !detail ? button("查看任务详情", () => openTaskDetail(workerIds[task]), { plain: true }) : null]),
        p.detail || p.listSummary || resumeReadError.value ? h("details", { class: "ux-recovery-details" }, [
          h("summary", "查看问题详情"),
          resumeReadError.value ? hint(resumeReadError.value) : null,
          p.detail ? hint(p.detail) : null,
          p.listSummary ? hint(p.listSummary) : null,
        ]) : null,
      ]);
    }
    // counts over the whole run, across restarts
    const liveCount = (live, key) => (live?.base?.[key] || 0) + (live?.progress?.[key] || 0);
    // ---- task details drawer: 运行概览 / 本次数据 / 任务配置, over whatever page is open ----
    const selectedTask = ref(null);
    const detailTab = ref("overview");
    // 任务配置 tab: the snapshot saved when the run started, plus its diff against the current draft
    const runSnapshot = ref(null);
    const runSnapshotLoadedFor = ref(null);
    const runSnapshotLoading = ref(false);
    let runSnapshotRequest = 0;
    const snapshotDiffOpen = ref(false);
    async function loadRunSnapshot(t) {
      const request = ++runSnapshotRequest;
      const id = Number(t?.runRecordId);
      runSnapshot.value = null;
      runSnapshotLoadedFor.value = id || null;
      runSnapshotLoading.value = Boolean(id);
      if (!id) {
        return;
      }
      try {
        const snapshot = await window.electron.ipcRenderer.invoke(
          "get-run-config-snapshot",
          { runRecordId: id },
        );
        if (request === runSnapshotRequest) runSnapshot.value = snapshot;
      } catch {
        if (request === runSnapshotRequest) runSnapshot.value = null;
      } finally {
        if (request === runSnapshotRequest) runSnapshotLoading.value = false;
      }
    }
    R.watch(detailTab, (v) => {
      if (v === "config" && selectedTask.value) {
        snapshotDiffOpen.value = false;
        loadRunSnapshot(selectedTask.value);
      }
    });
    /** a running, queued or paused task */
    function openTaskDetail(workerId, tab = "overview") {
      const entry = [...taskStore.runningTasks, ...taskStore.taskQueue].find(
        (t) => t.workerId === workerId,
      );
      const args = entry?.args || [];
      const lastRun = taskStore.taskHistory.find(t => t.workerId === workerId);
      const arg = (name) =>
        args.find((a) => String(a).startsWith("--" + name + "="))?.split("=")[1];
      // a paused 找岗位 run has no process: its saved state tells which run it is
      const paused = !entry && workerId === workerIds.auto ? pausedAutoRun() : null;
      selectedTask.value = paused
        ? {
            workerId,
            runRecordId: paused.runRecordId,
            runMode: paused.runMode,
            startedAt: paused.progress?.startedAt,
            endedAt: paused.savedAt,
            current: true,
          }
        : {
            workerId,
            runRecordId: arg("run-record-id") || liveTasks.value[workerId]?.runRecordId || lastRun?.runRecordId,
            runMode: arg("run-mode") || lastRun?.runMode,
            startedAt:
              liveTasks.value[workerId]?.firstStartedAt ||
              lastRun?.startedAt ||
              entry?.queuedAt ||
              Date.now() - (entry?.uptime || 0),
            current: true,
          };
      taskDetailId.value = workerId;
      detailTab.value = tab;
      // opened straight at the config tab: the watch only fires on tab changes
      if (tab === "config") {
        snapshotDiffOpen.value = false;
        loadRunSnapshot(selectedTask.value);
      }
    }
    /** a row of the 任务列表 table */
    function openRunDetail(row) {
      if (row.phase === "current") return openTaskDetail(row.workerId);
      selectedTask.value = {
        workerId: row.workerId,
        runRecordId: row.runRecordId,
        runMode: row.runMode,
        startedAt: row.startedMs,
        endedAt: row.endedMs,
        status: row.status,
        note: row.note,
        current: false,
      };
      taskDetailId.value = row.workerId;
      detailTab.value = "overview";
    }
    function closeTaskDetail() {
      taskDetailId.value = null;
      selectedTask.value = null;
    }
    async function begin(task, booking = false) {
      if (
        preparing.value ||
        starting.value ||
        (!booking && running.value[task]) ||
        (!booking && queued.value[task])
      )
        return;
      preparing.value = true;
      startupChoice.value = booking ? "scheduled" : "now";
      scheduleError.value = "";
      scheduledTime.value = "";
      shortResume.value = false;
      try {
        if (task === "auto" && !(await refreshResume())) {
          R.message({ type: "warning", message: "任务进度暂时无法读取，请先重新读取或检查数据目录。原有进度会保留。" });
          return;
        }
        if ((task === "follow" || !pausedAutoRun()) && recoveryGuide(task)?.kind === "send-unconfirmed" &&
          !(await confirmBox("请先在BOSS会话核对上次跟进是否发送成功，避免重复发送。确认后将按当前设置开始新任务。",
            "先核对上次发送结果", "已核对，开始新任务"))) return;
        if (
          task === "auto" &&
          !booking &&
          pausedAutoRun() &&
          !(await confirmBox(
            autoRecovery().reason === "send-unconfirmed"
              ? "请先在BOSS会话中核对上次发送结果，避免重复发送。确认新建会结束原任务，保留已有数据；新任务按当前方式和条件运行。"
              : !autoRecovery().canResume
                ? "这次任务暂时不能直接继续。请先检查提示中的问题；新建会结束原任务，已有数据保留，并按当前方式和条件开始。"
                : "有一个已暂停的找岗位任务。开始新的运行会结束它，已有数据会保留。如果只是想接着运行，请点“继续运行”。",
            "开始新的运行",
            "终止并开始",
            { danger: true },
          ))
        )
          return;
        validationTask = task;
        const issues = taskErrors(task);
        errors.value = issues;
        if (issues.length) {
          presentErrors(issues, task);
          return;
        }
        if (!(await ensureBossLogin(task))) return;
        // the run pace is a single global setting; load it so this run uses the latest value
        if (task === "auto" && !(await loadGlobalPace())) return;
        if (!(await save(false, task))) return;
        if (
          task === "follow" &&
          (follow.value.source === "ai" || follow.value.opening === "ai")
        ) {
          await native.refresh();
          const modelError = validModelList(
            modelPair(native.state().config["llm.json"]),
          );
          if (modelError) {
            presentErrors(
              [
                {
                  text: "请先保存有效的AI模型配置：" + modelError,
                  action: "model",
                  label: "去设置模型",
                },
              ],
              task,
            );
            return;
          }
          if (
            !(await window.electron.ipcRenderer.invoke(
              "check-is-resume-content-valid",
            ))
          ) {
            presentErrors(
              [
                {
                  text: "请先完善并保存简历，至少包含一条有效工作经历和项目经历。",
                  action: "resume",
                  label: "去填写简历",
                },
              ],
              task,
            );
            return;
          }
          for (const type of [
            follow.value.source === "ai" ? "rechat" : null,
            follow.value.opening === "ai" ? "open" : null,
          ].filter(Boolean))
            await window.electron.ipcRenderer.invoke(
              "check-if-auto-remind-prompt-valid",
              { type },
            );
          shortResume.value = !(await window.electron.ipcRenderer.invoke(
            "resume-content-enough-detect",
          ));
        }
        const state = await native.refresh();
        login.value = state.cookie.length > 0;
        browser.value = Boolean(state.browser?.executablePath);
        const cookieValid = Boolean(
          await window.electron.ipcRenderer.invoke(
            "check-boss-zhipin-cookie-file",
          ),
        );
        checks.value = task;
        const fixIn = (tab) => () => {
          modal.value = "";
          navigate("settings");
          settingTab.value = tab;
        };
        runtimeSteps.value = [
          {
            label: !cookieValid
              ? "BOSS直聘尚未登录或登录已失效"
              : bossLogin.value.status === "valid"
                ? "BOSS直聘登录有效"
                : "登录凭证已保存（运行时会再次确认）",
            ok: cookieValid,
            fix: "修复登录",
            onFix: fixIn("account"),
          },
          {
            label: browser.value ? "浏览器已配置" : "尚未配置浏览器",
            ok: browser.value,
            fix: "修复浏览器",
            onFix: fixIn("browser"),
          },
        ];
        modal.value = "check";
      } catch (error) {
        presentErrors([{ text: "开始前检查未通过：" + error.message }], task);
        modal.value = "";
      } finally {
        preparing.value = false;
      }
    }
    async function confirmRun() {
      if (checks.value === "auto" && startupChoice.value === "scheduled") {
        scheduleError.value = "";
        const at = new Date(scheduledTime.value).getTime();
        if (!Number.isSafeInteger(at) || at < Date.now() + 60000) { scheduleError.value = "请选择至少1分钟后的启动时间。"; return; }
        starting.value = true;
        try {
          scheduledRuns.value = await ipc("scheduled-runs-create", { at });
          modal.value = "";
          await navigate("tasks");
          R.message({ type: "success", message: "已设置定时启动。请保持电脑和软件运行；错过时间不会自动补跑。" });
        } catch (error) { scheduleError.value = error.message; }
        finally { starting.value = false; }
        return;
      }
      await startTask(checks.value);
    }
    // resume: go on with the last 找岗位 run (its position, skipped jobs and counters)
    async function startTask(task, resume = false, resumeRunRecordId = null) {
      if (starting.value) return;
      starting.value = true;
      try {
        await taskStore.getRunningTasks();
        const id = workerIds[task];
        const expectedRunId = resumeRunRecordId ?? autoResume.value?.runRecordId;
        const savedResume = resume && Number(autoResume.value?.runRecordId) === Number(expectedRunId)
          ? clone(autoResume.value.progress) : null;
        if (
          taskStore.runningTasks.some((t) => t.workerId === id) ||
          taskStore.taskQueue.some((t) => t.workerId === id)
        )
          throw Error("该任务已在运行或排队中。");
        const result = await window.electron.ipcRenderer.invoke(
          task === "auto"
            ? "run-geek-auto-start-chat-with-boss"
            : "run-read-no-reply-auto-reminder",
          resume ? { resume: true, runRecordId: Number(expectedRunId) } : undefined,
        );
        if (resume && Number(result.runRecordId) !== Number(expectedRunId))
          throw new Error("任务信息已更新，请重新加载后再继续。");
        requestedStop[task] = false;
        curtainDismissed.value = { ...curtainDismissed.value, [task]: null };
        // the run's config snapshot (任务详情 → 任务配置); resuming keeps the run's original one
        if (result.runRecordId && !resume) {
          window.electron.ipcRenderer
            .invoke("save-run-config-snapshot", {
              runRecordId: result.runRecordId,
              config: {
                version: 1,
                task,
                savedAt: new Date().toISOString(),
                draft: { ...templateSnapshot(), runInBackground: true, runPolicy: clone(globalPolicy.value), runBudget: policyRunConfig(globalPolicy.value).autoChatRunBudget },
                follow: clone(follow.value),
              },
            })
            .catch(() => void 0);
        }
        const savedProgress = resume && task === "auto" ? savedResume : null;
        const liveProgress = String(taskProgress.value[task]?.runRecordId) === String(result.runRecordId)
          ? taskProgress.value[task] : null;
        taskProgress.value[task] = {
          startedAt: Date.now(),
          viewed: 0,
          sent: 0,
          skipped: 0,
          collected: 0,
          ...savedProgress,
          ...liveProgress,
          state: result.queued ? "queued" : "running",
          detail: result.queued
            ? queueDetail(result.queuePosition)
            : "准备检查任务",
          runRecordId: result.runRecordId,
        };
        runIds.value[task] = result.runRecordId;
        running.value[task] = !result.queued;
        queued.value[task] = Boolean(result.queued);
        modal.value = "";
        R.message(
          result.queued
            ? {
                type: "info",
                title: "已加入任务列表",
                message: "其他任务正在运行，轮到时会自动开始。",
              }
            : {
                type: "success",
                title: resume ? "任务已继续" : "任务已启动",
                message: resume
                  ? "按当前条件继续查找，累计统计和用量接着保留。"
                  : "运行中修改的条件自下次运行生效，本次任务不受影响。",
              },
        );
        await taskStore.getRunningTasks();
      } catch (error) {
        const pendingSend = /有一次发送记录待处理|有一次开聊结果尚未确认/.test(error.message || "");
        R.message({
          type: "error",
          title: pendingSend ? "先处理上次发送记录" : resume ? "任务未能继续" : "任务未启动",
          message: pendingSend ? "在BOSS核对后，还需在软件确认。点击下方按钮处理记录，再结束原任务、重新开始。" : error.message,
          action: pendingSend ? { label: "处理已核对记录", onClick: acknowledgeDaily } : undefined,
        });
      } finally {
        starting.value = false;
      }
    }
    async function stop(task, kind = "stop") {
      if (stopping.value) return;
      requestedStop[task] = kind;
      stopping.value = true;
      try {
        const wasQueued = queued.value[task] && !running.value[task];
        await window.electron.ipcRenderer.invoke("stop-task", workerIds[task]);
        await taskStore.getRunningTasks();
        running.value[task] = taskStore.runningTasks.some(
          (t) => t.workerId === workerIds[task],
        );
        queued.value[task] = taskStore.taskQueue.some(
          (t) => t.workerId === workerIds[task],
        );
        if (task === "auto") await refreshResume();
        const recovery = recoveryGuide(task);
        if (wasQueued && taskProgress.value[task]) {
          taskProgress.value[task].state = "stopped";
          taskProgress.value[task].stoppedAt = Date.now();
          taskProgress.value[task].detail = "已取消排队，任务还没开始";
        }
        R.message(
          running.value[task]
            ? { type: "info", message: "停止请求已发送，等待任务退出。" }
            : {
                type: recovery?.kind === "send-unconfirmed" ? "warning" : "success",
                message: recovery?.kind === "send-unconfirmed" ? recovery.nextStep : wasQueued
                  ? "已取消排队。"
                  : kind === "pause"
                    ? "任务已暂停，已保存的进度和累计用量保留。"
                    : "任务已停止。",
              },
        );
      } catch (error) {
        R.message({ type: "error", message: "停止失败：" + error.message });
      } finally {
        stopping.value = false;
      }
    }
    function runPanel(task) {
      const p = taskProgress.value[task];
      if (!p) return null;
      const guide = recoveryGuide(task);
      if (guide && !running.value[task] && !queued.value[task]) return recoveryCard(task, false, guide);
      const waiting = queued.value[task] && !running.value[task];
      const active = running.value[task],
        elapsed = Math.max(
          0,
          Math.floor(
            ((active
              ? progressClock.value
              : p.stoppedAt || p.updatedAt || progressClock.value) -
              p.startedAt) /
              1000,
          ),
        );
      const titles = {
        running: "正在运行",
        searching: "正在检查下一批岗位",
        blocked: "已停止，请检查条件",
        waiting: "等待新岗位或会话",
        resting: "定时休息中",
        retrying: "自动恢复中",
        stopped: "已停止",
        error: "任务异常结束",
        queued: "排队等待中",
        yielded: "已让出，等待继续",
        paused: "已暂停，等待安全验证",
      };
      return h(
        "section",
        { class: "ux-run-panel", role: "status", "aria-label": "任务运行结果" },
        [
          h("h3", [
            titles[p.state] || "正在检查任务",
            tip("任务会一直找下去，所以没有预计完成时间。“已查看”只算真正看完详情的岗位或会话。", "运行状态"),
          ]),
          h("p", [
            "已查看 ",
            metric(p.viewed),
            ...(task === "auto" && (p.collected || runningMode(task) === "collect")
              ? ["，已收集 ", metric(p.collected || 0)]
              : []),
            "，已确认发送 ",
            metric(p.sent),
            "，已跳过 ",
            metric(p.skipped),
            waiting ? "，已等待 " : "，已运行 ",
            metric(elapsed),
            " 秒",
          ]),
          hint(p.detail),
          p.listSummary ? hint(p.listSummary) : null,
          p.lastSkippedDetail
            ? hint("最近一次跳过：" + p.lastSkippedDetail)
            : null,
          waiting
            ? inline([
                button("查看任务列表", () => navigate("tasks")),
                button("取消排队", () => stop(task), {
                  type: "danger",
                  plain: true,
                  loading: stopping.value,
                }),
              ])
            : active
            ? inline([
                button("查看任务", () => openTaskDetail(workerIds[task])),
                ...taskControls(task, { running: true }),
              ])
            : p.state === "blocked"
              ? inline([
                  button("检查求职条件", () =>
                    jumpAutoSection("job-preferences"),
                  ),
                  button("重新开始", () => begin(task), {
                    type: "primary",
                    plain: true,
                  }),
                ])
              : p.state === "error"
                ? button("修复后重新开始", () => begin(task), {
                    type: "primary",
                    plain: true,
                  })
                : null,
        ],
      );
    }
    function jumpAutoSection(id, focusSelector) {
      if (autoSteps().some((s) => s.id === id)) autoStep.value = id;
      activeAutoSection.value = id;
      R.nextTick(() => {
        const section = document.getElementById(id);
        section?.scrollIntoView({ block: "start", behavior: "auto" });
        (focusSelector
          ? section?.querySelector(focusSelector)
          : section
        )?.focus({
          preventScroll: true,
        });
      });
    }
    function updateAutoSection() {
      // steps show one section at a time; the rail follows the step, not the scroll position
    }
    // ---- 找岗位 configuration steps ----
    function autoSteps(d = draft.value) {
      return [
        { id: "job-run-mode", label: "运行方式" },
        { id: "job-preferences", label: "职位筛选与来源" },
        ...(d.runMode === "collect" ? [] : [{
          id: "job-policy",
          label: "处理方式",
        }]),
      ];
    }
    // the step a validation field belongs to; null for fields outside the 找岗位 form
    function stepOfField(field) {
      if (!field || field.startsWith("follow-") || field.startsWith("ai-")) return null;
      if (field === "template-name") return null;
      return "job-preferences";
    }
    // a step that became skipped (e.g. after switching to collect everything) shows the next one
    function currentStepId(steps = autoSteps()) {
      const at = steps.findIndex((s) => s.id === autoStep.value);
      if (at < 0) return [...steps].reverse().find(step => !step.skipped).id;
      if (at >= 0 && !steps[at].skipped) return steps[at].id;
      return (
        steps.slice(Math.max(0, at)).find((s) => !s.skipped) ||
        [...steps].reverse().find((s) => !s.skipped)
      ).id;
    }
    function goStep(id) {
      autoStep.value = id;
      activeAutoSection.value = id;
      R.nextTick(() => document.querySelector(".ux-main")?.scrollTo(0, 0));
    }
    function moveStep(delta) {
      const steps = autoSteps().filter((s) => !s.skipped);
      const current = currentStepId();
      const at = steps.findIndex((s) => s.id === current);
      if (delta > 0) {
        // the step being left has to be complete before going on
        const issues = validation(effective()).filter(
          (i) => stepOfField(i.field) === current,
        );
        if (issues.length) {
          validationAttempted.value = true;
          validationTask = "auto";
          errors.value = taskErrors("auto");
          R.message({ type: "warning", title: "这一步还没完成", message: issues[0].text });
          focusError(issues[0]);
          return;
        }
      }
      const next = steps[Math.min(steps.length - 1, Math.max(0, at + delta))];
      if (next) goStep(next.id);
    }
    // the 找岗位 steps as an Element Plus step bar; which steps exist, their state and where a
    // click goes stay as they were (autoSteps / autoProgress / goStep)
    function stepBar(steps, current, sections) {
      const currentIndex = steps.findIndex(step => step.id === current);
      const states = steps.map((step) => {
        const section = sections.find((x) => x.id === step.id);
        const done = section ? section.checks.every((c) => c.done) : true;
        return step.skipped
          ? "skipped"
          : step.id === current
            ? "current"
            : steps.indexOf(step) < currentIndex && done
              ? "done"
              : !done && validationAttempted.value
                ? "missing"
                : "upcoming";
      });
      const elStatus = { current: "process", done: "success", missing: "error", skipped: "wait", upcoming: "wait" };
      // states read from the standard step icons (✓ / current number / ✕); only a skipped
      // step spells out why it is skipped
      return E(
        "ElSteps",
        {
          class: "ux-el-steps",
          active: Math.max(0, steps.findIndex((s) => s.id === current)),
          alignCenter: true,
          "aria-label": "配置步骤",
        },
        () =>
          steps.map((step, i) => {
            const state = states[i];
            const go = () => !step.skipped && goStep(step.id);
            return E("ElStep", {
              key: step.id,
              class: ["ux-el-step", "is-" + state],
              title: step.label,
              status: elStatus[state],
              role: "button",
              tabindex: step.skipped ? -1 : 0,
              "aria-current": step.id === current ? "step" : undefined,
              "aria-disabled": step.skipped ? "true" : undefined,
              onClick: go,
              onKeydown: (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  go();
                }
              },
            }, step.skipped ? { description: () => [step.skipped] } : undefined);
          }),
      );
    }
    function stepContent(id) {
      if (id === "job-run-mode") return runModeCard();
      if (id === "job-preferences") {
        // collecting every job needs no conditions: the hint leads the source card itself
        if (isCollectAll(draft.value))
          return card(sourceTitle(), [
            hint("收集全部岗位，无需配置求职条件，选择下面的职位来源即可。"),
            ...sourceControls(),
            previewControls(),
          ], { id: "job-preferences", tabIndex: -1 });
        return [
          card("我的求职条件", prefs(draft.value), {
            id: "job-preferences",
            tabIndex: -1,
          }),
          card(sourceTitle(), [...sourceControls(), previewControls()], {
            id: "job-sources",
            tabIndex: -1,
          }),
        ];
      }
      return card("遇到不符合条件的岗位", policyControls(), {
        id: "job-policy",
        tabIndex: -1,
      });
    }
    // 找岗位 page while its run is paused: the settings stay editable, the run waits for 恢复
    function pausedBanner() {
      const r = pausedAutoRun();
      return r || resumeReadError.value ? recoveryCard("auto") : null;
    }
    function autoPage() {
      const steps = autoSteps();
      const current = currentStepId(steps);
      const { sections } = autoProgress();
      const curtain = taskCurtain("auto");
      return [
        curtain,
        heading("找岗位"),
        templateBar(),
        problems(errors.value),
        pausedBanner() || runPanel("auto"),
        railCollapsed.value ? null : sectionRail(),
        stepBar(steps, current, sections),
        stepContent(current),
        // under the curtain the page is read-only; the curtain offers the way back in
        curtain ? null : footer("auto"),
      ];
    }
    // ---- page curtain while a task runs: covers this page only, the rest of the app stays usable ----
    const progressTitles = {
      running: "正在运行",
      searching: "正在检查下一批岗位",
      blocked: "已停止，请检查条件",
      waiting: "等待新岗位或会话",
      resting: "定时休息中",
      retrying: "自动恢复中",
      stopped: "已停止",
      error: "任务异常结束",
      queued: "排队等待中",
      yielded: "已让出，等待继续",
      paused: "已暂停，等待安全验证",
    };
    function sinceText(at) {
      if (!at) return "";
      const s = Math.max(0, Math.round((progressClock.value - at) / 1000));
      return s < 60 ? s + " 秒前" : Math.round(s / 60) + " 分钟前";
    }
    const curtainRunId = (task) =>
      runIds.value[task] ?? liveTasks.value[workerIds[task]]?.runRecordId ?? "current";
    function curtainShown(task) {
      return (
        Boolean(running.value[task] || queued.value[task]) &&
        String(curtainDismissed.value[task]) !== String(curtainRunId(task))
      );
    }
    function taskCurtain(task) {
      if (!curtainShown(task)) return null;
      const id = workerIds[task];
      const live = liveTasks.value[id];
      const runId = curtainRunId(task);
      const p = live?.progress || taskProgress.value[task] || {};
      const serviceUnknown = task === "auto" && resumeReadIssue.value === "service";
      const waiting = !serviceUnknown && queued.value[task] && !running.value[task];
      const paused = serviceUnknown || (!waiting && p.state === "paused");
      const verification = paused ? taskRecoveryGuidance({ active: true, progress: p, readError: serviceUnknown ? "service" : false }) : null;
      const collect = task === "auto" && runningMode(task) === "collect";
      const name = queuedTaskLabels[id];
      const numbers =
        task === "follow"
          ? [["已检查会话", "viewed"], ["已确认发送", "sent"], ["已跳过", "skipped"]]
          : collect
            ? [["已查看", "viewed"], ["已收集", "collected"], ["已跳过", "skipped"]]
            : [["已查看", "viewed"], ["已确认打招呼", "sent"], ["已跳过", "skipped"]];
      return h(
        "div",
        { class: "ux-task-curtain", role: "dialog", "aria-label": name + "任务运行中" },
        [
          h("div", { class: "ux-task-curtain-card" }, [
            h("div", { class: "ux-task-curtain-head" }, [
              h("span", {
                class: ["ux-live-dot", waiting ? "is-waiting" : "", paused ? "is-paused" : ""],
                "aria-hidden": "true",
              }),
              h(
                "h2",
                waiting ? name + "任务排队中" : paused ? verification.title : name + "任务运行中",
              ),
              tip(
                "任务在后台跑，这时可以去资料库、求职记录等页面看数据。“查看运行进度”里有实时数字和执行日志。",
              ),
              h("div", { class: "ux-task-curtain-head-actions" }, [
                task === "auto"
                  ? button("查看配置", () => openTaskDetail(id, "config"), {
                      text: true, class: "ux-task-curtain-config", "aria-label": "查看本次任务配置",
                    })
                  : null,
                button(h(Close), () => (curtainDismissed.value = { ...curtainDismissed.value, [task]: runId }), {
                  text: true, class: "ux-task-curtain-close", "aria-label": "收起运行卡片，不结束任务",
                  title: "收起卡片，任务继续运行；修改配置仅对下次运行生效",
                }),
              ]),
            ]),
            h(
              "p",
              { class: "ux-task-curtain-detail" },
              waiting
                ? p.detail || "其他任务运行中，轮到时自动开始。"
                : paused
                  ? verification.message
                  : (progressTitles[p.state] || "正在运行") + (p.detail ? "：" + p.detail : ""),
            ),
            verification ? h("p", { class: "ux-recovery-next" }, [h("strong", "下一步："), verification.nextStep]) : null,
            waiting
              ? null
              : h(
                  "div",
                  { class: "ux-task-curtain-numbers" },
                  numbers.map(([label, key]) =>
                    h("div", [h("strong", String(liveCount(live, key) || p[key] || 0)), h("span", label)]),
                  ),
                ),
            h("div", { class: "ux-task-curtain-actions" }, [
              serviceUnknown ? button(verification.primaryLabel, () => refreshResume(), { type: "primary", loading: resumeLoading.value })
                : button("查看运行进度", () => openTaskDetail(id), { type: "primary" }),
              ...(serviceUnknown ? [] : waiting
                ? [button("取消排队", () => removeQueued(id), { class: "ux-task-curtain-end", type: "danger", text: true })]
                : taskControls(task, { running: true, curtain: true })),
            ]),
            h("p", { class: "ux-task-curtain-note" }, waiting
              ? "收起后任务仍会排队，轮到时自动运行。"
              : serviceUnknown ? "当前运行状态尚未确认，请先重新读取状态。"
              : paused ? "收起不会结束任务，完成浏览器安全验证后才能继续。"
              : "收起后任务继续运行，修改配置仅对下次运行生效。"),
          ]),
        ],
      );
    }
    // Checklist behind the section rail. Only required and validated items count towards
    // completion: optional conditions left empty mean 不限, which is a valid choice.
    function autoProgress() {
      const d = effective();
      const issues = validation(d);
      const failing = (fields) => issues.some((i) => fields.includes(i.field));
      const check = (label, fields) => ({ label, fields, done: !failing(fields) });
      const search = d.sourceList?.find((s) => s.type === "search" && s.enabled);
      const legacyLabels = {
        categories: "岗位类别",
        description: "岗位描述",
        excluded: "排除公司",
        companies: "只看公司",
      };
      const collectAll = isCollectAll(d);
      const sections = [
        {
          id: "job-run-mode",
          label: "运行方式",
          checks: [],
          extra:
            d.runMode === "collect"
              ? collectAll
                ? "只收集（全部岗位）"
                : "只收集（符合条件的岗位）"
              : "自动打招呼",
        },
        {
          id: "job-preferences",
          label: "职位筛选与来源",
          checks: collectAll
            ? [
                check("职位来源", ["source-selection", "company-source"]),
                ...(search ? [check("搜索关键词", ["source"])] : []),
              ]
            : [
                ...(d.regexMode
                  ? [check("岗位规则格式", ["regexTitle", "regexType", "regexDesc"])]
                  : []),
                ...(d.salary ? [check("期望薪资", ["salary"])] : []),
                ...(needsCompanyList(d) ? [check("公司名单", ["companies"])] : []),
                ...(d.regexMode && d.regexExclude
                  ? [check("排除公司规则", ["regexExclude"])]
                  : []),
                ...Object.entries(legacyLabels)
                  .filter(([key]) =>
                    issues.some((i) => i.field === key && key !== "companies"),
                  )
                  .map(([key, label]) => check("确认原有条件：" + label, [key])),
                check("职位来源", ["source-selection", "company-source"]),
                ...(search ? [check("搜索关键词", ["source"])] : []),
              ],
          extra: (() => {
            if (collectAll) return "收集全部岗位，无需配置求职条件";
            const n = [
              d.cities.length,
              d.salary,
              d.experience.length,
              d.activity !== "不限",
              d.hr,
              d.companies.length,
              d.excluded.length,
              d.categories.length,
              d.description.length,
            ].filter(Boolean).length;
            const sourceCount = (d.sourceList || []).filter((s) => s.enabled).length;
            return n
              ? `已设置 ${n} 项条件，已启用 ${sourceCount} 个来源`
              : `其余条件不限，已启用 ${sourceCount} 个来源`;
          })(),
        },
        ...(d.runMode === "collect" ? [] : [{
          id: "job-policy",
          label: "处理方式",
          checks: [{ label: "默认处理方式", done: Boolean(d.strategy) }],
          extra: (() => {
            const n = Object.values(d.overrides || {}).filter(Boolean).length;
            return n ? `单独处理 ${n} 种情况` : "全部按默认方式处理";
          })(),
        }]),
      ];
      const all = sections.flatMap((section) => section.checks);
      const done = all.filter((c) => c.done).length;
      // an issue no checklist item covers still keeps the total below 100%
      const ready = !issues.length;
      const percent = ready
        ? 100
        : Math.min(99, Math.round((done / Math.max(1, all.length)) * 100));
      // count what the rail lists; one item can stand for several validation issues
      const todoCount = all.length - done || issues.length;
      return { sections, issues, ready, percent, todoCount };
    }
    function sectionRail() {
      const { sections, issues, ready, percent, todoCount } = autoProgress();
      return h(
        "aside",
        { class: "ux-section-rail", "aria-label": "配置完成度与分组导航" },
        [
          railLogin(),
          h("div", { class: "ux-rail-summary" }, [
            h("div", { class: "ux-rail-title" }, [
              h("span", "配置完成度"),
              h("strong", percent + "%"),
            ]),
            E("ElProgress", {
              percentage: percent,
              showText: false,
              strokeWidth: 6,
              status: ready ? "success" : undefined,
            }),
            ready
              ? h("p", { class: "ux-rail-state is-ready" }, draft.value.runMode === "collect" ? "已可开始收集" : "已可开始打招呼")
              : button(
                  "还有 " + todoCount + " 项未完成",
                  () => {
                    presentErrors(taskErrors("auto"), "auto");
                    focusError(issues[0]);
                  },
                  { link: true, type: "danger", class: "ux-rail-state" },
                ),
          ]),
          h(
            "nav",
            { class: "ux-section-rail-nav", "aria-label": "配置分组" },
            sections.map((section) => {
              const doneCount = section.checks.filter((c) => c.done).length;
              const complete = doneCount === section.checks.length;
              const todo = section.checks.filter((c) => !c.done);
              return h(
                "a",
                {
                  href: "#" + section.id,
                  class: [
                    "ux-rail-item",
                    complete ? "is-complete" : "is-missing",
                    section.skipped ? "is-skipped" : "",
                  ],
                  "aria-current":
                    activeAutoSection.value === section.id ? "location" : undefined,
                  onClick: (event) => {
                    event.preventDefault();
                    // an unfinished section goes straight to its first missing field
                    const issue = complete
                      ? null
                      : issues.find((i) =>
                          todo.some((c) => c.fields?.includes(i.field)),
                        );
                    if (!issue) {
                      jumpAutoSection(section.id);
                      return;
                    }
                    activeAutoSection.value = section.id;
                    validationAttempted.value = true;
                    validationTask = "auto";
                    errors.value = taskErrors("auto");
                    focusError(issue);
                  },
                },
                [
                  h("span", { class: "ux-rail-item-head" }, [
                    h("span", { class: "ux-rail-dot", "aria-hidden": "true" }),
                    h("span", { class: "ux-rail-label" }, section.label),
                    h(
                      "span",
                      {
                        class: "ux-rail-count",
                        "aria-label": section.checks.length
                          ? `必填 ${doneCount} / ${section.checks.length} 项已完成`
                          : "没有必填项",
                      },
                      section.checks.length
                        ? doneCount + "/" + section.checks.length
                        : "—",
                    ),
                  ]),
                  E("ElProgress", {
                    percentage: section.checks.length
                      ? Math.round((doneCount / section.checks.length) * 100)
                      : 100,
                    showText: false,
                    strokeWidth: 4,
                    status: complete ? "success" : "exception",
                  }),
                  h(
                    "span",
                    { class: "ux-rail-extra" },
                    complete
                      ? section.extra
                      : "待完善：" + todo.map((c) => c.label).join("、"),
                  ),
                ],
              );
            }),
          ),
        ],
      );
    }
    // chat mode really messages recruiters: confirm the switch once, then let it be
    async function switchRunMode(d, v) {
      if (
        v === "chat" &&
        d.runMode !== "chat" &&
        !readFlag("ux-chat-mode-confirmed")
      ) {
        const ok = await confirmBox(
          "自动打招呼会向符合条件的招聘者真实发送消息。确定要切换吗？",
          "切换到自动打招呼",
          "切换",
        );
        if (!ok) {
          // The browser already changed the radio before the async confirmation.
          // Recreate this control from the unchanged mode, including native checked state.
          runModeSelectionKey.value++;
          return;
        }
        writeFlag("ux-chat-mode-confirmed", true);
      }
      update(d, "runMode", v);
      // Keep existing conditions for switching back; only their applicability changes.
      if (v === "collect" && isCollectAll(d))
        R.message({
          type: "info",
          message: "收集全部岗位：无需填写求职条件，只需选择职位来源。",
          duration: 4000,
        });
    }
    function runModeCard() {
      const d = draft.value;
      const collect = d.runMode === "collect";
      return card(
        "你想怎样找岗位？",
        [
          E(
              "ElRadioGroup",
              {
                key: runModeSelectionKey.value,
                class: "ux-mode-choices",
                modelValue: collect ? "collect" : "chat",
                "onUpdate:modelValue": (v) => switchRunMode(d, v),
                "aria-label": "运行方式",
              },
              () => [
                E("ElRadio", { value: "collect", class: "ux-mode-choice" }, () => [
                  h("strong", "先收集岗位"),
                  h("span", "把岗位存到资料库，方便比较和筛选。不发送消息，不标记不合适。"),
                ]),
                E("ElRadio", { value: "chat", class: "ux-mode-choice" }, () => [
                  h("strong", "自动打招呼"),
                  h("span", "查看详情后，向符合条件的招聘者发送BOSS招呼语。不符合的岗位按你的设置处理。"),
                ]),
              ],
            ),
          // what a greeting actually contains, so nothing goes out unread
          !collect
            ? h("p", { class: "ux-hint ux-greet-source" }, [
                "发送内容为你BOSS账号里设置的招呼语（软件不另外生成内容），可在BOSS直聘App的设置里修改。",
              ])
            : null,
          collect
            ? h("div", { class: "ux-run-mode-option" }, [
                field("收集范围", E("ElRadioGroup", {
                  class: "ux-collect-scope",
                  modelValue: d.collectOnlyMatchingJobs !== false,
                  "onUpdate:modelValue": value => update(d, "collectOnlyMatchingJobs", value),
                  "aria-label": "收集范围",
                }, () => [
                  E("ElRadio", { value: true }, () => "只收集符合条件的岗位"),
                  E("ElRadio", { value: false }, () => "收集全部岗位（不按求职条件筛选）"),
                ])),
                hint("收集后可在“资料库 → 职位”中查看和比较。" + (isCollectAll(d)
                  ? "当前会收集来源中的全部岗位，不按求职条件筛选。"
                  : "不符合条件的岗位直接略过。")),
              ])
            : null,
        ],
        { id: "job-run-mode", class: "ux-card ux-run-mode" },
      );
    }
    // pull tab on the right edge that folds the section rail away and back
    function railToggle() {
      const collapsed = railCollapsed.value;
      const { percent, ready } = autoProgress();
      return h(
        "button",
        {
          type: "button",
          class: [
            "ux-rail-toggle",
            collapsed ? "is-collapsed" : "",
            ready ? "is-ready" : "",
          ],
          "aria-label": collapsed
            ? `展开配置完成度（${percent}%）`
            : "收起配置完成度",
          "aria-expanded": String(!collapsed),
          title: collapsed ? "展开配置完成度" : "收起配置完成度",
          onClick: toggleRail,
        },
        [
          E("ElIcon", { class: "ux-rail-toggle-icon", size: 14 }, () =>
            h(collapsed ? DArrowLeft : DArrowRight),
          ),
          collapsed
            ? h("span", { class: "ux-rail-toggle-text" }, [
                h("span", "完成度"),
                h("strong", percent + "%"),
              ])
            : null,
        ],
      );
    }
    const clockTime = (ms) =>
      ms
        ? new Date(ms).toLocaleString("zh-CN", {
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "—";
    const durationText = (ms) => {
      if (ms < 60 * 1000) return Math.max(0, Math.round(ms / 1000)) + " 秒";
      const minutes = Math.max(0, Math.round(ms / 60000));
      return minutes < 60
        ? minutes + " 分钟"
        : Math.floor(minutes / 60) + " 小时 " + (minutes % 60) + " 分钟";
    };
    async function removeQueued(workerId) {
      try {
        await window.electron.ipcRenderer.invoke("stop-task", workerId);
        await taskStore.getRunningTasks();
        const task = Object.keys(workerIds).find((k) => workerIds[k] === workerId);
        if (task && taskProgress.value[task]) {
          taskProgress.value[task].state = "stopped";
          taskProgress.value[task].stoppedAt = Date.now();
          taskProgress.value[task].detail = "已取消排队，任务还没开始";
        }
        R.message({ type: "success", message: "已取消排队" });
      } catch (error) {
        R.message({ type: "error", message: "取消排队失败：" + error.message });
      }
    }
    // where a finished run's data lives, filtered to the time the run took
    function historyTarget(t) {
      // tasks run one at a time, so a few seconds of slack cannot reach into the next run
      const range = [new Date(t.startedAt), new Date((t.endedAt || Date.now()) + 5 * 1000)];
      if (t.workerId === "geekAutoStartWithBossMain")
        return t.runMode === "collect"
          ? {
              route: "library",
              tab: "jobs",
              dataset: "jobLibrary",
              field: "hireStatusCheckedAt",
              label: "本次运行查看并保存的岗位",
              range,
            }
          : {
              route: "records",
              tab: "chat",
              dataset: "chatStartupLog",
              field: "date",
              label: "本次运行的开聊记录",
              range,
            };
      if (t.workerId === "jobStatusPollMain")
        return {
          route: "library",
          tab: "favorites",
          dataset: "favoriteJobs",
          field: "hireStatusCheckedAt",
          label: "本次检查过的收藏职位",
          range,
        };
      // follow-up messages have no data table
      return null;
    }
    // a table asked to show another table's rows (e.g. 招聘者 → 全部职位): open that tab
    const tabOfDataset = {
      jobLibrary: ["library", "jobs"],
      favoriteJobs: ["library", "favorites"],
      bossLibrary: ["library", "boss"],
      companyLibrary: ["library", "company"],
      chatStartupLog: ["records", "chat"],
      markAsNotSuitLog: ["records", "skip"],
    };
    R.watch(
      () => jumpStore.pending,
      (target) => {
        // a page jump, e.g. an empty table's 去配置找岗位 button
        if (target?.page) {
          jumpStore.take(target.dataset)
          navigate(target.page)
          return
        }
        const place = target && tabOfDataset[target.dataset];
        if (!place) return;
        if (place[0] === "library") libraryTab.value = place[1];
        else recordTab.value = place[1];
        navigate(place[0]);
      },
    );
    // 在资料库查看: the full data page, filtered to the run's time
    function openHistoryData(t) {
      const target = historyTarget(t);
      if (!target) return;
      closeTaskDetail();
      jumpStore.jump({
        dataset: target.dataset,
        rows: target.dataset === "jobLibrary" && Number(t.runRecordId) > 0
          ? [{ field: "firstSeenRunId", op: "eq", value: Number(t.runRecordId) }]
          : [{ field: target.field, op: "between", value: target.range }],
        label: target.dataset === "jobLibrary" && Number(t.runRecordId) > 0
          ? "本轮新增岗位（任务 #" + t.runRecordId + "）"
          : target.label + "（" + clockTime(t.startedAt) + " 起）",
      });
      if (target.route === "library") libraryTab.value = target.tab;
      else recordTab.value = target.tab;
      navigate(target.route);
    }
    // ---- task dashboard (任务列表 → 查看任务) ----
    const logFilter = ref("all");
    const logKinds = {
      viewed: ["查看", "primary"],
      collected: ["收集", "success"],
      sent: ["打招呼", "success"],
      skipped: ["跳过", "info"],
      marked: ["标记", "danger"],
      resting: ["休息", "info"],
      yielded: ["让位", "info"],
      waiting: ["等待", "info"],
      searching: ["翻页", "info"],
      retrying: ["重试", "warning"],
      paused: ["暂停", "warning"],
      blocked: ["停止", "danger"],
      error: ["异常", "danger"],
      stopped: ["停止", "info"],
      running: ["状态", "info"],
    };
    const logFilterOf = (kind) =>
      ["viewed", "collected", "sent", "marked"].includes(kind)
        ? "data"
        : kind === "skipped"
          ? "skipped"
          : "status";
    const clockSeconds = (ms) =>
      new Date(ms).toLocaleTimeString("zh-CN", { hour12: false });
    function taskDetailPage(workerId) {
      const name = queuedTaskLabels[workerId] || workerId;
      const runningEntry = taskStore.runningTasks.find((t) => t.workerId === workerId);
      const queueEntry = taskStore.taskQueue.find((t) => t.workerId === workerId);
      const lastRun = taskStore.taskHistory.find((t) => t.workerId === workerId);
      const live = liveTasks.value[workerId];
      const p = live?.progress || {};
      const args = runningEntry?.args || queueEntry?.args || [];
      const runMode =
        args.find((a) => String(a).startsWith("--run-mode="))?.split("=")[1] ||
        (workerId === workerIds.auto ? lastRun?.runMode || draft.value.runMode : null);
      const task = Object.keys(workerIds).find((k) => workerIds[k] === workerId);
      const active = Boolean(runningEntry || queueEntry);
      const serviceUnknown = task === "auto" && resumeReadIssue.value === "service";
      // a paused 找岗位 run (stopped, not terminated)
      const pausedHere = workerId === workerIds.auto && !runningEntry && !queueEntry ? pausedAutoRun() : null;
      const pausedGuide = !active && task ? recoveryGuide(task, pausedHere) : null;
      const verificationGuide = active ? taskRecoveryGuidance({ active: true, progress: p, readError: serviceUnknown ? "service" : false }) : null;
      const status = serviceUnknown ? ["状态待确认", "warning"] : pausedHere
        ? [autoRecovery(pausedHere).reason === "send-unconfirmed" ? "待核对发送结果" : "已暂停", "warning"]
        : runningEntry
        ? runningEntry.yielding
          ? ["准备让位", "info"]
          : p.state === "paused"
            ? ["已暂停，等待安全验证", "warning"]
            : ["运行中", "primary"]
        : queueEntry
          ? queueEntry.reason === "yielded"
            ? ["稍后继续", "info"]
            : ["排队中", "info"]
          : p.state === "error"
            ? ["异常结束", "danger"]
            : p.state === "blocked"
              ? ["已停止", "warning"]
              : live || lastRun
                ? ["已结束", "info"]
                : ["没有运行记录", "info"];
      const startedAt = live?.firstStartedAt || lastRun?.startedAt;
      const endAt = active && !serviceUnknown ? progressClock.value : p.updatedAt || lastRun?.endedAt;
      const metric = (label, value, note, unit) =>
        h("div", { class: "ux-task-metric" }, [
          h("span", { class: "ux-task-metric-label" }, label),
          h("strong", [value, unit ? h("small", unit) : null]),
          note ? h("span", { class: "ux-hint" }, note) : null,
        ]);
      const count = (key) => String(liveCount(live, key));
      const metrics =
        workerId === workerIds.follow
          ? [["已检查会话", "viewed"], ["已确认跟进", "sent"], ["已跳过", "skipped"]]
          : workerId === "jobStatusPollMain"
            ? [["已检查职位", "viewed"], ["暂时无法确认", "skipped"]]
            : runMode === "collect"
              ? [["已查看", "viewed"], ["已收集", "collected"], ["已跳过", "skipped"], ["已标记不合适", "marked"]]
              : [["已查看", "viewed"], ["已确认打招呼", "sent"], ["已跳过", "skipped"], ["已标记不合适", "marked"]];
      const minutes = startedAt && endAt ? Math.max(1, (endAt - startedAt) / 60000) : 0;
      const viewed = liveCount(live, "viewed");
      const reasons = Object.entries(p.skippedReasons || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);
      const maxReason = reasons[0]?.[1] || 1;
      const steps =
        workerId === workerIds.auto && live?.steps
          ? getAutoStartChatSteps().map((step) => ({
              ...step,
              status: live.steps[step.id]?.step?.status || "todo",
            }))
          : null;
      const log = (live?.log || [])
        .filter((e) => logFilter.value === "all" || logFilterOf(e.kind) === logFilter.value)
        .slice(-400)
        .reverse();
      return [
        h("div", { class: "ux-task-detail-head" }, [
          h("div", { class: "ux-page-title" }, [h("h1", name + "任务")]),
          E("ElTag", { type: status[1], disableTransitions: true }, () => status[0]),
          runMode && workerId === workerIds.auto
            ? h("span", { class: "ux-hint" }, runMode === "collect" ? "只收集岗位数据" : "自动打招呼")
            : null,
          live?.runRecordId ? h("span", { class: "ux-hint" }, "运行记录 #" + live.runRecordId) : null,
        ]),
        inline([
          serviceUnknown ? null : queueEntry && !runningEntry
            ? button("取消排队", () => removeQueued(workerId), { type: "danger", plain: true })
            : runningEntry
              ? task
                ? taskControls(task, { running: true })
                : button("结束任务", () => ipc("stop-task", workerId), { class: "ux-task-end-button", type: "danger", plain: true })
              : pausedGuide ? null : task
                ? taskControls(task, { paused: pausedHere })
                : null,
          startedAt && historyTarget({ workerId, runMode })
            ? button("本次数据", () => (detailTab.value = "data"), { plain: true })
            : null,
        ]),
        pausedGuide || verificationGuide ? recoveryCard(task, true, pausedGuide || verificationGuide) : null,
        h("div", { class: "ux-task-metrics" }, [
          metric(
            serviceUnknown ? "上次统计时长" : active ? "已运行" : "运行时长",
            startedAt ? durationText((endAt || Date.now()) - startedAt) : "—",
            startedAt ? "开始于 " + clockTime(startedAt) : "",
          ),
          ...metrics.map(([label, key]) => metric(label, count(key))),
          metric(
            "速度",
            minutes && viewed ? (viewed / (minutes / 60)).toFixed(0) : "—",
            "按已查看计算",
            minutes && viewed ? " 个/小时" : "",
          ),
        ]),
        workerId === workerIds.auto ? h("div", { class: "ux-running-expectation", role: "status" }, [
          p.state === "resting" && p.restUntil ? h("p", `定时休息中，预计还需${Math.max(0, Math.ceil((p.restUntil - progressClock.value) / 60000))}分钟；到时检查条件后继续。`) : null,
          p.state === "retrying" && p.retryUntil ? h("p", { class: "ux-hint" }, `下次自动重试：${Math.max(0, Math.ceil((p.retryUntil - progressClock.value) / 1000))}秒后（第${p.retryAttempt || 1}次）`) : null,
          p.dailyQuota ? h("p", `本软件今日已确认打招呼${p.dailyQuota.confirmed}人／今日目标${p.dailyQuota.limit}人${p.dailyQuota.pendingCount ? "；有结果待核对" : ""}。此统计不代表BOSS剩余额度。`) : null,
          h("p", { class: "ux-hint" }, estimateRun(p).text),
        ]) : null,
        workerId === workerIds.auto && p.budget?.usage
          ? h("details", { class: "ux-recovery-details ux-task-usage" }, [h("summary", "查看本次累计用量"), card("运行用量", [
              h("div", { class: "ux-task-metrics" }, [
                metric("岗位接口请求", `${p.budget.usage.requests} / ${p.budget.limits?.requests || "不限"}`, "包含详情、失败和重试", " 次"),
                metric("其中详情请求", `${p.budget.usage.detailRequests} / ${p.budget.limits?.detailRequests || "不限"}`, "请求次数，按次累计", " 次"),
                metric("累计运行时间", `${(p.budget.usage.activeMs / 60000).toFixed(1)} / ${p.budget.limits?.activeMinutes || "不限"}`, "暂停、排队与验证不计时", " 分钟"),
              ]),
              p.budget.baselineUnknown ? hint("此任务启用预算前的用量未知，以上仅为启用后累计。") : null,
            ])])
          : null,
        h("div", { class: ["ux-task-detail-grid", pausedGuide ? "is-paused" : ""] }, [
          pausedGuide ? null : card(serviceUnknown ? "上次已知操作" : "当前操作", [
            h(
              "p",
              { class: "ux-task-current" },
              [h("strong", progressTitles[p.state] || (active ? "正在运行" : "未在运行")),
                p.detail ? "：" + p.detail : ""],
            ),
            p.listSummary ? hint(p.listSummary) : null,
            p.updatedAt ? hint("更新于 " + sinceText(p.updatedAt)) : null,
            steps
              ? h(
                  "ol",
                  { class: "ux-task-steps" },
                  steps.map((step) =>
                    h("li", { class: "is-" + step.status }, [
                      h(
                        "span",
                        { "aria-hidden": "true" },
                        { fulfilled: "✓", rejected: "×", pending: "…" }[step.status] || "○",
                      ),
                      step.describe,
                    ]),
                  ),
                )
              : null,
          ]),
          card(
            "跳过原因",
            reasons.length
              ? [
                  h(
                    "ul",
                    { class: "ux-task-reasons" },
                    reasons.map(([reason, n]) =>
                      h("li", [
                        h("span", { class: "ux-task-reason-text", title: reason }, reason),
                        h("span", { class: "ux-task-reason-bar" }, [
                          h("i", { style: { width: (n / maxReason) * 100 + "%" } }),
                        ]),
                        h("strong", String(n)),
                      ]),
                    ),
                  ),
                ]
              : [hint("还没有跳过的岗位。")],
          ),
        ]),
        card("执行日志", [
          h("div", { class: "ux-task-log-toolbar" }, [
            E(
              "ElRadioGroup",
              {
                modelValue: logFilter.value,
                size: "small",
                "onUpdate:modelValue": (v) => (logFilter.value = v),
              },
              () => [
                ["all", "全部"],
                ["data", "查看/收集/打招呼"],
                ["skipped", "跳过"],
                ["status", "状态"],
              ].map(([value, label]) => E("ElRadioButton", { value }, () => label)),
            ),
            h("span", { class: "ux-hint" }, `共 ${live?.log?.length || 0} 条，最新的在上面`),
          ]),
          log.length
            ? h(
                "ol",
                { class: "ux-task-log", "aria-live": "polite" },
                log.map((e) => {
                  const [label, type] = logKinds[e.kind] || ["状态", "info"];
                  return h("li", { key: e.at + e.text }, [
                    h("time", clockSeconds(e.at)),
                    E("ElTag", { size: "small", type, disableTransitions: true }, () => label),
                    h("span", e.text),
                  ]);
                }),
              )
            : hint(active ? "任务刚开始，日志会在这里实时出现。" : "这次运行没有可显示的日志。"),
        ]),
      ];
    }
    // ---- 任务列表: the same table as 资料库 (search, filters, statistics, export) ----
    const taskTables = { current: null, history: null };
    // the table rows come from the daemon: reload when a task starts, stops or moves on
    R.watch(
      () =>
        JSON.stringify([
          taskStore.runningTasks.map((t) => [t.workerId, t.yielding]),
          taskStore.taskQueue.map((t) => [t.workerId, t.reason, t.position]),
          taskStore.taskHistory.length,
          autoResume.value?.runRecordId,
          running.value.auto,
          queued.value.auto,
        ]),
      () => {
        taskTables.current?.refresh();
        taskTables.history?.refresh();
      },
    );
    const modeClass = (row) =>
      row.workerId === workerIds.auto
        ? row.runMode === "collect"
          ? "collect"
          : "chat"
        : row.workerId === workerIds.follow
          ? "follow"
          : "poll";
    const modeTag = (row) =>
      h("span", { class: "task-mode task-mode--" + modeClass(row) }, row.mode);
    const statusTypes = {
      运行中: "primary",
      准备让位: "info",
      稍后继续: "info",
      排队中: "info",
      已暂停: "warning",
      待核对发送结果: "warning",
      需要处理: "warning",
      "出错，等待重启": "danger",
      已终止: "info",
      已完成: "success",
      已停止: "info",
      出错结束: "danger",
    };
    const statusTag = (row) => {
      const verifying =
        row.status === "运行中" && liveTasks.value[row.workerId]?.progress?.state === "paused";
      return E(
        "ElTag",
        { size: "small", type: verifying ? "warning" : statusTypes[row.status] || "info", disableTransitions: true },
        () => (verifying ? "暂停，等你验证" : row.status),
      );
    };
    // the newest ended run of each task: its row offers 重新启动
    function newestEndedKeys() {
      const open = new Set(
        [
          ...taskStore.runningTasks.map((t) => t.workerId),
          ...taskStore.taskQueue.map((t) => t.workerId),
          pausedAutoRun() ? workerIds.auto : null,
        ].filter(Boolean),
      );
      const keys = {};
      for (const t of taskStore.taskHistory) {
        if (open.has(t.workerId) || keys[t.workerId]) continue;
        keys[t.workerId] =
          Number(t.runRecordId) > 0 ? t.workerId + "#" + Number(t.runRecordId) : t.id;
      }
      return keys;
    }
    function taskTable(phase) {
      const current = phase === "current";
      const columns = current
        ? [
            { key: "mode", width: 100 },
            { key: "status", width: 130 },
            { key: "progress", label: "进度", minWidth: 190 },
            { key: "startedAt", label: "开始 / 加入时间", width: 160 },
            { key: "elapsed", label: "已用时间", width: 110 },
            { key: "note", label: "现在在做", minWidth: 220 },
          ]
        : [
            { key: "mode", width: 100 },
            { key: "status", width: 110 },
            { key: "startedAt", width: 160 },
            { key: "endedAt", width: 160 },
            { key: "durationMinutes", label: "用时", width: 100, formatter: (r) => durationText((r.durationMinutes || 0) * 60000) },
            { key: "note", minWidth: 220 },
          ];
      const newest = current ? {} : newestEndedKeys();
      return h(RunDataTable, {
        key: phase,
        ref: (el) => (taskTables[phase] = el),
        dataset: "taskRuns",
        columns,
        statsPreset: runDataStatsPresets.taskRuns,
        baseFilters: [{ field: "phase", op: "eq", value: phase }],
        memoryKey: "taskRuns:" + phase,
        ignoreJumps: true,
        actionsWidth: current ? 200 : 170,
        emptyText: current
          ? "还没有运行中的任务，配置好条件就能开始"
          : "运行过的任务会出现在这里",
        ...(current
          ? { emptyAction: { label: "去配置找岗位", page: "auto" } }
          : {}),
        class: "ux-native-data",
      }, {
        "cell-mode": ({ row }) => modeTag(row),
        "cell-status": ({ row }) => statusTag(row),
        "cell-progress": ({ row }) => {
          const live = liveTasks.value[row.workerId];
          const auto = row.workerId === workerIds.auto;
          if (!live || (auto && String(live.runRecordId) !== String(row.runRecordId)))
            return h("span", { class: "ux-hint" }, "—");
          return `查看 ${liveCount(live, "viewed")}，${
            row.runMode === "collect" ? "收集 " + liveCount(live, "collected") : "发送 " + liveCount(live, "sent")
          }，跳过 ${liveCount(live, "skipped")}`;
        },
        "cell-elapsed": ({ row }) =>
          row.status === "已暂停"
            ? "停了 " + durationText(progressClock.value - (row.endedMs || progressClock.value))
            : durationText(progressClock.value - (row.startedMs || progressClock.value)),
        "cell-note": ({ row }) =>
          current && row.status === "运行中"
            ? liveTasks.value[row.workerId]?.progress?.detail || "正在准备"
            : current && taskOf(row.workerId) ? recoveryGuide(taskOf(row.workerId))?.title || row.note || "" : row.note || "",
        actions: ({ row }) =>
          h("span", { class: "ux-task-actions" }, [
            button("查看详情", () => openRunDetail(row), { link: true, type: "primary", size: "small" }),
            current
              ? ["排队中", "稍后继续", "出错，等待重启"].includes(row.status)
                ? button("取消排队", () => removeQueued(row.workerId), { link: true, type: "danger", size: "small" })
                : taskOf(row.workerId)
                  ? taskControls(taskOf(row.workerId), {
                      size: "small",
                      running: !["已暂停", "待核对发送结果", "需要处理"].includes(row.status),
                      paused: ["已暂停", "待核对发送结果", "需要处理"].includes(row.status),
                    })
                  : button("停止", () => ipc("stop-task", row.workerId), { link: true, type: "danger", size: "small" })
              : newest[row.workerId] === row.key && taskOf(row.workerId)
                ? taskControls(taskOf(row.workerId), { size: "small" })
                : null,
          ]),
      });
    }
    const taskOf = (workerId) => Object.keys(workerIds).find((k) => workerIds[k] === workerId);
    function tasksPage() {
      const currentCount =
        taskStore.runningTasks.filter((t) => t.workerId in queuedTaskLabels).length +
        taskStore.taskQueue.length +
        (pausedAutoRun() && !resumeReadError.value ? 1 : 0);
      const tab = tasksTab.value;
      return [
        h("div", { class: "ux-task-page-head" }, [
          heading("任务列表"),
          tip(
            "找岗位、消息跟进和收藏检查都要用BOSS页面，所以一次只跑一个，其余的排队，轮到了自动开始。跑得久的任务每20分钟会让一下排队的任务，之后自动接着跑。",
          ),
        ]),
        resumeReadError.value ? recoveryCard("auto") : null,
        scheduledRunsPanel(),
        tabBar(
          tab,
          [
            ["current", resumeReadError.value ? "当前任务（部分状态待确认）" : `当前任务（${currentCount}）`],
            ["history", "历史记录"],
          ],
          (v) => (tasksTab.value = v),
        ),
        h("div", { class: "ux-data-panel", key: tab }, [taskTable(tab)]),
      ];
    }
    async function loadSchedules() {
      try { scheduledRuns.value = await ipc("scheduled-runs-list"); }
      catch (error) { R.message({ type: "error", message: "定时启动读取失败：" + error.message }); }
    }
    function scheduledRunsPanel() {
      const rows = scheduledRuns.value || [], page = Math.min(schedulePage.value, Math.max(1, Math.ceil(rows.length / 10)));
      const labels = { pending: "等待启动", waiting: "等待当前任务", starting: "核对启动条件", started: "已提交任务", blocked: "需要处理", missed: "已错过", cancelled: "已取消", "needs-review": "启动结果待核对" };
      return h("section", { class: "ux-card ux-scheduled-runs", "aria-label": "定时启动" }, [
        h("div", { class: "ux-inline" }, [h("h2", "定时启动"), button("定时启动当前配置", () => begin("auto", true), { plain: true }), button("刷新", loadSchedules, { text: true })]),
        hint("电脑和软件需保持运行；到期按原账号和已保存条件提交，找岗位任务串行执行。错过时间不会自动补跑。"),
        rows.length ? E("ElTable", { data: rows.slice((page - 1) * 10, page * 10), rowKey: "id", style: "width:100%" }, () => [
          E("ElTableColumn", { label: "计划启动", minWidth: 170 }, { default: ({ row }) => new Date(row.at).toLocaleString("zh-CN") }),
          E("ElTableColumn", { label: "状态", width: 150 }, { default: ({ row }) => labels[row.state] || row.state }),
          E("ElTableColumn", { prop: "detail", label: "说明", minWidth: 240 }),
          E("ElTableColumn", { label: "操作", width: 130 }, { default: ({ row }) => ["pending", "waiting", "blocked", "missed"].includes(row.state)
            ? button("取消定时启动", async () => {
              if (!(await confirmBox("取消这次定时启动，不会停止已经运行的任务。", "取消定时启动", "取消定时启动"))) return;
              try { scheduledRuns.value = await ipc("scheduled-runs-cancel", { id: row.id }); }
              catch (error) { R.message({ type: "error", message: error.message }); }
            }, { size: "small" }) : "—" }),
        ]) : hint("暂无定时启动。完成找岗位配置后，可在开始前确认中选择定时启动。"),
        rows.length > 10 ? h("div", { class: "ux-inline ux-schedule-pagination" }, [button("上一页", () => schedulePage.value = page - 1, { disabled: page <= 1 }), `第${page}页，共${rows.length}条`, button("下一页", () => schedulePage.value = page + 1, { disabled: page * 10 >= rows.length })]) : null,
      ]);
    }
    // the details drawer, over any page
    const detailColumns = {
      favoriteJobs: [
        { key: "folderName" },
        { key: "companyName" },
        { key: "jobName" },
        { key: "hireStatus" },
        { key: "hireStatusCheckedAt", minWidth: 160 },
      ],
    };
    // 本次数据: the same view as the 资料库 / 求职记录 page (columns, row actions and their detail
    // panels), limited to the run's time
    function runDataView(t, target) {
      const shared = {
        key: target.dataset + (t.runRecordId || t.startedAt),
        baseFilters: [
          {
            field: target.field,
            op: "between",
            value: target.range.map((d) => toDbDate(d)),
          },
        ],
        memoryKey: "taskRun:" + target.dataset,
        ignoreJumps: true,
      };
      if (target.dataset === "jobLibrary")
        return h(JobLibrary, {
          ...shared,
          baseFilters: Number(t.runRecordId) > 0 ? [] : shared.baseFilters,
          runRecordId: Number(t.runRecordId) > 0 ? Number(t.runRecordId) : undefined,
          embedded: true,
          // the time the rows are limited by
          extraColumns: [{ key: "hireStatusCheckedAt", minWidth: 160 }],
        });
      if (target.dataset === "chatStartupLog")
        return h(StartChatRecord, { ...shared, embedded: true });
      // 收藏检查: the favourites page has folders around its table; here only its rows
      return h(
        RunDataTable,
        {
          ...shared,
          dataset: target.dataset,
          columns: detailColumns[target.dataset],
          statsPreset: runDataStatsPresets[target.dataset],
          actionsWidth: 120,
          class: "ux-native-data",
        },
        {
          actions: ({ row }) =>
            button(
              "在BOSS查看",
              () =>
                ipc("open-site-with-boss-cookie", {
                  url: `https://www.zhipin.com/job_detail/${row.encryptJobId}.html`,
                }),
              { link: true, type: "primary", size: "small", disabled: !row.encryptJobId },
            ),
        },
      );
    }
    // ---- 任务配置 tab: the snapshot saved when the run started ----
    const followFactRows = (f = {}) => [
      [
        "会话范围",
        (f.days === 0 ? "不限时间" : "最近" + f.days + "天") + "的已读未回复会话",
      ],
      ["消息来源", f.source === "ai" ? "AI生成" : "期待回复表情"],
      [
        "开场内容",
        f.opening === "ai"
          ? "AI生成"
          : f.openingText
            ? "固定话术"
            : "平台默认招呼语",
      ],
      ["发送间隔", "每次间隔 " + (f.interval ?? "—") + " 分钟"],
    ];
    function snapshotDiffRows(snap) {
      const then = Object.fromEntries(templateFacts(snap.draft || {}));
      const now = Object.fromEntries(templateFacts(templateSnapshot()));
      return Object.keys(then)
        .filter((k) => then[k] !== now[k])
        .map((k) => [k, then[k], now[k]]);
    }
    async function loadRunConfig(snap) {
      if (
        !(await confirmBox(
          "会把这次运行用的条件填进配置页，覆盖当前未保存的修改。",
          "载入该次运行的配置",
          "载入",
        ))
      )
        return;
      if (!(await flushDraft())) return;
      const next = keywordDraft(clone(snap.draft));
      // snapshots from before a settings key existed keep the current value
      for (const key of Object.keys(readRunSettings({})))
        if (next[key] === undefined) next[key] = draft.value[key];
      draft.value = next;
      if (snap.follow) follow.value = { ...follow.value, ...snap.follow };
      changed();
      closeTaskDetail();
      navigate("auto");
      R.message({ type: "success", message: "已载入该次运行的配置，可修改后保存" });
    }
    function taskConfigBody(t) {
      const snap = runSnapshotLoadedFor.value === Number(t.runRecordId) ? runSnapshot.value : null;
      if (!Number(t.runRecordId))
        return [hint("这次运行没有保存配置（缺少运行编号）。")];
      if (runSnapshotLoading.value)
        return [hint("正在读取这次运行的配置…")];
      if (!snap)
        return [
          h("div", { class: "ux-task-data-head" }, [
            h("span", "没有保存这次运行时的配置"),
            tip("配置页显示的是现在的设置，不一定是这次运行用的。"),
          ]),
          button(
            "打开配置页",
            () => {
              const route =
                t.workerId === workerIds.follow ? "follow" : "auto";
              closeTaskDetail();
              navigate(route);
            },
            { plain: true },
          ),
        ];
      const rows =
        t.workerId === workerIds.follow
          ? followFactRows(snap.follow)
          : snap.actualConfig ? actualRunFacts(snap.actualConfig) : templateFacts(snap.draft);
      const diff = snapshotDiffOpen.value && snap.draft ? snapshotDiffRows(snap) : null;
      return [
        h("div", { class: "ux-task-data-head" }, [
          h("span", "这次运行使用的配置"),
          tip("开始运行那一刻的快照。之后改过的设置不会反映在这里。"),
        ]),
        h(
          "dl",
          { class: "ux-template-facts" },
          rows.flatMap(([k, v]) => [h("dt", k), h("dd", v || "—")]),
        ),
        t.workerId === workerIds.follow || !snap.draft
          ? null
          : inline([
              button("载入此配置", () => loadRunConfig(snap), {
                type: "primary",
                plain: true,
              }),
              button(
                snapshotDiffOpen.value ? "收起与当前的差异" : "与当前配置的差异",
                () => (snapshotDiffOpen.value = !snapshotDiffOpen.value),
                { plain: true },
              ),
            ]),
        diff
          ? diff.length
            ? h("table", { class: "ux-snapshot-diff" }, [
                h("thead", [
                  h("tr", [h("th", "项目"), h("th", "那次运行"), h("th", "当前配置")]),
                ]),
                h(
                  "tbody",
                  diff.map(([k, a, b]) => h("tr", [h("td", k), h("td", a), h("td", b)])),
                ),
              ])
            : hint("当前配置与那次运行时一致。")
          : null,
      ];
    }
    function taskDrawer() {
      const t = selectedTask.value;
      if (!taskDetailId.value || !t) return null;
      const target = historyTarget(t);
      const runText = t.runRecordId ? "运行编号 #" + t.runRecordId : "";
      const tabs = [
        ["overview", "运行概览"],
        ["data", "本次数据"],
        ["config", "任务配置"],
      ];
      const libraryButton = target
        ? button(target.dataset === "jobLibrary" && Number(t.runRecordId) > 0 ? "在资料库查看本轮新增" : "在资料库查看", () => openHistoryData(t), { type: "primary", plain: true })
        : null;
      let body;
      if (detailTab.value === "overview")
        body = t.current
          ? taskDetailPage(t.workerId)
          : [
              h("div", { class: "ux-task-detail-head" }, [
                h("div", { class: "ux-page-title" }, [h("h1", (queuedTaskLabels[t.workerId] || "") + "任务")]),
                E("ElTag", { type: statusTypes[t.status] || "info", disableTransitions: true }, () => t.status),
                h("span", { class: "ux-hint" }, runText),
              ]),
              h("div", { class: "ux-task-metrics" }, [
                ["开始", clockTime(t.startedAt)],
                ["结束", clockTime(t.endedAt)],
                ["用时", t.startedAt && t.endedAt ? durationText(t.endedAt - t.startedAt) : "—"],
              ].map(([label, value]) =>
                h("div", { class: "ux-task-metric" }, [
                  h("span", { class: "ux-task-metric-label" }, label),
                  h("strong", value || "—"),
                ]),
              )),
              t.note ? h("p", { class: "ux-task-current" }, t.note) : null,
              inline([
                target ? button("本次数据", () => (detailTab.value = "data"), { plain: true }) : null,
                libraryButton,
              ]),
            ];
      else if (detailTab.value === "data")
        body = target
          ? [
              h("div", { class: "ux-task-data-head" }, [
                h("span", target.label.replace(/^本次/, "这次")),
                tip(target.dataset === "jobLibrary" && Number(t.runRecordId) > 0
                  ? "按运行编号查看实际采集过的岗位；详情和摘要使用资料库当前保存的内容。后续任务更新岗位不会改变归属，删除详情后发现台账仍保留。"
                  : "按这次运行的开始和结束时间筛出来的数据。之后再查看或更新过的岗位，也可能出现在这里。"),
                libraryButton,
              ]),
              h("div", { class: "ux-data-panel ux-task-data-panel" }, [
                runDataView(t, target),
              ]),
            ]
          : [hint("消息跟进没有单独的数据表，发送的内容在“运行概览”的执行日志里。")]; 
      else body = taskConfigBody(t);
      return E(
        "ElDrawer",
        {
          modelValue: true,
          title: "任务详情（" + (t.workerId === workerIds.auto ? (t.runMode === "collect" ? "只收集" : "打招呼") : queuedTaskLabels[t.workerId]) + "）",
          size: "min(1100px, 92vw)",
          class: "ux-task-drawer",
          destroyOnClose: true,
          "onUpdate:modelValue": (v) => {
            if (!v) closeTaskDetail();
          },
        },
        () => [tabBar(detailTab.value, tabs, (v) => (detailTab.value = v)), h("div", { class: "ux-task-drawer-body" }, body)],
      );
    }
    function railLogin() {
      const { status, detail } = bossLogin.value;
      const needsLogin = status === "invalid" || status === "missing";
      return h(
        "div",
        {
          class: ["ux-rail-login", "is-" + status],
          role: "status",
          "aria-label": "BOSS直聘登录状态",
        },
        [
          h("div", { class: "ux-rail-login-head" }, [
            h("span", { class: "ux-rail-dot", "aria-hidden": "true" }),
            h("span", { class: "ux-rail-login-label" }, "BOSS账号"),
            h("strong", loginStatusText[status] || status),
          ]),
          detail && status !== "valid"
            ? h("p", { class: "ux-rail-login-detail" }, detail)
            : null,
          h("div", { class: "ux-rail-login-actions" }, [
            needsLogin
              ? button(status === "missing" ? "去登录" : "重新登录", goToLoginSetup, {
                  link: true,
                  type: "primary",
                  size: "small",
                })
              : null,
            button("重新检测", refreshLoginStatus, {
              link: true,
              size: "small",
              disabled: status === "checking",
            }),
          ]),
        ],
      );
    }
    function heading(title, desc) {
      return h("header", [
        h("div", { class: "ux-page-title" }, [h("h1", title), desc ? tip(desc, title) : null]),
      ]);
    }
    let workflowFooterObserver;
    function attachWorkflowFooter(element) {
      workflowFooterObserver?.disconnect();
      if (!element) return;
      // The parent class is patched after its children mount; resolve it when measuring.
      const update = () => element.closest(".ux-inner")?.style.setProperty(
        "--ux-workflow-footer-height", Math.ceil(element.getBoundingClientRect().height) + "px",
      );
      R.nextTick(update);
      workflowFooterObserver = new ResizeObserver(update);
      workflowFooterObserver.observe(element);
    }
    R.onBeforeUnmount(() => workflowFooterObserver?.disconnect());
    function footer(task) {
      const paused = task === "auto" && pausedAutoRun();
      const recovery = task === "auto" && (paused || resumeReadError.value) ? recoveryGuide(task) : null;
      if (recovery) {
        const busy = preparing.value || starting.value || stopping.value || resumeLoading.value;
        return h("footer", {
          class: ["ux-footer", "ux-workflow-footer", railCollapsed.value ? "ux-workflow-footer--rail-collapsed" : "ux-workflow-footer--with-rail"],
          ref: attachWorkflowFooter, "aria-label": "当前任务继续操作栏",
        }, [h("div", { class: "ux-workflow-footer-inner" }, [
          h("div", { class: "ux-workflow-footer-info" }, [
            h("strong", { class: "ux-workflow-footer-step" }, recovery.title),
            h("span", { class: "ux-hint", role: "status" }, draftSaveError.value ||
              (resumeReadError.value ? "原有进度保留，请先重新读取" : recovery.canContinue
                ? "继续当前任务，累计统计和用量保留" : "已有数据保留，请先处理提示的问题")),
          ]),
          h("div", { class: "ux-workflow-footer-actions" }, [
            recovery.primaryAction === "continue" ? button("修改条件", () => goStep("job-preferences"), { disabled: busy }) : null,
            recovery.primaryAction ? button(recovery.primaryLabel, () => recoveryAction(recovery.primaryAction, task), {
              class: "ux-workflow-primary", type: "primary", size: "large", disabled: busy,
              loading: preparing.value || starting.value || resumeLoading.value,
            }) : null,
            recovery.canContinue && recovery.primaryAction !== "continue"
              ? button("处理后继续", resumeTask, { plain: true, size: "large", disabled: busy }) : null,
            recovery.secondaryAction ? button(recovery.secondaryLabel, () => recoveryAction(recovery.secondaryAction, task), { plain: true, disabled: busy }) : null,
            resumeReadError.value ? null : button("新建任务", () => begin(task), { text: true, disabled: busy,
              title: "按当前配置开始新任务，开始前会再次确认" }),
          ]),
        ])]);
      }
      const steps = task === "auto" ? autoSteps().filter((s) => !s.skipped) : [];
      const current = steps.findIndex((s) => s.id === currentStepId());
      const startLabel = (task === "follow" ? "开始跟进" : draft.value.runMode === "collect" ? "开始收集" : "开始打招呼")
        + (otherTaskBusy(task) ? "（排队）" : "");
      const busy = preparing.value || starting.value || stopping.value;
      const last = task !== "auto" || onLastStep();
      return h("footer", {
        class: ["ux-footer", "ux-workflow-footer", task === "auto"
          ? railCollapsed.value ? "ux-workflow-footer--rail-collapsed" : "ux-workflow-footer--with-rail" : ""],
        ref: attachWorkflowFooter,
        "aria-label": "配置流程操作栏",
      }, [h("div", { class: "ux-workflow-footer-inner" }, [
        h("div", { class: "ux-workflow-footer-info" }, [
          h("strong", { class: "ux-workflow-footer-step" }, task === "auto"
            ? `第 ${current + 1}/${steps.length} 步 · ${steps[current]?.label || "配置任务"}` : "消息跟进配置"),
          errors.value.length
          ? button(
              "还有 " + errors.value.length + " 项没填完，去填写",
              () => focusError(errors.value[0]),
              {
                class: "ux-validation-link",
                type: "warning",
                link: true,
                "aria-label": "定位到第一个未完成项",
              },
            )
          : h(
              "span",
              {
                class: draftSaveError.value ? "ux-error" : "ux-hint",
                role: "status",
              },
              running.value[task]
                ? "运行中，改动自下次运行生效"
                : queued.value[task]
                  ? "排队中，开始时用当时保存的条件"
                : draftSaveError.value ||
                    (draftSaveState.value.includes("保存中")
                      ? "草稿保存中…"
                      : "修改自动保留"),
            ),
          draftSaveError.value
            ? button("重试保存", () => save(false, task), { text: true }) : null,
        ]),
        h("div", { class: "ux-workflow-footer-actions" }, [
          task === "auto" && current > 0
            ? button("上一步", () => moveStep(-1), { size: "large", disabled: busy }) : null,
          last
            ? button(startLabel, () => begin(task), {
                class: "ux-workflow-primary", type: "primary", size: "large",
                loading: preparing.value || starting.value,
                disabled: running.value[task] || queued.value[task] || busy,
                title: running.value[task] || queued.value[task]
                  ? "本次任务仍在运行或排队；这里的修改仅对下次新任务生效"
                  : otherTaskBusy(task) ? "其他任务运行中，开始后会排队，轮到时自动运行" : undefined,
              })
            : button([h("span", "下一步"), h(ArrowRight, { class: "ux-workflow-next-icon", "aria-hidden": "true" })],
                () => moveStep(1), { class: "ux-workflow-primary", type: "primary", size: "large", disabled: busy,
                  "aria-label": "下一步", title: "下一步：" + steps[current + 1]?.label }),
        ]),
      ])]);
    }
    function onLastStep() {
      const steps = autoSteps().filter((s) => !s.skipped);
      return steps[steps.length - 1]?.id === currentStepId();
    }
    // another BOSS task holds the queue, so starting this one only queues it
    function otherTaskBusy(task) {
      return (
        taskStore.runningTasks.some(
          (t) => t.workerId in queuedTaskLabels && t.workerId !== workerIds[task],
        ) ||
        taskStore.taskQueue.some((t) => t.workerId !== workerIds[task])
      );
    }
    function emotionBubble(label) {
      return E(
        "ElPopover",
        { trigger: "click", width: 190, placement: "top" },
        {
          reference: () =>
            button("?", () => {}, {
              circle: true,
              size: "small",
              "aria-label": label,
            }),
          default: () => [
            h("p", "BOSS中的“期待回复”表情"),
            h("img", {
              src: "assets/look-forward-reply-emotion-yjNLsJac.gif",
              alt: "期待回复表情示意",
              width: 90,
              height: 90,
            }),
            hint("仅展示表情，不会发送。"),
          ],
        },
      );
    }
    function failureField(f) {
      return field(
        "AI生成失败时",
        inline([
          select(
            f,
            "fallback",
            [
              ["emotion", "改发“期待回复”表情"],
              ["stop", "停止整个跟进任务"],
            ],
            { "aria-label": "AI失败处理" },
          ),
          f.fallback === "emotion"
            ? emotionBubble("查看失败时发送的期待回复表情")
            : null,
        ]),
      );
    }
    function contextField(f) {
      return field(
        "AI参考多少条你发过的消息",
        number(f, "context", {
          min: 8,
          max: 20,
          precision: 0,
          "aria-label": "聊天上下文条数",
        }),
        "可选8—20条。AI会参考你最近发过的这些消息，避免重复发送相似内容。",
        false,
        "follow-context",
      );
    }
    function supplementalControls() {
      const f = follow.value;
      return [
        field(
          "补充消息发送方式",
          select(
            f,
            "opening",
            [
              ["fixed", "发送固定消息"],
              ["ai", "AI生成补充消息"],
            ],
            { "aria-label": "首次补充消息来源" },
          ),
        ),
        f.opening === "fixed"
          ? h("div", { class: "ux-field" }, [
              h("label", { for: "supplemental-text" }, [
                "补充消息内容",
                tip("不填就用软件自带的话术；不会改你BOSS账号里的默认招呼语。", "补充消息内容"),
              ]),
              input(f, "openingText", {
                id: "supplemental-text",
                type: "textarea",
                rows: 3,
                "aria-label": "补充消息内容",
                placeholder:
                  "例如：您好，我对这个岗位很感兴趣，希望进一步沟通。",
              }),
            ])
          : h("div", [
              alert(
                "运行时会将简历发送给你设置的AI服务商，请检查生成内容与隐私政策。",
              ),
              inline([
                button(
                  "设置AI模型",
                  () => {
                    navigate("settings");
                    settingTab.value = "ai";
                  },
                  { type: "primary", plain: true },
                ),
                button("查看 / 编辑简历", () =>
                  openLegacy("简历编辑", "/resumeEditor"),
                ),
                button("编辑补充消息提示词", () => openPrompt("open")),
                tip("按你的简历生成补充消息；生成失败时改发固定消息。", "AI补充消息"),
              ]),
            ]),
      ];
    }
    function followMessageHelp() {
      return E(
        "ElPopover",
        { trigger: "click", width: 340, placement: "top" },
        {
          reference: () =>
            button("?", () => {}, {
              circle: true,
              size: "small",
              "aria-label": "查看两类消息的发送区别",
            }),
          default: () => [
            h(
              "p",
              "软件会先忽略系统提示、自动提问和特定平台消息，再检查你发过的历史消息。",
            ),
            h("p", "没有可用历史消息：使用「首次补充消息」。"),
            h("p", "已有可用历史消息：使用「后续跟进消息」。"),
            h("p", "历史消息不只包含文字，也可能包含表情、图片等。"),
          ],
        },
      );
    }
    function followPage() {
      const f = follow.value,
        d = effective(),
        roleReady = d.categories.length || d.legacyPatterns?.categories;
      return [
        taskCurtain("follow"),
        heading("消息跟进", "只跟进对方已读但没回的会话，不会自动回复对方发来的消息。"),
        problems(errors.value),
        runPanel("follow"),
        card(
          "跟进哪些会话",
          [
            h("div", { class: "ux-form-row" }, [
              field(
                "查看最近几天的会话",
                number(f, "days", {
                  min: 0,
                  precision: 0,
                  "aria-label": "跟进天数",
                }),
                "0表示不限时间，会检查较早的会话，请留意联系范围。",
                false,
                "follow-days",
              ),
              field(
                "同一会话再次联系的最短间隔（分钟）",
                number(f, "interval", {
                  min: 3,
                  step: 0.5,
                  precision: 1,
                  "aria-label": "跟进间隔",
                }),
                "至少3分钟，另加0—4分钟随机等待；不控制不同招聘者之间的发送间隔。",
                false,
                "follow-interval",
              ),
            ]),
            validationArea("follow-categories", [
              check(f, "roleOnly", "只跟进这些职位分类的会话", {
                disabled: !roleReady && !f.roleOnly,
              }),
              requiredBadge("follow-categories"),
              inline([
                d.categories.length
                  ? explain([
                      "已设置 ",
                      metric(d.categories.length),
                      " 项：",
                      d.categories.slice(0, 3).join("、"),
                      d.categories.length > 3 ? " 等" : "",
                    ])
                  : hint(
                      roleReady
                        ? "沿用已保存的职位分类规则。"
                        : "先设置职位分类；关闭此项则不限职位分类。",
                    ),
                button(
                  "设置职位分类",
                  () => openFollowCondition("categories"),
                  {
                    plain: true,
                    size: "small",
                  },
                ),
                tip("只看会话对应岗位的职位分类；分类和找岗位共用，不会再查城市和薪资。"),
              ]),
            ]),
            validationArea("follow-excluded", [
              check(f, "exclude", "排除指定公司的会话"),
              inline([
                companySummary(d, "excluded"),
                button("设置排除公司", () => openCompanies("excluded"), {
                  plain: true,
                  size: "small",
                }),
                tip("和找岗位里“不看这些公司”用的是同一份名单。"),
              ]),
            ]),
          ],
          { id: "follow-conversations" },
        ),
        card(
          h("span", { class: "ux-title-with-help" }, [
            h("span", "消息内容"),
            followMessageHelp(),
          ]),
          [
            h(
              "div",
              { class: "ux-preference-group", id: "follow-supplemental" },
              [
                h("h3", ["首次补充消息", tip("还没有能用来跟进的聊天记录时，先发一段补充消息。", "首次补充消息")]),
                h("div", { class: "ux-message-form" }, supplementalControls()),
              ],
            ),
            h(
              "div",
              { class: "ux-preference-group", id: "follow-subsequent" },
              [
                h("h3", ["后续跟进消息", tip("已经有聊天记录、对方还没回时，再发一条跟进。", "后续跟进消息")]),
                h("div", { class: "ux-message-form" }, [
                  field(
                    "后续消息发送方式",
                    inline([
                      select(
                        f,
                        "source",
                        [
                          ["emotion", "发送“期待回复”表情"],
                          ["ai", "根据聊天内容生成（AI）"],
                        ],
                        { "aria-label": "后续跟进消息来源" },
                      ),
                      f.source === "emotion"
                        ? emotionBubble("查看期待回复表情")
                        : null,
                      f.source === "emotion"
                        ? tip("不用写消息，也不用设置AI。", "期待回复表情")
                        : null,
                    ]),
                  ),
                  f.source === "emotion"
                    ? null
                    : h("div", [
                        alert(
                          "运行时会调用你设置的AI服务，简历和选取的聊天内容将发送给该服务商。请检查生成内容与隐私政策。",
                        ),
                        inline([
                          button(
                            "设置AI模型",
                            () => {
                              navigate("settings");
                              settingTab.value = "ai";
                            },
                            { type: "primary", plain: true },
                          ),
                          button("查看 / 编辑简历", () =>
                            openLegacy("简历编辑", "/resumeEditor"),
                          ),
                          button("编辑后续跟进提示词", () =>
                            openPrompt("rechat"),
                          ),
                          tip("简历里只留必要的内容，不要放密码、联系方式这类敏感信息。"),
                        ]),
                      ]),
                  f.source === "ai"
                    ? h("div", { class: "ux-form-row" }, [
                        failureField(f),
                        contextField(f),
                      ])
                    : null,
                ]),
              ],
            ),
          ],
          { id: "follow-message-content" },
        ),
        curtainShown("follow") ? null : footer("follow"),
      ];
    }
    function openFollowCondition(key) {
      navigate("auto");
      R.nextTick(() => {
        const el = document.querySelector('[data-condition="' + key + '"]');
        el?.scrollIntoView({ block: "center" });
        el?.querySelector("input,textarea")?.focus();
      });
    }
    function tabBar(model, options, onChange) {
      return E(
        "ElTabs",
        { modelValue: model, "onUpdate:modelValue": onChange },
        options.map(([name, label]) => E("ElTabPane", { name, label })),
      );
    }
    function dataPage(library) {
      const tabs = library
        ? [
            ["jobs", "职位"],
            ["favorites", "收藏夹"],
            ["boss", "招聘者"],
            ["company", "公司"],
          ]
        : [
            ["chat", "已开聊"],
            ["skip", "已跳过 / 已标记"],
          ];
      const selected = library ? libraryTab.value : recordTab.value;
      const routes = {
        jobs: "JobLibrary",
        boss: "BossLibrary",
        company: "CompanyLibrary",
        favorites: "FavoriteJobs",
        chat: "StartChatRecord",
        skip: "MarkAsNotSuitRecord",
      };
      return [
        heading(
          library ? "资料库" : "求职记录",
          (library
            ? "各类数据分开保存，在这里切换查看。"
            : "这里是已开聊和已跳过的岗位，不含消息跟进的记录。") +
            (selected === "skip"
              ? "本地跳过不代表已经在BOSS上标记。"
              : selected === "favorites"
                ? "收藏夹里的职位会定时检查是否已关闭；在职位或记录列表里选中职位，点“收藏到…”就能收藏。"
                : "这些是本机保存的数据；岗位详情是保存时的内容，想看最新的请点“在BOSS查看”。"),
        ),
        tabBar(selected, tabs, (v) => {
          if (library) libraryTab.value = v;
          else recordTab.value = v;
        }),
        h("div", { class: "ux-data-panel", key: selected }, [
          legacyFrame("/main-layout/" + routes[selected], routes[selected]),
        ]),
      ];
    }
    async function openPrompt(kind) {
      promptKind.value = kind;
      promptText.value = await native.readPrompt(kind);
      modal.value = "prompt";
    }
    async function savePrompt() {
      if (!promptText.value.trim()) {
        R.message({ type: "error", message: "提示词不能为空" });
        return;
      }
      if (
        promptKind.value === "rechat" &&
        !promptText.value.includes("__REPLACE_REAL_RESUME_HERE__")
      ) {
        R.message({
          type: "error",
          message: "请保留简历占位符 __REPLACE_REAL_RESUME_HERE__",
        });
        return;
      }
      await native.savePrompt(promptKind.value, promptText.value);
      modal.value = "";
      R.message({ type: "success", message: "提示词已保存" });
    }
    async function ignoreAvailableUpdate() {
      const release = updateStore.availableNewRelease;
      if (!release) return;
      try {
        await updateStore.ignoreVersion(release.releaseVersion);
        R.message({ type: "success", message: "已忽略版本 " + release.releaseVersion });
      } catch (error) {
        R.message({ type: "error", message: "未能忽略此版本：" + error.message });
      }
    }
    async function setUpdateAutoCheck(enabled) {
      try {
        await updateStore.setAutoCheck(enabled);
        R.message({ type: "success", message: enabled ? "已开启自动检测更新" : "已关闭自动检测更新" });
      } catch (error) {
        R.message({ type: "error", message: "更新设置保存失败：" + error.message });
      }
    }
    async function checkUpdatesNow() {
      try {
        const release = await updateStore.checkUpdate(true);
        if (release === undefined) return;
        R.message({ type: release ? "success" : "info", message: release
          ? "发现新版本 " + release.releaseVersion : "当前没有可用的新版本" });
      } catch (error) {
        R.message({ type: "error", message: "检测更新失败：" + error.message });
      }
    }
    function updateSettingsCard() {
      const release = updateStore.availableNewRelease;
      return card("软件更新", [
        hint("当前版本：" + buildInfo.version),
        updateStore.error ? alert(updateStore.error, "error") : null,
        field("自动检测更新", E("ElSwitch", {
          modelValue: updateStore.settings.autoCheck,
          "onUpdate:modelValue": setUpdateAutoCheck,
          "aria-label": "自动检测更新",
          disabled: !updateStore.ready || updateStore.saving,
        }), "启动时及每30分钟自动检测。关闭后不再自动联网检测，仍可手动检测。"),
        inline([
          button("立即检测更新", checkUpdatesNow, { type: "primary", loading: updateStore.checking,
            disabled: !updateStore.ready || updateStore.saving }),
          !updateStore.ready ? button("重新读取设置", () => updateStore.loadSettings(), { plain: true }) : null,
        ]),
        release ? inline([
          h("span", "发现新版本：" + release.releaseVersion),
          button("查看更新", () => window.electron.ipcRenderer.send("open-external-link", release.releasePageUrl), { plain: true }),
          button("忽略此版本", ignoreAvailableUpdate, { plain: true, disabled: updateStore.saving }),
        ]) : null,
        updateStore.settings.ignoredVersions.length ? inline([
          hint("已忽略：" + updateStore.settings.ignoredVersions.join("、")),
          button("恢复已忽略版本的提示", async () => {
            try {
              await updateStore.restoreIgnoredVersions();
              R.message({ type: "success", message: "已恢复更新提示" });
            } catch (error) { R.message({ type: "error", message: "恢复失败：" + error.message }); }
          }, { plain: true, disabled: updateStore.saving }),
        ]) : null,
        tip("忽略只针对指定版本，更高版本仍会提示。手动检测可以查看已忽略的版本。"),
      ]);
    }
    function settingsPage() {
      const tab = { browser: "account", templates: "pace" }[settingTab.value] || settingTab.value;
      return [
        heading(
          "设置",
          "只有需要时再调整账号、浏览器和AI；普通开聊无需先配置AI。",
        ),
        tabBar(
          tab,
          [
            ["account", "账号与浏览器"],
            ["pace", "任务运行"],
            ["ai", "AI助手"],
            ["notify", "通知提醒"],
            ["data", "数据管理"],
            ["updates", "关于与更新"],
          ],
          (v) => {
            settingTab.value = v;
            if (v === "data") loadDataSettings();
            if (v === "pace") loadGlobalPace();
          },
        ),
        tab === "account"
          ? card("BOSS账号与登录", [
              alert(
                "BOSS直聘：" +
                  (loginStatusText[bossLogin.value.status] || "") +
                  (bossLogin.value.detail && bossLogin.value.status !== "valid"
                    ? "（" + bossLogin.value.detail + "）"
                    : ""),
                { valid: "success", unknown: "warning", checking: "info" }[
                  bossLogin.value.status
                ] || "error",
              ),
              h("div", { class: "ux-inline ux-account-actions" }, [
                button(
                  "编辑登录凭证",
                  () => openLegacy("编辑登录凭证", "/cookieAssistant"),
                  {
                    type: "primary",
                  },
                ),
                button(
                  "打开BOSS网站",
                  () =>
                    window.electron.ipcRenderer.invoke(
                      "open-site-with-boss-cookie",
                      {
                        url: "https://www.zhipin.com/web/geek/job",
                      },
                    ),
                  { plain: true, disabled: !browser.value },
                ),
                button("重新检测", checkLoginNow, {
                  plain: true,
                  loading: dataBusy.value === "login",
                }),
                tip("登录凭证很敏感，别把截图或日志发给别人。检测时会用它向BOSS直聘问一次账号信息，不会打开浏览器；打开软件和开始任务前也会自动检测。"),
              ]),
              !browser.value ? hint("打开BOSS网站前，请先配置浏览器。") : null,
            ])
          : null,
        tab === "account"
          ? card("浏览器", [
              alert(
                browser.value ? "浏览器已配置" : "浏览器未配置",
                browser.value ? "success" : "warning",
              ),
              field(
                "浏览器可执行文件路径",
                input(browserForm.value, "path", {
                  "aria-label": "浏览器可执行文件路径",
                  placeholder: "选择或输入浏览器 .exe 路径",
                  onBlur: () => validateBrowserPath(),
                }),
              ),
              browserError.value
                ? h(
                    "p",
                    { class: "ux-error", role: "alert" },
                    browserError.value,
                  )
                : null,
              inline([
                button(
                  "自动检测",
                  async () => {
                    browserBusy.value = true;
                    try {
                      const found =
                        await window.electron.ipcRenderer.invoke(
                          "ux-find-browser",
                        );
                      if (found) {
                        browserForm.value.path = found.executablePath;
                        browserError.value = "";
                        R.message({
                          type: "success",
                          message: "路径已填入，请保存配置",
                        });
                      } else
                        browserError.value =
                          "未检测到可用浏览器，请手动选择或下载。";
                    } catch (error) {
                      browserError.value = "自动检测失败：" + error.message;
                    } finally {
                      browserBusy.value = false;
                    }
                  },
                  { loading: browserBusy.value },
                ),
                button("手动选择", async () => {
                  const r = await window.electron.ipcRenderer.invoke(
                    "choose-file",
                    {
                      fileChooserConfig: { properties: ["openFile"] },
                    },
                  );
                  if (!r.canceled && r.filePaths?.length) {
                    browserForm.value.path = r.filePaths[0];
                    browserError.value = "";
                  }
                }),
                button(
                  "下载浏览器",
                  async () => {
                    browserBusy.value = true;
                    try {
                      browserForm.value.path =
                        await window.electron.ipcRenderer.invoke(
                          "ux-download-browser",
                        );
                      browserError.value = "";
                      R.message({
                        type: "success",
                        message: "下载完成，请保存配置",
                      });
                    } catch (error) {
                      if (!/CANCEL/i.test(error.message))
                        browserError.value = "下载失败，请重试或手动选择。";
                    } finally {
                      browserBusy.value = false;
                    }
                  },
                  { loading: browserBusy.value },
                ),
                button("保存浏览器配置", saveBrowser, {
                  type: "primary",
                  disabled: browserBusy.value,
                }),
                tip("找到浏览器文件不代表版本一定能用，开始任务时还会再检查。下载窗口里可以看进度、取消或失败重试。"),
              ]),
            ])
          : null,
        tab === "ai" ? aiSettings() : null,
        tab === "updates" ? updateSettingsCard() : null,
        ...(tab === "data" ? dataSettings() : []),
        tab === "pace"
          ? h(RunPolicySettings, { policy: globalPolicy.value, daily: dailyInfo.value, saving: paceSaving.value,
              onSave: savePolicy, onAcknowledgeDaily: acknowledgeDaily })
          : null,
        ...(tab === "pace" ? templateSettings() : []),
        tab === "notify"
          ? card("钉钉通知", [
              alert(
                dingtalkConfigured() ? "钉钉通知已开启" : "钉钉通知未开启",
                dingtalkConfigured() ? "success" : "info",
              ),
              field(
                "群机器人 AccessToken",
                input(dingtalkForm.value, "token", {
                  type: "password",
                  showPassword: true,
                  autocomplete: "off",
                  "aria-label": "钉钉群机器人 AccessToken",
                  placeholder: dingtalkConfigured()
                    ? "已保存（不显示），输入新的令牌可替换"
                    : "机器人 Webhook 地址，或其中 access_token= 后面的部分",
                }),
                "自动打招呼运行时，开聊记录和运行错误会每 2 分钟合并发送到该群。请勿使用公司内部群。令牌只保存在本机，界面不会读取。",
              ),
              inline([
                button("保存钉钉配置", () => saveDingtalk(false), {
                  type: "primary",
                  loading: dingtalkBusy.value,
                  disabled: !dingtalkForm.value.token.trim(),
                }),
                dingtalkConfigured()
                  ? button("关闭通知", () => saveDingtalk(true), {
                      plain: true,
                      disabled: dingtalkBusy.value,
                    })
                  : null,
                tip("改动自下次运行生效。"),
              ]),
            ])
          : null,
      ];
    }
    // ---- data folder & database backups ----
    const dataInfo = ref(null),
      backupInfo = ref(null),
      logInfo = ref(null),
      dataBusy = ref(""),
      dataTarget = ref(""),
      dataMode = ref("copy");
    const ipc = (channel, payload) =>
      window.electron.ipcRenderer.invoke(channel, payload).catch((error) => {
        throw new Error(
          String(error?.message ?? error).replace(
            /^Error invoking remote method '[^']*': (Error: )?/,
            "",
          ),
        );
      });
    let restoreNoticeShown = false;
    async function loadDataSettings() {
      const [location, backup, logs] = await Promise.all([
        ipc("data-location-info"),
        ipc("db-backup-info"),
        ipc("log-settings-info"),
      ]);
      dataInfo.value = location;
      backupInfo.value = backup;
      logInfo.value = logs;
      showRestoreNotice(backup.restoreResult);
    }
    // a restore is applied while the app restarts; say how it went once it is back
    function showRestoreNotice(restored) {
      if (restored && !restoreNoticeShown) {
        restoreNoticeShown = true;
        R.message({
          type: restored.ok ? "success" : "error",
          message: restored.ok
            ? "已从备份恢复数据库：" + restored.file.split(/[\\/]/).pop()
            : "恢复备份失败：" + (restored.error || "未知错误") + "，仍在使用原数据库",
          duration: 6000,
        });
      }
    }
    async function withDataBusy(key, fn) {
      if (dataBusy.value) return;
      dataBusy.value = key;
      try {
        return await fn();
      } catch (error) {
        R.message({ type: "error", message: error.message });
      } finally {
        dataBusy.value = "";
      }
    }
    const confirmBox = (text, title, confirmButtonText, { danger = false } = {}) =>
      ElMessageBox.confirm(text, title, {
        type: "warning",
        confirmButtonText,
        cancelButtonText: "取消",
        confirmButtonClass: danger ? "el-button--danger ggr-danger-confirm" : "",
      }).then(
        () => true,
        () => false,
      );
    // ---- BOSS login state: shown in the section rail, checked before a task starts ----
    const bossLogin = ref({ status: "checking", detail: "", checkedAt: 0 });
    const loginStatusText = {
      checking: "正在检测…",
      valid: "登录正常",
      invalid: "登录已失效",
      missing: "未登录",
      restricted: "BOSS限制了访问",
      unknown: "暂时无法确认",
    };
    async function refreshLoginStatus() {
      bossLogin.value = { ...bossLogin.value, status: "checking" };
      try {
        const result = await ipc("boss-login-status");
        bossLogin.value = { ...result, checkedAt: Date.now() };
      } catch (error) {
        bossLogin.value = {
          status: "unknown",
          detail: error.message,
          checkedAt: Date.now(),
        };
      }
      login.value = bossLogin.value.status !== "missing";
      return bossLogin.value;
    }
    // opens the BOSS login assistant; true once a login was saved and works
    async function loginWithAssistant() {
      try {
        await ipc("login-with-cookie-assistant");
      } catch {
        // closed without saving
        await refreshLoginStatus();
        return false;
      }
      try {
        await native.refresh();
      } catch {
        // the login check below reads the saved file itself
      }
      return (await refreshLoginStatus()).status === "valid";
    }
    async function goToLoginSetup() {
      settingTab.value = "account";
      await navigate("settings");
      return loginWithAssistant();
    }
    /**
     * Before a task starts: a missing or expired login takes the user to the login setup;
     * once it works again they come back here and the start continues.
     */
    async function ensureBossLogin(task) {
      const result = await refreshLoginStatus();
      if (result.status === "valid") return true;
      if (result.status === "restricted") {
        R.message({ type: "warning", message: result.detail + "；登录凭证已保留，请在BOSS完成验证或稍后重试。", duration: 7000 });
        return false;
      }
      if (result.status === "unknown") {
        R.message({
          type: "warning",
          message: "暂时无法确认登录状态（" + result.detail + "），任务运行时会再次确认。",
          duration: 5000,
        });
        return true;
      }
      R.message({
        type: "error",
        message:
          result.status === "missing"
            ? "还没有登录BOSS直聘，请先完成登录。"
            : "BOSS直聘登录已失效（" + result.detail + "），请重新登录。",
        duration: 5000,
      });
      const back = route.value;
      const ok = await goToLoginSetup();
      await navigate(task === "follow" ? "follow" : back === "settings" ? "auto" : back);
      if (ok) R.message({ type: "success", message: "登录成功，继续开始任务。" });
      return ok;
    }
    let browsing = false;
    async function browseBossSelf() {
      if (browsing) return;
      browsing = true;
      try {
        const ok = await ElMessageBox.confirm(
          "会打开一个已登录的BOSS直聘窗口，由你自己看岗位、聊天。你看过的岗位、发起的聊天和标记的不合适，都会记到资料库里。",
          "打开BOSS直聘自己逛？",
          { type: "info", confirmButtonText: "打开", cancelButtonText: "取消" },
        ).then(
          () => true,
          () => false,
        );
        if (!ok) return;
        const result = await refreshLoginStatus();
        if (result.status === "invalid" || result.status === "missing") {
          R.message({
            type: "error",
            message:
              result.status === "missing"
                ? "还没有登录BOSS直聘，请先完成登录。"
                : "BOSS直聘登录已失效，请重新登录。",
          });
          if (!(await goToLoginSetup())) return;
        }
        await ipc("open-site-with-boss-cookie", { url: "https://www.zhipin.com/" });
        R.message({
          type: "success",
          title: "已打开BOSS直聘",
          message: "你浏览过的职位、发起的开聊和标记的不合适都会记录到资料库。",
        });
      } catch (error) {
        R.message({ type: "error", message: "打开BOSS直聘失败：" + error.message });
      } finally {
        browsing = false;
      }
    }
    // ---- configuration template management (settings → 配置模板) ----
    const templateView = ref(null),
      templateImporting = ref(false);
    function templateFacts(sn = {}) {
      const list = (v) => (Array.isArray(v) && v.length ? v.join("、") : "");
      const collect = sn.runMode === "collect";
      const required = sn.requiredConditions || {};
      const sources = (sn.sourceList || [])
        .filter((x) => x.enabled)
        .map((x) => {
          const label = sourceInfo[x.type]?.[0] || x.type;
          const words = x.type === 'company' ? (x.children || []).filter(c => c.enabled).map(describeCompanySource) : (x.children || [])
            .filter((c) => c.enabled && hasSearchCriteria(c))
            .map((c) => describeSearchSource(c));
          return words.length ? `${label}（${words.join("、")}）` : label;
        });
      return [
        [
          "运行方式",
          collect
            ? sn.collectOnlyMatchingJobs === false
              ? "只收集（全部岗位）"
              : "只收集（符合条件的岗位）"
            : "自动打招呼",
        ],
        [
          "目标岗位",
          sn.regexMode
            ? "高级规则：" + (sn.regexTitle || "—")
            : list(sn.titles) || (sn.legacyPatterns?.titles ? "沿用原有条件" : "不限"),
        ],
        ["职位分类", list(sn.categories) || "不限"],
        ["岗位描述包含", list(sn.description) || "不限"],
        ["工作城市", list(sn.cities) || "不限"],
        [
          "期望薪资",
          sn.salary
            ? ((unit) =>
                sn.low != null && sn.high != null
                  ? `${sn.low} – ${sn.high} ${unit}`
                  : sn.low != null
                    ? `${sn.low} ${unit}以上`
                    : `${sn.high} ${unit}以下`)(({ month: "元/月", year: "万元/年", day: "元/天", hour: "元/小时" })[sn.unit] || "单位未选择")
            : "不限",
        ],
        ["求职类型", list(required.jobNatures) || "不限"],
        ["公司人数", required.companyScaleMin != null || required.companyScaleMax != null ? `${required.companyScaleMin ?? 0}–${required.companyScaleMax ?? "不限"}人` : "不限"],
        ["学历要求", list(required.degrees) || "不限"],
        ["必需行业", list(required.industries) || "不限"],
        ["融资阶段", list(required.financingStages) || "不限"],
        ["岗位/JD屏蔽词", list(required.excludedWords) || "无"],
        ["工作经验", list(sn.experience) || "不限"],
        ["只看公司", list(sn.companies) || "不限"],
        ["排除公司", list(sn.excluded) || (sn.legacyPatterns?.excluded ? "沿用原有规则" : "无")],
        ["招聘者活跃", sn.activity || "不限"],
        ["职位来源", sources.join("；") || "未选择"],
        ["组合预算", sn.platformMode === 2 ? "固定组合，按顺序全部查看" : `每个来源最多 ${filterCombinationLimit(sn.filterCombinationLimit)} 种，优先已选条件`],
        ...(rotationFact(sn) ? [["来源切换", rotationFact(sn)]] : []),
        ["默认处理方式", strategyLabel(sn.strategy)],
      ];
    }
    const fileDate = () => new Date().toISOString().slice(0, 10);
    async function exportTemplatesToFile(items, fileName) {
      if (!items.length) return;
      const result = await ipc("save-file-with-dialog", {
        defaultPath: fileName,
        filters: [{ name: "配置模板", extensions: ["json"] }],
        content: exportTemplates(items),
      });
      if (result?.canceled) return;
      R.message({
        type: "success",
        title: "已导出 " + items.length + " 个模板",
        message: result.filePath,
      });
      ipc("show-item-in-folder", result.filePath).catch(() => void 0);
    }
    function pickTextFile(accept) {
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = accept;
        input.onchange = () => resolve(input.files?.[0] || null);
        input.click();
      });
    }
    async function importTemplatesFromFile() {
      if (templateImporting.value) return;
      const file = await pickTextFile(".json,application/json");
      if (!file) return;
      templateImporting.value = true;
      try {
        const { templates: incoming, skipped } = parseTemplateFile(await file.text());
        if (!(await flushDraft())) throw new Error("当前草稿保存失败，请重试。");
        const items = clone(templates.value);
        const renamed = [];
        for (const t of incoming) {
          const name = uniqueName(
            t.name,
            items.map((x) => x.name),
          );
          if (name !== t.name) renamed.push(name);
          // fields a template from another version lacks take the current values
          const snapshot = keywordDraft({ ...templateSnapshot(), ...clone(t.snapshot) });
          snapshot.inherit = false;
          snapshot.inheritedFields = [];
          items.push({
            id:
              globalThis.crypto?.randomUUID?.() ||
              "template-" + Date.now() + "-" + Math.random().toString(36).slice(2),
            name,
            snapshot,
          });
        }
        if (!(await writeTemplateState(items, activeTemplate.value, templateBaseline.value)))
          return;
        templates.value = items;
        R.message({
          type: "success",
          title: "已导入 " + incoming.length + " 个模板",
          message:
            [
              renamed.length ? "重名的已改名为：" + renamed.join("、") : "",
              skipped ? skipped + " 个缺少名称或内容的模板未导入" : "",
            ]
              .filter(Boolean)
              .join("；") || "可在找岗位页的“配置模板”中选用。",
        });
      } catch (error) {
        R.message({ type: "error", title: "导入失败", message: error.message });
      } finally {
        templateImporting.value = false;
      }
    }
    async function deleteTemplateById(t) {
      if (running.value.auto) {
        R.message({ type: "warning", message: "找岗位任务运行中，停止后才能删除模板。" });
        return;
      }
      if (
        !(await confirmBox(
          `删除模板“${t.name}”？删除后可在提示中撤销。`,
          "删除配置模板",
          "删除",
          { danger: true },
        ))
      )
        return;
      await commitTemplate("delete", "", t.id);
    }
    function useTemplate(t) {
      if (running.value.auto) {
        R.message({ type: "warning", message: "找岗位任务运行中，停止后才能切换模板。" });
        return;
      }
      templateView.value = null;
      selectTemplate(t.id);
      navigate("auto");
    }
    // rows of the 配置模板 table; 状态 says which one is in use and which have unsaved edits
    function templateRows(items) {
      const modified = templateModified();
      return items.map((t, index) => {
        const facts = templateFacts(t.snapshot);
        const active = t.id === activeTemplate.value;
        const unsaved = Boolean(templateDrafts.value[t.id]) || (active && modified);
        return {
          id: t.id,
          order: index + 1,
          name: t.name,
          status: [active ? "使用中" : unsaved ? "" : "未使用", unsaved ? "有改动没保存" : ""]
            .filter(Boolean)
            .join("，"),
          runMode: facts[0][1],
          titles: facts[1][1],
          sources: facts[10][1],
        };
      });
    }
    function templateSettings() {
      const items = templates.value;
      const view = templateView.value;
      return [
        card(
          [
            "配置模板",
            tip(
              "模板存的是一整套找岗位配置：运行方式、职位筛选与来源、处理方式。这里可以查看、删除，也可以导出成文件备份，或者在另一台电脑上导入。",
              "配置模板",
            ),
          ],
          [
            inline([
              button("导入模板…", importTemplatesFromFile, {
                type: "primary",
                plain: true,
                loading: templateImporting.value,
              }),
              button(
                "导出全部",
                () => exportTemplatesToFile(items, `牛人快跑配置模板-${fileDate()}.json`),
                { plain: true, disabled: !items.length },
              ),
              tip("导出的文件只有配置条件，不含登录凭证、API密钥这些敏感信息。", "导出模板"),
            ]),
            // the same table as 资料库; the page sends the rows (templates live in its state)
            h("div", { class: "ux-data-panel ux-template-panel" }, [
              h(RunDataTable, {
                dataset: "configTemplates",
                emptyText: "还没有配置模板，可在找岗位页顶部把当前条件存成模板",
                columns: [
                  { key: "name", minWidth: 160 },
                  { key: "status", width: 190 },
                  { key: "runMode", width: 170 },
                  { key: "titles", minWidth: 160 },
                  { key: "sources", minWidth: 180 },
                ],
                statsPreset: runDataStatsPresets.configTemplates,
                context: { rows: templateRows(items) },
                ignoreJumps: true,
                actionsWidth: 220,
                class: "ux-native-data",
              }, {
                "cell-name": ({ row }) => h("strong", row.name),
                "cell-status": ({ row }) =>
                  h(
                    "span",
                    { class: "ux-template-status" },
                    row.status.split("，").map((part) =>
                      E(
                        "ElTag",
                        {
                          size: "small",
                          disableTransitions: true,
                          type: part === "使用中" ? "success" : part === "未使用" ? "info" : "warning",
                        },
                        () => part,
                      ),
                    ),
                  ),
                actions: ({ row }) => {
                  const t = items.find((it) => it.id === row.id);
                  if (!t) return null;
                  return h("span", { class: "ux-task-actions" }, [
                    button("查看", () => (templateView.value = t), {
                      link: true,
                      type: "primary",
                      size: "small",
                    }),
                    button("使用", () => useTemplate(t), {
                      link: true,
                      type: "primary",
                      size: "small",
                      disabled: t.id === activeTemplate.value,
                    }),
                    button(
                      "导出",
                      () => exportTemplatesToFile([t], `牛人快跑配置模板-${t.name}.json`),
                      { link: true, type: "primary", size: "small" },
                    ),
                    button("删除", () => deleteTemplateById(t), {
                      link: true,
                      type: "danger",
                      size: "small",
                    }),
                  ]);
                },
              }),
            ]),
          ],
          { class: "ux-card ux-data-card" },
        ),
        E(
          "ElDialog",
          {
            modelValue: Boolean(view),
            title: view ? "模板：" + view.name : "",
            width: "min(640px, calc(100vw - 48px))",
            appendToBody: true,
            "onUpdate:modelValue": (v) => {
              if (!v) templateView.value = null;
            },
          },
          {
            default: () =>
              view
                ? h(
                    "dl",
                    { class: "ux-template-facts" },
                    templateFacts(view.snapshot).flatMap(([label, value]) => [
                      h("dt", label),
                      h("dd", value),
                    ]),
                  )
                : null,
            footer: () =>
              view
                ? inline([
                    button("导出", () =>
                      exportTemplatesToFile([view], `牛人快跑配置模板-${view.name}.json`),
                    ),
                    button("使用这个模板", () => useTemplate(view), {
                      type: "primary",
                      disabled: view.id === activeTemplate.value,
                    }),
                  ])
                : null,
          },
        ),
      ];
    }
    // ---- release notes of the running version (click the version in the navigation) ----
    const releaseNotes = ref(null);
    function openReleaseNotes() {
      const version = buildInfo.version;
      const entry = releaseNotesByVersion[version];
      releaseNotes.value = {
        version,
        found: Boolean(entry),
        draft: Boolean(entry?.draft),
        publishedAt: entry?.date,
        blocks: parseMarkdown(entry?.notes || ""),
        htmlUrl: entry ? `${RELEASES_URL}/tag/${releaseTag(version)}` : RELEASES_URL,
      };
    }
    const openLink = (href) =>
      window.electron.ipcRenderer.send("open-external-link", href);
    function markdownInline(tokens) {
      return tokens.map((t) =>
        t.type === "strong"
          ? h("strong", t.text)
          : t.type === "code"
            ? h("code", t.text)
            : t.type === "link"
              ? h(
                  "a",
                  {
                    href: t.href,
                    onClick: (e) => {
                      e.preventDefault();
                      openLink(t.href);
                    },
                  },
                  t.text,
                )
              : t.text,
      );
    }
    function markdownBlocks(blocks) {
      return blocks.map((b) =>
        b.type === "h"
          ? h("h" + Math.min(6, b.level + 1), markdownInline(b.inline))
          : b.type === "ul"
            ? h(
                "ul",
                b.items.map((item) => h("li", markdownInline(item))),
              )
            : b.type === "hr"
              ? h("hr")
              : h("p", markdownInline(b.inline)),
      );
    }
    function releaseNotesDialog() {
      const notes = releaseNotes.value;
      return E(
        "ElDialog",
        {
          modelValue: Boolean(notes),
          title: notes ? `版本 ${notes.version} 更新内容` : "",
          width: "min(720px, calc(100vw - 48px))",
          appendToBody: true,
          class: "ux-release-dialog",
          "onUpdate:modelValue": (v) => {
            if (!v) releaseNotes.value = null;
          },
        },
        {
          default: () =>
            !notes
              ? null
              : !notes.found
                ? alert(
                    "这个版本没有内置的更新说明，可能是开发版或尚未发布的版本。",
                    "info",
                  )
                : h("div", { class: "ux-release-notes" }, [
                        notes.draft
                          ? alert("这份更新说明是自动整理的草稿，内容可能不完整。", "warning")
                          : null,
                        notes.publishedAt
                          ? hint(
                              "发布于 " +
                                new Date(notes.publishedAt).toLocaleString("zh-CN"),
                            )
                          : null,
                        ...markdownBlocks(notes.blocks),
                      ]),
          footer: () =>
            notes
              ? inline([
                  button("在 GitHub 查看", () => openLink(notes.htmlUrl), { plain: true }),
                  button("关闭", () => (releaseNotes.value = null), { type: "primary" }),
                ])
              : null,
        },
      );
    }
    async function loadGlobalPace() {
      try {
        const policy = normalizeRunPolicy(await ipc("run-policy-info"));
        globalPolicy.value = policy;
        const conf = policyRunConfig(policy);
        const pace = { pause: policy.rest.enabled, workMinutes: policy.rest.workMinutes, minutes: policy.rest.restMinutes, actions: 100,
          jobListLoadWaitSeconds: conf.jobListLoadWaitSeconds, jobDetailViewWaitSeconds: conf.jobDetailViewWaitSeconds };
        globalPace.value = pace;
        // an open settings form keeps its unsaved edits
        if (!paceForm.value || route.value !== "settings" || settingTab.value !== "pace")
          paceForm.value = clone(pace);
        return true;
      } catch (error) {
        R.message({ type: "error", message: "读取运行偏好失败：" + error.message });
        return false;
      }
    }
    async function savePolicy(value) {
      paceSaving.value = true;
      try {
        await ipc("run-policy-save", normalizeRunPolicy(value));
        await loadGlobalPace();
        R.message({ type: "success", message: "设置已保存" });
      } catch (error) { R.message({ type: "error", message: "保存失败：" + error.message }); }
      finally { paceSaving.value = false; }
    }
    async function loadDailyQuota(silent = false) {
      try { dailyInfo.value = await ipc("daily-quota-info"); return dailyInfo.value; }
      catch (error) { if (!silent) R.message({ type: "error", message: error.message }); return null; }
    }
    async function addTodayQuota(continueAfter) {
      const info = await loadDailyQuota();
      if (!info?.available) { R.message({ type: "warning", message: info?.detail || "请先验证当前账号。" }); return; }
      const originalAccount = pausedAutoRun()?.runState?.accountId;
      if (continueAfter && originalAccount && info.accountId !== originalAccount) {
        R.message({ type: "warning", message: "当前账号与原任务不同，请切回原账号后再追加并继续。" }); return;
      }
      if (info.platformExhausted || info.pendingCount) {
        R.message({ type: "warning", message: info.platformExhausted ? "平台今日额度已用尽，追加软件目标不能恢复平台额度。" : "有一次发送结果待核对，不能直接追加后重发。" }); return;
      }
      if (continueAfter && info.remaining > 0) return resumeTask(true);
      const headroom = Math.max(0, ACCOUNT_DAILY_CHAT_LIMIT - Math.max(info.limit, info.confirmed));
      if (!headroom) { R.message({ type: "warning", message: "已达到该账号今日150人的软件保护上限，请查看结果，明日再运行。" }); return; }
      try {
        const result = await ElMessageBox.prompt(`本软件今日已确认打招呼${info.confirmed}人，最多再追加${headroom}人。仅今天生效；手机沟通无法计入，平台可能提前用尽额度。`, "今天再自动打招呼多少人？", {
          inputValue: String(Math.min(10, headroom)), inputType: "number",
          inputValidator: value => Number.isSafeInteger(Number(value)) && Number(value) >= 1 && Number(value) <= headroom || `请输入1—${headroom}之间的整数`,
          confirmButtonText: continueAfter ? "追加并继续原任务" : "确认追加今日数量", cancelButtonText: "取消", closeOnClickModal: false,
        });
        dailyInfo.value = await ipc("daily-quota-add", { amount: Number(result.value), accountId: info.accountId, day: info.day });
        if (continueAfter) await resumeTask(true);
        else R.message({ type: "success", message: "已仅为今天追加数量，长期默认值不变。" });
      } catch (error) { if (error !== "cancel" && error !== "close") R.message({ type: "error", message: error.message || "追加未完成" }); }
    }
    async function acknowledgeDaily() {
      const info = await loadDailyQuota();
      if (!info?.available) { R.message({ type: "warning", message: info?.detail || "暂时无法读取待确认记录，请先检查BOSS登录。" }); return; }
      if (!info.pendingCount) { R.message({ type: "info", message: "当前账号今日没有待处理的发送记录。若原任务仍提示待核对，请结束原任务后重新开始。" }); return; }
      if (!(await confirmBox(`请先在BOSS会话核对上次发送。确认后将${info.pendingCount}次待确认发送按已使用人数计入今天，避免超额；不会重发，也不会恢复原任务。已有记录保留。`, "核对待确认发送", "已核对，计入今日已用"))) return;
      try {
        dailyInfo.value = await ipc("daily-quota-acknowledge", { accountId: info.accountId, day: info.day, pendingCount: info.pendingCount });
        R.message({ type: "success", message: "已保守计入今日已用人数；请结束原任务后按需新建。" });
      } catch (error) { R.message({ type: "error", message: error.message }); }
    }
    async function saveGlobalPace() {
      const p = paceForm.value;
      if (
        p.pause &&
        (!Number.isInteger(p.actions) || p.actions < 1 || !Number.isFinite(p.minutes) || p.minutes < 0)
      ) {
        R.message({
          type: "error",
          message: "休息前操作次数须为正整数，休息时长不能留空或小于0。",
        });
        return;
      }
      paceSaving.value = true;
      try {
        globalPace.value = await ipc("run-pace-save", clone(p));
        paceForm.value = clone(globalPace.value);
        R.message({ type: "success", message: "运行节奏已保存，改动自下次运行生效。" });
      } catch (error) {
        R.message({ type: "error", message: "保存失败：" + error.message });
      } finally {
        paceSaving.value = false;
      }
    }
    async function checkLoginNow() {
      await withDataBusy("login", async () => {
        const result = await refreshLoginStatus();
        R.message({
          type:
            result.status === "valid"
              ? "success"
              : ["unknown", "restricted"].includes(result.status)
                ? "warning"
                : "error",
          message:
            result.status === "valid"
              ? "BOSS直聘登录状态正常"
              : result.status === "missing"
                ? "本机没有保存登录凭证"
                : result.status === "invalid"
                  ? "登录凭证已失效：" + result.detail + "，请重新登录"
                  : result.status === "restricted"
                    ? "BOSS限制了访问：" + result.detail + "；登录凭证已保留"
                  : "暂时无法确认：" + result.detail,
          duration: 5000,
        });
      });
    }
    async function chooseDataTarget() {
      const dir = await ipc("choose-directory", {
        title: "选择新的数据目录",
        defaultPath: dataInfo.value?.current,
      });
      if (dir) dataTarget.value = dir;
    }
    async function applyDataLocation() {
      const target = dataTarget.value;
      if (!target) return;
      const copy = dataMode.value === "copy";
      if (
        !(await confirmBox(
          (copy
            ? `将把当前数据复制到“${target}”，`
            : `将直接使用“${target}”中已有的数据，`) +
            "完成后软件会自动重启。原目录中的文件会保留，确认新目录无误后可自行删除。",
          "更换数据目录",
          "更换并重启",
        ))
      )
        return;
      await withDataBusy("location", async () => {
        await ipc("data-location-change", { targetDir: target, mode: dataMode.value });
        R.message({ type: "success", message: "数据目录已更换，正在重启…" });
        await flushDraft();
        await ipc("app-relaunch");
      });
    }
    async function saveBackupSettings(patch) {
      await withDataBusy("settings", async () => {
        const settings = await ipc("db-backup-save-settings", {
          ...backupInfo.value.settings,
          ...patch,
        });
        backupInfo.value = { ...backupInfo.value, settings };
        backupInfo.value = await ipc("db-backup-info");
      });
    }
    async function saveLogSettings(patch) {
      await withDataBusy("log", async () => {
        const settings = await ipc("log-settings-save", {
          ...logInfo.value.settings,
          ...patch,
        });
        logInfo.value = { ...logInfo.value, settings };
      });
    }
    function logCard() {
      const info = logInfo.value;
      if (!info) return null;
      const st = info.settings;
      return card(
        "运行日志",
        [
          h("div", { class: "ux-inline ux-backup-switch" }, [
            E("ElSwitch", {
              modelValue: st.enabled,
              loading: dataBusy.value === "log",
              "aria-label": "保存运行日志",
              "onUpdate:modelValue": (v) => saveLogSettings({ enabled: Boolean(v) }),
            }),
            h("span", st.enabled ? "正在保存运行日志" : "不保存运行日志"),
          ]),
          field(
            "记录级别",
            E(
              "ElSelect",
              {
                modelValue: st.level,
                disabled: !st.enabled,
                "aria-label": "日志记录级别",
                "onUpdate:modelValue": (v) => saveLogSettings({ level: v }),
              },
              () =>
                info.levels.map((l) => E("ElOption", { value: l.value, label: l.label })),
            ),
            "只保存所选级别及更严重的记录：跟踪 < 调试 < 信息 < 警告 < 错误。排查问题时可临时调到“调试”，日志会明显变多。",
          ),
          field(
            "保存时长",
            h("div", { class: "ux-inline" }, [
              E("ElInputNumber", {
                modelValue: st.retentionDays,
                min: info.retentionRange[0],
                max: info.retentionRange[1],
                step: 1,
                stepStrictly: true,
                disabled: !st.enabled,
                controlsPosition: "right",
                "aria-label": "日志保存天数",
                "onUpdate:modelValue": (v) =>
                  v && v !== st.retentionDays && saveLogSettings({ retentionDays: v }),
              }),
              h("span", { class: "ux-hint" }, "天"),
            ]),
            "超过时长的日志文件会自动删除，默认保存一周。",
          ),
          field(
            "日志目录",
            pathInput(info.dir, {
              ariaLabel: "日志目录",
              buttons: [button("打开", () => ipc("open-folder", info.dir))],
            }),
            "每天一个文件。修改后几秒内对所有正在运行的任务生效。日志可能包含职位、公司和聊天内容，分享前请检查。",
            true,
          ),
        ],
        { class: "ux-card ux-data-card" },
      );
    }
    async function chooseBackupDir() {
      const dir = await ipc("choose-directory", {
        title: "选择备份目录",
        defaultPath: backupInfo.value?.dir,
      });
      if (dir) await saveBackupSettings({ dir });
    }
    async function runBackupNow() {
      await withDataBusy("backup", async () => {
        const result = await ipc("db-backup-run");
        R.message({
          type: result.ok ? "success" : "error",
          message: result.ok
            ? "备份完成：" + result.name
            : "备份失败：" + result.error,
        });
        backupInfo.value = await ipc("db-backup-info");
      });
    }
    async function restoreBackup(item) {
      if (
        !(await confirmBox(
          `将用备份“${item.name}”（${clockTime(item.modifiedAt)}）替换当前数据库，软件会自动重启。` +
            "当前数据库会先另存为 public-before-restore-*.db 放在备份目录中。",
          "从备份恢复",
          "恢复并重启",
          { danger: true },
        ))
      )
        return;
      await withDataBusy("restore", async () => {
        await flushDraft();
        await ipc("db-backup-restore", { name: item.name });
        R.message({ type: "success", message: "正在重启并恢复备份…" });
      });
    }
    const fileSize = (n) =>
      n >= 1024 * 1024
        ? (n / 1024 / 1024).toFixed(1) + " MB"
        : Math.max(1, Math.round(n / 1024)) + " KB";
    const intervalLabel = (hours) =>
      ({ 24: "每天", 72: "每 3 天", 168: "每周" })[hours] || `每 ${hours} 小时`;
    // a directory as a read-only input group: the path (cut off with … when long, full path on
    // hover), an optional label in front and the buttons that act on it at the end
    const pathInput = (value, { label, placeholder = "尚未选择", buttons = [], ariaLabel } = {}) =>
      E(
        "ElInput",
        {
          modelValue: value || "",
          readonly: true,
          placeholder,
          title: value || "",
          class: "ux-path-input",
          "aria-label": ariaLabel,
        },
        {
          ...(label ? { prepend: () => label } : {}),
          ...(buttons.length ? { append: () => buttons } : {}),
        },
      );
    function dataSettings() {
      const loc = dataInfo.value,
        backup = backupInfo.value;
      if (!loc || !backup) return [card("数据与备份", [hint("正在读取…")])];
      const st = backup.settings;
      const busy = (key) => dataBusy.value === key;
      const last = backup.lastRun;
      return [
        card("数据保存位置", [
          loc.fallbackFrom
            ? alert(
                `设置的数据目录“${loc.fallbackFrom}”当前不可用（可能是移动硬盘未连接），本次临时使用默认目录。连接后重启即可恢复。`,
                "warning",
              )
            : null,
          field(
            "当前数据目录",
            pathInput(loc.current, {
              label: loc.isDefault ? "默认" : "自定义",
              ariaLabel: "当前数据目录",
              buttons: [button("打开", () => ipc("open-folder", loc.current))],
            }),
            "保存数据库（职位、开聊记录、收藏等）、BOSS登录凭证和运行缓存。配置文件不在此目录中。",
            true,
          ),
          field(
            "更换到",
            h("div", { class: "ux-data-target" }, [
              h("div", { class: "ux-path-row" }, [
                pathInput(dataTarget.value, {
                  ariaLabel: "新的数据目录",
                  placeholder: "点右边“选择文件夹”",
                  buttons: [button("选择文件夹…", chooseDataTarget)],
                }),
                !loc.isDefault || loc.fallbackFrom
                  ? button(
                      "使用默认目录",
                      () => (dataTarget.value = loc.defaultPath),
                      { link: true, type: "primary", size: "small" },
                    )
                  : null,
              ]),
              E(
                "ElRadioGroup",
                {
                  modelValue: dataMode.value,
                  "onUpdate:modelValue": (v) => (dataMode.value = v),
                  "aria-label": "更换方式",
                },
                () => [
                  E("ElRadio", { value: "copy" }, () => "复制当前数据到新目录"),
                  E("ElRadio", { value: "use-existing" }, () => "使用新目录中已有的数据"),
                ],
              ),
              inline([
                button("更换并重启", applyDataLocation, {
                  type: "primary",
                  disabled: !dataTarget.value,
                  loading: busy("location"),
                }),
              ]),
            ]),
            "默认目录：" +
              loc.defaultPath +
              "。更换前请先停止正在运行或排队的任务；原目录中的文件会保留。",
            true,
          ),
        ], { class: "ux-card ux-data-card" }),
        card("数据库备份", [
          h("div", { class: "ux-inline ux-backup-switch" }, [
            E("ElSwitch", {
              modelValue: st.enabled,
              loading: busy("settings"),
              "aria-label": "定期备份数据库",
              "onUpdate:modelValue": (v) => saveBackupSettings({ enabled: Boolean(v) }),
            }),
            h("span", st.enabled ? "已开启定期备份" : "未开启定期备份"),
          ]),
          h("div", { class: "ux-form-row" }, [
            field(
              "备份周期",
              E(
                "ElSelect",
                {
                  modelValue: st.intervalHours,
                  disabled: !st.enabled,
                  "aria-label": "备份周期",
                  "onUpdate:modelValue": (v) => saveBackupSettings({ intervalHours: v }),
                },
                () =>
                  backup.intervalOptions.map((hours) =>
                    E("ElOption", { value: hours, label: intervalLabel(hours) }),
                  ),
              ),
              "软件运行期间按周期备份；关闭期间到期的备份会在下次启动约 2 分钟后补做。",
            ),
            field(
              "备份方式",
              h("div", [
                E(
                  "ElRadioGroup",
                  {
                    modelValue: st.mode,
                    "aria-label": "备份方式",
                    "onUpdate:modelValue": (v) => saveBackupSettings({ mode: v }),
                  },
                  () => [
                    E("ElRadio", { value: "rotate" }, () => "保留多份"),
                    E("ElRadio", { value: "overwrite" }, () => "只保留最新一份"),
                  ],
                ),
                st.mode === "rotate"
                  ? h("div", { class: "ux-inline" }, [
                      h("span", { class: "ux-hint" }, "最多保留"),
                      E("ElInputNumber", {
                        modelValue: st.keep,
                        min: backup.keepRange[0],
                        max: backup.keepRange[1],
                        size: "small",
                        controlsPosition: "right",
                        "aria-label": "最多保留份数",
                        "onUpdate:modelValue": (v) =>
                          v && v !== st.keep && saveBackupSettings({ keep: v }),
                      }),
                      h("span", { class: "ux-hint" }, "份，更早的自动删除"),
                    ])
                  : null,
              ]),
              st.mode === "rotate"
                ? "每次备份生成一个带时间的新文件。"
                : "每次备份覆盖上一次的 public-latest.db，占用空间最少。",
            ),
          ]),
          field(
            "备份目录",
            h("div", { class: "ux-path-row" }, [
              pathInput(backup.dir, {
                label: st.dir ? "自定义" : "默认",
                ariaLabel: "备份目录",
                buttons: [
                  button("更改…", chooseBackupDir),
                  button("打开", () => ipc("open-folder", backup.dir)),
                ],
              }),
              st.dir
                ? button("使用默认目录", () => saveBackupSettings({ dir: "" }), {
                    link: true,
                    type: "primary",
                    size: "small",
                  })
                : null,
            ]),
            "默认在数据目录下的 backups 文件夹；建议放到另一块硬盘或同步盘中。",
            true,
          ),
          inline([
            button("立即备份", runBackupNow, {
              type: "primary",
              plain: true,
              loading: busy("backup"),
            }),
            hint(
              last
                ? (last.ok
                    ? `上次备份：${clockTime(last.at)}，${last.name}（${fileSize(last.size)}）`
                    : `上次备份失败（${clockTime(last.at)}）：${last.error}`) +
                    (last.trigger === "schedule" ? "，定期备份" : "")
                : "还没有备份过。",
            ),
          ]),
          backup.backups.length
            ? h(
                "ul",
                { class: "ux-task-list ux-backup-list" },
                backup.backups.slice(0, 10).map((item) =>
                  h("li", { class: "ux-task-row" }, [
                    h("strong", item.name),
                    h(
                      "span",
                      { class: "ux-hint" },
                      clockTime(item.modifiedAt) + "，" + fileSize(item.size),
                    ),
                    h("span", { class: "ux-task-actions" }, [
                      button("恢复", () => restoreBackup(item), {
                        link: true,
                        type: "danger",
                        disabled: Boolean(dataBusy.value),
                      }),
                    ]),
                  ]),
                ),
              )
            : null,
          backup.backups.length > 10
            ? hint(`另有 ${backup.backups.length - 10} 个更早的备份，可在备份目录中查看。`)
            : null,
        ], { class: "ux-card ux-data-card" }),
        logCard(),
      ];
    }
    function dingtalkConfigured() {
      return Boolean(
        native.state().config["dingtalk.json"]?.hasGroupRobotAccessToken,
      );
    }
    async function saveDingtalk(clear) {
      let token = clear ? "" : dingtalkForm.value.token.trim();
      // accept a pasted webhook URL as well as the bare token
      const fromUrl = /access_token=([^&\s]+)/.exec(token);
      if (fromUrl) token = fromUrl[1];
      dingtalkBusy.value = true;
      try {
        await native.saveDingtalk({ token, clear });
        // the token leaves the page once saved
        dingtalkForm.value.token = "";
        R.message({
          type: "success",
          message: clear ? "钉钉通知已关闭" : "钉钉通知已保存",
        });
      } catch (error) {
        R.message({ type: "error", message: "保存失败：" + error.message });
      } finally {
        dingtalkBusy.value = false;
      }
    }
    async function validateBrowserPath() {
      const path = browserForm.value.path.trim();
      browserError.value = !path
        ? "请选择或填写浏览器路径。"
        : (
            await window.electron.ipcRenderer.invoke(
              "check-executable-file",
              path,
            )
          )?.message || "";
      return !browserError.value;
    }
    async function saveBrowser() {
      if (!(await validateBrowserPath())) return;
      await window.electron.ipcRenderer.invoke("ux-save-browser", {
        executablePath: browserForm.value.path.trim(),
        browser: "chrome",
      });
      browser.value = true;
      R.message({ type: "success", message: "浏览器配置已保存" });
    }
    // request settings are edited once (on the primary) and apply to both models
    function syncRequestSettings() {
      const [primary, backup] = modelForm.value;
      for (const key of Object.keys(AI_REQUEST_DEFAULTS)) backup[key] = primary[key];
    }
    async function saveModels() {
      syncRequestSettings();
      const err = validModelList(modelForm.value);
      if (err) {
        R.message({ type: "error", message: err });
        return false;
      }
      if (modelBusy.value) return false;
      modelBusy.value = true;
      try {
        const result = await native.saveModels(modelForm.value);
        // typed keys leave the page once saved; only "has a key" comes back
        modelForm.value = formModels(result.models);
        modelDirty.value = false;
        R.message({
          type: "success",
          message: result?.legacyBackedUp
            ? "已保存，旧配置已安全备份"
            : "模型配置已保存",
        });
        return true;
      } catch (error) {
        R.message({ type: "error", message: "AI配置未保存：" + error.message });
        return false;
      } finally {
        modelBusy.value = false;
      }
    }

    async function loadModelList(m, role, force = false) {
      const url = String(m.providerCompleteApiUrl || "").trim();
      // a typed key and the saved key may list different models
      const source = url + "|" + (m.providerApiSecret ? "typed" : "saved");
      if (!url || modelListLoading.value[role]) return;
      if (!force && modelLists.value[role]?.source === source) return;
      modelListLoading.value = { ...modelListLoading.value, [role]: true };
      modelListError.value = { ...modelListError.value, [role]: "" };
      try {
        const ids = await native.listModels(clone(m));
        modelLists.value = { ...modelLists.value, [role]: { source, ids } };
      } catch (error) {
        modelListError.value = {
          ...modelListError.value,
          [role]: String(error.message || error).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            "",
          ),
        };
      } finally {
        modelListLoading.value = { ...modelListLoading.value, [role]: false };
      }
    }
    async function testModels() {
      syncRequestSettings();
      const error = validModelList(modelForm.value);
      if (error) {
        R.message({ type: "error", message: error });
        return;
      }
      if (modelTesting.value || modelBusy.value) return;
      modelTesting.value = true;
      modelResults.value = [];
      try {
        modelResults.value = await native.testModels(clone(modelForm.value));
      } catch (error) {
        R.message({ type: "error", message: "测试未完成：" + error.message });
      } finally {
        modelTesting.value = false;
      }
    }
    function aiActions() {
      return h(
        "div",
        { class: "ux-settings-actions", role: "group", "aria-label": "AI配置操作" },
        [
          button("保存AI配置", saveModels, {
            type: "primary", loading: modelBusy.value, disabled: modelTesting.value || !modelDirty.value,
          }),
          button("测试连接", testModels, { loading: modelTesting.value, disabled: modelBusy.value }),
          button("清空表单", () => {
            modelForm.value = formModels([]); modelDirty.value = true; modelResults.value = [];
          }, { text: true, disabled: modelBusy.value || modelTesting.value }),
            h(
              "span",
              { class: "ux-hint ux-save-status", role: "status" },
              modelTesting.value
                ? "测试中…"
                : modelBusy.value ? "保存中…"
                : modelDirty.value
                  ? "未保存"
                  : "已保存",
            ),
        ],
      );
    }
    function aiSettings() {
      const locked = modelBusy.value || modelTesting.value;
      const modelEditor = (m, index) => {
        const role = index === 0 ? "primary" : "backup";
        const id = (key) => "ai-" + role + "-" + key;
        return h(
          "section",
          { class: "ux-ai-model", key: role, "data-model-role": role },
          [
            h("h3", index === 0 ? "首选模型" : "备用模型"),
            field(
              "服务商预设",
              E(
                "ElSelect",
                {
                  id: id("preset"),
                  modelValue: m.preset || "custom",
                  disabled: locked,
                  "aria-label": "厂商配置模板 " + index,
                  "onUpdate:modelValue": (value) => {
                    m.preset = value;
                    const samples = {
                      deepseek: [
                        "deepseek-v4-pro",
                        "https://api.deepseek.com/v1",
                      ],
                      volcano: [
                        "deepseek-v3-250324",
                        "https://ark.cn-beijing.volces.com/api/v3",
                      ],
                      aliyun: [
                        "deepseek-v3",
                        "https://dashscope.aliyuncs.com/compatible-mode/v1",
                      ],
                      local: ["qwen2.5:7b", "http://127.0.0.1:11434/v1"],
                    };
                    if (samples[value])
                      [m.model, m.providerCompleteApiUrl] = samples[value];
                    changed();
                  },
                },
                [
                  ["custom", "自定义"],
                  ["deepseek", "DeepSeek"],
                  ["volcano", "火山引擎"],
                  ["aliyun", "阿里云百炼"],
                  ["local", "本地 Ollama"],
                ].map(([value, label]) => E("ElOption", { value, label })),
              ),
              "",
              false,
              id("preset"),
            ),
            field(
              "模型名称",
              inline([
                E(
                  "ElSelect",
                  {
                    id: id("model"),
                    modelValue: m.model,
                    filterable: true,
                    allowCreate: true,
                    defaultFirstOption: true,
                    placeholder: "选择或输入模型名称",
                    loading: Boolean(modelListLoading.value[role]),
                    disabled: locked,
                    "aria-label": "模型名称 " + index,
                    "onUpdate:modelValue": (value) => update(m, "model", value),
                    onVisibleChange: (open) => open && loadModelList(m, role),
                  },
                  [
                    ...new Set([
                      ...(m.model ? [m.model] : []),
                      ...(modelLists.value[role]?.ids || []),
                    ]),
                  ].map((value) => E("ElOption", { value, label: value })),
                ),
                button("获取列表", () => loadModelList(m, role, true), {
                  plain: true,
                  size: "small",
                  loading: Boolean(modelListLoading.value[role]),
                  disabled: locked,
                  "aria-label": "获取模型列表 " + index,
                }),
              ]),
              modelListError.value[role]
                ? "获取模型列表失败：" +
                    modelListError.value[role] +
                    "。可以直接输入模型名称。"
                : "展开时自动从接口获取可用模型，也可以直接输入。",
              false,
              id("model"),
            ),
            field(
              "接口地址",
              input(m, "providerCompleteApiUrl", {
                id: id("url"),
                "aria-label": "接口地址 " + index,
                placeholder: "https://…/v1",
                disabled: locked,
              }),
              "兼容 OpenAI 接口。",
              false,
              id("url"),
            ),
            field(
              "API密钥",
              input(m, "providerApiSecret", {
                id: id("key"),
                type: "password",
                showPassword: true,
                autocomplete: "off",
                "aria-label": "API密钥 " + index,
                placeholder: m.hasProviderApiSecret
                  ? "已保存（不显示），留空则保持不变"
                  : "",
                disabled: locked,
              }),
              m.hasProviderApiSecret
                ? "密钥只保存在本机，界面不会读取；更换接口地址后需重新填写。"
                : "密钥保存在本机。",
              false,
              id("key"),
            ),
          ],
        );
      };
      return card(
        [
          "AI模型配置",
          tip("只有选了AI生成消息才会用到。测试时只发一条简单请求，不带简历。", "AI模型配置"),
        ],
        [
          initial.config["llm.json"].length > 2 && modelDirty.value
            ? hint("旧配置超过2个，保存时将安全备份。")
            : null,
          initial.draftSecretOmitted
            ? hint("上次未保存的密钥需重新填写。")
            : null,
          modelEditor(modelForm.value[0], 0),
          h("div", { class: "ux-ai-backup" }, [
            withTip(
              check(modelForm.value[1], "enabled", "启用备用模型", {
                disabled: locked,
              }),
              "首选模型出错时，改用备用模型。",
            ),
            modelForm.value[1].enabled
              ? modelEditor(modelForm.value[1], 1)
              : null,
          ]),
          h("section", { class: "ux-ai-model", "data-model-role": "request" }, [
            h("h3", ["请求设置", tip("对首选和备用模型都生效。", "请求设置")]),
            h("div", { class: "ux-rhythm-line" }, [
              h("span", "请求超时"),
              number(modelForm.value[0], "requestTimeoutSeconds", {
                min: AI_TIMEOUT_SECONDS_RANGE[0],
                max: AI_TIMEOUT_SECONDS_RANGE[1],
                step: 10,
                disabled: locked,
                "aria-label": "AI请求超时秒数",
              }),
              h("span", "秒"),
            ]),
            h("div", { class: "ux-rhythm-line" }, [
              h("span", "失败后重试"),
              number(modelForm.value[0], "maxRetries", {
                min: AI_MAX_RETRIES_RANGE[0],
                max: AI_MAX_RETRIES_RANGE[1],
                disabled: locked,
                "aria-label": "AI请求失败重试次数",
              }),
              h("span", "次"),
              tip(
                `默认超时 ${AI_REQUEST_DEFAULTS.requestTimeoutSeconds} 秒、重试 ${AI_REQUEST_DEFAULTS.maxRetries} 次；超时、限流和服务端错误会自动重试，“测试连接”不重试。`,
              ),
            ]),
            withTip(
              check(modelForm.value[0], "thinkingEnabled", "开启思考模式", {
                disabled: locked,
              }),
              "DeepSeek、火山引擎按此开关切换；阿里云百炼的接口只支持关闭；其他服务商使用模型自身的默认设置。开启后回复更慢，建议超时不低于 60 秒。",
            ),
          ]),
          modelResults.value.length
            ? h(
                "div",
                { class: "ux-ai-results", role: "status" },
                modelResults.value.map((result) =>
                  h(
                    "p",
                    { class: result.ok ? "ux-ai-ok" : "ux-error" },
                    (result.role === "primary" ? "首选" : "备用") +
                      "：" +
                      (result.ok ? "连接成功" : result.error),
                  ),
                ),
              )
            : null,
          aiActions(),
        ],
        { id: "ai-model-settings" },
      );
    }

    async function navigate(next) {
      if (next === route.value) return;
      // Preserve unsaved in-memory changes; navigation does not discard drafts.
      route.value = next;
      errors.value = [];
      validationAttempted.value = false;
      location.hash = "/ux/" + next;
      R.nextTick(() => document.querySelector(".ux-main")?.scrollTo(0, 0));
    }
    function closeModal(done) {
      modal.value = "";
      if (done) done();
    }
    function dialogs() {
      const kind = modal.value;
      let title = "",
        content = [],
        footerNodes = [];
      if (kind === "template") {
        title = "新建模板";
        content = [
          field(
            "模板名称",
            E("ElInput", {
              modelValue: templateName.value,
              "onUpdate:modelValue": (v) => {
                templateName.value = v;
                templateError.value = "";
              },
              "aria-label": "模板名称",
              maxlength: 40,
              placeholder: "例如：上海产品岗位",
              onKeyup: (e) => {
                if (e.key === "Enter") commitTemplate();
              },
            }),
            "",
            false,
            "template-name",
            "创建时就保存当前条件。后续修改后，再点击“保存模板”。",
          ),
        ];
        if (templateError.value)
          content.push(
            h("p", { class: "ux-error", role: "alert" }, templateError.value),
          );
        footerNodes = [
          button("取消", () => (modal.value = "")),
          button("创建模板", () => commitTemplate(), { type: "primary" }),
        ];
      }
      if (kind === "preview") {
        title = "筛选结果预览";
        const data = preview.value;
        content = previewBusy.value ? [hint("正在读取职位库…")] : data ? [
          hint(`预览最近 ${data.rows.length} 条，职位库共 ${data.total} 条；匹配 ${data.rows.filter(row => row.result === "匹配").length} 条，不匹配 ${data.rows.filter(row => row.result === "不匹配").length} 条，信息不足 ${data.rows.filter(row => row.result === "信息不足").length} 条。`),
          E("ElTable", { data: data.rows, maxHeight: 380, style: { width: "100%" }, emptyText: "职位库暂无岗位" }, () => [
            ...[["jobName", "岗位", 150], ["companyName", "公司", 120], ["degreeName", "学历", 70],
              ["companyIndustryName", "行业", 100], ["companyStageName", "融资阶段", 100], ["jobNatureName", "类型", 70]]
              .map(([prop, label, minWidth]) => E("ElTableColumn", { prop, label, minWidth, showOverflowTooltip: true })),
            E("ElTableColumn", { label: "公司人数", minWidth: 100 }, { default: ({ row }) =>
              row.companyScaleLow == null && row.companyScaleHigh == null ? "未提供" :
                row.companyScaleHigh == null ? `${row.companyScaleLow}人以上` :
                  row.companyScaleLow == null ? `${row.companyScaleHigh}人以下` :
                    `${row.companyScaleLow}–${row.companyScaleHigh}人` }),
            E("ElTableColumn", { label: "薪资", minWidth: 130 }, { default: ({ row }) => formatSalary(row) }),
            E("ElTableColumn", { prop: "result", label: "结果", minWidth: 80 }),
            E("ElTableColumn", { prop: "reason", label: "判定原因", minWidth: 220, showOverflowTooltip: true }),
            E("ElTableColumn", { label: "计划操作", minWidth: 80 }, { default: ({ row }) => row.actionLabels.join("、") }),
          ]),
        ] : [hint("尚未读取到预览数据。")];
        footerNodes = [button("重新预览", previewMatches, { plain: true, loading: previewBusy.value }),
          button("关闭", () => (modal.value = ""), { type: "primary" })];
      }
      if (!kind) return null;
      if (kind === "companies") {
        const obj = companyEditor.value,
          key = companyKey.value,
          label = key === "companies" ? "只看这些公司" : "不看这些公司";
        title = "设置公司偏好";
        content = [
          tabBar(
            key,
            [
              ["companies", "只看这些公司"],
              ["excluded", "不看这些公司"],
            ],
            (next) => (companyKey.value = next),
          ),
          field(
            h("span", { class: "ux-filter-heading" }, [
              h("span", label),
              fieldLocation(key, label),
            ]),
            tags(obj, key, ["腾讯", "字节跳动", "阿里巴巴", "美团", "网易"], {
              "aria-label": label,
              placeholder: "输入公司关键词，按回车添加",
              disabled: companyBusy.value,
            }),
          ),
          inline([
            explain([
              "当前名单：",
              metric(obj[key].length),
              " 个关键词",
              tip(
                (key === "companies"
                  ? "公司名里包含任一关键词就算；名单为空就是不限公司。"
                  : "公司名里包含任一关键词就排除；“不看”比“只看”优先。") +
                  "应用后，找岗位和消息跟进都会用这份名单。",
                "名单规则",
              ),
            ]),
            button("清空当前名单", () => clearCompanyList(obj, key), {
              size: "small",
              plain: true,
              disabled:
                companyBusy.value ||
                !(
                  obj[key]?.length ||
                  obj.legacyPatterns?.[key] ||
                  obj.legacyNeedsReview?.includes(key)
                ),
              "aria-label": "清空当前公司名单",
            }),
          ]),
          obj.legacyNeedsReview?.includes(key)
            ? h("div", { class: "ux-migration-note" }, [
                h(
                  "p",
                  "旧规则不能直接转换为关键词。可以保留原规则，或填写关键词替换。",
                ),
                button(
                  "保留原有规则",
                  () => {
                    obj.legacyPatterns ??= {};
                    obj.legacyPatterns.excluded =
                      obj.legacyRulesBackup.regexExclude;
                    obj.legacyNeedsReview = obj.legacyNeedsReview.filter(
                      (item) => item !== key,
                    );
                  },
                  { link: true, type: "primary" },
                ),
                button(
                  "取消此项限制",
                  () => {
                    obj.legacyNeedsReview = obj.legacyNeedsReview.filter(
                      (item) => item !== key,
                    );
                    update(obj, key, []);
                  },
                  { link: true, type: "primary" },
                ),
              ])
            : obj.legacyPatterns?.[key]
              ? hint("保留原有规则；添加关键词或清空名单将替换此项。")
              : null,
          h("div", { class: "ux-company-examples" }, [
            h("h3", [
              "示例公司组",
              tip("点一下就加到当前名单里，不会覆盖已有的。示例只是参考，按需要删改。", "示例公司组"),
            ]),
            inline(
              companyExamples.map((sample) =>
                button(
                  sample.label,
                  () => addExampleWords(obj, key, sample.keywords),
                  {
                    size: "small",
                    plain: true,
                    disabled: companyBusy.value,
                    "aria-label": "添加公司示例组：" + sample.label,
                  },
                ),
              ),
            ),
          ]),
          companyError.value
            ? h("p", { class: "ux-error", role: "alert" }, companyError.value)
            : null,
        ];
        footerNodes = [
          button("取消", () => (modal.value = ""), {
            disabled: companyBusy.value,
          }),
          button("应用名单", applyCompanies, {
            type: "primary",
            loading: companyBusy.value,
          }),
        ];
      }
      if (kind === "preferences") {
        title = "就地编辑共用求职偏好";
        content = [
          alert("保存后会更新所有沿用的字段；本次覆盖保持不变。"),
          ...prefs(shared.value, true),
        ];
        footerNodes = [
          button("保留草稿并返回", () => (modal.value = "")),
          button(
            "保存并返回",
            async () => {
              await save();
              modal.value = "";
            },
            { type: "primary" },
          ),
        ];
      }
      if (kind === "leave") {
        title = "偏好还未保存";
        content = [
          hint(
            "可以保留当前草稿返回，或保存偏好后返回。不会清空你的本次目标。",
          ),
        ];
        footerNodes = [
          button("继续编辑", () => (modal.value = "preferences")),
          button("保留草稿返回", () => (modal.value = "")),
          button(
            "保存并返回",
            async () => {
              await save();
              modal.value = "";
            },
            { type: "primary" },
          ),
        ];
      }
      if (kind === "prompt") {
        title =
          promptKind.value === "open"
            ? "首次补充消息提示词"
            : "后续跟进消息提示词";
        content = [
          hint(
            promptKind.value === "rechat"
              ? "用于后续跟进消息；保留简历占位符，不包含敏感信息。"
              : "用于首次补充消息；默认提示词无需简历占位符。",
          ),
          E("ElInput", {
            modelValue: promptText.value,
            "onUpdate:modelValue": (v) => (promptText.value = v),
            type: "textarea",
            rows: 12,
            "aria-label": "提示词内容",
          }),
        ];
        footerNodes = [
          button(
            "恢复并保存默认模板",
            async () => {
              await window.electron.ipcRenderer.invoke(
                "overwrite-auto-remind-prompt-with-default",
                { type: promptKind.value },
              );
              promptText.value = await native.readPrompt(promptKind.value);
              R.message({ type: "success", message: "已恢复默认模板并保存" });
            },
            { plain: true },
          ),
          button("取消", () => (modal.value = "")),
          button("保存提示词", savePrompt, { type: "primary" }),
        ];
      }
      if (kind === "help") {
        title = "使用说明";
        content = [
          h("ol", { class: "ux-summary" }, [
            h("li", "按需填写目标岗位、城市与薪资；不填的条件即不限。"),
            h("li", "预览已采集职位，检查具体匹配原因。"),
            h("li", "检查账号和浏览器，再确认开始；运行中可以停止。"),
          ]),
          alert(
            "自动打招呼不等于自动投递简历，需遵守平台规则；休息不保证避免限制。",
          ),
        ];
        footerNodes = [
          button("知道了", () => (modal.value = ""), { type: "primary" }),
        ];
      }
      if (kind === "check") {
        title = "开始前确认";
        const failed = runtimeSteps.value.filter((s) => !s.ok);
        content = [
          alert(...checkLead()),
          preparing.value
            ? hint("正在检查…")
            : failed.length
              ? h("div", { class: "ux-check-failed" }, [
                  ...failed.map((s) =>
                    h("div", { class: "ux-check" }, [
                      h("span", s.label),
                      button(s.fix, s.onFix, { type: "primary", plain: true, size: "small" }),
                    ]),
                  ),
                ])
              : h(
                  "p",
                  { class: "ux-check-passed" },
                  runtimeSteps.value.map((s) => h("span", "✓ " + s.label)),
                ),
          shortResume.value
            ? alert(
                "简历内容不足800字，AI生成质量可能较差。可返回补充，或确认继续。",
                "warning",
              )
            : null,
          checkFacts(),
          checks.value === "auto" ? h("section", { class: "ux-start-schedule" }, [
            h("h3", "启动时间"),
            E("ElRadioGroup", { modelValue: startupChoice.value, "onUpdate:modelValue": v => startupChoice.value = v, "aria-label": "启动时间" }, () => [
              E("ElRadio", { value: "now" }, () => "立即开始"), E("ElRadio", { value: "scheduled" }, () => "定时启动"),
            ]),
            startupChoice.value === "scheduled" ? h("div", [
              h("label", ["计划启动时间 ", h("input", { type: "datetime-local", class: "ux-schedule-input", value: scheduledTime.value, "aria-label": "计划启动时间", onInput: event => scheduledTime.value = event.target.value })]),
              hint("请选择1分钟后、31天内的时间。电脑和软件需保持运行；错过时间不会自动补跑，账号变化或旧任务未处理时不会自动启动。"),
            ]) : null,
            scheduleError.value ? h("p", { class: "ux-policy-error", role: "alert" }, scheduleError.value) : null,
          ]) : null,
        ];
        footerNodes = [
          button("返回修改", () => (modal.value = "")),
          button(checks.value === "auto" && startupChoice.value === "scheduled" ? "确认定时启动" : "确认开始", confirmRun, {
            type: "primary",
            loading: starting.value,
            disabled: preparing.value || runtimeSteps.value.some((s) => !s.ok),
          }),
        ];
      }
      return E(
        "ElDialog",
        {
          modelValue: true,
          title,
          width:
            kind === "preview" ? "min(1240px, calc(100vw - 48px))" : kind === "template"
              ? "min(480px, calc(100vw - 48px))"
              : "min(720px, calc(100vw - 48px))",
          class: "ux-dialog",
          closeOnClickModal: false,
          destroyOnClose: true,
          beforeClose: closeModal,
          "onUpdate:modelValue": (v) => {
            if (!v) modal.value = "";
          },
        },
        { default: () => content, footer: () => inline(footerNodes) },
      );
    }
    // Sidebar glass is available without a native window material (Win10 included).
    // Native hosts retain the existing refraction; other hosts use cheaper CSS frost.
    const vibrant = !!window.api?.nativeGlass;
    const glass = sidebarGlassPresentation({
      nativeGlass: vibrant,
      supportsBackdrop: !!(window.CSS?.supports("backdrop-filter", "blur(12px)") || window.CSS?.supports("-webkit-backdrop-filter", "blur(12px)")),
      reduceTransparency: window.matchMedia("(prefers-reduced-transparency: reduce)").matches,
    });
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const GLASS_INSET = 8;
    let glassNav, glassObserver, glassFrame, glassSize = "";
    function attachGlass(el) {
      if (!glass.refracted || el === glassNav) return;
      glassObserver?.disconnect();
      cancelAnimationFrame(glassFrame);
      glassNav = el;
      glassSize = "";
      if (!el) return;
      glassObserver = new ResizeObserver(() => {
        cancelAnimationFrame(glassFrame);
        glassFrame = requestAnimationFrame(updateGlassFilter);
      });
      glassObserver.observe(el);
      updateGlassFilter();
    }
    function updateGlassFilter() {
      const el = glassNav;
      if (!el) return;
      const w = Math.round(el.clientWidth - GLASS_INSET * 2),
        h = Math.round(el.clientHeight - GLASS_INSET * 2);
      if (w <= 0 || h <= 0 || w + "x" + h === glassSize) return;
      glassSize = w + "x" + h;
      const map = refractionMap(w, h, { radius: 22, bezel: 18, maxShift: 14 });
      el.querySelector("#ux-glass-filter")?.setAttribute("width", w);
      el.querySelector("#ux-glass-filter")?.setAttribute("height", h);
      const image = el.querySelector("#ux-glass-filter feImage");
      image?.setAttribute("width", w);
      image?.setAttribute("height", h);
      image?.setAttribute("href", map.url);
      el.querySelector("#ux-glass-filter feDisplacementMap")?.setAttribute("scale", map.scale);
    }
    function moveGlassHighlight(e) {
      if (!glass.refracted || reducedMotion) return;
      const el = e.currentTarget,
        r = el.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      el.style.setProperty("--glass-x", x + "px");
      el.style.setProperty("--glass-y", y + "px");
      el.style.setProperty("--glass-dx", (x / r.width - 0.5) * 2);
      el.style.setProperty("--glass-dy", (y / r.height - 0.5) * 2);
      el.style.setProperty("--glass-glow", "1");
    }
    function hideGlassHighlight(e) {
      const el = e.currentTarget;
      el.style.setProperty("--glass-glow", "0");
      el.style.setProperty("--glass-dx", "0");
      el.style.setProperty("--glass-dy", "0");
    }
    function glassLayers() {
      return [
        h("div", { class: "ux-glass-backdrop", "aria-hidden": "true" }, [
          h("div", { class: "ux-glass-wallpaper" }),
        ]),
        glass.refracted ? h("svg", { class: "ux-glass-defs", "aria-hidden": "true", focusable: "false" }, [
          h(
            "filter",
            {
              id: "ux-glass-filter",
              x: 0,
              y: 0,
              filterUnits: "userSpaceOnUse",
              primitiveUnits: "userSpaceOnUse",
              "color-interpolation-filters": "sRGB",
            },
            [
              // 1 frost the backdrop
              h("feGaussianBlur", {
                in: "SourceGraphic",
                stdDeviation: 6,
                edgeMode: "duplicate",
                result: "blur",
              }),
              // 2 refract it through the rounded bezel
              h("feImage", { x: 0, y: 0, preserveAspectRatio: "none", result: "map" }),
              h("feDisplacementMap", {
                in: "blur",
                in2: "map",
                xChannelSelector: "R",
                yChannelSelector: "G",
                result: "refracted",
              }),
              // 3 colour mixing: glass concentrates and slightly lifts what it transmits
              h("feColorMatrix", { in: "refracted", type: "saturate", values: 1.8, result: "mixed" }),
              h("feComponentTransfer", { in: "mixed" }, [
                h("feFuncR", { type: "linear", slope: 1.02, intercept: 0.05 }),
                h("feFuncG", { type: "linear", slope: 1.02, intercept: 0.05 }),
                h("feFuncB", { type: "linear", slope: 1.02, intercept: 0.05 }),
              ]),
            ],
          ),
        ]) : null,
      ];
    }
    const Root = {
      render() {
        // running, queued and paused tasks: everything in 当前任务
        const taskCount =
          taskStore.runningTasks.filter((t) => t.workerId in queuedTaskLabels)
            .length +
          taskStore.taskQueue.length +
          (pausedAutoRun() ? 1 : 0);
        return h(
          "div",
          {
            class: [
              "ux-shell",
              "is-glass",
              "is-glass-" + glass.effect,
              navCollapsed.value ? "is-nav-collapsed" : "",
              vibrant ? "is-vibrant" : "",
            ],
          },
          [
          h(
            "aside",
            {
              class: "aside-nav ux-nav",
              "data-v-cccda18a": "",
              ref: attachGlass,
              onPointermove: moveGlassHighlight,
              onPointerleave: hideGlassHighlight,
            },
            [
            ...glassLayers(),
            h("div", { class: "ux-nav-head" }, [
              h("div", { class: "ux-nav-brand" }, [
                h("p", { class: "ux-brand" }, "牛人快跑"),
                hint("GeekGeekRun"),
              ]),
              h(
                "button",
                {
                  type: "button",
                  class: "ux-nav-toggle",
                  "aria-label": navCollapsed.value ? "展开导航栏" : "收起导航栏",
                  "aria-expanded": String(!navCollapsed.value),
                  title: navCollapsed.value ? "展开导航栏" : "收起导航栏",
                  onClick: toggleNav,
                },
                [
                  E("ElIcon", { size: 18 }, () =>
                    h(navCollapsed.value ? Expand : Fold),
                  ),
                ],
              ),
            ]),
            h(
              "nav",
              { class: "ux-nav-groups", "aria-label": "主导航" },
              navGroups.map(([title, items]) =>
                h(
                  "div",
                  {
                    class: "group-item",
                    "data-v-e836690d": "",
                    role: "group",
                    "aria-label": title,
                  },
                  [
                    h(
                      "div",
                      { class: "group-title", "data-v-e836690d": "" },
                      title,
                    ),
                    h(
                      "div",
                      { class: "link-list", "data-v-e836690d": "" },
                      items.map((key) =>
                        key === "browse" ? browseLink() : key === "zhijue" ? zhijueLink() : navLink(key, taskCount),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            h("div", { class: "ux-nav-bottom" }, [
              updateStore.availableNewRelease
                ? h("div", { class: "ux-update-notice" }, [button(
                    "发现新版本 " + updateStore.availableNewRelease.releaseVersion,
                    () =>
                      window.electron.ipcRenderer.send(
                        "open-external-link",
                        updateStore.availableNewRelease.releasePageUrl,
                      ),
                    { link: true, type: "primary" },
                  ), button("忽略此版本", ignoreAvailableUpdate, {
                    link: true, size: "small", disabled: updateStore.saving,
                  })])
                : null,
              button("版本：" + buildInfo.version, openReleaseNotes, {
                link: true,
                class: "ux-version-link",
                title: "查看这个版本的更新内容",
              }),
              h("div", { class: "ux-project-links" }, [
                button(
                  "项目首页",
                  () =>
                    window.electron.ipcRenderer.send(
                      "open-external-link",
                      REPOSITORY_URL,
                    ),
                  { link: true, type: "primary" },
                ),
                button(
                  "反馈问题",
                  () =>
                    window.electron.ipcRenderer.send(
                      "send-feed-back-to-github-issue",
                    ),
                  { link: true, type: "primary" },
                ),
              ]),
            ]),
          ]),
          h(
            "main",
            {
              class: "ux-main",
              id: "main-content",
              onScroll: updateAutoSection,
            },
            [
              h(
                "div",
                {
                  class: [
                    "ux-inner",
                    route.value === "settings" ? "ux-inner--settings" : "",
                    route.value === "settings" && settingTab.value === "ai"
                      ? "ux-inner--ai"
                      : "",
                    ["auto", "follow"].includes(route.value)
                      ? "ux-inner--config"
                      : "",
                    route.value === "auto" && !railCollapsed.value
                      ? "ux-inner--with-rail"
                      : "",
                    route.value === "auto" && railCollapsed.value
                      ? "ux-inner--rail-collapsed"
                      : "",
                    ["library", "records", "tasks"].includes(route.value)
                      ? "ux-inner--data"
                      : "",
                  ],
                },
                [
                  ...(route.value === "auto"
                    ? autoPage()
                    : route.value === "follow"
                      ? followPage()
                      : route.value === "records"
                        ? dataPage(false)
                        : route.value === "library"
                          ? dataPage(true)
                          : route.value === "tasks"
                            ? tasksPage()
                            : settingsPage()),
                ],
              ),
            ],
          ),
          dialogs(),
          taskDrawer(),
          releaseNotesDialog(),
          imagePreview.value
            ? h(ElImageViewer, {
                urlList: [imagePreview.value.src],
                initialIndex: 0,
                infinite: false,
                teleported: true,
                zIndex: 4000,
                hideOnClickModal: false,
                "aria-label": imagePreview.value.title,
                onClose: closeImagePreview,
              })
            : null,
          route.value === "auto" ? railToggle() : null,
          ],
        );
      },
    };
    function fromHash() {
      const key = location.hash.split("/ux/")[1];
      if (nav.some((n) => n[0] === key)) {
        route.value = key;
        document.title =
          nav.find((n) => n[0] === key)[1] + " - GeekGeekRun 牛人快跑";
      }
    }
    const pointerHandler = (e) => {
      if (
        templatePickerOpen.value &&
        !e.target.closest?.(".ux-template-picker, .ux-template-trigger")
      ) {
        templatePickerOpen.value = false;
        clearTemplateActions();
      }
    };
    const keyHandler = (e) => {
      if (e.key === "Escape" && templatePickerOpen.value) {
        e.preventDefault();
        templatePickerOpen.value = false;
        clearTemplateActions();
        R.nextTick(() =>
          document.querySelector(".ux-template-select")?.focus(),
        );
      }
    };
    function flushDraft() {
      clearTimeout(draftSaveTimer);
      if (dirty.value) return persist();
      return Promise.resolve(true);
    }
    const unloadHandler = (e) => {
      if (!e.isTrusted) return;
      clearTimeout(draftSaveTimer);
      try {
        const result = window.electron.ipcRenderer.sendSync(
          "ux-store-close-draft",
          clone({
            state:
              dirty.value || templateSaving
                ? {
                    draft: draft.value,
                    shared: shared.value,
                    follow: follow.value,
                    savedAt: savedAt.value,
                    templates: templates.value,
                    activeTemplate: activeTemplate.value,
                    templateBaseline: templateBaseline.value,
                    templateDrafts: templateDrafts.value,
                  }
                : null,
            models: modelDirty.value ? modelForm.value : null,
            autoDirty,
            followDirty,
          }),
        );
        if (!result?.ok)
          console.warn("退出草稿未保存：", result?.error || "未知错误");
      } catch (error) {
        console.warn("退出草稿未保存：", error.message);
      }
    };
    fromHash();
    // the rail shows whether the saved login still works
    refreshLoginStatus();
    loadGlobalPace();
    ipc("db-backup-info")
      .then((info) => showRestoreNotice(info.restoreResult))
      .catch(() => void 0);
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("pointerdown", pointerHandler);
    window.addEventListener("keydown", keyHandler);
    window.addEventListener("beforeunload", unloadHandler);
    window.addEventListener("blur", flushDraft);
    const unwatch = R.watch(
      () => [taskStore.runningTasks, taskStore.taskQueue],
      ([tasks, queue]) => {
        // the daemon keeps each task's last progress: the dashboard works for a run started
        // before this window opened
        for (const t of tasks) {
          const stored = t.runtimeStorage?.taskProgress;
          if (stored?.progress)
            mergeLive(
              t.workerId,
              stored.runRecordId,
              stored.progress,
              t.runtimeStorage?.stepStatusMapByStepId,
            );
        }
        for (const [task, id] of Object.entries(workerIds)) {
          const worker = tasks.find((t) => t.workerId === id);
          const waiting = queue.find((t) => t.workerId === id);
          running.value[task] = Boolean(worker);
          queued.value[task] = Boolean(waiting) && !worker;
          if (waiting && !worker) {
            const yielded = waiting.reason === "yielded";
            taskProgress.value[task] = {
              viewed: 0,
              sent: 0,
              skipped: 0,
              ...taskProgress.value[task],
              startedAt:
                taskProgress.value[task]?.startedAt || waiting.queuedAt || Date.now(),
              state: yielded ? "yielded" : "queued",
              detail: queueDetail(waiting.position, yielded),
            };
            continue;
          }
          if (worker?.runtimeStorage?.taskProgress)
            taskProgress.value[task] = {
              ...worker.runtimeStorage.taskProgress.progress,
              runRecordId: worker.runtimeStorage.taskProgress.runRecordId,
            };
          if (worker?.runtimeStorage?.stepStatusMapByStepId)
            runIds.value[task] =
              Object.values(worker.runtimeStorage.stepStatusMapByStepId)[0]
                ?.runRecordId || runIds.value[task];
        }
      },
      { immediate: true, deep: true },
    );
    const unlistenProgress = window.electron.ipcRenderer.on(
      "worker-to-gui-message",
      (_, message) => {
        if (message.data?.type !== "task-progress") return;
        mergeLive(message.workerId, message.data.runRecordId, message.data.progress);
        const task = Object.keys(workerIds).find(
          (k) => workerIds[k] === message.workerId,
        );
        if (!task) return;
        if (
          runIds.value[task] &&
          Number(runIds.value[task]) !== Number(message.data.runRecordId)
        )
          return;
        taskProgress.value[task] = {
          ...message.data.progress,
          runRecordId: message.data.runRecordId,
        };
      },
    );
    const unlistenTaskNavigation = window.electron.ipcRenderer.on("navigate-task-list", () => { navigate("tasks"); loadSchedules(); });
    const unwatchSettingsRoute = R.watch(() => [route.value, settingTab.value], ([route, tab]) => {
      if (route === "tasks") loadSchedules();
      if (route === "settings" && ["pace", "templates"].includes(tab)) loadGlobalPace();
      if (route === "settings" && tab === "pace") { dailyInfo.value = null; loadDailyQuota(true); }
    }, { immediate: true });
    const schedulePoll = setInterval(() => { if (route.value === "tasks") loadSchedules(); }, 5000);
    const unlisten = window.electron.ipcRenderer.on(
      "worker-exited",
      async (_, message) => {
        const task = Object.keys(workerIds).find(k => workerIds[k] === message.workerId);
        if (!task) return;
        // A later run may already have started while this notice was in transit.
        try {
          await taskStore.getRunningTasks();
          if (taskStore.runningTasks.some(t => t.workerId === message.workerId)) return;
        } catch { /* Keep the actual exit notice; a fresh read can report service errors. */ }
        const completed = isSuccessfulTaskExit(message.workerId, message.code);
        running.value[task] = Boolean(message.restarting);
        if (task === "auto" && !message.restarting) await refreshResume();
        const p = taskProgress.value[task];
        if (p) p.exitCode = message.code;
        const guide = recoveryGuide(task);
        if (p) {
          p.state = message.restarting ? "retrying" : guide ? "blocked"
            : requestedStop[task] || completed ? "stopped" : "error";
          p.stoppedAt = Date.now();
          if (message.restarting) p.detail = "正在重新检查任务，尚未恢复原位置";
          else if (completed && message.code === 92) p.detail = exitCodeLabels[92];
        }
        const name = task === "follow" ? "消息跟进" : "找岗位";
        if (message.restarting) {
          R.message({ type: "warning", title: name + "正在重新检查", message: "可以稍候，或暂停后检查任务详情。" });
          return;
        }
        if (requestedStop[task]) return;
        if (guide) {
          R.message({ type: "warning", title: guide.title, message: guide.nextStep,
            action: guide.primaryAction ? { label: guide.primaryLabel, onClick: () => recoveryAction(guide.primaryAction, task) } : undefined });
        } else if (completed) {
          R.message({ type: "success", title: name + "已结束", message: "本次任务已完成，已保存的数据保留。" });
        }
      },
    );
    R.onUnmounted(() => {
      glassObserver?.disconnect();
      cancelAnimationFrame(glassFrame);
      clearTimeout(draftSaveTimer);
      clearInterval(progressTimer);
      clearSpotlight();
      unlistenProgress();
      unlistenTaskNavigation();
      unwatchSettingsRoute();
      clearInterval(schedulePoll);
      unwatch();
      unlisten();
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("pointerdown", pointerHandler);
      window.removeEventListener("keydown", keyHandler);
      window.removeEventListener("beforeunload", unloadHandler);
      window.removeEventListener("blur", flushDraft);
    });
    return () => Root.render();
  },
});
