import { MATERIAL_CATALOG_VERSION, mapBudget, searchCatalog } from "../../material-catalog.mjs";
import { VIEWSET_SCHEMA_VERSION, validateViewSet } from "../../viewset-consistency.mjs";

/**
 * HTTP Route Group: StructuredSpace, AutoLayout, SketchUp External Connectors,
 * Approved Assets, Local Artifacts, ViewSets, Materials/Products Catalog,
 * Budget Mapping, and Proposal Snapshots.
 */
export function createStyleMatchSpatialRoutes({
  auth,
  spatial,
  schemaVersions,
  send,
  readBody,
}) {
  const {
    spatialSchemaVersion,
    layoutSchemaVersion,
    layoutRuleVersion,
    proposalSnapshotSchemaVersion,
    approvedAssetSchemaVersion,
    localArtifactSchemaVersions,
  } = schemaVersions;

  return async function handleStyleMatchSpatialRoutes(req, res, url, ctx) {
    const structuredSpacesMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/structured-spaces$/);
    const approvedAssetsMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/approved-assets$/);
    const localArtifactsMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/local-artifacts\/(viewset|material_selection|external_scene)$/);

    if (req.method === "GET" && localArtifactsMatch) {
      const projectId = decodeURIComponent(localArtifactsMatch[1]);
      const artifactKind = localArtifactsMatch[2];
      return send(req, res, 200, { schema_version: localArtifactSchemaVersions[artifactKind], artifacts: spatial.listLocalArtifacts(projectId, artifactKind, ctx) });
    }
    if (req.method === "POST" && localArtifactsMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "local_artifact_create");
      return send(req, res, 201, spatial.createLocalArtifact(decodeURIComponent(localArtifactsMatch[1]), localArtifactsMatch[2], await readBody(req), ctx));
    }

    const localArtifactApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/local-artifacts\/([^/]+)\/approve$/);
    if (req.method === "POST" && localArtifactApproveMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer"], "local_artifact_approve");
      return send(req, res, 200, spatial.approveLocalArtifact(decodeURIComponent(localArtifactApproveMatch[1]), await readBody(req), ctx));
    }

    if (req.method === "GET" && approvedAssetsMatch) {
      const projectId = decodeURIComponent(approvedAssetsMatch[1]);
      return send(req, res, 200, { schema_version: approvedAssetSchemaVersion, assets: spatial.listApprovedAssets(projectId, ctx) });
    }
    if (req.method === "POST" && approvedAssetsMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "approved_asset_create");
      return send(req, res, 201, spatial.createApprovedAsset(decodeURIComponent(approvedAssetsMatch[1]), await readBody(req), ctx));
    }

    const approvedAssetApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/approved-assets\/([^/]+)\/approve$/);
    if (req.method === "POST" && approvedAssetApproveMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer"], "approved_asset_approve");
      return send(req, res, 200, spatial.approveAsset(decodeURIComponent(approvedAssetApproveMatch[1]), await readBody(req), ctx));
    }

    const floorplanParseMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/structured-spaces:parse$/);
    if (req.method === "POST" && floorplanParseMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "floorplan_parse");
      return send(req, res, 201, await spatial.parseFloorplan(decodeURIComponent(floorplanParseMatch[1]), await readBody(req), ctx));
    }

    if (req.method === "GET" && structuredSpacesMatch) {
      return send(req, res, 200, { schema_version: spatialSchemaVersion, snapshots: spatial.listStructuredSpaces(decodeURIComponent(structuredSpacesMatch[1]), ctx) });
    }
    if (req.method === "POST" && structuredSpacesMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "structured_space_create");
      return send(req, res, 201, spatial.createStructuredSpace(decodeURIComponent(structuredSpacesMatch[1]), await readBody(req), ctx));
    }

    const structuredSpaceApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/structured-spaces\/([^/]+)\/approve$/);
    if (req.method === "POST" && structuredSpaceApproveMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer"], "structured_space_approve");
      return send(req, res, 200, spatial.approveStructuredSpace(decodeURIComponent(structuredSpaceApproveMatch[1]), await readBody(req), ctx));
    }

    const structuredSpaceCorrectionMatch = url.pathname.match(/^\/api\/v1\/stylematch\/structured-spaces\/([^/]+)\/corrections$/);
    if (req.method === "POST" && structuredSpaceCorrectionMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "structured_space_correct");
      return send(req, res, 201, spatial.correctStructuredSpace(decodeURIComponent(structuredSpaceCorrectionMatch[1]), await readBody(req), ctx));
    }

    const autoLayoutMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/layouts$/);
    const autoLayoutGenerateMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/layouts:generate$/);
    if (req.method === "POST" && autoLayoutGenerateMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "auto_layout_generate");
      return send(req, res, 200, spatial.generateLayoutCandidatesForProject(decodeURIComponent(autoLayoutGenerateMatch[1]), await readBody(req), ctx));
    }
    if (req.method === "GET" && autoLayoutMatch) {
      return send(req, res, 200, { schema_version: layoutSchemaVersion, rule_version: layoutRuleVersion, layouts: spatial.listAutoLayouts(decodeURIComponent(autoLayoutMatch[1]), ctx) });
    }
    if (req.method === "POST" && autoLayoutMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "auto_layout_validate");
      return send(req, res, 201, spatial.createAutoLayout(decodeURIComponent(autoLayoutMatch[1]), await readBody(req), ctx));
    }

    const autoLayoutApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/layouts\/([^/]+)\/approve$/);
    if (req.method === "POST" && autoLayoutApproveMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer"], "auto_layout_approve");
      return send(req, res, 200, spatial.approveAutoLayout(decodeURIComponent(autoLayoutApproveMatch[1]), await readBody(req), ctx));
    }

    const sketchupSessionMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/connectors\/sketchup\/session$/);
    if (req.method === "POST" && sketchupSessionMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "external_tool_session");
      return send(req, res, 201, spatial.createExternalToolSession(decodeURIComponent(sketchupSessionMatch[1]), { ...(await readBody(req)), tool_type: "sketchup" }, ctx));
    }

    const connectorStatusMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/status$/);
    if (req.method === "GET" && connectorStatusMatch) return send(req, res, 200, spatial.getExternalToolSession(decodeURIComponent(connectorStatusMatch[1]), ctx));

    const connectorSceneMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/scenes$/);
    if (req.method === "POST" && connectorSceneMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "external_scene_capture");
      return send(req, res, 201, spatial.captureExternalToolScene(decodeURIComponent(connectorSceneMatch[1]), await readBody(req), ctx));
    }

    const connectorLatestSceneMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/scenes\/latest$/);
    if (req.method === "GET" && connectorLatestSceneMatch) return send(req, res, 200, spatial.getLatestExternalToolScene(decodeURIComponent(connectorLatestSceneMatch[1]), ctx));

    const connectorRenderMatch = url.pathname.match(/^\/api\/v1\/stylematch\/connectors\/([^/]+)\/render$/);
    if (req.method === "POST" && connectorRenderMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "external_render_round_trip");
      return send(req, res, 202, spatial.createExternalRenderRoundTrip(decodeURIComponent(connectorRenderMatch[1]), await readBody(req), ctx));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/viewsets/validate") {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "viewset_validate");
      return send(req, res, 200, validateViewSet(await readBody(req)));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/viewsets/schema") {
      return send(req, res, 200, { schema_version: VIEWSET_SCHEMA_VERSION, selective_retry: true });
    }

    if (req.method === "GET" && ["/api/v1/materials/search", "/api/v1/products/search"].includes(url.pathname)) {
      const type = url.pathname.includes("products") ? "product" : "material";
      return send(req, res, 200, { schema_version: MATERIAL_CATALOG_VERSION, items: searchCatalog({ query: url.searchParams.get("q") || "", category: url.searchParams.get("category") || undefined, style_tag: url.searchParams.get("style_tag") || undefined }).filter((item) => item.type === type) });
    }

    const budgetMapMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/budget-map$/);
    if (req.method === "POST" && budgetMapMatch) {
      auth.assertWriteOrVerifiedMember(req);
      const projectId = decodeURIComponent(budgetMapMatch[1]);
      auth.assertStyleMatchCaseAuthorization(projectId, ctx);
      const payload = await readBody(req);
      return send(req, res, 200, { stylematch_project_id: projectId, ...mapBudget(payload.selections, payload.budget) });
    }

    const proposalSnapshotMatch = url.pathname.match(/^\/api\/v1\/stylematch\/projects\/([^/]+)\/proposal-snapshots$/);
    if (req.method === "GET" && proposalSnapshotMatch) {
      return send(req, res, 200, { schema_version: proposalSnapshotSchemaVersion, proposals: spatial.listProposalSnapshots(decodeURIComponent(proposalSnapshotMatch[1]), ctx) });
    }
    if (req.method === "POST" && proposalSnapshotMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "proposal_snapshot_create");
      return send(req, res, 201, spatial.createProposalSnapshot(decodeURIComponent(proposalSnapshotMatch[1]), await readBody(req), ctx));
    }

    const proposalSnapshotApproveMatch = url.pathname.match(/^\/api\/v1\/stylematch\/proposal-snapshots\/([^/]+)\/approve$/);
    if (req.method === "POST" && proposalSnapshotApproveMatch) {
      if (!auth.assertWriteOrVerifiedMember(req)) auth.assertMemberTier(ctx, ["headquarter", "dealer"], "proposal_snapshot_approve");
      return send(req, res, 200, spatial.approveProposalSnapshot(decodeURIComponent(proposalSnapshotApproveMatch[1]), await readBody(req), ctx));
    }

    return false;
  };
}
