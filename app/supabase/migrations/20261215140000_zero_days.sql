-- Nuldage (zero_days): datoer hvor normtiden er 0 for alle, fx helligdage og firmabetalte fridage
-- (24/12 og 31/12). En registreret arbejdsdag tæller stadig med sine timer; der mangler bare ingen
-- norm, så dagen hverken er 🔴 i Min tid eller trækker fra i Kontrol/ÅTD saldo (Gorm, 15. dec. 2026).
-- Læses af alle; oprettes og slettes kun af admin (Settings → Nuldage).

CREATE TABLE timereg.zero_days (
  day date PRIMARY KEY,
  label text NOT NULL,
  created_by integer REFERENCES timereg.employees(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE timereg.zero_days ENABLE ROW LEVEL SECURITY;

CREATE POLICY zd_select ON timereg.zero_days FOR SELECT TO authenticated USING (true);
CREATE POLICY zd_insert ON timereg.zero_days FOR INSERT TO authenticated WITH CHECK (timereg.me_is_admin());
CREATE POLICY zd_update ON timereg.zero_days FOR UPDATE TO authenticated USING (timereg.me_is_admin()) WITH CHECK (timereg.me_is_admin());
CREATE POLICY zd_delete ON timereg.zero_days FOR DELETE TO authenticated USING (timereg.me_is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON timereg.zero_days TO authenticated;

INSERT INTO timereg.zero_days (day, label) VALUES
  ('2026-12-24', 'Juleaftensdag (firmabetalt fridag)'),
  ('2026-12-25', 'Juledag (helligdag)'),
  ('2026-12-31', 'Nytårsaftensdag (firmabetalt fridag)');

NOTIFY pgrst, 'reload schema';
