const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const TimeAgo = (postedTime: string | number | Date): string => {
  const postedDate = new Date(postedTime);
  const currentDate = new Date();
  const elapsed: number = currentDate.getTime() - postedDate.getTime();

  // Calculate time differences
  const seconds: number = Math.floor(elapsed / 1000);
  const minutes: number = Math.floor(seconds / 60);
  const hours: number = Math.floor(minutes / 60);

  // Less than 1 minute ago
  if (elapsed < 60000) {
    return 'Just now';
  }

  // Less than 24 hours ago
  if (elapsed < 86400000) {
    if (hours > 0) {
      return `${hours}h ago`;
    }
    return `${minutes}min ago`;
  }

  // More than 24 hours ago: `DD Mon YYYY`. Spelled out by hand: the phone's date formatting is
  // slow, and this runs for every row in the Messages list.
  const day: string = String(postedDate.getDate()).padStart(2, '0');
  return `${day} ${MONTHS[postedDate.getMonth()]} ${postedDate.getFullYear()}`;
};
