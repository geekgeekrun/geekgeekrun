const present = value => value !== null && value !== undefined && value !== ''

function range(low, high, unit) {
  if (present(low) && present(high)) return low === high ? `${low}${unit}` : `${low}-${high}${unit}`
  if (present(low)) return `${low}${unit}起`
  if (present(high)) return `最高${high}${unit}`
  return ''
}

// Original salary text has priority. The old low/high fields are K per month;
// do not reinterpret daily/hourly/yearly amounts as monthly salaries.
export function formatJobSalary(row = {}) {
  const description = typeof row.salaryDesc === 'string' ? row.salaryDesc.trim() : ''
  if (description) return description
  const unit = typeof row.salaryUnit === 'string' ? row.salaryUnit : ''
  const labels = { day: '元/天', hour: '元/时', year: '元/年', month: '元/月' }
  if (unit && Object.hasOwn(labels, unit) &&
      (unit !== 'month' || (!present(row.salaryLow) && !present(row.salaryHigh)))) {
    const amount = range(row.salaryAmountLow, row.salaryAmountHigh, labels[unit])
    return amount && unit === 'month' && present(row.salaryMonth) ? `${amount} * ${row.salaryMonth}薪` : amount
  }
  if (unit && unit !== 'month') return ''
  const monthly = range(row.salaryLow, row.salaryHigh, 'k')
  return monthly && present(row.salaryMonth) ? `${monthly} * ${row.salaryMonth}薪` : monthly
}
