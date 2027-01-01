import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
} from 'sequelize';
import sequelize from '@/utils/sequelize';
export class ProfileTheme extends Model<
  InferAttributes<ProfileTheme>,
  InferCreationAttributes<ProfileTheme>
> {
  declare id: CreationOptional<number>;
  declare revision: CreationOptional<number>;
  declare name: string;
  declare image: string;
  declare premium: boolean;
  declare accent: string;
  declare status: string;
}
ProfileTheme.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    revision: { type: DataTypes.INTEGER, defaultValue: 1 },
    name: DataTypes.STRING(36),
    image: DataTypes.TEXT,
    premium: DataTypes.BOOLEAN,
    accent: DataTypes.STRING(7),
    status: DataTypes.STRING(12),
  },
  { sequelize, tableName: 'profile_themes', timestamps: false }
);
export function themeView(t: ProfileTheme) {
  const { id, name, image, premium, accent } = t;
  return {
    id: String(id),
    name,
    premium,
    accent,
    image: image.startsWith('/')
      ? new URL(image, process.env.CLIENT_URL || 'https://syncvibe.thakur.dev').href
      : image,
  };
}
