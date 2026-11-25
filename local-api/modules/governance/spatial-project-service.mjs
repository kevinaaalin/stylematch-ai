import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateAutoLayoutCandidates } from "../../auto-layout-candidates.mjs";

const STRUCTURED_SPACE_COLLECTIONS = ["rooms", "walls", "openings", "dimensions", "fixtures", "furniture", "zones"];
const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

function validRect(rect) {
  return rect && ["x", "y", "width", "depth"].every((key) => Number.isFinite(Number(rect[key]))) && Number(rect.width) > 0 && Number(rect.depth) > 0;
}

function overlaps(a, b) {
  return Number(a.x) < Number(b.x) + Number(b.width)
    && Number(a.x) + Number(a.width) > Number(b.x)
    && Number(a.y) < Number(b.y) + Number(b.depth)
    && Number(a.y) + Number(a.depth) > Number(b.y);
}

function containedBy(inner, outer) {
  return Number(inner.x) >= Number(outer.x) && Number(inner.y) >= Number(outer.y)
    && Number(inner.x) + Number(inner.width) <= Number(outer.x) + Number(outer.width)
    && Number(inner.y) + Number(inner.depth) <= Number(outer.y) + Number(outer.depth);
}

function rotatedBounds(rect) {
  const rotation = Number(rect.rotation || 0);
  const radians = (rotation * Math.PI) / 180;
  const width = Number(rect.width);
  const depth = Number(rect.depth);
  const rotatedWidth = Math.abs(width * Math.cos(radians)) + Math.abs(depth * Math.sin(radians));
  const rotatedDepth = Math.abs(width * Math.sin(radians)) + Math.abs(depth * Math.cos(radians));
  return { ...rect, x: Number(rect.x) + width / 2 - rotatedWidth / 2, y: Number(rect.y) + depth / 2 - rotatedDepth / 2, width: rotatedWidth, depth: rotatedDepth, rotation };
}

function placementPolygon(rect) {
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width);
  const depth = Number(rect.depth);
  const centerX = x + width / 2;
  const centerY = y + depth / 2;
  const radians = (Number(rect.rotation || 0) * Math.PI) / 180;
  return [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]].map(([dx, dy]) => [
    centerX + dx * Math.cos(radians) - dy * Math.sin(radians),
    centerY + dx * Math.sin(radians) + dy * Math.cos(radians),
  ]);
}

function validPolygon(polygon) {
  return Array.isArray(polygon) && polygon.length >= 3 && polygon.every((point) => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])));
}

function pointOnSegment(point, left, right) {
  const cross = (Number(point[1]) - Number(left[1])) * (Number(right[0]) - Number(left[0])) - (Number(point[0]) - Number(left[0])) * (Number(right[1]) - Number(left[1]));
  if (Math.abs(cross) > 0.001) return false;
  return Number(point[0]) >= Math.min(Number(left[0]), Number(right[0])) - 0.001 && Number(point[0]) <= Math.max(Number(left[0]), Number(right[0])) + 0.001
    && Number(point[1]) >= Math.min(Number(left[1]), Number(right[1])) - 0.001 && Number(point[1]) <= Math.max(Number(left[1]), Number(right[1])) + 0.001;
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current++) {
    if (pointOnSegment(point, polygon[previous], polygon[current])) return true;
    const xi = Number(polygon[current][0]);
    const yi = Number(polygon[current][1]);
    const xj = Number(polygon[previous][0]);
    const yj = Number(polygon[previous][1]);
    if ((yi > point[1]) !== (yj > point[1]) && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function containedByPolygon(rect, polygon) {
  const corners = placementPolygon(rect);
  const samples = [...corners, ...corners.map((point, index) => [(point[0] + corners[(index + 1) % corners.length][0]) / 2, (point[1] + corners[(index + 1) % corners.length][1]) / 2])];
  return samples.every((point) => pointInPolygon(point, polygon));
}

function expandedRect(rect, amount) {
  return { x: Number(rect.x) - amount, y: Number(rect.y) - amount, width: Number(rect.width) + amount * 2, depth: Number(rect.depth) + amount * 2 };
}

function circulationPathZones(structuredSpace) {
  const width = Number(structuredSpace.clearance_profiles?.circulation_width_mm || 0);
  if (!(width > 0)) return [];
  return (structuredSpace.circulation_graph?.edges || []).flatMap((edge, edgeIndex) => {
    const path = Array.isArray(edge.path) ? edge.path : [];
    return path.slice(1).map((point, index) => {
      const previous = path[index];
      const x1 = Number(previous?.[0]);
      const y1 = Number(previous?.[1]);
      const x2 = Number(point?.[0]);
      const y2 = Number(point?.[1]);
      if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
      return { id: `${edge.id || `edge-${edgeIndex}`}-segment-${index}`, room_id: edge.room_id, type: "circulation", bounds: { x: Math.min(x1, x2) - width / 2, y: Math.min(y1, y2) - width / 2, width: Math.abs(x2 - x1) + width, depth: Math.abs(y2 - y1) + width } };
    }).filter(Boolean);
  });
}

export function normalizeStructuredSpace(payload) {
  const space = payload.structured_space || payload;
  const normalized = {
    units: space.units || "mm",
    coordinate_system: space.coordinate_system || "floorplan_2d",
    source_assets: Array.isArray(space.source_assets) ? space.source_assets : [],
    circulation_graph: space.circulation_graph || { nodes: [], edges: [] },
    clearance_profiles: space.clearance_profiles || {},
  };
  for (const key of STRUCTURED_SPACE_COLLECTIONS) normalized[key] = Array.isArray(space[key]) ? space[key] : [];
  return normalized;
}

/**
 * Governance Service: StructuredSpace snapshots & corrections, AutoLayout geometry
 * validation/generation, SketchUp external tool connector, Approved Assets,
 * Local Artifacts, and Proposal Snapshots.
 */
export function createSpatialProjectService({
  db,
  dataDir,
  rootDir,
  comfyPython,
  schemaVersions,
  defaultAiProvider,
  defaultCheckpoint,
  now,
  uid,
  sha256,
  fail,
  assertStyleMatchCaseAuthorization,
  renderPdfFirstPageToPng,
  onTriggerConnectorAiRender,
}) {
  const {
    spatialSchemaVersion,
    layoutSchemaVersion,
    layoutRuleVersion,
    proposalSnapshotSchemaVersion,
    approvedAssetSchemaVersion,
    externalToolConnectorSchemaVersion,
    localArtifactSchemaVersions,
  } = schemaVersions;

  function validateLayoutGeometry(structuredSpace, placements, context = {}) {
    const hardViolations = [];
    const warnings = [];
    const sourcePlacements = placements.map((placement) => ({ ...placement, x: Number(placement.x), y: Number(placement.y), width: Number(placement.width), depth: Number(placement.depth), rotation: Number(placement.rotation || 0) }));
    const normalized = sourcePlacements.map(rotatedBounds);
    const rooms = new Map(structuredSpace.rooms.map((room) => [room.id, room]));
    for (let placementIndex = 0; placementIndex < normalized.length; placementIndex += 1) {
      const placement = normalized[placementIndex];
      const sourcePlacement = sourcePlacements[placementIndex];
      if (!placement.id || !placement.room_id || !validRect(placement)) {
        hardViolations.push({ code: "PLACEMENT_GEOMETRY_INVALID", placement_id: placement.id || null, message: "Placement requires id, room_id and positive rectangle geometry." });
        continue;
      }
      const room = rooms.get(placement.room_id);
      if (!room) {
        hardViolations.push({ code: "ROOM_REFERENCE_INVALID", placement_id: placement.id, room_id: placement.room_id, message: "Placement references an unknown room." });
      } else if (validPolygon(room.polygon)) {
        if (!containedByPolygon(sourcePlacement, room.polygon)) hardViolations.push({ code: "OUTSIDE_ROOM_POLYGON", placement_id: placement.id, room_id: room.id, message: "Placement extends outside the room polygon." });
      } else if (!validRect(room.bounds)) {
        warnings.push({ code: "ROOM_BOUNDS_UNKNOWN", room_id: room.id, message: "Room bounds are missing; containment was not evaluated." });
      } else if (!containedBy(placement, room.bounds)) {
        hardViolations.push({ code: "OUTSIDE_ROOM_BOUNDS", placement_id: placement.id, room_id: room.id, message: "Placement extends outside room bounds." });
      }
    }
    for (let left = 0; left < normalized.length; left += 1) {
      if (!validRect(normalized[left])) continue;
      for (let right = left + 1; right < normalized.length; right += 1) {
        if (normalized[left].room_id === normalized[right].room_id && validRect(normalized[right]) && overlaps(normalized[left], normalized[right])) {
          hardViolations.push({ code: "PLACEMENT_COLLISION", placement_ids: [normalized[left].id, normalized[right].id], message: "Furniture placements overlap." });
        }
      }
    }
    for (const opening of structuredSpace.openings) {
      const openingDepth = Number(opening.clearance_depth_mm || structuredSpace.clearance_profiles?.opening_depth_mm || 0);
      const clearance = validRect(opening.clearance) ? opening.clearance : validRect(opening.bounds) && openingDepth > 0 ? expandedRect(opening.bounds, openingDepth) : null;
      if (!validRect(clearance)) {
        warnings.push({ code: "OPENING_CLEARANCE_UNKNOWN", opening_id: opening.id, message: "Opening clearance geometry is missing." });
        continue;
      }
      for (const placement of normalized) {
        if ((!opening.room_id || opening.room_id === placement.room_id) && validRect(placement) && overlaps(placement, clearance)) {
          hardViolations.push({ code: "OPENING_CLEARANCE_BLOCKED", opening_id: opening.id, placement_id: placement.id, message: "Placement blocks a door or opening clearance zone." });
        }
      }
    }
    const circulationZones = [...structuredSpace.zones.filter((zone) => zone.type === "circulation"), ...circulationPathZones(structuredSpace)];
    if (!circulationZones.length) warnings.push({ code: "CIRCULATION_DATA_MISSING", message: "No circulation zones were supplied." });
    for (const zone of circulationZones) {
      if (!validRect(zone.bounds)) { warnings.push({ code: "CIRCULATION_GEOMETRY_UNKNOWN", zone_id: zone.id, message: "Circulation zone geometry is missing." }); continue; }
      for (const placement of normalized) {
        if ((!zone.room_id || zone.room_id === placement.room_id) && validRect(placement) && overlaps(placement, zone.bounds)) {
          hardViolations.push({ code: "CIRCULATION_BLOCKED", zone_id: zone.id, placement_id: placement.id, message: "Placement blocks a required circulation zone." });
        }
      }
    }
    const available = new Set(normalized.flatMap((item) => [item.id, item.catalog_id, item.category, ...(item.tags || [])].filter(Boolean).map(String)));
    for (const required of Array.isArray(context.must_have) ? context.must_have : []) {
      if (!available.has(String(required))) hardViolations.push({ code: "MUST_HAVE_MISSING", requirement: String(required), message: "A required furniture item or feature is missing." });
    }
    for (const avoided of Array.isArray(context.avoid) ? context.avoid : []) {
      if (available.has(String(avoided))) hardViolations.push({ code: "AVOID_ITEM_PRESENT", requirement: String(avoided), message: "An explicitly avoided furniture item or feature is present." });
    }
    const score = Math.max(0, 100 - hardViolations.length * 30 - warnings.length * 5);
    return { valid: hardViolations.length === 0, hard_violations: hardViolations, warnings, score, rule_version: layoutRuleVersion };
  }

  function serializeStructuredSpace(row) {
    return row ? {
      snapshot_id: row.snapshot_id,
      stylematch_project_id: row.stylematch_project_id,
      revision: row.revision,
      status: row.status,
      schema_version: row.schema_version,
      floorplan_version: row.floorplan_version,
      confidence: row.confidence,
      structured_space: parseJson(row.payload),
      correction_refs: parseJson(row.correction_refs, []),
      checksum: row.checksum,
      parent_snapshot_id: row.parent_snapshot_id,
      approved_by: row.approved_by,
      approved_at: row.approved_at,
      requires_confirmation: Boolean(row.requires_confirmation),
      parser: parseJson(row.parser_metadata),
      trace_id: row.trace_id,
      created_by: row.created_by,
      created_at: row.created_at,
      state_transition_applied: false,
    } : null;
  }

  function listStructuredSpaces(projectId, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    return db.prepare("SELECT * FROM structured_space_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC")
      .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeStructuredSpace);
  }

  function createStructuredSpace(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    const floorplanVersion = String(payload.floorplan_version || "").trim();
    if (!floorplanVersion) fail("floorplan_version is required.", "STRUCTURED_SPACE_FLOORPLAN_REQUIRED");
    const structuredSpace = normalizeStructuredSpace(payload);
    const previous = db.prepare("SELECT * FROM structured_space_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, projectId);
    const revision = Number(previous?.revision || 0) + 1;
    const snapshotId = uid("space");
    const at = now();
    const canonicalPayload = { schema_version: spatialSchemaVersion, floorplan_version: floorplanVersion, structured_space: structuredSpace };
    const checksum = sha256(canonicalPayload);
    db.prepare(`INSERT INTO structured_space_snapshots
      (snapshot_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,floorplan_version,confidence,payload,correction_refs,checksum,parent_snapshot_id,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,'candidate',?,?,?,?,'[]',?,?,?,?,?)`)
      .run(snapshotId, ctx.tenant_id, ctx.organization_id, projectId, revision, spatialSchemaVersion, floorplanVersion,
        payload.confidence == null ? null : Number(payload.confidence), JSON.stringify(structuredSpace), checksum,
        previous?.snapshot_id || null, ctx.trace_id, ctx.user_id, at);
    db.prepare("UPDATE structured_space_snapshots SET parser_metadata=?,requires_confirmation=1 WHERE snapshot_id=?")
      .run(JSON.stringify(payload.parser || { adapter: "human_seed", adapter_version: "SS01-manual-1.0", mode: "human_seed" }), snapshotId);
    return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshotId));
  }

  async function parseFloorplan(projectId, payload, ctx) {
    const floorplanRef = String(payload.floorplan_ref || "").trim();
    if (!floorplanRef) fail("floorplan_ref is required.", "FLOORPLAN_REF_REQUIRED");
    const hints = payload.hints || {};
    let localVisionError = null;
    if (floorplanRef.startsWith("data:") || /^https?:\/\//.test(floorplanRef)) {
      try {
        const response = await fetch(floorplanRef);
        if (!response.ok) throw new Error(`Floorplan source could not be read (${response.status}).`);
        const contentType = response.headers.get("content-type") || "";
        const supported = contentType.startsWith("image/") || contentType.includes("pdf");
        if (!supported) throw new Error(`Unsupported floorplan content type: ${contentType || "unknown"}.`);
        const parseId = uid("floorparse");
        const parseDir = join(dataDir, "floorplan-parses", parseId);
        mkdirSync(parseDir, { recursive: true });
        const extension = contentType.includes("pdf") ? "pdf" : contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
        const sourcePath = join(parseDir, `source.${extension}`);
        writeFileSync(sourcePath, Buffer.from(await response.arrayBuffer()));
        let imagePath = sourcePath;
        if (extension === "pdf") {
          imagePath = renderPdfFirstPageToPng(readFileSync(sourcePath), { dpi: 150, workDir: parseDir }).pngPath;
        }
        const outputPath = join(parseDir, "geometry.json");
        const parserScript = join(rootDir, "scripts", "parse_floorplan_geometry.py");
        const mmPerPixel = Number(hints.mm_per_pixel) > 0 ? Number(hints.mm_per_pixel) : 10;
        const parsed = spawnSync(comfyPython, [parserScript, "--input", imagePath, "--output", outputPath, "--mm-per-pixel", String(mmPerPixel), "--primary-room-name", String(hints.primary_room_name || "待確認空間")], { cwd: rootDir, encoding: "utf8", timeout: 120000, windowsHide: true });
        if (parsed.error || parsed.status !== 0) throw new Error(parsed.error?.message || parsed.stderr || "Local floorplan geometry parsing failed.");
        const geometry = JSON.parse(readFileSync(outputPath, "utf8"));
        geometry.source_assets[0].original_media_type = contentType;
        geometry.source_assets[0].local_evidence_ref = `local://floorplan-parses/${parseId}/${extension === "pdf" ? "page.png" : `source.${extension}`}`;
        const snapshot = createStructuredSpace(projectId, {
          floorplan_version: payload.floorplan_version || `sha256:${geometry.parser.source_ref_sha256}`,
          confidence: geometry.confidence,
          units: "mm",
          coordinate_system: hints.mm_per_pixel ? "floorplan_2d_scaled" : "floorplan_2d_estimated_scale",
          source_assets: geometry.source_assets,
          rooms: geometry.rooms, walls: geometry.walls, openings: geometry.openings, dimensions: geometry.dimensions,
          fixtures: geometry.fixtures, furniture: geometry.furniture, zones: geometry.zones,
          circulation_graph: geometry.circulation_graph, parser: geometry.parser,
        }, ctx);
        db.prepare("UPDATE structured_space_snapshots SET requires_confirmation=1,parser_metadata=? WHERE snapshot_id=?")
          .run(JSON.stringify(geometry.parser), snapshot.snapshot_id);
        return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshot.snapshot_id));
      } catch (error) {
        localVisionError = error.message;
      }
    }
    const roomNames = Array.isArray(hints.room_names) && hints.room_names.length ? hints.room_names : [hints.primary_room_name || "待確認空間"];
    const confidence = Math.min(0.35, Math.max(0, Number(payload.confidence_hint || 0.28)));
    const rooms = roomNames.map((name, index) => ({
      id: `room-${index + 1}`,
      name: String(name),
      area_sqm: index === 0 && Number.isFinite(Number(hints.area_sqm)) ? Number(hints.area_sqm) : null,
      confidence,
      source: "offline_fallback",
    }));
    const snapshot = createStructuredSpace(projectId, {
      floorplan_version: payload.floorplan_version || `sha256:${sha256(floorplanRef)}`,
      confidence,
      units: hints.units || "mm",
      coordinate_system: "floorplan_2d",
      source_assets: [{ asset_id: "floorplan-source-1", media_type: "reference", sha256: sha256(floorplanRef), source_ref: floorplanRef.startsWith("data:") ? "inline_data_url" : floorplanRef }],
      rooms,
      walls: [], openings: [], dimensions: [], fixtures: [], furniture: [], zones: [],
      circulation_graph: { nodes: rooms.map((room) => room.id), edges: [] },
    }, ctx);
    const parser = {
      adapter: "offline_floorplan_metadata_heuristic",
      adapter_version: "SS01-parser-0.1",
      mode: "offline_fallback",
      confidence_cap: 0.35,
      source_ref_sha256: sha256(floorplanRef),
      warnings: [localVisionError ? `Local vision parser fallback: ${localVisionError}` : "The source was not an image/PDF readable by the local parser.", "Geometry, dimensions, walls and openings require human confirmation."],
    };
    db.prepare("UPDATE structured_space_snapshots SET requires_confirmation=1,parser_metadata=? WHERE snapshot_id=?")
      .run(JSON.stringify(parser), snapshot.snapshot_id);
    return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshot.snapshot_id));
  }

  function approveStructuredSpace(snapshotId, payload, ctx) {
    const row = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=?")
      .get(snapshotId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("StructuredSpace snapshot not found.", "STRUCTURED_SPACE_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    if (payload.expected_revision !== row.revision) fail("StructuredSpace revision conflict.", "VERSION_CONFLICT", 409, { expected_revision: payload.expected_revision, actual_revision: row.revision });
    db.prepare("UPDATE structured_space_snapshots SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved'")
      .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
    db.prepare("UPDATE structured_space_snapshots SET status='approved',approved_by=?,approved_at=?,requires_confirmation=0 WHERE snapshot_id=?")
      .run(ctx.user_id, now(), snapshotId);
    return serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(snapshotId));
  }

  function correctStructuredSpace(snapshotId, payload, ctx) {
    const source = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=?")
      .get(snapshotId, ctx.tenant_id, ctx.organization_id);
    if (!source) fail("StructuredSpace snapshot not found.", "STRUCTURED_SPACE_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(source.stylematch_project_id, ctx);
    const latest = db.prepare("SELECT * FROM structured_space_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, source.stylematch_project_id);
    if (source.snapshot_id !== latest.snapshot_id || Number(payload.expected_revision) !== source.revision) {
      fail("Corrections must target the latest StructuredSpace revision.", "VERSION_CONFLICT", 409, { expected_revision: payload.expected_revision, actual_revision: latest.revision, latest_snapshot_id: latest.snapshot_id });
    }
    const entityType = String(payload.entity_type || "").trim();
    const entityId = String(payload.entity_id || "").trim();
    const operation = String(payload.operation || "upsert").trim();
    if (!STRUCTURED_SPACE_COLLECTIONS.includes(entityType)) fail("Unsupported StructuredSpace entity type.", "STRUCTURED_SPACE_ENTITY_TYPE_INVALID");
    if (!entityId) fail("entity_id is required.", "STRUCTURED_SPACE_ENTITY_ID_REQUIRED");
    if (!["upsert", "delete"].includes(operation)) fail("operation must be upsert or delete.", "STRUCTURED_SPACE_OPERATION_INVALID");
    const structuredSpace = normalizeStructuredSpace(parseJson(source.payload));
    const collection = structuredSpace[entityType];
    const index = collection.findIndex((entity) => entity?.id === entityId);
    const beforeValue = index >= 0 ? collection[index] : null;
    if (operation === "delete") {
      if (index < 0) fail("StructuredSpace entity not found.", "STRUCTURED_SPACE_ENTITY_NOT_FOUND", 404);
      collection.splice(index, 1);
    } else {
      const afterValue = { ...(beforeValue || {}), ...(payload.value || {}), id: entityId };
      if (index >= 0) collection[index] = afterValue; else collection.push(afterValue);
    }
    const correctionId = uid("correction");
    const nextSnapshotId = uid("space");
    const revision = source.revision + 1;
    const at = now();
    const afterValue = operation === "delete" ? null : collection.find((entity) => entity?.id === entityId);
    const correctionRefs = [...parseJson(source.correction_refs, []), correctionId];
    const canonicalPayload = { schema_version: spatialSchemaVersion, floorplan_version: source.floorplan_version, structured_space: structuredSpace };
    const checksum = sha256(canonicalPayload);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`INSERT INTO structured_space_snapshots
        (snapshot_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,floorplan_version,confidence,payload,correction_refs,checksum,parent_snapshot_id,trace_id,created_by,created_at)
        VALUES (?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?,?)`)
        .run(nextSnapshotId, ctx.tenant_id, ctx.organization_id, source.stylematch_project_id, revision, spatialSchemaVersion,
          source.floorplan_version, payload.confidence == null ? source.confidence : Number(payload.confidence), JSON.stringify(structuredSpace),
          JSON.stringify(correctionRefs), checksum, source.snapshot_id, ctx.trace_id, ctx.user_id, at);
      db.prepare("UPDATE structured_space_snapshots SET parser_metadata=?,requires_confirmation=1 WHERE snapshot_id=?")
        .run(JSON.stringify({ adapter: "human_correction", adapter_version: "SS01-correction-1.0", mode: "human_seed", source_parser: parseJson(source.parser_metadata) }), nextSnapshotId);
      db.prepare(`INSERT INTO structured_space_corrections
        (correction_id,snapshot_id,entity_type,entity_id,operation,before_value,after_value,reason,actor,trace_id,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(correctionId, nextSnapshotId, entityType, entityId, operation, beforeValue == null ? null : JSON.stringify(beforeValue),
          afterValue == null ? null : JSON.stringify(afterValue), payload.reason || null, ctx.user_id, ctx.trace_id, at);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    return {
      snapshot: serializeStructuredSpace(db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=?").get(nextSnapshotId)),
      correction: { correction_id: correctionId, entity_type: entityType, entity_id: entityId, operation, before_value: beforeValue, after_value: afterValue, reason: payload.reason || null, actor: ctx.user_id, created_at: at },
    };
  }

  function serializeAutoLayout(row) {
    return row ? { layout_id: row.layout_id, stylematch_project_id: row.stylematch_project_id, structured_space_ref: row.structured_space_ref,
      revision: row.revision, status: row.status, conceptual: Boolean(row.conceptual), schema_version: row.schema_version,
      rule_version: row.rule_version, placements: parseJson(row.placements, []), validation: parseJson(row.validation), score: Number(row.score || 0), checksum: row.checksum,
      approved_by: row.approved_by, approved_at: row.approved_at, trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at, state_transition_applied: false } : null;
  }

  function generateLayoutCandidatesForProject(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
    if (!space) fail("StructuredSpace snapshot not found for this project.", "STRUCTURED_SPACE_NOT_FOUND", 404);
    const structuredSpace = normalizeStructuredSpace(parseJson(space.payload));
    return {
      schema_version: layoutSchemaVersion,
      rule_version: layoutRuleVersion,
      candidates: generateAutoLayoutCandidates(structuredSpace, payload.placements || [], validateLayoutGeometry, payload.context || {}),
      persisted: false,
    };
  }

  function createAutoLayout(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
    if (!space) fail("StructuredSpace snapshot not found for this project.", "STRUCTURED_SPACE_NOT_FOUND", 404);
    const placements = Array.isArray(payload.placements) ? payload.placements : [];
    const validation = validateLayoutGeometry(normalizeStructuredSpace(parseJson(space.payload)), placements, payload.context || {});
    const previous = db.prepare("SELECT revision FROM auto_layout_candidates WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, projectId);
    const revision = Number(previous?.revision || 0) + 1;
    const layoutId = uid("layout");
    const conceptual = space.status !== "approved";
    const status = validation.valid ? "valid" : "invalid";
    const at = now();
    const checksum = sha256({ schema_version: layoutSchemaVersion, structured_space_ref: space.snapshot_id, placements, validation });
    db.prepare(`INSERT INTO auto_layout_candidates
      (layout_id,tenant_id,organization_id,stylematch_project_id,structured_space_ref,revision,status,conceptual,schema_version,rule_version,placements,validation,score,checksum,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(layoutId, ctx.tenant_id, ctx.organization_id, projectId, space.snapshot_id, revision, status, conceptual ? 1 : 0,
        layoutSchemaVersion, layoutRuleVersion, JSON.stringify(placements), JSON.stringify(validation), validation.score, checksum, ctx.trace_id, ctx.user_id, at);
    return serializeAutoLayout(db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=?").get(layoutId));
  }

  function listAutoLayouts(projectId, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    return db.prepare("SELECT * FROM auto_layout_candidates WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY CASE status WHEN 'approved' THEN 0 ELSE 1 END, score DESC, revision DESC")
      .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeAutoLayout);
  }

  function approveAutoLayout(layoutId, payload, ctx) {
    const row = db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=? AND tenant_id=? AND organization_id=?")
      .get(layoutId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("Auto Layout candidate not found.", "AUTO_LAYOUT_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    const latest = db.prepare("SELECT * FROM auto_layout_candidates WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
    if (row.layout_id !== latest.layout_id || Number(payload.expected_revision) !== row.revision) {
      fail("Layout approval requires the latest revision.", "VERSION_CONFLICT", 409, { expected_revision: payload.expected_revision, actual_revision: latest.revision, latest_layout_id: latest.layout_id });
    }
    const validation = parseJson(row.validation);
    if (!validation.valid || row.status === "invalid") fail("A layout with hard violations cannot be approved.", "AUTO_LAYOUT_HARD_VIOLATIONS", 409, { hard_violations: validation.hard_violations });
    if (row.conceptual) fail("A conceptual layout cannot be approved until its StructuredSpace is approved.", "AUTO_LAYOUT_CONCEPTUAL", 409);
    const space = db.prepare("SELECT status FROM structured_space_snapshots WHERE snapshot_id=?").get(row.structured_space_ref);
    if (space?.status !== "approved") fail("The source StructuredSpace is not approved.", "STRUCTURED_SPACE_APPROVAL_REQUIRED", 409);
    const at = now();
    db.prepare("UPDATE auto_layout_candidates SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved'")
      .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
    db.prepare("UPDATE auto_layout_candidates SET status='approved',approved_by=?,approved_at=? WHERE layout_id=?").run(ctx.user_id, at, layoutId);
    return serializeAutoLayout(db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=?").get(layoutId));
  }

  function serializeExternalToolSession(row) {
    if (!row) return null;
    return { connection_id: row.connection_id, stylematch_project_id: row.stylematch_project_id, tool_type: row.tool_type, external_project_ref: row.external_project_ref, adapter_mode: row.adapter_mode, connector_version: row.connector_version, status: row.status, metadata: parseJson(row.metadata), trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at, updated_at: row.updated_at };
  }

  function createExternalToolSession(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    if (payload.tool_type !== "sketchup") fail("The MVP supports the SketchUp adapter only.", "EXTERNAL_TOOL_TYPE_INVALID");
    if (!String(payload.external_project_ref || "").trim()) fail("external_project_ref is required.", "EXTERNAL_PROJECT_REF_REQUIRED");
    const connectionId = uid("connector");
    const at = now();
    db.prepare(`INSERT INTO stylematch_external_tool_sessions
      (connection_id,tenant_id,organization_id,stylematch_project_id,tool_type,external_project_ref,adapter_mode,connector_version,status,metadata,trace_id,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,'local_native','EDT01-sketchup-1.0','ready',?,?,?,?,?)`)
      .run(connectionId, ctx.tenant_id, ctx.organization_id, projectId, payload.tool_type, String(payload.external_project_ref), JSON.stringify(payload.metadata || {}), ctx.trace_id, ctx.user_id, at, at);
    return serializeExternalToolSession(db.prepare("SELECT * FROM stylematch_external_tool_sessions WHERE connection_id=?").get(connectionId));
  }

  function getExternalToolSession(connectionId, ctx) {
    const row = db.prepare("SELECT * FROM stylematch_external_tool_sessions WHERE connection_id=? AND tenant_id=? AND organization_id=?").get(connectionId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("External tool connection not found.", "EXTERNAL_TOOL_CONNECTION_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    return serializeExternalToolSession(row);
  }

  function captureExternalToolScene(connectionId, payload, ctx) {
    const session = getExternalToolSession(connectionId, ctx);
    if (!String(payload.external_scene_ref || "").trim()) fail("external_scene_ref is required.", "EXTERNAL_SCENE_REF_REQUIRED");
    const camera = payload.camera || {};
    if (![camera.position, camera.target].every((value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)) || !(Number(camera.fov) > 0)) {
      fail("camera requires numeric position[3], target[3], and positive fov.", "EXTERNAL_CAMERA_INVALID");
    }
    const sceneId = uid("scene");
    const at = now();
    const canonical = { external_scene_ref: payload.external_scene_ref, viewport_ref: payload.viewport_ref || null, camera: { position: camera.position, target: camera.target, fov: Number(camera.fov), eye_height: camera.eye_height == null ? null : Number(camera.eye_height) }, geometry_ref: payload.geometry_ref || null, material_refs: payload.material_refs || [], structured_space_ref: payload.structured_space_ref || null };
    const checksum = sha256({ schema_version: externalToolConnectorSchemaVersion, connection_id: connectionId, ...canonical });
    db.prepare(`INSERT INTO stylematch_external_tool_scenes
      (scene_id,connection_id,tenant_id,organization_id,stylematch_project_id,external_scene_ref,viewport_ref,camera,geometry_ref,material_refs,structured_space_ref,checksum,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(sceneId, connectionId, ctx.tenant_id, ctx.organization_id, session.stylematch_project_id, canonical.external_scene_ref, canonical.viewport_ref, JSON.stringify(canonical.camera), canonical.geometry_ref, JSON.stringify(canonical.material_refs), canonical.structured_space_ref, checksum, ctx.trace_id, ctx.user_id, at);
    return { schema_version: externalToolConnectorSchemaVersion, scene_id: sceneId, connection_id: connectionId, stylematch_project_id: session.stylematch_project_id, ...canonical, checksum, created_at: at };
  }

  function getLatestExternalToolScene(connectionId, ctx) {
    const session = getExternalToolSession(connectionId, ctx);
    const row = db.prepare("SELECT * FROM stylematch_external_tool_scenes WHERE connection_id=? AND tenant_id=? AND organization_id=? ORDER BY id DESC LIMIT 1")
      .get(connectionId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("Captured scene not found.", "EXTERNAL_SCENE_NOT_FOUND", 404);
    return {
      schema_version: externalToolConnectorSchemaVersion,
      scene_id: row.scene_id,
      connection_id: connectionId,
      stylematch_project_id: session.stylematch_project_id,
      external_scene_ref: row.external_scene_ref,
      viewport_ref: row.viewport_ref,
      camera: parseJson(row.camera),
      geometry_ref: row.geometry_ref,
      material_refs: parseJson(row.material_refs, []),
      structured_space_ref: row.structured_space_ref,
      checksum: row.checksum,
      created_at: row.created_at,
    };
  }

  function createExternalRenderRoundTrip(connectionId, payload, ctx) {
    const session = getExternalToolSession(connectionId, ctx);
    const scene = db.prepare("SELECT * FROM stylematch_external_tool_scenes WHERE scene_id=? AND connection_id=? AND tenant_id=? AND organization_id=?").get(payload.scene_id, connectionId, ctx.tenant_id, ctx.organization_id);
    if (!scene) fail("Captured scene not found.", "EXTERNAL_SCENE_NOT_FOUND", 404);
    const camera = parseJson(scene.camera);
    const renderTaskId = uid("external_render");
    let queuedAiTask = null;
    if (payload.trigger_ai_render) {
      const styleLabel = String(payload.style || "現代簡約").trim();
      const prompt = String(payload.prompt || `SketchUp scene ${scene.external_scene_ref}, ${styleLabel} interior visualization, camera fov ${camera?.fov || 60}`).trim();
      const aiTaskId = uid("aitask");
      const at = now();
      const seed = Math.floor(Math.random() * 2147483647);
      db.prepare(`INSERT INTO ai_image_tasks (ai_task_id,prompt_id,tenant_id,organization_id,purpose,consent_ref,trace_id,idempotency_key,stylematch_project_id,case_code,prompt,negative_prompt,workflow_version,checkpoint,seed,width,height,status,created_at,updated_at,requested_output_type,operation_metadata,provider_id,model_id,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(aiTaskId, null, ctx.tenant_id, ctx.organization_id, ctx.purpose || "external_tool_render", ctx.consent_ref || "consent_connector", ctx.trace_id, `connector:${renderTaskId}`, session.stylematch_project_id, null, prompt, "low quality, blurry, distorted", "connector-roundtrip-v1", defaultCheckpoint, seed, 1024, 1024, "queued", at, at, "connector_roundtrip", JSON.stringify({ connection_id: connectionId, scene_id: scene.scene_id, camera }), defaultAiProvider, defaultCheckpoint, ctx.user_id || null);
      if (onTriggerConnectorAiRender) {
        onTriggerConnectorAiRender({ aiTaskId, prompt, seed });
      }
      queuedAiTask = { ai_task_id: aiTaskId, status: "queued" };
    }
    return { render_task_id: renderTaskId, connection_id: connectionId, scene_id: scene.scene_id, stylematch_project_id: session.stylematch_project_id, status: "ready_for_stylematch_render", adapter_mode: session.adapter_mode, ai_task: queuedAiTask, source_trace: { external_scene_ref: scene.external_scene_ref, viewport_ref: scene.viewport_ref, camera, checksum: scene.checksum }, state_transition_applied: false, created_at: now() };
  }

  function serializeApprovedAsset(row) {
    return row ? { asset_id: row.asset_id, logical_asset_id: row.logical_asset_id, stylematch_project_id: row.stylematch_project_id,
      revision: row.revision, status: row.status, schema_version: row.schema_version, asset_type: row.asset_type, label: row.label,
      local_ref: row.local_ref, metadata: parseJson(row.metadata), checksum: row.checksum, parent_asset_id: row.parent_asset_id,
      approved_by: row.approved_by, approved_at: row.approved_at, trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at } : null;
  }

  function listApprovedAssets(projectId, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    return db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY logical_asset_id,revision DESC")
      .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeApprovedAsset);
  }

  function createApprovedAsset(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    const allowedTypes = new Set(["image", "floorplan", "proposal", "document", "other"]);
    if (!allowedTypes.has(payload.asset_type)) fail("Unsupported asset_type.", "APPROVED_ASSET_TYPE_INVALID");
    if (!String(payload.local_ref || "").trim()) fail("local_ref is required.", "APPROVED_ASSET_LOCAL_REF_REQUIRED");
    const logicalAssetId = String(payload.logical_asset_id || uid("logical_asset"));
    const previous = db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND logical_asset_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, projectId, logicalAssetId);
    const revision = Number(previous?.revision || 0) + 1;
    const assetId = uid("asset_revision");
    const at = now();
    const metadata = payload.metadata || {};
    const checksum = payload.checksum || sha256({ local_ref: String(payload.local_ref), metadata, revision });
    db.prepare(`INSERT INTO stylematch_approved_assets
      (asset_id,logical_asset_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,asset_type,label,local_ref,metadata,checksum,parent_asset_id,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?,?)`)
      .run(assetId, logicalAssetId, ctx.tenant_id, ctx.organization_id, projectId, revision, approvedAssetSchemaVersion,
        payload.asset_type, String(payload.label || payload.asset_type), String(payload.local_ref), JSON.stringify(metadata), checksum, previous?.asset_id || null,
        ctx.trace_id, ctx.user_id, at);
    return serializeApprovedAsset(db.prepare("SELECT * FROM stylematch_approved_assets WHERE asset_id=?").get(assetId));
  }

  function approveAsset(assetId, payload, ctx) {
    const row = db.prepare("SELECT * FROM stylematch_approved_assets WHERE asset_id=? AND tenant_id=? AND organization_id=?").get(assetId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("Approved Asset candidate not found.", "APPROVED_ASSET_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    const latest = db.prepare("SELECT * FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND logical_asset_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.logical_asset_id);
    if (latest.asset_id !== row.asset_id || Number(payload.expected_revision) !== row.revision) fail("Asset approval requires the latest revision.", "VERSION_CONFLICT", 409, { actual_revision: latest.revision });
    db.prepare("UPDATE stylematch_approved_assets SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND logical_asset_id=? AND status='approved'")
      .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.logical_asset_id);
    db.prepare("UPDATE stylematch_approved_assets SET status='approved',approved_by=?,approved_at=? WHERE asset_id=?").run(ctx.user_id, now(), assetId);
    return serializeApprovedAsset(db.prepare("SELECT * FROM stylematch_approved_assets WHERE asset_id=?").get(assetId));
  }

  function serializeLocalArtifact(row) {
    return row ? { artifact_id: row.artifact_id, logical_artifact_id: row.logical_artifact_id, artifact_kind: row.artifact_kind,
      stylematch_project_id: row.stylematch_project_id, revision: row.revision, status: row.status, schema_version: row.schema_version,
      label: row.label, local_ref: row.local_ref, metadata: parseJson(row.metadata), checksum: row.checksum,
      parent_artifact_id: row.parent_artifact_id, approved_by: row.approved_by, approved_at: row.approved_at,
      trace_id: row.trace_id, created_by: row.created_by, created_at: row.created_at } : null;
  }

  function assertLocalArtifactKind(kind) {
    if (!localArtifactSchemaVersions[kind]) fail("Unsupported local artifact kind.", "LOCAL_ARTIFACT_KIND_INVALID");
  }

  function listLocalArtifacts(projectId, kind, ctx) {
    assertLocalArtifactKind(kind);
    assertStyleMatchCaseAuthorization(projectId, ctx);
    return db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? ORDER BY logical_artifact_id,revision DESC")
      .all(ctx.tenant_id, ctx.organization_id, projectId, kind).map(serializeLocalArtifact);
  }

  function createLocalArtifact(projectId, kind, payload, ctx) {
    assertLocalArtifactKind(kind);
    assertStyleMatchCaseAuthorization(projectId, ctx);
    if (!String(payload.local_ref || "").trim()) fail("local_ref is required.", "LOCAL_ARTIFACT_REF_REQUIRED");
    const logicalId = String(payload.logical_artifact_id || uid(`logical_${kind}`));
    const previous = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? AND logical_artifact_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, projectId, kind, logicalId);
    const revision = Number(previous?.revision || 0) + 1;
    const artifactId = uid(`${kind}_revision`);
    const metadata = payload.metadata || {};
    const checksum = payload.checksum || sha256({ artifact_kind: kind, local_ref: String(payload.local_ref), metadata, revision });
    db.prepare(`INSERT INTO stylematch_local_artifacts
      (artifact_id,logical_artifact_id,artifact_kind,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,label,local_ref,metadata,checksum,parent_artifact_id,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?)`)
      .run(artifactId, logicalId, kind, ctx.tenant_id, ctx.organization_id, projectId, revision, localArtifactSchemaVersions[kind],
        String(payload.label || kind), String(payload.local_ref), JSON.stringify(metadata), checksum, previous?.artifact_id || null, ctx.trace_id, ctx.user_id, now());
    return serializeLocalArtifact(db.prepare("SELECT * FROM stylematch_local_artifacts WHERE artifact_id=?").get(artifactId));
  }

  function approveLocalArtifact(artifactId, payload, ctx) {
    const row = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE artifact_id=? AND tenant_id=? AND organization_id=?").get(artifactId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("Local artifact candidate not found.", "LOCAL_ARTIFACT_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    const latest = db.prepare("SELECT * FROM stylematch_local_artifacts WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? AND logical_artifact_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.artifact_kind, row.logical_artifact_id);
    if (latest.artifact_id !== row.artifact_id || Number(payload.expected_revision) !== row.revision) fail("Artifact approval requires the latest revision.", "VERSION_CONFLICT", 409, { actual_revision: latest.revision });
    db.prepare("UPDATE stylematch_local_artifacts SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND artifact_kind=? AND logical_artifact_id=? AND status='approved'")
      .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id, row.artifact_kind, row.logical_artifact_id);
    db.prepare("UPDATE stylematch_local_artifacts SET status='approved',approved_by=?,approved_at=? WHERE artifact_id=?").run(ctx.user_id, now(), artifactId);
    return serializeLocalArtifact(db.prepare("SELECT * FROM stylematch_local_artifacts WHERE artifact_id=?").get(artifactId));
  }

  function serializeProposalSnapshot(row) {
    return row ? { ...parseJson(row.payload), proposal_snapshot_id: row.proposal_snapshot_id,
      stylematch_project_id: row.stylematch_project_id, revision: row.revision, status: row.status,
      schema_version: row.schema_version, structured_space_ref: row.structured_space_ref,
      approved_layout_ref: row.approved_layout_ref, checksum: row.checksum,
      parent_snapshot_id: row.parent_snapshot_id, approved_by: row.approved_by,
      approved_at: row.approved_at, trace_id: row.trace_id, created_by: row.created_by,
      created_at: row.created_at, state_transition_applied: false } : null;
  }

  function listProposalSnapshots(projectId, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    return db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC")
      .all(ctx.tenant_id, ctx.organization_id, projectId).map(serializeProposalSnapshot);
  }

  function createProposalSnapshot(projectId, payload, ctx) {
    assertStyleMatchCaseAuthorization(projectId, ctx);
    const space = db.prepare("SELECT * FROM structured_space_snapshots WHERE snapshot_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.structured_space_ref, ctx.tenant_id, ctx.organization_id, projectId);
    const layout = db.prepare("SELECT * FROM auto_layout_candidates WHERE layout_id=? AND tenant_id=? AND organization_id=? AND stylematch_project_id=?")
      .get(payload.approved_layout_ref, ctx.tenant_id, ctx.organization_id, projectId);
    if (!space || space.status !== "approved") fail("Proposal Snapshot requires an approved StructuredSpace.", "PROPOSAL_SPACE_APPROVAL_REQUIRED", 409);
    if (!layout || layout.status !== "approved") fail("Proposal Snapshot requires an approved Auto Layout.", "PROPOSAL_LAYOUT_APPROVAL_REQUIRED", 409);
    if (layout.structured_space_ref !== space.snapshot_id) fail("Proposal references do not share the same StructuredSpace.", "PROPOSAL_REFERENCE_MISMATCH", 409);
    if (!payload.requirements || typeof payload.requirements !== "object") fail("requirements snapshot is required.", "PROPOSAL_REQUIREMENTS_REQUIRED");
    if (!payload.style_dna || typeof payload.style_dna !== "object") fail("style_dna snapshot is required.", "PROPOSAL_STYLE_DNA_REQUIRED");
    if (!payload.budget || typeof payload.budget !== "object") fail("budget snapshot is required.", "PROPOSAL_BUDGET_REQUIRED");
    const previous = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, projectId);
    const revision = Number(previous?.revision || 0) + 1;
    const proposalSnapshotId = uid("proposal_snapshot");
    const canonical = {
      requirements: payload.requirements,
      style_dna: payload.style_dna,
      budget: payload.budget,
      confirmed_reference_set: Array.isArray(payload.confirmed_reference_set) ? payload.confirmed_reference_set : [],
      approved_asset_refs: db.prepare("SELECT asset_id,revision,checksum FROM stylematch_approved_assets WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved' ORDER BY logical_asset_id")
        .all(ctx.tenant_id, ctx.organization_id, projectId),
      assumptions: Array.isArray(payload.assumptions) ? payload.assumptions : [],
      unresolved_risks: Array.isArray(payload.unresolved_risks) ? payload.unresolved_risks : [],
      authority_boundary: { design_proposal_approval: true, isafe_gate_decision: false, r5_2_state_transition: false },
    };
    const checksum = sha256({ schema_version: proposalSnapshotSchemaVersion, project_id: projectId, revision,
      structured_space_ref: space.snapshot_id, structured_space_checksum: space.checksum,
      approved_layout_ref: layout.layout_id, layout_checksum: layout.checksum, payload: canonical });
    const at = now();
    db.prepare(`INSERT INTO stylematch_proposal_snapshots
      (proposal_snapshot_id,tenant_id,organization_id,stylematch_project_id,revision,status,schema_version,structured_space_ref,approved_layout_ref,payload,checksum,parent_snapshot_id,trace_id,created_by,created_at)
      VALUES (?,?,?,?,?,'candidate',?,?,?,?,?,?,?,?,?)`)
      .run(proposalSnapshotId, ctx.tenant_id, ctx.organization_id, projectId, revision, proposalSnapshotSchemaVersion,
        space.snapshot_id, layout.layout_id, JSON.stringify(canonical), checksum, previous?.proposal_snapshot_id || null, ctx.trace_id, ctx.user_id, at);
    return serializeProposalSnapshot(db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=?").get(proposalSnapshotId));
  }

  function approveProposalSnapshot(proposalSnapshotId, payload, ctx) {
    const row = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=? AND tenant_id=? AND organization_id=?")
      .get(proposalSnapshotId, ctx.tenant_id, ctx.organization_id);
    if (!row) fail("Proposal Snapshot not found.", "PROPOSAL_SNAPSHOT_NOT_FOUND", 404);
    assertStyleMatchCaseAuthorization(row.stylematch_project_id, ctx);
    const latest = db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? ORDER BY revision DESC LIMIT 1")
      .get(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
    if (latest.proposal_snapshot_id !== row.proposal_snapshot_id || Number(payload.expected_revision) !== row.revision) {
      fail("Proposal approval requires the latest revision.", "VERSION_CONFLICT", 409, { actual_revision: latest.revision });
    }
    const space = db.prepare("SELECT status FROM structured_space_snapshots WHERE snapshot_id=?").get(row.structured_space_ref);
    const layout = db.prepare("SELECT status,structured_space_ref FROM auto_layout_candidates WHERE layout_id=?").get(row.approved_layout_ref);
    if (space?.status !== "approved" || layout?.status !== "approved" || layout.structured_space_ref !== row.structured_space_ref) {
      fail("Proposal source approvals changed or no longer match.", "PROPOSAL_SOURCE_APPROVAL_INVALID", 409);
    }
    db.prepare("UPDATE stylematch_proposal_snapshots SET status='superseded' WHERE tenant_id=? AND organization_id=? AND stylematch_project_id=? AND status='approved'")
      .run(ctx.tenant_id, ctx.organization_id, row.stylematch_project_id);
    db.prepare("UPDATE stylematch_proposal_snapshots SET status='approved',approved_by=?,approved_at=? WHERE proposal_snapshot_id=?")
      .run(ctx.user_id, now(), proposalSnapshotId);
    return serializeProposalSnapshot(db.prepare("SELECT * FROM stylematch_proposal_snapshots WHERE proposal_snapshot_id=?").get(proposalSnapshotId));
  }

  return {
    listStructuredSpaces,
    createStructuredSpace,
    parseFloorplan,
    approveStructuredSpace,
    correctStructuredSpace,
    generateLayoutCandidatesForProject,
    createAutoLayout,
    listAutoLayouts,
    approveAutoLayout,
    createExternalToolSession,
    getExternalToolSession,
    captureExternalToolScene,
    getLatestExternalToolScene,
    createExternalRenderRoundTrip,
    listApprovedAssets,
    createApprovedAsset,
    approveAsset,
    listLocalArtifacts,
    createLocalArtifact,
    approveLocalArtifact,
    listProposalSnapshots,
    createProposalSnapshot,
    approveProposalSnapshot,
  };
}
