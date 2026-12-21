function getPublicationDate(results, fallback = null) {
  const dates = (Array.isArray(results) ? results : [])
    .map(result => result && result.publishedAt)
    .filter(value => value !== null && value !== undefined)
    .map(value => value instanceof Date ? value : new Date(value))
    .filter(date => !Number.isNaN(date.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  return dates[0] || fallback;
}

function formatPublicationDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).formatToParts(date);
  const day = Number(parts.find(part => part.type === 'day').value);
  const month = parts.find(part => part.type === 'month').value;
  const year = parts.find(part => part.type === 'year').value;
  const ordinal = day % 100 >= 11 && day % 100 <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');

  return `${day}${ordinal} ${month} ${year}`;
}

module.exports = { getPublicationDate, formatPublicationDate };
