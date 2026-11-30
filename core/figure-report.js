/* Shared report fragments for ordinary, Dating, cloud and conflict output. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PhyloRenderFigureReport=api;})(globalThis,function(){
"use strict";

function output({physical = {}, canvas = {}, aspectMode = "auto", requestedAspectRatio = null,
  layout = {}, requestedPngScale = null, actualPngScale, requestedDpi} = {}) {
  const actualAspectRatio = Number(canvas.width || 0) / Math.max(1, Number(canvas.height || 0));
  const wMm = Number(physical.width_mm), hMm = Number.isFinite(Number(physical.height_mm)) ? Number(physical.height_mm) : (Number.isFinite(wMm) && actualAspectRatio > 0 ? wMm / actualAspectRatio : NaN);
  return {
    ...physical,
    ...(Number.isFinite(wMm) && Number.isFinite(hMm) ? {
      physical_size_pt: { width: wMm * 72 / 25.4, height: hMm * 72 / 25.4 },
      coordinate_note: "Physical print size is width_mm x height_mm (or physical_size_pt in pt). SVG viewBox width (1000) is unitless relative drawing coordinates and canvas.width is internal layout pixels; do not treat either as 96-DPI pixels when converting SVG to PDF.",
    } : {}),
    ...(requestedDpi == null ? {} : {requested_dpi: requestedDpi}),
    aspect_mode: aspectMode,
    requested_aspect_ratio: requestedAspectRatio,
    actual_aspect_ratio: actualAspectRatio,
    auto_expanded: Boolean(layout.autoExpanded),
    horizontal_expansion: Number(layout.horizontalExpansion || 1),
    ...(layout.automaticRows ? {automatic_row_layout: {...layout.automaticRows}} : {}),
    ...(requestedPngScale == null ? {} : {requested_png_scale: requestedPngScale}),
    ...(actualPngScale === undefined ? {} : {actual_png_scale: actualPngScale}),
  };
}

function fontPortability({families = [], fontsReady = true, systemFontsReady = fontsReady, embedsFonts = true, fallback = null} = {}) {
  const allEmbedded = families.length === 0;
  return {
    bundled_fonts_ready: Boolean(fontsReady),
    svg_export_embeds_fonts: Boolean(embedsFonts),
    system_font_families: [...families],
    system_fonts_ready: Boolean(systemFontsReady),
    all_fonts_embedded: allEmbedded,
    embedding_status: allEmbedded ? "all_embedded" : "bundled_embedded_system_fonts_unembedded",
    summary: allEmbedded
      ? "All figure text uses bundled fonts and is embedded in the exported SVG."
      : `Bundled fonts are embedded in SVG, while system font(s) (${families.join(", ")}) remain unembedded references; select Arimo or Noto Sans SC for 100% embedding.`,
    fallback,
  };
}

return Object.freeze({output, fontPortability});
});
