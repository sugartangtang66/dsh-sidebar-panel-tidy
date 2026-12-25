/**
 * Client half: replaces the sidebar's two stacked "where did my entries go"
 * lists with one collapsible one.
 *
 * How the sidebar works (package `@deepseek-ai/dsh-client-ui-sidebar`):
 *
 * - It renders one row per `sidebar.panellist` registration, then hides the
 *   rows whose id sits in its `unpinned` list.
 * - That pin list is created by `createPanelPins()` with
 *   `createSnapshotStore({ unpinned: NO_PANELS })` — it lives in memory only,
 *   so every reload starts with every panel pinned (= every row visible).
 * - `setPinned` is handed out only as the prop `onPinnedChange` of
 *   `sidebar.panellist.actions`, which the sidebar renders *inside* the More
 *   menu. The menu mounts its children only while it is open.
 *
 * Version 1.2 hides panel rows declaratively: panel rows are
 * `<button class="…_panelRow" aria-label={label}>`, so one injected stylesheet
 * keyed on the aria-label hides them before the sidebar paints, in both the
 * wide and the collapsed rail, across React re-renders. The More menu only
 * edits that saved set.
 *
 * Version 1.3 fixes the leftover duplication. The official plugin
 * `@deepseek-ai/dsh-client-ui-entry-customization` renders, above our section,
 * every entry whose `pinned` is false (`entries.filter(entry => !entry.pinned)`)
 * — so the More menu used to show the same entries twice: once as the native
 * "folded entries" rows and once in our checklist, with the two disagreeing
 * whenever the user unpinned a row from the navigation itself. 1.3 makes our
 * checklist the single source of truth:
 *
 * - On mount, every entry the sidebar reports as `pinned === false` is folded
 *   into our saved hidden set and re-pinned, so the native list never renders
 *   and the menu keeps exactly two blocks (browse/create, then this section).
 *   `setPinned` ignores no-op writes, so this cannot loop.
 * - The section collapses to one row (`入口收纳 2/7`) by default; the expanded
 *   state persists in localStorage.
 * - Expanded, rows are split into "shown" and "tucked away" groups.
 *
 * Version 1.5 adds the Settings rail tidy. The settings navigation is not a
 * slot: `@deepseek-ai/dsh-client-ui-settings-general` renders it from the
 * `settings.section` ledger (rows sorted by registration `order`), so this half
 * reads that ledger and paints the existing cells with a flex `order` — DOM
 * order stays React's, which only means keyboard traversal keeps the shipped
 * sequence. Two injected captions split the rail into an official block and a
 * plugin block. Reordering happens on the rail itself: drag a row (dots show on
 * hover) to move it inside its block, or focus it and press Alt+Up/Alt+Down.
 * There is no settings page of our own; the saved order is the whole state.
 *
 * Version 1.6 also tidies footer actions, which are not `sidebar.panellist`
 * registrations: `ds-harness-remote` paints its entry into
 * `sidebar.footer.action` as `<span class="dshRemoteSidebarEntry">`, so the
 * panel hider could never see it. A footer item is now a synthetic row in the
 * same checklist — hiding writes a stylesheet rule for the span, and picking
 * the row clicks the button inside it (a hidden button still dispatches).
 *
 * Version 1.7 folds the composer's plugin buttons. The input bar keeps the
 * core seats (`+`, permission, model, send) in the conversation app; plugins
 * add their buttons through `conversation.input.left` / `.right`, which the
 * app declares as `<div data-slot="…" style="display:contents">` with every
 * entry as a direct child. Folding is one stylesheet rule on those children,
 * so nothing is removed and nothing is proxied: the "…" button expands by
 * dropping the rule, and every entry is native again. A plugin shipped later
 * registers into the same anchors, so it is folded the day it appears.
 *
 * Version 1.8 adapts to the 0.3.0 slot renderer, which changed two things this
 * half depends on:
 *
 * - List anchors no longer put entries directly into the anchor: each one is
 *   wrapped in `<div data-slot-item style="display:contents">`. The 1.7 rule
 *   `[data-slot] > :not(own)` therefore matched that wrapper and hid the entry
 *   holding this plugin's own toggle — the fold closed on first paint with
 *   nothing left to open it, so the composer buttons stayed gone. The rule now
 *   spares the wrapper that carries our button (`:not(:has(.dsh-tidy-own))`,
 *   with the class also stamped on the wrapper as a fallback), and it applies
 *   only while the toggle is actually on screen, so a shell that cannot host
 *   the toggle degrades to "no fold" instead of "no buttons".
 * - The bar renders `input.left`, then `input.right`, then `input.activity`.
 *   Since 1.7 the toggle preferred `conversation.input.activity` but fell back
 *   to `input.right`, and a shared "first caller wins" flag meant the earlier
 *   anchor always won — the toggle never reached the seat it was designed for.
 *   The fallback now yields whenever the activity seat is declared and free.
 */

window.__ModuleLoader__.load({
  id: '@local/sidebar-panel-tidy',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'sidebar-panel-tidy';
    const SLOT = 'sidebar.panellist';
    const STORE_KEY = 'dsh.sidebar-panel-tidy.hidden';
    /** Expanded state of this section; absent means collapsed. */
    const OPEN_KEY = 'dsh.sidebar-panel-tidy.open';
    /** Legacy flag from 1.1, which hid "the first panel row" by DOM order. */
    const LEGACY_TUCK_KEY = 'dsh.sidebar-panel-tidy.plugins-tucked';
    const PLUGINS_ID = 'plugins';

    // Session rows belong to the official workspace slot, not the panel list.
    // Match its semantic state and its CSS-module suffixes, never a hash or an
    // exact class token. Pins only draw their marker on non-archived rows;
    // search results and project folders do not use the session-row module.
    // A mix against the live sidebar keeps the tint in the host's own palette
    // (including custom skins), rather than painting over their tokens.
    const SESSION_ROW = '[data-row-key^="session:"][role="treeitem"][class*="_sessionRow"]';
    const PINNED_ROW = ':has([class*="_pinIndicator"])';
    const SELECTED_ROW = ':is([aria-selected="true"], [class*="_selected"])';
    const COLORED_ROW = `${SESSION_ROW}:is(${PINNED_ROW}, ${SELECTED_ROW})`;
    // Every session row sits inside the HoverCard anchor span; the list's 2px
    // gap is the margin on that wrapper. Both carry the fill: the row keeps its
    // own painted surface, while the wrapper closes the gap and side insets.
    // :has() cannot nest, so detect the pin on the row's descendant here and
    // only use the simple semantic selector for selection.
    const WRAP_PINNED = `:has(> ${SESSION_ROW} [class*="_pinIndicator"])`;
    const WRAP_SELECTED = `:has(> ${SESSION_ROW}${SELECTED_ROW})`;
    const WRAP_COLORED = `:is(${WRAP_PINNED}, ${WRAP_SELECTED})`;
    const ROW_SURFACE_CSS = `
/* Two soft tints mixed from the host palette: warm grey for pins, a light
   brand blue for the current session. Hairlines and text stay subordinate. */
${WRAP_PINNED} {
  --dsh-tidy-row-fill: var(--dsh-tidy-pinned-bg, color-mix(in srgb, var(--dsw-specific-sidebar-fill, transparent) 96%, var(--dsw-alias-label-primary)));
}
${WRAP_PINNED}:is(:hover, :has(> [class*="_menuOpen"])) {
  --dsh-tidy-row-fill: var(--dsh-tidy-pinned-hover-bg, color-mix(in srgb, var(--dsw-specific-sidebar-fill, transparent) 93%, var(--dsw-alias-label-primary)));
}
${WRAP_SELECTED} {
  --dsh-tidy-row-fill: var(--dsh-tidy-selected-bg, color-mix(in srgb, var(--dsw-specific-sidebar-fill, transparent) 91%, var(--dsw-alias-state-business-primary)));
}
${WRAP_SELECTED}:is(:hover, :has(> [class*="_menuOpen"])) {
  --dsh-tidy-row-fill: var(--dsh-tidy-selected-hover-bg, color-mix(in srgb, var(--dsw-specific-sidebar-fill, transparent) 86%, var(--dsw-alias-state-business-primary)));
}
/* Paint the whole anchor, not just the rounded inner row: the host's row loses
   four transparent pixels to an inset paint border and corners, which showed
   as scallops beside a contiguous block. */
${WRAP_COLORED} {
  background-color: var(--dsh-tidy-row-fill);
  border-radius: var(--dsw-radius-md);
}
${COLORED_ROW} {
  background-color: var(--dsh-tidy-row-fill) !important;
  /* The host clips row paint inside a 4px transparent inset border. Let the
     tint cover that border too, otherwise each block has scooped side edges. */
  background-clip: border-box !important;
}
/* The wrapper already covers the gap around its row. Join adjacent wrappers
   into one block: only the outside corners stay round; no margin, height or
   hit-target changes. */
${WRAP_COLORED} + ${WRAP_COLORED} {
  border-start-start-radius: 0 !important;
  border-start-end-radius: 0 !important;
}
${WRAP_COLORED}:has(+ ${WRAP_COLORED}) {
  border-end-start-radius: 0 !important;
  border-end-end-radius: 0 !important;
}
${WRAP_COLORED}:has(+ ${WRAP_COLORED}) > ${SESSION_ROW} {
  border-end-start-radius: 0 !important;
  border-end-end-radius: 0 !important;
}
${WRAP_COLORED} + ${WRAP_COLORED} > ${SESSION_ROW} {
  border-start-start-radius: 0 !important;
  border-start-end-radius: 0 !important;
}
/* The ring is for a standalone selection; a row that joins a neighbour stays
   open so the tint reads as one continuous block. */
${SESSION_ROW}${SELECTED_ROW} {
  box-shadow: inset 0 0 0 1px var(--dsh-tidy-selected-edge, color-mix(in srgb, var(--dsw-specific-sidebar-fill, transparent) 82%, var(--dsw-alias-state-business-primary)));
}
:is(${WRAP_COLORED} + ${WRAP_SELECTED}, ${WRAP_SELECTED}:has(+ ${WRAP_COLORED})) > ${SESSION_ROW} {
  box-shadow: none;
}
${SESSION_ROW}${SELECTED_ROW} [class*="_title"]:not([class*="_searchResult"]) {
  color: var(--dsh-tidy-selected-title, color-mix(in srgb, var(--dsw-alias-label-primary) 90%, var(--dsw-alias-state-business-primary)));
  font-weight: 600;
}
`;

    /**
     * 1.6 tucks footer actions too. `sidebar.footer.action` is a separate slot
     * from `sidebar.panellist`, so the panel hider never sees these entries.
     * ds-harness-remote paints its entry as
     * `<span class="dshRemoteSidebarEntry"><button class="dshRemoteModeButton">`,
     * which is a stable, hand-written class (not a CSS-module hash), so this
     * half can hide the span and, when the row is picked, click the button
     * inside it — a click on a `display:none` button still fires.
     * `.isAccountRow` is the Compact variant portalled into the account row;
     * it is left alone, because hiding it would remove the only entry.
     */
    const FOOTER_ITEMS = [
      {
        id: 'footer:ds-harness-remote',
        wrap: '.dshRemoteSidebarEntry:not(.isAccountRow)',
        button: '.dshRemoteSidebarEntry .dshRemoteModeButton',
        labelKey: 'remoteEntry',
      },
    ];
    /** Seed flag: footer items start tucked away, once. */
    const FOOTER_SEED_KEY = 'dsh.sidebar-panel-tidy.footer-seeded';

    /** Settings rail layout state (1.5). */
    const SETNAV_SLOT = 'settings.section';
    /** Saved rail order; ids, official block first. */
    const SETNAV_ORDER_KEY = 'dsh.sidebar-panel-tidy.settings-order';
    /**
     * Settings ids shipped by the app itself. The ledger's registrant cannot
     * separate them from plugins — every client bundle registers as the web
     * client — so the official block is this known-id list and everything else
     * lands under "Plugins".
     */
    const OFFICIAL_IDS = ['account', 'general', 'models', 'plugins', 'agent-presets'];

    let slotsApi = null;
    try {
      slotsApi = require('@deepseek-ai/dsh-client-ui-slots');
    } catch {
      slotsApi = null;
    }

    const DICT = {
      en: {
        heading: 'Panel entries',
        shownGroup: 'Shown',
        hiddenGroup: 'Tucked away',
        expand: 'Show the panel entries',
        collapse: 'Hide the panel entries',
        hide: 'Tuck this entry out of the sidebar',
        show: 'Show this entry in the sidebar',
        pluginPanel: 'Plugins',
        remoteEntry: 'Remote host',
        officialGroup: 'Official',
        pluginGroup: 'Plugins',
        dragHint: 'Drag to reorder inside its group (Alt+Up / Alt+Down also works)',
        composerExpand: 'Show the buttons plugins put in the input bar',
        composerCollapse: 'Fold the plugin buttons back into the input bar',
      },
      zh: {
        heading: '入口收纳',
        shownGroup: '显示中',
        hiddenGroup: '已收起',
        expand: '展开入口收纳',
        collapse: '收起入口收纳',
        hide: '把这个入口从侧栏收起',
        show: '把这个入口放回侧栏',
        pluginPanel: '插件',
        remoteEntry: '远程主机',
        officialGroup: '官方',
        pluginGroup: '插件',
        dragHint: '拖动可在本组内排序（聚焦后 Alt+↑ / Alt+↓ 也行）',
        composerExpand: '展开输入框里的插件按钮',
        composerCollapse: '收起输入框里的插件按钮',
      },
    };

    const CSS = `
.dsh-tidy-root {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 176px;
  padding: 4px 0 2px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  margin-top: 4px;
}
.dsh-tidy-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  font: inherit;
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
  text-align: left;
  cursor: pointer;
}
.dsh-tidy-head:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh-tidy-head:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-tidy-head-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-tidy-count { flex: 0 0 auto; font-variant-numeric: tabular-nums; opacity: 0.85; }
.dsh-tidy-chev { flex: 0 0 auto; transition: transform 120ms ease; }
.dsh-tidy-head[aria-expanded='true'] .dsh-tidy-chev { transform: rotate(90deg); }
.dsh-tidy-group {
  padding: 6px 10px 2px;
  font-size: 11px;
  line-height: 14px;
  color: var(--dsw-alias-label-secondary);
  opacity: 0.85;
}
.dsh-tidy-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
}
.dsh-tidy-row:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh-tidy-check {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  margin: 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 4px;
  background: transparent;
  color: transparent;
  cursor: pointer;
}
.dsh-tidy-check[data-on='true'] {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
}
.dsh-tidy-check:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-tidy-label {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  text-align: left;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-tidy-row[data-on='false'] .dsh-tidy-label { color: var(--dsw-alias-label-secondary); }
.dsh-tidy-label:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; border-radius: 4px; }
`;

    function readHidden() {
      try {
        const raw = window.localStorage.getItem(STORE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((id) => typeof id === 'string');
      } catch {
        return [];
      }
    }

    function writeHidden(ids) {
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(ids));
      } catch {
        /* storage unavailable: the choice still holds for this session */
      }
    }

    /** Records whether one entry is visible; `shown` false tucks it away. */
    function setShown(id, shown) {
      const next = readHidden().filter((entry) => entry !== id);
      if (!shown) next.push(id);
      writeHidden(next);
      return next;
    }

    function readFlag(key) {
      try {
        return window.localStorage.getItem(key) === '1';
      } catch {
        return false;
      }
    }

    function writeFlag(key, on) {
      try {
        window.localStorage.setItem(key, on ? '1' : '0');
      } catch {
        /* nothing to persist */
      }
    }

    function clearFlag(key) {
      writeFlag(key, false);
    }

    /** Slot labels are strings, functions, or locale keys; resolve all shapes. */
    function resolveLabel(label, fallback) {
      try {
        if (slotsApi !== null && typeof slotsApi.resolveSlotLabel === 'function') {
          const resolved = slotsApi.resolveSlotLabel(label);
          if (typeof resolved === 'string' && resolved !== '') return resolved;
        }
      } catch {
        /* fall through to the local resolution */
      }
      try {
        if (typeof label === 'function') {
          const resolved = label();
          if (typeof resolved === 'string' && resolved !== '') return resolved;
        }
      } catch {
        /* fall through */
      }
      if (typeof label === 'string' && label !== '') return label;
      return fallback;
    }

    function cssEscape(value) {
      return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\a ');
    }

    /**
     * Hides panel rows with a stylesheet, keyed on the row's aria-label. No pin
     * API is involved, so the saved set applies at startup instead of waiting
     * for the More menu to mount.
     */
    const createHider = (ctx) => {
      let styleEl = null;
      let labels = new Map();
      let written = null;
      let pendingFrame = 0;

      const ensureStyle = () => {
        if (typeof document === 'undefined') return null;
        if (document.head === null) return null;
        if (styleEl === null || styleEl.isConnected !== true) {
          styleEl = document.createElement('style');
          styleEl.dataset.plugin = 'sidebar-panel-tidy';
          styleEl.dataset.tidyRules = 'hidden-panels';
          document.head.appendChild(styleEl);
          written = null;
        }
        return styleEl;
      };

      const paint = () => {
        pendingFrame = 0;
        const el = ensureStyle();
        if (el === null) {
          if (typeof document !== 'undefined' && document.head === null) {
            document.addEventListener('DOMContentLoaded', refresh, { once: true });
          }
          return;
        }
        const rules = [];
        for (const id of readHidden()) {
          const label = labels.get(id);
          if (label === undefined) continue;
          const row = 'button[class*="_panelRow"]:not([class*="_moreAnchor"])[aria-label="' + cssEscape(label) + '"]';
          rules.push('nav[class*="_panelList"] ' + row + ',' + row + '{display:none !important;}');
        }
        const tucked = readHidden();
        for (const item of FOOTER_ITEMS) {
          if (tucked.indexOf(item.id) === -1) continue;
          rules.push(item.wrap + '{display:none !important;}');
        }
        const next = rules.join('\n');
        if (next === written) return;
        written = next;
        el.textContent = next;
      };

      /** Coalesce slot/locale notifications into one label refresh per tick. */
      const schedulePaint = () => {
        if (pendingFrame !== 0) return;
        if (typeof window === 'undefined') {
          refresh();
          return;
        }
        pendingFrame = window.setTimeout(() => {
          pendingFrame = 0;
          refresh();
        }, 0);
      };

      function refresh() {
        if (typeof document === 'undefined') return;
        let entries = [];
        try {
          const found = ctx.slots.entriesOfSlot(SLOT);
          if (Array.isArray(found)) entries = found;
        } catch {
          entries = [];
        }
        labels = new Map(
          entries.map((entry) => {
            const options = entry.options;
            return [options.id, resolveLabel(options.label, options.id)];
          }),
        );
        migrateLegacy(entries);
        seedFooterOnce();
        paint();
      }

      /**
       * Footer actions mount independently of the panellist slot, so the first
       * refresh that sees one can tuck it. Runs once; the checkbox owns the
       * choice afterwards.
       */
      function seedFooterOnce() {
        if (readFlag(FOOTER_SEED_KEY)) return;
        let present = false;
        try {
          present = FOOTER_ITEMS.some((item) => document.querySelector(item.wrap) !== null);
        } catch {
          present = false;
        }
        if (present === false) return;
        for (const item of FOOTER_ITEMS) setShown(item.id, false);
        writeFlag(FOOTER_SEED_KEY, true);
      }

      /** 1.1 hid "the first panel row" by DOM order; move that to a real id. */
      function migrateLegacy(entries) {
        if (!readFlag(LEGACY_TUCK_KEY)) return;
        clearFlag(LEGACY_TUCK_KEY);
        const target = entries.length > 0 ? entries[0].options.id : PLUGINS_ID;
        if (readHidden().indexOf(target) === -1) setShown(target, false);
      }

      return {
        refresh,
        schedulePaint,
        dispose() {
          if (pendingFrame !== 0 && typeof window !== 'undefined') window.clearTimeout(pendingFrame);
          pendingFrame = 0;
          if (styleEl !== null && styleEl.parentNode !== null) styleEl.parentNode.removeChild(styleEl);
          styleEl = null;
          written = null;
        },
      };
    };

    /* ------------------------------------------------------------------ *
     * Settings rail tidy (1.4)
     * ------------------------------------------------------------------ */

    /**
     * Stylesheet for the settings rail captions and this plugin's settings
     * page. The More menu's own sheet is rendered inside that menu and is not
     * mounted while the settings panel is open, so this one lives in <head>.
     */
    const NAV_CSS = `
.dsh-setnav-caption {
  flex: none;
  padding: 10px 12px 2px;
  font-size: 11px;
  line-height: 14px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--dsw-alias-label-secondary);
}
.dsh-setnav-caption[data-group='official'] { padding-top: 0; }
@media (max-width: 767px) {
  .dsh-setnav-caption { align-self: center; padding: 0 4px; }
}
.dsh-setnav-grip {
  position: absolute;
  top: 50%;
  right: 6px;
  width: 10px;
  height: 16px;
  margin-top: -8px;
  border-radius: 4px;
  opacity: 0;
  color: var(--dsw-alias-label-secondary);
  pointer-events: none;
  background-image: radial-gradient(currentColor 1px, transparent 1.2px);
  background-size: 5px 5px;
  transition: opacity 120ms ease;
}
button:hover > .dsh-setnav-grip,
button:focus-visible > .dsh-setnav-grip { opacity: 0.55; }
.dsh-setnav-dragging {
  background: var(--dsw-alias-bg-layer-2) !important;
  box-shadow: var(--dsw-elevation-prominent);
  cursor: grabbing;
}
.dsh-setnav-drop { box-shadow: inset 0 2px 0 0 var(--dsw-alias-brand-primary); }
`;

    function readNavOrder() {
      try {
        const raw = window.localStorage.getItem(SETNAV_ORDER_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((id) => typeof id === 'string' && id !== '');
      } catch {
        return [];
      }
    }

    function writeNavOrder(ids) {
      try {
        window.localStorage.setItem(SETNAV_ORDER_KEY, JSON.stringify(ids));
      } catch {
        /* storage unavailable: the order holds for this session */
      }
    }

    function isOfficial(id) {
      return OFFICIAL_IDS.indexOf(id) !== -1;
    }

    /** Live settings.section rows in the shell's own nav order. */
    function readSections(ctx) {
      let entries = [];
      try {
        const found = ctx.slots.entriesOfSlot(SETNAV_SLOT);
        if (Array.isArray(found)) entries = found;
      } catch {
        entries = [];
      }
      const rows = [];
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const options = entry && entry.options ? entry.options : {};
        const id = typeof options.id === 'string' ? options.id : '';
        if (id === '') continue;
        rows.push({
          id,
          label: resolveLabel(options.label, id),
          order: typeof options.order === 'number' ? options.order : 0,
          rank: i,
        });
      }
      rows.sort((a, b) => (a.order - b.order) || (a.rank - b.rank));
      return rows;
    }

    /**
     * Saved order applied to the live ledger, split into the two blocks. An id
     * with no saved position keeps its shipped place after the saved ones.
     */
    function planOrder(rows) {
      const saved = readNavOrder();
      const savedAt = new Map();
      for (let i = 0; i < saved.length; i += 1) {
        if (!savedAt.has(saved[i])) savedAt.set(saved[i], i);
      }
      const weight = (row) => (savedAt.has(row.id) ? savedAt.get(row.id) : 1000000 + row.rank);
      const ordered = rows.slice().sort((a, b) => (weight(a) - weight(b)) || (a.rank - b.rank));
      return {
        official: ordered.filter((row) => isOfficial(row.id)),
        plugins: ordered.filter((row) => !isOfficial(row.id)),
      };
    }

    /**
     * Paints the settings rail: two captions plus a flex `order` per cell. The
     * nav lives inside the settings shell's portal (query by the dialog marker),
     * so the DOM is found rather than handed over by a slot.
     */
    /* --------------------------------------------------------------- 1.7 --
     * Composer tidy. Plugins that add buttons to the input bar register into
     * `conversation.input.left` or `conversation.input.right`; the core seats
     * (`+`, permission, model, send) belong to the conversation app and sit
     * outside those anchors.
     *
     * The anchors are declared slots, so the renderer paints them as
     * `<div data-slot="…" style="display:contents">` with one DOM node per
     * entry. Folding is therefore a single descendant rule on the anchors'
     * direct children. Expanding removes the rule: every entry is again the
     * plugin's own element, at its own place, clickable — no proxy click, no
     * repaired popover anchor, nothing that a plugin update can invalidate.
     *
     * The fold only ever turns on when the anchors are found *and* at least
     * one foreign child is counted, so a future app release that renames or
     * restructures the anchors fails open (nothing is hidden) instead of
     * swallowing every button with no way back.
     */

    /** Slots that collect the composer buttons plugins add. */
    const COMPOSER_SLOTS = ['conversation.input.left', 'conversation.input.right'];
    /**
     * Where the toggle itself sits. The input bar's trailing group is pinned to
     * the right edge, but the model trigger sits inside it and narrows (down to
     * an icon) when the row runs out of room — anything registered in
     * `conversation.input.right` is to the left of that trigger, so folding the
     * row in and out drags it sideways. `conversation.input.activity` is the
     * single seat between the model trigger and Send, so a button there keeps
     * its distance to Send in both states. Fall back to the right seat when the
     * activity seat is not declared or already taken.
     */
    const COMPOSER_SEAT = 'conversation.input.activity';
    const COMPOSER_SEAT_FALLBACK = 'conversation.input.right';
    /** Expanded state; absent means folded away. */
    const COMPOSER_OPEN_KEY = 'dsh.sidebar-panel-tidy.composer-open';
    /** Marks our own button (and the entry wrapping it) so the fold rule spares it. */
    const COMPOSER_OWN = 'dsh-tidy-own';

    /**
     * Since 0.3.0 the renderer wraps every list entry in a `[data-slot-item]`
     * element (`display: contents`), so an entry is no longer the anchor's own
     * child: the rule has to spare the wrapper that *holds* our button too, or
     * folding would hide the toggle together with the buttons it folds.
     */
    const COMPOSER_FOLD_CSS = COMPOSER_SLOTS.map(
      (slot) =>
        `[data-slot="${slot}"] > :not(.${COMPOSER_OWN}):not(:has(.${COMPOSER_OWN})) { display: none !important; }`,
    ).join('\n');

    const COMPOSER_BTN_CSS = `
.dsh-tidy-own.dsh-tidy-composer {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 28px;
  min-width: 30px;
  padding: 0 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.dsh-tidy-own.dsh-tidy-composer:hover {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-border-l2);
}
.dsh-tidy-own.dsh-tidy-composer[data-open="true"] {
  color: var(--dsw-alias-brand-primary);
  border-color: var(--dsw-alias-brand-primary);
}
.dsh-tidy-own.dsh-tidy-composer-count { font-variant-numeric: tabular-nums; }
`;

    /**
     * Keeps one fold rule in <head> and reports how many foreign entries sit in
     * the composer anchors. The count is also the fold's own safety check: the
     * rule is written only while it is positive.
     */
    const createComposerTidy = () => {
      let foldEl = null;
      let skinEl = null;
      let observer = null;
      let timer = 0;
      let retries = [];
      let folded = true;
      let count = 0;
      let signature = '';
      const listeners = new Set();

      const containers = () => {
        const found = [];
        if (typeof document === 'undefined') return found;
        for (const slot of COMPOSER_SLOTS) {
          const el = document.querySelector('[data-slot="' + slot + '"]');
          if (el !== null) found.push(el);
        }
        return found;
      };

      /** True for the entry that holds our toggle: the button itself, or its wrapper. */
      const holdsOwn = (el) => {
        if (el.classList !== undefined && el.classList.contains(COMPOSER_OWN)) return true;
        return typeof el.querySelector === 'function' && el.querySelector('.' + COMPOSER_OWN) !== null;
      };

      /**
       * Stamps our own class on the entry holding the toggle, whichever layout
       * the shell uses. The fold rule's `:has()` covers the wrapper on its own;
       * the class keeps the count honest and keeps folding correct if a shell
       * drops `:has()` support.
       */
      const markOwn = () => {
        for (const container of containers()) {
          for (const child of container.children) {
            if (child.classList === undefined) continue;
            if (holdsOwn(child)) child.classList.add(COMPOSER_OWN);
            else child.classList.remove(COMPOSER_OWN);
          }
        }
      };

      /** Foreign entries in the anchors; ours (and empty placeholders) never count. */
      const countForeign = () => {
        let total = 0;
        for (const container of containers()) {
          for (const child of container.children) {
            if (child.classList === undefined || child.classList.contains(COMPOSER_OWN)) continue;
            if (child.matches !== undefined && child.matches('[data-slot-item]:empty')) continue;
            total += 1;
          }
        }
        return total;
      };

      const emit = () => {
        for (const cb of listeners) {
          try {
            cb();
          } catch {
            /* one listener must not break the paint for the others */
          }
        }
      };

      /**
       * The fold may only hide entries while its own toggle is on screen:
       * without that guard a shell where the seat is unavailable would fold
       * the buttons away with nothing left to unfold them.
       */
      const togglePresent = () =>
        typeof document !== 'undefined' && document.querySelector('.dsh-tidy-composer') !== null;

      const writeFold = () => {
        if (foldEl === null) return;
        const next = folded && count > 0 && togglePresent() ? COMPOSER_FOLD_CSS : '';
        if (foldEl.textContent !== next) foldEl.textContent = next;
      };

      const getState = () => ({ count, open: !folded });

      const paint = () => {
        markOwn();
        count = countForeign();
        writeFold();
        const next = (folded ? 'folded:' : 'open:') + count;
        if (next !== signature) {
          signature = next;
          emit();
        }
      };

      const toggle = () => {
        folded = !folded;
        writeFlag(COMPOSER_OPEN_KEY, !folded);
        writeFold();
        paint();
      };

      const start = () => {
        if (typeof document === 'undefined' || document.head === null) return;
        folded = !readFlag(COMPOSER_OPEN_KEY);
        foldEl = document.createElement('style');
        foldEl.dataset.plugin = 'sidebar-panel-tidy';
        foldEl.dataset.tidyRules = 'composer-fold';
        document.head.appendChild(foldEl);
        skinEl = document.createElement('style');
        skinEl.dataset.plugin = 'sidebar-panel-tidy';
        skinEl.dataset.tidyRules = 'composer-skin';
        skinEl.textContent = COMPOSER_BTN_CSS;
        document.head.appendChild(skinEl);
        paint();
        const schedule = () => {
          if (timer !== 0) return;
          timer = window.setTimeout(() => {
            timer = 0;
            paint();
          }, 120);
        };
        try {
          observer = new MutationObserver(() => {
            // Cheap gate: one selector per anchor and batch, outside the tidy.
            if (containers().length > 0) schedule();
          });
          observer.observe(document.body, { childList: true, subtree: true });
        } catch {
          observer = null;
        }
        // The composer mounts with a session, after this bundle has applied.
        retries = [0, 60, 250, 800, 2000, 4000, 8000].map((delay) => window.setTimeout(paint, delay));
      };

      const dispose = () => {
        if (observer !== null) observer.disconnect();
        observer = null;
        for (const handle of retries) window.clearTimeout(handle);
        retries = [];
        if (timer !== 0) window.clearTimeout(timer);
        timer = 0;
        if (foldEl !== null) foldEl.remove();
        foldEl = null;
        if (skinEl !== null) skinEl.remove();
        skinEl = null;
        listeners.clear();
      };

      return {
        start,
        dispose,
        paint,
        toggle,
        getState,
        subscribe(cb) {
          listeners.add(cb);
          return () => {
            listeners.delete(cb);
          };
        },
      };
    };

    const makeComposerButton = (ctx, tidy) =>
      function ComposerTidyButton() {
        const [revision, setRevision] = React.useState(0);
        React.useEffect(() => {
          const off = ctx.locale.subscribe(() => setRevision((value) => value + 1));
          return () => {
            if (typeof off === 'function') off();
          };
        }, []);
        const [state, setState] = React.useState(() => tidy.getState());
        React.useEffect(() => {
          const off = tidy.subscribe(() => setState(tidy.getState()));
          setState(tidy.getState());
          return off;
        }, []);
        if (state.count === 0) return null;
        const t = ctx.locale.bind(NS);
        const label = t(state.open ? 'composerCollapse' : 'composerExpand') + ' · ' + state.count;
        return h(
          'button',
          {
            type: 'button',
            className: 'dsh-tidy-own dsh-tidy-composer',
            'data-open': state.open ? 'true' : 'false',
            title: label,
            'aria-label': label,
            onClick(event) {
              event.preventDefault();
              event.stopPropagation();
              tidy.toggle();
            },
          },
          h(
            'svg',
            { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true },
            h('circle', { cx: 3.6, cy: 8, r: 1.2, fill: 'currentColor' }),
            h('circle', { cx: 8, cy: 8, r: 1.2, fill: 'currentColor' }),
            h('circle', { cx: 12.4, cy: 8, r: 1.2, fill: 'currentColor' }),
          ),
          h('span', { className: 'dsh-tidy-composer-count' }, String(state.count)),
        );
      };

    const createNavTidy = (ctx) => {
      let styleEl = null;
      let listEl = null;
      let captionOfficial = null;
      let captionPlugin = null;
      let navObserver = null;
      let pending = 0;
      let writing = false;

      const translate = () => {
        try {
          return ctx.locale.bind(NS);
        } catch {
          return (key) => (DICT.en[key] === undefined ? key : DICT.en[key]);
        }
      };

      const ensureStyle = () => {
        if (typeof document === 'undefined' || document.head === null) return;
        if (styleEl !== null && styleEl.isConnected === true) return;
        styleEl = document.createElement('style');
        styleEl.dataset.plugin = 'sidebar-panel-tidy';
        styleEl.dataset.tidyRules = 'settings-nav';
        styleEl.textContent = NAV_CSS;
        document.head.appendChild(styleEl);
      };

      const detach = () => {
        if (navObserver !== null) {
          navObserver.disconnect();
          navObserver = null;
        }
        listEl = null;
        captionOfficial = null;
        captionPlugin = null;
      };

      const makeCaption = (list, group) => {
        const el = document.createElement('div');
        el.className = 'dsh-setnav-caption';
        el.dataset.group = group;
        el.setAttribute('aria-hidden', 'true');
        list.appendChild(el);
        return el;
      };

      const writeCaption = (ref, list, group, text, order) => {
        const el = ref !== null && ref.isConnected === true && ref.parentNode === list
          ? ref
          : makeCaption(list, group);
        if (el.textContent !== text) el.textContent = text;
        const next = String(order);
        if (el.style.order !== next) el.style.order = next;
        return el;
      };

      const dropCaption = (ref) => {
        if (ref !== null && ref.parentNode !== null) ref.parentNode.removeChild(ref);
        return null;
      };

      let drag = null;
      let mark = null;

      /** Writes a new position for one id inside its own block. */
      const moveWithinGroup = (id, target) => {
        const plan = planOrder(readSections(ctx));
        const official = isOfficial(id);
        const group = (official ? plan.official : plan.plugins).map((row) => row.id);
        const from = group.indexOf(id);
        if (from === -1) return;
        const at = Math.max(0, Math.min(group.length - 1, target));
        if (at === from) return;
        group.splice(from, 1);
        group.splice(at, 0, id);
        const officialIds = official ? group : plan.official.map((row) => row.id);
        const pluginIds = official ? plan.plugins.map((row) => row.id) : group;
        writeNavOrder(officialIds.concat(pluginIds));
        refresh();
      };

      /** Rail cells of one block in painted order, optionally minus one. */
      const blockCells = (official, skip) => {
        const cells = [];
        if (listEl === null) return cells;
        for (let i = 0; i < listEl.children.length; i += 1) {
          const child = listEl.children[i];
          if (child.tagName !== 'BUTTON' || child === skip) continue;
          const id = child.dataset.tidySection || '';
          if (id === '' || isOfficial(id) !== official) continue;
          cells.push(child);
        }
        cells.sort((a, b) => Number(a.style.order) - Number(b.style.order));
        return cells;
      };

      const clearMark = () => {
        if (mark !== null) mark.classList.remove('dsh-setnav-drop');
        mark = null;
      };

      /** Where would a drop at `y` land? Index among the other block rows. */
      const updateDropMark = (y) => {
        if (drag === null) return;
        const others = blockCells(isOfficial(drag.id), drag.cell);
        if (others.length === 0) return;
        let index = others.length;
        for (let i = 0; i < others.length; i += 1) {
          const rect = others[i].getBoundingClientRect();
          if (y < rect.top + rect.height / 2) {
            index = i;
            break;
          }
        }
        drag.target = index;
        clearMark();
        const anchor = others[index === 0 ? 0 : index - 1];
        if (anchor !== undefined) {
          anchor.classList.add('dsh-setnav-drop');
          mark = anchor;
        }
      };

      /** The drop lands after a click; that click must not select a section. */
      const suppressClick = () => {
        if (listEl === null) return;
        const stop = (event) => {
          event.preventDefault();
          event.stopPropagation();
        };
        listEl.addEventListener('click', stop, true);
        window.setTimeout(() => {
          if (listEl !== null) listEl.removeEventListener('click', stop, true);
        }, 0);
      };

      const endDrag = () => {
        if (drag === null) return;
        const state = drag;
        drag = null;
        clearMark();
        if (state.cell.style !== undefined) {
          state.cell.classList.remove('dsh-setnav-dragging');
          state.cell.style.transform = '';
          state.cell.style.zIndex = '';
        }
        if (typeof document !== 'undefined') {
          document.removeEventListener('pointermove', onPointerMove, true);
          document.removeEventListener('pointerup', endDrag, true);
          document.removeEventListener('pointercancel', endDrag, true);
        }
        if (!state.active) return;
        suppressClick();
        if (state.target >= 0) moveWithinGroup(state.id, state.target);
      };

      const onPointerMove = (event) => {
        if (drag === null) return;
        // The button can be released outside the window; the pointerup never
        // reaches us then, so the first free-moving pointer ends the drag.
        if (event.buttons === 0) {
          endDrag();
          return;
        }
        const dy = event.clientY - drag.startY;
        const dx = event.clientX - drag.startX;
        if (!drag.active) {
          if (Math.abs(dy) < 5 && Math.abs(dx) < 5) return;
          if (Math.abs(dx) > Math.abs(dy) * 2) {
            endDrag();
            return;
          }
          drag.active = true;
          drag.cell.classList.add('dsh-setnav-dragging');
          drag.cell.style.zIndex = '3';
        }
        event.preventDefault();
        drag.cell.style.transform = 'translateY(' + dy + 'px)';
        updateDropMark(event.clientY);
      };

      const onPointerDown = (event) => {
        if (event.button !== 0 || event.altKey) return;
        if (listEl === null || typeof document === 'undefined') return;
        const target = event.target;
        const cell = target !== null && typeof target.closest === 'function' ? target.closest('button') : null;
        if (cell === null || cell.parentNode !== listEl) return;
        const id = cell.dataset.tidySection;
        if (id === undefined || id === '') return;
        drag = { cell, id, startY: event.clientY, startX: event.clientX, active: false, target: -1 };
        document.addEventListener('pointermove', onPointerMove, true);
        document.addEventListener('pointerup', endDrag, true);
        document.addEventListener('pointercancel', endDrag, true);
      };

      const onKeyDown = (event) => {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        if (listEl === null) return;
        const target = event.target;
        const cell = target !== null && typeof target.closest === 'function' ? target.closest('button') : null;
        if (cell === null || cell.parentNode !== listEl) return;
        const id = cell.dataset.tidySection;
        if (id === undefined || id === '') return;
        const plan = planOrder(readSections(ctx));
        const group = (isOfficial(id) ? plan.official : plan.plugins).map((row) => row.id);
        const from = group.indexOf(id);
        if (from === -1) return;
        const at = from + (event.key === 'ArrowUp' ? -1 : 1);
        if (at < 0 || at >= group.length) return;
        event.preventDefault();
        event.stopPropagation();
        moveWithinGroup(id, at);
      };

      const wireDrag = (list) => {
        if (list.dataset.tidyDrag === '1') return;
        list.dataset.tidyDrag = '1';
        list.addEventListener('pointerdown', onPointerDown, true);
        list.addEventListener('keydown', onKeyDown, true);
      };

      const paint = (list) => {
        const rows = readSections(ctx);
        const cells = [];
        for (let i = 0; i < list.children.length; i += 1) {
          const child = list.children[i];
          if (child.tagName === 'BUTTON') cells.push(child);
        }
        const plan = planOrder(rows);
        const planned = plan.official.concat(plan.plugins);
        const position = new Map();
        for (let i = 0; i < planned.length; i += 1) position.set(planned[i].id, i);
        const t = translate();
        const officialCount = plan.official.length;
        writing = true;
        try {
          for (let i = 0; i < cells.length; i += 1) {
            const cell = cells[i];
            const row = rows[i];
            const id = row === undefined ? '' : row.id;
            const index = position.has(id) ? position.get(id) : planned.length + i;
            const next = String(100 + index * 10);
            if (cell.style.order !== next) cell.style.order = next;
            if (id !== '' && cell.dataset.tidySection !== id) cell.dataset.tidySection = id;
            if (id !== '' && cell.dataset.tidyGrip !== '1') {
              cell.dataset.tidyGrip = '1';
              cell.style.position = 'relative';
              const grip = document.createElement('span');
              grip.className = 'dsh-setnav-grip';
              grip.setAttribute('aria-hidden', 'true');
              cell.appendChild(grip);
              if (!cell.title) cell.title = t('dragHint');
            }
          }
          if (officialCount > 0 && plan.plugins.length > 0) {
            captionOfficial = writeCaption(captionOfficial, list, 'official', t('officialGroup'), 90);
            captionPlugin = writeCaption(
              captionPlugin,
              list,
              'plugins',
              t('pluginGroup'),
              100 + officialCount * 10 - 5,
            );
          } else {
            captionOfficial = dropCaption(captionOfficial);
            captionPlugin = dropCaption(captionPlugin);
          }
        } finally {
          writing = false;
        }
      };

      function refresh() {
        if (typeof document === 'undefined' || document.body === null) return;
        ensureStyle();
        let dialog = null;
        try {
          dialog = document.querySelector('[data-shortcut-modal="settings"]');
        } catch {
          dialog = null;
        }
        const nav = dialog === null ? null : dialog.querySelector('nav');
        const list = nav === null ? null : nav.firstElementChild;
        if (list === null) {
          detach();
          return;
        }
        if (list !== listEl) {
          detach();
          listEl = list;
          try {
            navObserver = new MutationObserver(() => {
              if (!writing) schedule();
            });
            navObserver.observe(list, { childList: true, characterData: true, subtree: true });
          } catch {
            navObserver = null;
          }
        }
        paint(list);
        wireDrag(list);
      }

      function schedule() {
        if (pending !== 0) return;
        if (typeof window === 'undefined') {
          refresh();
          return;
        }
        pending = window.setTimeout(() => {
          pending = 0;
          refresh();
        }, 40);
      }

      return {
        refresh,
        schedule,
        dispose() {
          detach();
          if (pending !== 0 && typeof window !== 'undefined') {
            window.clearTimeout(pending);
            pending = 0;
          }
          if (styleEl !== null && styleEl.parentNode !== null) styleEl.parentNode.removeChild(styleEl);
          styleEl = null;
        },
      };
    };

    function makeComponent(ctx, hider) {
      function useTranslate() {
        const [revision, setRevision] = React.useState(0);
        React.useEffect(() => {
          const off = ctx.locale.subscribe(() => setRevision((n) => n + 1));
          return typeof off === 'function' ? off : undefined;
        }, []);
        return React.useMemo(() => ctx.locale.bind(NS), [revision]);
      }

      const listEntries = (props) => {
        let entries = [];
        try {
          const found = ctx.slots.entriesOfSlot(SLOT);
          if (Array.isArray(found)) entries = found;
        } catch {
          entries = [];
        }
        if (entries.length === 0 && Array.isArray(props.entries)) entries = props.entries.map((entry) => ({ options: entry }));
        return entries.map((entry) => {
          const options = entry.options;
          return { id: options.id, label: resolveLabel(options.label, options.id) };
        });
      };

      return function SidebarPanelTidy(props) {
        const t = useTranslate();
        const [, bump] = React.useState(0);
        const onOpen = props.onOpen;
        const onDismiss = props.onDismiss;
        const onPinnedChange = props.onPinnedChange;
        const entries = listEntries(props);
        /** Footer actions exist in the DOM, not in a slot ledger; probe them. */
        const footerPresentKey = FOOTER_ITEMS.map((item) => {
          try {
            return typeof document !== 'undefined' && document.querySelector(item.wrap) !== null ? '1' : '0';
          } catch {
            return '0';
          }
        }).join('');
        const footerEntries = FOOTER_ITEMS.filter((item, index) => footerPresentKey[index] === '1').map(
          (item) => ({ id: item.id, label: t(item.labelKey) }),
        );
        const allEntries = entries.concat(footerEntries);

        // Footer items start tucked away so the footer keeps its shipped seats;
        // the seed runs once, then the checkbox owns the choice.
        React.useEffect(() => {
          if (readFlag(FOOTER_SEED_KEY)) return;
          if (footerPresentKey.indexOf('1') === -1) return;
          for (const item of FOOTER_ITEMS) setShown(item.id, false);
          writeFlag(FOOTER_SEED_KEY, true);
          hider.refresh();
          bump((n) => n + 1);
        }, [footerPresentKey]);
        const hidden = readHidden();
        const isShown = (id) => hidden.indexOf(id) === -1;
        const expanded = readFlag(OPEN_KEY);

        /** Ids the sidebar still holds as unpinned; empty once this section owns the choice. */
        const unpinnedKey = (Array.isArray(props.entries) ? props.entries : [])
          .filter((entry) => entry && entry.pinned === false)
          .map((entry) => entry.id)
          .join('|');

        // Fold the sidebar's native "unpinned" entries into this saved set, then
        // pin them back so the official plugin has nothing left to render above
        // this section. setPinned ignores writes that change nothing, so the
        // re-render this triggers settles immediately.
        React.useEffect(() => {
          if (unpinnedKey === '') return;
          const nativeUnpinned = (Array.isArray(props.entries) ? props.entries : [])
            .filter((entry) => entry && entry.pinned === false);
          let folded = false;
          for (const entry of nativeUnpinned) {
            if (readHidden().indexOf(entry.id) === -1) {
              setShown(entry.id, false);
              folded = true;
            }
            if (typeof onPinnedChange === 'function') onPinnedChange(entry.id, true);
          }
          if (folded) {
            hider.refresh();
            bump((n) => n + 1);
          }
        }, [unpinnedKey]);

        const toggle = (id) => {
          const shown = isShown(id);
          setShown(id, !shown);
          if (FOOTER_ITEMS.some((item) => item.id === id) === false && typeof onPinnedChange === 'function') {
            onPinnedChange(id, true);
          }
          hider.refresh();
          bump((n) => n + 1);
        };

        const toggleOpen = (event) => {
          if (event !== undefined) {
            event.preventDefault();
            event.stopPropagation();
          }
          writeFlag(OPEN_KEY, !expanded);
          bump((n) => n + 1);
        };

        const open = (id) => {
          const footer = FOOTER_ITEMS.find((item) => item.id === id);
          if (footer !== undefined) {
            // The real button still lives in the footer lane; drive it directly.
            try {
              const button = typeof document !== 'undefined' ? document.querySelector(footer.button) : null;
              if (button !== null && typeof button.click === 'function') button.click();
            } catch {
              /* the footer entry is gone: nothing to open */
            }
            if (typeof onDismiss === 'function') onDismiss();
            return;
          }
          if (typeof onDismiss === 'function') onDismiss();
          if (typeof onOpen === 'function') onOpen(id);
        };

        const renderRow = (id, label, shown) =>
          h(
            'div',
            { key: id, className: 'dsh-tidy-row', 'data-on': shown ? 'true' : 'false', 'data-entry': id },
            h(
              'button',
              {
                type: 'button',
                role: 'checkbox',
                'aria-checked': shown ? 'true' : 'false',
                className: 'dsh-tidy-check',
                'data-on': shown ? 'true' : 'false',
                title: t(shown ? 'hide' : 'show'),
                onClick: (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  toggle(id);
                },
              },
              shown
                ? h(
                    'svg',
                    { viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': true },
                    h('path', {
                      d: 'M3.2 8.6 6.2 11.4 12.8 4.6',
                      fill: 'none',
                      stroke: 'currentColor',
                      strokeWidth: 1.8,
                      strokeLinecap: 'round',
                      strokeLinejoin: 'round',
                    }),
                  )
                : null,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-tidy-label',
                title: label,
                onClick: (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  open(id);
                },
              },
              label,
            ),
          );

        const labelOf = (entry) => (entry.id === PLUGINS_ID ? t('pluginPanel') : entry.label);
        const shownEntries = allEntries.filter((entry) => isShown(entry.id));
        const hiddenEntries = allEntries.filter((entry) => !isShown(entry.id));

        const renderGroup = (title, key, rows) =>
          rows.length === 0
            ? null
            : h(
                React.Fragment,
                { key },
                h('div', { className: 'dsh-tidy-group' }, title + ' · ' + rows.length),
                rows.map((entry) => renderRow(entry.id, labelOf(entry), isShown(entry.id))),
              );

        return h(
          React.Fragment,
          null,
          h('style', { 'data-plugin': 'sidebar-panel-tidy' }, CSS),
          h(
            'div',
            { className: 'dsh-tidy-root', 'data-tidy': 'root', 'data-open': expanded ? 'true' : 'false' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-tidy-head',
                'aria-expanded': expanded ? 'true' : 'false',
                title: t(expanded ? 'collapse' : 'expand'),
                onClick: toggleOpen,
              },
              h(
                'svg',
                { className: 'dsh-tidy-chev', viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': true },
                h('path', {
                  d: 'M6.3 3.8 10.5 8l-4.2 4.2',
                  fill: 'none',
                  stroke: 'currentColor',
                  strokeWidth: 1.6,
                  strokeLinecap: 'round',
                  strokeLinejoin: 'round',
                }),
              ),
              h('span', { className: 'dsh-tidy-head-label' }, t('heading')),
              h('span', { className: 'dsh-tidy-count' }, shownEntries.length + '/' + entries.length),
            ),
            expanded
              ? [
                  renderGroup(t('shownGroup'), 'shown', shownEntries),
                  renderGroup(t('hiddenGroup'), 'hidden', hiddenEntries),
                ]
              : null,
          ),
        );
      };
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const hider = createHider(ctx);

        // Only CSS on existing rows: no DOM edits to React-owned session nodes,
        // no changes to pin storage or selection. Inline injection removes on
        // plugin dispose, restoring the official row appearance.
        ctx.effect(() => {
          if (typeof document === 'undefined' || document.head === null) return;
          const style = document.createElement('style');
          style.dataset.plugin = 'sidebar-panel-tidy';
          style.dataset.tidyRules = 'session-surfaces';
          style.textContent = ROW_SURFACE_CSS;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'sidebar-panel-tidy: session surfaces');

        ctx.effect(() => {
          const disposers = Object.keys(DICT).map((locale) => ctx.locale.register(NS, locale, DICT[locale]));
          return () => {
            for (const dispose of disposers) {
              if (typeof dispose === 'function') dispose();
            }
          };
        });

        ctx.effect(() => {
          hider.refresh();
          let offSlots = null;
          let offLocale = null;
          try {
            offSlots = ctx.slots.subscribe(SLOT, () => hider.schedulePaint());
          } catch {
            offSlots = null;
          }
          try {
            offLocale = ctx.locale.subscribe(() => hider.schedulePaint());
          } catch {
            offLocale = null;
          }
          // Panels are registered by other plugins, and the sidebar declares the
          // slot itself, so the first attempt can run before either exists. A few
          // late passes cover startup ordering; the subscriptions cover the rest.
          const retries = [];
          if (typeof window !== 'undefined') {
            for (const delay of [0, 60, 250, 800, 2000, 4000, 8000]) {
              retries.push(window.setTimeout(() => hider.refresh(), delay));
            }
          }
          return () => {
            if (typeof offSlots === 'function') offSlots();
            if (typeof offLocale === 'function') offLocale();
            for (const timer of retries) window.clearTimeout(timer);
            hider.dispose();
          };
        });

        const Component = makeComponent(ctx, hider);
        const navTidy = createNavTidy(ctx);

        // The settings rail is painted from the DOM, so it needs a body observer
        // (the panel is portalled and mounts on demand) plus the ledger and
        // locale subscriptions that keep the captions fresh.
        ctx.effect(() => {
          navTidy.refresh();
          let offSlots = null;
          let offLocale = null;
          try {
            offSlots = ctx.slots.subscribe(SETNAV_SLOT, () => navTidy.schedule());
          } catch {
            offSlots = null;
          }
          try {
            offLocale = ctx.locale.subscribe(() => navTidy.schedule());
          } catch {
            offLocale = null;
          }
          let bodyObserver = null;
          if (typeof document !== 'undefined' && document.body !== null) {
            try {
              // Cheap gate: the panel is portalled, so any body mutation can be
              // its mount; outside the panel this costs one selector per batch.
              bodyObserver = new MutationObserver(() => {
                if (document.querySelector('[data-shortcut-modal="settings"]') !== null) navTidy.schedule();
              });
              bodyObserver.observe(document.body, { childList: true, subtree: true });
            } catch {
              bodyObserver = null;
            }
          }
          const retries = [];
          if (typeof window !== 'undefined') {
            for (const delay of [0, 60, 250, 800, 2000]) {
              retries.push(window.setTimeout(() => navTidy.refresh(), delay));
            }
          }
          return () => {
            if (typeof offSlots === 'function') offSlots();
            if (typeof offLocale === 'function') offLocale();
            if (bodyObserver !== null) bodyObserver.disconnect();
            for (const timer of retries) window.clearTimeout(timer);
            navTidy.dispose();
          };
        }, 'sidebar-panel-tidy: settings navigation');

        const composerTidy = createComposerTidy();
        const ComposerButton = makeComposerButton(ctx, composerTidy);

        ctx.effect(() => {
          composerTidy.start();
          return () => composerTidy.dispose();
        }, 'sidebar-panel-tidy: composer tidy');

        // One toggle, in the seat right before Send. The activity seat is the
        // one the shell designs for exactly this ("a compact action after the
        // model selector") and it is single, so it is taken only while still
        // free — otherwise the button keeps the right seat it used to live in.
        //
        // Order matters: the bar renders `input.left`, then `input.right`, then
        // `input.activity`, and an inject factory runs at render time. The
        // right seat therefore renders *first*, so it must step aside whenever
        // the activity seat is declared and still unoccupied; a shared "first
        // caller wins" flag would always hand the seat to the right anchor.
        const seatFree = (slot) => {
          try {
            if (typeof ctx.slots.spec === 'function' && ctx.slots.spec(slot) === undefined) return false;
            const entries = ctx.slots.entriesOfSlot(slot);
            return !Array.isArray(entries) || entries.length === 0;
          } catch {
            return false;
          }
        };
        const registerComposerSeat = (slot) =>
          ctx.slots.register(
            { name: slot, id: 'sidebar-panel-tidy', order: 900, locale: NS },
            ComposerButton,
          );
        ctx.slots.inject(COMPOSER_SEAT_FALLBACK, () =>
          seatFree(COMPOSER_SEAT) ? null : registerComposerSeat(COMPOSER_SEAT_FALLBACK),
        );
        ctx.slots.inject(COMPOSER_SEAT, () =>
          seatFree(COMPOSER_SEAT) ? registerComposerSeat(COMPOSER_SEAT) : null,
        );

        ctx.slots.inject('sidebar.panellist.actions', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist.actions',
              id: 'sidebar-panel-tidy',
              order: 20,
              locale: NS,
            },
            Component,
          ),
        );
      },
    };
  },
});
