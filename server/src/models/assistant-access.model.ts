import { DataTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';

export const AssistantAccess = sequelize.define(
  'AssistantAccess',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    everyone: { type: DataTypes.BOOLEAN, allowNull: false },
  },
  { tableName: 'assistant_access', timestamps: false }
);
