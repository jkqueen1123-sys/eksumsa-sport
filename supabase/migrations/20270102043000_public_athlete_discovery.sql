-- Public athlete discovery metadata and scoped read interface.
-- Safe to re-run: all column additions and object definitions are idempotent.

ALTER TABLE public.sports_athletes
  ADD COLUMN IF NOT EXISTS nickname text;

ALTER TABLE public.sports_athlete_sports
  ADD COLUMN IF NOT EXISTS team_name text,
  ADD COLUMN IF NOT EXISTS playing_position text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='sports_athletes_nickname_length_check'
      AND conrelid='public.sports_athletes'::regclass
  ) THEN
    ALTER TABLE public.sports_athletes
      ADD CONSTRAINT sports_athletes_nickname_length_check
      CHECK (nickname IS NULL OR char_length(nickname) <= 60);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='sports_athlete_sports_team_name_length_check'
      AND conrelid='public.sports_athlete_sports'::regclass
  ) THEN
    ALTER TABLE public.sports_athlete_sports
      ADD CONSTRAINT sports_athlete_sports_team_name_length_check
      CHECK (team_name IS NULL OR char_length(team_name) <= 80);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='sports_athlete_sports_playing_position_length_check'
      AND conrelid='public.sports_athlete_sports'::regclass
  ) THEN
    ALTER TABLE public.sports_athlete_sports
      ADD CONSTRAINT sports_athlete_sports_playing_position_length_check
      CHECK (playing_position IS NULL OR char_length(playing_position) <= 80);
  END IF;
END $$;

-- Restricted internal view. Public clients use the scoped function below.
CREATE OR REPLACE VIEW public.sports_athlete_directory
WITH (security_invoker = true)
AS
SELECT
  a.id AS athlete_id,
  a.full_name,
  a.class_name,
  a.football_player_id,
  array_agg(DISTINCT s.sport_key ORDER BY s.sport_key) AS sport_keys,
  COALESCE(NULLIF(BTRIM(a.nickname), ''), NULLIF(BTRIM(p.nickname), '')) AS nickname,
  COALESCE(team_info.team_names, ARRAY[]::text[]) AS team_names,
  COALESCE(position_info.positions, ARRAY[]::text[]) AS positions
FROM public.sports_athletes a
JOIN public.sports_athlete_sports s
  ON s.athlete_id = a.id
LEFT JOIN public.ballon_dor_players p
  ON p.id = a.football_player_id
LEFT JOIN LATERAL (
  SELECT ARRAY(
    SELECT DISTINCT q.team_name
    FROM (
      SELECT NULLIF(BTRIM(s.team_name), '') AS team_name
      UNION
      SELECT NULLIF(BTRIM(f.team_name), '') AS team_name
      FROM public.football_competition_registrations f
      WHERE f.player_id = a.football_player_id
        AND f.status = 'registered'
    ) q
    WHERE q.team_name IS NOT NULL
    ORDER BY q.team_name
  ) AS team_names
) team_info ON true
LEFT JOIN LATERAL (
  SELECT ARRAY(
    SELECT DISTINCT q.position
    FROM (
      SELECT NULLIF(BTRIM(s.playing_position), '') AS position
      UNION
      SELECT NULLIF(BTRIM(p.position), '') AS position
      WHERE p.position IS NOT NULL AND p.position <> 'unknown'
    ) q
    WHERE q.position IS NOT NULL
    ORDER BY q.position
  ) AS positions
) position_info ON true
WHERE a.registration_status = 'approved'
  AND s.status = 'approved'
GROUP BY a.id, a.full_name, a.class_name, a.football_player_id, a.nickname,
         p.nickname, team_info.team_names, position_info.positions;

REVOKE ALL ON public.sports_athlete_directory FROM anon, authenticated;

-- Scoped public interface: only approved public profile fields are returned.
CREATE OR REPLACE FUNCTION public.get_public_sports_athlete_directory()
RETURNS TABLE (
  athlete_id uuid,
  full_name text,
  class_name text,
  football_player_id text,
  sport_keys text[],
  nickname text,
  team_names text[],
  positions text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    a.id AS athlete_id,
    a.full_name,
    a.class_name,
    a.football_player_id,
    array_agg(DISTINCT s.sport_key ORDER BY s.sport_key) AS sport_keys,
    COALESCE(NULLIF(BTRIM(a.nickname), ''), NULLIF(BTRIM(p.nickname), '')) AS nickname,
    COALESCE(team_info.team_names, ARRAY[]::text[]) AS team_names,
    COALESCE(position_info.positions, ARRAY[]::text[]) AS positions
  FROM public.sports_athletes a
  JOIN public.sports_athlete_sports s
    ON s.athlete_id = a.id
   AND s.status = 'approved'
  LEFT JOIN public.ballon_dor_players p
    ON p.id = a.football_player_id
   AND p.roster_visible = true
   AND p.identity_status <> 'suspended'
  LEFT JOIN LATERAL (
    SELECT ARRAY(
      SELECT DISTINCT q.team_name
      FROM (
        SELECT NULLIF(BTRIM(s.team_name), '') AS team_name
        UNION
        SELECT NULLIF(BTRIM(f.team_name), '') AS team_name
        FROM public.football_competition_registrations f
        WHERE f.player_id = a.football_player_id
          AND f.team_name = 'EKSUMSA'
          AND f.status = 'registered'
          AND p.id IS NOT NULL
      ) q
      WHERE q.team_name IS NOT NULL
      ORDER BY q.team_name
    ) AS team_names
  ) team_info ON true
  LEFT JOIN LATERAL (
    SELECT ARRAY(
      SELECT DISTINCT q.position
      FROM (
        SELECT NULLIF(BTRIM(s.playing_position), '') AS position
        UNION
        SELECT NULLIF(BTRIM(p.position), '') AS position
        WHERE p.position IS NOT NULL AND p.position <> 'unknown'
      ) q
      WHERE q.position IS NOT NULL
      ORDER BY q.position
    ) AS positions
  ) position_info ON true
  WHERE a.registration_status = 'approved'
  GROUP BY a.id, a.full_name, a.class_name, a.football_player_id, a.nickname,
           p.nickname, team_info.team_names, position_info.positions
$function$;

REVOKE ALL ON FUNCTION public.get_public_sports_athlete_directory() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_sports_athlete_directory() TO anon, authenticated;
