const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Slice 88a (B6.5): local time, `18 Nov 2026 10:07`: no leading zero on the day, English month, 24-hour clock. */
export function formatSlot(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${date.getDate()} ${MONTHS[date.getMonth()]!} ${date.getFullYear()} ${hh}:${mm}`
}
