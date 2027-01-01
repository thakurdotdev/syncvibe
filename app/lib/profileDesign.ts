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

// Match the static image formats accepted by the theme API. The shared uploader also accepts GIF.
export function coverUpload(asset: {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
}) {
  const name = asset.fileName || asset.uri.split(/[?#]/)[0].split('/').pop();
  const extension = name?.match(/\.([^.]+)$/)?.[1].toLowerCase();
  const mime = asset.mimeType?.toLowerCase();
  if (extension && !/^(jpe?g|png|webp)$/.test(extension)) return null;
  if (mime && !/^image\/(jpe?g|png|webp)$/.test(mime)) return null;
  const format = mime?.slice(6) || extension;
  if (!format) return null;
  return { fileName: 'cover.' + format, mimeType: 'image/' + (format === 'jpg' ? 'jpeg' : format) };
}
