module.exports = `
ALTER TABLE projects ADD COLUMN owned_organization_id uuid REFERENCES owned_organizations(id) ON DELETE RESTRICT;
CREATE INDEX idx_projects_owned_organization ON projects(owned_organization_id, name, id);

CREATE TABLE owned_organization_settings (
  organization_id uuid NOT NULL REFERENCES owned_organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  value text,
  PRIMARY KEY(organization_id, key)
);

CREATE TABLE owned_organization_bootstrap_receipts (
  key text PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES owned_organizations(id) ON DELETE RESTRICT,
  project_count integer NOT NULL,
  setting_count integer NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
`;
