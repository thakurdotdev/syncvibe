import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `
 ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS frame varchar(16);
 CREATE TABLE IF NOT EXISTS profile_themes (
 id serial PRIMARY KEY, name varchar(36) NOT NULL, image text NOT NULL,
 accent varchar(7) NOT NULL, premium boolean NOT NULL, status varchar(12) NOT NULL
 );
 ALTER TABLE profile_themes ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
 ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS cover_id integer REFERENCES profile_themes(id);
 INSERT INTO profile_themes(name,image,accent,premium,status)
 SELECT * FROM (VALUES
 ('Saffron','/profile-covers/1.jpg','#c76e46',false,'published'),
 ('Blue hour','/profile-covers/2.jpg','#706b99',true,'published'),
 ('Evergreen','/profile-covers/3.jpg','#759a8b',false,'published'),
 ('Moonlight','/profile-covers/4.jpg','#364878',true,'published'),
 ('Rosewater','/profile-covers/5.jpg','#ca798f',true,'draft'),
 ('Alpine','/profile-covers/6.jpg','#5e92b0',false,'archived')
 ) AS seed(name,image,accent,premium,status)
 WHERE NOT EXISTS (SELECT 1 FROM profile_themes);
 `,
    { transaction }
  );
};
