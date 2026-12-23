// Checks and tidies the instructions a clinician sends in.
const text = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function cleanInstructions(input) {
  const errors = [];
  const medicines = (Array.isArray(input?.medicines) ? input.medicines : []).slice(0, 10)
    .map((m) => ({ name: text(m?.name, 60), aka: text(m?.aka), dose: text(m?.dose, 60), timing: text(m?.timing, 80), duration: text(m?.duration, 40) }))
    .filter((m) => Object.values(m).some(Boolean));
  if (medicines.some((m) => !m.name)) errors.push('Every medicine needs a name.');
  const warnings = (Array.isArray(input?.warnings) ? input.warnings : []).slice(0, 12).map((w) => text(w)).filter(Boolean);
  let followUp = text(input?.followUp, 10) || null;
  if (followUp) {
    const d = new Date(`${followUp}T00:00:00Z`);
    if (!/^\d{4}-\d\d-\d\d$/.test(followUp) || Number.isNaN(+d) || d.toISOString().slice(0, 10) !== followUp) {
      errors.push('The follow-up date is not a real date.');
      followUp = null;
    }
  }
  if (!errors.length && !medicines.length && !warnings.length && !followUp) errors.push('Add at least one medicine, warning sign or follow-up date.');
  return { instructions: { medicines, warnings, followUp }, errors };
}

export const isoDate = (v) => (/^\d{4}-\d\d-\d\d$/.test(v ?? '') && !Number.isNaN(Date.parse(v)) ? v : new Date().toISOString().slice(0, 10));
