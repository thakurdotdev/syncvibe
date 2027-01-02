import { Model, DataTypes, type Transaction } from 'sequelize';
import sequelize from '@/utils/sequelize';
export type Mode = 'test' | 'live';
export class Billing extends Model {
  declare id: number;
  declare mode: Mode;
  declare amount: number;
  declare enabled: boolean;
  declare credentials: string | null;
  declare revision: number;
}
Billing.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    mode: DataTypes.TEXT,
    amount: DataTypes.INTEGER,
    enabled: DataTypes.BOOLEAN,
    credentials: DataTypes.TEXT,
    revision: DataTypes.INTEGER,
  },
  { sequelize, tableName: 'billing_settings', timestamps: false }
);

export async function billing(transaction?: Transaction, write = false) {
  const settings = await Billing.findByPk(1, {
    transaction,
    lock: transaction && (write ? transaction.LOCK.UPDATE : transaction.LOCK.SHARE),
  });
  if (!settings) throw new Error('Billing settings unavailable');
  return settings;
}
export const accessStatus = (mode: Mode) => (mode === 'live' ? 'LIVE_ACTIVE' : 'ACTIVE');

// Switching checkout back to the sandbox must not interrupt an existing paid membership.
export const visibleStatuses = (mode: Mode) =>
  mode === 'test' ? ['LIVE_ACTIVE', 'ACTIVE'] : ['LIVE_ACTIVE'];
