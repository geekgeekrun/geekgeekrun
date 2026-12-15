export interface JobSummaryTerm {
  term: string
  jobs: number
  percent: number
}

export interface JobSummarySalaryStats {
  monthlyCount: number
  minLowK: number | null
  p25LowK: number | null
  medianLowK: number | null
  p75LowK: number | null
  medianHighK: number | null
  maxHighK: number | null
  avgMidK: number | null
  medianMidK: number | null
  otherUnits: {
    day: number
    hour: number
    year: number
    negotiable: number
    obfuscated: number
    unknown: number
  }
}

export interface JobSummary {
  totalJobs: number
  sampledJobs: number
  sampleLimit: number
  withDescription: number
  missingDescription: number
  truncatedDescriptions: number
  firstSeenFrom: string | null
  firstSeenTo: string | null
  unknownFirstSeen: number
  origins: { capture: number; import: number; legacy: number }
  salaryStats: JobSummarySalaryStats
  salaryRanges: JobSummaryTerm[]
  experience: JobSummaryTerm[]
  degrees: JobSummaryTerm[]
  districts: JobSummaryTerm[]
  companies: JobSummaryTerm[]
  companyScales: JobSummaryTerm[]
  companyStages: JobSummaryTerm[]
  companyIndustries: JobSummaryTerm[]
  bossActiveStatuses: JobSummaryTerm[]
  importedSkills: JobSummaryTerm[]
  skills: JobSummaryTerm[]
  terms: JobSummaryTerm[]
}
