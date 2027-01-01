import type { Design, Extras } from '@/components/profile/CreatorSettings';

export function profileDesign(
  data: Pick<Extras, 'cover' | 'title' | 'motion' | 'frame' | 'pro'>,
  changes: Partial<Design>
): Design {
  const theme = changes.theme ?? data.cover.id;
  if (!data.pro) return { theme, title: '', frame: '', motion: '' };
  const { title, frame, motion } = data;
  return { theme, title, frame, motion, ...changes };
}
