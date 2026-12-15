import type { JobSummary } from '../../../../../../common/job-summary'
import {
  cleanDescription as cleanDescriptionImpl,
  extractDistrictFromAddress as extractDistrictFromAddressImpl,
  formatCompanyScaleBucket as formatCompanyScaleBucketImpl,
  summarizeJobs as summarizeJobsImpl
} from '../../../../../../common/job-summary-engine.mjs'

export interface JobTextRow {
  encryptJobId: string
  description: unknown
  firstSeenAt?: string | null
  discoveryOrigin?: string | null
  textTruncated?: number
  salaryDesc?: string | null
  salaryUnit?: string | null
  salaryAmountLow?: number | null
  salaryAmountHigh?: number | null
  salaryLow?: number | null
  salaryHigh?: number | null
  experienceName?: string | null
  degreeName?: string | null
  address?: string | null
  companyName?: string | null
  companyScaleLow?: number | null
  companyScaleHigh?: number | null
  companyStageName?: string | null
  companyIndustryName?: string | null
  bossActiveStatus?: string | null
  importSkillTags?: string | null
}

export const cleanDescription: (value: unknown) => string = cleanDescriptionImpl
export const extractDistrictFromAddress: (address: unknown) => string = extractDistrictFromAddressImpl
export const formatCompanyScaleBucket: (low: unknown, high: unknown) => string = formatCompanyScaleBucketImpl
export const summarizeJobs: (
  rows: Iterable<JobTextRow>,
  totalJobs?: number,
  sampleLimit?: number
) => JobSummary = summarizeJobsImpl as unknown as (
  rows: Iterable<JobTextRow>,
  totalJobs?: number,
  sampleLimit?: number
) => JobSummary
