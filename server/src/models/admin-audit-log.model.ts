import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
} from 'sequelize';
import sequelize from '@/utils/sequelize';

/**
 * One action taken from the admin portal. Rows are only ever added. The table is created by
 * `src/migrations/025_admin_portal.ts`.
 */
class AdminAuditLog extends Model<
  InferAttributes<AdminAuditLog>,
  InferCreationAttributes<AdminAuditLog>
> {
  declare id: CreationOptional<number>;
  declare actorId: number | null;
  declare action: string;
  declare targetUserId: number | null;
  declare targetLabel: string | null;
  declare reason: string | null;
  declare details: Record<string, unknown> | null;
  declare ipAddress: string | null;
  declare createdAt: CreationOptional<Date>;
}

AdminAuditLog.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    actorId: { type: DataTypes.INTEGER, field: 'actor_id', allowNull: true },
    action: { type: DataTypes.TEXT, allowNull: false },
    targetUserId: { type: DataTypes.INTEGER, field: 'target_user_id', allowNull: true },
    targetLabel: { type: DataTypes.TEXT, field: 'target_label', allowNull: true },
    reason: { type: DataTypes.TEXT, allowNull: true },
    details: { type: DataTypes.JSONB, allowNull: true },
    ipAddress: { type: DataTypes.TEXT, field: 'ip_address', allowNull: true },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  { sequelize, tableName: 'admin_audit_log', modelName: 'AdminAuditLog', timestamps: false }
);

export default AdminAuditLog;
