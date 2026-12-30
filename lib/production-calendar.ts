// Пятидневка РФ. Здесь только отличия от обычной недели.
// https://www.consultant.ru/law/ref/calendar/proizvodstvennye/2026/
// https://www.consultant.ru/law/ref/calendar/proizvodstvennye/2027/
const daysOff = new Set([
  '2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09',
  '2026-02-23', '2026-03-09', '2026-05-01', '2026-05-11', '2026-06-12', '2026-11-04', '2026-12-31',
  '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08',
  '2027-02-22', '2027-02-23', '2027-03-08', '2027-05-03', '2027-05-10', '2027-06-14',
  '2027-11-04', '2027-11-05', '2027-12-31',
])

// Перенесённый выходной, в отличие от самого праздника, входит в отпуск.
export function isHoliday(date: string) {
  return /-(01-0[1-8]|02-23|03-08|05-0[19]|06-12|11-04)$/.test(date)
}

export function isWorkday(date: string, overrides?: Record<string, boolean>) {
  const override = overrides?.[date]
  if (override !== undefined) return override
  if (date === '2027-02-20') return true
  const weekday = new Date(date).getUTCDay()
  return weekday !== 0 && weekday !== 6 && !daysOff.has(date) && !isHoliday(date)
}
