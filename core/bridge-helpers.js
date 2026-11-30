(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PhyloRenderBridgeHelpers=api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function rawDescendantTipLabels(root) {
    const labels = [];
    (function visit(node) {
      if (!node) return;
      if (!node.children || !node.children.length) {
        if (node.label !== undefined && node.label !== null && String(node.label) !== "") {
          labels.push(String(node.label));
        }
        return;
      }
      node.children.forEach(visit);
    })(root);
    return labels;
  }

  function resolveTipLabelOverrides(overrides, rawLabels, policy, identityApi) {
    const entries = Object.entries(overrides || {});
    if (!entries.length) return {};
    const exactSet = new Set(rawLabels);
    const byPolicy = new Map();
    for (const label of rawLabels) {
      const key = identityApi.tipIdentityKey(label, policy);
      const list = byPolicy.get(key) || [];
      list.push(label);
      byPolicy.set(key, list);
    }
    const resolved = {};
    const seenTargets = new Set();
    for (const [rawKey, displayValue] of entries) {
      const candidateKey = String(rawKey || "").trim();
      let matchedLabel = null;
      if (exactSet.has(candidateKey)) {
        matchedLabel = candidateKey;
      } else {
        const key = identityApi.tipIdentityKey(candidateKey, policy);
        const candidates = byPolicy.get(key) || [];
        if (candidates.length === 1) {
          matchedLabel = candidates[0];
        } else if (candidates.length > 1) {
          throw Object.assign(
            new Error(`Tip override key "${rawKey}" matches multiple raw tip labels after normalization`),
            { code: "INVALID_TIP_OVERRIDE", field: "tip_label_overrides" },
          );
        }
      }
      if (!matchedLabel) {
        throw Object.assign(
          new Error(`Tip override key "${rawKey}" was not found among raw tip labels in the current tree`),
          { code: "INVALID_TIP_OVERRIDE", field: "tip_label_overrides" },
        );
      }
      if (seenTargets.has(matchedLabel)) {
        throw Object.assign(
          new Error(`Multiple tip_label_overrides entries map to the same raw tip label "${matchedLabel}"`),
          { code: "INVALID_TIP_OVERRIDE", field: "tip_label_overrides" },
        );
      }
      seenTargets.add(matchedLabel);
      resolved[matchedLabel] = String(displayValue);
    }
    return resolved;
  }

  function deadlineMsForSpec(workspace, effectiveOptions) {
    if (workspace === "time" && effectiveOptions?.time?.age_minimum === 0 && effectiveOptions?.time?.age_maximum == null) {
      return 1800000;
    }
    if (workspace === "cloud") return 1800000;
    return 600000;
  }

  function applyCladeHierarchy(target, nodeId, entry, prefix, hierarchyApi) {
    const barStyle = hierarchyApi.normalizeBarStyle(entry?.bar_style, `${prefix}.bar_style`);
    const tier = hierarchyApi.normalizeTier(entry?.tier, `${prefix}.tier`);
    target.cladeBarStyles.set(nodeId, barStyle);
    if (tier === null) target.cladeTiers.delete(nodeId);
    else target.cladeTiers.set(nodeId, tier);
  }

  function serializeCladeHierarchy(source, nodeId) {
    return {
      bar_style: source.cladeBarStyles?.get(nodeId) || "auto",
      ...(source.cladeTiers?.has(nodeId) ? { tier: source.cladeTiers.get(nodeId) } : {}),
    };
  }

  function inspectSupportSummary(root, fields, supportScaleApi, inputApi) {
    const columnValues = new Map();
    const visit = (node, isRoot) => {
      if (!node?.children?.length) return;
      if (!isRoot) {
        const raw = inputApi.supportFromNode(node);
        if (raw) {
          String(raw).trim().split("/").forEach((part, index) => {
            const list = columnValues.get(index) || [];
            list.push(part);
            columnValues.set(index, list);
          });
        }
      }
      node.children.forEach(child => visit(child, false));
    };
    visit(root, true);
    if (!columnValues.size) {
      return { has_support_values: false, columns: [], requires_explicit_scale: false, recommended_scale: null,
        guidance: "No default branch support labels detected on internal branches." };
    }
    const columns = [...columnValues.keys()].sort((a, b) => a - b).map(index => {
      try {
        return { column_index: index, ...supportScaleApi.describe(supportScaleApi.fromValues(columnValues.get(index))) };
      } catch (error) {
        return { column_index: index, count: columnValues.get(index).length, min: null, max: null, sample_values: columnValues.get(index).slice(0, 5),
          inferred_scale: "out_of_range", requires_explicit_scale: false, recommended_scale: null, guidance: error.message };
      }
    });
    const requiresExplicit = columns.some(col => col.requires_explicit_scale);
    const recommendedParts = columns.map(col => col.recommended_scale).filter(Boolean);
    const recommendedScale = recommendedParts.length === columns.length ? recommendedParts.join("/") : null;
    return {
      has_support_values: true,
      columns,
      requires_explicit_scale: requiresExplicit,
      recommended_scale: recommendedScale,
      guidance: requiresExplicit
        ? `Explicit unit required before rendering (${recommendedScale || "probability or percent"}); set options.support.scale (phylogeny), options.conflict.primary_support_scale / secondary_support_scale (conflict), or options.cloud.phyparts_scale (cloud).`
        : `Scale auto-detected cleanly as ${recommendedScale || "percent"}.`,
    };
  }

  function cloudDiagnosticWarnings(cloud, options = {}) {
    const out = [], audit = cloud?.geneAudit, cOpts = options?.cloud || {};
    if (audit && cOpts.show_gene !== false && audit.total >= 30 && audit.accepted > 0 && (audit.accepted < 15 || audit.accepted / audit.total < 0.15)) {
      out.push(`Only ${audit.accepted}/${audit.total} gene trees contain the complete species taxon set and are drawn in the background cloudogram; a sparse cloud overlay may look noisy or jagged (discordance pies still use all ${audit.stats?.accepted ?? audit.accepted} comparable trees).`);
    }
    if (audit?.quality && audit.accepted > 0 && (audit.quality.tinyBranchRatioMean >= 0.25 || audit.quality.treesWithHighTinyBranches > audit.accepted / 2)) {
      out.push(`${audit.quality.treesWithHighTinyBranches}/${audit.accepted} overlaid gene trees have >=25% near-zero edges (<=1e-5; mean ${(audit.quality.tinyBranchRatioMean * 100).toFixed(1)}%), which limits divergence-time resolution and can distort cloudogram alignment.`);
    }
    const unrootable = audit?.stats?.unrootable || 0;
    if ((cOpts.phyparts_root_policy || "outgroup") === "outgroup" && unrootable > 0 && (unrootable >= 10 || unrootable / Math.max(1, audit?.total || 1) >= 0.05)) {
      out.push(`${unrootable}/${audit.total} gene trees were excluded as unrootable under the single inferred outgroup policy; if trees are already pre-rooted (e.g., with alternative outgroups), switch phyparts_root_policy to "input" or specify phyparts_outgroups explicitly.`);
    }
    const ages = cloud?.datedAges?.get?.(cloud.speciesRoot), rootAge = ages?.get?.(cloud.speciesRoot) ?? cloud?.datedRootAge;
    if (ages instanceof Map && Number.isFinite(rootAge) && rootAge > 0) {
      const internal = [...ages.entries()].filter(([n, a]) => n !== cloud.speciesRoot && n?.children?.length && Number.isFinite(a)).map(([, a]) => a);
      const compressed = internal.filter(a => a <= rootAge * 0.15).length;
      if (internal.length >= 10 && compressed / internal.length >= 0.8) {
        out.push(`Distant outgroups dominate the branch span: ${compressed}/${internal.length} ingroup nodes cluster within the youngest 15% of root age (${rootAge}); consider trimming distant outgroups or using an independent time-calibrated species tree for clearer ingroup spacing.`);
      }
    }
    return out;
  }

  return Object.freeze({
    rawDescendantTipLabels,
    resolveTipLabelOverrides,
    deadlineMsForSpec,
    applyCladeHierarchy,
    serializeCladeHierarchy,
    inspectSupportSummary,
    cloudDiagnosticWarnings,
  });
});
