import {
  canSaveDesign,
  retainsFreeCover,
  checkThemeRevision,
  designFields,
} from './services/theme-policy';
import type { RequestHandler } from 'express';
import { fn, col } from 'sequelize';
import { CreatorProfile } from '@/models/creator-profile.model';
import { ProfileTheme, themeView } from '@/models/profile-theme.model';
import sequelize from '@/utils/sequelize';
import { getActiveEntitlement } from '@/services/entitlement.service';
import { options } from './services/creator.service';

export const listThemes: RequestHandler = async (_req, res) => {
  const [themes, counts] = await Promise.all([
    ProfileTheme.findAll({ order: [['id', 'ASC']] }),
    CreatorProfile.findAll({
      attributes: ['coverId', [fn('COUNT', col('userid')), 'uses']],
      group: ['cover_id'],
    }),
  ]);
  const uses = new Map(counts.map((c) => [c.get('coverId'), Number(c.get('uses'))]));
  res.json(
    themes.map((t) => ({
      ...themeView(t),
      revision: t.revision,
      status: t.status,
      uses: uses.get(t.id) ?? 0,
    }))
  );
};

function imagePath(value: unknown) {
  if (typeof value !== 'string' || value.length > 1024) return null;
  const root = new URL('/profile-covers/', process.env.CLIENT_URL || 'https://syncvibe.thakur.dev')
    .href;
  if (value.startsWith(root) && /^[1-6]\.jpg$/.test(value.slice(root.length)))
    return '/profile-covers/' + value.slice(root.length);
  const prefix = 'https://res.cloudinary.com/' + process.env.CLOUD_NAME + '/image/upload/';
  return process.env.CLOUD_NAME &&
    value.startsWith(prefix) &&
    /^v\d+\/[\w/-]+\.(jpe?g|png|webp)$/i.test(value.slice(prefix.length))
    ? value
    : null;
}
export const saveTheme: RequestHandler = async (req, res) => {
  const { id, revision, status, ...fields } = req.body ?? {};
  if (
    (id !== undefined && (typeof id !== 'string' || !/^[1-9]\d{0,8}$/.test(id))) ||
    !['draft', 'published', 'archived'].includes(status)
  ) {
    res.sendStatus(400);
    return;
  }
  const result = await sequelize.transaction(async (transaction) => {
    // Serialize catalog changes so two archives cannot remove both remaining free covers.
    const rows = await ProfileTheme.findAll({ order: [['id', 'ASC']], transaction, lock: true });
    const existing = rows.find((t) => String(t.id) === id);
    const check = checkThemeRevision(id, revision, existing);
    if (check !== 204) return check;
    const { name, premium, accent, image } = fields;
    const statusOnly = existing && Object.keys(fields).length === 0;
    if (statusOnly) {
      if (!retainsFreeCover(rows, id, status, existing.premium)) return 409;
      await existing.update({ status, revision: existing.revision + 1 }, { transaction });
      return 204;
    }
    const path = imagePath(image);
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 36 ||
      !path ||
      typeof premium !== 'boolean' ||
      typeof accent !== 'string' ||
      !/^#[a-f\d]{6}$/i.test(accent)
    )
      return 400;
    if (!retainsFreeCover(rows, id, status, premium)) return 409;
    const attrs = { name: name.trim(), image: path, premium, status, accent };
    if (existing)
      await existing.update({ ...attrs, revision: existing.revision + 1 }, { transaction });
    else await ProfileTheme.create(attrs, { transaction });
    return 204;
  });
  res.sendStatus(result);
};

export const applyTheme: RequestHandler = async (req, res) => {
  const { theme, title, motion, frame } = req.body ?? {};
  if (
    (theme !== undefined && (typeof theme !== 'string' || !/^[1-9]\d{0,8}$/.test(theme))) ||
    (title !== undefined && !['', ...options.title].includes(title)) ||
    (motion !== undefined && !['', ...options.motion].includes(motion)) ||
    (frame !== undefined && !['', ...options.frame].includes(frame))
  ) {
    res.sendStatus(400);
    return;
  }
  const userid = req.user!.userid;
  const pro = !!(await getActiveEntitlement(userid, 'PRO'));
  const result = await sequelize.transaction(async (transaction) => {
    const cover =
      theme === undefined
        ? undefined
        : await ProfileTheme.findByPk(theme, { transaction, lock: true });
    const status = canSaveDesign(
      cover,
      pro,
      title !== undefined || motion !== undefined || frame !== undefined
    );
    if (status !== 204) return status;
    await CreatorProfile.upsert(
      { userid, ...designFields(cover?.id, { title, motion, frame }) },
      { transaction }
    );
    return 204;
  });
  res.sendStatus(result);
};
