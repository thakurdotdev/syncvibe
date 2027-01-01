import { DataTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';

export const Feedback = sequelize.define(
  'Feedback',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    kind: { type: DataTypes.TEXT, allowNull: false },
    supportUserId: DataTypes.INTEGER,
    message: { type: DataTypes.STRING(2000), allowNull: false },
    appVersion: { type: DataTypes.STRING(32), allowNull: false },
    details: { type: DataTypes.JSONB, allowNull: true },
    reviewed: { type: DataTypes.BOOLEAN, defaultValue: false, allowNull: false },
  },
  { tableName: 'app_feedback', underscored: true, updatedAt: false, timestamps: true }
);
