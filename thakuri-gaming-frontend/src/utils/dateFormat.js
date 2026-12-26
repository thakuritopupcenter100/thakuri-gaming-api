export const NEPAL_TIME_ZONE = 'Asia/Kathmandu'

function toValidDate(dateInput) {
  if (dateInput === null || dateInput === undefined || dateInput === '') return null
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatNepalDate(dateInput, options = {}) {
  const d = toValidDate(dateInput)
  if (!d) return '—'
  return new Intl.DateTimeFormat('en-US', {
    timeZone: NEPAL_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  }).format(d)
}

export function formatNepalDateTime(dateInput, options = {}) {
  const d = toValidDate(dateInput)
  if (!d) return '—'
  const datePart = new Intl.DateTimeFormat('en-US', {
    timeZone: NEPAL_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options.dateOptions,
  }).format(d)
  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone: NEPAL_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    ...options.timeOptions,
  }).format(d)
  return `${datePart} ${timePart}`
}
