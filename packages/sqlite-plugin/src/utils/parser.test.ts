import { describe, it, expect } from 'vitest'
import { parseCompanyScale, formatCompanyScale, parseSalary, formatJobSalary } from './parser'
import { SalaryType } from '../enums'

describe('parseCompanyScale', () => {
  it('returns [null, null] for empty / falsy input', () => {
    expect(parseCompanyScale('')).toEqual([null, null])
    // @ts-expect-error exercising falsy runtime path
    expect(parseCompanyScale(null)).toEqual([null, null])
    // @ts-expect-error exercising falsy runtime path
    expect(parseCompanyScale(undefined)).toEqual([null, null])
  })

  it('parses "X-Y人" ranges', () => {
    expect(parseCompanyScale('100-499人')).toEqual([100, 499])
    expect(parseCompanyScale('0-20人')).toEqual([0, 20])
  })

  it('parses "X人以上" as [X, null]', () => {
    expect(parseCompanyScale('10000人以上')).toEqual([10000, null])
  })

  it('prefers the range form when both could match textually', () => {
    // "20-99人" matches the between-range regex first
    expect(parseCompanyScale('20-99人')).toEqual([20, 99])
  })

  it('returns [null, null] when nothing matches', () => {
    expect(parseCompanyScale('规模保密')).toEqual([null, null])
    expect(parseCompanyScale('abc')).toEqual([null, null])
  })
})

describe('formatCompanyScale', () => {
  it('both null -> empty string', () => {
    expect(formatCompanyScale(null, null)).toBe('')
  })

  it('only high -> "X人以下"', () => {
    expect(formatCompanyScale(null, 50)).toBe('50人以下')
  })

  it('only low -> "X人以上"', () => {
    expect(formatCompanyScale(100, null)).toBe('100人以上')
  })

  it('both -> "low-high人"', () => {
    expect(formatCompanyScale(100, 499)).toBe('100-499人')
  })
})

describe('parseSalary', () => {
  it('returns all-null for empty / falsy input', () => {
    expect(parseSalary('')).toEqual({ low: null, high: null, month: null, type: null })
    // @ts-expect-error exercising falsy runtime path
    expect(parseSalary(null)).toEqual({ low: null, high: null, month: null, type: null })
  })

  it('parses "20-40K" range (case-insensitive)', () => {
    expect(parseSalary('20-40K')).toEqual({
      low: 20,
      high: 40,
      month: null,
      type: SalaryType.MONTH_K
    })
    expect(parseSalary('20-40k')).toEqual({
      low: 20,
      high: 40,
      month: null,
      type: SalaryType.MONTH_K
    })
  })

  it('parses "15K-20K" form', () => {
    expect(parseSalary('15K-20K')).toEqual({
      low: 15,
      high: 20,
      month: null,
      type: SalaryType.MONTH_K
    })
  })

  it('parses decimals in range', () => {
    expect(parseSalary('10.5-20.5k')).toEqual({
      low: 10.5,
      high: 20.5,
      month: null,
      type: SalaryType.MONTH_K
    })
  })

  it('parses month count "X薪"', () => {
    expect(parseSalary('15薪')).toEqual({ low: null, high: null, month: 15, type: null })
  })

  it('parses range + month together', () => {
    expect(parseSalary('20-40K·15薪')).toEqual({
      low: 20,
      high: 40,
      month: 15,
      type: SalaryType.MONTH_K
    })
  })

  it.each([
    ['10000-15000元/月', SalaryType.MONTH_YUAN, 10000, 15000],
    ['1000-1200元/周', SalaryType.WEEK_YUAN, 1000, 1200],
    ['1000-1200元/天', SalaryType.DAY_YUAN, 1000, 1200],
    ['100-500元/时', SalaryType.HOUR_YUAN, 100, 500],
    ['100-500元/小时', SalaryType.HOUR_YUAN, 100, 500],
    ['1000 - 1200 元／天', SalaryType.DAY_YUAN, 1000, 1200]
  ])('parses yuan-unit range %s', (text, type, low, high) => {
    expect(parseSalary(text)).toEqual({ low, high, month: null, type })
  })

  it.each([
    { text: '10000 - 15000 元 / 月', type: SalaryType.MONTH_YUAN, low: 10000, high: 15000 },
    { text: '10000 至 15000 元／月', type: SalaryType.MONTH_YUAN, low: 10000, high: 15000 },
    { text: '1000 - 1200 元 / 周', type: SalaryType.WEEK_YUAN, low: 1000, high: 1200 },
    { text: '1000- 1200元/ 天', type: SalaryType.DAY_YUAN, low: 1000, high: 1200 },
    { text: '100 - 500 元 / 时', type: SalaryType.HOUR_YUAN, low: 100, high: 500 },
    { text: '100 - 500 元 / 小时', type: SalaryType.HOUR_YUAN, low: 100, high: 500 },
    { text: '15 K - 20 K', type: SalaryType.MONTH_K, low: 15, high: 20 }
  ])('accepts spaces around range separators and units: $text', ({ text, type, low, high }) => {
    expect(parseSalary(text)).toEqual({ low, high, month: null, type })
  })

  it('keeps month null for yuan-unit salaries even if ·N薪 follows', () => {
    expect(parseSalary('10000-15000元/月·13薪')).toEqual({
      low: 10000,
      high: 15000,
      month: null,
      type: SalaryType.MONTH_YUAN
    })
  })

  it('parses decimals for yuan-unit salaries', () => {
    expect(parseSalary('100.5-200.5元/小时')).toEqual({
      low: 100.5,
      high: 200.5,
      month: null,
      type: SalaryType.HOUR_YUAN
    })
  })

  it.each([
    '10000\t-\t15000\t元\t/\t月',
    '10000\n-\n15000\n元\n/\n月',
    '月薪范围：10000-15000元/月，另有补贴'
  ])('accepts tabs/newlines or finds salary inside longer text: %s', (text) => {
    expect(parseSalary(text)).toEqual({
      low: 10000,
      high: 15000,
      month: null,
      type: SalaryType.MONTH_YUAN
    })
  })

  it.each([
    '10,000-15,000元/月',
    '10 000-15 000元/月',
    '10000－15000元/月'
  ])('does not normalize thousands separators or full-width hyphens: %s', (text) => {
    expect(parseSalary(text)).toEqual({ low: null, high: null, month: null, type: null })
  })

  it.each(['200元/天', '100元/时以上', '200元/天以下', '100K以上'])(
    'does not recognize single-value/open-ended salary %s',
    (text) => {
      expect(parseSalary(text)).toEqual({ low: null, high: null, month: null, type: null })
    }
  )

  it('does not parse "1-2万" as a known type', () => {
    expect(parseSalary('1-2万')).toEqual({ low: null, high: null, month: null, type: null })
  })

  it('returns all-null when nothing matches', () => {
    expect(parseSalary('面议')).toEqual({ low: null, high: null, month: null, type: null })
  })
})

describe('formatJobSalary', () => {
  it('formats K/month with optional month count', () => {
    expect(
      formatJobSalary({ salaryType: 1, salaryLow: 20, salaryHigh: 35, salaryMonth: 14 })
    ).toBe('20-35K·14薪')
    expect(formatJobSalary({ salaryType: 1, salaryLow: 20, salaryHigh: 35 })).toBe('20-35K')
  })

  it.each([
    [SalaryType.MONTH_YUAN, 10000, 15000, '10000-15000元/月'],
    [SalaryType.WEEK_YUAN, 1000, 1200, '1000-1200元/周'],
    [SalaryType.DAY_YUAN, 1000, 1200, '1000-1200元/天'],
    [SalaryType.HOUR_YUAN, 100, 500, '100-500元/时']
  ])('formats type %s', (salaryType, salaryLow, salaryHigh, expected) => {
    expect(formatJobSalary({ salaryType, salaryLow, salaryHigh })).toBe(expected)
  })

  it('falls back when only one bound is present', () => {
    expect(
      formatJobSalary({ salaryType: 4, salaryLow: 200, salaryDesc: '200元/天' })
    ).toBe('200元/天')
    expect(formatJobSalary({ salaryType: 4, salaryHigh: 200 })).toBe('')
  })

  it('treats legacy null type with numbers as K', () => {
    expect(formatJobSalary({ salaryType: null, salaryLow: 20, salaryHigh: 35 })).toBe('20-35K')
  })

  it('falls back to raw salaryDesc', () => {
    expect(formatJobSalary({ salaryType: null, salaryDesc: '面议' })).toBe('面议')
    expect(formatJobSalary({ salaryType: 5, salaryDesc: '面议' })).toBe('面议')
  })
})
