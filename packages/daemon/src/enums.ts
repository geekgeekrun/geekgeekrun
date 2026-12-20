export enum MarkAsNotSuitReason {
  UNKNOWN = 0,
  BOSS_INACTIVE = 1,
  USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON = 2,
  JOB_NOT_SUIT = 3,
  JOB_CITY_NOT_SUIT = 4,
  JOB_WORK_EXP_NOT_SUIT = 5,
  JOB_SALARY_NOT_SUIT = 6,
  COMPANY_NAME_NOT_SUIT = 7,
}

export enum MarkAsNotSuitOp {
  MARK_AS_NOT_SUIT_ON_BOSS = 1,
  MARK_AS_NOT_SUIT_ON_LOCAL = 2,
  NO_OP = 3
}

export enum StrategyScopeOptionWhenMarkJobNotMatch {
  ALL_JOB = 1,
  ONLY_COMPANY_MATCHED_JOB = 2
}

export enum SalaryCalculateWay {
  MONTH_SALARY = 1,
  ANNUAL_PACKAGE = 2,
}

/**
 * 页面薪酬文案的计时方式。
 *
 * 与 `SalaryCalculateWay` 正交：后者是「月薪 vs 年包」的比较口径，本枚举是
 * 「页面上写的是 K/月、元/月、元/周、元/天还是元/时」。数据库为空表示历史数据
 * 或无法归类的文案；历史行若带可用数值，读取时按 `MONTH_K` 处理。
 */
export enum SalaryType {
  MONTH_K = 1,
  MONTH_YUAN = 2,
  WEEK_YUAN = 3,
  DAY_YUAN = 4,
  HOUR_YUAN = 5,
}

export enum JobDetailRegExpMatchLogic {
  EVERY = 1,
  SOME = 2,
}

export enum JobSource {
  expect = 1,
  recommend = 2,
  search = 3,
}

/** 职位匹配方式：开聊记录 / 标记不合适记录通过它区分判定来源 */
export enum JobMatchMethod {
  STRING_OR_REGEX = 1,
  AI = 2,
}

export enum CombineRecommendJobFilterType {
  ANY_COMBINE = 1,
  STATIC_COMBINE = 2,
}

export enum JobHireStatus {
  HIRING = 1,
  CLOSED = 2,
  DELETED = 3,
}