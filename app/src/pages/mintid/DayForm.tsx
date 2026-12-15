import type { Dispatch, SetStateAction } from "react";
import type { Boot } from "../../lib/api";
import { fmtDate, fmtNum, parseNum, weekdayIdx } from "../../lib/format";
import { ADMIN_ONLY_TYPES, DAY_TYPES, FIRM_PAID_FREE_TEXT, FLEXFRI, LOCATION_NOTE_TYPES, LUNCH_OPTIONS, PARTIAL_ABSENCE_TYPES, WEEKDAYS_LONG } from "./constants";
import { HALF_HOLIDAY } from "../../lib/ferie";
import { zeroDayLabel } from "../../lib/norm";
import { workHours } from "./time";
import { OPGAVEARTER, artForCompany, companiesForArt, groupTasks, opgaveartLabel, tasksForArt, opgaveartEnabled, type Opgaveart } from "../../lib/opgaveart";
import { TimePicker } from "./TimePicker";
import type { AllocLine, DayFormState } from "./types";

/** Afledte tal for formularen (beregnes i MinTid, som i originalen). */
export type FormTotals = {
  /** Arbejdsdag (Kontor / Andet sted / Rejsedag). */
  isWorkDay: boolean;
  /** Heldags-fravær med fraværstimer. */
  isAbsenceDay: boolean;
  /** Dagens arbejdstimer. */
  total: number;
  /** Fordelte timer. */
  allocated: number;
  /** Tilbage at fordele. */
  remaining: number;
  /** Fremdrift i procent (max 100). */
  pct: number;
  over: boolean;
  done: boolean;
  /** Opgavetype er obligatorisk. */
  taskRequired: boolean;
};

type Props = {
  form: DayFormState;
  setForm: Dispatch<SetStateAction<DayFormState | null>>;
  date: string;
  boot: Boot;
  normHours: number;
  totals: FormTotals;
  /** Enkel visning (fx Topas Travel): ingen timefordeling. */
  simple?: boolean;
  /** Vagttelefon (fx Topas Travel): felt til vagttelefon-timer, også på en dag uden arbejde ("Ingen"). */
  oncall?: boolean;
  patch: (p: Partial<DayFormState>) => void;
  updateAlloc: (idx: number, p: Partial<AllocLine>) => void;
  missingTask: (line: AllocLine) => boolean;
  /** Delvist fravær (timer) på en arbejdsdag. */
  partialAbsence: () => number;
  onSaveDefaults: () => void;
  /** "➕ Tilføj linje": tilføjer en tom linje og gemmer dagen, hvis den forrige linje er udfyldt. */
  onAddLine: () => void;
  /** Valg af dagtype (MinTid spørger først, hvis skiftet sletter dagens timer). */
  onPickType: (type: string) => void;
  /** Navne på alle selskaber/projekter (også inaktive), så en gemt linje vises selv om den ikke er en aktuel valgmulighed. */
  companyNames: Record<number, string>;
  /** Perioden er låst (økonomi-lås, lønkørt eller leder-godkendt for medarbejderen): dagen kan ses, men ikke rettes. */
  locked?: boolean;
};

export function DayForm({ form, setForm, date, boot, normHours, totals, simple = false, oncall = false, patch, updateAlloc, missingTask, partialAbsence, onSaveDefaults, onAddLine, onPickType, companyNames, locked = false }: Props) {
  const { isWorkDay, isAbsenceDay, total, allocated, remaining, pct, over, done, taskRequired } = totals;
  // "Andet – firmabetalt (fritekst)" kan kun vælges af admins; en dag der allerede har typen viser den stadig.
  const isAdmin = !!boot.employee?.is_admin;
  // Projekt/Drift på timelinjen (lib/opgaveart.ts): vises, når personen kan vælge både projekter og selskaber.
  const artOn = opgaveartEnabled(boot.employee?.id);
  const showArt = artOn && companiesForArt("projekt", boot.companies, boot.company_kinds).length > 0 && companiesForArt("drift", boot.companies, boot.company_kinds).length > 0;
  const hasTaskKinds = artOn && boot.task_options.some(o => boot.task_kinds[o]);
  /** Linjens art: valgt selskab/projekt bestemmer; ellers det, der er valgt i Projekt/drift. */
  const lineArt = (line: AllocLine): Opgaveart | "" => !artOn ? "" : (line.company_id ? artForCompany(boot.company_kinds[Number(line.company_id)]) : "") || line.kind || "";
  /** Skift af Projekt/drift: selskab/projekt af den anden art nulstilles, og ved Drift også en projektopgavetype. */
  const pickArt = (idx: number, line: AllocLine, art: Opgaveart | "") => updateAlloc(idx, {
    kind: art,
    ...(art && line.company_id && artForCompany(boot.company_kinds[Number(line.company_id)]) !== art ? { company_id: "" } : {}),
    ...(art === "drift" && boot.task_kinds[line.task_type] === "projekt" ? { task_type: "" } : {})
  });
  const allowed = (t: string) => isAdmin || !ADMIN_ONLY_TYPES.includes(t) || form.day_type === t || form.extra_abs === t;
  return <section className="dayform"><h2>{WEEKDAYS_LONG[weekdayIdx(date)]} {fmtDate(date)}</h2>{normHours > 0 && <span className="muted">Normal arbejdstid: {fmtNum(normHours)} timer</span>}{zeroDayLabel(date) && <span className="muted">📅 Nuldag: {zeroDayLabel(date)}. Ingen normtid i dag.</span>}<fieldset className="lockable" disabled={locked}><div className="types">{DAY_TYPES.filter(([type]) => allowed(type)).map(([type, icon]) => <button className={"type" + (form.day_type === type ? " sel" : "")} onClick={() => onPickType(type)} key={type}><span>{icon}</span> {type}</button>)}</div>{LOCATION_NOTE_TYPES.includes(form.day_type) && <input className="wide" placeholder={form.day_type === "Rejsedag" ? "Hvor? (fx Vietnam)" : "Hvor? (fx hjemmefra)"} value={form.location_note} onChange={e => patch({
      location_note: e.target.value
    })} />}{isAbsenceDay && <div className="row">{form.day_type === FLEXFRI ? <label>Timer<input className="hours" value={fmtNum(normHours)} disabled={true} title="En hel flexfri-dag er altid dagens normtid. Delvis flexfri: vælg arbejdsdag og brug &quot;Fravær/ferie samme dag?&quot;" /></label> : <label>Fraværstimer<input className="hours" inputMode="decimal" value={form.absence_hours} onChange={e => patch({
          absence_hours: e.target.value
        })} /></label>}{form.day_type === "Andet – firmabetalt" && <label>Hvilken slags? (kode 50)<select value={form.absence_choice} onChange={e => patch({
          absence_choice: e.target.value
        })}><option value="">— vælg —</option>{(boot.andet_valg || []).map(o => <option key={o}>{o}</option>)}</select></label>}{form.day_type === FIRM_PAID_FREE_TEXT && <label>Hvilken slags? (kode 50 — fritekst)<input value={form.absence_note} placeholder="Beskriv fraværet …" onChange={e => patch({
          absence_note: e.target.value
        })} /></label>}{form.day_type === FLEXFRI && <label>Hvilken slags? (fritekst — trækkes fra i Kontrol)<input value={form.absence_note} placeholder="fx flexfri, privat gøremål …" onChange={e => patch({
          absence_note: e.target.value
        })} /></label>}</div>}{isWorkDay && <div className="row"><label>Mødt<TimePicker value={form.time_in} onChange={v => patch({
          time_in: v,
          work_hours: fmtNum(workHours(v, form.time_out, form.lunch_min, partialAbsence()))
        })} /></label><label>Gået<TimePicker value={form.time_out} onChange={v => patch({
          time_out: v,
          work_hours: fmtNum(workHours(form.time_in, v, form.lunch_min, partialAbsence()))
        })} /></label><label>Frokost<select value={form.lunch_min} onChange={e => {
          const lunch = Number(e.target.value);
          patch({
            lunch_min: lunch,
            work_hours: fmtNum(workHours(form.time_in, form.time_out, lunch, partialAbsence()))
          });
        }}>{[...new Set([...LUNCH_OPTIONS, form.lunch_min])].sort((a, b) => a - b).map(m => <option value={m} key={m}>{m} min</option>)}</select></label><label>Arbejdstimer (mødt − gået − frokost − fravær)<input className="hours" value={form.work_hours} disabled={true} title="Beregnes automatisk af mødt, gået og frokost" /></label></div>}{isWorkDay && <div className="row extraabs"><label>🤒 Fravær/ferie samme dag? (læge, delvis sygdom, ½ feriedag …)<select value={form.extra_abs} onChange={e => {
          const abs = e.target.value;
          // ½ feriedag dækker halvdelen af dagens normtid. Ny fraværstype starter med 1 time;
          // skift mellem fraværstyper beholder timerne.
          const halfNorm = Math.round(normHours / 2 * 100) / 100;
          const resetHours = abs === HALF_HOLIDAY || form.extra_abs === HALF_HOLIDAY || !form.extra_abs;
          const absHours = !abs ? 0 : abs === HALF_HOLIDAY ? halfNorm : resetHours ? 1 : parseNum(form.absence_hours) || 0;
          patch({
            extra_abs: abs,
            ...(abs && resetHours ? {
              absence_hours: fmtNum(absHours)
            } : {}),
            work_hours: fmtNum(workHours(form.time_in, form.time_out, form.lunch_min, absHours))
          });
        }}><option value="">Intet fravær</option>{PARTIAL_ABSENCE_TYPES.filter(allowed).map(o => <option key={o}>{o}</option>)}</select></label>{form.extra_abs && <label>{form.extra_abs === HALF_HOLIDAY ? "Ferietimer" : "Fraværstimer"}<input className="hours" inputMode="decimal" value={form.absence_hours} onChange={e => patch({
          absence_hours: e.target.value,
          work_hours: fmtNum(workHours(form.time_in, form.time_out, form.lunch_min, parseNum(e.target.value) || 0))
        })} /></label>}{form.extra_abs === "Andet – firmabetalt" && <label>Hvilken slags? (kode 50)<select value={form.absence_choice} onChange={e => patch({
          absence_choice: e.target.value
        })}><option value="">— vælg —</option>{(boot.andet_valg || []).map(o => <option key={o}>{o}</option>)}</select></label>}{form.extra_abs === FIRM_PAID_FREE_TEXT && <label>Hvilken slags? (kode 50 — fritekst)<input value={form.absence_note} placeholder="Beskriv fraværet …" onChange={e => patch({
          absence_note: e.target.value
        })} /></label>}{form.extra_abs === FLEXFRI && <label>Hvilken slags? (fritekst — trækkes fra i Kontrol)<input value={form.absence_note} placeholder="fx flexfri, privat gøremål …" onChange={e => patch({
          absence_note: e.target.value
        })} /></label>}</div>}{isWorkDay && form.extra_abs && (() => {
      const sum = (parseNum(form.work_hours) || 0) + (parseNum(form.absence_hours) || 0);
      const diff = Math.round((sum - normHours) * 100) / 100;
      return <p className={"small " + (Math.abs(diff) > 0.01 ? "warn" : "muted")}>Arbejde + fravær = {fmtNum(sum)} t{Math.abs(diff) > 0.01 ? ` — afvigelse ${diff > 0 ? "+" : ""}${fmtNum(diff)} t fra normal tid` : " (= normal tid)"}</p>;
    })()}{oncall && <div className="row oncall"><label>📞 Vagttelefon (timer)<input className="hours" inputMode="decimal" placeholder="0" value={form.oncall_hours} title="Timer på vagttelefonen denne dag" onChange={e => patch({
          oncall_hours: e.target.value
        })} /></label><span className="muted small">Vises for sig selv og tæller ikke med i arbejdstid eller saldo</span></div>}<input className="wide" placeholder="Note om dagen (fx været til kursus, fysio …)" value={form.note} onChange={e => patch({
      note: e.target.value
    })} />{isWorkDay && !simple && <><h3>Timefordeling</h3><table className="alloc"><thead><tr>{showArt && <th>Projekt/drift</th>}<th>{showArt ? "Projekt/selskab" : "Virksomhed/projekt"}</th>{boot.task_options.length > 0 && <th>Opgavetype</th>}<th>Timer</th><th>Opgavenote</th><th /></tr></thead><tbody>{form.allocations.map((line, idx) => {
            const art = lineArt(line);
            const comps = companiesForArt(art, boot.companies, boot.company_kinds);
            const tasks = tasksForArt(art, boot.task_options, boot.task_kinds);
            return <tr key={idx}>{showArt && <td className="a-kind" data-label="Projekt/drift"><select value={art} onChange={e => pickArt(idx, line, e.target.value as Opgaveart | "")}><option value="">— vælg —</option>{OPGAVEARTER.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></td>}<td className="a-comp" data-label={art === "projekt" ? "Projekt" : art === "drift" ? "Selskab" : "Virksomhed/projekt"}><select value={line.company_id || ""} onChange={e => updateAlloc(idx, {
                company_id: e.target.value
              })}><option value="">{art === "projekt" ? "— vælg projekt —" : art === "drift" ? "— vælg selskab —" : "— vælg —"}</option>{comps.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}{line.company_id && !boot.companies.some(c => c.id === Number(line.company_id)) && <option value={line.company_id}>{companyNames[Number(line.company_id)] || "#" + line.company_id} (ikke valgbar)</option>}</select></td>{boot.task_options.length > 0 && <td className="a-task" data-label="Opgavetype"><select value={line.task_type} className={missingTask(line) ? "mangler" : ""} onChange={e => updateAlloc(idx, {
                task_type: e.target.value
              })}><option value="">{taskRequired ? "— vælg —" : "—"}</option>{art === "drift" || !hasTaskKinds ? tasks.map(o => <option key={o}>{o}</option>) : groupTasks(tasks, boot.task_kinds).map(g => <optgroup key={g.label} label={g.label}>{g.options.map(o => <option key={o}>{o}</option>)}</optgroup>)}{line.task_type && !tasks.includes(line.task_type) && <option value={line.task_type}>{line.task_type} ({boot.task_options.includes(line.task_type) ? opgaveartLabel(boot.task_kinds[line.task_type]).toLowerCase() : "udgået"})</option>}</select></td>}<td className="a-hours" data-label="Timer"><input className="hours" inputMode="decimal" value={line.hours} onChange={e => updateAlloc(idx, {
                hours: e.target.value
              })} /></td><td className="a-note" data-label="Opgavenote"><input value={line.task_note} onChange={e => updateAlloc(idx, {
                task_note: e.target.value
              })} /></td><td className="a-del">{!locked && <button className="ghost x" title="Fjern linje" onClick={() => setForm(prev => ({
                ...(prev as DayFormState),
                allocations: (prev as DayFormState).allocations.filter((_l, i) => i !== idx)
              }))}>✕</button>}</td></tr>;
          })}</tbody></table>{!locked && <div className="row allocbtns"><button className="ghost" title="Tilføj en ny linje (den forrige linje gemmes automatisk, når den er udfyldt)" onClick={onAddLine}>➕ Tilføj linje</button>{boot.defaults.length > 0 && <button className="ghost" title="Fordel dagens timer efter din gemte standard" onClick={() => {
          const hours = parseNum(form.work_hours) || 0;
          setForm(prev => ({
            ...(prev as DayFormState),
            allocations: boot.defaults.map(d => ({
              company_id: String(d.company_id),
              task_type: "",
              hours: fmtNum(Math.round(Number(d.share) * hours * 100) / 100),
              task_note: ""
            }))
          }));
        }}>⭐ Brug standardfordeling</button>}<button className="ghost" title="Gem denne fordeling som din standard" onClick={onSaveDefaults}>💾 Gem som standard</button></div>}<div className="progresswrap"><div className="progressbar"><div style={{
            width: `${pct}%`,
            background: over ? "#ff7b73" : done ? "var(--ok)" : "var(--ice)"
          }} /></div><div className={"progresstext " + (done ? "ok" : over ? "error" : remaining > 0 ? "warn" : "muted")}>{done && `✅ Alle ${fmtNum(total)} timer er fordelt`}{!done && remaining > 0 && `${fmtNum(allocated)} af ${fmtNum(total)} timer fordelt — ${fmtNum(remaining)} tilbage`}{over && `❌ Fordelt ${fmtNum(allocated)} — mere end dagens ${fmtNum(total)} t`}</div></div></>}</fieldset></section>;
}
