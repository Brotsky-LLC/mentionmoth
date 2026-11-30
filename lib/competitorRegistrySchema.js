// Built into migration 14. The registry is a durable project-scoped identity; raw observations
// remain with their source answers so rescoring or retrying an answer never leaves stale evidence.
module.exports = `
  INSERT INTO id_prefixes (table_name, prefix) VALUES ('project_competitors', 'cmp');
  CREATE TABLE project_competitors (
    id text PRIMARY KEY DEFAULT generate_prefixed_id('cmp'),
    project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    canonical_key text NOT NULL CHECK (char_length(canonical_key) BETWEEN 2 AND 100),
    name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
    website_url text,
    logo_url text,
    logo_updated_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_id, canonical_key)
  );
  CREATE FUNCTION mm_competitor_key(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
    SELECT lower(regexp_replace(normalize(trim(value)), '[^[:alnum:]]', '', 'g'))
  $fn$;
  CREATE FUNCTION mm_competitor_array(value jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
    SELECT CASE WHEN jsonb_typeof(value)='array' THEN value ELSE '[]'::jsonb END
  $fn$;
  CREATE FUNCTION mm_competitor_aliases(project_name text, website text, brands jsonb, configured jsonb)
  RETURNS TABLE(alias_key text, canonical text, label text, own boolean) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
    SELECT DISTINCT ON (alias_key) alias_key, canonical, label, own FROM (
      SELECT mm_competitor_key(t) alias_key, mm_competitor_key(c->>'name') canonical, c->>'name' label, false own, seq
      FROM jsonb_array_elements(mm_competitor_array(configured)) WITH ORDINALITY AS cfg(c, seq)
      CROSS JOIN LATERAL (
        SELECT c->>'name' t UNION ALL SELECT value FROM jsonb_array_elements_text(mm_competitor_array(c->'terms'))
      ) terms
      WHERE char_length(trim(c->>'name')) BETWEEN 2 AND 100
      UNION ALL
      SELECT mm_competitor_key(t), mm_competitor_key(t), NULL, true, 0
      FROM (
        SELECT project_name t UNION ALL SELECT website UNION ALL SELECT regexp_replace(website, '^www\\.', '', 'i')
        UNION ALL SELECT value FROM jsonb_array_elements_text(mm_competitor_array(brands))
      ) brand_terms
    ) aliases WHERE char_length(alias_key)>=2 AND char_length(canonical) BETWEEN 2 AND 100
    ORDER BY alias_key, own DESC, seq
  $fn$;

  CREATE FUNCTION mm_competitor_names(tracked jsonb, judge jsonb, tools jsonb)
  RETURNS TABLE(raw_key text, name text, strong boolean) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
    SELECT mm_competitor_key(trim(value)), trim(value), strong FROM (
      SELECT value, true strong FROM jsonb_array_elements_text(mm_competitor_array(tracked))
      UNION ALL
      SELECT value, true FROM jsonb_array_elements_text(mm_competitor_array(judge->'alternatives_named'))
      UNION ALL
      SELECT value, false FROM jsonb_array_elements_text(mm_competitor_array(
        CASE WHEN jsonb_typeof(judge->'alternatives_named')='array' THEN '[]'::jsonb ELSE tools END))
    ) n WHERE char_length(trim(value)) BETWEEN 2 AND 80
  $fn$;

  CREATE FUNCTION mm_record_response_competitors() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
    IF NEW.status <> 'ok' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND
      ROW(NEW.status,NEW.competitors,NEW.judge,NEW.tools_mentioned) IS NOT DISTINCT FROM
      ROW(OLD.status,OLD.competitors,OLD.judge,OLD.tools_mentioned) THEN RETURN NEW; END IF;
    INSERT INTO project_competitors (project_id, canonical_key, name)
    SELECT NEW.project_id, COALESCE(a.canonical,f.raw_key), min(COALESCE(a.label,f.name))
    FROM mm_competitor_names(NEW.competitors::jsonb,NEW.judge::jsonb,NEW.tools_mentioned::jsonb) f
    LEFT JOIN LATERAL (
      SELECT names.* FROM projects p, LATERAL mm_competitor_aliases(p.name,p.target_domain,p.brand_terms::jsonb,p.competitor_terms::jsonb) names
      WHERE p.id=NEW.project_id AND names.alias_key=f.raw_key
    ) a ON true
    WHERE NOT COALESCE(a.own,false) AND char_length(f.raw_key)>=2
    GROUP BY COALESCE(a.canonical,f.raw_key) ORDER BY COALESCE(a.canonical,f.raw_key)
    ON CONFLICT (project_id,canonical_key) DO NOTHING;
    RETURN NEW;
  END
  $fn$;
  CREATE TRIGGER mm_record_response_competitors AFTER INSERT OR UPDATE OF status, competitors, judge, tools_mentioned ON responses
    FOR EACH ROW EXECUTE FUNCTION mm_record_response_competitors();

  CREATE FUNCTION mm_record_tracked_competitors() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
    INSERT INTO project_competitors (project_id, canonical_key, name)
    SELECT NEW.id,a.canonical,min(a.label) FROM mm_competitor_aliases(NEW.name,NEW.target_domain,NEW.brand_terms::jsonb,NEW.competitor_terms::jsonb) a
    WHERE NOT a.own AND a.alias_key=a.canonical
    GROUP BY a.canonical ORDER BY a.canonical ON CONFLICT (project_id,canonical_key) DO NOTHING;
    RETURN NEW;
  END
  $fn$;
  CREATE TRIGGER mm_record_tracked_competitors AFTER INSERT OR UPDATE OF competitor_terms ON projects
    FOR EACH ROW EXECUTE FUNCTION mm_record_tracked_competitors();
`;
