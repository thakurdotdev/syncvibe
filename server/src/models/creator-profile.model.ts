import { DataTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';

export const CreatorProfile = sequelize.define(
  'CreatorProfile',
  {
    userid: { type: DataTypes.INTEGER, primaryKey: true },
    title: DataTypes.STRING(32),
    // Older apps continue using theme for Spotlight and Stripes.
    coverId: { type: DataTypes.INTEGER, field: 'cover_id' },
    theme: DataTypes.STRING(24),
    frame: DataTypes.STRING(16),
    motion: DataTypes.STRING(24),
    reservedUntil: DataTypes.DATE,
    impression: DataTypes.DATE,
    dismissal: DataTypes.DATE,
    portfolio: DataTypes.DATE,
    support: DataTypes.DATE,
  },
  { tableName: 'creator_profiles', timestamps: false }
);
