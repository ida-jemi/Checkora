/**
 * customisation.js
 * Board theme + piece-set selection for Checkora.
 *
 * Responsibilities:
 *  1. Load saved preferences (backend for auth users, localStorage for anon)
 *  2. Apply theme by injecting !important CSS that beats existing board colours
 *  3. Apply piece set by swapping piece <img> src attributes
 *  4. Save changes back to backend or localStorage
 */

(() => {
  "use strict";

  // ── Theme definitions ─────────────────────────────────────────────────────
  // Each theme specifies the two square colours directly.
  // These are applied via an injected <style> tag with !important so they
  // override any hardcoded colours already in the existing board CSS.

  const THEMES = {
    classic:  { light: "#f0d9b5", dark: "#b58863" },
    green:    { light: "#ffffdd", dark: "#86a666" },
    blue:     { light: "#dee3e6", dark: "#8ca2ad" },
    midnight: { light: "#c8c8c8", dark: "#1a1a2e" },
  };

  // ── Piece set CDN ─────────────────────────────────────────────────────────
  // chess.com CDN: https://images.chesscomfiles.com/chess-themes/pieces/{folder}/150/{piece}.png
  // piece codes: wK wQ wR wB wN wP  bK bQ bR bB bN bP

  const PIECE_CDN = "https://images.chesscomfiles.com/chess-themes/pieces";

  const PIECE_SET_CDN_MAP = {
    classic: "classic",   // traditional Staunton
    neo:     "neo",       // modern outlined
    minimal: "bases",     // flat/minimal
  };

  const PIECE_IMG_SELECTOR = ".piece img, img.piece, [data-piece]";

  // Set by Django template: window.CHECKORA_USER_AUTHENTICATED = true/false
  const IS_AUTHENTICATED = window.CHECKORA_USER_AUTHENTICATED === true;

  // ── Square selector auto-detection ───────────────────────────────────────
  // We probe common class name patterns used by chess UIs.
  // The first pair whose light elements are actually found in the DOM wins.
  // If nothing matches we fall back to a broad nth-child pattern.

  const SQUARE_SELECTOR_CANDIDATES = [
    // pattern: { light: "<selector for light squares>", dark: "<selector for dark squares>" }
    { light: ".square.light",   dark: ".square.dark"   },
    { light: ".light-square",   dark: ".dark-square"   },
    { light: ".square-light",   dark: ".square-dark"   },
    { light: ".white-square",   dark: ".black-square"  },
    { light: ".sq-light",       dark: ".sq-dark"       },
    { light: "[data-square-color='light']", dark: "[data-square-color='dark']" },
  ];

  function detectSquareSelectors() {
    for (const candidate of SQUARE_SELECTOR_CANDIDATES) {
      if (document.querySelector(candidate.light)) {
        return candidate;
      }
    }
    // Fallback: colour squares by their position using nth-child on whatever
    // element wraps the board rows. Return null to signal JS-loop fallback.
    return null;
  }

  // ── Apply board theme ─────────────────────────────────────────────────────

  function applyBoardTheme(theme) {
    const colours = THEMES[theme] || THEMES.classic;

    // Remove any previously injected theme style
    const existing = document.getElementById("checkora-theme-override");
    if (existing) existing.remove();

    const selectors = detectSquareSelectors();
    let css;

    if (selectors) {
      // Use the detected class-based selectors with !important
      css = `
        ${selectors.light} { background-color: ${colours.light} !important; }
        ${selectors.dark}  { background-color: ${colours.dark}  !important; }
      `;
    } else {
      // Fallback: directly set style on every square element by iterating DOM
      applyThemeByIteration(colours);
      return;
    }

    const style = document.createElement("style");
    style.id = "checkora-theme-override";
    style.textContent = css;
    document.head.appendChild(style);
  }

  // Fallback when no recognised selectors match: walk all likely square divs
  // and colour them based on their chess-square parity (file+rank % 2).
  function applyThemeByIteration(colours) {
    // Try common board/square containers
    const boardEl = document.querySelector(
      "#board, .board, .chessboard, [id*='board'], [class*='board']"
    );
    if (!boardEl) return;

    const squares = boardEl.querySelectorAll("div, td");
    squares.forEach((sq, i) => {
      // Infer parity: if element has inline background already, check its
      // current computed colour to decide light vs dark.
      const bg = getComputedStyle(sq).backgroundColor;
      // Store original colour on first run so we can classify
      if (!sq.dataset.originalBg) {
        sq.dataset.originalBg = bg;
      }
      // We can't reliably classify without knowing original parity,
      // so we use index parity on the assumption squares are in order.
      // Works for most chess board layouts (8 cols).
      const col = i % 8;
      const row = Math.floor(i / 8) % 8;
      const isLight = (col + row) % 2 === 0;
      sq.style.setProperty("background-color", isLight ? colours.light : colours.dark, "important");
    });
  }

  // ── Apply piece set ───────────────────────────────────────────────────────

  function applyPieceSet(pieceSet) {
    const folder = PIECE_SET_CDN_MAP[pieceSet] || pieceSet;
    document.querySelectorAll(PIECE_IMG_SELECTOR).forEach(img => {
      const code = img.dataset.piece || extractPieceCode(img.src);
      if (code) {
        img.src = `${PIECE_CDN}/${folder}/150/${code}.png`;
      }
    });
  }

  function extractPieceCode(src) {
    const m = src.match(/([bw][KQRBNP])\.(?:png|svg)$/i);
    return m ? m[1] : null;
  }

  // ── Storage ───────────────────────────────────────────────────────────────

  function getCookie(name) {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function loadLocal() {
    return {
      board_theme: localStorage.getItem("board_theme") || "classic",
      piece_set:   localStorage.getItem("piece_set")   || "classic",
    };
  }

  function saveLocal(prefs) {
    localStorage.setItem("board_theme", prefs.board_theme);
    localStorage.setItem("piece_set",   prefs.piece_set);
  }

  async function loadBackend() {
    const res = await fetch("/api/preferences/", { credentials: "same-origin" });
    if (!res.ok) throw new Error("preferences fetch failed");
    return res.json();
  }

  async function saveBackend(prefs) {
    await fetch("/api/preferences/", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": getCookie("csrftoken"),
      },
      body: JSON.stringify(prefs),
    });
  }

  async function loadPrefs() {
    if (IS_AUTHENTICATED) {
      try { return await loadBackend(); } catch {}
    }
    return loadLocal();
  }

  async function savePrefs(prefs) {
    if (IS_AUTHENTICATED) await saveBackend(prefs);
    saveLocal(prefs);
  }

  // ── Panel ─────────────────────────────────────────────────────────────────

  function buildPanel(prefs) {
    let panel = document.getElementById("customisation-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "customisation-panel";
      document.body.appendChild(panel);
    }

    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

    panel.innerHTML = `
      <h3>🎨 Board Style</h3>
      <label for="board-theme-select">Board Theme</label>
      <select id="board-theme-select">
        ${Object.keys(THEMES).map(t =>
          `<option value="${t}" ${t === prefs.board_theme ? "selected" : ""}>${cap(t)}</option>`
        ).join("")}
      </select>
      <label for="piece-set-select">Piece Set</label>
      <select id="piece-set-select">
        ${Object.keys(PIECE_SET_CDN_MAP).map(p =>
          `<option value="${p}" ${p === prefs.piece_set ? "selected" : ""}>${cap(p)}</option>`
        ).join("")}
      </select>
    `;

    document.getElementById("board-theme-select").addEventListener("change", async e => {
      applyBoardTheme(e.target.value);
      await savePrefs({ board_theme: e.target.value, piece_set: document.getElementById("piece-set-select").value });
    });

    document.getElementById("piece-set-select").addEventListener("change", async e => {
      applyPieceSet(e.target.value);
      await savePrefs({ board_theme: document.getElementById("board-theme-select").value, piece_set: e.target.value });
    });
  }

  // ── Init ──────────────────────────────────────────────────────────────────

  async function init() {
    const prefs = await loadPrefs();
    applyBoardTheme(prefs.board_theme);
    applyPieceSet(prefs.piece_set);
    buildPanel(prefs);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();