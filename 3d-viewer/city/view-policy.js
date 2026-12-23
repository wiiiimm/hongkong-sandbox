// Distances are metres to the nearest point of the world-space bounds.
// Pixels are the visible, clipped extent in CSS pixels, independent of DPR.
export function detailIsUseful({visible, distance, pixels, minPixels, nearMetres, resident=false}) {
  if (!visible || !Number.isFinite(distance) || distance < 0 || !(pixels > 0)) return false;
  const range = resident ? nearMetres * 1.25 : nearMetres;
  return distance <= range && pixels >= minPixels * (resident ? 0.65 : 1);
}

// Keep the immediate movement / collision area in every direction. Beyond it,
// spend base-tile slots in view, preferring already attached neighbours at ties.
export function planBaseTiles(rows, {radius, limit, safety=500}) {
  const score = row => row.distance * (row.resident ? 0.9 : 1);
  return rows.filter(row => row.distance <= safety || (row.visible && row.distance <= radius))
    .sort((a,b) => Number(b.distance <= safety) - Number(a.distance <= safety)
      || score(a) - score(b) || a.centreDistance - b.centreDistance || a.id.localeCompare(b.id))
    .slice(0,limit).map(row => row.id);
}
