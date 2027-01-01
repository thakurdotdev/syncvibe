type Theme = { id: number; status: string; premium: boolean };

export function visibleCover<T extends Theme>(themes: T[], selected: unknown, pro: boolean) {
  const published = themes.filter((t) => t.status === 'published');
  return (
    published.find((t) => t.id === selected && (pro || !t.premium)) ??
    published.find((t) => !t.premium)
  );
}

export function canSaveDesign(cover: Theme | null | undefined, pro: boolean, hasExtras: boolean) {
  if (cover === undefined && !hasExtras) return 400;
  if (cover === null || (cover && cover.status !== 'published')) return 409;
  if (!pro && (cover?.premium || hasExtras)) return 403;
  return 204;
}

export function retainsFreeCover(
  themes: Theme[],
  id: string | undefined,
  status: string,
  premium: boolean
) {
  return (
    (status === 'published' && !premium) ||
    themes.some((t) => String(t.id) !== id && t.status === 'published' && !t.premium)
  );
}

// An editor may hold an older copy even after the database row lock is acquired.
export function checkThemeRevision(
  id: string | undefined,
  revision: unknown,
  current?: { revision: number }
) {
  if (!id) return 204;
  if (!current) return 404;
  return revision === current.revision ? 204 : 412;
}

export function designFields(
  coverId: number | undefined,
  extras: Partial<Record<'title' | 'motion' | 'frame', string>>
) {
  // An omitted field belongs to the latest saved profile, while an empty string clears it.
  return {
    ...(coverId !== undefined && { coverId }),
    ...(extras.title !== undefined && { title: extras.title }),
    ...(extras.motion !== undefined && { motion: extras.motion }),
    ...(extras.frame !== undefined && { frame: extras.frame }),
  };
}
