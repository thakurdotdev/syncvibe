import { DataTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';

export const CreatorProfile = sequelize.define(
  'CreatorProfile',
  {
    userid: { type: DataTypes.INTEGER, primaryKey: true },
    title: DataTypes.STRING(32),
    theme: DataTypes.STRING(24),
    motion: DataTypes.STRING(24),
    reservedUntil: DataTypes.DATE,
    impression: DataTypes.DATE,
    dismissal: DataTypes.DATE,
    portfolio: DataTypes.DATE,
    support: DataTypes.DATE,
  },
  { tableName: 'creator_profiles', timestamps: false }
);
