import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { fmtDate, weekdayIdx } from "../../lib/format";
import type { ZeroDay } from "../../lib/norm";
import { WEEKDAYS_LONG } from "../mintid/constants";

/**
 * Nuldage (zero_days): helligdage og firmabetalte fridage, hvor normtiden er 0 for alle.
 * Dagen er ikke 🔴 i Min tid og trækker ikke fra i Kontrol/ÅTD saldo. Kun admin.
 */
export function Nuldage({ flash }: { flash: (msg: string) => void }) {
  const [days, setDays] = useState<ZeroDay[]>([]);
  const [day, setDay] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api.zeroDays().then(setDays).catch(e => flash("❌ " + (e as Error).message));
  useEffect(() => {
    load();
  }, []);
  const add = async () => {
    if (!day || !label.trim()) {
      flash("⚠️ Vælg en dato og skriv hvad dagen er");
      return;
    }
    setBusy(true);
    try {
      await api.saveZeroDay(day, label.trim());
      flash(`✓ ${fmtDate(day)} er nu en nuldag`);
      setDay("");
      setLabel("");
      load();
    } catch (e) {
      flash("❌ " + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (z: ZeroDay) => {
    if (!window.confirm(`Fjern ${fmtDate(z.day)} (${z.label}) som nuldag?`)) {
      return;
    }
    try {
      await api.deleteZeroDay(z.day);
      flash(`✓ ${fmtDate(z.day)} er ikke længere en nuldag`);
      load();
    } catch (e) {
      flash("❌ " + (e as Error).message);
    }
  };
  return <div><p className="muted">Helligdage og firmabetalte fridage. På en nuldag er normtiden 0 for alle: dagen mangler ikke i Min tid og trækker ikke fra i Kontrol og ÅTD saldo. Timer registreret på dagen tæller stadig.</p><table className="datatable admin slim"><thead><tr><th>Dato</th><th>Ugedag</th><th>Hvad</th><th /></tr></thead><tbody>{days.map(z => <tr key={z.day}><td>{fmtDate(z.day)}</td><td>{WEEKDAYS_LONG[weekdayIdx(z.day)]}</td><td>{z.label}</td><td><button className="ghost" title="Fjern nuldag" onClick={() => remove(z)}>✕</button></td></tr>)}{!days.length && <tr><td colSpan={4} className="muted">Ingen nuldage endnu.</td></tr>}</tbody></table><div className="nyrow"><input type="date" value={day} onChange={e => setDay(e.target.value)} /><input placeholder="Hvad er dagen? (fx Juledag (helligdag))" value={label} onChange={e => setLabel(e.target.value)} /><button className="primary" disabled={busy} onClick={add}>➕ Tilføj nuldag</button></div></div>;
}
