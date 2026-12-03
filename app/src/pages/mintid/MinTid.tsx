import { useState, type Dispatch, type SetStateAction } from "react";
import { api, type Boot, type Period, type SessionEmployee } from "../../lib/api";
import { addDays, approvedByText, fmtDate, fmtNum, parseNum, weekdayIdx } from "../../lib/format";
import { PeriodSelect } from "../../components/PeriodPicker";
import { confirmDiscard } from "../settings/shared";
import { hasOncall, hasTaskTracking, isProjectHoursOnly } from "../../lib/departments";
import { ABSENCE_TYPES, absenceChoiceFor, absenceCodeFor, FLEXFRI, FREE_TEXT_TYPES, toDbDayType, WEEKDAYS_LONG, WORK_DAY_TYPES } from "./constants";
import { DayForm, type FormTotals } from "./DayForm";
import { NormUge } from "./NormUge";
import { dayStatusIcon, PeriodCalendar } from "./PeriodCalendar";
import type { AllocLine, DayFormState, DayPayload } from "./types";
import { lineReady, typeChangeDropsHours } from "./unsaved";
import type { MinTidState } from "./useMinTid";

type Props = {
  mt: MinTidState;
  /** Den valgte (eller aktuelle) lønperiode; App viser "Ingen aktiv lønperiode." når den mangler. */
  period: Period;
  boot: Boot;
  setBoot: Dispatch<SetStateAction<Boot | null>>;
  emp: SessionEmployee;
  periods: Period[];
  flash: (msg: string) => void;
};

const MISSING_COMPANY_MSG = "❌ Vælg virksomhed/projekt på alle timelinjer med timer";

/** Fanen "⏱️ Min tid": periodelinje, kalender, dagsformular, flere dage på én gang og gem-bjælke — og underfanen "Konfigurer normuge". */
export function MinTid({ mt, period, boot, setBoot, emp, periods, flash }: Props) {
  const [view, setView] = useState<"dage" | "normuge">("dage");
  const { dayStatus, form, setForm, saving, setSaving, bulkFrom, setBulkFrom, bulkTo, setBulkTo, proxyList, proxyEmp, setProxyEmp, economyApproved, leaderApproval, leaderLocked, normFor, beforeHired, reloadDays } = mt;
  const selectedDate = mt.selectedDate as string;

  /** Enkel visning (uden opgavestyring, fx Topas Travel): kun dagen, fravær og ferie; ingen timefordeling. Følger den, der registreres for. */
  const simple = !hasTaskTracking(proxyEmp ?? emp);
  /** Vagttelefon (fx Topas Travel): timer oveni normtiden, også på en dag uden arbejde. Følger den, der registreres for. */
  const oncall = hasOncall(proxyEmp ? proxyEmp.department : emp.department);
  const isWorkDay = form && WORK_DAY_TYPES.includes(form.day_type);
  const isAbsenceDay = form && ABSENCE_TYPES.includes(form.day_type);
  const total = isWorkDay && parseNum(form.work_hours) || 0;
  const allocated = form ? form.allocations.reduce((sum, l) => sum + (parseNum(l.hours) || 0), 0) : 0;
  const remaining = Math.round((total - allocated) * 100) / 100;
  const pct = total > 0 ? Math.min(allocated / total * 100, 100) : 0;
  const over = total > 0 && allocated - total > 0.01;
  const done = total > 0 && Math.abs(remaining) <= 0.01;
  /** Dagsformularen viser valgmulighederne for den, der registreres for (ikke lederens egne). */
  const formBoot: Boot | null = mt.options ? { ...boot, companies: mt.options.companies, task_options: mt.options.task_options, company_kinds: mt.options.company_kinds, task_kinds: mt.options.task_kinds } : null;
  /** Kun projekttimer (fx Peter Knudsen på Nezasa): resten af dagen fordeles ikke, så en dag med timer er 🟢 og "Gem dagen" advarer ikke om manglende fordeling. */
  const projectOnly = !simple && !!mt.options && isProjectHoursOnly(mt.options.companies.map(c => mt.options!.company_kinds[c.id]));
  /** Skal hele dagen fordeles? Ikke ved enkel visning eller kun projekttimer. */
  const mustAllocate = !simple && !projectOnly;
  const taskRequired = !simple && !!formBoot && formBoot.task_options.length > 0 && mt.empDepartment !== "Hotel & Administration";
  const missingTask = (line: AllocLine): boolean => !!(taskRequired && line.company_id && (parseNum(line.hours) || 0) > 0 && !line.task_type);
  /** En linje med timer men uden virksomhed/projekt ville ellers blive droppet stille ved gem (timerne forsvinder). */
  const missingCompany = (line: AllocLine): boolean => !line.company_id && (parseNum(line.hours) || 0) > 0;
  const isOff = (d: string) => normFor(d) <= 0 || beforeHired(d);

  const patch = (p: Partial<DayFormState>) => setForm(prev => ({
    ...(prev as DayFormState),
    ...p
  }));
  const partialAbsence = () => form != null && form.extra_abs && parseNum(form.absence_hours) || 0;
  const updateAlloc = (idx: number, p: Partial<AllocLine>) => setForm(prev => {
    const allocations = (prev as DayFormState).allocations.map((l, i) => i === idx ? {
      ...l,
      ...p
    } : l);
    return {
      ...(prev as DayFormState),
      allocations
    };
  });

  /** Formularen → payload til api.saveDay for en given dato. */
  const buildPayload = (date: string): DayPayload => {
    const h = form as DayFormState;
    const absType = isWorkDay ? h.extra_abs : h.day_type;
    const code = absType ? absenceCodeFor(absType) : null;
    return {
      work_date: date,
      day_type: toDbDayType(h.day_type),
      location_note: h.location_note || null,
      // Fritekstfeltet vises kun ved flexfri (kode 51) og "Andet – firmabetalt (fritekst)". Gem det ikke ved andre typer,
      // ellers bliver en gammel tekst hængende usynligt på dagen (fx efter skift til ½ feriedag).
      absence_note: FREE_TEXT_TYPES.includes(absType) && h.absence_note || null,
      extra_abs: isWorkDay && h.extra_abs ? toDbDayType(h.extra_abs) : null,
      absence_code: code,
      absence_choice: absenceChoiceFor(absType, h.absence_choice),
      // Hel flexfri-dag er altid dagens normtid (Gorm, 12.11.2026); delvis flexfri angives på en arbejdsdag.
      absence_hours: !isWorkDay && h.day_type === FLEXFRI ? normFor(date) : isAbsenceDay || isWorkDay && h.extra_abs ? parseNum(h.absence_hours) : null,
      time_in: isWorkDay ? h.time_in : null,
      time_out: isWorkDay ? h.time_out : null,
      work_hours: isWorkDay ? parseNum(h.work_hours) : null,
      note: h.note || null,
      oncall_hours: oncall ? parseNum(h.oncall_hours) || null : null,
      allocations: isWorkDay && !simple ? h.allocations.filter(l => l.company_id && (parseNum(l.hours) || 0) > 0).map(l => ({
        company_id: Number(l.company_id),
        task_type: l.task_type || "",
        hours: parseNum(l.hours),
        task_note: l.task_note || null
      })) : []
    };
  };

  /** Gem samme indhold på alle arbejdsdage i intervallet. */
  const saveRange = async () => {
    const from = bulkFrom || selectedDate;
    const to = bulkTo || selectedDate;
    if (to < from) {
      return flash("❌ 'Til'-datoen er før 'Fra'-datoen");
    }
    if (isWorkDay && (form as DayFormState).allocations.some(missingTask)) {
      return flash("❌ Vælg opgavetype på alle timelinjer — opgavetype er obligatorisk");
    }
    if (isWorkDay && !simple && (form as DayFormState).allocations.some(missingCompany)) {
      return flash(MISSING_COMPANY_MSG);
    }
    setSaving(true);
    try {
      let count = 0;
      for (let d = from; d <= to; d = addDays(d, 1)) {
        if (!(normFor(d) <= 0) && !beforeHired(d)) {
          await api.saveDay(buildPayload(d), proxyEmp?.id);
          count++;
        }
      }
      await reloadDays();
      if (from <= selectedDate && selectedDate <= to && !isOff(selectedDate)) {
        mt.markSaved();
      }
      flash(`✓ ${count} dage gemt (${fmtDate(from)} – ${fmtDate(to)})`);
    } catch (err) {
      flash("❌ " + (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  /** Gem dagens fordeling som andele (standardfordeling). */
  const saveDefaults = async () => {
    const lines = (form as DayFormState).allocations.filter(l => l.company_id && (parseNum(l.hours) || 0) > 0).map(l => ({
      company_id: Number(l.company_id),
      hours: parseNum(l.hours) as number
    }));
    const sum = lines.reduce((acc, l) => acc + l.hours, 0);
    if (!sum) {
      return flash("❌ Udfyld fordelingen først");
    }
    const shares = lines.map(l => ({
      company_id: l.company_id,
      share: l.hours / sum
    }));
    try {
      await api.saveDefaults(shares);
      setBoot(prev => ({
        ...(prev as Boot),
        defaults: shares
      }));
      flash("⭐ Gemt som din standardfordeling");
    } catch (err) {
      flash("❌ " + (err as Error).message);
    }
  };

  /** Gemmer den valgte dag; giver kalenderstatus tilbage, eller null hvis den ikke blev gemt.
   *  `auto` = gemt automatisk ved "➕ Tilføj linje" (egen besked, da fordelingen typisk ikke er færdig endnu). */
  const persistDay = async (auto = false) => {
    if (isWorkDay && (form as DayFormState).allocations.some(missingTask)) {
      flash("❌ Vælg opgavetype på alle timelinjer — opgavetype er obligatorisk");
      return null;
    }
    if (isWorkDay && !simple && (form as DayFormState).allocations.some(missingCompany)) {
      flash(MISSING_COMPANY_MSG);
      return null;
    }
    setSaving(true);
    try {
      await api.saveDay(buildPayload(selectedDate), proxyEmp?.id);
      const map = await reloadDays();
      mt.markSaved();
      if (auto) {
        flash(`✓ Linjen er gemt (${fmtNum(allocated)} af ${fmtNum(total)} t fordelt)`);
      } else if (isWorkDay && mustAllocate && Math.abs(remaining) > 0.01) {
        flash(`⚠️ Gemt — men kun ${fmtNum(allocated)} af ${fmtNum(total)} t er fordelt`);
      } else {
        flash(`${fmtDate(selectedDate)} gemt ✓`);
      }
      return map || {};
    } catch (err) {
      flash("❌ " + (err as Error).message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const saveDay = async () => {
    const map = await persistDay();
    if (map && !(isWorkDay && mustAllocate && Math.abs(remaining) > 0.01)) {
      // Hop videre til næste arbejdsdag (til og med i dag) uden registrering.
      // NOTE(recovery): her tjekkes ikke ansættelsesdato (i modsætning til ved periodeskift) — bevaret.
      const next = mt.days.find(d => d > selectedDate && d <= boot.today && normFor(d) > 0 && (map[d] == null || !map[d].entry));
      if (next) {
        mt.setSelectedDate(next);
      }
    }
  };

  /* Påmindelse om ikke-gemt dag (tilstanden ligger i useMinTid, så også fanerne i App kan spørge). */
  const { pendingNav, setPendingNav, guard } = mt;
  const stay = () => setPendingNav(null);
  const discardAndGo = () => {
    mt.discardChanges();
    setPendingNav(null);
    pendingNav?.();
  };
  const saveAndGo = async () => {
    const go = pendingNav;
    const map = await persistDay();
    setPendingNav(null);
    if (map) {
      go?.();
    }
  };

  const locked = period.locked || economyApproved || leaderLocked;
  /** "➕ Tilføj linje": ny tom linje — og er den forrige linje udfyldt, gemmes dagen automatisk (som "Gem dagen", men man bliver på dagen). */
  const addLine = () => {
    const lines = (form as DayFormState).allocations;
    const last = lines[lines.length - 1];
    const autosave = !locked && !saving && mt.unsaved && !!last && lineReady(last, taskRequired) && !lines.some(missingTask);
    setForm(prev => ({
      ...(prev as DayFormState),
      allocations: [...(prev as DayFormState).allocations, {
        company_id: "",
        task_type: "",
        hours: "",
        task_note: ""
      }]
    }));
    if (autosave) {
      void persistDay(true);
    }
  };
  /** Skift af dagtype: sletter skiftet dagens timer (fx Kontor → Barn syg), spørges der først. "Fortryd" lader alt være. */
  const [pendingType, setPendingType] = useState<string | null>(null);
  const saved = dayStatus[selectedDate];
  const savedHours = saved?.entry?.location ? (Number(saved.entry.work_hours) || 0) + (saved.alloc || 0) : 0;
  const pickType = (type: string) => {
    if (form && type !== form.day_type && typeChangeDropsHours(form.day_type, type, savedHours, form)) {
      setPendingType(type);
    } else {
      patch({
        day_type: type
      });
    }
  };
  const confirmType = () => {
    if (pendingType) {
      patch({
        day_type: pendingType
      });
    }
    setPendingType(null);
  };
  const cancelType = () => setPendingType(null);
  const totals: FormTotals = {
    isWorkDay: !!isWorkDay,
    isAbsenceDay: !!isAbsenceDay,
    total,
    allocated,
    remaining,
    pct,
    over,
    done,
    taskRequired
  };

  const proxySelect = proxyList.length > 1 && <select className="proxysel" value={proxyEmp?.id || ""} onChange={e => {
    const id = Number(e.target.value);
    if (confirmDiscard()) {
      guard(() => setProxyEmp(id && id !== boot.employee.id && proxyList.find(p => p.id === id) || null));
    }
  }}><option value="">Registrerer for: mig selv</option>{proxyList.filter(p => p.id !== boot.employee.id).map(p => <option value={p.id} key={p.id}>Registrerer for: {p.name}</option>)}</select>;

  const subtabs = <nav className="tabs subtabs"><button className={"tab sub" + (view === "dage" ? " sel" : "")} onClick={() => view !== "dage" && confirmDiscard() && setView("dage")}>⏱️ Registrér tid</button><button className={"tab sub" + (view === "normuge" ? " sel" : "")} onClick={() => view !== "normuge" && guard(() => setView("normuge"))}>⚙️ Konfigurer normuge</button></nav>;

  if (view === "normuge") {
    return <>
      {subtabs}
      {proxySelect && <div className="row periodline">{proxySelect}</div>}
      {mt.empId && <NormUge empId={mt.empId} empName={proxyEmp ? proxyEmp.name : null} weeklyNorm={proxyEmp ? proxyEmp.weekly_norm : boot.weekly_norm} days={mt.normDays} splits={mt.normSplits} onSaved={async days => {
        const id = mt.empId as number;
        const splits = await api.normSplits(id).catch(() => mt.normSplits || []);
        mt.setNormWeek({ empId: id, days, splits });
      }} flash={flash} />}
    </>;
  }

  return <>
    {subtabs}
    <div className="row periodline">{periods.length > 0 ? <PeriodSelect periods={periods} sel={period} onChange={p => guard(() => {
        mt.setChosenPeriod(p);
        setBulkFrom("");
        setBulkTo("");
      })} /> : <span className="muted">{period.month_name} {period.year} · {fmtDate(period.start_date)} – {fmtDate(period.end_date)}</span>}{proxySelect}{period.locked && <span className="warn">🔒 Låst af økonomi — kan ses, men ikke rettes</span>}{!period.locked && economyApproved && <span className="warn">🔒 {proxyEmp ? proxyEmp.name + " er" : "Du er"} godkendt af økonomi for denne periode — kan ikke rettes</span>}{!period.locked && !economyApproved && leaderApproval && <span className={leaderLocked ? "warn" : "muted small"} title={approvedByText("Godkendt", leaderApproval.name, leaderApproval.at)}>{leaderLocked ? "🔒 Din leder har godkendt perioden — kan ses, men ikke rettes. Kontakt din leder, hvis noget skal ændres" : "✓ Leder-godkendt — medarbejderen kan ikke længere rette, men du kan"}</span>}</div>
    <PeriodCalendar weeks={mt.weeks} selectedDate={mt.selectedDate} today={boot.today} isOff={isOff} icon={d => dayStatusIcon(d, dayStatus, isOff(d), boot.today, !mustAllocate)} onSelect={d => d !== mt.selectedDate && guard(() => mt.setSelectedDate(d))} />
    {form && formBoot && <DayForm form={form} setForm={setForm} date={selectedDate} boot={formBoot} companyNames={mt.options?.names || {}} normHours={normFor(selectedDate)} totals={totals} simple={simple} oncall={oncall} patch={patch} updateAlloc={updateAlloc} missingTask={missingTask} partialAbsence={partialAbsence} onSaveDefaults={saveDefaults} onAddLine={addLine} onPickType={pickType} locked={locked} />}
    {form && <details className="bulk"><summary>🗓️ Registrér flere dage på én gang</summary><p className="muted small">Udfyld dagen ovenfor (fx Ferie eller Kontor{simple ? "" : " med fordeling"}), vælg et interval — samme indhold gemmes på alle hverdage i intervallet.</p><div className="row"><label>Fra<input type="date" value={bulkFrom || selectedDate} min={period.start_date} max={period.end_date} onChange={e => setBulkFrom(e.target.value)} /></label><label>Til<input type="date" value={bulkTo || selectedDate} min={period.start_date} max={period.end_date} onChange={e => setBulkTo(e.target.value)} /></label><button className="primary" disabled={saving || locked} onClick={saveRange}>{locked ? "🔒 Låst" : saving ? "Gemmer…" : "💾 Gem dagene"}</button></div></details>}
    {form && <div className="savebar"><span className="muted">{WEEKDAYS_LONG[weekdayIdx(selectedDate)]} {fmtDate(selectedDate)}{isWorkDay && (simple ? ` · ${fmtNum(total)} t` : ` · ${fmtNum(allocated)} / ${fmtNum(total)} t fordelt`)}</span><button className="primary" disabled={saving || locked} onClick={saveDay}>{locked ? "🔒 Perioden er låst" : saving ? "Gemmer…" : "💾 Gem dagen"}</button></div>}
    {pendingType && form && <div className="modal-backdrop" onClick={cancelType} onKeyDown={e => e.key === "Escape" && cancelType()}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="overskriv-titel" onClick={e => e.stopPropagation()}><h3 id="overskriv-titel">Er du sikker på, at du vil overskrive dagen?</h3><p className="muted">{WEEKDAYS_LONG[weekdayIdx(selectedDate)]} {fmtDate(selectedDate)} har registrerede timer{total > 0 ? ` (${fmtNum(total)} t)` : ""}. Skifter du til <b>{pendingType}</b>, bliver mødt/gået{simple ? "" : " og timefordelingen"} på dagen slettet, når du gemmer dagen.</p><div className="modal-actions"><button className="ghost" autoFocus onClick={cancelType}>Fortryd</button><button className="primary" onClick={confirmType}>Ja, skift til {pendingType}</button></div></div></div>}
    {pendingNav && <div className="modal-backdrop" onClick={stay} onKeyDown={e => e.key === "Escape" && stay()}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="ikkegemt-titel" onClick={e => e.stopPropagation()}><h3 id="ikkegemt-titel">Du har ikke gemt din dag</h3><p className="muted">{WEEKDAYS_LONG[weekdayIdx(selectedDate)]} {fmtDate(selectedDate)} har ændringer, der ikke er gemt. Vil du gemme dagen?</p><div className="modal-actions"><button className="ghost" onClick={stay}>Bliv på dagen</button><button className="ghost" onClick={discardAndGo}>Fortsæt uden at gemme</button><button className="primary" autoFocus disabled={saving} onClick={saveAndGo}>{saving ? "Gemmer…" : "💾 Gem og fortsæt"}</button></div></div></div>}
  </>;
}
