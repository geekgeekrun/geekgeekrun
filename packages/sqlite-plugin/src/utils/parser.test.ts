import { describe, it, expect } from 'vitest'
import { parseCompanyScale, formatCompanyScale, parseSalary } from './parser'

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
    expect(parseSalary('')).toEqual({ low: null, high: null, month: null })
    // @ts-expect-error exercising falsy runtime path
    expect(parseSalary(null)).toEqual({ low: null, high: null, month: null })
  })

  it('parses "20-40K" range (case-insensitive)', () => {
    expect(parseSalary('20-40K')).toEqual({ low: 20, high: 40, month: null })
    expect(parseSalary('20-40k')).toEqual({ low: 20, high: 40, month: null })
  })

  it('parses decimals in range', () => {
    expect(parseSalary('10.5-20.5k')).toEqual({ low: 10.5, high: 20.5, month: null })
  })

  it('parses month count "X薪"', () => {
    expect(parseSalary('15薪')).toEqual({ low: null, high: null, month: 15 })
  })

  it('parses range + month together', () => {
    expect(parseSalary('20-40K·15薪')).toEqual({ low: 20, high: 40, month: 15 })
  })

  it('returns all-null when nothing matches', () => {
    expect(parseSalary('面议')).toEqual({ low: null, high: null, month: null })
  })
})
