(() => {
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  for (const fig of document.querySelectorAll("figure.diagram")) {
    const stage = fig.querySelector(".pele-stage,.diagram-frame"),
      svg = stage && stage.querySelector("svg");
    if (!stage || !svg) continue;
    const vb = (svg.getAttribute("viewBox") || "")
      .trim()
      .split(/[\\s,]+/)
      .map(Number);
    const natW = vb[2] || Number(svg.getAttribute("width")) || 800,
      natH = vb[3] || Number(svg.getAttribute("height")) || 600;
    const origX = vb[0] || 0,
      origY = vb[1] || 0;
    let scale = 1,
      vx = origX,
      vy = origY,
      drag = null;
    const apply = () => {
      if (scale <= 1.001) {
        scale = 1;
        vx = origX;
        vy = origY;
        svg.setAttribute("viewBox", origX + " " + origY + " " + natW + " " + natH);
        stage.style.cursor = "";
        return;
      }
      const w = natW / scale,
        h = natH / scale;
      vx = clamp(vx, origX, origX + natW - w);
      vy = clamp(vy, origY, origY + natH - h);
      svg.setAttribute("viewBox", vx + " " + vy + " " + w + " " + h);
      stage.style.cursor = drag ? "grabbing" : "grab";
    };
    const zoomTo = (next, cx, cy) => {
      const target = clamp(next, 1, 6),
        rect = svg.getBoundingClientRect();
      const rx =
        rect.width > 0 && cx !== undefined ? clamp((cx - rect.left) / rect.width, 0, 1) : 0.5;
      const ry =
        rect.height > 0 && cy !== undefined ? clamp((cy - rect.top) / rect.height, 0, 1) : 0.5;
      vx += (natW / scale - natW / target) * rx;
      vy += (natH / scale - natH / target) * ry;
      scale = target;
      apply();
    };
    const toggleFs = () => {
      const next = fig.getAttribute("data-fullscreen") !== "true";
      if (next) fig.setAttribute("data-fullscreen", "true");
      else fig.removeAttribute("data-fullscreen");
      const btn = fig.querySelector('[data-pele-action="fullscreen"],.diagram-fullscreen');
      if (btn) {
        const label = next ? "Exit fullscreen" : "Enter fullscreen";
        btn.setAttribute("aria-pressed", next ? "true" : "false");
        btn.setAttribute("aria-label", label);
        btn.setAttribute("title", label);
        if (btn.hasAttribute("data-pele-action"))
          btn.textContent = next ? "Exit fullscreen" : "Fullscreen";
      }
    };
    fig.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pele-action],.diagram-fullscreen");
      if (!btn) return;
      const act =
        btn.getAttribute("data-pele-action") ||
        (btn.classList.contains("diagram-fullscreen") ? "fullscreen" : "");
      if (act === "zoom-in") zoomTo(scale * 1.25);
      else if (act === "zoom-out") zoomTo(scale / 1.25);
      else if (act === "reset") zoomTo(1);
      else if (act === "fullscreen") toggleFs();
      else if (act === "copy-source") {
        const src = fig.getAttribute("data-mermaid-source") || "";
        if (navigator.clipboard)
          navigator.clipboard.writeText(src).then(() => {
            const p = btn.textContent;
            btn.textContent = "Copied";
            setTimeout(() => {
              btn.textContent = p;
            }, 900);
          });
      } else if (act === "download-svg") {
        const clone = svg.cloneNode(true);
        clone.setAttribute("viewBox", origX + " " + origY + " " + natW + " " + natH);
        const url = URL.createObjectURL(
          new Blob([clone.outerHTML], { type: "image/svg+xml;charset=utf-8" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download =
          (document.title || "diagram").replace(/[^a-z0-9_-]+/gi, "-").toLowerCase() + ".svg";
        a.click();
        URL.revokeObjectURL(url);
      }
    });
    stage.addEventListener(
      "wheel",
      (e) => {
        if (!(e.ctrlKey || e.metaKey || fig.getAttribute("data-fullscreen") === "true")) return;
        e.preventDefault();
        zoomTo(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
      },
      { passive: false },
    );
    stage.addEventListener("dblclick", (e) => {
      e.preventDefault();
      zoomTo(scale > 1.01 ? 1 : 2, e.clientX, e.clientY);
    });
    stage.addEventListener("pointerdown", (e) => {
      if (scale <= 1.001 || e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      stage.setPointerCapture?.(e.pointerId);
      stage.style.cursor = "grabbing";
    });
    stage.addEventListener("pointermove", (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const r = svg.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        vx -= ((e.clientX - drag.x) / r.width) * (natW / scale);
        vy -= ((e.clientY - drag.y) / r.height) * (natH / scale);
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        apply();
      }
    });
    const endDrag = (e) => {
      if (drag && drag.id === e.pointerId) {
        drag = null;
        apply();
      }
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);
    stage.addEventListener("keydown", (e) => {
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomTo(scale * 1.25);
      } else if (e.key === "-") {
        e.preventDefault();
        zoomTo(scale / 1.25);
      } else if (e.key === "0") {
        e.preventDefault();
        zoomTo(1);
      } else if (e.key === "f" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        toggleFs();
      } else if (e.key === "Escape" && fig.getAttribute("data-fullscreen") === "true") {
        e.preventDefault();
        toggleFs();
      }
    });
  }
  document.addEventListener("click", (e) => {
    const copy = e.target.closest("[data-code-copy]");
    if (copy) {
      const code = copy.parentElement && copy.parentElement.querySelector("code");
      if (code && navigator.clipboard)
        navigator.clipboard.writeText(code.textContent || "").then(() => {
          const p = copy.textContent;
          copy.textContent = "Copied";
          setTimeout(() => {
            copy.textContent = p;
          }, 900);
        });
      return;
    }
    const th = e.target.closest("table.data-table th[data-col]");
    if (th) {
      const table = th.closest("table.data-table"),
        tbody = table && table.querySelector("tbody");
      if (!tbody) return;
      const col = Number(th.getAttribute("data-col") || 0),
        asc = th.getAttribute("data-sort") !== "asc";
      for (const other of table.querySelectorAll("th[data-col]"))
        other.removeAttribute("data-sort");
      th.setAttribute("data-sort", asc ? "asc" : "desc");
      const rows = [...tbody.querySelectorAll("tr")];
      rows.sort((a, b) => {
        const av = (a.children[col]?.textContent || "").trim(),
          bv = (b.children[col]?.textContent || "").trim();
        const an = Number(av.replace(/[^0-9.+-]/g, "")),
          bn = Number(bv.replace(/[^0-9.+-]/g, ""));
        const cmp =
          av !== "" && bv !== "" && !Number.isNaN(an) && !Number.isNaN(bn)
            ? an - bn
            : av.localeCompare(bv);
        return asc ? cmp : -cmp;
      });
      tbody.replaceChildren(...rows);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = document.querySelector('figure.diagram[data-fullscreen="true"]');
    if (open) {
      open.removeAttribute("data-fullscreen");
      const btn = open.querySelector('[data-pele-action="fullscreen"],.diagram-fullscreen');
      if (btn && btn.hasAttribute("data-pele-action")) btn.textContent = "Fullscreen";
    }
  });
})();
