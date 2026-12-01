// Invite identities and secrets are deliberately separate from Clerk's org system.
module.exports = `
CREATE TABLE owned_organization_invitations (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES owned_organizations(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  secret_hash text NOT NULL UNIQUE CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  invited_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  revoked_at timestamptz,
  accepted_at timestamptz,
  accepted_by text,
  CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
  CHECK (revoked_at IS NULL OR accepted_at IS NULL)
);
CREATE INDEX idx_owned_invite_recent ON owned_organization_invitations (organization_id, created_at DESC, id DESC);
CREATE INDEX idx_owned_invite_address ON owned_organization_invitations (organization_id, email);
`;
