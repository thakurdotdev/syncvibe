import { Op } from 'sequelize';

export const FATAL_JS_REASON = 'js-fatal';
export const CRASH_EXIT_REASONS = [
  'crash',
  'crash-native',
  'anr',
  'initialization-failure',
  'low-memory',
] as const;

export const isCrashReport = (kind: unknown, reason: unknown): boolean =>
  (kind === 'js' && reason === FATAL_JS_REASON) ||
  (kind === 'exit' &&
    typeof reason === 'string' &&
    CRASH_EXIT_REASONS.some((allowed) => allowed === reason));

export const crashReportWhere = {
  [Op.or]: [
    { kind: 'js', reason: FATAL_JS_REASON },
    { kind: 'exit', reason: { [Op.in]: CRASH_EXIT_REASONS } },
  ],
};
