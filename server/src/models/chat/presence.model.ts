import { DataTypes, Model, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import sequelize from '@/utils/sequelize';

class ChatPresence extends Model<
  InferAttributes<ChatPresence>,
  InferCreationAttributes<ChatPresence>
> {
  declare userId: number;
  declare lastSeenAt: Date;
}

ChatPresence.init(
  {
    userId: { type: DataTypes.INTEGER, primaryKey: true, field: 'user_id' },
    lastSeenAt: { type: DataTypes.DATE, allowNull: false, field: 'last_seen_at' },
  },
  { sequelize, modelName: 'ChatPresence', tableName: 'chat_presence', timestamps: false }
);

export default ChatPresence;
