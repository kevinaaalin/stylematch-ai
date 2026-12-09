const roles = new Set(['floor_plan', 'floorplan_birdseye', 'floorplan_region_redraw']);
export function floorplanRevisions(project) {
  return (project?.reference_revisions || []).filter(item => item.revision_id
    && item.image_url && item.status !== 'archived' && roles.has(item.image_role));
}
export function floorplanSource(project, revision) {
  const seen = new Set();
  let current = revision;
  while (current && !seen.has(current.revision_id)) {
    seen.add(current.revision_id);
    if (current.image_role === 'floor_plan') return current.image_url;
    const source = current.source_image_url;
    if (!source) return '';
    const parent = (project?.reference_revisions || []).find(item => item.image_url === source);
    if (!parent) return source;
    current = parent;
  }
  return '';
}
