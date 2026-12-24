const KPI_TONES = {
  emerald: 'dash-apple-kpi--emerald',
  sky: 'dash-apple-kpi--sky',
  violet: 'dash-apple-kpi--slate',
  slate: 'dash-apple-kpi--slate',
  amber: 'dash-apple-kpi--amber',
};

/**
 * Clean SaaS KPI tile for the admin dashboard overview.
 */
export default function DashboardKpiCard({
  label,
  value,
  icon,
  tone = 'sky',
  hint,
  progress,
}) {
  const toneClass = KPI_TONES[tone] || KPI_TONES.sky;
  const ratio =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : null;

  return (
    <article className={`dash-apple-kpi ${toneClass}`}>
      <div className="dash-apple-kpi__top">
        <p className="dash-apple-kpi__label">{label}</p>
        {icon ? (
          <span className="dash-apple-kpi__icon" aria-hidden>
            <span className="material-symbols-outlined">{icon}</span>
          </span>
        ) : null}
      </div>
      <p className="dash-apple-kpi__value">{value}</p>
      {hint ? <p className="dash-apple-kpi__hint">{hint}</p> : null}
      {ratio != null ? (
        <div className="dash-apple-kpi__bar" aria-hidden>
          <span style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>
      ) : null}
    </article>
  );
}
