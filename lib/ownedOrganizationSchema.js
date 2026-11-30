module.exports = `
CREATE TABLE owned_organizations (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  slug text NOT NULL UNIQUE CHECK (char_length(slug) BETWEEN 2 AND 63 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE owned_organization_members (
  organization_id uuid NOT NULL REFERENCES owned_organizations(id) ON DELETE CASCADE,
  auth_user_id text NOT NULL CHECK (char_length(auth_user_id) BETWEEN 1 AND 255),
  role text NOT NULL CHECK (role IN ('owner','admin','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, auth_user_id)
);
CREATE INDEX idx_owned_org_member_identity ON owned_organization_members(auth_user_id);
`;
