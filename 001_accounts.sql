CREATE TABLE bj_players (
 id text PRIMARY KEY, username text NOT NULL,
 pin_hash text NOT NULL, avatar text NOT NULL, colour text NOT NULL,
 is_owner integer NOT NULL DEFAULT 0, banned integer NOT NULL DEFAULT 0,
 created bigint NOT NULL, last_seen bigint NOT NULL, stats_since bigint NOT NULL DEFAULT 0,
 CHECK ((lower(username)='eman' AND is_owner=1) OR (lower(username)<>'eman' AND is_owner=0))
);
CREATE UNIQUE INDEX bj_unique_name ON bj_players(lower(username));
CREATE TABLE bj_sessions (
 digest text PRIMARY KEY, player text NOT NULL REFERENCES bj_players(id),
 expires bigint NOT NULL, kind text NOT NULL CHECK(kind IN ('login','device'))
);
CREATE INDEX bj_session_player ON bj_sessions(player);
CREATE TABLE bj_recovery (
 player text PRIMARY KEY REFERENCES bj_players(id), requested bigint NOT NULL,
 expires bigint NOT NULL, digest text, attempts integer NOT NULL DEFAULT 0
);
CREATE TABLE bj_limits (bucket text PRIMARY KEY, hits integer NOT NULL, expires bigint NOT NULL);
CREATE TABLE bj_settings (name text PRIMARY KEY, value text NOT NULL);
INSERT INTO bj_settings VALUES ('registration','open');
CREATE TABLE bj_audit (id text PRIMARY KEY, logged bigint NOT NULL, action text NOT NULL, subject text NOT NULL);
CREATE TABLE bj_matches (
 id text PRIMARY KEY, started bigint NOT NULL, finished bigint NOT NULL, mode text NOT NULL,
 winner text NOT NULL, replay text NOT NULL, events text NOT NULL, roster text NOT NULL
);
CREATE TABLE bj_results (
 player text NOT NULL REFERENCES bj_players(id), match_id text NOT NULL REFERENCES bj_matches(id),
 won integer NOT NULL, team integer, metrics text NOT NULL, PRIMARY KEY(player,match_id)
);
CREATE INDEX bj_results_match ON bj_results(match_id);
